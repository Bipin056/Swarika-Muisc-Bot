const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('loop')
        .setDescription('Set the playback loop mode')
        .addStringOption(option =>
            option.setName('mode')
                .setDescription('Loop mode')
                .setRequired(true)
                .addChoices(
                    { name: 'Off', value: 'off' },
                    { name: 'Track', value: 'track' },
                    { name: 'Queue', value: 'queue' }
                )
        ),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const mode = interaction.options.getString('mode', true);
            const resolved = mode === 'off' ? false : mode;
            player.setLoop(resolved);

            if (client.musicEmbedManager) {
                await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => {});
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.loop,
                title: 'Loop Updated',
                message: `Loop mode set to **${mode.toUpperCase()}**.`
            }));
        } catch (error) {
            console.error('[Command:Loop] Error:', error);
            await CommandGuards.replyError(interaction, 'Loop Error', 'Could not update loop mode.');
        }
    }
};
