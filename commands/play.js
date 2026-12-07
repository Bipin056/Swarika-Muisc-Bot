const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const MusicPlayer = require('../src/MusicPlayer');
const MusicEmbedManager = require('../src/MusicEmbedManager');
const LanguageManager = require('../src/LanguageManager');
const ErrorHandler = require('../src/ErrorHandler');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription('Plays music - Supports Spotify, YouTube, SoundCloud or direct links')
        .addStringOption(option =>
            option.setName('query')
                .setDescription('Song name, artist, Spotify/YouTube/Apple Music/SoundCloud URL or direct link')
                .setRequired(true)
                .setAutocomplete(true)
        ),

    async autocomplete(interaction) {
        try {
            const focused = (interaction.options.getFocused() || '').trim();
            if (!focused || focused.length < 2 || focused.startsWith('http://') || focused.startsWith('https://')) {
                return await interaction.respond([]).catch(() => {});
            }

            const CacheManager = require('../src/services/CacheManager');
            const SearchService = require('../src/services/SearchService');
            const norm = CacheManager.normalizeQuery(focused);

            // Instant cache hit (0ms)
            const cached = CacheManager.getLavalinkSearch('ytsearch', norm) || CacheManager.getLavalinkSearch('autocomplete', norm);
            if (cached && cached.length > 0) {
                const choices = cached.slice(0, 8).map(t => {
                    const label = `${t.title || 'Track'} — ${t.artist || 'Unknown'}`.slice(0, 100);
                    const val = (t.url || t.title || focused).slice(0, 100);
                    return { name: label, value: val };
                });
                return await interaction.respond(choices).catch(() => {});
            }

            // 300ms per-user debounce before querying Lavalink
            if (!this._autocompleteTimers) this._autocompleteTimers = new Map();
            const userId = interaction.user.id;
            const prev = this._autocompleteTimers.get(userId);
            if (prev) clearTimeout(prev.timer);

            const results = await new Promise((resolve) => {
                const timer = setTimeout(async () => {
                    this._autocompleteTimers.delete(userId);
                    try {
                        const tracks = await SearchService.searchLavalink(focused, 'ytsearch', 8);
                        if (Array.isArray(tracks) && tracks.length > 0) {
                            CacheManager.setLavalinkSearch('autocomplete', norm, tracks);
                        }
                        resolve(tracks || []);
                    } catch (_) {
                        resolve([]);
                    }
                }, 300);
                this._autocompleteTimers.set(userId, { timer, resolve: () => resolve([]) });
                if (prev?.resolve) prev.resolve();
            });

            const choices = results.slice(0, 8).map(t => {
                const label = `${t.title || 'Track'} — ${t.artist || 'Unknown'}`.slice(0, 100);
                const val = (t.url || t.title || focused).slice(0, 100);
                return { name: label, value: val };
            });

            await interaction.respond(choices).catch(() => {});
        } catch (_) {
            await interaction.respond([]).catch(() => {});
        }
    },

    async execute(interaction, client) {
        try {
            const query = interaction.options.getString('query');
            const member = interaction.member;
            const guild = interaction.guild;
            const channel = interaction.channel;
            const ui = require('../ui/components');
            const Formatters = require('../src/designSystem/formatters');

            const YouTubeHealth = require('../src/YouTubeHealth');
            const isDegradedPlain = YouTubeHealth.isDegraded() && !/^https?:\/\//i.test(query.trim());
            const searchBody = isDegradedPlain
                ? `YouTube is having issues right now, searching another source...\nLooking for \`${Formatters.escapeMarkdown(query, 100)}\``
                : `Looking for \`${Formatters.escapeMarkdown(query, 100)}\``;

            // Reply immediately (no deferReply) with Components V2 loading container
            await interaction.reply(ui.createLoadingContainerPayload({
                title: 'Searching...',
                message: searchBody,
                requesterId: member?.id || interaction.user?.id
            }));

            // Basic checks
            const validationResult = await this.validateRequest(interaction, member, guild);
            if (!validationResult.success) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: validationResult.title || 'Playback Blocked',
                    message: validationResult.message || 'Cannot start playback right now.'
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
            player.clearIdleDisconnectTimer?.(true);
            if (player.emptyVcTimer) {
                clearTimeout(player.emptyVcTimer);
                player.emptyVcTimer = null;
            }

            // Resolve track data using SearchRouter with 10-second timeout
            const trackData = await Promise.race([
                this.getTrackData(query, guild.id),
                new Promise(resolve => setTimeout(() => resolve({ success: false, timedOut: true, tracks: [] }), 10000))
            ]);

            if (!trackData.success || !trackData.tracks || trackData.tracks.length === 0) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'warning',
                    emoji: ui.uiConfig.emojis.search,
                    title: 'Could Not Find Track',
                    message: trackData.timedOut
                        ? `Search timed out for \`${Formatters.escapeMarkdown(query, 80)}\`. Please try again.`
                        : `Could not find that track: \`${Formatters.escapeMarkdown(query, 80)}\`.`
                }));
            }

            // Send to MusicEmbedManager
            if (!client.musicEmbedManager) {
                client.musicEmbedManager = new MusicEmbedManager(client);
            }

            const embedResult = await client.musicEmbedManager.handleMusicData(
                guild.id,
                trackData,
                member,
                interaction
            );

            if (!embedResult.success) {
                return await interaction.editReply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Playback Error',
                    message: embedResult.message || 'Could not start playback.'
                }));
            }

        } catch (error) {
            console.error('Error in play slash command:', error);
            const ui = require('../ui/components');
            const errPayload = ui.createStatusContainerPayload({
                state: 'error',
                title: 'Playback Error',
                message: 'An unexpected error occurred while processing playback.',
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
        const DJManager = require('../src/DJManager');
        if (!DJManager.canStartPlayback(member, guild)) {
            return { success: false, title: 'DJ Permission Required', message: 'You need the DJ role to start playback in this server.' };
        }
        if (!member.voice.channel) {
            return { success: false, title: 'Voice Channel Required', message: 'Join a voice channel first to play music.' };
        }
        const permissions = member.voice.channel.permissionsFor(guild.members.me);
        if (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak)) {
            return { success: false, title: 'Missing Permissions', message: 'I do not have permission to join or speak in your voice channel.' };
        }
        const botVoiceChannel = guild.members.me.voice.channel;
        if (botVoiceChannel && botVoiceChannel.id !== member.voice.channel.id) {
            return { success: false, title: 'Different Voice Channel', message: 'You must be in the same voice channel as the bot.' };
        }
        return { success: true };
    },

    /**
     * Resolves track data with Centralized SearchRouter:
     * - Direct URLs fast-pathed to Lavalink / Spotify / SoundCloud / Direct
     * - Plain text searches parallelized with sub-second timeout budgets
     * - In-flight deduplication via RequestDeduper
     * - Multi-tier LRU caching via CacheManager
     * 
     * @param {string} query
     * @param {string} guildId
     * @returns {Promise<{ success: boolean, isPlaylist?: boolean, tracks?: object[], message?: string }>}
     */
    async getTrackData(query, guildId) {
        const SearchRouter = require('../src/services/SearchRouter');
        const LanguageManager = require('../src/LanguageManager');
        const ErrorHandler = require('../src/ErrorHandler');

        try {
            const result = await SearchRouter.search(query, { guildId, limit: 1 });
            if (!result.success || !result.tracks || result.tracks.length === 0) {
                const errorMsg = result.message || await LanguageManager.getTranslation(guildId, 'musicplayer.no_results_found');
                return { success: false, isPlaylist: false, tracks: [], message: errorMsg };
            }
            return result;
        } catch (error) {
            const errorMsg = await ErrorHandler.handle(error, guildId, 'play.getTrackData');
            return { success: false, message: errorMsg };
        }
    },

    detectPlatform(query) {
        const SearchRouter = require('../src/services/SearchRouter');
        return SearchRouter.detectPlatform(query);
    }
};