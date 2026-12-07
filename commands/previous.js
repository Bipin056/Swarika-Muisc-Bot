const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('previous')
        .setDescription('Plays the previous track in history'),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client, { requireTrack: false });
            if (!ok) return;

            if (!player.previousTracks || player.previousTracks.length === 0) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'No Previous Track',
                    message: 'There are no previous tracks in this session.',
                    ephemeral: true
                }));
            }

            const success = await player.playPrevious();
            if (!success) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Playback Error',
                    message: 'Could not play the previous track.',
                    ephemeral: true
                }));
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.prev,
                title: 'Playing Previous Track',
                message: `Returning to **${player.currentTrack?.title || 'previous track'}**.`
            }));
        } catch (error) {
            console.error('[Command:Previous] Error:', error);
            await CommandGuards.replyError(interaction, 'Previous Error', 'Could not return to the previous track.');
        }
    }
};
