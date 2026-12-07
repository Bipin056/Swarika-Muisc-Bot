/**
 * Swarika™ Design System — Interactive Component Builders
 * Builds professional, accessible ActionRows, Buttons, Select Menus, and Modals.
 */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');
const EmojiHelper = require('../EmojiHelper');

class ComponentBuilders {
    /**
     * Builds the standard Now Playing control buttons.
     * Enforces exact 2-row layout:
     * Row 1 (5): [Previous, Pause/Resume, Skip, Stop, Loop/Loop: ON]
     * Row 2 (3): [Queue, Like, Autoplay/Autoplay: ON]
     * 
     * @param {object} player
     * @param {boolean} disabled
     * @returns {ActionRowBuilder[]}
     */
    static createControlButtons(player, disabled = false) {
        const requesterId = player.requesterId || 'user';
        const sessionId = player.sessionId || 'session';
        const guild = player.guild;
        const client = guild?.client;

        // 1. Previous Button
        const previousButton = new ButtonBuilder()
            .setCustomId(`music_previous:${requesterId}:${sessionId}`)
            .setLabel('Previous')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('⏮️')
            .setDisabled(disabled || !player.previousTracks || player.previousTracks.length === 0);

        // 2. Pause / Resume Button
        const isPaused = Boolean(player.paused);
        const pauseButton = new ButtonBuilder()
            .setCustomId(`music_pause:${requesterId}:${sessionId}`)
            .setLabel(isPaused ? 'Resume' : 'Pause')
            .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setEmoji(isPaused ? '▶️' : '⏸️')
            .setDisabled(disabled);

        // 3. Skip Button
        const skipButton = new ButtonBuilder()
            .setCustomId(`music_skip:${requesterId}:${sessionId}`)
            .setLabel('Skip')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('⏭️')
            .setDisabled(disabled);

        // 4. Stop Button
        const stopButton = new ButtonBuilder()
            .setCustomId(`music_stop:${requesterId}:${sessionId}`)
            .setLabel('Stop')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('⏹️')
            .setDisabled(disabled);

        // 5. Loop Button
        const isLoop = Boolean(player.loop && player.loop !== 'off');
        const loopButton = new ButtonBuilder()
            .setCustomId(`music_loop:${requesterId}:${sessionId}`)
            .setLabel(isLoop ? 'Loop: ON' : 'Loop')
            .setStyle(isLoop ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setEmoji('🔁')
            .setDisabled(disabled);

        // ROW 1: 5 Buttons
        const row1 = new ActionRowBuilder().addComponents(
            previousButton,
            pauseButton,
            skipButton,
            stopButton,
            loopButton
        );

        // 6. Queue Button
        const queueButton = new ButtonBuilder()
            .setCustomId('queue_view')
            .setLabel('Queue')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('📜')
            .setDisabled(disabled);

        // 7. Shuffle Button
        const hasShuffleQueue = Boolean(player.queue && player.queue.length >= 2);
        const shuffleButton = new ButtonBuilder()
            .setCustomId(`music_shuffle:${requesterId}:${sessionId}`)
            .setLabel('Shuffle')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('🔀')
            .setDisabled(disabled || !hasShuffleQueue);

        // 8. Volume Button
        const volumeButton = new ButtonBuilder()
            .setCustomId(`music_volume:${requesterId}:${sessionId}`)
            .setLabel('Volume')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('🔊')
            .setDisabled(disabled);

        // 9. Like Button
        const likeButton = new ButtonBuilder()
            .setCustomId(`music_like:${requesterId}:${sessionId}`)
            .setLabel('Like')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('❤️')
            .setDisabled(disabled);

        // 10. Autoplay Button
        const isAutoplay = Boolean(player.autoplay);
        const autoplayEmoji = EmojiHelper.getButtonEmoji(guild, client) || '♾️';
        const autoplayButton = new ButtonBuilder()
            .setCustomId(`music_autoplay:${requesterId}:${sessionId}`)
            .setLabel(isAutoplay ? 'Autoplay: ON' : 'Autoplay')
            .setStyle(isAutoplay ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setEmoji(autoplayEmoji)
            .setDisabled(disabled);

        // ROW 2: 5 Buttons
        const row2 = new ActionRowBuilder().addComponents(
            queueButton,
            shuffleButton,
            volumeButton,
            likeButton,
            autoplayButton
        );

        return [row1, row2];
    }

    /**
     * Builds Queue pagination navigation buttons: [◀ Prev] [▶ Next] [✖ Close]
     * @param {number} currentPage
     * @param {number} totalPages
     * @returns {ActionRowBuilder}
     */
    static createQueueButtons(currentPage, totalPages) {
        const prevButton = new ButtonBuilder()
            .setCustomId(`queue_prev_${currentPage - 1}`)
            .setLabel('Previous')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('◀')
            .setDisabled(currentPage <= 1);

        const nextButton = new ButtonBuilder()
            .setCustomId(`queue_next_${currentPage + 1}`)
            .setLabel('Next')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('▶')
            .setDisabled(currentPage >= totalPages);

        const closeButton = new ButtonBuilder()
            .setCustomId('queue_close')
            .setLabel('Close')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('✖');

        return new ActionRowBuilder().addComponents(prevButton, nextButton, closeButton);
    }

    /**
     * Creates an ActionRow with a single [ 🎵 View Songs ] button.
     * @returns {ActionRowBuilder}
     */
    static createViewSongsButtonRow() {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('queue_view')
                .setLabel('View Songs')
                .setStyle(ButtonStyle.Primary)
                .setEmoji('🎵')
        );
    }

    /**
     * Creates confirmation buttons for destructive actions.
     * @param {string} confirmCustomId
     * @param {string} cancelCustomId
     * @returns {ActionRowBuilder}
     */
    static createConfirmationButtons(confirmCustomId = 'confirm_action', cancelCustomId = 'cancel_action') {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(confirmCustomId)
                .setLabel('Confirm')
                .setStyle(ButtonStyle.Danger),
            new ButtonBuilder()
                .setCustomId(cancelCustomId)
                .setLabel('Cancel')
                .setStyle(ButtonStyle.Secondary)
        );
    }
}

module.exports = ComponentBuilders;

