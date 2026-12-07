const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');
const GuildSettingsManager = require('../src/GuildSettingsManager');
const DJManager = require('../src/DJManager');
const CommandGuards = require('../src/utils/CommandGuards');
const ui = require('../ui/components');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('settings')
        .setDescription('Configure per-server bot settings (prefix, default volume, announce channel)')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addSubcommand(sub => sub.setName('show').setDescription('Show current server settings'))
        .addSubcommand(sub =>
            sub.setName('prefix')
                .setDescription('Set the server command prefix')
                .addStringOption(opt => opt.setName('value').setDescription('New prefix (1-5 chars)').setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('volume')
                .setDescription('Set default playback volume (0-100)')
                .addIntegerOption(opt => opt.setName('level').setDescription('Volume 0-100').setMinValue(0).setMaxValue(100).setRequired(true))
        )
        .addSubcommand(sub =>
            sub.setName('announce')
                .setDescription('Set or clear the music announcement channel')
                .addChannelOption(opt => opt.setName('channel').setDescription('Text channel (omit to clear)').addChannelTypes(ChannelType.GuildText))
        ),

    async execute(interaction, client) {
        try {
            const guild = interaction.guild;
            if (!guild) {
                return await CommandGuards.replyError(interaction, 'Server Only', 'This command can only be used in a server.');
            }

            if (!interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Permission Denied',
                    message: 'You need **Manage Server** permission to change settings.',
                    ephemeral: true
                }));
            }

            const sub = interaction.options.getSubcommand();
            if (sub === 'prefix') {
                const val = interaction.options.getString('value', true).trim();
                const updated = GuildSettingsManager.setPrefix(guild.id, val);
                if (!updated) {
                    return await CommandGuards.replyError(interaction, 'Invalid Prefix', 'Prefix must be 1 to 5 non-empty characters.');
                }
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: ui.uiConfig.emojis.settings,
                    title: 'Prefix Updated',
                    message: `Server prefix is now \`${updated}\`.`
                }));
            }

            if (sub === 'volume') {
                const level = interaction.options.getInteger('level', true);
                const updated = GuildSettingsManager.setDefaultVolume(guild.id, level);
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: ui.uiConfig.emojis.volume,
                    title: 'Default Volume Updated',
                    message: `Default volume is now **${updated}%**.`
                }));
            }

            if (sub === 'announce') {
                const channel = interaction.options.getChannel('channel');
                GuildSettingsManager.setAnnounceChannelId(guild.id, channel ? channel.id : null);
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: ui.uiConfig.emojis.settings,
                    title: 'Announce Channel Updated',
                    message: channel ? `Now playing announcements will use <#${channel.id}>.` : 'Cleared custom announce channel.'
                }));
            }

            const s = GuildSettingsManager.getSettings(guild.id);
            const djRoleId = DJManager.getDJRoleId(guild.id);
            const msg = [
                `**Prefix:** \`${s.prefix}\` • **Default Volume:** \`${s.defaultVolume}%\``,
                `**DJ Role:** ${djRoleId ? `<@&${djRoleId}>` : '`Not set`'}`,
                `**Announce Channel:** ${s.announceChannelId ? `<#${s.announceChannelId}>` : '`Command Channel`'}`
            ].join('\n');

            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.settings,
                title: `Server Settings — ${guild.name}`,
                message: msg,
                thumbnailUrl: ui.resolveThumbnail({ guild, client: client || interaction.client })
            }));
        } catch (error) {
            console.error('[Command:Settings] Error:', error);
            await CommandGuards.replyError(interaction, 'Settings Error', 'Could not update server settings.');
        }
    }
};
