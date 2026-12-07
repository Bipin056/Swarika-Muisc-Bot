/**
 * Swarika Music Bot — Autoplay 3.0
 * Lightweight Personal Music Recommender & User Profile Manager
 * 
 * Provides an explainable, lightweight online ML / recommendation layer:
 * 1. Per-user profile tracking (artists, genres, languages, keywords, play/skip counts)
 * 2. Play, completion, and duration-weighted skip signals (early vs late skips)
 * 3. Short-term session preferences blended with historical profile (60% session / 40% history)
 * 4. Group listening support for multiple active voice channel listeners
 * 5. Weight decay every 25 interactions to prevent single-artist locks
 * 6. Exploration vs Exploitation selection (85% exploit, 15% explore)
 * 7. Privacy-preserving lightweight JSON persistence with safe corruption recovery
 */

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

const DB_FILE_PATH = path.join(__dirname, '..', 'database', 'music_profiles.json');

// Stop words for lightweight keyword tokenization
const STOP_WORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'in', 'on', 'at', 'to', 'for', 'of', 'with', 'by',
    'from', 'up', 'about', 'into', 'over', 'after', 'beneath', 'under', 'above',
    'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
    'do', 'does', 'did', 'but', 'if', 'then', 'else', 'when', 'up', 'down',
    'song', 'music', 'video', 'official', 'audio', 'lyric', 'lyrics', 'visualizer',
    'remastered', 'version', 'hd', '4k', 'live', 'records', 'vevo', 'channel',
    'full', 'original', 'theme', 'ost', 'soundtrack', 'feat', 'ft', 'prod',
    'album', 'track', 'mix', 'audio', 'hq', 'clean', 'radio', 'edit'
]);

// Curated genre patterns for lightweight extraction
const GENRE_DICTIONARY = {
    romantic: ['romantic', 'romance', 'love', 'ishq', 'pyaar', 'dil', 'heart', 'mohabbat', 'humsafar', 'tum hi ho', 'channa mereya', 'pal pal'],
    bollywood: ['bollywood', 'hindi', 't-series', 'zeemusic', 'yrf', 'filmi', 'arijit', 'atif aslam', 'jubin nautiyal', 'shreya ghoshal', 'pritam'],
    sufi: ['sufi', 'qawwali', 'khwaja', 'maula', 'dargah', 'nusrat', 'rahat fateh', 'bulleh'],
    punjabi: ['punjabi', 'bhangra', 'sidhu', 'diljit', 'ap dhillon', 'karan aujla', 'shubh', 'talwiinder', 'amrit maan'],
    pop: ['pop', 'dance pop', 'electropop', 'synthpop', 'billboard', 'taylor', 'dua lipa', 'ariana', 'ed sheeran'],
    rock: ['rock', 'alternative rock', 'hard rock', 'grunge', 'punk', 'linkin park', 'green day', 'queen'],
    metal: ['metal', 'heavy metal', 'metalcore', 'thrash', 'death metal', 'slipknot', 'metallica', 'system of a down'],
    edm: ['edm', 'electronic', 'dance', 'club', 'house', 'techno', 'remix', 'dj', 'tiesto', 'garrix', 'avicii', 'marshmello'],
    hiphop: ['hiphop', 'hip-hop', 'rap', 'trap', 'drill', 'freestyle', 'drake', 'eminem', 'kanye', 'kendrick'],
    lofi: ['lofi', 'lo-fi', 'chill', 'relax', 'study beats', 'ambient', 'sleep'],
    anime: ['anime', 'opening', 'ending', 'ost', 'j-pop', 'jpop', 'yoasobi', 'lisa', 'ado', 'eve', 'aimer'],
    kpop: ['kpop', 'k-pop', 'bts', 'blackpink', 'twice', 'stray kids', 'newjeans', 'aespa'],
    ghazal: ['ghazal', 'jagjit singh', 'pankaj udhas', 'mehdi hassan', 'ghulam ali'],
    acoustic: ['acoustic', 'unplugged', 'piano', 'guitar', 'stripped']
};

// Default scoring weights (configurable)
const DEFAULT_WEIGHTS = {
    context: 0.40,
    userPreference: 0.30,
    artist: 0.10,
    genre: 0.08,
    language: 0.05,
    keyword: 0.05,
    novelty: 0.02
};

class UserProfileManager {
    constructor() {
        this.filePath = DB_FILE_PATH;
        this.profiles = new Map(); // userId -> profile
        this.weights = { ...DEFAULT_WEIGHTS };
        this.saveTimeout = null;
        this.saveDelayMs = 1000;
        this.ensureFileExists();
        this.loadProfiles();
    }

    ensureFileExists() {
        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            if (!fs.existsSync(this.filePath)) {
                fs.writeFileSync(this.filePath, JSON.stringify({ profiles: {} }, null, 4), 'utf8');
            }
        } catch (error) {
            console.error('❌ Failed to initialize music profile database:', error.message);
        }
    }

    loadProfiles() {
        try {
            if (!fs.existsSync(this.filePath)) return;
            const content = fs.readFileSync(this.filePath, 'utf8');
            const data = JSON.parse(content);
            const profiles = data.profiles || {};
            for (const [userId, profile] of Object.entries(profiles)) {
                this.profiles.set(String(userId), this.sanitizeProfile(profile, userId));
            }
        } catch (error) {
            console.error('⚠️ Failed to load music profiles, creating safe backup:', error.message);
            try {
                if (fs.existsSync(this.filePath)) {
                    fs.copyFileSync(this.filePath, `${this.filePath}.bak.${Date.now()}`);
                }
            } catch (_) {}
            this.profiles = new Map();
        }
    }

    scheduleSave() {
        if (this.saveTimeout) {
            clearTimeout(this.saveTimeout);
        }
        this.saveTimeout = setTimeout(() => {
            this.saveProfiles();
        }, this.saveDelayMs);
    }

    saveProfiles() {
        try {
            const profilesObj = {};
            for (const [userId, profile] of this.profiles.entries()) {
                profilesObj[userId] = profile;
            }
            fs.writeFileSync(this.filePath, JSON.stringify({ profiles: profilesObj }, null, 4), 'utf8');
        } catch (error) {
            console.error('❌ Failed to save music profiles to disk:', error.message);
        }
    }

    sanitizeProfile(raw = {}, userId = '') {
        return {
            userId: String(userId || raw.userId || ''),
            artists: typeof raw.artists === 'object' && raw.artists ? raw.artists : {},
            genres: typeof raw.genres === 'object' && raw.genres ? raw.genres : {},
            languages: typeof raw.languages === 'object' && raw.languages ? raw.languages : {},
            keywords: typeof raw.keywords === 'object' && raw.keywords ? raw.keywords : {},
            playedTracks: typeof raw.playedTracks === 'object' && raw.playedTracks ? raw.playedTracks : {},
            skippedTracks: typeof raw.skippedTracks === 'object' && raw.skippedTracks ? raw.skippedTracks : {},
            likedTracks: typeof raw.likedTracks === 'object' && raw.likedTracks ? raw.likedTracks : {},
            averageTrackDuration: Number(raw.averageTrackDuration) || 0,
            totalPlays: Number(raw.totalPlays) || 0,
            totalSkips: Number(raw.totalSkips) || 0,
            totalCompletions: Number(raw.totalCompletions) || 0,
            history: Array.isArray(raw.history) ? raw.history.slice(-50) : [],
            lastActive: Number(raw.lastActive) || Date.now(),
            interactionCount: Number(raw.interactionCount) || 0
        };
    }

    /**
     * Retrieves or creates a user's listening profile.
     * @param {string} userId
     * @returns {object}
     */
    getProfile(userId) {
        if (!userId) return null;
        const key = String(userId);
        let profile = this.profiles.get(key);
        if (!profile) {
            profile = this.sanitizeProfile({ userId: key }, key);
            this.profiles.set(key, profile);
        }
        return profile;
    }

    /**
     * Resets a user's listening profile (Privacy / Data minimization).
     * @param {string} userId
     * @returns {boolean}
     */
    resetProfile(userId) {
        if (!userId) return false;
        const key = String(userId);
        const deleted = this.profiles.delete(key);
        if (deleted) {
            this.scheduleSave();
        }
        return deleted;
    }

    /**
     * Initializes an in-memory session profile for a MusicPlayer.
     * @returns {object}
     */
    createSessionProfile() {
        return {
            artists: {},
            genres: {},
            languages: {},
            keywords: {},
            playedTracks: new Set(),
            skippedTracks: new Set(),
            trackCount: 0
        };
    }

    /**
     * Lightweight tokenizer: extracts normalized keywords from track title & metadata.
     * @param {string} text
     * @returns {string[]}
     */
    extractKeywords(text = '') {
        if (!text || typeof text !== 'string') return [];
        const clean = text
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        const words = clean.split(' ');
        const tokens = new Set();

        for (const w of words) {
            if (w.length >= 2 && w.length <= 25 && !STOP_WORDS.has(w) && !/^\d+$/.test(w)) {
                tokens.add(w);
            }
        }

        return Array.from(tokens);
    }

    /**
     * Detects matching genres based on title, artist, and album.
     * @param {string} title
     * @param {string} artist
     * @param {string} album
     * @returns {string[]}
     */
    inferGenres(title = '', artist = '', album = '') {
        const text = `${title} ${artist} ${album}`.toLowerCase();
        const detected = new Set();

        for (const [genre, keywords] of Object.entries(GENRE_DICTIONARY)) {
            for (const kw of keywords) {
                if (text.includes(kw)) {
                    detected.add(genre);
                    break;
                }
            }
        }

        return Array.from(detected);
    }

    /**
     * Normalizes an artist name for consistent scoring.
     * @param {string} artist
     * @returns {string}
     */
    normalizeArtist(artist = '') {
        if (!artist || typeof artist !== 'string') return '';
        return artist
            .toLowerCase()
            .replace(/\s*-\s*topic$/i, '')
            .replace(/\s*vevo$/i, '')
            .replace(/\s*official$/i, '')
            .trim();
    }

    /**
     * Generates a unique track identifier.
     * @param {object} track
     * @returns {string}
     */
    getTrackKey(track) {
        if (!track) return '';
        if (track.url) return track.url.trim().toLowerCase().replace(/(&|\?)t=\d+/g, '');
        if (track.id) return String(track.id);
        return `${track.title || ''}_${track.artist || ''}`.toLowerCase().replace(/\s+/g, '');
    }

    /**
     * Records the start of a track playback.
     * @param {import('./MusicPlayer')} player
     * @param {object} track
     */
    recordTrackStart(player, track) {
        if (!track || !player) return;
        const userId = this.resolveUserId(player, track);
        if (!userId) return;

        const profile = this.getProfile(userId);
        if (!profile) return;

        profile.totalPlays++;
        profile.lastActive = Date.now();

        const trackKey = this.getTrackKey(track);
        if (trackKey) {
            profile.playedTracks[trackKey] = (profile.playedTracks[trackKey] || 0) + 1;
        }

        const duration = Number(track.duration) || 0;
        if (duration > 0) {
            profile.averageTrackDuration = profile.averageTrackDuration > 0
                ? Math.round((profile.averageTrackDuration * 0.8) + (duration * 0.2))
                : duration;
        }

        // Update session profile
        if (player.sessionProfile) {
            player.sessionProfile.trackCount++;
            if (trackKey) player.sessionProfile.playedTracks.add(trackKey);
        }

        this.scheduleSave();
    }

    /**
     * Observes playback outcome (completion, early skip, late skip) and adjusts profile weights.
     * @param {import('./MusicPlayer')} player
     * @param {object} track
     * @param {string} reason 'complete' | 'idle' | 'skip' | 'stop'
     * @param {number} playedMs
     * @param {number} totalDurationMs
     */
    recordPlaybackResult(player, track, reason = 'idle', playedMs = 0, totalDurationMs = 0) {
        if (!track || !player) return;
        const userId = this.resolveUserId(player, track);
        if (!userId) return;

        const profile = this.getProfile(userId);
        if (!profile) return;

        const durationMs = totalDurationMs > 0 ? totalDurationMs : (Number(track.duration) * 1000) || 0;
        const ratio = durationMs > 0 ? (playedMs / durationMs) : (playedMs >= 60000 ? 0.8 : 0.2);

        // Section 21: Strictly use original Spotify metadata for learning (never YouTube uploader)
        const originalArtist = track.primaryArtist || track.artist || (track.platform === 'spotify' ? null : track.uploader);
        const artist = this.normalizeArtist(originalArtist);
        const genres = this.inferGenres(track.title, artist, track.album);
        const language = track.language || null;
        const keywords = this.extractKeywords(track.title);
        const trackKey = this.getTrackKey(track);

        const isComplete = reason === 'complete' || reason === 'idle' || reason === 'watchdog' || ratio >= 0.80;
        const isSkip = reason === 'skip' || reason === 'stop';

        profile.interactionCount = (profile.interactionCount || 0) + 1;
        profile.lastActive = Date.now();

        // History: record both requested source and playback source
        if (!Array.isArray(profile.history)) profile.history = [];
        profile.history.push({
            title: track.title,
            artist: originalArtist,
            requestedSource: track.requestedSource || track.platform || 'youtube',
            playbackSource: track.playbackSource || track.sourcePlatform || 'youtube',
            timestamp: Date.now()
        });
        if (profile.history.length > 50) profile.history.shift();

        if (isComplete) {
            // Strong positive signal
            profile.totalCompletions++;
            this.adjustWeights(profile, artist, genres, language, keywords, 2.5, 2.0, 1.5, 1.0);

            if (player.sessionProfile) {
                this.adjustWeights(player.sessionProfile, artist, genres, language, keywords, 2.0, 1.5, 1.0, 0.8);
            }

            console.log(chalk.magenta(`🧠 Learning:\nCompleted: +preference (${track.title || 'Track'})\n`));

        } else if (isSkip) {
            profile.totalSkips++;
            if (trackKey) {
                profile.skippedTracks[trackKey] = (profile.skippedTracks[trackKey] || 0) + 1;
            }
            if (player.sessionProfile && trackKey) {
                player.sessionProfile.skippedTracks.add(trackKey);
            }

            if (ratio < 0.20 || playedMs < 25000) {
                // Strong negative signal (hated song, skipped almost immediately)
                this.adjustWeights(profile, artist, genres, language, keywords, -3.0, -2.5, -2.0, -1.0);

                if (player.sessionProfile) {
                    this.adjustWeights(player.sessionProfile, artist, genres, language, keywords, -2.5, -2.0, -1.5, -0.8);
                }

                console.log(chalk.red(`🧠 Learning:\nSkipped early: -preference (${track.title || 'Track'})\n`));

            } else if (ratio < 0.70) {
                // Moderate negative signal
                this.adjustWeights(profile, artist, genres, language, keywords, -1.0, -1.0, -0.5, -0.5);

                if (player.sessionProfile) {
                    this.adjustWeights(player.sessionProfile, artist, genres, language, keywords, -0.8, -0.8, -0.4, -0.4);
                }

                console.log(chalk.yellow(`🧠 Learning:\nSkipped mid-song: -preference (${track.title || 'Track'})\n`));

            } else {
                // Song was nearly finished (weak negative / neutral)
                this.adjustWeights(profile, artist, genres, language, keywords, 0.5, 0.5, 0.2, 0.2);

                console.log(chalk.gray(`🧠 Learning:\nSkipped near end: neutral/positive preference (${track.title || 'Track'})\n`));
            }
        }

        // Apply decay every 25 interactions to prevent lock-in
        if (profile.interactionCount >= 25) {
            profile.interactionCount = 0;
            this.applyDecay(profile);
        }

        this.scheduleSave();
    }

    /**
     * Records a user like or toggle-unlike on a track.
     * Generates a strong positive recommendation signal.
     * @param {string} userId
     * @param {object} track
     * @param {import('./MusicPlayer')} [player]
     * @returns {{ success: boolean, liked: boolean, title?: string }}
     */
    recordLike(userId, track, player = null) {
        if (!userId || !track) return { success: false, liked: false };
        const profile = this.getProfile(userId);
        if (!profile) return { success: false, liked: false };

        if (!profile.likedTracks) profile.likedTracks = {};

        const trackKey = this.getTrackKey(track);
        if (!trackKey) return { success: false, liked: false };

        const isCurrentlyLiked = Boolean(profile.likedTracks[trackKey]);

        const originalArtist = track.primaryArtist || track.artist || (track.platform === 'spotify' ? null : track.uploader);
        const artist = this.normalizeArtist(originalArtist);
        const genres = this.inferGenres(track.title, artist, track.album);
        const language = track.language || null;
        const keywords = this.extractKeywords(track.title);

        if (isCurrentlyLiked) {
            // Toggle Unlike
            delete profile.likedTracks[trackKey];
            this.adjustWeights(profile, artist, genres, language, keywords, -3.0, -2.5, -2.0, -1.0);
            this.scheduleSave();
            return { success: true, liked: false, title: track.title };
        } else {
            // Like
            profile.likedTracks[trackKey] = Date.now();
            this.adjustWeights(profile, artist, genres, language, keywords, 3.5, 3.0, 2.0, 1.5);
            if (player && player.sessionProfile) {
                this.adjustWeights(player.sessionProfile, artist, genres, language, keywords, 3.0, 2.5, 1.5, 1.0);
            }
            this.scheduleSave();
            return { success: true, liked: true, title: track.title };
        }
    }

    /**
     * Increments/decrements weights with clamping.
     */
    adjustWeights(target, artist, genres, language, keywords, artistDelta, genreDelta, langDelta, kwDelta) {
        if (!target) return;
        if (!target.artists) target.artists = {};
        if (!target.genres) target.genres = {};
        if (!target.languages) target.languages = {};
        if (!target.keywords) target.keywords = {};

        // Artist weight (clamped between -25 and +50)
        if (artist) {
            const current = Number(target.artists[artist]) || 0;
            target.artists[artist] = Math.max(-25, Math.min(50, Math.round((current + artistDelta) * 10) / 10));
        }

        // Genres weights
        if (Array.isArray(genres)) {
            for (const g of genres) {
                const current = Number(target.genres[g]) || 0;
                target.genres[g] = Math.max(-25, Math.min(50, Math.round((current + genreDelta) * 10) / 10));
            }
        }

        // Language weight
        if (language) {
            const current = Number(target.languages[language]) || 0;
            target.languages[language] = Math.max(-25, Math.min(50, Math.round((current + langDelta) * 10) / 10));
        }

        // Keyword weights
        if (Array.isArray(keywords)) {
            for (const kw of keywords) {
                const current = Number(target.keywords[kw]) || 0;
                target.keywords[kw] = Math.max(-20, Math.min(30, Math.round((current + kwDelta) * 10) / 10));
            }
        }
    }

    /**
     * Applies gradual decay to old weights to let preferences evolve smoothly.
     * @param {object} profile
     */
    applyDecay(profile) {
        if (!profile) return;
        const decayFactor = 0.92;

        const pruneCategory = (obj) => {
            if (!obj || typeof obj !== 'object') return;
            for (const key of Object.keys(obj)) {
                obj[key] = Math.round(obj[key] * decayFactor * 10) / 10;
                // Prune near-zero weights to keep storage lean
                if (Math.abs(obj[key]) < 0.2) {
                    delete obj[key];
                }
            }
        };

        pruneCategory(profile.artists);
        pruneCategory(profile.genres);
        pruneCategory(profile.languages);
        pruneCategory(profile.keywords);
    }

    /**
     * Resolves the primary user ID for the current player track.
     */
    resolveUserId(player, track) {
        if (track && track.requestedBy && track.requestedBy.id && track.requestedBy.id !== player?.guild?.client?.user?.id) {
            return String(track.requestedBy.id);
        }
        if (player?.sessionUserId) {
            return String(player.sessionUserId);
        }
        if (player?.voiceChannel) {
            const listeners = player.voiceChannel.members.filter(m => !m.user.bot);
            if (listeners.size > 0) {
                return String(listeners.first().id);
            }
        }
        return null;
    }

    /**
     * Aggregates profiles of all active listeners in the voice channel (Group Listening, Part 15).
     * @param {string[]} userIds
     * @returns {object}
     */
    getGroupProfile(userIds = []) {
        if (!Array.isArray(userIds) || userIds.length === 0) {
            return this.sanitizeProfile();
        }

        if (userIds.length === 1) {
            return this.getProfile(userIds[0]);
        }

        const composite = this.sanitizeProfile({ userId: 'group' });
        const validProfiles = userIds
            .map(id => this.profiles.get(String(id)))
            .filter(Boolean);

        if (validProfiles.length === 0) {
            return composite;
        }

        const mergeCategory = (targetKey) => {
            const counts = {};
            const sums = {};

            for (const p of validProfiles) {
                const map = p[targetKey] || {};
                for (const [key, val] of Object.entries(map)) {
                    counts[key] = (counts[key] || 0) + 1;
                    sums[key] = (sums[key] || 0) + Number(val);
                }
            }

            for (const key of Object.keys(sums)) {
                // Average across the users who have a preference
                composite[targetKey][key] = Math.round((sums[key] / counts[key]) * 10) / 10;
            }
        };

        mergeCategory('artists');
        mergeCategory('genres');
        mergeCategory('languages');
        mergeCategory('keywords');

        return composite;
    }

    /**
     * Obtains the effective profile for scoring (blends historical user/group with session context).
     * FinalPreference = historicalPreference * 0.40 + sessionPreference * 0.60
     * @param {import('./MusicPlayer')} player
     * @returns {{ profile: object, sessionProfile: object, userLabel: string }}
     */
    getEffectiveProfile(player) {
        let profile = null;
        let userLabel = 'Guest';

        if (player?.voiceChannel) {
            const listeners = player.voiceChannel.members.filter(m => !m.user.bot);
            if (listeners.size > 1) {
                const userIds = Array.from(listeners.keys());
                profile = this.getGroupProfile(userIds);
                userLabel = `Group (${listeners.size} listeners)`;
            } else if (listeners.size === 1) {
                const firstUser = listeners.first().user;
                profile = this.getProfile(firstUser.id);
                userLabel = `${firstUser.username || firstUser.id}`;
            }
        }

        if (!profile && player?.sessionUserId) {
            profile = this.getProfile(player.sessionUserId);
            userLabel = `User: ${player.sessionUserId}`;
        }

        if (!profile) {
            profile = this.sanitizeProfile();
            userLabel = 'Cold Start (Neutral)';
        }

        const sessionProfile = player?.sessionProfile || this.createSessionProfile();
        return { profile, sessionProfile, userLabel };
    }

    /**
     * Evaluates a candidate track with ML and preference features.
     * @param {object} candidate
     * @param {object} context
     * @param {object} profile
     * @param {object} sessionProfile
     * @param {number} baseContextScore
     * @returns {object} Scored details
     */
    scoreCandidate(candidate, context, profile, sessionProfile, baseContextScore = 50) {
        const candArtist = this.normalizeArtist(candidate.artist || candidate.uploader);
        const candGenres = this.inferGenres(candidate.title, candArtist, candidate.album);
        const candLang = candidate.language || null;
        const candKeywords = this.extractKeywords(candidate.title);
        const trackKey = this.getTrackKey(candidate);

        // 1. Context Score (clamped to 0 - 100)
        const contextScore = Math.max(0, Math.min(100, Math.round(baseContextScore)));

        // Helper to blend historical (40%) and session (60%)
        const blendValue = (mapName, key) => {
            if (!key) return 0;
            const histVal = Number(profile[mapName]?.[key]) || 0;
            const sessVal = Number(sessionProfile[mapName]?.[key]) || 0;
            return (histVal * 0.40) + (sessVal * 0.60);
        };

        // 2. Artist Score (0 - 100, neutral = 50)
        let artistAffinity = 0;
        if (candArtist) {
            artistAffinity = blendValue('artists', candArtist);
        }
        const artistScore = Math.max(0, Math.min(100, Math.round(50 + (artistAffinity * 4))));

        // 3. Genre Score (0 - 100, neutral = 50)
        let genreScore = 50;
        if (candGenres.length > 0) {
            let genreSum = 0;
            for (const g of candGenres) {
                genreSum += blendValue('genres', g);
            }
            const avgGenreVal = genreSum / candGenres.length;
            genreScore = Math.max(0, Math.min(100, Math.round(50 + (avgGenreVal * 4))));
        }

        // 4. Language Score (0 - 100, neutral = 50)
        let languageScore = 50;
        if (candLang) {
            const langVal = blendValue('languages', candLang);
            languageScore = Math.max(0, Math.min(100, Math.round(50 + (langVal * 5))));
        }

        // 5. Keyword Score (0 - 100, neutral = 50)
        let keywordScore = 50;
        if (candKeywords.length > 0) {
            let kwSum = 0;
            let matchedKw = 0;
            for (const kw of candKeywords) {
                const kwVal = blendValue('keywords', kw);
                if (kwVal !== 0) {
                    kwSum += kwVal;
                    matchedKw++;
                }
            }
            if (matchedKw > 0) {
                const avgKw = kwSum / matchedKw;
                keywordScore = Math.max(0, Math.min(100, Math.round(50 + (avgKw * 5))));
            }
        }

        // 6. User Preference Score (aggregate of user features)
        const userPreferenceScore = Math.round(
            (artistScore * 0.35) +
            (genreScore * 0.30) +
            (languageScore * 0.20) +
            (keywordScore * 0.15)
        );

        // 7. Novelty Score (0 - 100)
        const playCount = Number(profile.playedTracks[trackKey]) || 0;
        let noveltyScore = 100;
        if (playCount === 1) noveltyScore = 65;
        else if (playCount === 2) noveltyScore = 35;
        else if (playCount >= 3) noveltyScore = 10;

        // 8. Skip Penalty
        let skipPenalty = 0;
        const skipCount = Number(profile.skippedTracks[trackKey]) || 0;
        if (skipCount > 0) {
            skipPenalty += Math.min(35, skipCount * 15);
        }
        if (artistAffinity < -5) {
            skipPenalty += 15;
        }

        // 9. Weighted Feature Scoring (Autoplay 3.0 formula)
        const rawFinalScore = (
            (contextScore * this.weights.context) +
            (userPreferenceScore * this.weights.userPreference) +
            (artistScore * this.weights.artist) +
            (genreScore * this.weights.genre) +
            (languageScore * this.weights.language) +
            (keywordScore * this.weights.keyword) +
            (noveltyScore * this.weights.novelty) -
            skipPenalty
        );

        const finalScore = Math.max(0, Math.min(100, Math.round(rawFinalScore)));

        return {
            finalScore,
            contextScore,
            userPreferenceScore,
            artistScore,
            genreScore,
            languageScore,
            keywordScore,
            noveltyScore,
            skipPenalty
        };
    }

    /**
     * Implements Exploration vs Exploitation (Part 12).
     * 85% exploit top candidate; 15% explore an alternative high-scoring candidate.
     * @param {Array<{ track: object, scores: object }>} scoredCandidates
     * @param {number} explorationRate
     * @returns {{ chosen: { track: object, scores: object }, isExploration: boolean }}
     */
    selectCandidate(scoredCandidates, explorationRate = 0.15) {
        if (!scoredCandidates || scoredCandidates.length === 0) {
            return { chosen: null, isExploration: false };
        }

        if (scoredCandidates.length === 1) {
            return { chosen: scoredCandidates[0], isExploration: false };
        }

        // Check if exploration triggers
        const shouldExplore = Math.random() < explorationRate;

        if (shouldExplore) {
            // Find candidates within 15 points of top candidate and having score >= 40
            const topScore = scoredCandidates[0].scores.finalScore;
            const explorationPool = scoredCandidates.slice(1, 4).filter(
                c => c.scores.finalScore >= 40 && (topScore - c.scores.finalScore) <= 15
            );

            if (explorationPool.length > 0) {
                const picked = explorationPool[Math.floor(Math.random() * explorationPool.length)];
                return { chosen: picked, isExploration: true };
            }
        }

        // Default: Exploitation (best candidate)
        return { chosen: scoredCandidates[0], isExploration: false };
    }
}

// Export singleton instance
module.exports = new UserProfileManager();
