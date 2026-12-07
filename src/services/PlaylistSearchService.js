/**
 * Swarika Music Bot — Playlist Search & Resolution Service
 * 
 * Centralized service for:
 * 1. URL mode: Detection of YouTube, Spotify, SoundCloud playlist URLs and direct resolution.
 * 2. Keyword mode: Searching for playlists (NOT single songs), scoring title relevance,
 *    official curation, and meaningful track count.
 * 3. Preserves requestedSource ('youtube', 'spotify') and playbackSource ('youtube').
 * 4. Controlled concurrency, deduplication, and caching.
 */

const youtubedl = require('youtube-dl-exec');
const SearchRouter = require('./SearchRouter');
const SpotifyManager = require('../SpotifyManager');
const LavalinkManager = require('../LavalinkManager');

// Memory cache for playlist keyword search results (TTL: 5 minutes)
const playlistSearchCache = new Map();
const PLAYLIST_CACHE_TTL = 5 * 60 * 1000;

// In-flight playlist searches
const inFlightSearches = new Map();

class PlaylistSearchService {
    /**
     * Determines whether input is a recognized playlist URL.
     * @param {string} input
     * @returns {boolean}
     */
    isPlaylistUrl(input) {
        if (!input || typeof input !== 'string') return false;
        const clean = input.trim();

        // 1. YouTube playlist: playlist?list= or watch?v=...&list= or youtu.be/...&list=
        if (
            /^(https?:\/\/)?(www\.|music\.)?(youtube\.com|youtu\.be)\/.*[?&]list=/i.test(clean) ||
            /^(https?:\/\/)?(www\.|music\.)?youtube\.com\/playlist\?list=/i.test(clean)
        ) {
            return true;
        }

        // 2. Spotify playlist or album
        if (
            /^(https?:\/\/)?(open\.)?spotify\.com\/(?:intl-[a-z]{2}\/)?(playlist|album)\/[a-zA-Z0-9]+/i.test(clean) ||
            /^spotify:(playlist|album):[a-zA-Z0-9]+/i.test(clean)
        ) {
            return true;
        }

        // 3. SoundCloud sets / playlist
        if (/^(https?:\/\/)?(www\.)?soundcloud\.com\/[\w-]+\/sets\/[\w-]+/i.test(clean)) {
            return true;
        }

        return false;
    }

    /**
     * Detects playlist platform from URL.
     * @param {string} url
     * @returns {'youtube'|'spotify'|'soundcloud'|'unknown'}
     */
    detectPlatform(url) {
        if (!url || typeof url !== 'string') return 'unknown';
        const q = url.toLowerCase().trim();
        if (q.includes('youtube.com') || q.includes('youtu.be')) return 'youtube';
        if (q.includes('spotify.com') || q.startsWith('spotify:')) return 'spotify';
        if (q.includes('soundcloud.com')) return 'soundcloud';
        return 'unknown';
    }

    /**
     * Searches for playlists using keyword queries.
     * Prioritizes:
     * - exact or highly relevant playlist title
     * - official / legitimate playlist curator where possible
     * - strong title match
     * - meaningful track count
     * - rejects random unrelated playlists
     * 
     * @param {string} query Search terms
     * @param {number} [limit=5]
     * @param {string} [guildId]
     * @returns {Promise<Array<{ id: string, title: string, url: string, uploader: string, trackCount: number, thumbnail: string, platform: 'youtube'|'spotify', score: number }>>}
     */
    async searchPlaylists(query, limit = 5, guildId = null) {
        if (!query || typeof query !== 'string') return [];
        const cleanQuery = query.trim();
        const normKey = cleanQuery.toLowerCase().replace(/\s+/g, ' ');

        // 1. Cache hit check
        const cached = playlistSearchCache.get(normKey);
        if (cached && (Date.now() - cached.timestamp < PLAYLIST_CACHE_TTL)) {
            return cached.results.slice(0, limit);
        }

        // 2. In-flight coalescing
        if (inFlightSearches.has(normKey)) {
            return await inFlightSearches.get(normKey);
        }

        const searchPromise = (async () => {
            const rawCandidates = [];

            // Primary Search: Spotify Playlist Search (fast HTTP API, ~150ms)
            if (SpotifyManager.isConfigured() && !SpotifyManager.apiFailed) {
                try {
                    const api = await SpotifyManager.initializeApi();
                    if (api) {
                        const res = await SpotifyManager.executeWithRetry(() =>
                            api.searchPlaylists(cleanQuery, { limit: 5 })
                        );
                        const items = res?.body?.playlists?.items || [];
                        for (const item of items) {
                            if (!item || !item.id) continue;
                            rawCandidates.push({
                                id: item.id,
                                title: item.name || 'Spotify Playlist',
                                url: item.external_urls?.spotify || `https://open.spotify.com/playlist/${item.id}`,
                                uploader: item.owner?.display_name || 'Spotify',
                                trackCount: Number(item.tracks?.total) || 0,
                                thumbnail: item.images?.[0]?.url || null,
                                platform: 'spotify'
                            });
                        }
                    }
                } catch (_) {}
            }

            // Fallback Search: Only if primary search yielded no candidates, search YouTube via yt-dlp
            if (rawCandidates.length === 0) {
                try {
                    const ytSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}&sp=EgIQAw%253D%253D`;
                    const timeoutPromise = new Promise((_, reject) =>
                        setTimeout(() => reject(new Error('YouTube playlist search timeout')), 25000)
                    );
                    const ytRes = await Promise.race([
                        youtubedl(ytSearchUrl, {
                            dumpSingleJson: true,
                            flatPlaylist: true,
                            noWarnings: true,
                            playlistEnd: 10
                        }),
                        timeoutPromise
                    ]);

                    if (ytRes && Array.isArray(ytRes.entries)) {
                        for (const entry of ytRes.entries) {
                            if (!entry || !entry.id) continue;
                            const playlistId = entry.id;
                            const playlistUrl = entry.webpage_url || entry.url || `https://www.youtube.com/playlist?list=${playlistId}`;
                            rawCandidates.push({
                                id: playlistId,
                                title: entry.title || 'YouTube Playlist',
                                url: playlistUrl,
                                uploader: entry.uploader || entry.channel || '',
                                trackCount: Number(entry.playlist_count) || 0,
                                thumbnail: entry.thumbnail || entry.thumbnails?.[0]?.url || null,
                                platform: 'youtube'
                            });
                        }
                    }
                } catch (_) {}
            }

            if (rawCandidates.length === 0) {
                return [];
            }

            // 3. Multi-factor relevance scoring
            const scored = rawCandidates.map(cand => {
                const score = this.scorePlaylistCandidate(cand, cleanQuery);
                return { ...cand, score };
            });

            // Minimum score threshold: Must be at least 35 to reject random unrelated playlists
            const MIN_SCORE_THRESHOLD = 35;
            const valid = scored.filter(c => c.score >= MIN_SCORE_THRESHOLD);

            valid.sort((a, b) => b.score - a.score);

            const finalResults = valid.slice(0, limit);

            // Store in cache
            if (finalResults.length > 0) {
                playlistSearchCache.set(normKey, {
                    results: finalResults,
                    timestamp: Date.now()
                });
            }

            return finalResults;
        })();

        inFlightSearches.set(normKey, searchPromise);
        try {
            return await searchPromise;
        } finally {
            inFlightSearches.delete(normKey);
        }
    }

    /**
     * Scores a playlist candidate for relevance, authenticity, and quality.
     * @param {object} cand Candidate playlist
     * @param {string} query User query
     * @returns {number} Score
     */
    scorePlaylistCandidate(cand, query) {
        if (!cand || !cand.title) return 0;

        let score = 20; // Base score
        const cleanQuery = query.toLowerCase().replace(/[^\w\s]/g, '').trim();
        const candTitle = (cand.title || '').toLowerCase().replace(/[^\w\s]/g, '').trim();
        const candUploader = (cand.uploader || '').toLowerCase();
        const queryTokens = cleanQuery.split(/\s+/).filter(w => w.length > 1);

        // 1. Exact phrase match
        if (candTitle === cleanQuery) {
            score += 80;
        } else if (candTitle.includes(cleanQuery)) {
            score += 50;
        } else {
            // Word overlap
            let matched = 0;
            for (const t of queryTokens) {
                if (candTitle.includes(t)) matched++;
            }
            if (queryTokens.length > 0) {
                score += Math.round((matched / queryTokens.length) * 45);
            }
        }

        // 2. Official / legitimate label / trusted curator bonus
        const officialKeywords = [
            'official', 't-series', 'sony music', 'zee music', 'yrf', 'tips',
            'saregama', 'vevo', 'spotify', 'universal music', 'warner music',
            'youtube music', 'speed records', 'geet mp3'
        ];
        if (officialKeywords.some(kw => candUploader.includes(kw) || candTitle.includes(kw))) {
            score += 30;
        }

        // Artist name match in uploader/channel
        for (const t of queryTokens) {
            if (candUploader.includes(t)) {
                score += 20;
                break;
            }
        }

        // 3. Track count scoring (prefer substantial playlists)
        const count = Number(cand.trackCount) || 0;
        if (count >= 15) {
            score += 25;
        } else if (count >= 5) {
            score += 15;
        } else if (count > 0 && count < 3) {
            score -= 25; // Test/broken playlist penalty
        }

        // 4. Quality & Relevance penalties
        if (candTitle.includes('shorts') || candTitle.includes('#shorts')) {
            score -= 50;
        }
        if (candTitle.includes('reaction') || candTitle.includes('review') || candTitle.includes('tutorial') || candTitle.includes('guitar lesson')) {
            score -= 40;
        }

        return score;
    }

    /**
     * Resolves a playlist by either direct URL or keyword search.
     * Supports:
     * - YouTube Playlist URL
     * - Spotify Playlist URL
     * - Keyword search (e.g. 'Arijit Singh Hits')
     * 
     * @param {string} queryOrUrl
     * @param {object} [options={}]
     * @param {string} [options.guildId]
     * @returns {Promise<{
     *   success: boolean,
     *   isPlaylist: boolean,
     *   playlistName: string,
     *   tracks: object[],
     *   total: number,
     *   added: number,
     *   failedCount: number,
     *   failedTracks: object[],
     *   identifiedPlaylist?: { title: string, platform: string, trackCount: number, uploader?: string, url?: string },
     *   message?: string
     * }>}
     */
    async resolvePlaylist(queryOrUrl, options = {}) {
        if (!queryOrUrl || typeof queryOrUrl !== 'string') {
            return {
                success: false,
                isPlaylist: true,
                tracks: [],
                total: 0,
                added: 0,
                failedCount: 0,
                failedTracks: [],
                message: '❌ Please provide a playlist keyword or URL.'
            };
        }

        const trimmed = queryOrUrl.trim();
        const isUrl = this.isPlaylistUrl(trimmed);
        const guildId = options.guildId || null;

        // =====================================================================
        // 1. URL MODE
        // =====================================================================
        if (isUrl) {
            const platform = this.detectPlatform(trimmed);
            if (platform === 'spotify') {
                console.log('[Spotify] Playlist detected');
            }
            const resolved = await SearchRouter.search(trimmed, { guildId });

            if (!resolved.success || !Array.isArray(resolved.tracks) || resolved.tracks.length === 0) {
                return {
                    success: false,
                    isPlaylist: true,
                    tracks: [],
                    total: 0,
                    added: 0,
                    failedCount: 0,
                    failedTracks: [],
                    message: resolved.message || `❌ Could not load playlist from: **${trimmed}**`
                };
            }

            const playlistName = resolved.playlistName || (platform === 'spotify' ? 'Spotify Playlist' : 'YouTube Playlist');
            const total = resolved.total || resolved.tracks.length;
            const added = resolved.added || resolved.tracks.length;
            const failedCount = resolved.failedCount || 0;
            const failedTracks = resolved.failedTracks || [];

            // Ensure requestedSource and playbackSource are accurate on every track
            resolved.tracks.forEach(t => {
                t.playlistName = playlistName;
                t.requestedSource = platform === 'spotify' ? 'spotify' : 'youtube';
                t.playbackSource = 'youtube';
            });

            return {
                success: true,
                isPlaylist: true,
                playlistName,
                tracks: resolved.tracks,
                total,
                added,
                failedCount,
                failedTracks,
                identifiedPlaylist: {
                    title: playlistName,
                    platform,
                    trackCount: total,
                    url: trimmed
                }
            };
        }

        // =====================================================================
        // 2. KEYWORD MODE
        // =====================================================================
        // Search playlists using the search architecture
        const candidates = await this.searchPlaylists(trimmed, 5, guildId);

        if (!candidates || candidates.length === 0) {
            return {
                success: false,
                isPlaylist: true,
                tracks: [],
                total: 0,
                added: 0,
                failedCount: 0,
                failedTracks: [],
                message: `❌ I couldn't find a playlist for **${trimmed}**.\n\nTry a different search query or provide a direct playlist link.`
            };
        }

        // Pick top candidate
        const bestCandidate = candidates[0];

        // Resolve tracks of the identified playlist
        const resolved = await SearchRouter.search(bestCandidate.url, { guildId });

        if (!resolved.success || !Array.isArray(resolved.tracks) || resolved.tracks.length === 0) {
            return {
                success: false,
                isPlaylist: true,
                tracks: [],
                total: 0,
                added: 0,
                failedCount: 0,
                failedTracks: [],
                message: `❌ I couldn't load tracks for playlist **${bestCandidate.title}**.`
            };
        }

        const playlistName = bestCandidate.title || resolved.playlistName || 'Playlist';
        const total = resolved.total || bestCandidate.trackCount || resolved.tracks.length;
        const added = resolved.added || resolved.tracks.length;
        const failedCount = resolved.failedCount || 0;
        const failedTracks = resolved.failedTracks || [];

        // Ensure requestedSource and playbackSource are strictly accurate
        resolved.tracks.forEach(t => {
            t.playlistName = playlistName;
            t.requestedSource = bestCandidate.platform === 'spotify' ? 'spotify' : 'youtube';
            t.playbackSource = 'youtube';
        });

        return {
            success: true,
            isPlaylist: true,
            playlistName,
            tracks: resolved.tracks,
            total,
            added,
            failedCount,
            failedTracks,
            identifiedPlaylist: {
                title: playlistName,
                platform: bestCandidate.platform,
                trackCount: total,
                uploader: bestCandidate.uploader,
                url: bestCandidate.url,
                thumbnail: bestCandidate.thumbnail
            }
        };
    }
}

// Export singleton instance
module.exports = new PlaylistSearchService();
