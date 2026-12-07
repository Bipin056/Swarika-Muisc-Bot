const { SlashCommandBuilder } = require('discord.js');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('filters')
        .setDescription('Apply or clear an audio filter preset')
        .addStringOption(option =>
            option.setName('preset')
                .setDescription('Audio filter preset')
                .setRequired(true)
                .addChoices(
                    { name: 'Off (Clear Filters)', value: 'off' },
                    { name: 'Bass Boost', value: 'bassboost' },
                    { name: 'Nightcore', value: 'nightcore' },
                    { name: '8D Surround', value: '8d' },
                    { name: 'Vaporwave', value: 'vaporwave' },
                    { name: 'Karaoke', value: 'karaoke' },
                    { name: 'Tremolo', value: 'tremolo' }
                )
        ),

    async execute(interaction, client) {
        try {
            const { ok, player } = await CommandGuards.requirePlayerControl(interaction, client);
            if (!ok) return;

            const preset = interaction.options.getString('preset', true);
            const result = await player.setFilter(preset);

            if (!result.success) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Filter Error',
                    message: result.message || 'Could not apply filter.',
                    ephemeral: true
                }));
            }

            const label = result.filter ? `Enabled **${result.filter.toUpperCase()}** audio filter.` : 'Cleared all active audio filters.';
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.filters,
                title: 'Audio Filters Updated',
                message: label
            }));
        } catch (error) {
            console.error('[Command:Filters] Error:', error);
            await CommandGuards.replyError(interaction, 'Filter Error', 'Could not update audio filters.');
        }
    }
};
