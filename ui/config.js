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
        primary: parseHexColor(process.env.EMBED_COLOR || '#3B82F6', 0x3B82F6), // Blue-styled primary
        blue: 0x3B82F6,
        success: 0x10B981,
        error: 0xEF4444,
        warning: 0xF59E0B,
        info: 0x3B82F6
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
        autoplay247: '♾️',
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
        prev: '⏮️',
        pause: '⏸️',
        play: '▶️',
        next: '⏭️',
        stop: '⏹️',
        loop: '🔁',
        shuffle: '🔀',
        autoplay: '♾️',
        volume: '🔊',
        home: '🏠',
        back: '◀️'
    },

    limits: {
        maxComponents: 40,
        maxTextChars: 4000
    }
};
