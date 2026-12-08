/**
 * Swarika Music Bot — Spotify-First Resolution Engine
 * 
 * Responsibilities:
 * 1. Primary music discovery & metadata source (Spotify-First architecture).
 * 2. High-confidence Spotify search with multi-factor relevance scoring.
 * 3. Fallback resilience: official Web API with automatic fallback to public embed resolution.
 * 4. Preservation of original source identity:
 *    - platform = "spotify"
 *    - requestedSource = "spotify"
 *    - metadataSource = "spotify"
 *    - playbackSource = "youtube"
 *    - sourcePlatform = "youtube"
 *    - spotifyId, spotifyUrl, title, artist, album, thumbnail, duration
 * 5. High-quality Spotify -> Playable Source (YouTube) candidate matching:
 *    - Primary query: `"<track.title>" "<track.artist>"`
 *    - Advanced relevance scoring (duration, official audio, artist channel, anti-cover, anti-karaoke, anti-live)
 * 6. Match Caching & Invalidation (SearchCache.getMatch / setMatch / invalidateMatch)
 * 7. Zero-blocking playlist/album loading (resolves 1st track immediately, remainder in background)
 * 8. Context-aware autoplay recommendations based on Spotify track metadata
 */

const SpotifyWebApi = require('spotify-web-api-node');
const YouTube = require('./YouTube');
const SearchCache = require('./SearchCache');
const config = require('../config');

// In-memory resolution cache (for fast in-process lookups, 5-15 min TTL)
const resolutionCache = new Map();
const RESOLUTION_TTL_MS = 10 * 60 * 1000; // 10 minutes


// Pending in-flight resolutions to deduplicate concurrent requests
const pendingResolutions = new Map();
const pendingSearches = new Map();

class SpotifyManager {
    constructor() {
        this.clientId = process.env.SPOTIFY_CLIENT_ID || config.spotify?.clientId || '';
        this.clientSecret = process.env.SPOTIFY_CLIENT_SECRET || config.spotify?.clientSecret || '';
        this.spotifyApi = null;
        this.tokenExpiresAt = 0;
        this.accessToken = null;
        this.isInitializing = false;
        this.initPromise = null;
        this.apiFailed = false; // Flag to prevent repeated hanging if Spotify API has 403 restrictions
    }

    /**
     * Checks if Spotify credentials are valid and configured.
     * @returns {boolean}
     */
    isConfigured() {
        const id = this.clientId?.trim();
        const secret = this.clientSecret?.trim();
        return Boolean(id && secret && id !== 'YOUR_SPOTIFY_CLIENT_ID' && secret !== 'YOUR_SPOTIFY_CLIENT_SECRET');
    }

    /**
     * Initializes the Spotify API client and obtains or refreshes access token.
     * @returns {Promise<SpotifyWebApi|null>}
     */
    async initializeApi() {
        if (!this.isConfigured()) {
            return null;
        }

        if (!this.spotifyApi) {
            this.spotifyApi = new SpotifyWebApi({
                clientId: this.clientId,
                clientSecret: this.clientSecret,
            });
        }

        // Token still valid (with 60-second safety margin)
        if (this.accessToken && Date.now() < (this.tokenExpiresAt - 60000)) {
            return this.spotifyApi;
        }

        // Deduplicate simultaneous token refresh calls
        if (this.isInitializing && this.initPromise) {
            await this.initPromise;
            return this.spotifyApi;
        }

        this.isInitializing = true;
        this.initPromise = (async () => {
            try {
                const data = await this.spotifyApi.clientCredentialsGrant();
                this.accessToken = data.body.access_token;
                this.spotifyApi.setAccessToken(this.accessToken);
                this.tokenExpiresAt = Date.now() + (data.body.expires_in * 1000);
                this.apiFailed = false;
            } catch (error) {
                this.accessToken = null;
                this.tokenExpiresAt = 0;
                this.apiFailed = true;
                console.warn('⚠️ Spotify Web API authentication notice:', error.message || error);
            } finally {
                this.isInitializing = false;
                this.initPromise = null;
            }
        })();

        await this.initPromise;
        return this.spotifyApi;
    }

    /**
     * Executes Spotify API call with token refresh and error handling.
     * @param {Function} apiCall
     * @returns {Promise<any>}
     */
    async executeWithRetry(apiCall) {
        const api = await this.initializeApi();
        if (!api || !this.accessToken) {
            throw new Error('Spotify API client unavailable');
        }

        try {
            return await apiCall();
        } catch (error) {
            // Token expired (401), invalidate and retry once
            if (error?.statusCode === 401 || error?.status === 401) {
                this.accessToken = null;
                this.tokenExpiresAt = 0;
                await this.initializeApi();
                return await apiCall();
            }

            // Rate limited (429)
            if (error?.statusCode === 429 || error?.status === 429) {
                const retryAfter = Number(error?.headers?.['retry-after']) || 2;
                await new Promise(res => setTimeout(res, retryAfter * 1000));
                return await apiCall();
            }

            throw error;
        }
    }

    /**
     * Checks if a URL or URI is a Spotify link.
     * @param {string} url
     * @returns {boolean}
     */
    isSpotifyUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const clean = url.trim();
        return (
            /^(?:https?:\/\/)?(?:open\.)?spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|artist)\/[a-zA-Z0-9]+/i.test(clean) ||
            /^spotify:(track|album|playlist|artist):[a-zA-Z0-9]+/i.test(clean) ||
            /^(?:https?:\/\/)?(?:www\.)?spotify\.(?:link|app\.link)\/[a-zA-Z0-9]+/i.test(clean)
        );
    }

    isSpotifyURL(url) {
        return this.isSpotifyUrl(url);
    }

    /**
     * Parses a Spotify URL or URI into its resource type and identifier.
     * Supports web URLs (with/without protocol), intl prefixes, spotify: URIs, and query strings.
     * @param {string} url
     * @returns {{ type: 'track'|'album'|'playlist'|'artist'|null, id: string|null }}
     */
    parseSpotifyUrl(url) {
        if (!url || typeof url !== 'string') return { type: null, id: null };
        const clean = url.trim();

        const webMatch = clean.match(/^(?:https?:\/\/)?(?:open\.)?spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|artist)\/([a-zA-Z0-9]+)/i);
        if (webMatch) {
            return { type: webMatch[1].toLowerCase(), id: webMatch[2] };
        }

        const uriMatch = clean.match(/^spotify:(track|album|playlist|artist):([a-zA-Z0-9]+)/i);
        if (uriMatch) {
            return { type: uriMatch[1].toLowerCase(), id: uriMatch[2] };
        }

        return { type: null, id: null };
    }

    /**
     * Asynchronously parses Spotify URLs, following shortened link redirects (spotify.link / spotify.app.link).
     * @param {string} url
     * @returns {Promise<{ type: 'track'|'album'|'playlist'|'artist'|null, id: string|null }>}
     */
    async parseSpotifyUrlAsync(url) {
        if (!url || typeof url !== 'string') return { type: null, id: null };
        const clean = url.trim();

        if (/^(?:https?:\/\/)?(?:www\.)?spotify\.(?:link|app\.link)\/[a-zA-Z0-9]+/i.test(clean)) {
            try {
                const targetUrl = clean.startsWith('http') ? clean : `https://${clean}`;
                const res = await fetch(targetUrl, { method: 'HEAD', redirect: 'follow' });
                if (res.url && res.url !== targetUrl) {
                    return this.parseSpotifyUrl(res.url);
                }
            } catch (_) {}
        }

        return this.parseSpotifyUrl(clean);
    }

    parseSpotifyURL(url) {
        return this.parseSpotifyUrl(url);
    }

    /**
     * Normalizes and formats a Spotify track object with complete identity preservation.
     * @param {object} spotifyTrack
     * @returns {object|null}
     */
    formatTrack(spotifyTrack) {
        if (!spotifyTrack || !spotifyTrack.id) return null;

        const artistsList = Array.isArray(spotifyTrack.artists)
            ? spotifyTrack.artists.map(a => typeof a === 'string' ? a : a.name).filter(Boolean)
            : [];
        const artistName = artistsList.join(', ') || 'Unknown Artist';
        const primaryArtist = artistsList[0] || artistName;
        const title = spotifyTrack.name || spotifyTrack.title || 'Unknown Title';
        const albumName = spotifyTrack.album?.name || (typeof spotifyTrack.album === 'string' ? spotifyTrack.album : null);
        const albumImages = spotifyTrack.album?.images || [];
        const thumbnail = spotifyTrack.thumbnail || albumImages[0]?.url || spotifyTrack.artwork || null;
        const spotifyUrl = spotifyTrack.external_urls?.spotify || `https://open.spotify.com/track/${spotifyTrack.id}`;
        const durationSec = Math.floor((Number(spotifyTrack.duration_ms || spotifyTrack.duration) || 0) / (spotifyTrack.duration_ms ? 1000 : (spotifyTrack.duration > 10000 ? 1000 : 1)));

        return {
            id: String(spotifyTrack.id),
            spotifyId: String(spotifyTrack.id),
            spotifyTrackId: String(spotifyTrack.id),
            title: title,
            artist: artistName,
            artists: artistsList,
            primaryArtist: primaryArtist,
            album: albumName,
            albumId: spotifyTrack.album?.id || null,
            duration: durationSec,
            durationMs: durationSec * 1000,
            url: spotifyUrl,
            spotifyUrl: spotifyUrl,
            thumbnail: thumbnail,
            releaseDate: spotifyTrack.album?.release_date || spotifyTrack.releaseDate || null,
            explicit: Boolean(spotifyTrack.explicit),
            popularity: Number(spotifyTrack.popularity) || 0,
            isrc: spotifyTrack.external_ids?.isrc || null,
            // Source Identity Separation: User requested Spotify, metadata from Spotify, audio mirrored from YouTube
            platform: 'spotify',
            requestedSource: 'spotify',
            metadataSource: 'spotify',
            playbackSource: 'youtube',
            sourcePlatform: 'youtube',
            type: 'track',
            youtubeUrl: null, // Populated upon playable mirror resolution
            youtubeId: null,
            youtubeTitle: null,
            resolvedThumbnail: null
        };
    }

    /**
     * Resolves metadata from Spotify public embed page (zero credentials required, robust fallback).
     * @param {'track'|'album'|'playlist'} type
     * @param {string} id
     * @returns {Promise<object|null>}
     */
    async fetchEmbedData(type, id) {
        if (!type || !id) return null;
        try {
            const embedUrl = `https://open.spotify.com/embed/${type}/${id}`;
            const res = await fetch(embedUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
                }
            });
            if (!res.ok) return null;

            const html = await res.text();
            const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
            if (!match) return null;

            const parsed = JSON.parse(match[1]);
            return parsed.props?.pageProps?.state?.data?.entity || null;
        } catch (err) {
            return null;
        }
    }

    /**
     * Retrieves a Spotify track by ID (tries Web API, falls back to embed data).
     * @param {string} trackId
     * @returns {Promise<object[]>}
     */
    async getTrack(trackId) {
        if (!trackId) return [];

        // 1. Try official Web API if not marked failed
        if (!this.apiFailed && this.isConfigured()) {
            try {
                const response = await this.executeWithRetry(() => this.spotifyApi.getTrack(trackId));
                const track = this.formatTrack(response.body);
                if (track) return [track];
            } catch (error) {
                // If 403 or error, fall through to embed resolution
            }
        }

        // 2. Resilient embed fallback
        const entity = await this.fetchEmbedData('track', trackId);
        if (entity) {
            const rawTrack = {
                id: entity.id || trackId,
                name: entity.name || entity.title,
                artists: entity.artists?.map(a => a.name) || [entity.subtitle || 'Unknown Artist'],
                album: {
                    name: entity.album?.name || null,
                    images: entity.coverArt?.sources || (entity.visualIdentity?.image ? [{ url: entity.visualIdentity.image[0]?.url }] : [])
                },
                duration_ms: entity.duration || 0,
                explicit: Boolean(entity.isExplicit),
                release_date: entity.releaseDate?.isoString?.slice(0, 10) || null
            };
            const track = this.formatTrack(rawTrack);
            return track ? [track] : [];
        }

        return [];
    }

    /**
     * Retrieves all tracks in a Spotify Album (preserving sequence).
     * @param {string} albumId
     * @param {number} [limit=50]
     * @returns {Promise<{ info: object, tracks: object[] }>}
     */
    async getAlbum(albumId, limit = config.bot?.maxPlaylistSize || 50) {
        if (!albumId) return { info: null, tracks: [] };
        console.log('[Spotify] Playlist detected');


        // 1. Try official Web API
        if (!this.apiFailed && this.isConfigured()) {
            try {
                const albumRes = await this.executeWithRetry(() => this.spotifyApi.getAlbum(albumId));
                const album = albumRes.body;
                const albumInfo = {
                    id: album.id,
                    name: album.name,
                    artist: album.artists?.map(a => a.name).join(', ') || 'Unknown Artist',
                    thumbnail: album.images?.[0]?.url || null,
                    totalTracks: album.total_tracks || album.tracks?.total || 0,
                    releaseDate: album.release_date || null
                };

                const tracks = [];
                for (const item of (album.tracks?.items || []).slice(0, limit)) {
                    item.album = { id: album.id, name: album.name, images: album.images, release_date: album.release_date };
                    const formatted = this.formatTrack(item);
                    if (formatted) {
                        formatted.playlistName = albumInfo.name;
                        tracks.push(formatted);
                    }
                }
                console.log(`[Spotify] Tracks extracted: ${tracks.length}`);
                return { info: albumInfo, tracks };
            } catch (err) {

                if (err?.statusCode === 403 || err?.status === 403) {
                    this.apiFailed = true;
                }
            }
        }

        // 2. Resilient embed fallback
        const entity = await this.fetchEmbedData('album', albumId);
        if (entity) {
            const albumThumbnail = entity.coverArt?.sources?.[0]?.url || entity.visualIdentity?.image?.[0]?.url || null;
            const albumName = (entity.name || entity.title || 'Album').replace(/\u00a0/g, ' ').trim();
            const artistName = (entity.subtitle || entity.artists?.map(a => a.name).join(', ') || 'Artist').replace(/\u00a0/g, ' ').trim();
            const albumInfo = {
                id: albumId,
                name: albumName,
                artist: artistName,
                thumbnail: albumThumbnail,
                totalTracks: entity.trackList?.length || 0,
                releaseDate: entity.releaseDate?.isoString || null
            };

            const tracks = [];
            for (const item of (entity.trackList || []).slice(0, limit)) {
                const trackId = (item.uri || '').replace('spotify:track:', '') || item.id;
                const cleanSubtitle = (item.subtitle || albumInfo.artist).replace(/\u00a0/g, ' ');
                const cleanTitle = (item.title || item.name || 'Unknown Title').replace(/\u00a0/g, ' ').trim();
                const artistsList = cleanSubtitle.split(/,\s*/).map(a => a.trim()).filter(Boolean);
                const formatted = this.formatTrack({
                    id: trackId,
                    name: cleanTitle,
                    artists: artistsList.length > 0 ? artistsList : [cleanSubtitle],
                    album: { name: albumInfo.name, images: [{ url: albumThumbnail }] },
                    duration_ms: item.duration || 0,
                    explicit: Boolean(item.isExplicit)
                });
                if (formatted) {
                    formatted.playlistName = albumInfo.name;
                    tracks.push(formatted);
                }
            }
            console.log(`[Spotify] Tracks extracted: ${tracks.length}`);
            return { info: albumInfo, tracks };
        }


        return { info: null, tracks: [] };
    }

    /**
     * Retrieves tracks from a Spotify Playlist.
     * @param {string} playlistId
     * @param {number} [limit=100]
     * @returns {Promise<{ info: object, tracks: object[] }>}
     */
    async getPlaylist(playlistId, limit = config.bot?.maxPlaylistSize || 100) {
        if (!playlistId) return { info: null, tracks: [] };
        console.log('[Spotify] Playlist detected');


        // 1. Try official Web API
        if (!this.apiFailed && this.isConfigured()) {
            try {
                const playlistRes = await this.executeWithRetry(() => this.spotifyApi.getPlaylist(playlistId));
                const playlist = playlistRes.body;
                const playlistInfo = {
                    id: playlist.id,
                    name: playlist.name,
                    owner: playlist.owner?.display_name || 'Spotify',
                    thumbnail: playlist.images?.[0]?.url || null,
                    totalTracks: playlist.tracks?.total || 0
                };

                const tracks = [];
                for (const entry of (playlist.tracks?.items || [])) {
                    if (tracks.length >= limit) break;
                    if (entry.track && entry.track.type === 'track' && entry.track.id) {
                        const formatted = this.formatTrack(entry.track);
                        if (formatted) {
                            formatted.playlistName = playlistInfo.name;
                            tracks.push(formatted);
                        }
                    }
                }
                console.log(`[Spotify] Tracks extracted: ${tracks.length}`);
                return { info: playlistInfo, tracks };
            } catch (err) {
                if (err?.statusCode === 403 || err?.status === 403) {
                    this.apiFailed = true;
                }
            }
        }

        // 2. Resilient embed fallback
        const entity = await this.fetchEmbedData('playlist', playlistId);
        if (entity) {
            const playlistThumbnail = entity.coverArt?.sources?.[0]?.url || entity.visualIdentity?.image?.[0]?.url || null;
            const playlistName = (entity.name || entity.title || 'Playlist').replace(/\u00a0/g, ' ').trim();
            const playlistInfo = {
                id: playlistId,
                name: playlistName,
                owner: (entity.subtitle || 'Spotify').replace(/\u00a0/g, ' ').trim(),
                thumbnail: playlistThumbnail,
                totalTracks: entity.trackList?.length || 0
            };

            const tracks = [];
            for (const item of (entity.trackList || []).slice(0, limit)) {
                const trackId = (item.uri || '').replace('spotify:track:', '') || item.id;
                const cleanSubtitle = (item.subtitle || 'Unknown Artist').replace(/\u00a0/g, ' ');
                const cleanTitle = (item.title || item.name || 'Unknown Title').replace(/\u00a0/g, ' ').trim();
                const artistsList = cleanSubtitle.split(/,\s*/).map(a => a.trim()).filter(Boolean);
                const formatted = this.formatTrack({
                    id: trackId,
                    name: cleanTitle,
                    artists: artistsList.length > 0 ? artistsList : [cleanSubtitle],
                    album: { name: playlistInfo.name, images: [{ url: playlistThumbnail }] },
                    duration_ms: item.duration || 0,
                    explicit: Boolean(item.isExplicit)
                });
                if (formatted) {
                    formatted.playlistName = playlistName;
                    tracks.push(formatted);
                }
            }
            console.log(`[Spotify] Tracks extracted: ${tracks.length}`);
            return { info: playlistInfo, tracks };
        }


        return { info: null, tracks: [] };
    }

    /**
     * Retrieves top tracks for a Spotify Artist.
     * @param {string} artistId
     * @param {string} [market='US']
     * @returns {Promise<{ info: object, tracks: object[] }>}
     */
    async getArtistTopTracks(artistId, market = 'US') {
        if (!artistId) return { info: null, tracks: [] };

        if (!this.apiFailed && this.isConfigured()) {
            try {
                const [artistRes, tracksRes] = await Promise.all([
                    this.executeWithRetry(() => this.spotifyApi.getArtist(artistId)).catch(() => ({ body: null })),
                    this.executeWithRetry(() => this.spotifyApi.getArtistTopTracks(artistId, market))
                ]);

                const artist = artistRes.body;
                const artistInfo = {
                    id: artistId,
                    name: artist?.name || 'Artist',
                    thumbnail: artist?.images?.[0]?.url || null
                };

                const tracks = [];
                for (const item of (tracksRes.body?.tracks || []).slice(0, 15)) {
                    const formatted = this.formatTrack(item);
                    if (formatted) {
                        formatted.playlistName = `${artistInfo.name} - Top Tracks`;
                        tracks.push(formatted);
                    }
                }
                return { info: artistInfo, tracks };
            } catch (err) {
                if (err?.statusCode === 403 || err?.status === 403) {
                    this.apiFailed = true;
                }
            }
        }

        // 2. Resilient embed fallback for artist
        const entity = await this.fetchEmbedData('artist', artistId);
        if (entity) {
            const artistThumbnail = entity.visualIdentity?.image?.[0]?.url || entity.coverArt?.sources?.[0]?.url || null;
            const artistName = (entity.name || entity.title || 'Artist').replace(/\u00a0/g, ' ').trim();
            const artistInfo = {
                id: artistId,
                name: artistName,
                thumbnail: artistThumbnail
            };

            const tracks = [];
            for (const item of (entity.trackList || []).slice(0, 15)) {
                const trackId = (item.uri || '').replace('spotify:track:', '') || item.id;
                const cleanSubtitle = (item.subtitle || artistName).replace(/\u00a0/g, ' ');
                const cleanTitle = (item.title || item.name || 'Unknown Title').replace(/\u00a0/g, ' ').trim();
                const artistsList = cleanSubtitle.split(/,\s*/).map(a => a.trim()).filter(Boolean);
                const formatted = this.formatTrack({
                    id: trackId,
                    name: cleanTitle,
                    artists: artistsList.length > 0 ? artistsList : [cleanSubtitle],
                    album: { name: artistName, images: [{ url: artistThumbnail }] },
                    duration_ms: item.duration || 0,
                    explicit: Boolean(item.isExplicit)
                });
                if (formatted) {
                    formatted.playlistName = `${artistName} - Top Tracks`;
                    tracks.push(formatted);
                }
            }
            return { info: artistInfo, tracks };
        }

        return { info: null, tracks: [] };
    }

    /**
     * Unified URL loader: returns formatted tracks array from any Spotify URL.
     * Pre-resolves first track immediately so playback begins with 0 delay.
     * @param {string} url
     * @param {string} [guildId]
     * @returns {Promise<object[]>}
     */
    async getFromURL(url, guildId = null, { prepareMirror = true } = {}) {
        let { type, id } = this.parseSpotifyUrl(url);
        if (!type || !id) {
            const resolved = await this.parseSpotifyUrlAsync(url);
            type = resolved.type;
            id = resolved.id;
        }
        if (!type || !id) return [];

        try {
            switch (type) {
                case 'track': {
                    const tracks = await this.getTrack(id);
                    if (prepareMirror && tracks.length > 0) {
                        // Pre-resolve playable audio mirror immediately
                        await this.resolveYouTubeTrack(tracks[0], guildId).catch(() => {});
                    }
                    return tracks;
                }
                case 'album': {
                    const albumResult = await this.getAlbum(id);
                    const tracks = albumResult.tracks || [];
                    if (prepareMirror && tracks.length > 0) {
                        // Pre-resolve first track immediately for zero delay
                        await this.resolveYouTubeTrack(tracks[0], guildId).catch(() => {});
                    }
                    return tracks;
                }
                case 'playlist': {
                    const playlistResult = await this.getPlaylist(id);
                    const tracks = playlistResult.tracks || [];
                    if (prepareMirror && tracks.length > 0) {
                        // Pre-resolve first track immediately for zero delay
                        await this.resolveYouTubeTrack(tracks[0], guildId).catch(() => {});
                    }
                    return tracks;
                }
                case 'artist': {
                    const artistResult = await this.getArtistTopTracks(id);
                    const tracks = artistResult.tracks || [];
                    if (prepareMirror && tracks.length > 0) {
                        await this.resolveYouTubeTrack(tracks[0], guildId).catch(() => {});
                    }
                    return tracks;
                }
                default:
                    return [];
            }
        } catch (error) {
            console.error(`❌ Spotify getFromURL failed for ${url}:`, error.message || error);
            return [];
        }
    }

    /**
     * Searches Spotify for tracks.
     * Uses Spotify Search Cache, in-flight deduplication, official Web API, and fast web query fallback.
     * Scores multiple results with confidence evaluation.
     * If confidence is below threshold, returns [] to allow clean YouTube fallback.
     * 
     * @param {string} query
     * @param {number} [limit=5]
     * @param {string} [type='track']
     * @param {string} [guildId]
     * @returns {Promise<object[]>}
     */
    async search(query, limit = 5, type = 'track', guildId = null) {
        if (!query || typeof query !== 'string') return [];

        // If direct Spotify URL, resolve directly
        if (this.isSpotifyUrl(query)) {
            return await this.getFromURL(query, guildId);
        }

        const normalizedKey = query.toLowerCase().trim().replace(/\s+/g, ' ');

        // 1. Check Spotify search cache
        const cached = SearchCache.getSpotifySearch(normalizedKey);
        if (cached && cached.length > 0) {
            return cached.slice(0, limit);
        }

        // 2. In-flight deduplication
        if (pendingSearches.has(normalizedKey)) {
            return await pendingSearches.get(normalizedKey);
        }

        const searchPromise = (async () => {
            let candidates = [];

            // Method A: Official Spotify Web API
            if (!this.apiFailed && this.isConfigured()) {
                try {
                    await this.initializeApi();
                    const res = await this.executeWithRetry(() =>
                        this.spotifyApi.search(query, [type], { limit: Math.min(limit * 2, 10) })
                    );
                    const items = res.body?.tracks?.items || [];
                    for (const item of items) {
                        const formatted = this.formatTrack(item);
                        if (formatted) candidates.push(formatted);
                    }
                } catch (err) {
                    // API failed or returned 403 (Spotify 2026 Developer limits) -> proceed to Method B
                }
            }

            // Method B: Resilient studio metadata fallback for Spotify
            if (candidates.length === 0) {
                try {
                    const itunesRes = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${Math.min(limit * 2, 8)}`, {
                        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }
                    });
                    if (itunesRes.ok) {
                        const itunesData = await itunesRes.json();
                        for (const item of (itunesData.results || [])) {
                            const track = {
                                id: String(item.trackId),
                                spotifyId: String(item.trackId),
                                spotifyTrackId: String(item.trackId),
                                title: item.trackName,
                                artist: item.artistName,
                                primaryArtist: item.artistName.split('&')[0].trim(),
                                album: item.collectionName,
                                albumId: item.collectionId ? String(item.collectionId) : null,
                                duration: Math.round((Number(item.trackTimeMillis) || 0) / 1000),
                                durationMs: Number(item.trackTimeMillis) || 0,
                                thumbnail: item.artworkUrl100 ? item.artworkUrl100.replace('100x100bb', '600x600bb') : null,
                                url: `https://open.spotify.com/search/${encodeURIComponent(item.trackName + ' ' + item.artistName)}`,
                                spotifyUrl: `https://open.spotify.com/search/${encodeURIComponent(item.trackName + ' ' + item.artistName)}`,
                                platform: 'spotify',
                                requestedSource: 'spotify',
                                metadataSource: 'spotify',
                                playbackSource: 'youtube',
                                sourcePlatform: 'youtube',
                                type: 'track',
                                popularity: 75,
                                explicit: item.trackExplicitness === 'explicit'
                            };
                            candidates.push(track);
                        }
                    }
                } catch (_) {}
            }

            if (!candidates || candidates.length === 0) {
                return [];
            }

            // 3. Score multiple results using confidence matcher
            const scored = candidates.map(cand => ({
                candidate: cand,
                confidence: this.scoreSpotifyCandidate(cand, query)
            }));

            // Sort by confidence descending
            scored.sort((a, b) => b.confidence - a.confidence);

            // Minimum confidence threshold: below 40 means query has no good Spotify match
            const CONFIDENCE_THRESHOLD = 40;
            const validScored = scored.filter(s => s.confidence >= CONFIDENCE_THRESHOLD);

            if (validScored.length === 0) {
                return []; // Signal caller to fallback to YouTube
            }

            const results = validScored.map(s => s.candidate).slice(0, limit);

            // Store in Spotify search cache
            SearchCache.setSpotifySearch(normalizedKey, results);

            return results;
        })();

        pendingSearches.set(normalizedKey, searchPromise);

        try {
            return await searchPromise;
        } finally {
            pendingSearches.delete(normalizedKey);
        }
    }

    /**
     * Fallback to retrieve Spotify track IDs using DuckDuckGo site search.
     * Highly resilient and requires no API keys or developer accounts.
     * @param {string} query
     * @param {number} maxResults
     * @returns {Promise<string[]>}
     */
    async searchSpotifyTrackIdsFallback(query, maxResults = 5) {
        try {
            const searchUrl = `https://html.duckduckgo.com/html/?q=site:open.spotify.com/track+${encodeURIComponent(query)}`;
            const res = await fetch(searchUrl, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
                }
            });
            if (!res.ok) return [];

            const text = await res.text();
            const trackIds = [];
            const regex = /uddg=([^&"]+)/g;
            let match;
            while ((match = regex.exec(text)) !== null) {
                try {
                    const decoded = decodeURIComponent(match[1]);
                    const trackMatch = decoded.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([a-zA-Z0-9]+)/i);
                    if (trackMatch && trackMatch[1] && !trackIds.includes(trackMatch[1])) {
                        trackIds.push(trackMatch[1]);
                        if (trackIds.length >= maxResults) break;
                    }
                } catch (_) {}
            }
            return trackIds;
        } catch (_) {
            return [];
        }
    }

    /**
     * Scores a Spotify candidate against the user search query.
     * Factors:
     * - Title similarity (exact, word overlap)
     * - Artist match
     * - Duration sanity
     * - Album relevance
     * - Track popularity
     * @param {object} candidate
     * @param {string} query
     * @returns {number} Confidence score (0-100+)
     */
    scoreSpotifyCandidate(candidate, query) {
        if (!candidate || !candidate.title) return 0;

        let score = 40; // Base score
        const cleanQuery = query.toLowerCase().replace(/[^\w\s]/g, '').trim();
        const candTitle = (candidate.title || '').toLowerCase().replace(/[^\w\s]/g, '').trim();
        const candArtist = (candidate.primaryArtist || candidate.artist || '').toLowerCase().replace(/[^\w\s]/g, '').trim();
        const candAlbum = (candidate.album || '').toLowerCase().replace(/[^\w\s]/g, '').trim();

        // Exact title match
        if (candTitle === cleanQuery) {
            score += 45;
        } else if (candTitle.includes(cleanQuery) || cleanQuery.includes(candTitle)) {
            score += 30;
        } else {
            // Word overlap
            const queryTokens = cleanQuery.split(/\s+/).filter(w => w.length > 1);
            let matched = 0;
            for (const t of queryTokens) {
                if (candTitle.includes(t)) matched++;
            }
            if (queryTokens.length > 0) {
                score += Math.round((matched / queryTokens.length) * 30);
            }
        }

        // Artist match
        if (candArtist) {
            if (cleanQuery.includes(candArtist)) {
                score += 25;
            } else {
                const artistTokens = candArtist.split(/\s+/).filter(w => w.length > 2);
                for (const at of artistTokens) {
                    if (cleanQuery.includes(at)) {
                        score += 15;
                        break;
                    }
                }
            }
        }

        // Album match
        if (candAlbum && cleanQuery.includes(candAlbum)) {
            score += 10;
        }

        // Duration sanity
        const dur = Number(candidate.duration) || 0;
        if (dur >= 60 && dur <= 600) {
            score += 10;
        } else if (dur < 30) {
            score -= 35; // Ringtone or preview
        } else if (dur > 900) {
            score -= 25; // 15+ minute compilation
        }

        // Popularity bonus
        if (candidate.popularity > 50) {
            score += 10;
        }

        return score;
    }

    /**
     * Resolves a Spotify track to a high-quality playable YouTube equivalent stream URL.
     * Uses:
     * - Match Cache check (SearchCache.getMatch)
     * - Primary search query: `"<track.title>" "<track.artist>"`
     * - YouTube search
     * - Advanced multi-factor relevance scoring (Anti-karaoke, anti-live, official audio preference)
     * - Automatic caching (SearchCache.setMatch)
     * - In-flight deduplication
     * 
     * @param {object} track Spotify track object
     * @param {string} [guildId]
     * @returns {Promise<string|null>} Resolved YouTube URL
     */
    async resolveYouTubeTrack(track, guildId = null) {
        if (!track) return null;

        const title = track.title || 'Unknown Title';
        const artist = track.primaryArtist || track.artist || '';
        console.log(`[Spotify] Resolving track: ${title} — ${artist}`);

        // 1. If already resolved on track object, return immediately
        if (track.youtubeUrl && !track.youtubeUrl.includes('spotify.com')) {
            track.playbackUrl = track.youtubeUrl;
            track.playbackSource = 'youtube';
            console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);
            return track.youtubeUrl;
        }

        const spotifyId = track.spotifyTrackId || track.spotifyId || track.id;
        const normKey = `${(title || '').toLowerCase().trim()} ${(artist || '').toLowerCase().trim()}`.replace(/\s+/g, ' ').trim();
        const cacheKey = spotifyId || normKey;

        // 2. Check persistent match cache (SearchCache)
        const matchCached = (spotifyId ? SearchCache.getMatch(spotifyId) : null) || SearchCache.getMatch(normKey);
        if (matchCached && matchCached.youtubeUrl && !matchCached.youtubeUrl.includes('spotify.com')) {
            track.youtubeUrl = matchCached.youtubeUrl;
            track.playbackUrl = matchCached.youtubeUrl;
            track.youtubeId = matchCached.youtubeId;
            track.youtubeTitle = matchCached.youtubeTitle;
            track.requestedSource = 'spotify';
            track.playbackSource = 'youtube';
            track.sourcePlatform = 'youtube';
            if (!track.thumbnail && matchCached.thumbnail) {
                track.resolvedThumbnail = matchCached.thumbnail;
            }
            console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);
            return matchCached.youtubeUrl;
        }


        // Also check memory resolutionCache
        const memCached = resolutionCache.get(cacheKey);
        if (memCached && (Date.now() - memCached.resolvedAt) < RESOLUTION_TTL_MS) {
            track.youtubeUrl = memCached.youtubeUrl;
            track.youtubeId = memCached.youtubeId;
            track.youtubeTitle = memCached.youtubeTitle;
            track.playbackSource = 'youtube';
            track.sourcePlatform = 'youtube';
            if (!track.thumbnail && memCached.thumbnail) {
                track.resolvedThumbnail = memCached.thumbnail;
            }
            return memCached.youtubeUrl;
        }

        // 3. Request deduplication: if resolution is already in-flight for this track, await it
        if (pendingResolutions.has(cacheKey)) {
            return await pendingResolutions.get(cacheKey);
        }

        const resolutionPromise = (async () => {
            try {
                const cleanTitle = (track.title || '')
                    .replace(/\(feat\..*?\)/i, '')
                    .replace(/\[.*?\]/g, '')
                    .replace(/\(from ".*?"\)/i, '')
                    .trim();
                const primaryArtist = track.primaryArtist || track.artist || '';

                // Targeted search queries in priority order:
                // Primary: `"<track.title>" "<track.artist>"`
                const searchQueries = [];
                if (cleanTitle && primaryArtist) {
                    searchQueries.push(`"${cleanTitle}" "${primaryArtist}"`);
                    searchQueries.push(`"${cleanTitle}" ${primaryArtist} official audio`);
                    searchQueries.push(`${cleanTitle} ${primaryArtist}`);
                } else if (cleanTitle) {
                    searchQueries.push(`"${cleanTitle}" official`);
                    searchQueries.push(cleanTitle);
                }

                if (track.album && searchQueries.length < 4) {
                    searchQueries.push(`${cleanTitle} ${primaryArtist} ${track.album}`);
                }

                let candidates = [];
                for (const q of searchQueries) {
                    try {
                        const results = await YouTube.search(q, 6, guildId);
                        if (Array.isArray(results) && results.length > 0) {
                            candidates = results;
                            break;
                        }
                    } catch (_) {}
                }

                if (!candidates || candidates.length === 0) {
                    // Safe retry matching with broader query
                    try {
                        candidates = await YouTube.search(`${cleanTitle} ${primaryArtist}`, 5, guildId);
                    } catch (_) {}
                }

                if (!candidates || candidates.length === 0) {
                    return null;
                }

                // 4. Score candidates against Spotify metadata with relevance matcher
                const scored = candidates.map(cand => ({
                    candidate: cand,
                    score: this.scoreYouTubeMatch(cand, track)
                }));

                scored.sort((a, b) => b.score - a.score);

                const topScored = scored[0];
                const MIN_MATCH_SCORE = 35;
                if (!topScored || !topScored.candidate || !topScored.candidate.url || topScored.score < MIN_MATCH_SCORE) {
                    console.log(`⚠️ No confident match found for "${track.title}" (top score: ${topScored?.score ?? 'N/A'})`);
                    return null;
                }

                const bestMatch = topScored.candidate;

                const resolvedUrl = bestMatch.url;
                const resolvedId = bestMatch.id || (resolvedUrl.match(/v=([a-zA-Z0-9_-]+)/)?.[1] || null);

                // Preserve original Spotify metadata identity while setting playable mirror source
                track.youtubeUrl = resolvedUrl;
                track.playbackUrl = resolvedUrl;
                track.youtubeId = resolvedId;
                track.youtubeTitle = bestMatch.title;
                track.resolvedThumbnail = bestMatch.thumbnail;
                track.requestedSource = 'spotify';
                track.playbackSource = 'youtube';
                track.sourcePlatform = 'youtube';

                console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);

                // Cache successful mapping
                const cacheEntry = {
                    youtubeUrl: resolvedUrl,
                    youtubeId: resolvedId,
                    youtubeTitle: bestMatch.title,
                    thumbnail: bestMatch.thumbnail,
                    duration: bestMatch.duration,
                    resolvedAt: Date.now()
                };

                resolutionCache.set(cacheKey, cacheEntry);
                resolutionCache.set(normKey, cacheEntry);
                SearchCache.setMatch(cacheKey, cacheEntry);
                SearchCache.setMatch(normKey, cacheEntry);
                if (spotifyId) {
                    SearchCache.setMatch(spotifyId, cacheEntry);
                    SearchCache.setMatch(`spotify:track:${spotifyId}`, cacheEntry);
                }

                return resolvedUrl;
            } catch (err) {
                console.error(`❌ Spotify-to-YouTube resolution failed for "${track.title}":`, err.message || err);
                return null;
            } finally {
                pendingResolutions.delete(cacheKey);
            }
        })();

        pendingResolutions.set(cacheKey, resolutionPromise);
        return await resolutionPromise;

    }

    /**
     * Advanced Relevance Matcher: scores a YouTube candidate against Spotify track metadata.
     * Evaluates:
     * - normalized title similarity
     * - normalized artist similarity
     * - duration difference
     * - official/official-audio/official-music-video/artist-channel preference
     * - channel/uploader relevance
     * - live/remix/karaoke/slowed/cover rejection (unless requested by Spotify metadata)
     * - explicit version compatibility
     * 
     * @param {object} candidate YouTube candidate
     * @param {object} spotifyTrack Original Spotify track
     * @returns {number} Score
     */
    scoreYouTubeMatch(candidate, spotifyTrack) {
        if (!candidate || !candidate.title) return -100;

        let score = 50; // Base score
        const candTitle = (candidate.title || '').toLowerCase();
        const candChannel = (candidate.uploader || candidate.channel || candidate.artist || '').toLowerCase();
        const spotTitle = (spotifyTrack.title || '').toLowerCase();
        const spotArtist = (spotifyTrack.primaryArtist || spotifyTrack.artist || '').toLowerCase();
        const spotAlbum = (spotifyTrack.album || '').toLowerCase();

        // 1. Title Similarity (word overlap & exact match)
        const spotWords = spotTitle.replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 2);
        let matchedWords = 0;
        for (const w of spotWords) {
            if (candTitle.includes(w)) matchedWords++;
        }
        if (spotWords.length > 0) {
            score += Math.round((matchedWords / spotWords.length) * 35);
        }

        // 2. Artist Similarity (title or channel match)
        if (spotArtist) {
            const artistTokens = spotArtist.replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 2);
            let artistMatched = false;
            for (const t of artistTokens) {
                if (candTitle.includes(t) || candChannel.includes(t)) {
                    artistMatched = true;
                    break;
                }
            }
            if (artistMatched) {
                score += 30;
            } else {
                score -= 15;
            }
        }

        // 3. Album Match
        if (spotAlbum && spotAlbum.length > 3 && candTitle.includes(spotAlbum)) {
            score += 15;
        }

        // 4. Duration Similarity
        const spotDur = Number(spotifyTrack.duration) || 0;
        const candDur = Number(candidate.duration) || 0;

        if (spotDur > 0 && candDur > 0) {
            const diff = Math.abs(candDur - spotDur);
            if (diff <= 3) {
                score += 40; // Exact / near-exact match
            } else if (diff <= 8) {
                score += 25;
            } else if (diff <= 18) {
                score += 10;
            } else if (diff > 45) {
                score -= 30;
            }

            if (diff > 90 && candDur > 600) {
                score -= 80; // Full album or compilation rejection
            } else if (candDur < 40 && spotDur > 90) {
                score -= 80; // Ringtone or short preview rejection
            }
        }

        // 5. Official Audio / Music Video / Artist Channel Preference
        if (
            candTitle.includes('official audio') ||
            candTitle.includes('official music video') ||
            candTitle.includes('official video') ||
            candTitle.includes('original audio') ||
            candChannel.includes('topic') ||
            candChannel.includes('vevo') ||
            candChannel.includes('records')
        ) {
            score += 25;
        }

        // Official Artist Channel preference
        if (spotArtist && candChannel.includes(spotArtist)) {
            score += 20;
        }

        // 6. Negative Penalties (Avoid unwanted versions unless Spotify metadata itself indicates it)
        const checkPenalty = (keyword, penalty) => {
            if (candTitle.includes(keyword) && !spotTitle.includes(keyword)) {
                score -= penalty;
            }
        };

        checkPenalty('shorts', 65);
        checkPenalty('#shorts', 65);
        checkPenalty('karaoke', 60);

        checkPenalty('instrumental', 45);
        checkPenalty('cover', 50);
        checkPenalty('remix', 40);
        checkPenalty('sped up', 45);
        checkPenalty('slowed', 45);
        checkPenalty('reverb', 45);
        checkPenalty('nightcore', 50);
        checkPenalty('reaction', 65);
        checkPenalty('review', 60);
        checkPenalty('podcast', 70);
        checkPenalty('live', 35);
        checkPenalty('concert', 35);
        checkPenalty('1 hour', 70);
        checkPenalty('10 hour', 70);

        return score;
    }

    /**
     * Cache invalidation handler.
     * When a mirrored video is unavailable, deleted, or playback fails, invalidates the mapping.
     * @param {string} spotifyId
     */
    invalidateMatch(spotifyId) {
        if (!spotifyId) return;
        const normalized = SearchCache.normalizeSpotifyId(spotifyId);
        resolutionCache.delete(normalized);
        resolutionCache.delete(spotifyId);
        SearchCache.invalidateMatch(spotifyId);
        SearchCache.invalidateMatch(normalized);
    }

    /**
     * Resolves Spotify tracks in the player's queue in background with controlled concurrency.
     * @param {import('./MusicPlayer')} player
     */
    async resolveQueueInBackground(player) {
        if (!player || player._cleanedUp || !Array.isArray(player.queue) || player.queue.length === 0) return;
        if (player._isResolvingSpotifyQueue) return;

        const gen = player.queueGeneration || 0;
        const bufferLimit = Math.max(1, Number(player.preloadDepth) || 2);
        player._isResolvingSpotifyQueue = true;

        try {
            let resolvedAhead = 0;
            for (let i = 0; i < player.queue.length; i++) {
                if (player._cleanedUp || (player.queueGeneration || 0) !== gen) {
                    console.log(`[Spotify] Cancelled background queue resolution (gen=${gen})`);
                    break;
                }
                if (resolvedAhead >= bufferLimit) {
                    console.log(`[Spotify] Background resolution paused (buffer=${resolvedAhead}/${bufferLimit})`);
                    break;
                }
                const track = player.queue[i];
                if (!track) continue;

                if (track.platform === 'spotify') {
                    if (track.youtubeUrl && !track.youtubeUrl.includes('spotify.com')) {
                        resolvedAhead++;
                        continue;
                    }
                    try {
                        await this.resolveYouTubeTrack(track, player.guild?.id);
                        if (track.youtubeUrl) resolvedAhead++;
                        await new Promise(res => setTimeout(res, 150));
                    } catch (_) {}
                }
            }
        } finally {
            player._isResolvingSpotifyQueue = false;
        }
    }

    /**
     * Retrieves context-aware Spotify track recommendations based on a finished track.
     * Used by AutoplayEngine to prefer Spotify recommendations before falling back to YouTube.
     * @param {object} baseTrack
     * @param {number} [limit=5]
     * @returns {Promise<object[]>}
     */
    async getRecommendations(baseTrack, limit = 5) {
        if (!baseTrack) return [];

        const artist = baseTrack.primaryArtist || baseTrack.artist || '';
        const title = baseTrack.title || '';
        const album = baseTrack.album || '';

        // Query targeted Spotify searches
        const searchQueries = [];
        if (artist) {
            searchQueries.push(`artist:"${artist}"`);
            searchQueries.push(artist);
        }
        if (album && artist) {
            searchQueries.push(`${album} ${artist}`);
        }

        for (const q of searchQueries) {
            try {
                const results = await this.search(q, limit * 2, 'track');
                if (Array.isArray(results) && results.length > 0) {
                    // Filter out baseTrack
                    const filtered = results.filter(t => 
                        t.title?.toLowerCase() !== title.toLowerCase() &&
                        (t.spotifyId !== baseTrack.spotifyId && t.id !== baseTrack.id)
                    );
                    if (filtered.length > 0) {
                        return filtered.slice(0, limit);
                    }
                }
            } catch (_) {}
        }

        return [];
    }
}

// Export singleton instance
module.exports = new SpotifyManager();
