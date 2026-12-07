const { SlashCommandBuilder } = require('discord.js');
const ui = require('../ui/components');
const UserProfileManager = require('../src/UserProfileManager');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('profile')
        .setDescription('View or reset your saved music profile, playlists, and favorites')
        .addSubcommand(sub => sub.setName('view').setDescription('View your saved music profile summary'))
        .addSubcommand(sub => sub.setName('reset').setDescription('Delete all your saved playlists, favorites, and listening stats')),

    async execute(interaction) {
        const sub = interaction.options.getSubcommand(false) || 'view';
        const userId = interaction.user.id;

        if (sub === 'reset') {
            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'warning',
                emoji: '⚠️',
                title: 'Confirm Profile Data Deletion',
                message: 'This will permanently delete your saved playlists, liked favorites, and listening stats.\n-# This action is logged and cannot be undone.',
                ephemeral: true,
                buttons: [
                    new ui.ButtonBuilder()
                        .setCustomId(`profile_reset_confirm:${userId}`)
                        .setLabel('Confirm Delete')
                        .setStyle(ui.ButtonStyle.Danger),
                    new ui.ButtonBuilder()
                        .setCustomId(`profile_reset_cancel:${userId}`)
                        .setLabel('Cancel')
                        .setStyle(ui.ButtonStyle.Secondary)
                ]
            }));
        }

        const profile = UserProfileManager.getProfile?.(userId) || {};
        const favCount = Array.isArray(profile.favorites) ? profile.favorites.length : 0;
        const plCount = profile.playlists ? Object.keys(profile.playlists).length : 0;
        const histCount = Array.isArray(profile.history) ? profile.history.length : 0;

        await interaction.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: '👤',
            title: `Music Profile — ${interaction.user.username}`,
            message: ui.createBlockquoteList([
                `**Saved Playlists:** \`${plCount}\``,
                `**Liked Favorites:** \`${favCount}\``,
                `**Listening History Entries:** \`${histCount}\``
            ]),
            thumbnailUrl: typeof interaction.user.displayAvatarURL === 'function' ? interaction.user.displayAvatarURL({ size: 256 }) : null
        }));
    }
};
