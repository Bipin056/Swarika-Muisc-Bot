/**
 * Swarika Music Bot — Centralized Search Router
 * 
 * Single authoritative entry point for all song discovery, URL routing,
 * and track metadata resolution.
 * 
 * Routes:
 * - Direct YouTube URL -> direct Lavalink / loadtracks (0 search overhead)
 * - Direct Spotify URL (Track, Album, Playlist, Artist) -> Spotify metadata + pre-resolve 1st track
 * - Direct SoundCloud URL -> direct Lavalink scsearch / resolver
 * - Direct Audio Link (.mp3, .wav, etc.) -> DirectLink handler
 * - Plain Text Query -> Fast Parallel Search (Spotify-First + Lavalink)
 */

const SearchService = require('./SearchService');
const MirrorResolver = require('./MirrorResolver');
const LavalinkManager = require('../LavalinkManager');
const SpotifyManager = require('../SpotifyManager');
const SoundCloud = require('../SoundCloud');
const DirectLink = require('../DirectLink');
const YouTube = require('../YouTube');

class SearchRouter {
    /**
     * Centralized search & resolution router.
     * 
     * @param {string} query Search query or URL
     * @param {object} [options={}]
     * @param {string} [options.guildId]
     * @param {number} [options.limit=1]
     * @returns {Promise<{ success: boolean, isPlaylist: boolean, tracks: object[], message?: string }>}
     */
    async search(query, options = {}) {
        if (!query || typeof query !== 'string') {
            return { success: false, isPlaylist: false, tracks: [], message: '❌ Please provide a valid search query or URL.' };
        }

        const trimmed = query.trim();
        const metrics = require('./PlaybackMetrics');
        const routing = performance.now();
        const platform = this.detectPlatform(trimmed);
        metrics.record('routerRouting', metrics.currentId(), performance.now() - routing);
        const guildId = options.guildId || null;
        const limit = options.limit || 1;

        try {
            switch (platform) {
                // =============================================================
                // 1. DIRECT SPOTIFY OR APPLE MUSIC URL (LavaSrc single-request first)
                // =============================================================
                case 'apple_music':
                case 'spotify': {
                    if (LavalinkManager.isNodeReady()) {
                        try {
                            const lavaRes = await LavalinkManager.resolve(trimmed, AbortSignal.timeout(3000));
                            if (lavaRes && lavaRes.data) {
                                if (lavaRes.loadType === 'playlist' && Array.isArray(lavaRes.data.tracks) && lavaRes.data.tracks.length > 0) {
                                    const playlistName = lavaRes.data.info?.name || (platform === 'apple_music' ? 'Apple Music Playlist' : 'Spotify Playlist');
                                    const tracks = lavaRes.data.tracks.map(t => {
                                        const norm = SearchService.normalizeLavalinkTrack(t, platform === 'apple_music' ? 'amsearch' : 'spsearch');
                                        if (norm) {
                                            norm.playlistName = playlistName;
                                            norm.requestedSource = platform;
                                            norm.platform = platform;
                                            norm.playbackSource = 'lavalink';
                                        }
                                        return norm;
                                    }).filter(Boolean);
                                    if (tracks.length > 0) {
                                        return {
                                            success: true,
                                            isPlaylist: true,
                                            playlistName,
                                            tracks,
                                            total: tracks.length,
                                            added: tracks.length,
                                            failedCount: 0,
                                            failedTracks: []
                                        };
                                    }
                                } else if (lavaRes.loadType === 'track' || lavaRes.data?.encoded) {
                                    const item = lavaRes.data?.encoded ? lavaRes.data : (Array.isArray(lavaRes.data) ? lavaRes.data[0] : lavaRes.data);
                                    if (item) {
                                        const track = SearchService.normalizeLavalinkTrack(item, platform === 'apple_music' ? 'amsearch' : 'spsearch');
                                        if (track) {
                                            track.requestedSource = platform;
                                            track.platform = platform;
                                            track.playbackSource = 'lavalink';
                                            return { success: true, isPlaylist: false, tracks: [track] };
                                        }
                                    }
                                }
                            }
                        } catch (_) {}
                    }

                    if (platform === 'apple_music') {
                        return { success: false, isPlaylist: false, tracks: [], message: `❌ Could not resolve Apple Music link (LavaSrc plugin required on Lavalink).` };
                    }

                    const parsed = SpotifyManager.parseSpotifyUrl(trimmed);
                    const isPlaylist = parsed.type === 'playlist' || parsed.type === 'album' || parsed.type === 'artist';
                    if (isPlaylist) {
                        console.log('[Spotify] Playlist detected');
                    }
                    const spotifyData = await metrics.measure('spotifyLookup', metrics.currentId(), () => SpotifyManager.getFromURL(trimmed, guildId, { prepareMirror: false }));
                    let rawTracks = Array.isArray(spotifyData) ? spotifyData : [];
                    if (isPlaylist) {
                        console.log(`[Spotify] Tracks extracted: ${rawTracks.length}`);
                    }

                    if (rawTracks.length === 0) {
                        return { success: false, isPlaylist, tracks: [], message: `❌ I couldn't find a playable result for **${trimmed}**.` };
                    }

                    // Format to standardized search result objects
                    const tracks = rawTracks.map(t => SearchService.normalizeSpotifyTrack(t));

                    // Single track fast path (Spec 3): resolve YouTube audio mirror immediately
                    if (!isPlaylist && tracks.length === 1) {
                        const spotTrack = tracks[0];
                        console.log(`[Spotify] Resolving track: ${spotTrack.title} — ${spotTrack.primaryArtist || spotTrack.artist}`);
                        if (!spotTrack.youtubeUrl || spotTrack.youtubeUrl.includes('spotify.com')) {
                            await MirrorResolver.resolveMirror(spotTrack, guildId).catch(() => {});
                        }
                        spotTrack.source = 'spotify-resolved';
                        spotTrack.platform = 'spotify';
                        spotTrack.requestedSource = 'spotify';
                        spotTrack.playbackSource = 'youtube';
                        spotTrack.sourcePlatform = 'youtube';
                        spotTrack.playbackUrl = spotTrack.youtubeUrl;
                        console.log(`[Spotify] Playback source resolved: ${spotTrack.playbackSource}`);
                        return { success: true, isPlaylist: false, tracks: [spotTrack] };
                    }


                    // Playlist / Album / Artist (Spec 4, 14, 15):
                    // Validate every track through YouTube asynchronously with bounded concurrency (3-5 simultaneous, NO downloading)
                    const resolvedPlaylist = await this.resolveSpotifyPlaylistViaYouTube(
                        tracks,
                        guildId,
                        4,
                        options.fastStart !== undefined ? options.fastStart : true
                    );

                    if (resolvedPlaylist.tracks.length === 0) {
                        return {
                            success: false,
                            isPlaylist: true,
                            tracks: [],
                            message: `❌ I couldn't find any playable tracks for **${trimmed}**.`
                        };
                    }

                    return {
                        success: true,
                        isPlaylist: true,
                        tracks: resolvedPlaylist.tracks,
                        playlistName: rawTracks[0]?.playlistName || 'Spotify Playlist',
                        total: resolvedPlaylist.total,
                        added: resolvedPlaylist.added,
                        failedCount: resolvedPlaylist.failedCount,
                        failedTracks: resolvedPlaylist.failedTracks
                    };
                }

                // =============================================================
                // 2. DIRECT YOUTUBE URL (Video or Playlist) - Spec 2 & 5
                // =============================================================
                case 'youtube': {
                    const videoId = YouTube.extractVideoId ? YouTube.extractVideoId(trimmed) : null;
                    const canonicalUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : trimmed;
                    const isAutoMix = /[?&]list=RD/i.test(trimmed);

                    // Direct YouTube URL fast path: send directly to Lavalink / loadtracks (no searching!)
                    if (LavalinkManager.isNodeReady()) {
                        const candidates = canonicalUrl !== trimmed ? [trimmed, canonicalUrl] : [trimmed];
                        for (const targetUrl of candidates) {
                            try {
                                const res = await LavalinkManager.resolve(targetUrl);
                                if (res && res.data && res.loadType !== 'error' && res.loadType !== 'empty') {
                                    if (res.loadType === 'playlist' && Array.isArray(res.data.tracks) && res.data.tracks.length > 0) {
                                        const playlistName = res.data.info?.name || 'YouTube Playlist';
                                        const tracks = res.data.tracks.map(t => {
                                            const norm = SearchService.normalizeLavalinkTrack(t, 'ytsearch');
                                            if (norm) {
                                                norm.playlistName = playlistName;
                                                norm.requestedSource = 'youtube';
                                                norm.playbackSource = 'youtube';
                                            }
                                            return norm;
                                        }).filter(Boolean);
                                        if (tracks.length > 0) {
                                            return {
                                                success: true,
                                                isPlaylist: true,
                                                playlistName,
                                                tracks,
                                                total: tracks.length,
                                                added: tracks.length,
                                                failedCount: 0,
                                                failedTracks: []
                                            };
                                        }
                                    } else if (res.loadType === 'track' || res.data?.encoded) {
                                        const item = res.data?.encoded ? res.data : (Array.isArray(res.data) ? res.data[0] : res.data);
                                        if (item) {
                                            const track = SearchService.normalizeLavalinkTrack(item, 'ytsearch');
                                            if (track) {
                                                return { success: true, isPlaylist: false, tracks: [track] };
                                            }
                                        }
                                    }
                                }
                            } catch (_) {}
                        }
                    }

                    // Fallback for YouTube Playlist (skip for auto-generated Radio/Mix when a videoId is present)
                    if (YouTube.isPlaylist && YouTube.isPlaylist(trimmed) && !(isAutoMix && videoId)) {
                        try {
                            const playlistData = await YouTube.getPlaylist(trimmed, guildId);
                            if (playlistData && playlistData.tracks && playlistData.tracks.length > 0) {
                                const playlistName = playlistData.title || 'YouTube Playlist';
                                const tracks = playlistData.tracks.map(t => {
                                    const norm = SearchService.normalizeLegacyTrack(t);
                                    if (norm) {
                                        norm.playlistName = playlistName;
                                        norm.requestedSource = 'youtube';
                                        norm.playbackSource = 'youtube';
                                    }
                                    return norm;
                                }).filter(Boolean);
                                return {
                                    success: true,
                                    isPlaylist: true,
                                    playlistName,
                                    tracks,
                                    total: tracks.length,
                                    added: tracks.length,
                                    failedCount: 0,
                                    failedTracks: []
                                };
                            }
                        } catch (_) {}
                    }

                    try {
                        const ytInfo = await YouTube.getInfo(canonicalUrl, guildId);
                        if (ytInfo) {
                            const track = SearchService.normalizeLegacyTrack(ytInfo);
                            return { success: true, isPlaylist: false, tracks: [track] };
                        }
                    } catch (_) {}

                    const ytResults = await YouTube.searchYtDlp(videoId || trimmed, 1, guildId);
                    if (Array.isArray(ytResults) && ytResults.length > 0) {
                        const tracks = ytResults.map(t => SearchService.normalizeLegacyTrack(t));
                        return { success: true, isPlaylist: false, tracks };
                    }

                    return { success: false, isPlaylist: false, tracks: [], message: `❌ I couldn't find a playable result for **${trimmed}**.` };
                }

                // =============================================================
                // 3. DIRECT SOUNDCLOUD URL
                // =============================================================
                case 'soundcloud': {
                    if (LavalinkManager.isNodeReady()) {
                        try {
                            const res = await LavalinkManager.resolve(trimmed);
                            if (res && res.data) {
                                if (res.loadType === 'playlist' && Array.isArray(res.data.tracks)) {
                                    const tracks = res.data.tracks.map(t => SearchService.normalizeLavalinkTrack(t, 'scsearch'));
                                    return { success: true, isPlaylist: true, tracks };
                                } else {
                                    const item = res.data?.encoded ? res.data : (Array.isArray(res.data) ? res.data[0] : res.data);
                                    if (item) {
                                        const track = SearchService.normalizeLavalinkTrack(item, 'scsearch');
                                        if (track) {
                                            return { success: true, isPlaylist: false, tracks: [track] };
                                        }
                                    }
                                }
                            }
                        } catch (_) {}
                    }

                    const soundcloudData = await SoundCloud.search(trimmed, 1, guildId);
                    if (Array.isArray(soundcloudData) && soundcloudData.length > 0) {
                        const tracks = soundcloudData.map(t => SearchService.normalizeLegacyTrack(t));
                        return { success: true, isPlaylist: false, tracks };
                    }

                    return { success: false, isPlaylist: false, tracks: [], message: `❌ I couldn't find a playable result for **${trimmed}**.` };
                }

                // =============================================================
                // 4. DIRECT AUDIO STREAM URL (.mp3, .wav, .opus)
                // =============================================================
                case 'direct': {
                    const directData = await DirectLink.getInfo(trimmed);
                    if (Array.isArray(directData) && directData.length > 0) {
                        const tracks = directData.map(t => SearchService.normalizeLegacyTrack(t));
                        return { success: true, isPlaylist: false, tracks };
                    }
                    return { success: false, isPlaylist: false, tracks: [], message: `❌ I couldn't find a playable result for **${trimmed}**.` };
                }

                // =============================================================
                // 5. NORMAL PLAIN TEXT SEARCH (Spec 1: YouTube First, Spotify Fallback Only)
                // =============================================================
                case 'text':
                default: {
                    const results = await SearchService.searchYouTubeFirst(trimmed, limit, guildId);

                    if (!results || results.length === 0) {
                        return { success: false, isPlaylist: false, tracks: [], message: `❌ I couldn't find a playable result for **${trimmed}**.` };
                    }

                    return {
                        success: true,
                        isPlaylist: false,
                        tracks: results
                    };
                }
            }
        } catch (error) {
            return {
                success: false,
                isPlaylist: false,
                tracks: [],
                message: `❌ I couldn't find a playable result for **${trimmed}**.`
            };
        }
    }

    /**
     * Resolves Spotify playlist tracks via YouTube search with bounded concurrency (Spec 4, 14, 15).
     * Does NOT download audio during validation.
     * 
     * @param {object[]} rawTracks
     * @param {string} guildId
     * @param {number} concurrency
     */
    async resolveSpotifyPlaylistViaYouTube(rawTracks, guildId = null, concurrency = 4, fastStart = false) {
        const playableTracks = [];
        const failedTracks = [];

        const resolveItem = async (raw) => {
            const title = raw.title || raw.name || 'Unknown Title';
            const artist = raw.primaryArtist || raw.artist || '';
            const spotifyId = raw.spotifyTrackId || raw.spotifyId || raw.id;
            const normKey = `${(title || '').toLowerCase().trim()} ${(artist || '').toLowerCase().trim()}`.replace(/\s+/g, ' ').trim();

            console.log(`[Spotify] Resolving track: ${title} — ${artist}`);

            // Optimization: If track already has pre-resolved youtubeUrl, use it directly (Avoid duplicate searches)
            if (raw.youtubeUrl && !raw.youtubeUrl.includes('spotify.com')) {
                const track = {
                    ...raw,
                    title: title,
                    artist: artist,
                    primaryArtist: raw.primaryArtist || artist,
                    source: 'spotify-resolved',
                    platform: 'spotify',
                    requestedSource: 'spotify',
                    playbackSource: 'youtube',
                    sourcePlatform: 'youtube',
                    youtubeUrl: raw.youtubeUrl,
                    playbackUrl: raw.youtubeUrl,
                    url: raw.url || raw.spotifyUrl || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                    spotifyUrl: raw.spotifyUrl || raw.url || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                    playlistName: raw.playlistName || null
                };
                console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);
                return {
                    success: true,
                    track
                };
            }

            // Check cache using normalizedKey
            const SearchCache = require('../SearchCache');
            const cachedMatch = (spotifyId ? SearchCache.getMatch(spotifyId) : null) || SearchCache.getMatch(normKey);
            if (cachedMatch && cachedMatch.youtubeUrl && !cachedMatch.youtubeUrl.includes('spotify.com')) {
                const track = {
                    ...raw,
                    title: title,
                    artist: artist,
                    primaryArtist: raw.primaryArtist || artist,
                    source: 'spotify-resolved',
                    platform: 'spotify',
                    requestedSource: 'spotify',
                    playbackSource: 'youtube',
                    sourcePlatform: 'youtube',
                    youtubeUrl: cachedMatch.youtubeUrl,
                    playbackUrl: cachedMatch.youtubeUrl,
                    youtubeId: cachedMatch.youtubeId || null,
                    youtubeTitle: cachedMatch.youtubeTitle || null,
                    url: raw.url || raw.spotifyUrl || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                    spotifyUrl: raw.spotifyUrl || raw.url || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                    playlistName: raw.playlistName || null
                };
                console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);
                return {
                    success: true,
                    track
                };
            }

            const query = artist ? `"${title}" "${artist}"` : title;

            try {
                let candidates = [];
                if (LavalinkManager.isNodeReady()) {
                    candidates = await SearchService.searchLavalink(query, 'ytsearch', 3);
                }
                if (!candidates || candidates.length === 0) {
                    const legacy = await YouTube.searchYtDlp(`${title} ${artist}`.trim(), 3, guildId);
                    candidates = (legacy || []).map(r => SearchService.normalizeLegacyTrack(r));
                }

                if (Array.isArray(candidates) && candidates.length > 0) {
                    const ranked = SearchService.rankYouTubeCandidates(candidates, `${title} ${artist}`);
                    const best = ranked[0] || candidates[0];
                    if (best && best.url && !best.url.includes('spotify.com')) {
                        const track = {
                            ...raw,
                            title: raw.title || best.title,
                            artist: raw.artist || best.artist,
                            primaryArtist: raw.primaryArtist || raw.artist || best.artist,
                            thumbnail: raw.thumbnail || best.thumbnail,
                            duration: raw.duration || best.duration,
                            durationMs: raw.durationMs || best.durationMs,
                            source: 'spotify-resolved',
                            platform: 'spotify',
                            requestedSource: 'spotify',
                            playbackSource: 'youtube',
                            sourcePlatform: 'youtube',
                            youtubeUrl: best.url,
                            playbackUrl: best.url,
                            url: raw.url || raw.spotifyUrl || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                            spotifyUrl: raw.spotifyUrl || raw.url || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                            encoded: best.encoded || null,
                            playlistName: raw.playlistName || null
                        };

                        const matchEntry = {
                            youtubeUrl: best.url,
                            youtubeId: best.id || null,
                            youtubeTitle: best.title || null,
                            thumbnail: best.thumbnail || null,
                            duration: best.duration || 0,
                            resolvedAt: Date.now()
                        };
                        if (spotifyId) SearchCache.setMatch(spotifyId, matchEntry);
                        SearchCache.setMatch(normKey, matchEntry);

                        console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);
                        return {
                            success: true,
                            track
                        };
                    }
                }
            } catch (_) {}

            return {
                success: false,
                raw: { title, artist: artist || 'Unknown' }
            };
        };

        // Playlist Fast Start (Spec 10): If fastStart is requested and there are multiple tracks,
        // resolve first playable track immediately and return queue-ready list without blocking.
        if (fastStart && rawTracks.length > 1) {
            console.log(`[Playlist] Extracting metadata (${rawTracks.length} entries); resolving first track...`);
            const firstResult = await resolveItem(rawTracks[0]);
            if (firstResult.success && firstResult.track) {
                console.log(`[Playlist] First-track resolution ready: ${firstResult.track.title}`);
                playableTracks.push(firstResult.track);

                for (let i = 1; i < rawTracks.length; i++) {
                    const raw = rawTracks[i];
                    const title = raw.title || raw.name || 'Unknown Title';
                    const artist = raw.primaryArtist || raw.artist || '';
                    const spotifyId = raw.spotifyTrackId || raw.spotifyId || raw.id;
                    const normKey = `${(title || '').toLowerCase().trim()} ${(artist || '').toLowerCase().trim()}`.replace(/\s+/g, ' ').trim();

                    const SearchCache = require('../SearchCache');
                    const cachedMatch = (spotifyId ? SearchCache.getMatch(spotifyId) : null) || SearchCache.getMatch(normKey);

                    const track = {
                        ...raw,
                        title,
                        artist,
                        primaryArtist: raw.primaryArtist || artist,
                        source: 'spotify-resolved',
                        platform: 'spotify',
                        requestedSource: 'spotify',
                        playbackSource: 'youtube',
                        sourcePlatform: 'youtube',
                        youtubeUrl: cachedMatch ? cachedMatch.youtubeUrl : null,
                        playbackUrl: cachedMatch ? cachedMatch.youtubeUrl : null,
                        youtubeId: cachedMatch ? cachedMatch.youtubeId : null,
                        youtubeTitle: cachedMatch ? cachedMatch.youtubeTitle : null,
                        url: raw.url || raw.spotifyUrl || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                        spotifyUrl: raw.spotifyUrl || raw.url || (spotifyId ? `https://open.spotify.com/track/${spotifyId}` : null),
                        playlistName: raw.playlistName || null
                    };
                    playableTracks.push(track);
                }

                return {
                    tracks: playableTracks,
                    total: rawTracks.length,
                    added: playableTracks.length,
                    failedCount: 0,
                    failedTracks: []
                };
            }
        }

        // Bounded concurrency pool (Spec 14 & 15: 3-5 concurrent)
        for (let i = 0; i < rawTracks.length; i += concurrency) {
            const batch = rawTracks.slice(i, i + concurrency);
            const batchResults = await Promise.all(batch.map(t => resolveItem(t)));
            for (const res of batchResults) {
                if (res.success && res.track) {
                    playableTracks.push(res.track);
                } else if (res.raw) {
                    failedTracks.push(res.raw);
                }
            }
        }

        return {
            tracks: playableTracks,
            total: rawTracks.length,
            added: playableTracks.length,
            failedCount: failedTracks.length,
            failedTracks: failedTracks
        };
    }

    /**
     * Detects input query platform.
     * @param {string} query
     * @returns {'spotify'|'youtube'|'soundcloud'|'direct'|'text'}
     */
    detectPlatform(query) {
        if (!query || typeof query !== 'string') return 'text';
        const q = query.trim().toLowerCase();
        if (q.includes('youtube.com') || q.includes('youtu.be')) {
            return 'youtube';
        } else if (q.includes('music.apple.com')) {
            return 'apple_music';
        } else if (q.includes('spotify.com') || q.startsWith('spotify:')) {
            return 'spotify';
        } else if (q.includes('soundcloud.com')) {
            return 'soundcloud';
        } else if (q.startsWith('http') && (q.includes('.mp3') || q.includes('.wav') || q.includes('.ogg') || q.includes('.opus'))) {
            return 'direct';
        }
        return 'text';
    }
}

// Export singleton instance
module.exports = new SearchRouter();
