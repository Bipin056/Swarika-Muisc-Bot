/**
 * Swarika Music Bot — Autoplay Engine 2.0
 * Context-Aware Related Song System
 * 
 * Replaces generic genre searches with true context-driven recommendations:
 * 1. Analyzes current track metadata (title, artist, album, language, duration)
 * 2. Generates targeted related searches (Primary -> Fallback 1 -> Fallback 2)
 * 3. Filters out bad/unrelated content, recent history, and current queue
 * 4. Scores candidates with multi-factor relevance and artist balancing
 * 5. Caches related recommendations with a 15-minute TTL
 */

const chalk = require('chalk');
const YouTube = require('./YouTube');

// In-memory autoplay cache: cacheKey -> { candidates, timestamp }
const autoplayCache = new Map();
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

// Non-music keywords that disqualify a candidate
const BLOCKED_TITLE_KEYWORDS = [
    'tutorial', 'lesson', 'course', 'learn', 'learning',
    'podcast', 'interview', 'talk show', 'lecture', 'speech',
    'review', 'unboxing', 'reaction', 'reacting', 'gameplay', 'walkthrough',
    'full movie', 'full album', 'full episode', 'documentary',
    'how to', 'guide', 'tips', 'tricks', 'vlog',
    'practice', 'exercise', 'workout', 'meditation', 'asmr',
    '1 hour', '1hour', '10 hour', '10hour', 'compilation',
    'megamix', 'mashup', 'sound effect', 'ringtone', 'meme sound'
];

class AutoplayEngine {
    /**
     * Finds the next context-aware related track based on the current/finished track.
     * @param {import('./MusicPlayer')} player
     * @param {object} baseTrack
     * @returns {Promise<object|null>}
     */
    static async findNextTrack(player, baseTrack) {
        if (!baseTrack || !baseTrack.title) return null;

        const UserProfileManager = require('./UserProfileManager');

        // 1. Analyze current track
        const context = this.analyzeTrack(baseTrack);
        console.log(chalk.cyan(`\n🎵 Autoplay analyzing:\n${context.title} — ${context.artist || 'Unknown Artist'}`));

        // Retrieve effective listener/session profile (Autoplay 3.0)
        let effectiveProfile = null;
        try {
            effectiveProfile = UserProfileManager.getEffectiveProfile(player);
        } catch (e) {
            console.error('⚠️ Could not load listener profile, using neutral context fallback:', e.message);
            effectiveProfile = null;
        }

        // 2. Build recent history set (URLs and video IDs)
        if (!Array.isArray(player.recentAutoplayTracks)) {
            player.recentAutoplayTracks = [];
        }

        const recentSet = new Set();
        if (baseTrack.url) recentSet.add(this.normalizeUrl(baseTrack.url));
        if (baseTrack.id) recentSet.add(String(baseTrack.id));
        if (baseTrack.youtubeUrl) recentSet.add(this.normalizeUrl(baseTrack.youtubeUrl));

        for (const item of player.recentAutoplayTracks) {
            if (item) recentSet.add(this.normalizeUrl(item));
        }

        // Also add currently queued tracks to avoid duplicates
        if (Array.isArray(player.queue)) {
            for (const q of player.queue) {
                if (q.url) recentSet.add(this.normalizeUrl(q.url));
                if (q.id) recentSet.add(String(q.id));
                if (q.youtubeUrl) recentSet.add(this.normalizeUrl(q.youtubeUrl));
            }
        }

        // 3. Spotify-First Autoplay: Prefer Spotify-based recommendations before YouTube fallback
        const SpotifyManager = require('./SpotifyManager');
        try {
            const spotifyCandidates = await SpotifyManager.getRecommendations(baseTrack, 6);
            if (Array.isArray(spotifyCandidates) && spotifyCandidates.length > 0) {
                const validSpotify = spotifyCandidates.filter(cand => {
                    const idKey = cand.spotifyTrackId || cand.spotifyId || cand.id;
                    const urlKey = this.normalizeUrl(cand.url || cand.spotifyUrl);
                    if (idKey && recentSet.has(idKey)) return false;
                    if (urlKey && recentSet.has(urlKey)) return false;
                    return true;
                });

                if (validSpotify.length > 0) {
                    const scoredSpotify = validSpotify.map(cand => {
                        const baseScore = this.scoreCandidate(cand, context, player);
                        let mlDetails = null;
                        if (effectiveProfile) {
                            try {
                                mlDetails = UserProfileManager.scoreCandidate(cand, context, effectiveProfile, player);
                            } catch (_) {}
                        }
                        const finalScore = mlDetails ? mlDetails.finalScore : baseScore;
                        return { candidate: cand, finalScore };
                    });

                    scoredSpotify.sort((a, b) => b.finalScore - a.finalScore);
                    const bestSpotify = scoredSpotify[0]?.candidate;

                    if (bestSpotify) {
                        const mirrorUrl = await SpotifyManager.resolveYouTubeTrack(bestSpotify, player.guild?.id);
                        if (mirrorUrl) {
                            bestSpotify.platform = 'spotify';
                            bestSpotify.requestedSource = 'spotify';
                            bestSpotify.metadataSource = 'spotify';
                            bestSpotify.playbackSource = 'youtube';
                            bestSpotify.sourcePlatform = 'youtube';

                            console.log(chalk.green(`🎵 Autoplay (Spotify-First): ${bestSpotify.title} — ${bestSpotify.artist}`));

                            player.recentAutoplayTracks.push(this.normalizeUrl(bestSpotify.url || bestSpotify.spotifyUrl));
                            if (bestSpotify.youtubeUrl) player.recentAutoplayTracks.push(this.normalizeUrl(bestSpotify.youtubeUrl));
                            if (player.recentAutoplayTracks.length > 20) player.recentAutoplayTracks.shift();

                            return bestSpotify;
                        }
                    }
                }
            }
        } catch (spotifyAutoplayErr) {
            console.warn('⚠️ Spotify autoplay recommendation error, falling back to YouTube:', spotifyAutoplayErr.message);
        }

        // 4. Secondary fallback: YouTube multi-stage search strategy
        const searchQueries = this.buildSearchQueries(context);
        let selectedCandidate = null;

        for (let i = 0; i < searchQueries.length; i++) {
            const query = searchQueries[i];
            const isPrimary = i === 0;

            console.log(chalk.blue(`🔎 Related search (${isPrimary ? 'primary' : 'fallback ' + i}): "${query}"`));

            // Check autoplay cache first
            let candidates = this.getCachedResults(query);

            if (!candidates) {
                try {
                    const searchResults = await YouTube.search(query, 12, player.guild?.id);
                    candidates = Array.isArray(searchResults) ? searchResults : [];
                    if (candidates.length > 0) {
                        this.setCachedResults(query, candidates);
                    }
                } catch (searchErr) {
                    console.error('⚠️ Autoplay search error:', searchErr.message || searchErr);
                    candidates = [];
                }
            }

            if (!candidates || candidates.length === 0) {
                continue; // Try next fallback query
            }

            // 4. Filter candidates
            const validCandidates = candidates.filter(cand => this.isValidCandidate(cand, context, recentSet));
            if (validCandidates.length === 0) {
                continue; // Try next query if no candidates passed filtering
            }

            // 5. Score candidates with Lightweight ML Recommendation Layer (Autoplay 3.0)
            const scoredCandidates = validCandidates.map(cand => {
                const baseContextScore = this.scoreCandidate(cand, context, player);
                let mlDetails = null;

                if (effectiveProfile) {
                    try {
                        mlDetails = UserProfileManager.scoreCandidate(
                            cand,
                            context,
                            effectiveProfile.profile,
                            effectiveProfile.sessionProfile,
                            baseContextScore
                        );
                    } catch (_) {
                        mlDetails = null;
                    }
                }

                const finalScore = mlDetails ? mlDetails.finalScore : baseContextScore;

                return {
                    track: cand,
                    score: finalScore,
                    scores: mlDetails || {
                        finalScore: baseContextScore,
                        contextScore: baseContextScore,
                        userPreferenceScore: 50,
                        artistScore: 50,
                        genreScore: 50,
                        languageScore: 50,
                        keywordScore: 50,
                        noveltyScore: 100,
                        skipPenalty: 0
                    }
                };
            });

            // Sort by final relevance score descending
            scoredCandidates.sort((a, b) => b.score - a.score);

            console.log(chalk.gray(`🎯 Candidates found: ${scoredCandidates.length} (highest score: ${scoredCandidates[0]?.score})`));

            // 6. Select candidate using Exploration vs Exploitation (Part 12)
            if (scoredCandidates.length > 0 && scoredCandidates[0].score >= 10) {
                try {
                    const selection = UserProfileManager.selectCandidate(scoredCandidates, 0.15);
                    selectedCandidate = selection.chosen || scoredCandidates[0];
                    if (selection.isExploration) {
                        console.log(chalk.magenta('🎲 Autoplay 3.0: Exploration mode selected related variety track'));
                    }
                } catch (_) {
                    selectedCandidate = scoredCandidates[0];
                }
                break; // Found candidate meeting relevance threshold, STOP SEARCHING!
            }
        }

        if (!selectedCandidate || !selectedCandidate.track) {
            console.log(chalk.yellow('⚠️ Autoplay: No suitable related track found.'));
            return null;
        }

        const chosenTrack = selectedCandidate.track;
        const scores = selectedCandidate.scores;
        const userLabel = effectiveProfile?.userLabel || 'Guest';

        // Part 21 — Autoplay Learning Logs (Console only, clean & structured)
        console.log(chalk.cyan(`\n🧠 Music Profile:\nUser: ${userLabel}\n`));
        console.log(chalk.cyan(`🎵 Current:\n${context.title} — ${context.artist || 'Unknown Artist'}\n`));
        console.log(chalk.cyan(`🎯 Candidate:\n${chosenTrack.title}\n`));
        console.log(chalk.blue(`📊 Context Score: ${scores.contextScore}`));
        console.log(chalk.magenta(`🧠 User Preference: ${scores.userPreferenceScore}`));
        console.log(chalk.blue(`🎼 Artist Similarity: ${scores.artistScore}`));
        console.log(chalk.blue(`🌐 Language: ${scores.languageScore}\n`));
        console.log(chalk.green(`⭐ Final Score: ${scores.finalScore}\n`));
        console.log(chalk.magenta('▶️ Autoplay selected.\n'));

        // Update recent autoplay history (limit to last 20)
        if (chosenTrack.url) player.recentAutoplayTracks.push(this.normalizeUrl(chosenTrack.url));
        if (chosenTrack.id) player.recentAutoplayTracks.push(String(chosenTrack.id));
        if (player.recentAutoplayTracks.length > 25) {
            player.recentAutoplayTracks = player.recentAutoplayTracks.slice(-20);
        }

        return chosenTrack;
    }

    /**
     * Cleans titles and normalizes track metadata.
     */
    static analyzeTrack(track) {
        const rawTitle = track.title || '';
        let artist = track.primaryArtist || track.artist || track.uploader || track.channel || '';

        // If artist is generic channel name or unknown, parse from title (e.g. "Artist - Title")
        const isGenericChannel = track.platform !== 'spotify' && (!artist || 
            artist.toLowerCase().includes('t-series') || 
            artist.toLowerCase().includes('vevo') || 
            artist.toLowerCase().includes('records') ||
            artist.toLowerCase().includes('music') ||
            artist === 'Unknown Artist');

        let cleanTitle = rawTitle
            .replace(/\((official\s*(music\s*)?video|official\s*audio|official\s*visualiser|official\s*lyric\s*video|audio|lyrics?|visualizer|video|4k|hd|remastered|[^\)]*op\b|[^\)]*ost\b|[^\)]*theme\b)\)/gi, '')
            .replace(/\[(official\s*(music\s*)?video|official\s*audio|mv|official\s*visualiser|audio|lyrics?|4k|hd|remastered|[^\)]*audio)\]/gi, '')
            .replace(/\|\s*(full\s*video\s*song|full\s*song|official\s*video).*$/gi, '')
            .replace(/prod\.\s*@[a-zA-Z0-9_.-]+/gi, '')
            .replace(/with\s*@[a-zA-Z0-9_.-]+/gi, '')
            .replace(/\s+/g, ' ')
            .trim();

        let album = track.album || null;

        // Handle pipe separated: "Tum Hi Ho | Aashiqui 2"
        if (cleanTitle.includes('|')) {
            const parts = cleanTitle.split('|').map(p => p.trim());
            cleanTitle = parts[0];
            if (parts[1] && !album && !parts[1].toLowerCase().includes('official')) {
                album = parts[1];
            }
        }

        // Try extracting Artist - Title if formatted (e.g. "The Weeknd - Blinding Lights")
        if (cleanTitle.includes(' - ')) {
            const parts = cleanTitle.split(' - ');
            if (parts.length >= 2) {
                const potentialArtist = parts[0].trim();
                const potentialTitle = parts.slice(1).join(' - ').trim();
                if (potentialArtist.length > 1 && potentialArtist.length < 40) {
                    if (isGenericChannel || !artist) {
                        artist = potentialArtist;
                    }
                    cleanTitle = potentialTitle;
                }
            }
        }

        const language = this.detectLanguage(rawTitle, artist, album);

        return {
            title: cleanTitle || rawTitle,
            rawTitle: rawTitle,
            artist: artist && artist !== 'Unknown Artist' ? artist : '',
            album: album,
            platform: track.platform || 'youtube',
            duration: Number(track.duration) || 0,
            language: language,
            genre: track.genre || null
        };
    }

    /**
     * Infers music language/region from script and curated keywords.
     */
    static detectLanguage(title = '', artist = '', album = '') {
        const text = `${title} ${artist} ${album}`.toLowerCase();

        // 1. Script checks
        if (/[\u0900-\u097F\u0A00-\u0A7F\u0980-\u09FF]/u.test(text)) {
            return 'hindi';
        }
        if (/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/u.test(text)) {
            return 'japanese';
        }
        if (/[\uAC00-\uD7AF]/u.test(text)) {
            return 'korean';
        }

        const matchesKeyword = (kw) => {
            if (kw.length <= 3) {
                return new RegExp(`\\b${kw}\\b`, 'i').test(text);
            }
            return text.includes(kw);
        };

        // 2. Keyword checks for Hindi / Indian Bollywood
        const hindiKeywords = [
            'arijit', 'neha kakkar', 'atif aslam', 'atif', 'shreya ghoshal', 'shreya',
            'jubin nautiyal', 'jubin', 'kumar sanu', 'udit narayan', 'lata mangeshkar',
            'kishore kumar', 'badshah', 'sidhu moose wala', 'sidhu', 'diljit dosanjh', 'diljit',
            'pritam', 'a.r. rahman', 'ar rahman', 't-series', 'zeemusic', 'yrf',
            'bollywood', 'hindi', 'punjabi', 'sufi', 'ghazal', 'tum hi ho', 'channa mereya',
            'talwiinder', 'ap dhillon', 'anuv jain', 'darshan raval', 'armaan malik',
            'sonu nigam', 'alka yagnik', 'sunidhi chauhan', 'kk', 'mohit chauhan',
            'aashiqui', 'kabir singh', 'arijit singh', 'afusic', 'pal pal', 'kesariya'
        ];
        if (hindiKeywords.some(matchesKeyword)) {
            return 'hindi';
        }

        // 3. Keyword checks for Japanese / Anime
        const animeKeywords = [
            'anime', 'opening', 'ending', 'ost', 'lisa', 'yoasobi', 'kenshi yonezu',
            'ado', 'eve', 'aimer', 'j-pop', 'jpop', 'vocaloid', 'radwimps',
            'unravel', 'gurenge', 'naruto', 'bleach', 'jujutsu', 'demon slayer',
            'kimetsu', 'shingeki', 'attack on titan', 'chainsaw man', 'bocchi'
        ];
        if (animeKeywords.some(matchesKeyword)) {
            return 'japanese';
        }

        // 4. Keyword checks for Korean / K-Pop
        const kpopKeywords = [
            'kpop', 'k-pop', 'bts', 'blackpink', 'twice', 'stray kids', 'newjeans',
            'seventeen', 'exo', 'aespa', 'ive', 'itzy', 'le sserafim', 'red velvet',
            'iu', 'jungkook', 'jimin', 'suga', 'taeyeon'
        ];
        if (kpopKeywords.some(matchesKeyword)) {
            return 'korean';
        }

        return null;
    }

    /**
     * Builds prioritized multi-stage search queries.
     */
    static buildSearchQueries(context) {
        const queries = [];
        const { title, artist, album } = context;

        // Primary search
        if (title && artist) {
            queries.push(`${title} ${artist} similar songs`);
        } else if (title) {
            queries.push(`${title} similar songs`);
        }

        // Fallback 1: Similar artists songs / artist songs
        if (artist) {
            queries.push(`${artist} similar artists songs`);
        } else if (album) {
            queries.push(`${album} songs`);
        }

        // Fallback 2: Related songs by title
        if (title) {
            queries.push(`${title} related songs`);
        }

        return queries.filter(q => q && q.trim().length > 0);
    }

    /**
     * Validates whether a candidate track is acceptable for autoplay.
     */
    static isValidCandidate(candidate, context, recentSet) {
        if (!candidate || !candidate.title) return false;

        // Must have valid duration (between 45 seconds and 12 minutes)
        const duration = Number(candidate.duration) || 0;
        if (duration < 45 || duration > 720) {
            return false;
        }

        // Check recent history and queue duplication
        if (candidate.url && recentSet.has(this.normalizeUrl(candidate.url))) return false;
        if (candidate.id && recentSet.has(String(candidate.id))) return false;
        if (candidate.youtubeUrl && recentSet.has(this.normalizeUrl(candidate.youtubeUrl))) return false;

        // Check title match with current track (prevent same song)
        const candTitleNorm = candidate.title.toLowerCase().replace(/[^a-z0-9]/g, '');
        const currTitleNorm = (context.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (candTitleNorm && currTitleNorm && (candTitleNorm === currTitleNorm || candTitleNorm.includes(currTitleNorm))) {
            return false;
        }

        // Filter out non-music titles
        const titleLower = candidate.title.toLowerCase();
        for (const blocked of BLOCKED_TITLE_KEYWORDS) {
            if (titleLower.includes(blocked)) return false;
        }

        return true;
    }

    /**
     * Multi-factor relevance scoring for a candidate track.
     */
    static scoreCandidate(candidate, context, player) {
        let score = 0;
        const candTitleLower = (candidate.title || '').toLowerCase();
        const candArtistLower = (candidate.artist || candidate.uploader || candidate.channel || '').toLowerCase();
        const currArtistLower = (context.artist || '').toLowerCase();
        const currTitleLower = (context.title || '').toLowerCase();

        // 1. Same Artist bonus (+30) with Artist Balance protection
        if (currArtistLower && (candArtistLower.includes(currArtistLower) || candTitleLower.includes(currArtistLower))) {
            // Check how many of the last 3 tracks were by this same artist
            let recentSameArtistCount = 0;
            if (player && Array.isArray(player.previousTracks)) {
                const lastFew = player.previousTracks.slice(-3);
                for (const pt of lastFew) {
                    const ptArtist = (pt.artist || pt.uploader || '').toLowerCase();
                    if (ptArtist && ptArtist.includes(currArtistLower)) {
                        recentSameArtistCount++;
                    }
                }
            }

            if (recentSameArtistCount >= 2) {
                // Diminish bonus to encourage artist variety after 2 consecutive plays
                score += 10;
            } else {
                score += 30;
            }
        } else {
            // Similar artist bonus (+15)
            score += 15;
        }

        // 2. Album / Franchise match (+20)
        if (context.album) {
            const albumLower = context.album.toLowerCase();
            if (candTitleLower.includes(albumLower) || candArtistLower.includes(albumLower)) {
                score += 20;
            }
        }

        // 3. Language & Style Consistency (+20 or penalty)
        const candidateLang = this.detectLanguage(candidate.title, candidate.artist);
        if (context.language) {
            if (candidateLang === context.language) {
                score += 20;
            } else if (candidateLang && candidateLang !== context.language) {
                // Different language penalty (e.g. Hindi playing suddenly switching to Russian)
                score -= 25;
            }
        }

        // 4. Official Audio / Music Video preference (+12)
        if (
            candTitleLower.includes('official') ||
            candTitleLower.includes('audio') ||
            candArtistLower.includes('vevo') ||
            candArtistLower.includes('topic') ||
            candArtistLower.includes('records')
        ) {
            score += 12;
        }

        // 5. Duration Proximity (+10)
        const candDuration = Number(candidate.duration) || 0;
        const currDuration = Number(context.duration) || 0;
        if (candDuration >= 150 && candDuration <= 360) {
            score += 10; // Standard radio song length (2.5 to 6 mins)
        }
        if (currDuration > 0 && Math.abs(candDuration - currDuration) <= 60) {
            score += 5; // Close duration
        }

        // 6. Quality penalties
        if (candTitleLower.includes('live at') || candTitleLower.includes('live concert') || candTitleLower.includes('live performance')) {
            if (!currTitleLower.includes('live')) score -= 15;
        }
        if (candTitleLower.includes('slowed') || candTitleLower.includes('reverb') || candTitleLower.includes('sped up') || candTitleLower.includes('nightcore')) {
            if (!currTitleLower.includes('slowed') && !currTitleLower.includes('nightcore')) score -= 20;
        }
        if (candTitleLower.includes('karaoke') || candTitleLower.includes('instrumental')) {
            if (!currTitleLower.includes('instrumental') && !currTitleLower.includes('karaoke')) score -= 25;
        }

        return score;
    }

    /**
     * Normalizes a URL for comparison.
     */
    static normalizeUrl(url) {
        if (!url || typeof url !== 'string') return '';
        try {
            return url.trim().toLowerCase().replace(/(&|\?)t=\d+/g, '');
        } catch (_) {
            return url;
        }
    }

    /**
     * Retrieves cached autoplay recommendations if within TTL.
     */
    static getCachedResults(query) {
        const key = query.toLowerCase().trim();
        const entry = autoplayCache.get(key);
        if (!entry) return null;

        if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
            autoplayCache.delete(key);
            return null;
        }

        return entry.candidates;
    }

    /**
     * Stores autoplay recommendations in cache.
     */
    static setCachedResults(query, candidates) {
        const key = query.toLowerCase().trim();
        if (autoplayCache.size >= 100) {
            // Prune oldest
            const firstKey = autoplayCache.keys().next().value;
            if (firstKey) autoplayCache.delete(firstKey);
        }
        autoplayCache.set(key, {
            candidates: candidates,
            timestamp: Date.now()
        });
    }
}

module.exports = AutoplayEngine;
