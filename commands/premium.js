const { SlashCommandBuilder } = require('discord.js');
const PremiumManager = require('../src/PremiumManager');
const EntitlementManager = require('../src/EntitlementManager');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('premium')
        .setDescription('View Swarika Premium status and perks for this server and your account'),

    async execute(interaction, client) {
        try {
            const guild = interaction.guild;
            const user = interaction.user;
            const isGuildPremium = guild ? PremiumManager.isPremiumGuild(guild.id) : false;
            const is247 = guild ? PremiumManager.is247Enabled(guild.id) : false;
            const isGlobalNoPrefix = EntitlementManager.isGlobalNoPrefixUser(user.id);
            const guildRecord = guild ? PremiumManager.getGuildRecord(guild.id) : null;
            const planLabel = guildRecord?.plan ? String(guildRecord.plan).toUpperCase() : 'Standard';

            const message = [
                isGuildPremium
                    ? 'This server has an **Active Premium** subscription.'
                    : 'Unlock **24/7 Mode**, **Unlimited Playlists**, **Audio Filters**, and **Higher Queue Limits**.',
                '',
                `**Server Premium:** ${isGuildPremium ? '✅ Active' : '⚪ Free Tier'} • **Plan:** \`${planLabel}\``,
                `**24/7 Mode:** ${is247 ? '🟢 Enabled' : '⚪ Disabled'} • **Global No-Prefix:** ${isGlobalNoPrefix ? '✅ Active' : '⚪ Inactive'}`
            ].join('\n');

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.premium,
                title: 'Swarika Premium',
                message,
                thumbnailUrl: ui.resolveThumbnail({ guild, client: client || interaction.client }),
                buttons: [
                    new ui.ButtonBuilder().setLabel('Support Server').setStyle(ui.ButtonStyle.Link).setURL(ui.uiConfig.supportUrl)
                ]
            }));
        } catch (error) {
            console.error('[Command:Premium] Error:', error);
            await CommandGuards.replyError(interaction, 'Premium Error', 'Could not load premium status.');
        }
    }
};
