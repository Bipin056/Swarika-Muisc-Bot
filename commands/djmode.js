const { SlashCommandBuilder } = require('discord.js');
const DJManager = require('../src/DJManager');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('djmode')
        .setDescription('Toggle DJ Mode for music controls')
        .addStringOption(option =>
            option
                .setName('status')
                .setDescription('Turn DJ mode on or off')
                .setRequired(true)
                .addChoices(
                    { name: 'on', value: 'on' },
                    { name: 'off', value: 'off' }
                )
        ),

    async execute(interaction) {
        try {
            const guild = interaction.guild;
            const member = interaction.member;

            if (!guild || !member) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Server Only',
                    message: 'This command can only be used inside a server.',
                    ephemeral: true
                }));
            }

            if (!DJManager.canManageDJ(member, guild)) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Permission Denied',
                    message: "You don't have permission to manage DJ controls.",
                    ephemeral: true
                }));
            }

            const status = interaction.options.getString('status')?.toLowerCase();
            if (status === 'on') {
                DJManager.setDJMode(guild.id, true);
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: ui.uiConfig.emojis.settings,
                    title: 'DJ Mode Enabled',
                    message: 'Music playback controls are now restricted to DJs and server administrators.'
                }));
            } else if (status === 'off') {
                DJManager.setDJMode(guild.id, false);
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: ui.uiConfig.emojis.settings,
                    title: 'DJ Mode Disabled',
                    message: 'Music playback controls are now open to all server members.'
                }));
            } else {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Invalid Parameter',
                    message: 'Please specify either `on` or `off`.',
                    ephemeral: true
                }));
            }
        } catch (error) {
            console.error('Error in /djmode command:', error);
            const errPayload = ui.createStatusContainerPayload({
                state: 'error',
                title: 'DJ Mode Error',
                message: 'An unexpected error occurred while updating DJ mode.',
                ephemeral: true
            });
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp(errPayload).catch(() => {});
            } else {
                await interaction.reply(errPayload).catch(() => {});
            }
        }
    }
};
