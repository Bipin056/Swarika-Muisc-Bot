/**
 * Swarika™ — Central Verified Application Emoji Registry
 * Hardcoded, case-exact application emoji strings with startup ID verification
 * and automatic unicode fallbacks if an emoji ID is missing on the application.
 *
 * NOTE FOR FORKS: Discord application emojis belong to your own Discord Application.
 * Upload your own emojis in the Discord Developer Portal (or via scripts/upload-emojis.js)
 * and replace the IDs below with your application's emoji IDs.
 */

const Logger = require('../src/utils/Logger');

const HARDCODED = Object.freeze({
    link: '<:Link:1579077104715436073>',
    loading: '<a:loading:1579073158965764247>',
    youtube: '<:YouTube:1579072824398839958>',
    spotify: '<:spotify:1579072920314052668>',
    shuffle: '<:shuffle:1580835405673275402>',
    loop: '<:loop:1580835381488656434>',
    autoplay: '<:autoplay:1580834963908067328>',
    previous: '<:pervious:1580834249135624333>',
    skip: '<:skip:1580834154420113548>',
    stop: '<:stop:1580834098983870495>',
    pause: '<:pause:1580834014602862754>',
    play: '<:play:1580833924609871873>'
});

const fallback = Object.freeze({
    link: '🔗',
    loading: '⏳',
    youtube: '▶️',
    spotify: '🟢',
    shuffle: '🔀',
    loop: '🔁',
    autoplay: '♾️',
    previous: '⏮️',
    skip: '⏭️',
    stop: '⏹️',
    pause: '⏸️',
    play: '▶️',
    default: '🎵'
});

const activeState = {
    ...HARDCODED
};

function parseEmojiMeta(mention) {
    const match = /^<(a)?:([^:]+):(\d+)>$/.exec(String(mention || ''));
    if (!match) return null;
    return {
        animated: Boolean(match[1]),
        name: match[2],
        id: match[3]
    };
}

/**
 * Fetches application emojis on startup and confirms each hardcoded ID exists.
 * If any ID is missing, logs a clear warning naming it and switches to fallback.
 * @param {import('discord.js').Client} client
 */
async function loadApplicationEmojis(client) {
    // Reset to hardcoded defaults before checking
    Object.assign(activeState, HARDCODED);

    try {
        if (!client?.application?.emojis?.fetch) {
            Logger.warn('Emojis', 'client.application.emojis.fetch unavailable; using unicode fallbacks.');
            for (const key of Object.keys(HARDCODED)) {
                activeState[key] = fallback[key];
            }
            return { verified: [], missing: Object.keys(HARDCODED) };
        }

        const fetched = await client.application.emojis.fetch();
        const fetchedIds = new Set();
        if (fetched && typeof fetched.values === 'function') {
            for (const e of fetched.values()) {
                if (e?.id) fetchedIds.add(String(e.id));
            }
        }

        const verified = [];
        const missing = [];

        for (const [key, mention] of Object.entries(HARDCODED)) {
            const meta = parseEmojiMeta(mention);
            if (meta && fetchedIds.has(meta.id)) {
                activeState[key] = mention;
                verified.push(key);
            } else {
                activeState[key] = fallback[key];
                missing.push(`${key} (${meta?.id || 'unknown'})`);
            }
        }

        if (missing.length > 0) {
            Logger.warn('Emojis', `Missing application emoji ID(s): ${missing.join(', ')}. Using unicode fallbacks.`);
        } else {
            Logger.success('Emojis', `Verified all ${verified.length} application emojis (${verified.join(', ')}).`);
        }

        return { verified, missing };
    } catch (err) {
        Logger.warn('Emojis', `Failed to verify application emojis: ${err?.message || err}. Using unicode fallbacks.`);
        for (const key of Object.keys(HARDCODED)) {
            activeState[key] = fallback[key];
        }
        return { verified: [], missing: Object.keys(HARDCODED) };
    }
}

/**
 * Returns an emoji object { id, name, animated } for Discord buttons/select menus,
 * or { name: unicodeFallback } if the emoji is currently in fallback mode.
 */
function asObject(key) {
    const current = activeState[key] || fallback[key] || fallback.default;
    const meta = parseEmojiMeta(current);
    if (meta) return meta;
    return { name: current };
}

/**
 * Picks source emoji by track sourceName/platform.
 */
function getSourceEmoji(track) {
    const src = String(
        track?.sourceName ||
        track?.info?.sourceName ||
        track?.requestedSource ||
        track?.platform ||
        track?.source ||
        ''
    ).toLowerCase();

    if (src === 'youtube' || src === 'youtubemusic' || src.includes('youtube')) {
        return activeState.youtube;
    }
    if (src === 'spotify' || src.includes('spotify')) {
        return activeState.spotify;
    }
    return fallback.default;
}

module.exports = {
    get link() { return activeState.link; },
    get loading() { return activeState.loading; },
    get youtube() { return activeState.youtube; },
    get spotify() { return activeState.spotify; },
    get shuffle() { return activeState.shuffle; },
    get loop() { return activeState.loop; },
    get autoplay() { return activeState.autoplay; },
    get previous() { return activeState.previous; },
    get skip() { return activeState.skip; },
    get stop() { return activeState.stop; },
    get pause() { return activeState.pause; },
    get play() { return activeState.play; },
    fallback,
    HARDCODED,
    asObject,
    loadApplicationEmojis,
    getSourceEmoji
};
