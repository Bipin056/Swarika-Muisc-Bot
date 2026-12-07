/**
 * Swarika — No-Prefix Trial Embed Builder
 * Dedicated, isolated builder for 7-Day No-Prefix Free Trial panels and alerts.
 */

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const DEFAULT_EMBED_COLOR = '#FFD700'; // Bright Gold for Trial

class NoPrefixTrialEmbedBuilder {
    /**
     * Builds the public 7-Day Trial Panel embed.
     * @param {object} [config]
     * @param {import('discord.js').Client} [client]
     * @returns {EmbedBuilder}
     */
    buildTrialPanelEmbed(config = {}, client = null) {
        const embed = new EmbedBuilder()
            .setColor(config.color || DEFAULT_EMBED_COLOR)
            .setTitle(config.title || '⚡ Get No-Prefix Access')
            .setDescription(
                config.description ||
                'Try **Swarika No-Prefix** completely free for 7 days!\n\n' +
                'Type commands bare across every server where Swarika is present:\n' +
                '`play Song`, `skip`, `pause`, `queue`, `volume 150` without any prefix.\n\n' +
                '• **One claim per user** (7 days access)\n' +
                '• **Instant activation** across all servers\n' +
                '• **No payment or card required**\n\n' +
                '*Click the button below to activate your free trial!*'
            );

        if (config.thumbnail) embed.setThumbnail(config.thumbnail);
        if (config.image) embed.setImage(config.image);

        if (config.author?.name) {
            embed.setAuthor({
                name: config.author.name,
                iconURL: config.author.iconURL || undefined,
                url: config.author.url || undefined
            });
        } else if (client?.user) {
            embed.setAuthor({
                name: `${client.user.username} Free Trial`,
                iconURL: typeof client.user.displayAvatarURL === 'function' ? client.user.displayAvatarURL() : undefined
            });
        }

        embed.setFooter({
            text: config.footer?.text || 'Swarika • 7-Day Free Trial Experience',
            iconURL: typeof client?.user?.displayAvatarURL === 'function' ? client.user.displayAvatarURL() : undefined
        });

        if (config.timestamp !== false) {
            embed.setTimestamp();
        }

        return embed;
    }

    /**
     * Builds the ActionRow containing the Claim Trial button.
     * Custom ID: noprefix_trial:claim
     * @param {object} [config]
     * @returns {ActionRowBuilder}
     */
    buildTrialButtonRow(config = {}) {
        const button = new ButtonBuilder()
            .setCustomId('noprefix_trial:claim')
            .setLabel(config.buttonLabel || 'Claim No-Prefix — 7 Days')
            .setEmoji(config.buttonEmoji || '⚡')
            .setStyle(ButtonStyle.Success);

        return new ActionRowBuilder().addComponents(button);
    }

    /**
     * Embed shown when trial is successfully claimed.
     * @param {number} expiresAt
     * @returns {EmbedBuilder}
     */
    buildActivatedEmbed(expiresAt) {
        return new EmbedBuilder()
            .setColor('#57F287')
            .setTitle('⚡ No-Prefix Trial Activated!')
            .setDescription(
                `Congratulations! You now have **7 days of Global No-Prefix access**.\n\n` +
                `You can now run commands anywhere Swarika is in a server without typing any prefix:\n` +
                `• \`play Song Name\`\n` +
                `• \`skip\`\n` +
                `• \`queue\`\n` +
                `• \`pause\` / \`resume\`\n\n` +
                `**Expires:** <t:${Math.floor(expiresAt / 1000)}:F> (<t:${Math.floor(expiresAt / 1000)}:R>)`
            )
            .setFooter({ text: 'Swarika • Free Trial Active' })
            .setTimestamp();
    }

    /**
     * Embed shown when user already claimed their trial.
     * @returns {EmbedBuilder}
     */
    buildAlreadyClaimedEmbed() {
        return new EmbedBuilder()
            .setColor('#ED4245')
            .setTitle('⚡ No-Prefix Trial')
            .setDescription(
                'You have already used your 7-day free trial.\n\n' +
                'Each Discord user is eligible for one free trial ever.\n' +
                'To continue using No-Prefix globally, upgrade via `.premium` or visit our support channels.'
            )
            .setFooter({ text: 'Swarika • One-Time Free Trial' });
    }

    /**
     * Embed shown when trial is currently active.
     * @param {number} expiresAt
     * @returns {EmbedBuilder}
     */
    buildActiveTrialEmbed(expiresAt) {
        return new EmbedBuilder()
            .setColor('#FFD700')
            .setTitle('⚡ No-Prefix Trial Active')
            .setDescription(
                `Your 7-day No-Prefix access is currently active!\n\n` +
                `**Expires:** <t:${Math.floor(expiresAt / 1000)}:F> (<t:${Math.floor(expiresAt / 1000)}:R>)\n\n` +
                `Enjoy using commands without a prefix anywhere Swarika is playing music.`
            )
            .setFooter({ text: 'Swarika • Active Trial' });
    }
}

module.exports = new NoPrefixTrialEmbedBuilder();
