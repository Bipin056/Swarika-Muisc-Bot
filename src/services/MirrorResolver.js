/**
 * Swarika Music Bot — High-Speed Playable Mirror Resolver
 * 
 * Maps Spotify metadata tracks to validated playable YouTube streams/videos.
 * 
 * Performance Principles:
 * - 0ms memory cache hit for known tracks (SearchCache / CacheManager)
 * - Coalesces concurrent in-flight mirror lookups via RequestDeduper
 * - Executes ONE high-quality Lavalink candidate search instead of multiple sequential yt-dlp attempts
 * - Enforces strict relevance validation (MIN_MATCH_SCORE = 35) to prevent playing wrong songs
 * - Never does FFmpeg or audio downloading during resolution
 */

const chalk = require('chalk');
const CacheManager = require('./CacheManager');
const RequestDeduper = require('./RequestDeduper');
const LavalinkManager = require('../LavalinkManager');
const YouTube = require('../YouTube');

const MIN_MATCH_SCORE = 35;
const SEARCH_TIMEOUT_MS = 2000;

class MirrorResolver {
    /**
     * Resolves a Spotify track to a validated playable YouTube mirror.
     * 
     * @param {object} track Spotify track object
     * @param {string} [guildId] Optional Discord guild ID
     * @returns {Promise<string|null>} Resolved playable YouTube URL
     */
    async resolveMirror(track, guildId = null) {
        if (!track) return null;

        const title = track.title || 'Unknown Title';
        const artist = track.primaryArtist || track.artist || '';
        console.log(`[Spotify] Resolving track: ${title} — ${artist}`);

        // 1. If already resolved on track object, return immediately (0ms)
        if (track.youtubeUrl && !track.youtubeUrl.includes('spotify.com')) {
            track.playbackUrl = track.youtubeUrl;
            track.playbackSource = 'youtube';
            console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);
            return track.youtubeUrl;
        }

        const spotifyId = track.spotifyTrackId || track.spotifyId || track.id;
        const normKey = `${(title || '').toLowerCase().trim()} ${(artist || '').toLowerCase().trim()}`.replace(/\s+/g, ' ').trim();
        const cacheKey = spotifyId || normKey;

        // 2. Check CacheManager persistent mirror cache (0ms)
        const cached = (spotifyId ? CacheManager.getMirror(spotifyId) : null) || CacheManager.getMirror(normKey);
        if (cached && cached.youtubeUrl && !cached.youtubeUrl.includes('spotify.com')) {
            this.applyMirrorData(track, cached);
            console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);
            return cached.youtubeUrl;
        }


        // 3. In-flight request deduplication: multiple requests for same track await one lookup
        const resolved = await RequestDeduper.getOrCreate(`mirror:${cacheKey}`, async () => {
            // Re-check cache inside coalesced executor in case an earlier request just populated it
            const freshCached = CacheManager.getMirror(cacheKey);
            if (freshCached && freshCached.youtubeUrl) {
                this.applyMirrorData(track, freshCached);
                return freshCached.youtubeUrl;
            }

            const cleanTitle = (track.title || '')
                .replace(/\(feat\..*?\)/i, '')
                .replace(/\[.*?\]/g, '')
                .replace(/\(from ".*?"\)/i, '')
                .replace(/\s+/g, ' ')
                .trim();
            const primaryArtist = track.primaryArtist || track.artist || '';

            // Targeted query: prefer Lavalink fast REST search
            const primaryQuery = cleanTitle && primaryArtist
                ? `"${cleanTitle}" "${primaryArtist}"`
                : cleanTitle;

            let candidates = await this.searchCandidates(primaryQuery, 6);

            // Fast fallback: single broader query if primary returned 0 results
            if (!candidates || candidates.length === 0) {
                const fallbackQuery = cleanTitle && primaryArtist
                    ? `${cleanTitle} ${primaryArtist} official`
                    : `${cleanTitle} audio`;
                candidates = await this.searchCandidates(fallbackQuery, 5);
            }

            if (!candidates || candidates.length === 0) {
                return null;
            }

            // 4. Score candidates against Spotify metadata with multi-factor relevance matcher
            const scored = candidates.map(cand => ({
                candidate: cand,
                score: this.scoreMatch(cand, track)
            }));

            scored.sort((a, b) => b.score - a.score);

            const top = scored[0];
            if (!top || !top.candidate || !top.candidate.url || top.score < MIN_MATCH_SCORE) {
                if (CacheManager.isDebug()) {
                    console.log(chalk.yellow(`[Mirror] No safe match found for "${track.title}" (top score: ${top?.score ?? 'N/A'})`));
                }
                return null;
            }

            const best = top.candidate;
            const mirrorData = {
                youtubeUrl: best.url,
                youtubeId: best.id || (best.url.match(/v=([a-zA-Z0-9_-]+)/)?.[1] || null),
                youtubeTitle: best.title,
                thumbnail: best.thumbnail || track.thumbnail,
                duration: best.duration || track.duration,
                encoded: best.encoded || null,
                score: top.score
            };

            // Apply mirror to track object
            this.applyMirrorData(track, mirrorData);

            console.log(`[Spotify] Playback source resolved: ${track.playbackSource}`);

            // Cache in CacheManager
            CacheManager.setMirror(cacheKey, mirrorData);
            CacheManager.setMirror(normKey, mirrorData);
            if (spotifyId && spotifyId !== cacheKey) {
                CacheManager.setMirror(spotifyId, mirrorData);
            }

            return best.url;
        });
        if (resolved && !track.youtubeUrl) {
            track.youtubeUrl = resolved;
            track.playbackUrl = resolved;
            track.playbackSource = 'youtube';
        }
        return resolved;

    }

    /**
     * Searches for mirror candidates. Prefers Lavalink REST (sub-second), falls back to YouTube search.
     * @param {string} query
     * @param {number} limit
     * @returns {Promise<object[]>}
     */
    async searchCandidates(query, limit = 5) {
        if (!query) return [];

        // Fast Path: Lavalink REST /v4/loadtracks
        if (LavalinkManager.isNodeReady()) {
            try {
                const timeoutPromise = new Promise((_, reject) =>
                    setTimeout(() => reject(new Error('Lavalink mirror timeout')), SEARCH_TIMEOUT_MS)
                );
                const lavalinkPromise = LavalinkManager.resolve(`ytsearch:${query}`);
                const res = await Promise.race([lavalinkPromise, timeoutPromise]);

                if (res && res.loadType === 'search' && Array.isArray(res.data) && res.data.length > 0) {
                    const candidates = [];
                    const max = Math.min(res.data.length, limit);
                    for (let i = 0; i < max; i++) {
                        const item = res.data[i];
                        const info = item.info || item;
                        candidates.push({
                            id: info.identifier,
                            title: info.title,
                            artist: info.author,
                            uploader: info.author,
                            channel: info.author,
                            duration: Math.round((info.length || 0) / 1000),
                            url: info.uri || `https://www.youtube.com/watch?v= ${info.identifier}`,
                            thumbnail: info.artworkUrl || `https://i.ytimg.com/vi/${info.identifier}/hqdefault.jpg`,
                            encoded: item.encoded || null,
                            platform: 'youtube'
                        });
                    }
                    if (candidates.length > 0) {
                        return candidates;
                    }
                }
            } catch (_) {}
        }

        // Secondary fallback: yt-dlp only (Lavalink already failed or is unavailable)
        try {
            return await YouTube.searchYtDlp(query, limit);
        } catch (_) {
            return [];
        }
    }

    /**
     * Applies mirror data to the track while preserving its Spotify identity.
     */
    applyMirrorData(track, mirrorData) {
        track.youtubeUrl = mirrorData.youtubeUrl;
        track.playbackUrl = mirrorData.youtubeUrl;
        track.youtubeId = mirrorData.youtubeId || mirrorData.youtubeVideoId;
        track.youtubeTitle = mirrorData.youtubeTitle || mirrorData.matchedTitle;
        if (mirrorData.encoded) track.encoded = mirrorData.encoded;
        if (!track.thumbnail && mirrorData.thumbnail) track.resolvedThumbnail = mirrorData.thumbnail;

        // Identity Preservation
        track.platform = 'spotify';
        track.requestedSource = 'spotify';
        track.metadataSource = 'spotify';
        track.playbackSource = 'youtube';
        track.sourcePlatform = 'youtube';
    }


    /**
     * Multi-Factor Relevance Matcher: scores candidate against Spotify track.
     */
    scoreMatch(candidate, spotifyTrack) {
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

        // 6. Negative Penalties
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
     * Invalidate cached mirror mapping.
     */
    invalidateMirror(spotifyId) {
        return CacheManager.invalidateMirror(spotifyId);
    }
}

// Export singleton instance
module.exports = new MirrorResolver();
