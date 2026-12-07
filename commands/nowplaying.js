const { SlashCommandBuilder } = require('discord.js');
const screens = require('../ui/screens');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('nowplaying')
        .setDescription('Shows information about currently playing song'),

    async execute(interaction, client) {
        try {
            const guild = interaction.guild;
            if (!guild) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Server Only',
                    message: 'This command can only be used in a server.',
                    ephemeral: true
                }));
            }

            const player = client.players.get(guild.id);
            if (!player || !player.currentTrack) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'No Active Playback',
                    message: 'Nothing is currently playing. Use `/play` to start listening.',
                    ephemeral: true
                }));
            }

            return await interaction.reply(screens.createNowPlayingPayload(player, player.currentTrack, { disabled: false }));
        } catch (error) {
            console.error('Error in /nowplaying:', error);
            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Playback Info Error',
                message: 'Could not retrieve playback information.',
                ephemeral: true
            })).catch(() => {});
        }
    }
};
