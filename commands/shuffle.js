const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const QueueService = require('../src/services/QueueService');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shuffle')
        .setDescription('Shuffles the current music queue'),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const res = QueueService.shuffleQueue(player);
            if (!res.ok) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Not Enough Tracks',
                    message: res.message,
                    ephemeral: true
                }));
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.shuffle,
                title: 'Queue Shuffled',
                message: `Shuffled **${res.count}** queued tracks.`
            }));
        } catch (error) {
            console.error('[Command:Shuffle] Error:', error);
            await CommandGuards.replyError(interaction, 'Shuffle Error', 'Could not shuffle the queue.');
        }
    }
};
