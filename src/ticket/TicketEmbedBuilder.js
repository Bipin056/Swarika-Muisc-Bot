/**
 * Swarika — Ticket Embed Builder
 * Dedicated, isolated embed builder for the Ticket System.
 * STRICT ISOLATION: Never references or touches MusicEmbedManager or music components.
 */

const { EmbedBuilder } = require('discord.js');

const DEFAULT_EMBED_COLOR = '#FF69B4'; // Swarika signature pink

class TicketEmbedBuilder {
    /**
     * Builds the public Ticket Panel embed based on saved configuration.
     * @param {object} [config]
     * @param {import('discord.js').Client} [client]
     * @returns {EmbedBuilder}
     */
    buildPanelEmbed(config = {}, client = null) {
        const embed = new EmbedBuilder()
            .setColor(config.color || DEFAULT_EMBED_COLOR)
            .setTitle(config.title || '🎫 Swarika Support')
            .setDescription(
                config.description ||
                'Need help with Swarika?\n\n' +
                'Select the category below that best matches your issue.\n' +
                'Our support team will assist you as soon as possible.'
            );

        if (config.url) embed.setURL(config.url);

        // Author
        if (config.author?.name) {
            embed.setAuthor({
                name: config.author.name,
                iconURL: config.author.iconURL || undefined,
                url: config.author.url || undefined
            });
        } else if (client?.user) {
            embed.setAuthor({
                name: `${client.user.username} Support Center`,
                iconURL: typeof client.user.displayAvatarURL === 'function' ? client.user.displayAvatarURL() : undefined
            });
        }

        // Thumbnail & Images
        if (config.thumbnail) embed.setThumbnail(config.thumbnail);
        if (config.image) embed.setImage(config.image);

        // Fields
        if (Array.isArray(config.fields) && config.fields.length > 0) {
            for (const f of config.fields) {
                if (f.name && f.value) {
                    embed.addFields({ name: f.name, value: f.value, inline: !!f.inline });
                }
            }
        }

        // Footer
        if (config.footer?.text) {
            embed.setFooter({
                text: config.footer.text,
                iconURL: config.footer.iconURL || undefined
            });
        } else {
            embed.setFooter({
                text: 'Swarika • Official Support System',
                iconURL: typeof client?.user?.displayAvatarURL === 'function' ? client.user.displayAvatarURL() : undefined
            });
        }

        if (config.timestamp !== false) {
            embed.setTimestamp();
        }

        return embed;
    }

    /**
     * Builds the Welcome embed sent inside newly created ticket channels.
     * @param {object} options
     * @param {string} options.ticketId
     * @param {string} options.userId
     * @param {string} options.categoryName
     * @param {string} [options.pingRoleMention]
     * @param {object} [options.customConfig]
     * @param {import('discord.js').Client} [options.client]
     * @returns {EmbedBuilder}
     */
    buildWelcomeEmbed({ ticketId, userId, categoryName, pingRoleMention, customConfig = {}, client = null }) {
        const embed = new EmbedBuilder()
            .setColor(customConfig.color || DEFAULT_EMBED_COLOR)
            .setTitle(customConfig.title || '🎫 Support Ticket')
            .setDescription(
                customConfig.description ||
                `Hello <@${userId}>!\n\n` +
                `Thank you for contacting Swarika Support.\n` +
                `A member of our support team will assist you shortly.\n\n` +
                `Please explain your issue clearly and provide screenshots, logs, or useful information when applicable.`
            )
            .addFields(
                { name: 'Category', value: `\`${categoryName}\``, inline: true },
                { name: 'Ticket ID', value: `\`#${ticketId}\``, inline: true }
            );

        if (pingRoleMention && pingRoleMention !== 'none') {
            embed.addFields({ name: 'Support Assigned', value: pingRoleMention, inline: true });
        }

        if (customConfig.thumbnail) embed.setThumbnail(customConfig.thumbnail);
        if (customConfig.image) embed.setImage(customConfig.image);

        embed.setFooter({
            text: customConfig.footer?.text || 'Swarika Support • Click buttons below to manage ticket',
            iconURL: typeof client?.user?.displayAvatarURL === 'function' ? client.user.displayAvatarURL() : undefined
        });

        embed.setTimestamp();
        return embed;
    }

    /**
     * Builds an embed summarizing form answers submitted by the user.
     * @param {object} formAnswers Key-value pairs
     * @param {string} categoryName
     * @returns {EmbedBuilder|null}
     */
    buildFormAnswersEmbed(formAnswers = {}, categoryName = '') {
        const entries = Object.entries(formAnswers);
        if (!entries || entries.length === 0) return null;

        const embed = new EmbedBuilder()
            .setColor('#2F3136')
            .setTitle(`📋 Ticket Request Details — ${categoryName || 'Support Form'}`)
            .setDescription('Information submitted by user upon opening this ticket:')
            .setTimestamp();

        for (const [question, answer] of entries) {
            const val = answer && String(answer).trim().length > 0 ? String(answer).trim() : '*(Not provided)*';
            embed.addFields({
                name: question.length > 256 ? `${question.slice(0, 253)}...` : question,
                value: val.length > 1024 ? `${val.slice(0, 1021)}...` : val,
                inline: false
            });
        }

        return embed;
    }

    /**
     * Builds the ticket info embed.
     * @param {object} ticket
     * @param {object} [guild]
     * @returns {EmbedBuilder}
     */
    buildInfoEmbed(ticket, guild = null) {
        const createdAt = ticket.createdAt ? `<t:${Math.floor(ticket.createdAt / 1000)}:F> (<t:${Math.floor(ticket.createdAt / 1000)}:R>)` : 'Unknown';
        const claimedBy = ticket.claimedBy ? `<@${ticket.claimedBy}> (${ticket.claimedByName || ticket.claimedBy})` : '*(Unclaimed)*';
        const claimedAt = ticket.claimedAt ? `<t:${Math.floor(ticket.claimedAt / 1000)}:R>` : 'N/A';
        const accessRoles = (ticket.accessRoleIds && ticket.accessRoleIds.length > 0)
            ? ticket.accessRoleIds.map(r => `<@&${r}>`).join(', ')
            : '@Ticket Support, @Staff';
        const pingRole = ticket.pingRoleId ? (ticket.pingRoleId === 'none' ? 'None' : `<@&${ticket.pingRoleId}>`) : '@Ticket Support';
        const formSubmitted = (ticket.formAnswers && Object.keys(ticket.formAnswers).length > 0) ? '✅ Yes' : '❌ No Form';

        return new EmbedBuilder()
            .setColor(DEFAULT_EMBED_COLOR)
            .setTitle(`📋 Ticket Information: #${ticket.ticketId || ticket.id}`)
            .addFields(
                { name: 'Channel', value: ticket.channelId ? `<#${ticket.channelId}>` : 'N/A', inline: true },
                { name: 'Creator', value: `<@${ticket.creatorUserId || ticket.userId}>`, inline: true },
                { name: 'Category', value: ticket.categoryName || ticket.type || 'General Support', inline: true },
                { name: 'Status', value: `\`${(ticket.status || 'OPEN').toUpperCase()}\``, inline: true },
                { name: 'Created At', value: createdAt, inline: false },
                { name: 'Claimed By', value: claimedBy, inline: true },
                { name: 'Claimed At', value: claimedAt, inline: true },
                { name: 'Parent Category', value: ticket.parentCategoryId ? `<#${ticket.parentCategoryId}>` : 'Default', inline: true },
                { name: 'Access Roles', value: accessRoles, inline: false },
                { name: 'Ping Role', value: pingRole, inline: true },
                { name: 'Form Answers', value: formSubmitted, inline: true },
                { name: 'Auto-Close', value: ticket.autoCloseAt ? `<t:${Math.floor(ticket.autoCloseAt / 1000)}:R>` : 'Disabled', inline: true }
            )
            .setFooter({ text: 'Swarika • Ticket Diagnostics' })
            .setTimestamp();
    }

    /**
     * Builds close confirmation prompt embed.
     */
    buildCloseConfirmationEmbed() {
        return new EmbedBuilder()
            .setColor('#FFA500')
            .setTitle('🔒 Close Ticket Confirmation')
            .setDescription(
                'Are you sure you want to close this ticket?\n\n' +
                '• The ticket channel will be locked for the creator.\n' +
                '• A transcript will be archived if enabled.\n' +
                '• Support staff can review or reopen this ticket.'
            );
    }

    /**
     * Builds ticket closed notification embed.
     * @param {string} closedByUserId
     * @param {string} [transcriptUrl]
     * @returns {EmbedBuilder}
     */
    buildClosedNoticeEmbed(closedByUserId, transcriptUrl = null) {
        const embed = new EmbedBuilder()
            .setColor('#ED4245')
            .setTitle('🔒 Ticket Closed')
            .setDescription(
                `This ticket has been closed by <@${closedByUserId}>.\n` +
                `Access for the ticket creator has been restricted.`
            )
            .setTimestamp();

        if (transcriptUrl) {
            embed.addFields({ name: 'Transcript', value: `[View Saved Transcript](${transcriptUrl})`, inline: false });
        }

        return embed;
    }

    /**
     * Builds an error/alert embed for ticket system.
     * @param {string} title
     * @param {string} description
     * @returns {EmbedBuilder}
     */
    buildErrorEmbed(title, description) {
        return new EmbedBuilder()
            .setColor('#FF0000')
            .setTitle(`❌ ${title}`)
            .setDescription(description)
            .setTimestamp();
    }

    /**
     * Builds a success embed for ticket system.
     * @param {string} title
     * @param {string} description
     * @returns {EmbedBuilder}
     */
    buildSuccessEmbed(title, description) {
        return new EmbedBuilder()
            .setColor('#57F287')
            .setTitle(`✅ ${title}`)
            .setDescription(description)
            .setTimestamp();
    }
}

module.exports = new TicketEmbedBuilder();
