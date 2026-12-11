const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const QueueService = require('../src/services/QueueService');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('move')
        .setDescription('Move a queued track to a new position')
        .addIntegerOption(option =>
            option.setName('from')
                .setDescription('Current queue position')
                .setMinValue(1)
                .setRequired(true)
        )
        .addIntegerOption(option =>
            option.setName('to')
                .setDescription('New queue position')
                .setMinValue(1)
                .setRequired(true)
        ),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const from = interaction.options.getInteger('from', true);
            const to = interaction.options.getInteger('to', true);
            const res = QueueService.moveByPositions(player, from, to);
            if (!res.ok) {
                return await CommandGuards.replyError(interaction, 'Cannot Move Track', res.message);
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.queue,
                title: 'Track Moved',
                message: `Moved **${res.track?.title || 'Track'}** from \`#${res.from}\` to \`#${res.to}\`.`
            }));
        } catch (error) {
            console.error('[Command:Move] Error:', error);
            await CommandGuards.replyError(interaction, 'Move Error', 'Could not move that track.');
        }
    }
};
