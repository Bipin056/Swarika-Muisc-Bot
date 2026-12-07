const { SlashCommandBuilder } = require('discord.js');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('support')
        .setDescription('Get the Support Server link, bot invite link, and documentation'),

    async execute(interaction) {
        const message = [
            `Need help or want to report a bug?`,
            `• **Support Server:** ${ui.uiConfig.supportUrl}`,
            `• **Invite Bot:** [Add to Server](${ui.uiConfig.inviteUrl})`,
            `• **Website / Docs:** ${ui.uiConfig.brandUrl}`
        ].join('\n');

        await interaction.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: '🛟',
            title: 'Support & Links',
            message
        }));
    }
};
