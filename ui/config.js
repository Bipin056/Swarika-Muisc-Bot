/**
 * Swarika™ — Central Components V2 UI Configuration (Fork Rebranding Hub)
 * Edit this file (and config/emojis.js) to rebrand the bot name, links, colors, and emojis.
 */

const config = require('../config');

function parseHexColor(hex, fallback = 0x3B82F6) {
    if (typeof hex === 'number' && Number.isFinite(hex)) return hex;
    if (typeof hex === 'string') {
        const clean = hex.replace('#', '').trim();
        if (/^[0-9a-fA-F]{6}$/.test(clean)) {
            return parseInt(clean, 16);
        }
    }
    return fallback;
}

module.exports = {
    brandName: config.bot?.name || 'Swarika™',
    brandUrl: config.bot?.website || 'https://example.com',
    supportUrl: config.bot?.supportServer || 'https://discord.gg/HmF4ysfae4',
    inviteUrl: config.bot?.invite || `https://discord.com/oauth2/authorize?client_id=${process.env.CLIENT_ID || 'YOUR_CLIENT_ID'}&permissions=3148800&scope=bot%20applications.commands`,

    colors: {
        primary: parseHexColor(process.env.EMBED_COLOR || '#8B5CF6', 0x8B5CF6), // Swarika purple primary
        purple: 0x8B5CF6,
        blue: 0x3B82F6,
        success: 0x10B981,
        error: 0xEF4444,
        warning: 0xF59E0B,
        info: 0x8B5CF6
    },

    get sources() {
        const appEmojis = require('../config/emojis');
        return {
            spotify: appEmojis.spotify,
            youtube: appEmojis.youtube,
            soundcloud: appEmojis.fallback.default,
            apple_music: appEmojis.fallback.default,
            default: appEmojis.fallback.default
        };
    },

    emojis: {
        brand: '🎵',
        music: '🎵',
        queue: '📜',
        search: '🔎',
        help: '📖',
        filters: '🎛️',
        playlist: '💿',
        favorites: '❤️',
        get autoplay247() { return require('../config/emojis').autoplay; },
        settings: '⚙️',
        premium: '💎',
        stats: '📊',
        ping: '🏓',
        info: 'ℹ️',
        get links() { return require('../config/emojis').link; },
        tip: '💡',
        success: '✅',
        error: '❌',
        warning: '⚠️',
        get prev() { return require('../config/emojis').previous; },
        get pause() { return require('../config/emojis').pause; },
        get play() { return require('../config/emojis').play; },
        get next() { return require('../config/emojis').skip; },
        get stop() { return require('../config/emojis').stop; },
        get loop() { return require('../config/emojis').loop; },
        get shuffle() { return require('../config/emojis').shuffle; },
        get autoplay() { return require('../config/emojis').autoplay; },
        volume: '🔊',
        home: '🏠',
        back: '◀️'
    },

    limits: {
        maxComponents: 40,
        maxTextChars: 4000
    }
};
