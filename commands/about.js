const { SlashCommandBuilder, version: djsVersion } = require('discord.js');
const ui = require('../ui/components');
const pkg = require('../package.json');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('about')
        .setDescription('Learn about the bot, its architecture, and credits'),

    async execute(interaction, client) {
        const message = ui.createBlockquoteList([
            `**Bot:** ${ui.uiConfig.brandName} \`v${pkg.version}\``,
            `**Runtime:** Node.js \`${process.version}\` • discord.js \`v${djsVersion}\``,
            `**Audio Engine:** Lavalink v4 (Shoukaku) + Multi-Layer Fallback`,
            `**License:** \`${pkg.license}\``,
            `**Support:** ${ui.uiConfig.supportUrl}`
        ]);

        await interaction.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: '🎵',
            title: `About ${ui.uiConfig.brandName}`,
            message,
            thumbnailUrl: ui.resolveThumbnail({ guild: interaction.guild, client: client || interaction.client })
        }));
    }
};
