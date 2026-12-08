const youtubedl = require('youtube-dl-exec');
const ffmpegPath = require('ffmpeg-static');
const config = require('../config');
const LanguageManager = require('./LanguageManager');
const SearchCache = require('./SearchCache');

// The unpacked distribution avoids one-file executable extraction on Windows.
const fs = require('node:fs');
const path = require('node:path');
const localSearchBinary = path.join(__dirname, '..', 'node_modules', '.cache', 'swarika-ytdlp', 'venv', 'Scripts', 'yt-dlp.exe');
const searchBinary = process.env.YTDLP_SEARCH_BINARY || (process.platform === 'win32' && fs.existsSync(localSearchBinary) ? localSearchBinary : null);
const searchExtractor = searchBinary ? youtubedl.create(searchBinary) : youtubedl;
async function searchMetadata(target, options) {
    try {
        return await searchExtractor(target, options, { timeout: 12000 });
    } catch (error) {
        if (searchExtractor === youtubedl || error.code !== 'ENOENT') throw error;
        return youtubedl(target, options, { timeout: 12000 });
    }
}

// Per-process lightweight search cache (TTL: 10 minutes per spec)
const searchMemoryCache = new Map(); // key -> { results, timestamp }
const searchInFlight = new Map();    // key -> Promise<Track[]>
const SEARCH_CACHE_TTL = 10 * 60 * 1000;  // 10 minutes (5-15 min TTL)
const FAILED_VIDEO_TTL = 10 * 60 * 1000;  // 10 minutes failed-video cache
const failedVideoCache = new Map(); // videoId -> { expiresAt, errorId, reason }
let ytdlpHealth = { version: 'unknown', outdated: false, ageDays: null, jsRuntime: null };
const isDebug = Boolean(process.env.DEBUG && process.env.DEBUG !== 'false') || process.env.NODE_ENV === 'development';

class YouTube {
    static extractVideoId(url) {
        if (!url || typeof url !== 'string') return null;
        const m = /(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/.exec(url);
        return m ? m[1] : null;
    }

    static isVideoFailed(urlOrId) {
        const vid = this.extractVideoId(urlOrId) || urlOrId;
        if (!vid) return null;
        const entry = failedVideoCache.get(vid);
        if (!entry) return null;
        if (Date.now() > entry.expiresAt) {
            failedVideoCache.delete(vid);
            return null;
        }
        return entry;
    }

    static markVideoFailed(urlOrId, errorId, reason) {
        const vid = this.extractVideoId(urlOrId) || urlOrId;
        if (!vid) return;
        failedVideoCache.set(vid, {
            expiresAt: Date.now() + FAILED_VIDEO_TTL,
            errorId,
            reason
        });
    }

    static checkYtDlpHealth() {
        const Logger = require('./utils/Logger');
        const { execFileSync } = require('child_process');
        const ytdlpBin = require('youtube-dl-exec').constants?.YOUTUBE_DL_PATH
            || path.join(__dirname, '..', 'node_modules', 'youtube-dl-exec', 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

        let version = 'unknown';
        let ageDays = null;
        let outdated = false;
        try {
            version = execFileSync(ytdlpBin, ['--version'], { encoding: 'utf8', timeout: 4000 }).trim();
            const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(version);
            if (m) {
                const verDate = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
                ageDays = Math.floor((Date.now() - verDate.getTime()) / (1000 * 60 * 60 * 24));
                outdated = ageDays > 30;
            }
        } catch (_) {}

        let jsRuntime = null;
        if (process.execPath && fs.existsSync(process.execPath)) {
            jsRuntime = `node ${process.version}`;
        } else {
            try {
                const denoVer = execFileSync('deno', ['--version'], { encoding: 'utf8', timeout: 2000 }).split('\n')[0];
                jsRuntime = denoVer;
            } catch (_) {}
        }

        ytdlpHealth = { version, outdated, ageDays, jsRuntime };
        if (outdated) {
            Logger.warn('yt-dlp', `Version ${version} is ${ageDays} days old (>30 days). Run "npm run postinstall" or "yt-dlp -U" to update.`);
        } else {
            Logger.info('yt-dlp', `Version ${version} | JS runtime: ${jsRuntime || 'MISSING'}`);
        }
        if (!jsRuntime) {
            Logger.warn('yt-dlp', 'No supported JavaScript runtime (Node/Deno) detected for yt-dlp.');
        }

        // Optional non-blocking auto-update (enabled by default unless YTDLP_AUTO_UPDATE=false)
        if (process.env.YTDLP_AUTO_UPDATE !== 'false' && fs.existsSync(ytdlpBin)) {
            const { execFile } = require('child_process');
            execFile(ytdlpBin, ['-U'], { timeout: 25000 }, (err) => {
                if (err) {
                    Logger.warn('yt-dlp', `Auto-update check failed: ${err.message}`);
                } else {
                    try {
                        const updatedVer = execFileSync(ytdlpBin, ['--version'], { encoding: 'utf8', timeout: 4000 }).trim();
                        if (updatedVer && updatedVer !== version) {
                            ytdlpHealth.version = updatedVer;
                            ytdlpHealth.outdated = false;
                            Logger.info('yt-dlp', `Auto-updated yt-dlp to ${updatedVer}`);
                        }
                    } catch (_) {}
                }
            });
        }
        return ytdlpHealth;
    }

    static getHealthStatus() {
        return { ...ytdlpHealth };
    }

    // yt-dlp shared options builder with safe fallback format & optional cookie support
    static getYtDlpOptions(extraOptions = {}) {
        const baseOptions = {
            noCheckCertificates: true,
            noWarnings: true,
            retries: 3,
            fragmentRetries: 3,
            format: 'bestaudio/best',
            ffmpegLocation: ffmpegPath,
            jsRuntimes: `node:${process.execPath}`,
            addHeader: [
                'referer:youtube.com',
                'user-agent:Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            ],
            ...extraOptions
        };

        const cookiePath = process.env.YT_COOKIES_PATH || config.ytdl.cookiesFile;
        if (config.ytdl.poToken) {
            baseOptions.extractorArgs = `youtube:po_token=web+${config.ytdl.poToken};player_client=web`;
        } else if (config.ytdl.cookiesFromBrowser) {
            baseOptions.cookiesFromBrowser = config.ytdl.cookiesFromBrowser;
        } else if (cookiePath && fs.existsSync(cookiePath)) {
            baseOptions.cookies = cookiePath;
        }

        return baseOptions;
    }

    /**
     * Executes yt-dlp with up to 2 retries across player clients & safe format fallback.
     */
    static async executeWithClientFallback(url, extraOptions = {}) {
        const crypto = require('crypto');
        const Logger = require('./utils/Logger');

        const cachedFail = this.isVideoFailed(url);
        if (cachedFail) {
            const err = new Error(`Couldn't play this track (restricted or unavailable) [ID: ${cachedFail.errorId}]`);
            err.errorId = cachedFail.errorId;
            err.isUnavailable = true;
            throw err;
        }

        const clients = [null, 'tv', 'web', 'android'];
        let lastErr = null;

        for (let attempt = 0; attempt < clients.length; attempt++) {
            const clientName = clients[attempt];
            const opts = this.getYtDlpOptions({
                noPlaylist: true,
                ...extraOptions,
                format: 'bestaudio/best'
            });
            if (clientName && !opts.extractorArgs) {
                opts.extractorArgs = `youtube:player_client=${clientName}`;
            }

            try {
                return await this.executeYtDlp(url, opts);
            } catch (err) {
                lastErr = err;
                if (attempt < clients.length - 1) {
                    await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
                }
            }
        }

        const errorId = crypto.randomUUID().slice(0, 8);
        const rawStderr = lastErr?.stderr || lastErr?.message || String(lastErr);
        Logger.error('yt-dlp', `[ErrorID: ${errorId}] Failed extracting ${url}`, rawStderr);
        this.markVideoFailed(url, errorId, rawStderr.slice(0, 200));

        const wrapped = new Error(`Couldn't play this track (restricted or unavailable) [ID: ${errorId}]`);
        wrapped.errorId = errorId;
        wrapped.isUnavailable = true;
        throw wrapped;
    }

    /**
     * Checks if a string or URL belongs to Spotify.
     * @param {string} url
     * @returns {boolean}
     */
    static isSpotifyUrl(url) {
        if (!url || typeof url !== 'string') return false;
        return url.includes('open.spotify.com') || url.includes('spotify.com') || url.startsWith('spotify:');
    }

    /**
     * Safe wrapper for yt-dlp execution to ensure Spotify URLs NEVER reach yt-dlp.
     */
    static async executeYtDlp(target, options) {
        if (typeof target === 'string' && YouTube.isSpotifyUrl(target)) {
            console.error('[Spotify] BUG: raw Spotify URL reached audio extractor:', target);
            throw new Error('[Spotify] Cannot download or extract Spotify audio directly via yt-dlp');
        }
        return await youtubedl(target, options);
    }


    /**
     * Formats a raw yt-dlp search entry into a normalized Track object.
     */
    static formatEntry(item, guildId = null) {
        if (!item) return null;
        const id = item.id;
        const url = item.webpage_url || item.url || (id ? `https://www.youtube.com/watch?v=${id}` : null);
        const title = item.title || item.fulltitle;
        if (!url || !title) return null;

        return {
            title: title,
            artist: item.uploader || item.channel || 'Unknown Artist',
            url: url,
            duration: item.duration || 0,
            thumbnail: item.thumbnail || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null),
            platform: 'youtube',
            requestedSource: 'youtube',
            metadataSource: 'youtube',
            playbackSource: 'youtube',
            sourcePlatform: 'youtube',
            youtubeUrl: url,
            youtubeId: id,
            type: 'track',
            id: id,
            views: item.view_count,
            uploadDate: item.upload_date,
            description: item.description,
        };
    }

    /**
     * Converts a Lavalink Track object into the project's normalized track format.
     * @param {object} item Lavalink track object
     * @returns {object|null}
     */
    static formatLavalinkTrack(item) {
        if (!item || !item.info) return null;
        const info = item.info;
        if (!info.title) return null;

        const id = info.identifier || '';
        const url = info.uri || (id ? `https://www.youtube.com/watch?v=${id}` : '');
        const durationSec = typeof info.length === 'number' ? Math.round(info.length / 1000) : 0;
        const thumbnail = info.artworkUrl || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null);

        return {
            title: info.title,
            artist: info.author || 'Unknown Artist',
            url: url,
            duration: durationSec,
            thumbnail: thumbnail,
            platform: 'youtube',
            requestedSource: 'youtube',
            metadataSource: 'youtube',
            playbackSource: 'youtube',
            sourcePlatform: 'youtube',
            youtubeUrl: url,
            youtubeId: id,
            type: 'track',
            id: id,
            encoded: item.encoded || null,
        };
    }

    static async search(query, limit = 1, guildId = null) {
        try {
            if (!query || typeof query !== 'string') return [];

            // Spotify URLs must NEVER be sent to YouTube audio extractor / yt-dlp
            if (this.isSpotifyUrl(query)) {
                console.error('[Spotify] BUG: raw Spotify URL reached audio extractor:', query);
                const SpotifyManager = require('./SpotifyManager');
                return await SpotifyManager.getFromURL(query, guildId);
            }

            // If it's already a YouTube URL, get info directly (Preserve existing behavior)
            if (this.isYouTubeURL(query)) {
                const info = await this.getInfo(query, guildId);
                return info ? [info] : [];
            }


            // Normalize key for search cache: normalized query + limit
            const normalizedQuery = query.toLowerCase().trim().replace(/\s+/g, ' ');
            const cacheKey = `${normalizedQuery}::${limit}`;

            // Check per-process memory cache first (TTL: 60s)
            const cached = searchMemoryCache.get(cacheKey);
            if (cached && (Date.now() - cached.timestamp < SEARCH_CACHE_TTL)) {
                return cached.results.map(t => ({ ...t }));
            }

            // In-flight deduplication: prevent duplicate simultaneous searches
            if (searchInFlight.has(cacheKey)) {
                const inFlightResults = await searchInFlight.get(cacheKey);
                return inFlightResults ? inFlightResults.map(t => ({ ...t })) : [];
            }

            // Execute search with Promise deduplication & multi-layer fallback
            const searchPromise = (async () => {
                const LavalinkManager = require('./LavalinkManager');
                const YouTubeHealth = require('./YouTubeHealth');
                const SoundCloud = require('./SoundCloud');

                const tryLavalinkPrefix = async (prefix) => {
                    if (!LavalinkManager.isNodeReady()) return [];
                    try {
                        const res = await Promise.race([
                            LavalinkManager.resolve(`${prefix}:${query}`),
                            new Promise((_, reject) => setTimeout(() => reject(new Error('Lavalink search timeout')), 2000))
                        ]);
                        const items = Array.isArray(res?.data) ? res.data : (res?.data?.tracks || res?.tracks || []);
                        if (items.length > 0) {
                            const tracks = [];
                            const max = Math.min(items.length, limit);
                            for (let i = 0; i < max; i++) {
                                const formatted = this.formatLavalinkTrack(items[i]);
                                if (formatted) tracks.push(formatted);
                            }
                            return tracks;
                        }
                    } catch (_) {}
                    return [];
                };

                // If YouTube is currently degraded, prefer SoundCloud first for plain-text queries
                if (YouTubeHealth.isDegraded()) {
                    const scLavalink = await tryLavalinkPrefix('scsearch');
                    if (scLavalink.length > 0) return scLavalink;
                    try {
                        const scDirect = await SoundCloud.search(query, limit);
                        if (Array.isArray(scDirect) && scDirect.length > 0) return scDirect;
                    } catch (_) {}
                }

                // Normal order: Lavalink ytsearch -> ytmsearch -> scsearch -> yt-dlp -> SoundCloud
                if (LavalinkManager.isNodeReady()) {
                    const startTs = Date.now();
                    const ytTracks = await tryLavalinkPrefix('ytsearch');
                    if (ytTracks.length > 0) {
                        YouTubeHealth.recordSuccess('lavalink-youtube');
                        if (isDebug) console.log(`[Search] "${query}" → Lavalink ytsearch: ${Date.now() - startTs}ms`);
                        return ytTracks;
                    }
                    const ytmTracks = await tryLavalinkPrefix('ytmsearch');
                    if (ytmTracks.length > 0) {
                        YouTubeHealth.recordSuccess('lavalink-ytmusic');
                        return ytmTracks;
                    }
                    YouTubeHealth.recordFailure('Lavalink ytsearch & ytmsearch returned no results');

                    const scTracks = await tryLavalinkPrefix('scsearch');
                    if (scTracks.length > 0) return scTracks;
                }

                // Fallback path: yt-dlp search
                const startFallbackTs = Date.now();
                const fallbackResults = await this.searchYtDlp(query, limit, guildId);
                if (fallbackResults.length > 0) {
                    YouTubeHealth.recordSuccess('yt-dlp');
                    if (isDebug) console.log(`[Search] "${query}" → yt-dlp fallback: ${Date.now() - startFallbackTs}ms`);
                    return fallbackResults;
                }

                // Final fallback: SoundCloud via yt-dlp
                try {
                    const scFallback = await SoundCloud.search(query, limit);
                    if (Array.isArray(scFallback) && scFallback.length > 0) return scFallback;
                } catch (_) {}
                return [];
            })();

            searchInFlight.set(cacheKey, searchPromise);

            try {
                const results = await searchPromise;
                if (Array.isArray(results) && results.length > 0) {
                    searchMemoryCache.set(cacheKey, {
                        results: results.map(t => ({ ...t })),
                        timestamp: Date.now()
                    });

                    // Sync with legacy SearchCache for limit === 1 compatibility
                    if (limit === 1 && results[0]) {
                        SearchCache.set(query, results[0]);
                    }
                }
                return results ? results.map(t => ({ ...t })) : [];
            } finally {
                searchInFlight.delete(cacheKey);
            }

        } catch (error) {
            console.error('[YouTube] search() failed:', error.message || error);
            return [];
        }
    }

    /**
     * Legacy search using yt-dlp fallback when Lavalink is unavailable or fails.
     */
    static async searchYtDlp(query, limit = 1, guildId = null) {
        if (this.isSpotifyUrl(query)) {
            console.error('[Spotify] BUG: raw Spotify URL reached audio extractor:', query);
            const SpotifyManager = require('./SpotifyManager');
            return await SpotifyManager.getFromURL(query, guildId);
        }

        if (limit === 1) {

            // 1. Primary search: 1 result
            const primaryQuery = `ytsearch1:${query}`;
            try {
                const results = await searchMetadata(primaryQuery, this.getYtDlpOptions({
                    dumpSingleJson: true,
                    flatPlaylist: true,
                }));
                if (results?.entries?.length > 0) {
                    const track = this.formatEntry(results.entries[0], guildId);
                    if (track) return [track];
                }
            } catch (err) {
                // Will try fallback
            }

            // 2. Maximum ONE fallback search if primary produced no valid result
            const norm = query.toLowerCase();
            const fallbackTerm = norm.includes('song') || norm.includes('music')
                ? `${query} audio`
                : `${query} song`;

            try {
                const fallbackResults = await searchMetadata(`ytsearch1:${fallbackTerm}`, this.getYtDlpOptions({
                    dumpSingleJson: true,
                    flatPlaylist: true,
                }));
                if (fallbackResults?.entries?.length > 0) {
                    const track = this.formatEntry(fallbackResults.entries[0], guildId);
                    if (track) return [track];
                }
            } catch (err) {
                // Fallback also failed
            }

            return [];
        }

        // Multi-result search (limit > 1)
        const searchQuery = `ytsearch${limit}:${query}`;
        const results = await searchMetadata(searchQuery, this.getYtDlpOptions({
            dumpSingleJson: true,
            flatPlaylist: true,
        }));

        if (!results || !results.entries) {
            return [];
        }

        const extracting = performance.now();
        const tracks = [];
        for (const item of results.entries.slice(0, limit)) {
            const track = this.formatEntry(item, guildId);
            if (track) {
                tracks.push(track);
            }
        }

        const metrics = require('./services/PlaybackMetrics');
        metrics.record('candidateExtraction', metrics.currentId(), performance.now() - extracting);
        return tracks;
    }

    static async getInfo(url, guildId = null) {
        try {
            if (!url) return null;

            // Internal guard: Spotify URLs must NEVER reach yt-dlp for info extraction
            if (this.isSpotifyUrl(url)) {
                console.error('[Spotify] BUG: raw Spotify URL reached audio extractor:', url);
                const SpotifyManager = require('./SpotifyManager');
                const tracks = await SpotifyManager.getFromURL(url, guildId);
                if (!tracks || tracks.length === 0) return null;
                const track = tracks[0];
                if (!track.youtubeUrl || this.isSpotifyUrl(track.youtubeUrl)) {
                    await SpotifyManager.resolveYouTubeTrack(track, guildId);
                }
                return track;
            }

            let info = null;
            try {
                info = await this.executeWithClientFallback(url, {
                    dumpSingleJson: true,
                    skipDownload: true,
                    noPlaylist: true,
                    preferFreeFormats: true,
                });
            } catch (_) {
                info = null;
            }

            if (!info) {
                // Fast oEmbed fallback when yt-dlp cannot extract metadata directly
                const videoId = this.extractVideoId(url);
                if (videoId) {
                    try {
                        const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
                        const res = await fetch(
                            `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
                            { signal: AbortSignal.timeout(3000) }
                        );
                        if (res.ok) {
                            const oembed = await res.json();
                            if (oembed?.title) {
                                return {
                                    title: oembed.title,
                                    artist: oembed.author_name || 'Unknown Artist',
                                    url: canonicalUrl,
                                    youtubeUrl: canonicalUrl,
                                    duration: 0,
                                    thumbnail: oembed.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                                    platform: 'youtube',
                                    type: 'track',
                                    id: videoId
                                };
                            }
                        }
                    } catch (_) {}
                }
                const errorMsg = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.no_info_returned') : 'No info returned from youtube-dl';
                throw new Error(errorMsg);
            }

            const unknownTitle = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.unknown_title') : 'Unknown Title';
            const unknownArtist = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.unknown_artist') : 'Unknown Artist';

            const track = {
                title: info.title || unknownTitle,
                artist: info.uploader || info.channel || unknownArtist,
                url: info.webpage_url || url,
                duration: info.duration || 0,
                thumbnail: info.thumbnail || info.thumbnails?.[0]?.url,
                platform: 'youtube',
                type: 'track',
                id: info.id,
                views: info.view_count,
                uploadDate: info.upload_date,
                description: info.description,
                formats: info.formats,
            };


            return track;

        } catch (error) {
            console.error('[YouTube] getInfo() failed:', error.message || error);
            return null;
        }
    }

    static async getStream(url, guildId = null, startSeconds = 0) {
        try {
            if (!url) {
                const errorMsg = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.url_required') : 'URL is required';
                throw new Error(errorMsg);
            }

            // Internal guard: Spotify URLs must NEVER be sent to yt-dlp
            if (this.isSpotifyUrl(url)) {
                console.error('[Spotify] BUG: raw Spotify URL reached audio extractor:', url);
                const SpotifyManager = require('./SpotifyManager');
                const tracks = await SpotifyManager.getFromURL(url, guildId);
                if (!tracks || tracks.length === 0) {
                    throw new Error("Couldn't find a playable version of this Spotify track.");
                }
                const targetTrack = tracks[0];
                let resolvedUrl = targetTrack.playbackUrl || targetTrack.youtubeUrl;
                if (!resolvedUrl || this.isSpotifyUrl(resolvedUrl)) {
                    resolvedUrl = await SpotifyManager.resolveYouTubeTrack(targetTrack, guildId);
                }
                if (!resolvedUrl || this.isSpotifyUrl(resolvedUrl)) {
                    throw new Error("Couldn't find a playable version of this Spotify track.");
                }
                return await this.getStream(resolvedUrl, guildId, startSeconds);
            }

            // Get stream URL with safe fallback chain (up to 2 retries across player clients)
            const info = await this.executeWithClientFallback(url, {
                dumpSingleJson: true,
                format: 'bestaudio/best',
            });


            if (!info || !info.url) {
                const errorMsg = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.no_stream_url') : 'No stream URL found';
                throw new Error(errorMsg);
            }

            const baseUrl = info.url;
            const canSeek = /googlevideo\.com/i.test(baseUrl);
            let finalUrl = baseUrl;

            const seekSeconds = Math.max(0, Number(startSeconds) || 0);
            if (seekSeconds > 0 && canSeek) {
                const startMs = Math.floor(seekSeconds * 1000);
                const separator = baseUrl.includes('?') ? '&' : '?';
                finalUrl = `${baseUrl}${separator}begin=${startMs}`;
            }

            return {
                url: finalUrl,
                rawUrl: baseUrl,
                type: info.acodec && info.acodec.includes('opus') ? 'opus' : 'arbitrary',
                duration: info.duration || 0,
                bitrate: info.abr || info.tbr || 0,
                canSeek,
                format: info.format,
                httpHeaders: info.http_headers || {}
            };

        } catch (error) {
            throw error;
        }
    }

    static async getPlaylist(url, guildId = null) {
        try {
            if (!url) return null;

            // Internal guard: Spotify URLs must NEVER be passed to yt-dlp playlist extraction
            if (this.isSpotifyUrl(url)) {
                console.error('[Spotify] BUG: raw Spotify URL reached audio extractor:', url);
                const SpotifyManager = require('./SpotifyManager');
                const { type, id } = SpotifyManager.parseSpotifyUrl(url);
                if (type === 'playlist' || type === 'album' || type === 'artist') {
                    const res = type === 'playlist'
                        ? await SpotifyManager.getPlaylist(id)
                        : (type === 'album' ? await SpotifyManager.getAlbum(id) : await SpotifyManager.getArtistTopTracks(id));
                    return {
                        title: res?.info?.name || 'Spotify Playlist',
                        tracks: res?.tracks || [],
                        totalTracks: res?.tracks?.length || 0,
                        url: url,
                        platform: 'spotify',
                        type: 'playlist'
                    };
                }
                return null;
            }

            const info = await this.executeYtDlp(url, this.getYtDlpOptions({
                dumpSingleJson: true,
                flatPlaylist: true,
                skipDownload: true,
            }));


            if (!info) {
                const errorMsg = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.no_playlist_info') : 'No playlist info found';
                throw new Error(errorMsg);
            }

            if (!info.entries || info.entries.length === 0) {
                const errorMsg = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.no_playlist_entries') : 'No playlist entries found';
                throw new Error(errorMsg);
            }

            const unknownTitle = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.unknown_title') : 'Unknown Title';
            const unknownArtist = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.unknown_artist') : 'Unknown Artist';

            const tracks = [];
            for (const entry of info.entries.slice(0, config.bot.maxPlaylistSize)) {
                if (entry && (entry.id || entry.url)) {
                    try {
                        const track = {
                            title: entry.title || entry.fulltitle || unknownTitle,
                            artist: entry.uploader || entry.channel || entry.uploader_id || unknownArtist,
                            url: entry.webpage_url || entry.url || (entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : null),
                            duration: entry.duration || 0,
                            thumbnail: entry.thumbnail || entry.thumbnails?.[0]?.url,
                            platform: 'youtube',
                            type: 'track',
                            id: entry.id,
                        };

                        if (track.url) {
                            tracks.push(track);
                        }
                    } catch (entryError) {
                        continue;
                    }
                }
            }

            if (tracks.length === 0) {
                const errorMsg = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.no_valid_tracks') : 'No valid tracks found in playlist';
                throw new Error(errorMsg);
            }

            const unknownPlaylist = guildId ? await LanguageManager.getTranslation(guildId, 'youtube.unknown_playlist') : 'Unknown Playlist';

            return {
                title: info.title || unknownPlaylist,
                tracks: tracks,
                totalTracks: info.playlist_count || tracks.length,
                url: url,
                platform: 'youtube',
                type: 'playlist',
            };

        } catch (error) {
            console.error('[YouTube] getPlaylist() failed:', error.message || error);
            return null;
        }
    }

    static isYouTubeURL(url) {
        if (!url || typeof url !== 'string') return false;
        const patterns = [
            /^https?:\/\/(www\.|m\.|music\.)?(youtube\.com\/(watch\?.*v=|shorts\/|live\/|playlist\?list=)|youtu\.be\/)/,
            /^https?:\/\/(www\.)?youtube\.com\/embed\/[a-zA-Z0-9_-]+/,
            /^https?:\/\/(www\.)?youtube\.com\/v\/[a-zA-Z0-9_-]+/,
        ];
        return patterns.some(pattern => pattern.test(url));
    }

    static isPlaylist(url) {
        return url.includes('list=') &&
            (url.includes('youtube.com/playlist') ||
                url.includes('youtube.com/watch') ||
                url.includes('youtu.be'));
    }

    static parseDuration(durationString) {
        if (!durationString) return 0;

        // Handle formats like "3:45", "1:23:45", etc.
        const parts = durationString.split(':').reverse();
        let seconds = 0;

        for (let i = 0; i < parts.length; i++) {
            seconds += parseInt(parts[i]) * Math.pow(60, i);
        }

        return seconds;
    }

    static formatDuration(seconds) {
        if (!seconds || seconds === 0) return '0:00';

        // Ensure we work with integers to avoid floating point errors
        const totalSeconds = Math.floor(Number(seconds) || 0);
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const remainingSeconds = totalSeconds % 60;

        if (hours > 0) {
            return `${hours}:${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`;
        } else {
            return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
        }
    }

    static async getRelatedVideos(videoId, limit = 5) {
        try {
            // This would implement getting related videos
            // For now, return empty array as YouTube API v3 doesn't provide related videos

            return [];
        } catch (error) {
            return [];
        }
    }

    static extractVideoId(url) {
        if (!url || typeof url !== 'string') return null;
        const match = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        return match ? match[1] : null;
    }

    static extractPlaylistId(url) {
        const match = url.match(/[&?]list=([a-zA-Z0-9_-]+)/);
        return match ? match[1] : null;
    }

    static createThumbnailUrl(videoId, quality = 'maxresdefault') {
        return `https://img.youtube.com/vi/${videoId}/${quality}.jpg`;
    }

    static createVideoUrl(videoId) {
        return `https://www.youtube.com/watch?v=${videoId}`;
    }

    static async validateUrl(url) {
        try {
            if (!this.isYouTubeURL(url) || this.isSpotifyUrl(url)) {
                return false;
            }

            // Try to get basic info to validate
            const info = await this.executeYtDlp(url, this.getYtDlpOptions({
                dumpSingleJson: true,
                skipDownload: true,
            }));


            return !!info && !!info.title;
        } catch (error) {
            return false;
        }
    }
}

module.exports = YouTube;
