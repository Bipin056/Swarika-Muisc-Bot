const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const MusicPlayer = require('../src/MusicPlayer');
const MusicEmbedManager = require('../src/MusicEmbedManager');
const PlaylistSearchService = require('../src/services/PlaylistSearchService');
const DJManager = require('../src/DJManager');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('playlist')
        .setDescription('Plays a playlist by keyword/name or URL (YouTube, Spotify)')
        .addStringOption(option =>
            option.setName('query')
                .setDescription('Playlist name, keyword or playlist URL')
                .setRequired(true)
        ),

    async execute(interaction, client) {
        try {
            const query = interaction.options.getString('query');
            const member = interaction.member;
            const guild = interaction.guild;
            const channel = interaction.channel;
            const ui = require('../ui/components');
            const Formatters = require('../src/designSystem/formatters');

            await interaction.reply(ui.createLoadingContainerPayload({
                title: 'Loading playlist...',
                message: `Looking for \`${Formatters.escapeMarkdown(query, 100)}\``,
                requesterId: member?.id || interaction.user?.id
            }));

            const validationResult = await this.validateRequest(interaction, member, guild);
            if (!validationResult.success) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Playback Blocked',
                    message: 'Check voice channel and permissions before playing a playlist.'
                }));
            }

            // Get or create player
            let player = client.players.get(guild.id);
            if (!player) {
                player = new MusicPlayer(guild, channel, member.voice.channel);
                client.players.set(guild.id, player);
            }

            // Update player channels
            player.voiceChannel = member.voice.channel;
            player.textChannel = channel;

            const isUrl = PlaylistSearchService.isPlaylistUrl(query);
            const platform = isUrl ? PlaylistSearchService.detectPlatform(query) : null;

            // Resolve playlist data using PlaylistSearchService with 10-second timeout
            const playlistResult = await Promise.race([
                PlaylistSearchService.resolvePlaylist(query, { guildId: guild.id }),
                new Promise(resolve => setTimeout(() => resolve({ success: false, timedOut: true, tracks: [] }), 10000))
            ]);

            if (!playlistResult.success || !playlistResult.tracks || playlistResult.tracks.length === 0) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'warning',
                    emoji: ui.uiConfig.emojis.playlist,
                    title: 'Playlist Not Found',
                    message: playlistResult?.timedOut
                        ? `Timed out loading playlist \`${Formatters.escapeMarkdown(query, 80)}\`.`
                        : `No playable playlist found for \`${Formatters.escapeMarkdown(query, 80)}\`.`
                }));
            }

            if (!isUrl && playlistResult.identifiedPlaylist) {
                const identified = playlistResult.identifiedPlaylist;
                await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.playlist,
                    title: 'Playlist Identified',
                    message: `**${Formatters.escapeMarkdown(identified.title, 70)}**\nTracks: **${identified.trackCount || playlistResult.tracks.length}**`,
                    thumbnailUrl: identified.thumbnail || ui.resolveThumbnail({ guild, client })
                })).catch(() => {});
            }

            // Send to MusicEmbedManager
            if (!client.musicEmbedManager) {
                client.musicEmbedManager = new MusicEmbedManager(client);
            }

            const embedResult = await client.musicEmbedManager.handleMusicData(
                guild.id,
                playlistResult,
                member,
                interaction
            );

            if (!embedResult.success) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Playlist Error',
                    message: embedResult.message || 'Could not queue playlist.'
                }));
            }

        } catch (error) {
            console.error('Error in playlist slash command:', error);
            const ui = require('../ui/components');
            const errPayload = ui.createStatusContainerPayload({
                state: 'error',
                title: 'Playlist Error',
                message: 'An unexpected error occurred while processing playlist.',
                ephemeral: !(interaction.deferred && !interaction.replied)
            });

            try {
                if (interaction.deferred && !interaction.replied) {
                    await interaction.editReply(errPayload);
                } else if (!interaction.replied && !interaction.deferred) {
                    await interaction.reply(errPayload);
                }
            } catch (responseError) {
                console.error('Error sending error response:', responseError);
            }
        }
    },

    async validateRequest(interaction, member, guild) {
        // Playback permission check
        if (!DJManager.canStartPlayback(member, guild)) {
            return { success: false, embed: MusicEmbedManager.createDJRequiredEmbed() };
        }

        // Voice channel check
        if (!member.voice.channel) {
            return { success: false, embed: MusicEmbedManager.createVoiceRequiredEmbed() };
        }

        // Permission check
        const permissions = member.voice.channel.permissionsFor(guild.members.me);
        if (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak)) {
            return { success: false, embed: MusicEmbedManager.createPermissionDeniedEmbed('I don\'t have permission to join or speak in your voice channel.') };
        }

        // Channel conflict check
        const botVoiceChannel = guild.members.me.voice.channel;
        if (botVoiceChannel && botVoiceChannel.id !== member.voice.channel.id) {
            return { success: false, embed: MusicEmbedManager.createSameVoiceRequiredEmbed() };
        }

        return { success: true };
    }
};
