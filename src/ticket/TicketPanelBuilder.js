/**
 * Swarika — Ticket Panel & Component Builder
 * Builds Discord components (String Select Menus, Buttons, Action Rows) for tickets.
 */

const {
    ActionRowBuilder,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    ButtonBuilder,
    ButtonStyle
} = require('discord.js');

class TicketPanelBuilder {
    /**
     * Builds category selection dropdown(s) for public ticket panel.
     * @param {Array<object>} categories
     * @param {string} [placeholder='🎫 Select a ticket category...']
     * @returns {ActionRowBuilder[]}
     */
    buildCategoryDropdowns(categories = [], placeholder = '🎫 Select a ticket category...') {
        const enabledCategories = categories
            .filter(c => c && c.enabled !== false)
            .sort((a, b) => (a.position || 0) - (b.position || 0));

        if (enabledCategories.length === 0) {
            return [];
        }

        // Discord allows max 25 options per string select menu. Split safely if needed.
        const chunks = [];
        for (let i = 0; i < enabledCategories.length; i += 25) {
            chunks.push(enabledCategories.slice(i, i + 25));
        }

        const rows = [];
        chunks.forEach((chunk, index) => {
            const select = new StringSelectMenuBuilder()
                .setCustomId(`tkt_select_category:${index}`)
                .setPlaceholder(chunks.length > 1 ? `${placeholder} (Part ${index + 1})` : placeholder)
                .setMinValues(1)
                .setMaxValues(1);

            const options = chunk.map(cat => {
                const opt = new StringSelectMenuOptionBuilder()
                    .setLabel(cat.name ? String(cat.name).slice(0, 100) : 'General Support')
                    .setValue(`tkt_cat:${cat.categoryId}`);

                if (cat.description) {
                    opt.setDescription(String(cat.description).slice(0, 100));
                }
                if (cat.emoji) {
                    opt.setEmoji(cat.emoji);
                }

                return opt;
            });

            select.addOptions(options);
            rows.push(new ActionRowBuilder().addComponents(select));
        });

        return rows;
    }

    /**
     * Builds standard ticket control buttons inside a ticket channel.
     * Persistent custom IDs:
     * - tkt_btn:claim
     * - tkt_btn:unclaim
     * - tkt_btn:close
     * - tkt_btn:adduser
     * - tkt_btn:removeuser
     * - tkt_btn:info
     * - tkt_btn:rename
     * @param {object} [ticket]
     * @returns {ActionRowBuilder[]}
     */
    buildTicketControlRows(ticket = null) {
        const isClaimed = Boolean(ticket && ticket.claimedBy);

        const row1 = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('tkt_btn:claim')
                .setLabel('Claim')
                .setEmoji('👤')
                .setStyle(ButtonStyle.Primary)
                .setDisabled(isClaimed),
            new ButtonBuilder()
                .setCustomId('tkt_btn:unclaim')
                .setLabel('Unclaim')
                .setEmoji('🔓')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(!isClaimed),
            new ButtonBuilder()
                .setCustomId('tkt_btn:close')
                .setLabel('Close')
                .setEmoji('🔒')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId('tkt_btn:adduser')
                .setLabel('Add User')
                .setEmoji('➕')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('tkt_btn:removeuser')
                .setLabel('Remove User')
                .setEmoji('➖')
                .setStyle(ButtonStyle.Secondary)
        );

        const row2 = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('tkt_btn:info')
                .setLabel('Info')
                .setEmoji('📋')
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('tkt_btn:rename')
                .setLabel('Rename')
                .setEmoji('✏️')
                .setStyle(ButtonStyle.Secondary)
        );

        return [row1, row2];
    }

    /**
     * Builds close confirmation buttons.
     * @returns {ActionRowBuilder}
     */
    buildCloseConfirmationRow() {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('tkt_btn:close_confirm')
                .setLabel('Confirm Close')
                .setEmoji('🔒')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId('tkt_btn:close_cancel')
                .setLabel('Cancel')
                .setStyle(ButtonStyle.Secondary)
        );
    }

    /**
     * Builds action buttons for a closed ticket (Reopen, Delete).
     * @param {boolean} [reopenEnabled=true]
     * @returns {ActionRowBuilder}
     */
    buildClosedActionRow(reopenEnabled = true) {
        const row = new ActionRowBuilder();

        if (reopenEnabled !== false) {
            row.addComponents(
                new ButtonBuilder()
                    .setCustomId('tkt_btn:reopen')
                    .setLabel('Reopen')
                    .setEmoji('🔓')
                    .setStyle(ButtonStyle.Success)
            );
        }

        row.addComponents(
            new ButtonBuilder()
                .setCustomId('tkt_btn:delete')
                .setLabel('Delete')
                .setEmoji('🗑️')
                .setStyle(ButtonStyle.Danger)
        );

        return row;
    }
}

module.exports = new TicketPanelBuilder();
