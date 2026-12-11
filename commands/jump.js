const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const QueueService = require('../src/services/QueueService');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('jump')
        .setDescription('Jump directly to a track in the queue')
        .addIntegerOption(option =>
            option.setName('position')
                .setDescription('Queue position to jump to')
                .setMinValue(1)
                .setRequired(true)
        ),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const pos = interaction.options.getInteger('position', true);
            const res = await QueueService.jumpByPosition(player, pos);
            if (!res.ok) {
                return await CommandGuards.replyError(interaction, 'Cannot Jump', res.message);
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.play,
                title: 'Jumping to Track',
                message: `Now playing **${res.track?.title || 'Track'}** (was \`#${pos}\`).`
            }));
        } catch (error) {
            console.error('[Command:Jump] Error:', error);
            await CommandGuards.replyError(interaction, 'Jump Error', 'Could not jump to that track.');
        }
    }
};
