const { SlashCommandBuilder } = require('discord.js');
const screens = require('../ui/screens');
const ui = require('../ui/components');
const CommandGuards = require('../src/utils/CommandGuards');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('queue')
        .setDescription('Shows the current music queue')
        .addIntegerOption(option =>
            option.setName('page')
                .setDescription('Queue page number')
                .setMinValue(1)
                .setRequired(false)
        ),

    async execute(interaction, client) {
        try {
            const guild = interaction.guild;
            if (!guild) {
                return await CommandGuards.replyError(interaction, 'Server Only', 'This command can only be used in a server.');
            }

            const player = client.players?.get(guild.id);
            if (!player || (!player.currentTrack && (!player.queue || player.queue.length === 0))) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.queue,
                    title: 'Queue Empty',
                    message: 'There are no tracks in the queue.',
                    ephemeral: true
                }));
            }

            const page = interaction.options.getInteger('page') || 1;
            const { payload } = screens.createQueuePayload(player, page);
            await interaction.reply(payload);
        } catch (error) {
            console.error('[Command:Queue] Error:', error);
            await CommandGuards.replyError(interaction, 'Queue Error', 'Could not display the music queue.');
        }
    }
};
