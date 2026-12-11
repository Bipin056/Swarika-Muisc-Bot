const { Events, EmbedBuilder } = require('discord.js');
const config = require('../config');
const LanguageManager = require('../src/LanguageManager');
const DJManager = require('../src/DJManager');
const MusicEmbedManager = require('../src/MusicEmbedManager');
const ui = require('../ui/components');

module.exports = {
    // Dispatched via interactionCreate.js
    async execute(interaction) {
        if (!interaction.isModalSubmit() && !interaction.isStringSelectMenu()) return;

        const client = interaction.client;
        const guild = interaction.guild;
        const member = interaction.member;

        try {
            // Handle select menus
            if (interaction.isStringSelectMenu() || (typeof interaction.isAnySelectMenu === 'function' && interaction.isAnySelectMenu())) {
                if (interaction.customId.startsWith('staff_perm_select:')) {
                    const targetId = interaction.customId.split(':')[1];
                    const AuthorizationManager = require('../src/AuthorizationManager');
                    const access = require('../utils/access');
                    const screens = require('../ui/screens');
                    if (!AuthorizationManager.isBotOwner(interaction.user.id, client)) {
                        return await interaction.reply(ui.createStatusContainerPayload({
                            state: 'error',
                            title: 'No Permission',
                            message: 'Only **Bot Owners** can modify staff permissions.',
                            ephemeral: true
                        })).catch(() => {});
                    }
                    const selected = Array.isArray(interaction.values) ? interaction.values : [];
                    const allPerms = AuthorizationManager.permissionsList || [];
                    if (!AuthorizationManager.getStaffInfo(targetId) && !AuthorizationManager.isBotOwner(targetId, client)) {
                        AuthorizationManager.addStaff(targetId, null, interaction.user.id);
                    }
                    for (const p of allPerms) {
                        if (selected.includes(p)) {
                            AuthorizationManager.grantPermission(targetId, p, interaction.user.id);
                        } else {
                            AuthorizationManager.revokePermission(targetId, p, interaction.user.id);
                        }
                    }
                    const targetUser = client.users.cache.get(targetId) || await client.users.fetch(targetId).catch(() => null);
                    const staffRec = access.getStaffPermissions(targetId);
                    return await interaction.update(screens.createStaffPermissionsPayload({
                        targetId,
                        targetTag: targetUser?.username || targetUser?.tag || null,
                        avatarUrl: targetUser?.displayAvatarURL?.({ size: 128 }) || null,
                        permissions: AuthorizationManager.getEffectivePermissions(targetId),
                        allPermissions: allPerms,
                        preset: staffRec?.preset || 'helper',
                        guild,
                        client
                    })).catch(() => {});
                }
                if (interaction.customId.startsWith('staffpanel:')) {
                    const { handleTeamCommandInteraction } = require('../handlers/teamCommands');
                    return await handleTeamCommandInteraction(interaction, client);
                }
                if (interaction.customId === 'shelp_v2_select' || interaction.customId.startsWith('shelp_v2_select:')) {
                    const ownerId = interaction.customId.split(':')[1];
                    const access = require('../utils/access');
                    const ui = require('../ui/components');
                    const screens = require('../ui/screens');
                    const GuildSettingsManager = require('../src/GuildSettingsManager');
                    if (!access.isTeam(interaction.user.id)) {
                        return await interaction.reply(ui.createStatusContainerPayload({
                            state: 'error',
                            title: 'No Permission',
                            message: 'This panel is restricted to **Swarika Staff & Owners**.',
                            ephemeral: true
                        })).catch(() => {});
                    }
                    if (ownerId && ownerId !== '0' && ownerId !== interaction.user.id) {
                        return await interaction.reply(ui.createStatusContainerPayload({
                            state: 'warning',
                            title: 'Not Your Menu',
                            message: 'Only the team member who opened this panel can control it.',
                            ephemeral: true
                        })).catch(() => {});
                    }
                    const cat = interaction.values?.[0] || 'home';
                    const prefix = guild ? GuildSettingsManager.getPrefix(guild.id) : '.';
                    return await interaction.update(screens.createStaffHelpPayload({
                        client,
                        guild,
                        userId: ownerId || interaction.user.id,
                        userName: interaction.user.username,
                        prefix,
                        isOwner: access.isOwner(interaction.user.id),
                        noPrefixEnabled: access.isNoPrefixEnabled(interaction.user.id),
                        category: cat
                    }));
                }
                if (interaction.customId === 'help_v2_select' || interaction.customId.startsWith('help_v2_select:')) {
                    const ownerId = interaction.customId.split(':')[1];
                    const ui = require('../ui/components');
                    const screens = require('../ui/screens');
                    const GuildSettingsManager = require('../src/GuildSettingsManager');
                    if (ownerId && ownerId !== '0' && ownerId !== interaction.user.id) {
                        return await interaction.reply(ui.createStatusContainerPayload({
                            state: 'warning',
                            title: 'Not Your Menu',
                            message: 'Only the user who opened this help menu can control it.',
                            ephemeral: true
                        })).catch(() => {});
                    }
                    const cat = interaction.values?.[0] || 'home';
                    const prefix = guild ? GuildSettingsManager.getPrefix(guild.id) : '.';
                    return await interaction.update(screens.createHelpPayload({ client, guild, userId: ownerId || interaction.user.id, prefix, category: cat }));
                }
                if (interaction.customId === 'search_select_menu') {
                    return await this.handleSearchSelectMenu(interaction, client);
                }
                if (interaction.customId === 'music_filter_select') {
                    return await this.handleFilterSelect(interaction, client);
                }
                if (interaction.customId === 'language_v2_select') {
                    const langCmd = require('../commands/language.js');
                    return await langCmd.handleLanguageSelection(interaction, interaction.values?.[0] || 'en');
                }
                if (interaction.customId === 'help_select' || interaction.customId === 'shelp_select') {
                    const HelpSystem = require('../src/HelpSystem');
                    return await HelpSystem.handleSelectMenuInteraction(interaction);
                }
                if (interaction.customId.startsWith('tkt_') || interaction.customId.startsWith('ticket_')) {
                    const TicketManager = require('../src/TicketManager');
                    return await TicketManager.handleSelectMenuInteraction(interaction);
                }
                if (interaction.customId.startsWith('autoplay_genre:')) {
                    await this.handleAutoplayGenre(interaction, client);
                    return;
                }
            }

            // Handle modals
            if (interaction.isModalSubmit()) {
                if (interaction.customId.startsWith('tkt_modal:')) {
                    const TicketManager = require('../src/TicketManager');
                    return await TicketManager.handleModalSubmit(interaction);
                }
                if (interaction.customId.startsWith('tkt_action:')) {
                    const TicketManager = require('../src/TicketManager');
                    return await TicketManager.handleActionModalSubmit(interaction);
                }

                switch (interaction.customId) {
                    case 'volume_modal':
                        await this.handleVolumeModal(interaction, client);
                        break;

                    default:
                        await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Unknown Modal', 'Unknown modal or action.'), { ephemeral: true }));
                }
            }
        } catch (error) {
            if (!interaction.replied && !interaction.deferred) {
                try {
                    await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Processing Error', 'An error occurred while processing.'), { ephemeral: true }));
                } catch (replyError) {
                }
            }
        }
    },

    async handleAutoplayGenre(interaction, client) {
        const guild = interaction.guild;
        const member = interaction.member;

        // Check if user is in a voice channel
        if (!member.voice?.channel) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceRequiredEmbed(), { ephemeral: true }));
        }

        // DJ Permission check
        if (!DJManager.canControl(member, guild)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        // Get music player
        const player = client.players?.get(guild.id);
        if (!player) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        // Check if user is in the same voice channel as bot
        if (player.voiceChannel?.id !== member.voice.channel.id) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed(), { ephemeral: true }));
        }

        // Enable context-aware autoplay
        player.autoplay = true;

        const embed = MusicEmbedManager.createAutoplayEmbed(player.autoplay, member);
        await interaction.reply(ui.fromLegacyEmbed(embed, { ephemeral: true }));

        // Update the main embed to show autoplay is enabled
        if (client.musicEmbedManager) {
            await client.musicEmbedManager.updateNowPlayingEmbed(player);
        }
    },

    async handleVolumeModal(interaction, client) {
        const guild = interaction.guild;
        const member = interaction.member;

        // Check if user is in a voice channel
        if (!member.voice?.channel) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceRequiredEmbed(), { ephemeral: true }));
        }

        // DJ Permission check
        if (!DJManager.canControl(member, guild)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        // Get music player
        const player = client.players?.get(guild.id);
        if (!player) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        // Check if user is in the same voice channel as bot
        if (player.voiceChannel?.id !== member.voice.channel.id) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed(), { ephemeral: true }));
        }

        const volumeInput = interaction.fields.getTextInputValue('volume_input');
        const volume = parseInt(volumeInput);

        // Validate volume
        if (isNaN(volume) || volume < 0 || volume > 100) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Volume', 'Volume must be between 0 and 100.'), { ephemeral: true }));
        }

        // Set volume
        const success = player.setVolume(volume);

        if (success) {
            const ui = require('../ui/components');
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.volume,
                title: 'Volume Updated',
                message: `Playback volume set to **${volume}%**.`,
                ephemeral: true
            }));
        } else {
            const ui = require('../ui/components');
            await interaction.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Volume Error',
                message: 'Failed to update volume.',
                ephemeral: true
            }));
        }
    },

    async handleSearchSelectMenu(interaction, client) {
        const ui = require('../ui/components');
        const cached = global.searchResults?.get(interaction.user.id);
        if (!cached || !Array.isArray(cached.results)) {
            return await interaction.update(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Search Expired',
                message: 'Your search results have expired. Run `/search` again.'
            })).catch(() => {});
        }
        const index = parseInt(interaction.values?.[0] || '0', 10);
        const track = cached.results[index];
        if (!track) {
            return await interaction.update(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Invalid Selection',
                message: 'Selected track could not be found.'
            })).catch(() => {});
        }
        const member = interaction.member;
        const guild = interaction.guild;
        if (!member?.voice?.channel) {
            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Voice Channel Required',
                message: 'Join a voice channel first to play music.',
                ephemeral: true
            }));
        }
        const MusicPlayer = require('../src/MusicPlayer');
        let player = client.players.get(guild.id);
        if (!player) {
            player = new MusicPlayer(guild, interaction.channel, member.voice.channel);
            client.players.set(guild.id, player);
        }
        player.voiceChannel = member.voice.channel;
        player.textChannel = interaction.channel;
        if (!client.musicEmbedManager) {
            client.musicEmbedManager = new MusicEmbedManager(client);
        }
        await interaction.update(ui.createStatusContainerPayload({
            state: 'success',
            emoji: ui.uiConfig.emojis.music,
            title: 'Track Selected',
            message: `Queued **${track.title || 'Track'}**.`
        })).catch(() => {});
        await client.musicEmbedManager.handleMusicData(guild.id, { success: true, isPlaylist: false, tracks: [track] }, member, null);
    },

    async handleFilterSelect(interaction, client) {
        const ui = require('../ui/components');
        const guild = interaction.guild;
        const member = interaction.member;
        const player = client.players?.get(guild?.id);
        if (!player || !player.currentTrack) {
            return await interaction.update(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'No Active Playback',
                message: 'Nothing is currently playing.'
            })).catch(() => {});
        }
        if (!member?.voice?.channel || (player.voiceChannel?.id && player.voiceChannel.id !== member.voice.channel.id)) {
            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Same Voice Channel Required',
                message: 'You must be in the same voice channel as the bot.',
                ephemeral: true
            }));
        }
        if (!DJManager.canControlMusic(member, player)) {
            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'DJ Permission Required',
                message: 'Only DJs or the track requester can change filters.',
                ephemeral: true
            }));
        }
        const preset = interaction.values?.[0] || 'off';
        const res = await player.setFilter(preset);
        const label = res.filter ? `Enabled **${res.filter.toUpperCase()}** audio filter.` : 'Cleared all active audio filters.';
        await interaction.update(ui.createStatusContainerPayload({
            state: 'success',
            emoji: ui.uiConfig.emojis.filters,
            title: 'Audio Filters Updated',
            message: label
        })).catch(() => {});
    }
};