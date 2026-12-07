const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('volume')
        .setDescription('Set the playback volume (0-100)')
        .addIntegerOption(option =>
            option.setName('level')
                .setDescription('Volume percentage (0-100)')
                .setMinValue(0)
                .setMaxValue(100)
                .setRequired(true)
        ),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const level = interaction.options.getInteger('level', true);
            player.setVolume(level);

            if (client.musicEmbedManager) {
                await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => {});
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.volume,
                title: 'Volume Updated',
                message: `Playback volume set to **${level}%**.`
            }));
        } catch (error) {
            console.error('[Command:Volume] Error:', error);
            await CommandGuards.replyError(interaction, 'Volume Error', 'Could not update playback volume.');
        }
    }
};
