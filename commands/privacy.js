const { SlashCommandBuilder } = require('discord.js');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('privacy')
        .setDescription('View our Privacy Policy and manage or delete your stored data'),

    async execute(interaction) {
        const message = [
            'We store only the minimum data needed to run music playback, playlists, favorites, and server settings (Discord IDs, queue/playlist data, and command/audit logs).',
            '',
            '• **No voice recording** — audio is never recorded or stored.',
            '• **No message reading** — messages are only inspected to detect commands.',
            '• **Delete your data anytime** using `/profile reset` or the button below.',
            '',
            'Full policy: `PRIVACY.md` in our GitHub repository.'
        ].join('\n');

        await interaction.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: '🔒',
            title: 'Privacy Policy & Data Controls',
            message,
            buttons: [
                new ui.ButtonBuilder()
                    .setCustomId(`profile_reset_prompt:${interaction.user.id}`)
                    .setLabel('Delete My Data')
                    .setStyle(ui.ButtonStyle.Danger)
            ]
        }));
    }
};
