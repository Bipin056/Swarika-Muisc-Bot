/**
 * Swarika Music Bot — High Performance Bounded LRU/TTL Cache Manager
 * 
 * Separated Caches:
 * 1. Spotify Search Cache ("spotify:search:<query>") - TTL: 180s
 * 2. Lavalink Search Cache ("lavalink:youtube:<query>") - TTL: 90s
 * 3. Playable Mirror Cache ("mirror:spotify:<spotifyId>") - TTL: 24h
 * 4. Autoplay Recommendations ("recommend:<canonicalId>") - TTL: 1h
 * 5. Guild Settings Cache ("settings:guild:<guildId>") - TTL: 5m
 * 
 * Features:
 * - Smart query normalization (lowercase, trim, whitespace collapse, punctuation cleanup)
 * - Strict memory bounds with LRU eviction
 * - Automatic background expiration pruning
 * - Telemetry & hit rate metrics
 */

const chalk = require('chalk');

class CacheManager {
    constructor() {
        this.spotifySearchCache = new Map();
        this.lavalinkSearchCache = new Map();
        this.mirrorCache = new Map();
        this.recommendationCache = new Map();
        this.guildSettingsCache = new Map();

        // TTL configuration (in milliseconds - 5-15 minutes TTL per spec)
        const ttl = Number(process.env.SEARCH_CACHE_TTL_MS);
        const searchTtl = Number.isSafeInteger(ttl) && ttl > 0 ? ttl : 600000;
        this.TTLS = {
            spotifySearch: searchTtl,   // 10 minutes (5-15 min TTL)
            lavalinkSearch: searchTtl,  // 10 minutes (5-15 min TTL)
            mirror: 10 * 60 * 1000,          // 10 minutes (5-15 min TTL)
            recommendation: 60 * 60 * 1000,  // 1 hour
            guildSettings: 5 * 60 * 1000     // 5 minutes
        };


        // Bounded capacity limits
        this.LIMITS = {
            spotifySearch: 1000,
            lavalinkSearch: 1000,
            mirror: 3000,
            recommendation: 500,
            guildSettings: 1000
        };

        // Telemetry counters
        this.stats = {
            hits: 0,
            misses: 0,
            mirrorHits: 0,
            mirrorMisses: 0
        };

        // Periodic pruning of expired entries every 5 minutes
        this.pruneInterval = setInterval(() => this.pruneExpired(), 5 * 60 * 1000);
        if (this.pruneInterval.unref) this.pruneInterval.unref();
    }

    /**
     * Checks if verbose performance debug logging is enabled.
     */
    isDebug() {
        return process.env.PERFORMANCE_DEBUG === 'true' || process.env.DEBUG === 'true';
    }

    /**
     * Smart Query Normalization.
     * Lowercases, trims, collapses whitespace, and strips edge punctuation.
     * @param {string} query
     * @returns {string}
     */
    normalizeQuery(query) {
        if (!query || typeof query !== 'string') return '';
        return query
            .toLowerCase()
            .trim()
            .replace(/[\r\n\t]+/g, ' ')
            .replace(/[^\w\s\u00C0-\u024F\u0900-\u097F\u3040-\u30FF\u4E00-\u9FFF]/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /**
     * Normalizes Spotify identifier (URI, URL, or raw ID) into bare ID.
     * @param {string} idOrUrl
     * @returns {string}
     */
    normalizeSpotifyId(idOrUrl) {
        if (!idOrUrl || typeof idOrUrl !== 'string') return '';
        const clean = idOrUrl.trim();
        const uriMatch = clean.match(/^spotify:track:([a-zA-Z0-9]+)/i);
        if (uriMatch) return uriMatch[1];
        const urlMatch = clean.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([a-zA-Z0-9]+)/i);
        if (urlMatch) return urlMatch[1];
        return clean.toLowerCase().replace(/\s+/g, ' ');
    }


    // =========================================================================
    // 1. SPOTIFY SEARCH CACHE
    // =========================================================================

    getSpotifySearch(query) {
        const key = this.normalizeQuery(query);
        if (!key) return null;

        const entry = this.spotifySearchCache.get(key);
        if (!entry) {
            this.stats.misses++;
            return null;
        }

        if (Date.now() - entry.timestamp > this.TTLS.spotifySearch) {
            this.spotifySearchCache.delete(key);
            this.stats.misses++;
            return null;
        }

        // LRU touch
        this.spotifySearchCache.delete(key);
        this.spotifySearchCache.set(key, entry);

        this.stats.hits++;
        if (this.isDebug()) {
            console.log(chalk.gray(`[Search] Cache HIT spotify:search:${key}`));
        }

        return Array.isArray(entry.results) ? entry.results.map(t => ({ ...t })) : null;
    }

    setSpotifySearch(query, results) {
        const key = this.normalizeQuery(query);
        if (!key || !Array.isArray(results) || results.length === 0) return;

        if (this.spotifySearchCache.size >= this.LIMITS.spotifySearch) {
            const firstKey = this.spotifySearchCache.keys().next().value;
            if (firstKey) this.spotifySearchCache.delete(firstKey);
        }

        this.spotifySearchCache.set(key, {
            results: results.map(t => ({ ...t })),
            timestamp: Date.now()
        });
    }

    // =========================================================================
    // 2. LAVALINK SEARCH CACHE
    // =========================================================================

    getLavalinkSearch(type, query) {
        const norm = this.normalizeQuery(query);
        if (!norm) return null;
        const key = `${type}:${norm}`;

        const entry = this.lavalinkSearchCache.get(key);
        if (!entry) {
            this.stats.misses++;
            return null;
        }

        if (Date.now() - entry.timestamp > this.TTLS.lavalinkSearch) {
            this.lavalinkSearchCache.delete(key);
            this.stats.misses++;
            return null;
        }

        // LRU touch
        this.lavalinkSearchCache.delete(key);
        this.lavalinkSearchCache.set(key, entry);

        this.stats.hits++;
        if (this.isDebug()) {
            console.log(chalk.gray(`[Search] Cache HIT lavalink:${key}`));
        }

        return Array.isArray(entry.results) ? entry.results.map(t => ({ ...t })) : null;
    }

    setLavalinkSearch(type, query, results) {
        const norm = this.normalizeQuery(query);
        if (!norm || !Array.isArray(results) || results.length === 0) return;
        const key = `${type}:${norm}`;

        if (this.lavalinkSearchCache.size >= this.LIMITS.lavalinkSearch) {
            const firstKey = this.lavalinkSearchCache.keys().next().value;
            if (firstKey) this.lavalinkSearchCache.delete(firstKey);
        }

        this.lavalinkSearchCache.set(key, {
            query: norm,
            results: results.map(t => ({
                query: norm,
                title: t.title,
                artist: t.artist,
                url: t.url,
                thumbnail: t.thumbnail,
                duration: t.duration,
                source: t.source || 'youtube',
                timestamp: Date.now(),
                ...t
            })),
            timestamp: Date.now()
        });
    }

    // =========================================================================
    // 3. PLAYABLE MIRROR CACHE (Spotify ID -> YouTube Video)
    // =========================================================================

    getMirror(spotifyId) {
        const key = this.normalizeSpotifyId(spotifyId);
        if (!key) return null;

        const entry = this.mirrorCache.get(key);
        if (!entry) {
            this.stats.mirrorMisses++;
            return null;
        }

        if (Date.now() - entry.createdAt > this.TTLS.mirror) {
            this.mirrorCache.delete(key);
            this.stats.mirrorMisses++;
            return null;
        }

        // LRU touch & update last used timestamp
        entry.lastUsedAt = Date.now();
        this.mirrorCache.delete(key);
        this.mirrorCache.set(key, entry);

        this.stats.mirrorHits++;
        if (this.isDebug()) {
            console.log(chalk.gray(`[Mirror] CACHE HIT mirror:spotify:${key} → ${entry.youtubeId || entry.youtubeUrl}`));
        }

        return { ...entry };
    }

    setMirror(spotifyId, mirrorData) {
        const key = this.normalizeSpotifyId(spotifyId);
        if (!key || !mirrorData) return;

        const youtubeUrl = mirrorData.youtubeUrl || mirrorData.url;
        if (!youtubeUrl) return;

        if (this.mirrorCache.size >= this.LIMITS.mirror) {
            const firstKey = this.mirrorCache.keys().next().value;
            if (firstKey) this.mirrorCache.delete(firstKey);
        }

        const now = Date.now();
        this.mirrorCache.set(key, {
            youtubeVideoId: mirrorData.youtubeId || mirrorData.id || (youtubeUrl.match(/v=([a-zA-Z0-9_-]+)/)?.[1] || null),
            youtubeId: mirrorData.youtubeId || mirrorData.id || null,
            youtubeUrl: youtubeUrl,
            matchScore: mirrorData.score || mirrorData.matchScore || 100,
            matchedTitle: mirrorData.title || mirrorData.youtubeTitle || null,
            matchedArtist: mirrorData.artist || null,
            matchedDuration: Number(mirrorData.duration) || 0,
            thumbnail: mirrorData.thumbnail || null,
            encoded: mirrorData.encoded || null,
            createdAt: now,
            lastUsedAt: now
        });
    }

    invalidateMirror(spotifyId) {
        const key = this.normalizeSpotifyId(spotifyId);
        if (!key) return false;
        const deleted = this.mirrorCache.delete(key);
        if (deleted && this.isDebug()) {
            console.log(chalk.yellow(`[Mirror] Invalidated stale mirror for spotify:${key}`));
        }
        return deleted;
    }

    // =========================================================================
    // 4. RECOMMENDATION CACHE
    // =========================================================================

    getRecommendation(canonicalId) {
        if (!canonicalId) return null;
        const key = `recommend:${canonicalId}`;
        const entry = this.recommendationCache.get(key);
        if (!entry) return null;

        if (Date.now() - entry.timestamp > this.TTLS.recommendation) {
            this.recommendationCache.delete(key);
            return null;
        }

        return Array.isArray(entry.candidates) ? entry.candidates.map(t => ({ ...t })) : null;
    }

    setRecommendation(canonicalId, candidates) {
        if (!canonicalId || !Array.isArray(candidates) || candidates.length === 0) return;
        const key = `recommend:${canonicalId}`;

        if (this.recommendationCache.size >= this.LIMITS.recommendation) {
            const firstKey = this.recommendationCache.keys().next().value;
            if (firstKey) this.recommendationCache.delete(firstKey);
        }

        this.recommendationCache.set(key, {
            candidates: candidates.map(t => ({ ...t })),
            timestamp: Date.now()
        });
    }

    // =========================================================================
    // 5. GUILD SETTINGS CACHE
    // =========================================================================

    getGuildSettings(guildId) {
        if (!guildId) return null;
        const entry = this.guildSettingsCache.get(guildId);
        if (!entry) return null;

        if (Date.now() - entry.timestamp > this.TTLS.guildSettings) {
            this.guildSettingsCache.delete(guildId);
            return null;
        }

        return { ...entry.data };
    }

    setGuildSettings(guildId, data) {
        if (!guildId || !data) return;

        if (this.guildSettingsCache.size >= this.LIMITS.guildSettings) {
            const firstKey = this.guildSettingsCache.keys().next().value;
            if (firstKey) this.guildSettingsCache.delete(firstKey);
        }

        this.guildSettingsCache.set(guildId, {
            data: { ...data },
            timestamp: Date.now()
        });
    }

    invalidateGuildSettings(guildId) {
        if (!guildId) return;
        this.guildSettingsCache.delete(guildId);
    }

    // =========================================================================
    // PERIODIC PRUNING & TELEMETRY
    // =========================================================================

    pruneExpired() {
        const now = Date.now();

        for (const [k, v] of this.spotifySearchCache) {
            if (now - v.timestamp > this.TTLS.spotifySearch) this.spotifySearchCache.delete(k);
        }
        for (const [k, v] of this.lavalinkSearchCache) {
            if (now - v.timestamp > this.TTLS.lavalinkSearch) this.lavalinkSearchCache.delete(k);
        }
        for (const [k, v] of this.mirrorCache) {
            if (now - v.createdAt > this.TTLS.mirror) this.mirrorCache.delete(k);
        }
        for (const [k, v] of this.recommendationCache) {
            if (now - v.timestamp > this.TTLS.recommendation) this.recommendationCache.delete(k);
        }
        for (const [k, v] of this.guildSettingsCache) {
            if (now - v.timestamp > this.TTLS.guildSettings) this.guildSettingsCache.delete(k);
        }
    }

    getStats() {
        const totalSearchRequests = this.stats.hits + this.stats.misses;
        const totalMirrorRequests = this.stats.mirrorHits + this.stats.mirrorMisses;

        return {
            searchHits: this.stats.hits,
            searchMisses: this.stats.misses,
            searchHitRate: totalSearchRequests > 0
                ? ((this.stats.hits / totalSearchRequests) * 100).toFixed(1) + '%'
                : '0.0%',
            mirrorHits: this.stats.mirrorHits,
            mirrorMisses: this.stats.mirrorMisses,
            mirrorHitRate: totalMirrorRequests > 0
                ? ((this.stats.mirrorHits / totalMirrorRequests) * 100).toFixed(1) + '%'
                : '0.0%',
            entries: {
                spotifySearch: this.spotifySearchCache.size,
                lavalinkSearch: this.lavalinkSearchCache.size,
                mirrors: this.mirrorCache.size,
                recommendations: this.recommendationCache.size,
                guildSettings: this.guildSettingsCache.size
            }
        };
    }

    clear() {
        this.spotifySearchCache.clear();
        this.lavalinkSearchCache.clear();
        this.mirrorCache.clear();
        this.recommendationCache.clear();
        this.guildSettingsCache.clear();
    }
}

// Export singleton instance
module.exports = new CacheManager();
