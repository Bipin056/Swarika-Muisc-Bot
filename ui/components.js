/**
 * Swarika™ — Unified Discord Components V2 UI Helper Module
 * Every bot response uses these helpers with MessageFlags.IsComponentsV2.
 */

const {
    ContainerBuilder,
    SectionBuilder,
    TextDisplayBuilder,
    ThumbnailBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    MessageFlags
} = require('discord.js');
const uiConfig = require('./config');

function isValidHttpUrl(url) {
    return typeof url === 'string' && /^https?:\/\/.+/.test(url.trim());
}

function clipText(text, max = 3800) {
    const str = String(text ?? '');
    return str.length > max ? str.slice(0, max - 3) + '...' : str;
}

/**
 * Creates a ContainerBuilder with brand/status accent color.
 * @param {number|string} [accentColor]
 * @returns {ContainerBuilder}
 */
function createContainer(accentColor = uiConfig.colors.primary) {
    let colorNum = uiConfig.colors.primary;
    if (typeof accentColor === 'number') {
        colorNum = accentColor;
    } else if (typeof accentColor === 'string') {
        if (uiConfig.colors[accentColor]) {
            colorNum = uiConfig.colors[accentColor];
        } else {
            const clean = accentColor.replace('#', '').trim();
            if (/^[0-9a-fA-F]{6}$/.test(clean)) {
                colorNum = parseInt(clean, 16);
            }
        }
    }
    return new ContainerBuilder().setAccentColor(colorNum);
}

/**
 * Creates a bold markdown heading TextDisplayBuilder (## style).
 */
function createHeader(emoji, title) {
    const safeTitle = String(title || 'Swarika').replace(/[\r\n]+/g, ' ').trim();
    const prefix = emoji ? `${emoji} ` : '';
    return new TextDisplayBuilder().setContent(`## **${prefix}${safeTitle}**`);
}

/**
 * Formats an array of strings as a markdown bullet list.
 */
function createBulletList(items = []) {
    return items.filter(Boolean).map(line => `- ${line}`).join('\n');
}

/**
 * Formats an array of strings as a markdown blockquote list (> vertical bar).
 */
function createBlockquoteList(items = []) {
    return items.filter(Boolean).map(line => `> ${line}`).join('\n');
}

/**
 * Formats an underlined __Links__ block with inline markdown links separated by " • ".
 */
function createLinksRow(links = [], icon = null) {
    const appEmojis = require('../config/emojis');
    const resolvedIcon = icon || appEmojis.link;
    const formatted = links
        .filter(l => l && l.label && isValidHttpUrl(l.url))
        .map(l => `[${l.label}](${l.url})`)
        .join(' • ');
    return new TextDisplayBuilder().setContent(`${resolvedIcon} __Links__\n${formatted}`);
}

/**
 * Creates a StringSelectMenuBuilder for Help module selection.
 */
function createModuleSelect({ customId = 'help_v2_select', placeholder = '↳ Select a module to see', modules = [], selectedKey = null } = {}) {
    return new StringSelectMenuBuilder()
        .setCustomId(customId)
        .setPlaceholder(placeholder)
        .addOptions(
            modules.slice(0, 25).map(m => ({
                label: m.label,
                value: m.key,
                emoji: m.emoji,
                default: selectedKey === m.key
            }))
        );
}

/**
 * Creates a SectionBuilder with track/main info on the left and a ThumbnailBuilder on the right.
 * Falls back to a plain TextDisplayBuilder if no valid HTTP(S) thumbnail URL is provided.
 */
function createTrackSection(text, thumbnailUrl = null) {
    const textDisplay = new TextDisplayBuilder().setContent(clipText(text, 3500));
    if (isValidHttpUrl(thumbnailUrl)) {
        return new SectionBuilder()
            .addTextDisplayComponents(textDisplay)
            .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnailUrl.trim()));
    }
    return textDisplay;
}

const createSection = createTrackSection;

/**
 * Creates a thin divider SeparatorBuilder.
 */
function createSeparator() {
    return new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small);
}

/**
 * Creates the standard small footer TextDisplayBuilder:
 * "-# Powered by [BRAND_NAME](link)"
 */
function createFooter(customLabel = null, suffix = '') {
    const brand = customLabel || uiConfig.brandName;
    const extra = suffix ? ` • ${suffix}` : '';
    return new TextDisplayBuilder().setContent(`-# Powered By ${brand}${extra}`);
}

/**
 * Creates an ActionRowBuilder from an array of ButtonBuilders or a SelectMenuBuilder (max 5 items).
 */
function createButtonRow(components = []) {
    return new ActionRowBuilder().addComponents(...components.slice(0, 5));
}

/**
 * Builds a complete Components V2 message payload from a ContainerBuilder (and optional extra ActionRows).
 * Ensures no content/embeds are sent alongside IsComponentsV2.
 * @param {ContainerBuilder} container
 * @param {object} [opts]
 * @param {boolean} [opts.ephemeral=false]
 * @param {ActionRowBuilder[]} [opts.extraRows=[]]
 * @returns {{ flags: number, components: any[] }}
 */
function buildV2Payload(container, opts = {}) {
    const { ephemeral = false, extraRows = [] } = opts;
    const flags = ephemeral
        ? (MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral)
        : MessageFlags.IsComponentsV2;

    const components = [container, ...extraRows].slice(0, 5);
    return {
        flags,
        components
    };
}

/**
 * Builds a standard status/notice Components V2 payload (success, error, warning, info).
 */
function createStatusContainerPayload({
    state = 'info',
    emoji = null,
    title = 'Notice',
    message = '',
    thumbnailUrl = null,
    buttons = [],
    ephemeral = false
}) {
    const colorMap = {
        success: uiConfig.colors.success,
        error: uiConfig.colors.error,
        warning: uiConfig.colors.warning,
        info: uiConfig.colors.primary,
        primary: uiConfig.colors.primary
    };
    const emojiMap = {
        success: uiConfig.emojis.success,
        error: uiConfig.emojis.error,
        warning: uiConfig.emojis.warning,
        info: uiConfig.emojis.brand,
        primary: uiConfig.emojis.brand
    };

    const container = createContainer(colorMap[state] || uiConfig.colors.primary);
    container.addTextDisplayComponents(createHeader(emoji || emojiMap[state] || uiConfig.emojis.brand, title));

    const bodyNode = createTrackSection(clipText(message || '\u200b', 3500), thumbnailUrl);
    if (bodyNode instanceof SectionBuilder) {
        container.addSectionComponents(bodyNode);
    } else {
        container.addTextDisplayComponents(bodyNode);
    }

    if (Array.isArray(buttons) && buttons.length > 0) {
        container.addActionRowComponents(createButtonRow(buttons));
    }

    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter());

    return buildV2Payload(container, { ephemeral });
}

/**
 * Builds a Components V2 loading/wait-state container:
 * "## {emojis.loading} | {title}"
 * "Looking for `{query}`" (or message)
 * "-# Requested by (<@id>)" (optional)
 * No pink bar, no embed footer, no buttons.
 */
function createLoadingContainerPayload({ title = 'Searching...', message = 'Please wait...', requesterId = null, ephemeral = false } = {}) {
    const appEmojis = require('../config/emojis');
    const container = createContainer(uiConfig.colors.primary);
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${appEmojis.loading} | ${String(title).replace(/[\r\n]+/g, ' ').trim()}`));
    const lines = [clipText(message, 3500)];
    if (requesterId) {
        lines.push(`-# Requested by (<@${requesterId}>)`);
    }
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join('\n')));
    return buildV2Payload(container, { ephemeral });
}

/**
 * Converts a legacy EmbedBuilder / embed data object into a Components V2 container payload.
 * Guarantees MessageFlags.IsComponentsV2 with zero `embeds` or `content`.
 */
function fromLegacyEmbed(embedLike, { ephemeral = false, extraRows = [] } = {}) {
    const data = typeof embedLike?.toJSON === 'function' ? embedLike.toJSON() : (embedLike || {});
    const color = typeof data.color === 'number' ? data.color : uiConfig.colors.primary;
    const container = createContainer(color);

    const rawTitle = data.title || data.author?.name || 'Swarika';
    container.addTextDisplayComponents(createHeader(null, String(rawTitle).slice(0, 120)));

    const parts = [];
    if (data.description) parts.push(String(data.description));
    if (Array.isArray(data.fields) && data.fields.length > 0) {
        for (const f of data.fields.slice(0, 15)) {
            const fName = String(f.name || '').trim();
            const fVal = String(f.value || '').trim();
            if (fName || fVal) parts.push(`**${fName}**\n${fVal}`);
        }
    }

    const bodyText = clipText(parts.join('\n\n') || '\u200b', 3400);
    const thumbUrl = data.thumbnail?.url || null;
    const bodyNode = createTrackSection(bodyText, thumbUrl);
    if (bodyNode instanceof SectionBuilder) {
        container.addSectionComponents(bodyNode);
    } else {
        container.addTextDisplayComponents(bodyNode);
    }

    container.addSeparatorComponents(createSeparator());
    container.addTextDisplayComponents(createFooter());
    return buildV2Payload(container, { ephemeral, extraRows });
}

/**
 * Helper to resolve a safe thumbnail URL from track, guild, or client avatar.
 */
function resolveThumbnail({ track = null, guild = null, client = null } = {}) {
    const trackArt = track?.thumbnail || track?.resolvedThumbnail || track?.artwork || track?.cover;
    if (isValidHttpUrl(trackArt)) return trackArt;
    const guildIcon = typeof guild?.iconURL === 'function' ? guild.iconURL({ extension: 'png', size: 256 }) : null;
    if (isValidHttpUrl(guildIcon)) return guildIcon;
    const botAvatar = typeof client?.user?.displayAvatarURL === 'function' ? client.user.displayAvatarURL({ extension: 'png', size: 256 }) : null;
    if (isValidHttpUrl(botAvatar)) return botAvatar;
    return null;
}

module.exports = {
    uiConfig,
    isValidHttpUrl,
    clipText,
    createContainer,
    createHeader,
    createBulletList,
    createBlockquoteList,
    createSection,
    createTrackSection,
    createLinksRow,
    createModuleSelect,
    createSeparator,
    createFooter,
    createButtonRow,
    buildV2Payload,
    createStatusContainerPayload,
    createLoadingContainerPayload,
    fromLegacyEmbed,
    resolveThumbnail,
    // Re-export builders for convenience
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    ActionRowBuilder,
    TextDisplayBuilder,
    SectionBuilder,
    MessageFlags
};
