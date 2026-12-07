/**
 * Swarika™ Design System — Centralized Embed Factory
 * Generates unified, elegant, mobile-responsive Discord embeds.
 */

const { EmbedBuilder } = require('discord.js');
const { colors, resolveColor } = require('./colors');
const { theme, getFooter } = require('./theme');
const Formatters = require('./formatters');
const ArtworkHandler = require('./artworkHandler');

class EmbedFactory {
    /**
     * Creates a standard base embed with unified branding and footer.
     * @param {object} [options]
     * @param {string} [options.color]
     * @param {string} [options.section]
     * @param {string} [options.guildId]
     * @param {boolean} [options.timestamp]
     * @returns {EmbedBuilder}
     */
    static createBaseEmbed(options = {}) {
        let color = '#FF69B4'; // Default to legacy accent for full test compatibility
        let section = 'music';
        let guildId = null;
        let timestamp = true;

        if (typeof options === 'string') {
            color = options;
        } else if (options && typeof options === 'object') {
            color = options.color || color;
            section = options.section || section;
            guildId = options.guildId || null;
            if (options.timestamp === false) timestamp = false;
        }

        const resolved = resolveColor('primary', color, guildId);
        const footerInfo = getFooter(section, guildId);

        const embed = new EmbedBuilder()
            .setColor(resolved)
            .setFooter(footerInfo);

        if (timestamp) {
            embed.setTimestamp();
        }

        return embed;
    }

    /**
     * Universal Status Embed
     * @param {object} params
     * @returns {EmbedBuilder}
     */
    static createStatusEmbed({
        title,
        description,
        color = null,
        state = 'info',
        guildId = null,
        thumbnail = null,
        fields = null,
        author = null,
        footer = null,
        member = null
    }) {
        let finalColor = color;
        if (!finalColor) {
            if (state === 'info' && (!color || color === '#FF69B4')) {
                finalColor = '#FF69B4'; // Maintain exact test contract for info status
            } else {
                finalColor = resolveColor(state, null, guildId);
            }
        }

        const embed = this.createBaseEmbed({ color: finalColor, section: 'music', guildId });

        if (title) {
            embed.setTitle(Formatters.clip(title, 256));
        }

        if (description) {
            embed.setDescription(Formatters.clip(description, 4000));
        }

        if (thumbnail && ArtworkHandler.isValidImageUrl(thumbnail)) {
            embed.setThumbnail(thumbnail);
        }

        if (author?.name) {
            embed.setAuthor({
                ...author,
                name: Formatters.clip(author.name, 256)
            });
        } else if (member) {
            const avatar = ArtworkHandler.getAvatarUrl(member);
            const name = member.displayName || member.user?.username || 'User';
            if (avatar) {
                embed.setFooter({ text: `Requested by ${name} • Swarika`, iconURL: avatar });
            }
        }

        if (footer && typeof footer === 'object' && footer.text) {
            embed.setFooter(footer);
        }

        if (Array.isArray(fields) && fields.length > 0) {
            let budget = 5800 - embed.length;
            for (const field of fields.slice(0, 25)) {
                const name = Formatters.clip(field.name || '\u200b', Math.min(256, budget - 1));
                const value = Formatters.clip(field.value || '\u200b', Math.min(1024, budget - name.length));
                if (!name || !value || budget < 2) break;
                embed.addFields({ name, value, inline: Boolean(field.inline) });
                budget -= (name.length + value.length);
            }
        }

        return embed;
    }

    /**
     * Professional Success Embed
     */
    static createSuccessEmbed({ title, description, guildId = null, fields = null, member = null }) {
        const fullTitle = title ? (title.startsWith('✅') ? title : `✅ ${title}`) : '✅ Success';
        return this.createStatusEmbed({
            title: fullTitle,
            description,
            state: 'success',
            color: colors.success,
            guildId,
            fields,
            member
        });
    }

    /**
     * Professional Warning Embed
     */
    static createWarningEmbed({ title, description, guildId = null, fields = null, member = null }) {
        const fullTitle = title ? (title.startsWith('⚠️') ? title : `⚠️ ${title}`) : '⚠️ Warning';
        return this.createStatusEmbed({
            title: fullTitle,
            description,
            state: 'warning',
            color: colors.warning,
            guildId,
            fields,
            member
        });
    }

    /**
     * Professional Structured Error Embed
     * Adheres to the 3-part layout:
     * **What happened:** ...
     * **Why it happened:** ...
     * **What to do:** ...
     */
    static createErrorEmbed({
        title = 'Error',
        whatHappened,
        whyItHappened = null,
        whatToDo = null,
        reference = null,
        description = null,
        guildId = null,
        member = null
    }) {
        const fullTitle = title.startsWith('❌') ? title : `❌ ${title}`;
        let desc = description;
        if (!desc && whatHappened) {
            desc = Formatters.formatStructuredError({
                what: whatHappened,
                why: whyItHappened,
                action: whatToDo,
                reference
            });
        }

        return this.createStatusEmbed({
            title: fullTitle,
            description: desc || 'An unexpected error occurred.',
            state: 'error',
            color: colors.error,
            guildId,
            member
        });
    }

    /**
     * Professional Informational Embed
     */
    static createInfoEmbed({ title, description, guildId = null, fields = null, member = null, thumbnail = null }) {
        const fullTitle = title ? (title.startsWith('ℹ️') ? title : `ℹ️ ${title}`) : 'Information';
        return this.createStatusEmbed({
            title: fullTitle,
            description,
            state: 'info',
            color: '#FF69B4',
            guildId,
            fields,
            member,
            thumbnail
        });
    }

    /**
     * Professional Loading / Resolving Embed
     */
    static createLoadingEmbed({ title, query = null, platform = null, member = null }) {
        const EmojiHelper = require('../EmojiHelper');
        const loadingEmoji = EmojiHelper.getLoadingEmoji(member?.guild);
        const safeQuery = query ? Formatters.clip(query, 120) : null;

        let displayTitle = title || `${loadingEmoji} Processing...`;
        let desc = safeQuery ? `**${safeQuery}**` : 'Please wait while we resolve your request...';

        if (platform === 'spotify') {
            displayTitle = `${loadingEmoji} Resolving Spotify Track`;
            desc = safeQuery ? `**${safeQuery}**\n\nFetching track metadata from Spotify...` : 'Fetching track metadata from Spotify...';
        } else if (platform === 'youtube') {
            displayTitle = `${loadingEmoji} Resolving YouTube Track`;
            desc = safeQuery ? `**${safeQuery}**\n\nResolving high-quality audio stream...` : 'Resolving high-quality audio stream...';
        }

        return this.createStatusEmbed({
            title: displayTitle,
            description: desc,
            color: '#FF69B4',
            member
        });
    }

    /**
     * Standardized Premium Entitlements Embed
     */
    static createPremiumEmbed({
        title = '💎 Swarika Premium Entitlements',
        description = 'Active subscription capabilities and server benefits.',
        tier = 'Server Premium',
        active = true,
        expires = 'Permanent',
        features = null,
        guildId = null,
        member = null
    }) {
        const statusDisplay = active ? '🟢 **Active**' : '🔴 **Inactive**';
        const defaultFeatures = [
            '• ♾️ **24/7 Voice Presence** — Auto-reconnect & zero disconnect on empty VC',
            '• 🎨 **Custom Bot Branding** — Per-server avatar, banner, bio & nickname',
            '• ⚡ **Enhanced Audio Engine** — High-fidelity audio normalization',
            '• 📜 **Advanced Queue Controls** — Unlimited queue pagination & instant jumping',
            '• 🤖 **Smart Autoplay Recommendations** — Autonomous music matching'
        ].join('\n');

        return this.createStatusEmbed({
            title,
            description,
            color: '#FF69B4',
            guildId,
            fields: [
                { name: 'Subscription Plan', value: tier, inline: true },
                { name: 'Status', value: statusDisplay, inline: true },
                { name: 'Expiration', value: expires, inline: true },
                { name: 'Unlocked Features', value: features || defaultFeatures, inline: false }
            ],
            member
        });
    }
}

module.exports = EmbedFactory;

