/**
 * Swarika™ — Outgoing Message Safety Net
 * Installed once in index.js around Discord reply/send/edit/update methods.
 * 1) Converts/rejects classic EmbedBuilder payloads sent to users (throws in development).
 * 2) Replaces unknown <a?:name:id> custom emojis not in config/emojis.js with unicode fallbacks.
 * 3) Detects and logs raw :word: shortcodes.
 */

const { Message, TextChannel, DMChannel, BaseInteraction, MessageFlags } = require('discord.js');
const appEmojis = require('../config/emojis');
const Logger = require('../src/utils/Logger');
const botState = require('./botState');

const GUARDED = Symbol('swarikaOutgoingGuarded');
const warnedBadEmojis = new Set();
const warnedShortcodes = new Set();

function getVerifiedEmojiIds() {
    const ids = new Set();
    for (const val of Object.values(appEmojis.HARDCODED || {})) {
        const m = /^<(?:a)?:[^:]+:(\d+)>$/.exec(String(val));
        if (m) ids.add(m[1]);
    }
    return ids;
}

function sanitizeText(str, caller) {
    if (typeof str !== 'string' || !str) return str;
    const verifiedIds = getVerifiedEmojiIds();

    // 1. Check custom emoji IDs <a?:name:id>
    let out = str.replace(/<(a)?:([A-Za-z0-9_]+):(\d{15,})>/g, (full, _anim, name, id) => {
        if (verifiedIds.has(id)) return full;
        if (!warnedBadEmojis.has(id)) {
            warnedBadEmojis.add(id);
            Logger.warn('OutgoingGuard', `Unknown custom emoji "${full}" at ${caller}; replacing with unicode fallback.`);
        }
        const lower = name.toLowerCase();
        if (lower.includes('loading')) return appEmojis.fallback.loading;
        if (lower.includes('youtube')) return appEmojis.fallback.youtube;
        if (lower.includes('spotify')) return appEmojis.fallback.spotify;
        if (lower.includes('link')) return appEmojis.fallback.link;
        if (lower.includes('shuffle')) return appEmojis.fallback.shuffle;
        if (lower.includes('loop')) return appEmojis.fallback.loop;
        if (lower.includes('autoplay')) return appEmojis.fallback.autoplay;
        if (lower.includes('previous') || lower.includes('pervious')) return appEmojis.fallback.previous;
        if (lower.includes('skip')) return appEmojis.fallback.skip;
        if (lower.includes('stop')) return appEmojis.fallback.stop;
        if (lower.includes('pause')) return appEmojis.fallback.pause;
        if (lower.includes('play')) return appEmojis.fallback.play;
        return appEmojis.fallback.default;
    });

    // 2. Scan for raw :word: shortcodes (ignore <a?:name:id>, <t:...>, URLs)
    const stripped = out
        .replace(/<(?:a)?:[A-Za-z0-9_]+:\d{15,}>/g, '')
        .replace(/<t:\d+(?::[A-Za-z])?>/g, '')
        .replace(/https?:\/\/\S+/g, '');
    const scMatch = stripped.match(/:([A-Za-z][A-Za-z0-9_]{2,}):/);
    if (scMatch && !warnedShortcodes.has(scMatch[0])) {
        warnedShortcodes.add(scMatch[0]);
        Logger.warn('OutgoingGuard', `Raw shortcode "${scMatch[0]}" detected at ${caller}`);
    }

    return out;
}

function sanitizeComponentsTree(node, caller) {
    if (!node) return;
    if (Array.isArray(node)) {
        node.forEach(n => sanitizeComponentsTree(n, caller));
        return;
    }
    if (node.data && typeof node.data === 'object') {
        if (typeof node.data.content === 'string') {
            node.data.content = sanitizeText(node.data.content, caller);
        }
        if (Array.isArray(node.components)) {
            sanitizeComponentsTree(node.components, caller);
        }
        if (Array.isArray(node.data.components)) {
            sanitizeComponentsTree(node.data.components, caller);
        }
        if (node.accessory) sanitizeComponentsTree(node.accessory, caller);
    } else if (typeof node === 'object') {
        if (typeof node.content === 'string') {
            node.content = sanitizeText(node.content, caller);
        }
        if (Array.isArray(node.components)) {
            sanitizeComponentsTree(node.components, caller);
        }
    }
}

function getCallerLocation() {
    const stack = (new Error().stack || '').split('\n').slice(2);
    const frame = stack.find(l => !l.includes('outgoingGuard.js') && !l.includes('node_modules')) || stack[0] || '';
    return frame.trim();
}

function sanitizePayload(payload) {
    if (!payload) return payload;
    const caller = getCallerLocation();

    if (typeof payload === 'string') {
        return sanitizeText(payload, caller);
    }
    if (typeof payload !== 'object') return payload;

    // (a) Classic embed guard
    const isV2 = typeof payload.flags === 'number' && (payload.flags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2;
    if (!isV2 && Array.isArray(payload.embeds) && payload.embeds.length > 0) {
        const errId = botState.recordError('OutgoingGuard', `Classic embed sent at ${caller}`);
        Logger.warn('OutgoingGuard', `[ID:${errId}] Classic embed blocked/converted at ${caller}`);
        if (process.env.NODE_ENV === 'development') {
            throw new Error(`[OutgoingGuard:${errId}] Classic embed sent to user at ${caller}`);
        }
        try {
            const ui = require('../ui/components');
            const converted = ui.fromLegacyEmbed(payload.embeds[0], { components: payload.components });
            payload = { ...converted, ephemeral: payload.ephemeral };
        } catch (_) {}
    }

    if (typeof payload.content === 'string') {
        payload.content = sanitizeText(payload.content, caller);
    }
    if (Array.isArray(payload.components)) {
        sanitizeComponentsTree(payload.components, caller);
    }
    return payload;
}

function wrapMethod(proto, methodName) {
    if (!proto || typeof proto[methodName] !== 'function') return;
    if (proto[methodName][GUARDED]) return;
    const orig = proto[methodName];
    const wrapped = function (payload, ...rest) {
        const safe = sanitizePayload(payload);
        return orig.call(this, safe, ...rest);
    };
    wrapped[GUARDED] = true;
    proto[methodName] = wrapped;
}

function installOutgoingGuard() {
    wrapMethod(Message.prototype, 'reply');
    wrapMethod(Message.prototype, 'edit');
    wrapMethod(TextChannel.prototype, 'send');
    wrapMethod(DMChannel.prototype, 'send');
    wrapMethod(BaseInteraction.prototype, 'reply');
    wrapMethod(BaseInteraction.prototype, 'editReply');
    wrapMethod(BaseInteraction.prototype, 'followUp');
    wrapMethod(BaseInteraction.prototype, 'update');
}

module.exports = {
    installOutgoingGuard,
    sanitizePayload,
    sanitizeText
};
