const { SlashCommandBuilder } = require('discord.js');
const DJManager = require('../src/DJManager');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('djrole')
        .setDescription('Configure the DJ role for music controls')
        .addSubcommand(subcommand =>
            subcommand
                .setName('set')
                .setDescription('Set the DJ role')
                .addRoleOption(option =>
                    option.setName('role').setDescription('The role to assign as DJ').setRequired(true)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName('remove').setDescription('Remove the configured DJ role')
        )
        .addSubcommand(subcommand =>
            subcommand.setName('show').setDescription('Show the current DJ role configuration')
        ),

    async execute(interaction) {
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
                message: "You don't have permission to manage DJ settings.",
                ephemeral: true
            }));
        }

        try {
            const subcommand = interaction.options.getSubcommand();
            switch (subcommand) {
                case 'set': {
                    const role = interaction.options.getRole('role');
                    if (!role) {
                        return await interaction.reply(ui.createStatusContainerPayload({
                            state: 'error',
                            title: 'Invalid Role',
                            message: 'Please specify a valid server role.',
                            ephemeral: true
                        }));
                    }
                    DJManager.setDJRole(guild.id, role.id);
                    return await interaction.reply(ui.createStatusContainerPayload({
                        state: 'success',
                        emoji: ui.uiConfig.emojis.settings,
                        title: 'DJ Role Configured',
                        message: `The DJ role has been set to <@&${role.id}>.`,
                        ephemeral: true
                    }));
                }

                case 'remove': {
                    DJManager.removeDJRole(guild.id);
                    return await interaction.reply(ui.createStatusContainerPayload({
                        state: 'success',
                        emoji: ui.uiConfig.emojis.settings,
                        title: 'DJ Role Removed',
                        message: 'The configured DJ role has been removed.',
                        ephemeral: true
                    }));
                }

                case 'show': {
                    const roleId = DJManager.getDJRoleId(guild.id);
                    const isEnabled = DJManager.isDJModeEnabled(guild.id);
                    return await interaction.reply(ui.createStatusContainerPayload({
                        state: 'info',
                        emoji: ui.uiConfig.emojis.settings,
                        title: 'DJ System Configuration',
                        message: `**DJ Role:** ${roleId ? `<@&${roleId}>` : 'Not Configured'}\n**DJ Mode:** ${isEnabled ? '🟢 Enabled' : '⚪ Disabled'}`,
                        ephemeral: true
                    }));
                }

                default:
                    return await interaction.reply(ui.createStatusContainerPayload({
                        state: 'error',
                        title: 'Unknown Action',
                        message: 'The specified subcommand was not recognized.',
                        ephemeral: true
                    }));
            }
        } catch (error) {
            console.error('Error in /djrole command:', error);
            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Configuration Error',
                message: 'An unexpected error occurred while updating the DJ role.',
                ephemeral: true
            })).catch(() => {});
        }
    }
};
