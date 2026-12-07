const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('autoplay')
        .setDescription('Toggle smart autoplay when the queue ends'),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            player.autoplay = !player.autoplay;
            if (client.musicEmbedManager) {
                await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => {});
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.autoplay,
                title: 'Autoplay Updated',
                message: player.autoplay
                    ? 'Smart **Autoplay** is now **Enabled**.'
                    : 'Smart **Autoplay** is now **Disabled**.'
            }));
        } catch (error) {
            console.error('[Command:Autoplay] Error:', error);
            await CommandGuards.replyError(interaction, 'Autoplay Error', 'Could not toggle autoplay.');
        }
    }
};
