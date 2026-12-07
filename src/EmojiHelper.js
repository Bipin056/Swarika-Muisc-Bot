/**
 * Swarika Custom Discord Emoji Helper
 * Thin wrapper around config/emojis.js (the single source of truth for application emojis).
 */

const appEmojis = require('../config/emojis');

const PLATFORM_EMOJIS = {
    get youtube() {
        return { id: '1579072824398839958', name: 'YouTube', raw: appEmojis.youtube, fallback: appEmojis.fallback.youtube, displayName: 'YouTube' };
    },
    get spotify() {
        return { id: '1579072920314052668', name: 'spotify', raw: appEmojis.spotify, fallback: appEmojis.fallback.spotify, displayName: 'Spotify' };
    },
    soundcloud: {
        id: null,
        name: 'soundcloud',
        raw: appEmojis.fallback.default,
        fallback: appEmojis.fallback.default,
        displayName: 'SoundCloud'
    },
    apple: {
        id: null,
        name: 'apple',
        raw: '🍎',
        fallback: '🍎',
        displayName: 'Apple Music'
    },
    direct: {
        id: null,
        name: 'direct',
        raw: appEmojis.link,
        fallback: appEmojis.fallback.link,
        displayName: 'Direct Link'
    },
    default: {
        id: null,
        name: 'music',
        raw: appEmojis.fallback.default,
        fallback: appEmojis.fallback.default,
        displayName: 'Music'
    }
};

class EmojiHelper {
    static getMusicEmoji() {
        return appEmojis.fallback.default;
    }

    static getLoadingEmoji() {
        return appEmojis.loading;
    }

    static getYouTubeEmoji() {
        return appEmojis.youtube;
    }

    static getSpotifyEmoji() {
        return appEmojis.spotify;
    }

    static getPlatformEmoji(platform) {
        const key = (platform || 'default').toLowerCase();
        if (key === 'youtube' || key === 'yt') return appEmojis.youtube;
        if (key === 'spotify') return appEmojis.spotify;
        if (key === 'apple' || key === 'applemusic') return '🍎';
        if (key === 'direct' || key === 'http') return appEmojis.link;
        return appEmojis.fallback.default;
    }

    static getPlatformLabel(platform) {
        const key = (platform || 'default').toLowerCase();
        const entry = PLATFORM_EMOJIS[key] || PLATFORM_EMOJIS.default;
        return `${this.getPlatformEmoji(key)} ${entry.displayName}`;
    }

    static getPlatformEmojiEntry(platform) {
        const key = (platform || 'default').toLowerCase();
        return PLATFORM_EMOJIS[key] || PLATFORM_EMOJIS.default;
    }
}

module.exports = EmojiHelper;
