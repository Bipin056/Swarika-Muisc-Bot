const metrics = require('./PlaybackMetrics');
/**
 * Swarika Music Bot — Unified Fast Search Service
 * 
 * Performance Principles:
 * - Search != Stream Extraction (no audio downloads, no FFmpeg, no FFprobe)
 * - Lavalink REST /v4/loadtracks for sub-second YouTube/SoundCloud search
 * - Spotify Web API with cached token & multi-factor scoring
 * - In-flight request coalescing via RequestDeduper
 * - Bounded multi-tier LRU caching via CacheManager
 * - Concurrent parallel resolution (Promise.allSettled) with 1500ms timeout budget
 * - Standardized normalized search result object
 */

const chalk = require('chalk');
const CacheManager = require('./CacheManager');
const RequestDeduper = require('./RequestDeduper');
const LavalinkManager = require('../LavalinkManager');
const SpotifyManager = require('../SpotifyManager');

const LAVALINK_TIMEOUT_MS = 1200;
const SPOTIFY_TIMEOUT_MS = 1200;

async function withDeadline(operation, timeoutMs) {
    let timer;
    try {
        return await Promise.race([operation, new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Search timeout')), timeoutMs);
        })]);
    } finally {
        clearTimeout(timer);
    }
}

class SearchService {
    constructor() {
        this.latestLatencyMs = 0;
        this.searchCount = 0;
        this.activeSearches = 0;
        this.maxSearches = Math.max(1, Math.min(64, Number.parseInt(process.env.SEARCH_CONCURRENCY, 10) || 12));
    }

    /**
     * Searches via Lavalink REST API (/v4/loadtracks).
     * @param {string} query Search terms
     * @param {'ytsearch'|'ytmsearch'|'scsearch'} [type='ytsearch'] Search type
     * @param {number} [limit=5] Maximum items to return
     * @returns {Promise<object[]>} Array of normalized search result objects
     */
    async searchLavalink(query, type = 'ytsearch', limit = 5) {
        if (!query || typeof query !== 'string') return [];
        const norm = CacheManager.normalizeQuery(query);
        if (!norm) return [];

        const startTs = Date.now();

        // 1. Cache hit check
        const cached = CacheManager.getLavalinkSearch(`raw-${type}-${limit}`, norm);
        if (cached && cached.length > 0) {
            this.latestLatencyMs = Date.now() - startTs;
            return cached.slice(0, limit);
        }

        // 2. Coalesced in-flight request
        return await RequestDeduper.getOrCreate(`lavalink:${type}:${limit}:${norm}`, async () => {
            if (!LavalinkManager.isNodeReady()) {
                return [];
            }

            try {
                const res = await LavalinkManager.resolve(`${type}:${query}`, AbortSignal.timeout(LAVALINK_TIMEOUT_MS));
                const elapsed = Date.now() - startTs;
                this.latestLatencyMs = elapsed;

                if (res && res.loadType === 'search' && Array.isArray(res.data) && res.data.length > 0) {
                    const extracting = performance.now();
                    const results = [];
                    const max = Math.min(res.data.length, limit);

                    for (let i = 0; i < max; i++) {
                        const item = res.data[i];
                        const normalized = this.normalizeLavalinkTrack(item, type);
                        if (normalized) {
                            results.push(normalized);
                        }
                    }

                    metrics.record('candidateExtraction', metrics.currentId(), performance.now() - extracting);
                    if (results.length > 0) {
                        CacheManager.setLavalinkSearch(`raw-${type}-${limit}`, norm, results);
                        if (CacheManager.isDebug()) {
                            console.log(chalk.gray(`[Search] [Lavalink] ${type}:${query} → ${results.length} results (${elapsed}ms)`));
                        }
                        return results;
                    }
                }
            } catch (err) {
                if (CacheManager.isDebug()) {
                    console.log(chalk.gray(`[Search] Lavalink search blip (${err.message}), falling through...`));
                }
            }

            return [];
        });
    }

    /**
     * Searches via Spotify API (cached token & multi-factor scoring).
     * @param {string} query Search query
     * @param {number} [limit=5] Max results
     * @param {string} [guildId] Guild ID
     * @returns {Promise<object[]>} Array of normalized search result objects
     */
    async searchSpotify(query, limit = 5, guildId = null) {
        if (!query || typeof query !== 'string') return [];
        const norm = CacheManager.normalizeQuery(query);
        if (!norm) return [];

        const startTs = Date.now();

        // 1. Cache hit check
        const cached = CacheManager.getSpotifySearch(norm);
        if (cached && cached.length > 0) {
            this.latestLatencyMs = Date.now() - startTs;
            return cached.slice(0, limit);
        }

        // 2. Coalesced in-flight request
        return await RequestDeduper.getOrCreate(`spotify:search:${norm}`, async () => {
            try {
                const items = await withDeadline(SpotifyManager.search(query, limit, 'track', guildId), SPOTIFY_TIMEOUT_MS);
                const elapsed = Date.now() - startTs;
                this.latestLatencyMs = elapsed;

                if (Array.isArray(items) && items.length > 0) {
                    const results = items.map(item => this.normalizeSpotifyTrack(item));
                    CacheManager.setSpotifySearch(norm, results);

                    if (CacheManager.isDebug()) {
                        console.log(chalk.gray(`[Search] [Spotify] "${query}" → ${results.length} results (${elapsed}ms)`));
                    }
                    return results.slice(0, limit);
                }
            } catch (err) {
                if (CacheManager.isDebug()) {
                    console.log(chalk.gray(`[Search] Spotify search notice: ${err.message}`));
                }
            }

            return [];
        });
    }

    /**
     * Ranks YouTube search candidates by quality, relevance, and reliability.
     * Prioritizes:
     * 1. Exact title + artist match
     * 2. Official artist uploads, official music videos, official audio, topic channels
     * Avoids:
     * - YouTube Shorts, random live versions, covers unless requested, remixes unless requested, extremely long videos.
     * 
     * @param {object[]} candidates
     * @param {string} query
     * @returns {object[]} Ranked candidates (highest score first)
     */
    rankYouTubeCandidates(candidates, query) {
        if (!Array.isArray(candidates) || candidates.length === 0) return [];
        const cleanQuery = query.toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
        const queryTokens = cleanQuery.split(' ').filter(w => w.length > 1);

        const wantsShorts = cleanQuery.includes('short');
        const wantsLive = cleanQuery.includes('live') || cleanQuery.includes('concert');
        const wantsCover = cleanQuery.includes('cover');
        const wantsRemix = cleanQuery.includes('remix') || cleanQuery.includes('mashup');
        const wantsFull = cleanQuery.includes('1 hour') || cleanQuery.includes('full') || cleanQuery.includes('hour');
        const wantsKaraoke = cleanQuery.includes('karaoke') || cleanQuery.includes('instrumental');

        const scored = candidates.map(cand => {
            let score = 50;
            const candTitle = (cand.title || '').toLowerCase();
            const candAuthor = (cand.artist || cand.uploader || cand.channel || '').toLowerCase();
            const dur = Number(cand.duration) || 0;

            // 1. Exact title match
            if (candTitle === cleanQuery) {
                score += 40;
            } else if (candTitle.includes(cleanQuery)) {
                score += 25;
            } else {
                let matched = 0;
                for (const t of queryTokens) {
                    if (candTitle.includes(t)) matched++;
                }
                if (queryTokens.length > 0) {
                    score += Math.round((matched / queryTokens.length) * 30);
                }
            }

            // 2. Artist match in channel/author
            for (const t of queryTokens) {
                if (candAuthor.includes(t)) {
                    score += 15;
                    break;
                }
            }

            // 3. Official video / audio boost
            if (candTitle.includes('official audio') || candTitle.includes('official music video') || candTitle.includes('official video')) {
                score += 25;
            } else if (candTitle.includes('official')) {
                score += 15;
            }

            // Topic channel or VEVO
            if (candAuthor.includes('- topic') || candAuthor.includes('vevo')) {
                score += 20;
            }

            // 4. Quality penalties
            // Shorts penalty
            if (!wantsShorts && (dur > 0 && dur < 35 || candTitle.includes('#shorts') || candTitle.includes('shorts'))) {
                score -= 60;
            }

            // Live penalty
            if (!wantsLive && (candTitle.includes(' live ') || candTitle.includes('live at') || candTitle.includes('concert'))) {
                score -= 30;
            }

            // Cover penalty
            if (!wantsCover && (candTitle.includes('cover by') || candTitle.includes(' cover') || candTitle.includes('(cover)'))) {
                score -= 35;
            }

            // Remix penalty
            if (!wantsRemix && (candTitle.includes('remix') || candTitle.includes('mashup'))) {
                score -= 25;
            }

            // Karaoke penalty
            if (!wantsKaraoke && (candTitle.includes('karaoke') || candTitle.includes('instrumental') || candTitle.includes('backing track'))) {
                score -= 40;
            }

            // Long video / compilation penalty
            if (!wantsFull && dur > 1200) {
                score -= 40;
            }

            // Duration similarity: standard song is usually 90s - 480s
            if (dur >= 90 && dur <= 480) {
                score += 10;
            }

            return { candidate: cand, score };
        });

        scored.sort((a, b) => b.score - a.score);
        return scored.map(s => s.candidate);
    }

    /**
     * PRIMARY SEARCH PIPELINE (Spec 1, 6, 7, 8, 10):
     * 1. Search YouTube FIRST (fast Lavalink REST / yt-dlp).
     * 2. If playable result found -> RETURN IMMEDIATELY (Do NOT query Spotify!).
     * 3. Only if YouTube completely fails:
     *    Fallback to Spotify for metadata -> get title + artist -> search YouTube again.
     * 4. Return normalized track with source: 'youtube' or 'spotify-resolved'.
     */
    async searchYouTubeFirst(query, limit = 1, guildId = null) {
        const startTs = Date.now();
        this.searchCount++;
        const norm = CacheManager.normalizeQuery(query);
        const width = Math.max(5, limit);
        const tier = width === 5 ? 'ytsearch' : 'ranked-' + width;

        // 1. Check cache (lightweight cache for successful searches - Spec 9)
        const lookup = performance.now();
        const cached = CacheManager.getLavalinkSearch(tier, norm);
        metrics.record('cacheLookup', metrics.currentId(), performance.now() - lookup);
        if (cached && cached.length > 0) {
            const elapsed = Date.now() - startTs;
            this.latestLatencyMs = elapsed;
            console.log(`[Search]\nquery="${query}"\ncache=HIT\ntotal=${elapsed}ms`);
            return cached.slice(0, limit);
        }

        const shared = await RequestDeduper.getOrCreate(`search:ytfirst:${width}:${norm}`, async () => {
            if (this.activeSearches >= this.maxSearches) throw new Error('Search capacity reached');
            this.activeSearches++;
            try {
                return await this.resolveYouTubeCandidates(query, width, guildId, norm, tier, startTs);
            } finally {
                this.activeSearches--;
            }
        });
        return shared.slice(0, limit).map(track => ({ ...track }));
    }

    async resolveYouTubeCandidates(query, limit, guildId, norm, tier, startTs) {
        this.upstreamSearches = (this.upstreamSearches || 0) + 1;

        // =================================================================
        // STEP 1: Search YouTube FIRST via Lavalink
        // =================================================================
        let ytCandidates = [];
        let searchElapsed = 0;
        const lavalinkReady = LavalinkManager.isNodeReady();

        // Fast-path: Lavalink REST search with automatic native prefix fallback chain
        if (lavalinkReady) {
            const lavalinkStart = Date.now();
            const prefixChain = ['ytsearch', 'ytmsearch', 'scsearch', 'spsearch'];
            for (const prefix of prefixChain) {
                ytCandidates = await this.searchLavalink(query, prefix, Math.max(limit, 5));
                if (Array.isArray(ytCandidates) && ytCandidates.length > 0) {
                    break;
                }
            }
            searchElapsed = Date.now() - lavalinkStart;
        }

        // If Lavalink yielded candidates: rank locally, cache, log telemetry, and return immediately!
        if (Array.isArray(ytCandidates) && ytCandidates.length > 0) {
            const rankStart = performance.now();
            const ranked = this.rankYouTubeCandidates(ytCandidates, query);
            const rankingElapsed = performance.now() - rankStart;
            metrics.record('candidateRanking', metrics.currentId(), rankingElapsed);
            const totalElapsed = Date.now() - startTs;

            if (ranked.length > 0) {
                for (const t of ranked) {
                    t.source = 'youtube';
                    t.platform = 'youtube';
                    t.metadataSource = 'youtube';
                    t.playbackSource = 'youtube';
                    t.sourcePlatform = 'youtube';
                }

                CacheManager.setLavalinkSearch(tier, norm, ranked);
                this.latestLatencyMs = totalElapsed;

                console.log(`[Search]\nquery="${query}"\nbackend=Lavalink\nsearch=${searchElapsed}ms\nranking=${rankingElapsed}ms\ntotal=${totalElapsed}ms`);
                return ranked;
            }
        }

        // Lavalink unavailable or search yielded nothing -> FALLBACK to yt-dlp
        console.log(`[Search]\nbackend=Lavalink\nstatus=FAILED\nfallback=yt-dlp`);

        const fallbackCandidates = await this.searchYouTubeLegacy(query, Math.max(limit, 5), guildId);
        if (Array.isArray(fallbackCandidates) && fallbackCandidates.length > 0) {
            const rankStart = performance.now();
            const ranked = this.rankYouTubeCandidates(fallbackCandidates, query);
            const rankingElapsed = performance.now() - rankStart;
            metrics.record('candidateRanking', metrics.currentId(), rankingElapsed);
            const totalElapsed = Date.now() - startTs;

            if (ranked.length > 0) {
                for (const t of ranked) {
                    t.source = 'youtube';
                    t.platform = 'youtube';
                    t.metadataSource = 'youtube';
                    t.playbackSource = 'youtube';
                    t.sourcePlatform = 'youtube';
                }

                CacheManager.setLavalinkSearch(tier, norm, ranked);
                this.latestLatencyMs = totalElapsed;

                console.log(`[Search]\nquery="${query}"\nbackend=yt-dlp\ntotal=${totalElapsed}ms`);
                return ranked;
            }
        }

        // =================================================================
        // STEP 2: ONLY IF YOUTUBE FAILS -> Spotify metadata fallback
        // =================================================================
        try {
            const SpotifyManager = require('../SpotifyManager');
            const spotResults = await metrics.measure('spotifyLookup', metrics.currentId(), () => SpotifyManager.search(query, 1, 'track', guildId));
            if (Array.isArray(spotResults) && spotResults.length > 0) {
                const spotTrack = spotResults[0];
                const spotTitle = spotTrack.title;
                const spotArtist = spotTrack.primaryArtist || spotTrack.artist || '';
                const targetedQuery = spotArtist ? `"${spotTitle}" "${spotArtist}"` : spotTitle;

                if (CacheManager.normalizeQuery(targetedQuery) === norm) return [];
                let retryCandidates = [];
                if (LavalinkManager.isNodeReady()) {
                    retryCandidates = await this.searchLavalink(targetedQuery, 'ytsearch', Math.max(limit, 5));
                }
                if (!retryCandidates || retryCandidates.length === 0) {
                    retryCandidates = await this.searchYouTubeLegacy(`${spotTitle} ${spotArtist}`, Math.max(limit, 5), guildId);
                }

                if (Array.isArray(retryCandidates) && retryCandidates.length > 0) {
                    const ranked = this.rankYouTubeCandidates(retryCandidates, targetedQuery);
                    if (ranked.length > 0) {
                        for (const t of ranked) {
                            t.source = 'spotify-resolved';
                            t.platform = 'youtube';
                            t.metadataSource = 'spotify';
                            t.playbackSource = 'youtube';
                            t.sourcePlatform = 'youtube';
                            if (spotTrack.thumbnail && !t.thumbnail) t.thumbnail = spotTrack.thumbnail;
                        }

                        CacheManager.setLavalinkSearch(tier, norm, ranked);
                        this.latestLatencyMs = Date.now() - startTs;
                        return ranked;
                    }
                }
            }
        } catch (_) {}

        return [];
    }

    /**
     * Parallel Multi-Source Search (Legacy compatibility)
     */
    async searchParallel(query, limit = 5, guildId = null) {
        return await this.searchYouTubeFirst(query, limit, guildId);
    }

    /**
     * Legacy yt-dlp search fallback.
     * Uses searchYtDlp directly to avoid redundant Lavalink re-resolution.
     */
    async searchYouTubeLegacy(query, limit = 1, guildId = null) {
        const YouTube = require('../YouTube');
        try {
            const results = await metrics.measure('ytDlpFallback', metrics.currentId(), () => YouTube.searchYtDlp(query, limit, guildId));
            return (results || []).map(r => this.normalizeLegacyTrack(r));
        } catch (_) {
            return [];
        }
    }

    // =========================================================================
    // STANDARD SEARCH RESULT OBJECT NORMALIZERS (Requirement 26)
    // =========================================================================

    normalizeLavalinkTrack(item, searchType = 'ytsearch') {
        if (!item) return null;
        const info = item.info || item;
        const platform = searchType.startsWith('sc') ? 'soundcloud' : 'youtube';

        return {
            id: info.identifier || info.id || String(Date.now()),
            canonicalId: info.identifier || info.id,
            title: info.title || 'Unknown Title',
            artist: info.author || 'Unknown Artist',
            duration: Math.round((info.length || 0) / 1000),
            durationMs: info.length || 0,
            url: info.uri || `https://www.youtube.com/watch?v=${info.identifier}`,
            thumbnail: info.artworkUrl || `https://i.ytimg.com/vi/${info.identifier}/hqdefault.jpg`,
            platform: platform,
            source: platform,
            requestedSource: platform,
            metadataSource: platform,
            playbackSource: platform,
            sourcePlatform: platform,
            youtubeUrl: platform === 'youtube' ? (info.uri || `https://www.youtube.com/watch?v=${info.identifier}`) : null,
            encoded: item.encoded || null
        };
    }

    normalizeSpotifyTrack(item) {
        if (!item) return null;
        return {
            id: String(item.id || item.spotifyId),
            spotifyId: String(item.id || item.spotifyId),
            spotifyTrackId: String(item.id || item.spotifyId),
            canonicalId: `spotify:${item.id || item.spotifyId}`,
            title: item.title || item.name || 'Unknown Title',
            artist: item.artist || (Array.isArray(item.artists) ? item.artists.map(a => a.name || a).join(', ') : 'Unknown Artist'),
            primaryArtist: item.primaryArtist || item.artist || 'Unknown Artist',
            album: item.album || null,
            duration: Number(item.duration) || 0,
            durationMs: (Number(item.duration) || 0) * 1000,
            url: item.url || item.spotifyUrl || `https://open.spotify.com/track/${item.id}`,
            spotifyUrl: item.url || item.spotifyUrl || `https://open.spotify.com/track/${item.id}`,
            thumbnail: item.thumbnail || null,
            platform: 'spotify',
            source: 'spotify',
            requestedSource: 'spotify',
            metadataSource: 'spotify',
            playbackSource: 'youtube',
            sourcePlatform: 'youtube',
            youtubeUrl: item.youtubeUrl || item.playbackUrl || null,
            playbackUrl: item.playbackUrl || item.youtubeUrl || null,
            youtubeId: item.youtubeId || null,
            encoded: item.encoded || null
        };
    }

    normalizeLegacyTrack(item) {
        if (!item) return null;
        return {
            id: String(item.id || Date.now()),
            canonicalId: String(item.id || item.url),
            title: item.title || 'Unknown Title',
            artist: item.artist || item.uploader || item.channel || 'Unknown Artist',
            duration: Number(item.duration) || 0,
            durationMs: (Number(item.duration) || 0) * 1000,
            url: item.url || '',
            thumbnail: item.thumbnail || null,
            platform: item.platform || 'youtube',
            source: item.platform || 'youtube',
            requestedSource: item.requestedSource || item.platform || 'youtube',
            metadataSource: item.metadataSource || item.platform || 'youtube',
            playbackSource: item.playbackSource || item.platform || 'youtube',
            sourcePlatform: item.sourcePlatform || item.platform || 'youtube',
            youtubeUrl: item.youtubeUrl || item.url || null,
            encoded: item.encoded || null
        };
    }

    getLatestLatency() {
        return this.latestLatencyMs;
    }
}

// Export singleton instance
module.exports = new SearchService();
