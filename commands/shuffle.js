const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('shuffle')
        .setDescription('Shuffles the current music queue'),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            if (!player.queue || player.queue.length < 2) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Not Enough Tracks',
                    message: 'Need at least 2 queued tracks to shuffle.',
                    ephemeral: true
                }));
            }

            player.shuffleQueue();
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: '🔀',
                title: 'Queue Shuffled',
                message: `Shuffled **${player.queue.length}** queued tracks.`
            }));
        } catch (error) {
            console.error('[Command:Shuffle] Error:', error);
            await CommandGuards.replyError(interaction, 'Shuffle Error', 'Could not shuffle the queue.');
        }
    }
};
