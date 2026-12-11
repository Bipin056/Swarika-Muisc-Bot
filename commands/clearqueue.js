const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const QueueService = require('../src/services/QueueService');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('clearqueue')
        .setDescription('Clear all upcoming tracks in the queue'),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const res = QueueService.clearQueue(player);
            if (!res.ok) {
                return await CommandGuards.replyError(interaction, 'Queue Empty', res.message);
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: '🧹',
                title: 'Queue Cleared',
                message: `Cleared **${res.count}** upcoming track(s) from the queue.`
            }));
        } catch (error) {
            console.error('[Command:ClearQueue] Error:', error);
            await CommandGuards.replyError(interaction, 'Clear Queue Error', 'Could not clear the queue.');
        }
    }
};
