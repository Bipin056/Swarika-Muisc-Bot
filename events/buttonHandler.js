const { Events, EmbedBuilder, ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const LanguageManager = require('../src/LanguageManager');
const MusicPlayer = require('../src/MusicPlayer');
const MusicEmbedManager = require('../src/MusicEmbedManager');
const DJManager = require('../src/DJManager');
const HelpSystem = require('../src/HelpSystem');
const CommandDebouncer = require('../src/utils/CommandDebouncer');
const ui = require('../ui/components');

module.exports = {
    // Dispatched via interactionCreate.js
    async execute(interaction) {
        if (!interaction.isButton()) return;

        const client = interaction.client;
        const guild = interaction.guild;
        const member = interaction.member;
        if (!guild || !member) {
            return interaction.reply({ content: 'Use music controls inside a server.', flags: [1 << 6] });
        }

        // Team confirmation, pagination, np grant actions & staff permission panel buttons
        if (interaction.customId.startsWith('team_confirm:') || interaction.customId.startsWith('team_cancel:') || interaction.customId.startsWith('team_page:') || interaction.customId.startsWith('staffpanel:') || interaction.customId.startsWith('np_action:')) {
            const { handleTeamCommandInteraction } = require('../handlers/teamCommands');
            return await handleTeamCommandInteraction(interaction, client);
        }

        // User self-service privacy / profile reset buttons
        if (interaction.customId.startsWith('profile_reset_')) {
            const [, ownerId] = interaction.customId.split(':');
            const ui = require('../ui/components');
            if (ownerId && ownerId !== interaction.user.id) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Not Your Action',
                    message: 'Only the user who requested this can confirm data deletion.',
                    ephemeral: true
                }));
            }
            if (interaction.customId.startsWith('profile_reset_prompt:')) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    emoji: '⚠️',
                    title: 'Confirm Profile Data Deletion',
                    message: 'This will permanently delete your saved playlists, liked favorites, and listening stats.',
                    ephemeral: true,
                    buttons: [
                        new ui.ButtonBuilder().setCustomId(`profile_reset_confirm:${interaction.user.id}`).setLabel('Confirm Delete').setStyle(ui.ButtonStyle.Danger),
                        new ui.ButtonBuilder().setCustomId(`profile_reset_cancel:${interaction.user.id}`).setLabel('Cancel').setStyle(ui.ButtonStyle.Secondary)
                    ]
                }));
            }
            if (interaction.customId.startsWith('profile_reset_cancel:')) {
                return await interaction.update(ui.createStatusContainerPayload({ state: 'info', title: 'Cancelled', message: 'Your data was not deleted.' }));
            }
            if (interaction.customId.startsWith('profile_reset_confirm:')) {
                const UserProfileManager = require('../src/UserProfileManager');
                const access = require('../utils/access');
                if (typeof UserProfileManager.resetUser === 'function') UserProfileManager.resetUser(interaction.user.id);
                else if (UserProfileManager.profiles?.delete) { UserProfileManager.profiles.delete(interaction.user.id); UserProfileManager.save?.(); }
                access.logTeamAction('user_profile_reset', interaction.user.id, `User ${interaction.user.id} deleted their own profile data`, guild?.id);
                return await interaction.update(ui.createStatusContainerPayload({ state: 'success', title: 'Data Deleted', message: 'Your saved playlists, favorites, and listening stats have been permanently deleted.' }));
            }
        }

        // Special controls for search buttons
        if (interaction.customId.startsWith('search_')) {
            return await this.handleSearchInteraction(interaction, client);
        }

        // Language selection buttons
        if (interaction.customId.startsWith('language_')) {
            const languageCommand = require('../commands/language.js');
            return await languageCommand.handleLanguageButton(interaction);
        }

        // Help category & back buttons (doesn't require voice channel)
        if (interaction.customId === 'help_v2_home' || interaction.customId.startsWith('help_v2_back:')) {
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
            const prefix = guild ? GuildSettingsManager.getPrefix(guild.id) : '.';
            return await interaction.update(screens.createHelpPayload({ client, guild, userId: ownerId || interaction.user.id, prefix, category: 'home' })).catch(() => {});
        }
        if (interaction.customId.startsWith('shelp_v2_back:')) {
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
            const prefix = guild ? GuildSettingsManager.getPrefix(guild.id) : '.';
            return await interaction.update(screens.createStaffHelpPayload({
                client,
                guild,
                userId: ownerId || interaction.user.id,
                userName: interaction.user.username,
                prefix,
                isOwner: access.isOwner(interaction.user.id),
                noPrefixEnabled: access.isNoPrefixEnabled(interaction.user.id),
                category: 'home'
            })).catch(() => {});
        }
        if (interaction.customId.startsWith('staff_perm_all:') || interaction.customId.startsWith('staff_perm_clear:')) {
            const isGrantAll = interaction.customId.startsWith('staff_perm_all:');
            const targetId = interaction.customId.split(':')[1];
            const AuthorizationManager = require('../src/AuthorizationManager');
            const access = require('../utils/access');
            const ui = require('../ui/components');
            const screens = require('../ui/screens');
            if (!AuthorizationManager.isBotOwner(interaction.user.id, client)) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'No Permission',
                    message: 'Only **Bot Owners** can modify staff permissions.',
                    ephemeral: true
                })).catch(() => {});
            }
            const allPerms = AuthorizationManager.permissionsList || [];
            if (!AuthorizationManager.getStaffInfo(targetId) && !AuthorizationManager.isBotOwner(targetId, client)) {
                AuthorizationManager.addStaff(targetId, null, interaction.user.id);
            }
            if (isGrantAll) {
                for (const p of allPerms) {
                    AuthorizationManager.grantPermission(targetId, p, interaction.user.id);
                }
                const { ASSIGNABLE_GROUPS } = require('../config/permissions');
                access.setStaffGroups(targetId, ASSIGNABLE_GROUPS, interaction.user.id);
            } else {
                for (const p of allPerms) {
                    AuthorizationManager.revokePermission(targetId, p, interaction.user.id);
                }
                access.setPreset(targetId, 'helper', interaction.user.id);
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
        if (interaction.customId.startsWith('staff_page_')) {
            const access = require('../utils/access');
            const ui = require('../ui/components');
            const screens = require('../ui/screens');
            if (!access.isOwner(interaction.user.id)) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'No Permission',
                    message: 'Only **Bot Owners** can view the staff directory.',
                    ephemeral: true
                })).catch(() => {});
            }
            const page = parseInt(interaction.customId.replace('staff_page_', ''), 10) || 1;
            return await interaction.update(screens.createStaffListPayload(access.listStaff(), page, guild, client)).catch(() => {});
        }
        if (interaction.customId === 'help_refresh' || interaction.customId.startsWith('help_cat:') || interaction.customId.startsWith('shelp_cat:')) {
            return await HelpSystem.handleButtonInteraction(interaction);
        }

        // Queue view, pagination, track controls, and close buttons
        if (interaction.customId.startsWith('q:') || interaction.customId === 'queue_view' || interaction.customId.startsWith('queue_prev_') || interaction.customId.startsWith('queue_next_') || interaction.customId === 'queue_close') {
            return await this.handleQueuePagination(interaction, client);
        }

        // Ticket buttons (Claim, Unclaim, Close, Add/Remove user, Info, Rename, Reopen, Delete, Setup)
        if (interaction.customId.startsWith('tkt_') || interaction.customId.startsWith('ticket_')) {
            const TicketManager = require('../src/TicketManager');
            return await TicketManager.handleButtonInteraction(interaction);
        }

        // 7-Day No-Prefix Trial buttons
        if (interaction.customId.startsWith('noprefix_trial:')) {
            const NoPrefixTrialManager = require('../src/noprefix/NoPrefixTrialManager');
            return await NoPrefixTrialManager.handleButtonInteraction(interaction);
        }

        // Check if user is in a voice channel (for music controls)
        if (!member.voice?.channel) {
            const ui = require('../ui/components');
            return await interaction.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Voice Channel Required',
                message: 'Join a voice channel first to control playback.',
                ephemeral: true
            }));
        }

        // Get music player
        const player = client.players.get(guild.id);
        if (!player) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        // Check if user is in the same voice channel as bot
        if (player.voiceChannel && player.voiceChannel.id !== member.voice.channel.id) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed(), { ephemeral: true }));
        }

        try {
            // Parse custom ID for authorization and session validation
            const customIdParts = interaction.customId.split(':');
            const [buttonType, requesterId, sessionId] = customIdParts;

            // Session validation for authorized buttons (skip queue button)
            if (sessionId && player.sessionId && sessionId !== player.sessionId) {
                return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Session Expired', 'This music player session has ended or been replaced.'), { ephemeral: true }));
            }

            // Old player button safety: verify this message is the current active player
            const currentMessageId = player.currentNowPlayingMessageId || player.nowPlayingMessage?.id;
            if (currentMessageId && interaction.message?.id && interaction.message.id !== currentMessageId) {
                const ui = require('../ui/components');
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Control Expired',
                    message: 'This player is no longer active. Use the latest Now Playing controls.',
                    ephemeral: true
                }));
            }

            const debounce = CommandDebouncer.check(`btn:${buttonType}`, guild.id, 600);
            if (!debounce.allowed) {
                return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createWarningEmbed('Please Slow Down', 'Wait a moment before pressing that control again.', guild.id), { ephemeral: true })).catch(() => {});
            }

            switch (buttonType) {
                case 'music_previous':
                    await this.handlePrevious(interaction, player);
                    break;

                case 'music_pause':
                    await this.handlePause(interaction, player, requesterId);
                    break;

                case 'music_skip':
                    await this.handleSkip(interaction, player, requesterId);
                    break;

                case 'music_stop':
                    await this.handleStop(interaction, player, client, requesterId);
                    break;

                case 'music_queue':
                    await this.handleQueue(interaction, player);
                    break;

                case 'music_shuffle':
                    await this.handleShuffle(interaction, player, requesterId);
                    break;

                case 'music_volume':
                    await this.handleVolumeModal(interaction, player, requesterId);
                    break;

                case 'music_filters': {
                    const screens = require('../ui/screens');
                    await interaction.reply(screens.createFilterMenuPayload(player));
                    break;
                }

                case 'music_loop':
                    await this.handleLoop(interaction, player, requesterId);
                    break;

                case 'music_like':
                    await this.handleLike(interaction, player);
                    break;

                case 'music_autoplay':
                    await this.handleAutoplay(interaction, player, requesterId);
                    break;

                case 'music_lyrics':
                    await this.handleLyrics(interaction, player);
                    break;

                default: {
                    const msg = await LanguageManager.getTranslation(guild?.id, 'buttonhandler.unknown_interaction') || 'Unknown interaction.';
                    await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Unknown Interaction', msg), { ephemeral: true }));
                }
            }
        } catch (error) {
            if (!interaction.replied && !interaction.deferred) {
                try {
                    const msg = await LanguageManager.getTranslation(guild?.id, 'buttonhandler.processing_error') || 'Error processing music action.';
                    await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Processing Error', msg), { ephemeral: true }));
                } catch (replyError) {
                }
            }
        }
    },

    // Authorization control function using DJManager
    isAuthorized(interaction) {
        return DJManager.canControl(interaction.member, interaction.guild);
    },

    async handlePause(interaction, player, requesterId) {
        // Authorization check
        if (!this.isAuthorized(interaction)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        if (!player.currentTrack) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        let result;
        if (player.paused) {
            result = player.resume();
        } else {
            result = player.pause();
        }

        if (result) {
            await interaction.deferUpdate().catch(() => {});
            if (interaction.client.musicEmbedManager) {
                await interaction.client.musicEmbedManager.updateNowPlayingEmbed(player);
            }
        } else {
            await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Playback Error', 'Failed to toggle playback state.'), { ephemeral: true }));
        }
    },

    async handleSkip(interaction, player, requesterId) {
        // Authorization check
        if (!this.isAuthorized(interaction)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        if (!player.currentTrack) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        // Sırada müzik yoksa ve autoplay kapalıysa atlanamaz
        if (player.queue.length === 0 && !player.autoplay) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createEmptyQueueEmbed(), { ephemeral: true }));
        }

        await interaction.deferUpdate().catch(() => {});
        const skipped = player.skip(interaction.user?.id);

        if (!skipped) {
            await interaction.followUp(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Skip Failed', 'Failed to skip the current track.'), { ephemeral: true })).catch(() => {});
        }
    },

    async handlePrevious(interaction, player) {
        if (!player.previousTracks || player.previousTracks.length === 0) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('No Previous Tracks', 'No previous tracks available in history.'), { ephemeral: true }));
        }

        await interaction.deferReply({ flags: 1 << 6 });
        const prevTrack = player.previousTracks[player.previousTracks.length - 1];
        const result = await player.previous();

        if (result) {
            await interaction.editReply(ui.fromLegacyEmbed(MusicEmbedManager.createPreviousEmbed(prevTrack, interaction.member), { ephemeral: true }));
        } else {
            await interaction.editReply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Playback Error', 'Could not play previous track.'), { ephemeral: true }));
        }
    },

    async handleStop(interaction, player, client, requesterId) {
        // Authorization check
        if (!this.isAuthorized(interaction)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        await interaction.deferUpdate().catch(() => {});
        player.stop();
        if (!DJManager.is247Enabled(interaction.guild.id)) {
            client.players.delete(interaction.guild.id);
        }

        if (client.musicEmbedManager) {
            await client.musicEmbedManager.handlePlaybackEnd(player);
        }
    },

    async handleLike(interaction, player) {
        if (!player.currentTrack) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        const title = player.currentTrack.title || 'Track';
        const embed = MusicEmbedManager.createStatusEmbed({
            title: '❤️ Track Liked',
            description: `Added **${title}** to your liked songs!`,
            member: interaction.member
        });
        return await interaction.reply(ui.fromLegacyEmbed(embed, { ephemeral: true }));
    },

    formatTrackDuration(duration) {
        if (!duration || isNaN(duration) || duration <= 0) return 'Unknown';
        const total = Math.floor(duration);
        const minutes = Math.floor(total / 60);
        const seconds = total % 60;
        return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    },

    getTrackRequesterMention(track) {
        if (!track) return 'Unknown';
        const id = track.requestedBy?.id || track.requestedBy?.user?.id || (typeof track.requestedBy === 'string' && track.requestedBy.length > 10 ? track.requestedBy : null) || track.requesterId;
        if (id) return `<@${id}>`;
        if (track.requestedBy?.username) return `@${track.requestedBy.username}`;
        return 'Unknown';
    },

    async handleQueue(interaction, player) {
        if (!player.currentTrack && (!player.queue || player.queue.length === 0)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createEmptyQueueEmbed(), { ephemeral: true }));
        }

        const allTracksCount = (player.currentTrack ? 1 : 0) + (player.queue?.length || 0);
        const totalPages = Math.max(1, Math.ceil(allTracksCount / 10));

        const embed = MusicEmbedManager.createQueueEmbed(player, 1);
        const row = MusicEmbedManager.createQueueButtons(1, totalPages);

        await interaction.reply(ui.fromLegacyEmbed(embed, { extraRows: [row], flags: [1 << 6] }));
    },

    async handleShuffle(interaction, player, requesterId) {
        // Authorization check
        if (!this.isAuthorized(interaction)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        if (player.queue.length < 2) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Minimum Songs Required', 'You need at least 2 songs in the queue to shuffle.'), { ephemeral: true }));
        }

        await interaction.deferUpdate().catch(() => {});
        player.shuffleQueue();

        if (interaction.client.musicEmbedManager) {
            await interaction.client.musicEmbedManager.updateNowPlayingEmbed(player);
        }
    },

    async handleVolumeModal(interaction, player, requesterId) {
        // Authorization check
        if (!this.isAuthorized(interaction)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        const volumeTitle = await LanguageManager.getTranslation(interaction.guild?.id, 'buttonhandler.set_volume_title');
        const volumeLabel = await LanguageManager.getTranslation(interaction.guild?.id, 'buttonhandler.volume_label');

        const modal = new ModalBuilder()
            .setCustomId('volume_modal')
            .setTitle(volumeTitle);

        const volumeInput = new TextInputBuilder()
            .setCustomId('volume_input')
            .setLabel(volumeLabel)
            .setStyle(TextInputStyle.Short)
            .setMinLength(1)
            .setMaxLength(3)
            .setPlaceholder('50')
            .setRequired(true);

        const actionRow = new ActionRowBuilder().addComponents(volumeInput);
        modal.addComponents(actionRow);

        await interaction.showModal(modal);
    },

    async handleLoop(interaction, player, requesterId) {
        // Authorization check
        if (!this.isAuthorized(interaction)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        if (!player.currentTrack) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        // Cycle through loop modes: false -> 'track' -> 'queue' -> false
        let newLoopMode;
        if (player.loop === false || player.loop === 'off') {
            newLoopMode = 'track';
        } else if (player.loop === 'track') {
            newLoopMode = 'queue';
        } else {
            newLoopMode = false;
        }

        await interaction.deferUpdate().catch(() => {});
        player.loop = newLoopMode;

        if (interaction.client.musicEmbedManager) {
            await interaction.client.musicEmbedManager.updateNowPlayingEmbed(player);
        }
    },

    async handleAutoplay(interaction, player, requesterId) {
        // Authorization check
        if (!this.isAuthorized(interaction)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed(), { ephemeral: true }));
        }

        await interaction.deferUpdate().catch(() => {});
        player.autoplay = !player.autoplay;

        if (interaction.client.musicEmbedManager) {
            await interaction.client.musicEmbedManager.updateNowPlayingEmbed(player);
        }
    },

    async handleLike(interaction, player) {
        if (!player || !player.currentTrack) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
        }

        try {
            const UserProfileManager = require('../src/UserProfileManager');
            const result = UserProfileManager.recordLike(interaction.user.id, player.currentTrack, player);

            if (!result || !result.success) {
                return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Favorites Error', 'Could not record your preference.'), { ephemeral: true }));
            }

            const title = result.liked ? '❤️ Added to Favorites' : '🤍 Removed from Favorites';
            const desc = result.liked
                ? `Added **${result.title}** to your favorites! Recommendation profile updated.`
                : `Removed **${result.title}** from your favorites.`;

            const embed = MusicEmbedManager.createStatusEmbed({
                title,
                description: desc,
                member: interaction.member
            });

            await interaction.reply(ui.fromLegacyEmbed(embed, { ephemeral: true }));
        } catch (error) {
            console.error('Error handling like button:', error);
            await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Favorites Error', 'Error recording like.'), { ephemeral: true })).catch(() => {});
        }
    },

    createProgressBar(current, total) {
        if (!total || total === 0) return '0:00 / 0:00';

        const currentSeconds = Math.floor(current / 1000);
        const totalSeconds = Math.floor(total);
        const progress = Math.floor((currentSeconds / totalSeconds) * 20);

        const bar = '█'.repeat(progress) + '░'.repeat(20 - progress);

        return `${this.formatTime(currentSeconds)} [${'▓'.repeat(progress)}${'░'.repeat(20 - progress)}] ${this.formatTime(totalSeconds)}`;
    },

    formatTime(seconds) {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;

        if (hours > 0) {
            return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        } else {
            return `${minutes}:${secs.toString().padStart(2, '0')}`;
        }
    },

    async handleHelpRefresh(interaction) {
        try {
            // Defer the interaction to show loading state
            await interaction.deferUpdate();

            // Clear language cache to ensure fresh language data
            await LanguageManager.refreshServerLanguage(interaction.guild.id);

            // Get help command and recreate the embed with fresh data
            const guildId = interaction.guild.id;
            const client = interaction.client;

            // Get translations
            const t = {
                title: await LanguageManager.getTranslation(guildId, 'commands.help.title'),
                description: await LanguageManager.getTranslation(guildId, 'commands.help.main_description'),
                commandsTitle: await LanguageManager.getTranslation(guildId, 'commands.help.commands_title'),
                commandsList: await LanguageManager.getTranslation(guildId, 'commands.help.commands_list'),
                buttonControlsTitle: await LanguageManager.getTranslation(guildId, 'commands.help.button_controls_title'),
                buttonControlsList: await LanguageManager.getTranslation(guildId, 'commands.help.button_controls_list'),
                platformsTitle: await LanguageManager.getTranslation(guildId, 'commands.help.platforms_title'),
                platformsList: await LanguageManager.getTranslation(guildId, 'commands.help.platforms_list'),
                featuresTitle: await LanguageManager.getTranslation(guildId, 'commands.help.features_title'),
                featuresList: await LanguageManager.getTranslation(guildId, 'commands.help.features_list'),
                howtoTitle: await LanguageManager.getTranslation(guildId, 'commands.help.howto_title'),
                howtoList: await LanguageManager.getTranslation(guildId, 'commands.help.howto_list'),
                statisticsTitle: await LanguageManager.getTranslation(guildId, 'commands.help.statistics_title'),
                linksTitle: await LanguageManager.getTranslation(guildId, 'commands.help.links_title'),
                footerText: await LanguageManager.getTranslation(guildId, 'commands.help.footer_text'),
                buttonWebsite: await LanguageManager.getTranslation(guildId, 'commands.help.button_website'),
                buttonSupport: await LanguageManager.getTranslation(guildId, 'commands.help.button_support'),
                buttonRefresh: await LanguageManager.getTranslation(guildId, 'commands.help.button_refresh')
            };

            const embed = new EmbedBuilder()
                .setTitle(t.title)
                .setDescription(t.description)
                .setColor(config.bot.embedColor)
                .setThumbnail(client.user.displayAvatarURL())
                .setTimestamp();

            // Commands
            embed.addFields({
                name: t.commandsTitle,
                value: Array.isArray(t.commandsList) ? t.commandsList.join('\n') : t.commandsList,
                inline: false
            });

            // Button Controls
            embed.addFields({
                name: t.buttonControlsTitle,
                value: Array.isArray(t.buttonControlsList) ? t.buttonControlsList.join('\n') : t.buttonControlsList,
                inline: false
            });

            // Supported Platforms
            embed.addFields({
                name: t.platformsTitle,
                value: Array.isArray(t.platformsList) ? t.platformsList.join('\n') : t.platformsList,
                inline: false
            });

            // Features
            embed.addFields({
                name: t.featuresTitle,
                value: Array.isArray(t.featuresList) ? t.featuresList.join('\n') : t.featuresList,
                inline: false
            });

            // How to Use
            embed.addFields({
                name: t.howtoTitle,
                value: Array.isArray(t.howtoList) ? t.howtoList.join('\n') : t.howtoList,
                inline: false
            });

            // Statistics - Fetch from all shards if sharding is enabled
            let guilds, users, activeServers;

            if (client.shard) {
                // Sharding is enabled - fetch from all shards
                try {
                    // Fetch guild counts from all shards
                    const guildCounts = await client.shard.fetchClientValues('guilds.cache.size');
                    guilds = guildCounts.reduce((acc, count) => acc + count, 0);

                    // Fetch member counts from all shards
                    const memberCounts = await client.shard.broadcastEval(c =>
                        c.guilds.cache.reduce((acc, guild) => acc + guild.memberCount, 0)
                    );
                    users = memberCounts.reduce((acc, count) => acc + count, 0);

                    // Fetch active players from all shards
                    const activePlayers = await client.shard.broadcastEval(c => c.players.size);
                    activeServers = activePlayers.reduce((acc, count) => acc + count, 0);
                } catch (error) {
                    console.error('Error fetching shard statistics:', error);
                    // Fallback to local shard data
                    guilds = client.guilds.cache.size;
                    users = client.guilds.cache.reduce((acc, guild) => acc + guild.memberCount, 0);
                    activeServers = client.players.size;
                }
            } else {
                // No sharding - use local data
                guilds = client.guilds.cache.size;
                users = client.guilds.cache.reduce((acc, guild) => acc + guild.memberCount, 0);
                activeServers = client.players.size;
            }

            const helpCommand = require('../commands/help.js');
            const statsServers = await LanguageManager.getTranslation(guildId, 'commands.help.stats_servers', { count: guilds });
            const statsUsers = await LanguageManager.getTranslation(guildId, 'commands.help.stats_users', { count: users.toLocaleString() });
            const statsActive = await LanguageManager.getTranslation(guildId, 'commands.help.stats_active', { count: activeServers });
            const statsUptime = await LanguageManager.getTranslation(guildId, 'commands.help.stats_uptime', { time: helpCommand.formatUptime(process.uptime()) });

            embed.addFields({
                name: t.statisticsTitle,
                value: [
                    statsServers,
                    statsUsers,
                    statsActive,
                    statsUptime
                ].join('\n'),
                inline: true
            });

            // Links
            embed.addFields({
                name: t.linksTitle,
                value: [
                    `[🌐 Website](${config.bot.website})`,
                    `[💬 Support Server](${config.bot.supportServer})`,
                    `[📄 Invite Bot](${config.bot.invite})`
                ].join('\n'),
                inline: true
            });

            embed.setFooter({
                text: `${client.user.username} • ${t.footerText}`,
                iconURL: client.user.displayAvatarURL()
            });

            // Buttons - keep the same components
            const row = new ActionRowBuilder()
                .addComponents(
                    new ButtonBuilder()
                        .setLabel(t.buttonWebsite)
                        .setURL(config.bot.website)
                        .setStyle(ButtonStyle.Link),
                    new ButtonBuilder()
                        .setLabel(t.buttonSupport)
                        .setURL(config.bot.supportServer)
                        .setStyle(ButtonStyle.Link),
                    new ButtonBuilder()
                        .setCustomId('help_refresh')
                        .setLabel(t.buttonRefresh)
                        .setEmoji('🔄')
                        .setStyle(ButtonStyle.Secondary)
                );

            await interaction.editReply(ui.fromLegacyEmbed(embed, { extraRows: [row] }));

        } catch (error) {
            console.error('Error refreshing help:', error);
            try {
                if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply({
                        content: await LanguageManager.getTranslation(interaction.guild?.id, 'buttonhandler.refresh_error'),
                        flags: [1 << 6]
                    });
                } else {
                    await interaction.followUp({
                        content: await LanguageManager.getTranslation(interaction.guild?.id, 'buttonhandler.refresh_error'),
                        flags: [1 << 6]
                    });
                }
            } catch (err) {
                console.error('Failed to send error message:', err);
            }
        }
    },

    async handleSearchInteraction(interaction, client) {
        const member = interaction.member;
        const guild = interaction.guild;

        // Check if user is in a voice channel
        if (!member.voice.channel) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceRequiredEmbed(), { ephemeral: true }));
        }

        // Check search results
        if (!global.searchResults || !global.searchResults.has(interaction.user.id)) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Search Expired', 'Your search session has expired. Please run the search command again.'), { ephemeral: true }));
        }

        const userSearchData = global.searchResults.get(interaction.user.id);

        if (interaction.customId === 'search_cancel') {
            global.searchResults.delete(interaction.user.id);

            const embed = MusicEmbedManager.createStatusEmbed({
                title: '❌ Search Cancelled',
                description: 'Search selection was cancelled.'
            });

            return await interaction.update(ui.fromLegacyEmbed(embed, { extraRows: [] }));
        }

        // Get selected song index
        const selectedIndex = parseInt(interaction.customId.replace('search_select_', ''));
        const selectedTrack = userSearchData.results[selectedIndex];

        if (!selectedTrack) {
            return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Selection', 'The selected song could not be found.'), { ephemeral: true }));
        }

        await interaction.deferUpdate();

        // Show processing embed
        const processingEmbed = MusicEmbedManager.createStatusEmbed({
            title: '🔎 Adding Track...',
            description: `Adding **${selectedTrack.title}** to the player...`
        });

        await interaction.editReply(ui.fromLegacyEmbed(processingEmbed, { extraRows: [] }));

        try {
            // Embed Manager ile işle
            const MusicEmbedManager = require('../src/MusicEmbedManager');
            if (!client.musicEmbedManager) {
                client.musicEmbedManager = new MusicEmbedManager(client);
            }

            // Ensure music player exists and is configured
            if (!client.players) {
                client.players = new Map();
            }

            let player = client.players.get(guild.id);
            if (!player) {
                player = new MusicPlayer(guild, interaction.channel, member.voice.channel);
                client.players.set(guild.id, player);
            }

            player.voiceChannel = member.voice.channel;
            player.textChannel = interaction.channel;

            // Resolve playable YouTube source if user selected a Spotify track
            if (selectedTrack.platform === 'spotify' && !selectedTrack.youtubeUrl) {
                const SpotifyManager = require('../src/SpotifyManager');
                try {
                    await SpotifyManager.resolveYouTubeTrack(selectedTrack, guild?.id);
                } catch (_) {}
            }

            // Seçilen şarkıyı işle
            const result = await client.musicEmbedManager.handleMusicData(
                guild.id,
                {
                    isPlaylist: false,
                    tracks: [selectedTrack]
                },
                member,
                interaction
            );

            // Search results temizle
            global.searchResults.delete(interaction.user.id);

            if (!result.success) {
                const errorEmbed = MusicEmbedManager.createPlaybackErrorEmbed(selectedTrack?.title, result.message);
                return await interaction.editReply(ui.fromLegacyEmbed(errorEmbed, { extraRows: [] }));
            }

        } catch (error) {
            const errorEmbed = MusicEmbedManager.createPlaybackErrorEmbed(selectedTrack?.title, 'Failed to add search selection.');
            await interaction.editReply(ui.fromLegacyEmbed(errorEmbed, { extraRows: [] }));
        }
    },

    async handleLyrics(interaction, player) {
        const LyricsManager = require('../src/LyricsManager');
        const guildId = interaction.guild?.id;

        try {
            if (!player.currentTrack) {
                return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed(), { ephemeral: true }));
            }

            if (!player.hasLyrics || !player.hasLyrics()) {
                const noLyricsMsg = await LanguageManager.getTranslation(guildId, 'buttonhandler.no_lyrics_found') || 'No lyrics found for this song.';
                return await interaction.reply(ui.fromLegacyEmbed(MusicEmbedManager.createStatusEmbed({
                        title: '🎤 Lyrics Unavailable',
                        description: noLyricsMsg
                    }), { ephemeral: true }));
            }

            await interaction.deferReply({ flags: [1 << 6] });

            const lyricsData = player.currentLyrics;
            const pages = LyricsManager.formatFullLyrics(lyricsData, 4000);

            if (pages.length === 0) {
                const unavailMsg = await LanguageManager.getTranslation(guildId, 'buttonhandler.lyrics_unavailable') || 'Lyrics are unavailable.';
                return await interaction.editReply(ui.fromLegacyEmbed(MusicEmbedManager.createStatusEmbed({
                        title: '🎤 Lyrics Unavailable',
                        description: unavailMsg
                    })));
            }

            const lyricsTitle = await LanguageManager.getTranslation(guildId, 'buttonhandler.lyrics_title') || 'Song Lyrics';

            // If only one page, send directly
            const ui = require('../ui/components');
            if (pages.length === 1) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: '🎤',
                    title: lyricsTitle,
                    message: `**${player.currentTrack.title}**\n${player.currentTrack.artist ? `*by ${player.currentTrack.artist}*\n` : ''}\n${pages[0]}\n\n-# Source: ${lyricsData.source}`
                }));
            }

            // Multiple pages - send with pagination buttons
            let currentPage = 0;

            const createPaginationButtons = (pageIndex) => [
                new ButtonBuilder()
                    .setCustomId('lyrics_prev')
                    .setLabel('◀ Previous')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(pageIndex === 0),
                new ButtonBuilder()
                    .setCustomId('lyrics_next')
                    .setLabel('Next ▶')
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(pageIndex === pages.length - 1)
            ];

            const buildLyricsPayload = (pageIndex) => ui.createStatusContainerPayload({
                state: 'info',
                emoji: '🎤',
                title: lyricsTitle,
                message: `**${player.currentTrack.title}**\n${player.currentTrack.artist ? `*by ${player.currentTrack.artist}*\n` : ''}\n${pages[pageIndex]}\n\n-# Source: ${lyricsData.source} | Page ${pageIndex + 1}/${pages.length}`,
                buttons: createPaginationButtons(pageIndex)
            });

            await interaction.editReply(buildLyricsPayload(currentPage));

            // Fetch the reply message for the collector
            const message = await interaction.fetchReply();

            // Collector for pagination
            const collector = message.createMessageComponentCollector({
                filter: i => i.user.id === interaction.user.id,
                time: 300000 // 5 minutes
            });

            collector.on('collect', async i => {
                try {
                    if (i.customId === 'lyrics_prev' && currentPage > 0) {
                        currentPage--;
                    } else if (i.customId === 'lyrics_next' && currentPage < pages.length - 1) {
                        currentPage++;
                    }
                    if (!i.deferred && !i.replied) {
                        await i.deferUpdate();
                    }
                    await message.edit(buildLyricsPayload(currentPage));

                } catch (error) {
                    console.error('❌ Pagination error details:', {
                        code: error.code,
                        message: error.message,
                        deferred: i.deferred,
                        replied: i.replied
                    });

                    // Ignore interaction timeout/unknown interaction errors
                    if (error.code === 10062 || error.code === 10008 || error.code === 40060) {
                        console.log('ℹ️ Interaction expired or unknown, ignoring...');
                    }
                }
            });

            collector.on('end', () => {
                interaction.editReply({ components: [] }).catch(() => { });
            });

        } catch (error) {
            console.error('❌ Lyrics handler error:', error);
            const errorMsg = await LanguageManager.getTranslation(guildId, 'buttonhandler.lyrics_error') || 'Failed to load lyrics.';
            const errorEmbed = MusicEmbedManager.createGenericErrorEmbed('Lyrics Error', errorMsg);
            if (interaction.deferred) {
                await interaction.editReply(ui.fromLegacyEmbed(errorEmbed));
            } else {
                await interaction.reply(ui.fromLegacyEmbed(errorEmbed, { ephemeral: true }));
            }
        }
    },

    async handleQueuePagination(interaction, client) {
        const ui = require('../ui/components');
        const screens = require('../ui/screens');
        const QueueService = require('../src/services/QueueService');
        const guild = interaction.guild;
        const guildId = guild?.id || '0';
        const player = client.players?.get(guildId);
        const customId = interaction.customId || '';

        try {
            if (customId === 'queue_close') {
                return await interaction.update(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.queue,
                    title: 'Queue Closed',
                    message: 'The queue viewer has been closed.'
                })).catch(() => {});
            }

            // Track Controls Panel actions: q:ctrl:<action>:<guildId>:<uid>
            if (customId.startsWith('q:ctrl:')) {
                const [, , action, targetGuildId, uid] = customId.split(':');
                const targetPlayer = client.players?.get(targetGuildId || guildId);
                if (!targetPlayer) {
                    return await interaction.update(screens.createTrackControlsPayload({
                        guildId: targetGuildId || guildId,
                        missing: true
                    })).catch(() => {});
                }

                const idx = QueueService.findTrackIndexByUid(targetPlayer, uid);
                if (idx === -1) {
                    return await interaction.update(screens.createTrackControlsPayload({
                        player: targetPlayer,
                        guildId: targetGuildId || guildId,
                        missing: true
                    })).catch(() => {});
                }

                const track = targetPlayer.queue[idx];
                const perm = QueueService.canControlTrack(interaction.member, targetPlayer, track);
                if (!perm.allowed) {
                    return await interaction.update(screens.createTrackControlsPayload({
                        player: targetPlayer,
                        track,
                        position: idx + 1,
                        totalUpcoming: targetPlayer.queue.length,
                        guildId: targetGuildId || guildId,
                        readOnly: true,
                        readOnlyNote: perm.reason
                    })).catch(() => {});
                }

                if (action === 'play') {
                    await QueueService.playNowByUid(targetPlayer, uid);
                    return await interaction.update(screens.createTrackControlsPayload({
                        player: targetPlayer,
                        guildId: targetGuildId || guildId,
                        missing: true
                    })).catch(() => {});
                }
                if (action === 'up') {
                    QueueService.moveUpByUid(targetPlayer, uid);
                } else if (action === 'down') {
                    QueueService.moveDownByUid(targetPlayer, uid);
                } else if (action === 'top') {
                    QueueService.moveToTopByUid(targetPlayer, uid);
                } else if (action === 'remove') {
                    QueueService.removeByUid(targetPlayer, uid);
                    return await interaction.update(screens.createTrackControlsPayload({
                        player: targetPlayer,
                        guildId: targetGuildId || guildId,
                        missing: true
                    })).catch(() => {});
                }

                const newIdx = QueueService.findTrackIndexByUid(targetPlayer, uid);
                if (newIdx === -1) {
                    return await interaction.update(screens.createTrackControlsPayload({
                        player: targetPlayer,
                        guildId: targetGuildId || guildId,
                        missing: true
                    })).catch(() => {});
                }

                return await interaction.update(screens.createTrackControlsPayload({
                    player: targetPlayer,
                    track: targetPlayer.queue[newIdx],
                    position: newIdx + 1,
                    totalUpcoming: targetPlayer.queue.length,
                    guildId: targetGuildId || guildId
                })).catch(() => {});
            }

            // Open Track Controls Panel: q:track:<guildId>:<uid>
            if (customId.startsWith('q:track:')) {
                const [, , targetGuildId, uid] = customId.split(':');
                const targetPlayer = client.players?.get(targetGuildId || guildId);
                if (!targetPlayer) {
                    const p = screens.createTrackControlsPayload({ guildId: targetGuildId || guildId, missing: true });
                    p.flags = p.flags | ui.MessageFlags.Ephemeral;
                    return await interaction.reply(p).catch(() => {});
                }

                const idx = QueueService.findTrackIndexByUid(targetPlayer, uid);
                if (idx === -1) {
                    const p = screens.createTrackControlsPayload({ player: targetPlayer, guildId: targetGuildId || guildId, missing: true });
                    p.flags = p.flags | ui.MessageFlags.Ephemeral;
                    return await interaction.reply(p).catch(() => {});
                }

                const track = targetPlayer.queue[idx];
                const perm = QueueService.canControlTrack(interaction.member, targetPlayer, track);
                const payload = screens.createTrackControlsPayload({
                    player: targetPlayer,
                    track,
                    position: idx + 1,
                    totalUpcoming: targetPlayer.queue.length,
                    guildId: targetGuildId || guildId,
                    readOnly: !perm.allowed,
                    readOnlyNote: perm.allowed ? null : perm.reason
                });
                payload.flags = payload.flags | ui.MessageFlags.Ephemeral;
                await interaction.reply(payload).catch(() => {});

                // Disable Track Controls panel after 5 minutes of inactivity
                const expiry = setTimeout(async () => {
                    try {
                        const curIdx = QueueService.findTrackIndexByUid(targetPlayer, uid);
                        const expiredPayload = curIdx === -1
                            ? screens.createTrackControlsPayload({ player: targetPlayer, guildId: targetGuildId || guildId, missing: true, expired: true })
                            : screens.createTrackControlsPayload({
                                player: targetPlayer,
                                track: targetPlayer.queue[curIdx],
                                position: curIdx + 1,
                                totalUpcoming: targetPlayer.queue.length,
                                guildId: targetGuildId || guildId,
                                expired: true
                            });
                        expiredPayload.flags = expiredPayload.flags | ui.MessageFlags.Ephemeral;
                        await interaction.editReply(expiredPayload).catch(() => {});
                    } catch (_) {}
                }, 5 * 60 * 1000);
                if (typeof expiry.unref === 'function') expiry.unref();
                return;
            }

            // New Queue Pagination: q:page:<guildId>:<first|prev|next|last>:<ownerId>
            if (customId.startsWith('q:page:')) {
                const [, , targetGuildId, dir, ownerId] = customId.split(':');
                if (ownerId && ownerId !== '0' && String(interaction.user?.id) !== String(ownerId)) {
                    return await interaction.reply(ui.createStatusContainerPayload({
                        state: 'warning',
                        title: 'Not Your Queue Menu',
                        message: 'Only the user who opened this queue can use its pagination buttons.',
                        ephemeral: true
                    })).catch(() => {});
                }

                const targetPlayer = client.players?.get(targetGuildId || guildId);
                if (!targetPlayer || (!targetPlayer.currentTrack && (!targetPlayer.queue || targetPlayer.queue.length === 0))) {
                    const { payload } = screens.createQueuePayload(targetPlayer || { guild, queue: [] }, 1, { ownerId: ownerId || interaction.user?.id });
                    return await interaction.update(payload).catch(() => {});
                }

                const existing = QueueService.touchOpenQueue(targetGuildId || guildId, interaction.message?.id);
                const curPage = existing?.page || 1;
                const totalPages = Math.max(1, Math.ceil((targetPlayer.queue?.length || 0) / 5));

                let nextPage = curPage;
                if (dir === 'first') nextPage = 1;
                else if (dir === 'prev') nextPage = Math.max(1, curPage - 1);
                else if (dir === 'next') nextPage = Math.min(totalPages, curPage + 1);
                else if (dir === 'last') nextPage = totalPages;

                const { payload, currentPage } = screens.createQueuePayload(targetPlayer, nextPage, { ownerId: ownerId || interaction.user?.id });
                QueueService.touchOpenQueue(targetGuildId || guildId, interaction.message?.id, currentPage);
                return await interaction.update(payload).catch(() => {});
            }

            // Initial open from Now Playing "Queue" button (queue_view) or legacy queue_prev_/queue_next_
            const isInitialOpen = customId === 'queue_view';
            if (!player || (!player.currentTrack && (!player.queue || player.queue.length === 0))) {
                const { payload } = screens.createQueuePayload(player || { guild, queue: [] }, 1, { ownerId: interaction.user?.id });
                if (isInitialOpen) {
                    payload.flags = payload.flags | ui.MessageFlags.Ephemeral;
                    return await interaction.reply(payload).catch(() => {});
                }
                return await interaction.update(payload).catch(() => {});
            }

            let targetPage = 1;
            if (!isInitialOpen) {
                const raw = parseInt(customId.replace('queue_prev_', '').replace('queue_next_', ''), 10);
                targetPage = isNaN(raw) ? 1 : raw;
            }

            const { payload, currentPage } = screens.createQueuePayload(player, targetPage, { ownerId: interaction.user?.id });
            if (isInitialOpen) {
                payload.flags = payload.flags | ui.MessageFlags.Ephemeral;
                const replyMsg = await interaction.reply({ ...payload, withResponse: true }).catch(() => null);
                const msgObj = replyMsg?.resource?.message || replyMsg;
                if (msgObj?.id) {
                    QueueService.registerOpenQueueMessage({
                        guildId,
                        message: msgObj,
                        client,
                        ownerId: interaction.user?.id,
                        page: currentPage
                    });
                }
                return;
            }
            return await interaction.update(payload).catch(() => {});
        } catch (err) {
            console.error('[QueueButton] Error:', err);
            const errPayload = ui.createStatusContainerPayload({
                state: 'error',
                title: 'Queue Error',
                message: 'Could not process that queue action.',
                ephemeral: true
            });
            if (interaction.replied || interaction.deferred) {
                await interaction.followUp(errPayload).catch(() => {});
            } else {
                await interaction.reply(errPayload).catch(() => {});
            }
        }
    }
};
