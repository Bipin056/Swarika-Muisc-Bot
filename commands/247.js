const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const PremiumManager = require('../src/PremiumManager');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('247')
        .setDescription('Toggle 24/7 voice channel mode (Premium)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction, client) {
        try {
            const guild = interaction.guild;
            const member = interaction.member;
            if (!guild || !member) {
                return await CommandGuards.replyError(interaction, 'Server Only', 'This command can only be used in a server.');
            }

            if (!PremiumManager.isPremiumGuild(guild.id)) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    emoji: ui.uiConfig.emojis.premium,
                    title: 'Premium Required',
                    message: '24/7 mode is a **Swarika Premium** perk. Use `/premium` to view plan details.',
                    ephemeral: true
                }));
            }

            const current = PremiumManager.is247Enabled(guild.id);
            const nextState = !current;
            const voiceChannelId = nextState ? (member.voice?.channel?.id || client.players?.get(guild.id)?.voiceChannel?.id || null) : null;

            if (nextState && !voiceChannelId) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Voice Channel Required',
                    message: 'Join a voice channel first to enable 24/7 mode.',
                    ephemeral: true
                }));
            }

            PremiumManager.set247Mode(guild.id, nextState, voiceChannelId);
            const player = client.players?.get(guild.id);
            if (player) {
                player.is247 = nextState;
            }

            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.premium,
                title: '24/7 Mode Updated',
                message: nextState
                    ? `24/7 mode is now **Enabled** for <#${voiceChannelId}>.`
                    : '24/7 mode is now **Disabled**.'
            }));
        } catch (error) {
            console.error('[Command:247] Error:', error);
            await CommandGuards.replyError(interaction, '24/7 Error', 'Could not update 24/7 mode.');
        }
    }
};
