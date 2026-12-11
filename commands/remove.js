const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const QueueService = require('../src/services/QueueService');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('remove')
        .setDescription('Remove a track from the queue by position')
        .addIntegerOption(option =>
            option.setName('position')
                .setDescription('Queue position (1 or higher)')
                .setMinValue(1)
                .setRequired(true)
        ),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const pos = interaction.options.getInteger('position', true);
            const res = QueueService.removeByPosition(player, pos);
            if (!res.ok) {
                return await CommandGuards.replyError(interaction, 'Cannot Remove Track', res.message);
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: '🗑️',
                title: 'Track Removed',
                message: `Removed **${res.track?.title || 'Track'}** from position \`#${res.position}\`.`
            }));
        } catch (error) {
            console.error('[Command:Remove] Error:', error);
            await CommandGuards.replyError(interaction, 'Remove Error', 'Could not remove that track.');
        }
    }
};
