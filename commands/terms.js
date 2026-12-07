const { SlashCommandBuilder } = require('discord.js');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('terms')
        .setDescription('View the Terms of Service for using this bot'),

    async execute(interaction) {
        const message = [
            'By using this bot, you agree to:',
            '• Follow Discord\'s Terms of Service and Community Guidelines.',
            '• Not abuse, spam, or attempt to disrupt the bot or audio nodes.',
            '• Understand that third-party sources (YouTube, Spotify, SoundCloud) may experience downtime or rate limits.',
            '',
            'Full terms: `TERMS.md` in our GitHub repository.'
        ].join('\n');

        await interaction.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: '📜',
            title: 'Terms of Service',
            message
        }));
    }
};
