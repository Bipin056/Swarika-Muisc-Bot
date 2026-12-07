/**
 * Swarika™ — Voice Channel Status Helper
 * Sets and clears Discord voice channel statuses using full application emojis
 * from config/emojis.js with automatic unicode fallback and 100-char safe truncation.
 */

const { Routes } = require('discord.js');
const appEmojis = require('../config/emojis');
const Logger = require('../src/utils/Logger');

const warnedGuilds = new Set();
const lastStatusByGuild = new Map();
let customEmojiSupported = null; // null = untested, true = supported, false = fallback to unicode

function isCustomEmojiEnabled() {
    const envVal = process.env.VC_STATUS_USE_CUSTOM_EMOJI;
    if (envVal !== undefined && String(envVal).toLowerCase() === 'false') {
        return false;
    }
    return customEmojiSupported !== false;
}

function logVcStatusMode() {
    const envEnabled = String(process.env.VC_STATUS_USE_CUSTOM_EMOJI || 'true').toLowerCase() !== 'false';
    Logger.info('VCStatus', `Mode: ${envEnabled ? 'custom application emojis (with auto unicode fallback)' : 'unicode fallback only'} (VC_STATUS_USE_CUSTOM_EMOJI=${envEnabled})`);
}

function getEmojiForTrack(trackOrText, useCustom) {
    if (!trackOrText || typeof trackOrText === 'string') {
        return appEmojis.fallback.default;
    }
    const src = String(
        trackOrText.sourceName ||
        trackOrText.info?.sourceName ||
        trackOrText.requestedSource ||
        trackOrText.platform ||
        trackOrText.source ||
        ''
    ).toLowerCase();

    if (src === 'youtube' || src === 'youtubemusic' || src.includes('youtube')) {
        return useCustom ? appEmojis.youtube : appEmojis.fallback.youtube;
    }
    if (src === 'spotify' || src.includes('spotify')) {
        return useCustom ? appEmojis.spotify : appEmojis.fallback.spotify;
    }
    return appEmojis.fallback.default;
}

/**
 * Formats "{sourceEmoji}・{Title}" within Discord's 100-character limit.
 * Truncates ONLY the title, never the emoji string.
 */
function formatVcStatus(trackOrText, useCustom = isCustomEmojiEnabled()) {
    if (!trackOrText) return '';
    const rawTitle = typeof trackOrText === 'string' ? trackOrText : (trackOrText.title || trackOrText.name || '');
    const cleanTitle = String(rawTitle).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanTitle) return '';

    const emoji = getEmojiForTrack(trackOrText, useCustom);
    const prefix = `${emoji}・`;
    const maxTitleLen = Math.max(1, 100 - prefix.length);
    const safeTitle = cleanTitle.length > maxTitleLen
        ? cleanTitle.slice(0, maxTitleLen - 1).trimEnd() + '…'
        : cleanTitle;

    return `${prefix}${safeTitle}`;
}

async function resolveVoiceChannelId(guildId, client, explicitChannelId = null) {
    if (explicitChannelId) return explicitChannelId;
    const guild = client?.guilds?.cache?.get(guildId);
    const player = client?.players?.get(guildId);
    return player?.voiceChannel?.id || guild?.members?.me?.voice?.channelId || null;
}

async function putVoiceStatus(client, channelId, status) {
    if (!client?.rest || !channelId) return false;
    await client.rest.put(Routes.channelVoiceStatus(channelId), {
        body: { status }
    });
    return true;
}

/**
 * Sets the voice channel status for a guild to "{sourceEmoji}・{Title}".
 * Verifies custom emoji rendering on first attempt and falls back to unicode if rejected/unrendered.
 */
async function setVcStatus(guildId, track, client = null, voiceChannelId = null) {
    if (!guildId) return false;
    if (!track) return clearVcStatus(guildId, client, voiceChannelId);

    const botClient = client || global.clients?.musicEmbedManager?.client || null;
    const channelId = await resolveVoiceChannelId(guildId, botClient, voiceChannelId);
    if (!channelId || !botClient?.rest) return false;

    const useCustom = isCustomEmojiEnabled();
    const formatted = formatVcStatus(track, useCustom);
    if (!formatted) return false;

    if (lastStatusByGuild.get(guildId) === formatted) return true;

    try {
        await putVoiceStatus(botClient, channelId, formatted);
        lastStatusByGuild.set(guildId, formatted);

        // Verify Discord accepted/preserved custom application emoji in voice status
        if (useCustom && formatted.startsWith('<')) {
            try {
                const chData = await botClient.rest.get(Routes.channel(channelId));
                const actualStatus = chData?.status ?? chData?.voice_status ?? null;
                if (typeof actualStatus === 'string' && actualStatus.length > 0 && !actualStatus.startsWith('<')) {
                    customEmojiSupported = false;
                    Logger.warn('VCStatus', 'Discord did not render application emoji in VC status; switching to unicode fallback.');
                    const unicodeFormatted = formatVcStatus(track, false);
                    await putVoiceStatus(botClient, channelId, unicodeFormatted);
                    lastStatusByGuild.set(guildId, unicodeFormatted);
                } else if (typeof actualStatus === 'string' && actualStatus.startsWith('<')) {
                    customEmojiSupported = true;
                }
            } catch (_) {}
        }

        return true;
    } catch (err) {
        if (err?.code === 50013 || err?.code === 50001 || err?.status === 403) {
            if (!warnedGuilds.has(guildId)) {
                warnedGuilds.add(guildId);
                Logger.warn('VCStatus', `Missing "Set Voice Channel Status" permission in guild ${guildId}; skipping VC status updates.`);
            }
            return false;
        }
        // If custom emoji caused an invalid form body (50035), retry with unicode
        if (useCustom && (err?.code === 50035 || err?.status === 400)) {
            customEmojiSupported = false;
            try {
                const unicodeFormatted = formatVcStatus(track, false);
                await putVoiceStatus(botClient, channelId, unicodeFormatted);
                lastStatusByGuild.set(guildId, unicodeFormatted);
                return true;
            } catch (_) {}
        }
        return false;
    }
}

/**
 * Clears the voice channel status for a guild.
 */
async function clearVcStatus(guildId, client = null, voiceChannelId = null) {
    if (!guildId) return false;
    const botClient = client || global.clients?.musicEmbedManager?.client || null;
    const channelId = await resolveVoiceChannelId(guildId, botClient, voiceChannelId);
    lastStatusByGuild.delete(guildId);
    if (!channelId || !botClient?.rest) return false;

    try {
        await putVoiceStatus(botClient, channelId, '');
        return true;
    } catch (err) {
        if (err?.code === 50013 || err?.code === 50001 || err?.status === 403) {
            if (!warnedGuilds.has(guildId)) {
                warnedGuilds.add(guildId);
                Logger.warn('VCStatus', `Missing "Set Voice Channel Status" permission in guild ${guildId}; skipping VC status clear.`);
            }
        }
        return false;
    }
}

module.exports = {
    setVcStatus,
    clearVcStatus,
    formatVcStatus,
    isCustomEmojiEnabled,
    logVcStatusMode,
    _resetTestState: () => {
        customEmojiSupported = null;
        lastStatusByGuild.clear();
        warnedGuilds.clear();
    }
};
