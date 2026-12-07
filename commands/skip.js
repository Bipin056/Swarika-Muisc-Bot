const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('skip')
        .setDescription('Skips the currently playing track'),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const skippedTitle = player.currentTrack?.title || 'Current track';
            await player.skip();
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.next,
                title: 'Track Skipped',
                message: `Skipped **${skippedTitle}**.`
            }));
        } catch (error) {
            console.error('[Command:Skip] Error:', error);
            await CommandGuards.replyError(interaction, 'Skip Error', 'Could not skip the current track.');
        }
    }
};
