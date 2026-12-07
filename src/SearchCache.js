/**
 * Swarika Music Bot — Unified Search & Mirror Match Cache
 * 
 * Maintained caches:
 * 1. Spotify Search Cache: query -> Spotify search results (15 min TTL)
 * 2. YouTube Search Cache: query -> YouTube search results (15 min TTL)
 * 3. Spotify -> YouTube Mirror Match Cache: spotifyTrackId -> playable YouTube track (24h TTL)
 * 
 * Supports:
 * - Cache invalidation on broken/unavailable video or playback failure
 * - In-flight resolution deduplication to prevent concurrent redundant lookups
 * - Memory bounds protection
 */

const SEARCH_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MATCH_TTL_MS = 10 * 60 * 1000; // 10 minutes (5-15 min TTL)
const MAX_SEARCH_ENTRIES = 500;

const MAX_MATCH_ENTRIES = 2000;

class SearchCache {
    constructor() {
        // Legacy general cache for backward compatibility
        this.cache = new Map();         // normalizedKey -> { track, timestamp }

        // Specific separated caches
        this.spotifySearch = new Map(); // normalizedQuery -> { results, timestamp }
        this.youtubeSearch = new Map(); // normalizedQuery -> { results, timestamp }
        this.mirrorMatches = new Map(); // spotifyId -> { youtubeUrl, youtubeId, youtubeTitle, thumbnail, duration, resolvedAt }

        // In-flight deduplication maps
        this.inFlight = new Map();             // key -> Promise
        this.inFlightSpotify = new Map();      // key -> Promise
        this.inFlightMatches = new Map();      // spotifyId -> Promise
    }

    /**
     * Normalize queries:
     * 1. Convert to lowercase
     * 2. Trim leading/trailing whitespace
     * 3. Replace multiple spaces with one space
     * @param {string} query
     * @returns {string}
     */
    normalizeQuery(query) {
        if (!query || typeof query !== 'string') return '';
        return query.toLowerCase().trim().replace(/\s+/g, ' ');
    }

    /**
     * Normalize Spotify Track ID (supports spotify:track:ID, full URL, or bare ID)
     * @param {string} idOrUri
     * @returns {string}
     */
    normalizeSpotifyId(idOrUri) {
        if (!idOrUri || typeof idOrUri !== 'string') return '';
        const clean = idOrUri.trim();
        const uriMatch = clean.match(/^spotify:track:([a-zA-Z0-9]+)/i);
        if (uriMatch) return uriMatch[1];
        const urlMatch = clean.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([a-zA-Z0-9]+)/i);
        if (urlMatch) return urlMatch[1];
        return clean.toLowerCase().replace(/\s+/g, ' ');
    }


    // =========================================================================
    // 1. SPOTIFY SEARCH CACHE
    // =========================================================================

    /**
     * Gets cached Spotify search results for a query.
     * @param {string} query
     * @returns {object[]|null}
     */
    getSpotifySearch(query) {
        const key = this.normalizeQuery(query);
        if (!key) return null;
        const entry = this.spotifySearch.get(key);
        if (!entry) return null;

        if (Date.now() - entry.timestamp > SEARCH_TTL_MS) {
            this.spotifySearch.delete(key);
            return null;
        }

        return Array.isArray(entry.results) ? entry.results.map(t => ({ ...t })) : null;
    }

    /**
     * Stores Spotify search results in cache.
     * @param {string} query
     * @param {object[]} results
     */
    setSpotifySearch(query, results) {
        const key = this.normalizeQuery(query);
        if (!key || !Array.isArray(results) || results.length === 0) return;

        if (this.spotifySearch.size >= MAX_SEARCH_ENTRIES) {
            this.prune();
            if (this.spotifySearch.size >= MAX_SEARCH_ENTRIES) {
                const firstKey = this.spotifySearch.keys().next().value;
                if (firstKey) this.spotifySearch.delete(firstKey);
            }
        }

        this.spotifySearch.set(key, {
            results: results.map(t => ({ ...t })),
            timestamp: Date.now()
        });
    }

    // =========================================================================
    // 2. YOUTUBE SEARCH CACHE
    // =========================================================================

    /**
     * Gets cached YouTube search results for a query.
     * @param {string} query
     * @returns {object[]|null}
     */
    getYouTubeSearch(query) {
        const key = this.normalizeQuery(query);
        if (!key) return null;
        const entry = this.youtubeSearch.get(key);
        if (!entry) return null;

        if (Date.now() - entry.timestamp > SEARCH_TTL_MS) {
            this.youtubeSearch.delete(key);
            return null;
        }

        return Array.isArray(entry.results) ? entry.results.map(t => ({ ...t })) : null;
    }

    /**
     * Stores YouTube search results in cache.
     * @param {string} query
     * @param {object[]} results
     */
    setYouTubeSearch(query, results) {
        const key = this.normalizeQuery(query);
        if (!key || !Array.isArray(results) || results.length === 0) return;

        if (this.youtubeSearch.size >= MAX_SEARCH_ENTRIES) {
            this.prune();
            if (this.youtubeSearch.size >= MAX_SEARCH_ENTRIES) {
                const firstKey = this.youtubeSearch.keys().next().value;
                if (firstKey) this.youtubeSearch.delete(firstKey);
            }
        }

        this.youtubeSearch.set(key, {
            results: results.map(t => ({ ...t })),
            timestamp: Date.now()
        });
    }

    // =========================================================================
    // 3. SPOTIFY -> YOUTUBE PLAYABLE MIRROR MATCH CACHE
    // =========================================================================

    /**
     * Retrieves cached playable mirror for a Spotify track.
     * @param {string} spotifyId
     * @returns {object|null}
     */
    getMatch(spotifyId) {
        const key = this.normalizeSpotifyId(spotifyId);
        if (!key) return null;

        const entry = this.mirrorMatches.get(key);
        if (!entry) return null;

        if (Date.now() - entry.resolvedAt > MATCH_TTL_MS) {
            this.mirrorMatches.delete(key);
            return null;
        }

        return { ...entry };
    }

    /**
     * Caches a successful Spotify -> YouTube playable match.
     * @param {string} spotifyId
     * @param {object} matchData
     */
    setMatch(spotifyId, matchData) {
        const key = this.normalizeSpotifyId(spotifyId);
        if (!key || !matchData) return;

        const youtubeUrl = matchData.youtubeUrl || matchData.url;
        if (!youtubeUrl) return;

        if (this.mirrorMatches.size >= MAX_MATCH_ENTRIES) {
            this.prune();
            if (this.mirrorMatches.size >= MAX_MATCH_ENTRIES) {
                const firstKey = this.mirrorMatches.keys().next().value;
                if (firstKey) this.mirrorMatches.delete(firstKey);
            }
        }

        this.mirrorMatches.set(key, {
            youtubeUrl: youtubeUrl,
            youtubeId: matchData.youtubeId || matchData.id || null,
            youtubeTitle: matchData.youtubeTitle || matchData.title || null,
            thumbnail: matchData.thumbnail || null,
            duration: Number(matchData.duration) || 0,
            resolvedAt: Date.now()
        });
    }

    /**
     * Invalidates a cached Spotify -> YouTube match.
     * Called when a mirrored stream/video fails, is deleted, or is unavailable.
     * @param {string} spotifyId
     * @returns {boolean} Whether an entry was deleted
     */
    invalidateMatch(spotifyId) {
        const key = this.normalizeSpotifyId(spotifyId);
        if (!key) return false;
        const deleted = this.mirrorMatches.delete(key);
        if (deleted) {
            console.log(`[SearchCache] Invalidation: Removed stale match for Spotify track ${key}`);
        }
        return deleted;
    }

    // =========================================================================
    // 4. LEGACY GENERAL CACHE (Backward Compatibility)
    // =========================================================================

    get(query) {
        const key = this.normalizeQuery(query);
        if (!key) return null;

        const entry = this.cache.get(key);
        if (!entry) return null;

        if (Date.now() - entry.timestamp > SEARCH_TTL_MS) {
            this.cache.delete(key);
            return null;
        }

        return { ...entry.track };
    }

    set(query, track) {
        const key = this.normalizeQuery(query);
        if (!key || !track) return;
        if (!track.title || (!track.url && !track.id)) return;

        if (this.cache.size >= MAX_SEARCH_ENTRIES) {
            this.prune();
            if (this.cache.size >= MAX_SEARCH_ENTRIES) {
                const firstKey = this.cache.keys().next().value;
                if (firstKey) this.cache.delete(firstKey);
            }
        }

        this.cache.set(key, {
            track: { ...track },
            timestamp: Date.now()
        });
    }

    prune() {
        const now = Date.now();

        // Prune legacy cache
        for (const [key, entry] of this.cache.entries()) {
            if (now - entry.timestamp > SEARCH_TTL_MS) {
                this.cache.delete(key);
            }
        }

        // Prune Spotify search cache
        for (const [key, entry] of this.spotifySearch.entries()) {
            if (now - entry.timestamp > SEARCH_TTL_MS) {
                this.spotifySearch.delete(key);
            }
        }

        // Prune YouTube search cache
        for (const [key, entry] of this.youtubeSearch.entries()) {
            if (now - entry.timestamp > SEARCH_TTL_MS) {
                this.youtubeSearch.delete(key);
            }
        }

        // Prune Mirror Matches cache
        for (const [key, entry] of this.mirrorMatches.entries()) {
            if (now - entry.resolvedAt > MATCH_TTL_MS) {
                this.mirrorMatches.delete(key);
            }
        }
    }

    async resolve(query, resolverFn) {
        const key = this.normalizeQuery(query);
        if (!key) return await resolverFn();

        const cached = this.get(key);
        if (cached) {
            return cached;
        }

        if (this.inFlight.has(key)) {
            return await this.inFlight.get(key);
        }

        const promise = (async () => {
            try {
                const result = await resolverFn();
                if (result) {
                    this.set(key, result);
                }
                return result;
            } finally {
                this.inFlight.delete(key);
            }
        })();

        this.inFlight.set(key, promise);
        return await promise;
    }
}

module.exports = new SearchCache();
