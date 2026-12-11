const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const config = require('../config');
const LanguageManager = require('./LanguageManager');
const EmojiHelper = require('./EmojiHelper');
const appEmojis = require('../config/emojis');

class MusicEmbedManager {
    constructor(client) {
        this.client = client;
        // Çakışma önleme için işlem kuyruğu
        this.processingQueue = new Map(); // guildId -> Promise
    }

    /**
     * Queue'daki track'leri sırayla preload eder (donmayı önler)
     */
    async sequentialPreload(player, tracks) {
        if (!player || player._cleanedUp) return;
        const gen = player.queueGeneration || 0;
        const limit = Math.max(1, Number(player.preloadDepth) || 2);
        const targetTracks = Array.isArray(tracks) ? tracks.slice(0, limit) : [];

        for (const track of targetTracks) {
            if (player._cleanedUp || (player.queueGeneration || 0) !== gen) {
                console.log(`[QueueEngine] Cancelled sequential preload (gen=${gen})`);
                return;
            }
            const isPreloaded = player.preloadedStreams.has(track.url) ||
                (track.playbackUrl && player.preloadedStreams.has(track.playbackUrl)) ||
                player.preloadingQueue.includes(track.url);
            if (isPreloaded) {
                continue;
            }

            try {
                await player.preloadTrack(track, gen);
                await new Promise(resolve => setTimeout(resolve, 100));
            } catch (err) {
                console.warn(`[QueueEngine] Preload warning for ${track.title}:`, err.message);
            }
        }
    }

    /**
     * Müzik verilerini işler ve uygun embed'i gönderir/günceller
     */
    async handleMusicData(guildId, trackData, member, interaction = null) {
        // Çakışma önleme - aynı guild için aynı anda sadece bir işlem
        if (this.processingQueue.has(guildId)) {
            await this.processingQueue.get(guildId);
        }

        const processingPromise = this._processMusic(guildId, trackData, member, interaction);
        this.processingQueue.set(guildId, processingPromise);

        try {
            const result = await processingPromise;
            return result;
        } finally {
            this.processingQueue.delete(guildId);
        }
    }

    async _processMusic(guildId, trackData, member, interaction) {
        const player = this.client.players.get(guildId);
        if (!player) return { success: false, message: 'No player found' };

        const wasPlayingBefore = player.currentTrack !== null;
        const isPlaylist = trackData.isPlaylist || false;
        const tracks = trackData.tracks;

        if (isPlaylist && player) {
            player.isProcessingPlaylist = true;
        }
        player?.clearIdleDisconnectTimer?.(true);

        try {
            let firstTrackResult = null;
            const wasIdle = (!player.currentTrack && player.queue.length === 0);

            // Tüm track'leri player'a ekle (preload'ı tetikleyecek)
            for (let i = 0; i < tracks.length; i++) {
                const track = { ...tracks[i] };
                track.requestedBy = member;
                track.addedAt = Date.now();
                tracks[i].requestedBy = member;
                tracks[i].addedAt = track.addedAt;

                // İlk track ve player boşsa
                if (i === 0 && wasIdle) {
                    player.currentTrack = track;
                    if (track && (track.requestedSource === 'spotify' || track.platform === 'spotify')) {
                        console.log('[Music] Spotify track queued');
                    }

                    // Ses kanalına bağlan ve çalmaya başla
                    try {
                        if (!player.shouldUseLavalink() && !player.connection) {
                            await player.connect();
                        }
                        await player.play();

                        // Yeni embed oluştur
                        firstTrackResult = await this.createNewMusicEmbed(player, track, member, interaction);
                    } catch (playError) {
                        console.error('Error in play process:', playError);
                        // Hata durumunda track'i sıraya ekle
                        player.currentTrack = null;
                        player.queue.push(track);
                    }
                } else {
                    // Kuyruğa ekle
                    player.queue.push(track);
                    if (track && (track.requestedSource === 'spotify' || track.platform === 'spotify')) {
                        console.log('[Music] Spotify track queued');
                    }
                }

            }

            // Prepare only the configured lookahead buffer (default: 2 upcoming tracks)
            if (typeof player.prepareUpcoming === 'function') {
                player.prepareUpcoming().catch(err =>
                    console.warn('[QueueEngine] Lookahead preparation error:', err.message)
                );
            }

            // Controlled background resolution for upcoming Spotify tracks in buffer
            if (Array.isArray(tracks) && tracks.some(t => t.platform === 'spotify')) {
                const SpotifyManager = require('./SpotifyManager');
                SpotifyManager.resolveQueueInBackground(player).catch(() => {});
            }

            // Eğer ilk şarkıyı çalmaya başladıysak ve playlist'te başka şarkılar varsa
            if (firstTrackResult && tracks.length > 1) {
                // Playlist'teki kalan şarkıları sıraya eklediğimizi bildiren mesaj göster
                await this.showPlaylistAdditionMessage(player, tracks, member, interaction, isPlaylist, trackData);
                // Kuyruk bilgisi güncellendi, embed'i de güncelle
                await this.updateNowPlayingEmbed(player);
                return firstTrackResult;
            }

            // Eğer sadece kuyruğa ekleme yaptıysak (zaten müzik çalıyordu)
            if (wasPlayingBefore || (!firstTrackResult && tracks.length > 0)) {
                return await this.handleQueueAddition(player, tracks, member, interaction, isPlaylist, trackData);
            }

            // Tek şarkı çalmaya başladıysak
            if (firstTrackResult) {
                return firstTrackResult;
            }

            return { success: true, message: 'Track processed successfully' };
        } catch (error) {
            return { success: false, message: 'Error processing music' };
        } finally {
            if (player) {
                player.isProcessingPlaylist = false;
            }
        }
    }

    /**
     * Compact duration formatter
     */
    static formatCompactDuration(seconds) {
        if (!seconds || isNaN(seconds) || seconds <= 0) return '0s';
        const sec = Math.floor(seconds);
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        if (m === 0) return `${s}s`;
        return `${m}m ${s}s`;
    }

    /**
     * Schedules a Discord message or interaction reply for automatic deletion.
     * Safely handles already deleted messages, permission errors, and interaction replies.
     * Enforces Cleanup Safety: NEVER automatically deletes:
     * - current Now Playing
     * - previous Now Playing
     * - Skip action embeds
     * - Stop action embeds
     * - playback history messages
     */
    static scheduleMessageDeletion(target, delayMs = 4000) {
        if (!target) return;

        // Cleanup Safety: Explicit marker checks (nowPlaying, skipAction, stopAction, playbackHistory)
        if (
            target.isPermanent ||
            target._isPermanent ||
            target.nowPlaying ||
            target.isNowPlaying ||
            target.skipAction ||
            target.isSkipAction ||
            target.stopAction ||
            target.isStopAction ||
            target.playbackHistory ||
            target.isPlaybackHistory
        ) {
            return;
        }

        // Cleanup Safety: Inspect embed content if present on message/reply
        const embeds = target.embeds || (target.message && target.message.embeds);
        if (Array.isArray(embeds) && embeds.length > 0) {
            for (const emb of embeds) {
                const title = String(emb?.title || emb?.data?.title || '').toLowerCase();
                const desc = String(emb?.description || emb?.data?.description || '').toLowerCase();
                const author = String(emb?.author?.name || emb?.data?.author?.name || '').toLowerCase();

                // Check for Departure markers
                if (/depart|left (the )?voice|disconnect/.test(title) || /depart|left (the )?voice|disconnect/.test(desc)) {
                    return;
                }

                // Check for Now Playing markers
                if (title.includes('now playing') || author.includes('now playing') || title.includes('çalan şarkı') || author.includes('çalan şarkı')) {
                    return;
                }
                // Check for Skip action markers
                if (title.includes('skip') || title.includes('atlandı') || desc.includes('skipped') || desc.includes('atlandı')) {
                    return;
                }
                // Check for Stop action markers
                if (title.includes('stop') || title.includes('durduruldu') || desc.includes('stopped') || desc.includes('durduruldu')) {
                    return;
                }
            }
        }

        const delay = Math.max(0, typeof delayMs === 'number' ? delayMs : 4000);
        setTimeout(async () => {
            try {
                if (typeof target.delete === 'function') {
                    await target.delete().catch(() => {});
                } else if (typeof target.deleteReply === 'function') {
                    await target.deleteReply().catch(() => {});
                }
            } catch (_) {}
        }, delay);
    }

    /**
     * Centralized Base Embed Factory (Spec 30)
     */
    static createBaseEmbed(color = '#FF69B4') {
        return new EmbedBuilder()
            .setColor(color)
            .setFooter({ text: 'Swarika • Music System' })
            .setTimestamp();
    }

    /**
     * Universal Status Embed (Spec 30)
     */
    static createStatusEmbed({ title, description, color = '#FF69B4', thumbnail = null, fields = null, author = null, member = null }) {
        const embed = MusicEmbedManager.createBaseEmbed(color);
        if (title) embed.setTitle(title);
        if (description) embed.setDescription(description);
        if (thumbnail && typeof thumbnail === 'string' && (thumbnail.startsWith('http://') || thumbnail.startsWith('https://'))) {
            embed.setThumbnail(thumbnail);
        }
        if (Array.isArray(fields) && fields.length > 0) {
            embed.addFields(fields);
        }
        if (author) {
            embed.setAuthor(author);
        } else if (member) {
            const avatar = (typeof member.displayAvatarURL === 'function')
                ? member.displayAvatarURL({ dynamic: true, size: 64 })
                : (member.user && typeof member.user.displayAvatarURL === 'function')
                    ? member.user.displayAvatarURL({ dynamic: true, size: 64 })
                    : null;
            if (avatar) {
                embed.setFooter({ text: `Requested by ${member.displayName || member.user?.username || 'User'}`, iconURL: avatar });
            }
        }
        return embed;
    }

    /**
     * Song Added Embed (Spec 30: Song Added Embed)
     */
    static createTrackQueuedEmbed(track, position = 1, member = null) {
        const cleanTitle = String(track.title || 'Unknown Title').replace(/[\r\n]+/g, ' ').trim();
        const artist = String(track.artist || track.author || track.channelTitle || '').replace(/[\r\n]+/g, ' ').trim();
        const safeTitle = cleanTitle.length > 256 ? cleanTitle.slice(0, 253) + '...' : cleanTitle;
        const titleLink = track.url ? `[${safeTitle}](${track.url})` : `**${safeTitle}**`;

        const req = member || track.requestedBy || track.requester;
        const reqMention = req ? (typeof req === 'object' && req.id ? `<@${req.id}>` : (req.user?.id ? `<@${req.user.id}>` : `${req}`)) : 'Unknown';

        const durationSec = Number(track.duration) || 0;
        let durationText = MusicEmbedManager.formatCompactDuration(durationSec);
        if ((!durationText || durationText === '0s') && track.durationFormatted) {
            durationText = track.durationFormatted;
        }

        const appEmojis = require('../config/emojis');
        const sourceEmoji = appEmojis.getSourceEmoji(track);
        const linkEmoji = appEmojis.link || '';
        const titleDisplay = track.url ? `**[${safeTitle}](${track.url})** ${linkEmoji}`.trim() : `**${safeTitle}**`;

        let desc = `${sourceEmoji} ${titleDisplay}`;
        if (artist) desc += ` — ${artist}`;
        desc += `\nPosition: \`#${position}\``;
        if (durationText && durationText !== '0s') desc += ` • Duration: \`${durationText}\``;
        desc += `\n-# Requested by (${reqMention})`;

        const thumbnail = track.thumbnail || track.resolvedThumbnail || track.artwork || track.cover || null;
        return MusicEmbedManager.createStatusEmbed({
            title: `Music Added`,
            description: desc,
            color: '#5865F2',
            thumbnail,
            member: req
        });
    }

    createTrackQueuedEmbed(track, position = 1, member = null) {
        return MusicEmbedManager.createTrackQueuedEmbed(track, position, member);
    }

    /**
     * Creates an ActionRowBuilder with [ 🎵 View Songs ] button (Spec 16, 22, 25)
     */
    static createViewSongsButtonRow() {
        return new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('queue_view')
                .setLabel('View Songs')
                .setStyle(ButtonStyle.Primary)
                .setEmoji('🎵')
        );
    }

    /**
     * Playlist Embed (Spec 30: Playlist Embed)
     */
    static createPlaylistQueuedEmbed(tracks, playlistName = 'Playlist', skippedCount = 0, firstPlaying = false, playlistStats = null, member = null) {
        const total = playlistStats?.total ?? (tracks.length + skippedCount);
        const added = playlistStats?.added ?? tracks.length;
        const failed = playlistStats?.failedCount ?? skippedCount;
        const failedTracks = playlistStats?.failedTracks || [];

        const req = member || tracks[0]?.requestedBy || tracks[0]?.requester;
        const reqMention = req ? (typeof req === 'object' && req.id ? `<@${req.id}>` : (req.user?.id ? `<@${req.user.id}>` : `${req}`)) : null;

        const musicEmoji = EmojiHelper.getMusicEmoji(req?.guild || (Array.isArray(tracks) && tracks[0]?.guild));
        let desc = `**${playlistName || 'Playlist'}**\n\n${musicEmoji} Total Tracks: ${total}\n✅ Added: ${added}\n❌ Unavailable: ${failed}`;

        if (failedTracks.length > 0) {
            const list = failedTracks.slice(0, 10).map((t, i) => `${i + 1}. ${t.title || 'Unknown'} - ${t.artist || 'Unknown'}`).join('\n');
            const more = failedTracks.length > 10 ? `\n*... and ${failedTracks.length - 10} more*` : '';
            desc += `\n\n**Unavailable Tracks:**\n${list}${more}`;
        }

        const nowPlaying = playlistStats?.currentTitle || (firstPlaying && tracks[0]?.title ? tracks[0].title : null);
        if (nowPlaying) {
            desc += `\n\n${appEmojis.play} **Now Playing:**\n${nowPlaying}`;
        }

        if (reqMention) {
            desc += `\n\nRequested by: ${reqMention}`;
        }

        return MusicEmbedManager.createStatusEmbed({
            title: `${musicEmoji} Playlist Added`,
            description: desc,
            color: '#5865F2',
            thumbnail: tracks[0]?.thumbnail || null,
            member: req
        });
    }

    createPlaylistQueuedEmbed(tracks, playlistName = 'Playlist', skippedCount = 0, firstPlaying = false, playlistStats = null, member = null) {
        return MusicEmbedManager.createPlaylistQueuedEmbed(tracks, playlistName, skippedCount, firstPlaying, playlistStats, member);
    }

    // --- Search & Loading Embeds (Spec 30 & Loading Spec) ---
    static createSearchingEmbed(query, member = null, platform = null) {
        const loadingEmoji = EmojiHelper.getLoadingEmoji(member?.guild);
        const safeQuery = query ? String(query).replace(/[\r\n]+/g, ' ').trim() : '';

        let title = `${loadingEmoji} Searching for`;
        let desc = safeQuery ? `**${safeQuery}**` : 'Looking for the best audio match...';

        if (platform === 'spotify') {
            title = `${loadingEmoji} Resolving Spotify Track`;
            desc = safeQuery ? `**${safeQuery}**\n\nFetching track metadata...` : 'Fetching track metadata...';
        } else if (platform === 'youtube') {
            title = `${loadingEmoji} Resolving YouTube Track`;
            desc = safeQuery ? `**${safeQuery}**\n\nResolving audio stream...` : 'Resolving audio stream...';
        } else if (!safeQuery) {
            title = `${loadingEmoji} Searching...`;
        }

        return MusicEmbedManager.createStatusEmbed({ title, description: desc, color: '#FF69B4', member });
    }

    createSearchingEmbed(query, member = null, platform = null) {
        return MusicEmbedManager.createSearchingEmbed(query, member, platform);
    }

    // --- Playback Control Action Embeds (Spec 30) ---
    static createPauseEmbed(track, member = null) {
        const title = track?.title || 'Current Track';
        const artist = track?.artist ? `\n${track.artist}` : '';
        const by = member ? `\n\nPaused by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.pause} Playback Paused`,
            description: `**${title}**${artist}${by}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createResumeEmbed(track, member = null) {
        const title = track?.title || 'Current Track';
        const artist = track?.artist ? `\n${track.artist}` : '';
        const by = member ? `\n\nResumed by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.play} Playback Resumed`,
            description: `**${title}**${artist}${by}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createSkipEmbed(track, member = null) {
        const title = track?.title || 'Track';
        const artist = track?.artist ? `\n${track.artist}` : '';
        const by = member ? `\n\nSkipped by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.skip} Song Skipped`,
            description: `Skipped:\n**${title}**${artist}${by}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createStopEmbed(queueLength = 0, member = null) {
        const by = member ? `\n\nStopped by: ${member}` : '';
        const qText = queueLength > 0 ? `\n${queueLength} songs were removed from the queue.` : '\nQueue cleared.';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.stop} Playback Stopped`,
            description: `The music player has been stopped.${qText}${by}`,
            member
        });
    }

    static createVolumeEmbed(volume, member = null) {
        const by = member ? `\n\nChanged by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: '🔊 Volume Updated',
            description: `Volume: **${volume}%**${by}`,
            member
        });
    }

    static createLoopEmbed(mode, member = null) {
        const by = member ? `\n\nChanged by: ${member}` : '';
        let modeLabel = 'Off';
        if (mode === 'track' || mode === true || mode === 'Song') modeLabel = 'Song';
        else if (mode === 'queue' || mode === 'Queue') modeLabel = 'Queue';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.loop} Loop Updated`,
            description: `Mode: **${modeLabel}**${by}`,
            member
        });
    }

    static createShuffleEmbed(count, member = null) {
        const by = member ? `\n\nShuffled by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.shuffle} Queue Shuffled`,
            description: `**${count} songs** have been shuffled.${by}`,
            member
        });
    }

    static createAutoplayEmbed(enabled, member = null) {
        const title = enabled ? `${appEmojis.autoplay} Autoplay Enabled` : '⛔ Autoplay Disabled';
        const desc = enabled
            ? 'Recommended songs will automatically play when the queue ends.'
            : 'Playback will stop when the queue ends.';
        return MusicEmbedManager.createStatusEmbed({
            title,
            description: desc,
            member
        });
    }

    static createRemoveEmbed(track, position, member = null) {
        const title = track?.title || 'Track';
        const artist = track?.artist ? `\n${track.artist}` : '';
        const by = member ? `\n\nRemoved by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: '🗑️ Removed From Queue',
            description: `**${title}**${artist}\n\nPosition: #${position}${by}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createClearEmbed(count, member = null) {
        const by = member ? `\n\nCleared by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: '🗑️ Queue Cleared',
            description: `**${count} songs** were removed from the queue.${by}`,
            member
        });
    }

    static createMoveEmbed(track, from, to, member = null) {
        const title = track?.title || 'Track';
        const by = member ? `\n\nMoved by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: '↔️ Track Moved',
            description: `**${title}**\n\nMoved from **#${from}** to **#${to}**${by}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createJumpEmbed(track, position, member = null) {
        const title = track?.title || 'Track';
        const by = member ? `\n\nJumped by: ${member}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.skip} Jumped to Track`,
            description: `Jumped to **#${position}**:\n**${title}**${by}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createSeekEmbed(track, positionText, member = null) {
        const title = track?.title || 'Current Track';
        return MusicEmbedManager.createStatusEmbed({
            title: '⏩ Playback Position Updated',
            description: `**${title}**\n\nPosition:\n\`${positionText}\``,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createPreviousEmbed(track, member = null) {
        const title = track?.title || 'Previous Track';
        const artist = track?.artist ? `\n${track.artist}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: `${appEmojis.previous} Playing Previous Track`,
            description: `**${title}**${artist}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    static createReplayEmbed(track, member = null) {
        const title = track?.title || 'Current Track';
        const artist = track?.artist ? `\n${track.artist}` : '';
        return MusicEmbedManager.createStatusEmbed({
            title: '🔄 Replaying',
            description: `**${title}**${artist}`,
            thumbnail: track?.thumbnail || null,
            member
        });
    }

    /**
     * Permanent Voice Leave Announcement Embed (Requirement 3)
     */
    static createVoiceLeaveEmbed(member, channel = null, reason = null) {
        const username = member?.displayName || member?.user?.username || 'A listener';
        const channelName = channel?.name ? `**#${channel.name}**` : 'the voice channel';
        const desc = reason
            ? `**${username}** left ${channelName}. (${reason})`
            : `**${username}** left ${channelName}.`;
        return MusicEmbedManager.createStatusEmbed({
            title: '👋 Voice Channel Departure',
            description: desc,
            color: '#FF69B4'
        });
    }

    /**
     * Sends a departure notification message guaranteed to be permanent.
     */
    static async sendDepartureNotification(channel, payload) {
        if (!channel || typeof channel.send !== 'function') return null;
        try {
            const data = (payload && payload.embeds) ? payload : { embeds: [payload] };
            const msg = await channel.send(data).catch(() => null);
            if (msg) {
                msg.isPermanent = true;
                msg.isDepartureMessage = true;
                msg.departureMessage = true;
                msg._isPermanent = true;
            }
            return msg;
        } catch (_) {
            return null;
        }
    }

    static createDisconnectEmbed(autoLeave = false) {
        if (autoLeave) {
            return MusicEmbedManager.createStatusEmbed({
                title: '👋 Left the voice channel',
                description: 'No one is currently listening.'
            });
        }
        return MusicEmbedManager.createStatusEmbed({
            title: '👋 Disconnected',
            description: 'Music session ended.'
        });
    }

    // --- State, Permission, and Error Embeds (Spec 30) ---
    static createNoMusicEmbed(guild = null) {
        const musicEmoji = EmojiHelper.getMusicEmoji(guild);
        return MusicEmbedManager.createStatusEmbed({
            title: `${musicEmoji} No Music Playing`,
            description: 'There is currently no active song.'
        });
    }

    static createEmptyQueueEmbed() {
        return MusicEmbedManager.createStatusEmbed({
            title: '📋 Queue Empty',
            description: 'There are no upcoming songs in the queue.'
        });
    }

    static createNoResultsEmbed(query) {
        return MusicEmbedManager.createStatusEmbed({
            title: '🔍 No Results',
            description: `I couldn't find a playable result for:\n\n**${query}**\n\nTry a different search query.`
        });
    }

    static createPermissionDeniedEmbed(reason = 'You don\'t have permission to use this music control.') {
        return MusicEmbedManager.createStatusEmbed({
            title: '🔒 Permission Denied',
            description: reason
        });
    }

    static createVoiceRequiredEmbed(description = 'You must join a voice channel before using this command.') {
        return MusicEmbedManager.createStatusEmbed({
            title: '🔊 Voice Channel Required',
            description
        });
    }

    static createSameVoiceRequiredEmbed() {
        return MusicEmbedManager.createStatusEmbed({
            title: '🔊 Different Voice Channel',
            description: 'You must be in the same voice channel as the bot to use this command.'
        });
    }

    static createDJRequiredEmbed() {
        return MusicEmbedManager.createStatusEmbed({
            title: '🎧 DJ Permission Required',
            description: 'You need the required DJ role/permission to use this control.'
        });
    }

    static createPlaybackErrorEmbed(trackTitle, details = null) {
        let desc = `I couldn't play:\n\n**${trackTitle || 'Track'}**\n\nThe source was unavailable.\nTry another version of the song.`;
        if (details) desc += `\n\n*${details}*`;
        return MusicEmbedManager.createStatusEmbed({
            title: '❌ Playback Error',
            description: desc
        });
    }

    static createGenericErrorEmbed(title, description) {
        const fullTitle = title.startsWith('❌') ? title : `❌ ${title}`;
        return MusicEmbedManager.createStatusEmbed({
            title: fullTitle,
            description
        });
    }

    static createSuccessEmbed(title, description) {
        const fullTitle = title.startsWith('✅') ? title : `✅ ${title}`;
        return MusicEmbedManager.createStatusEmbed({
            title: fullTitle,
            description,
            color: '#FF69B4'
        });
    }

    static createQueueCheckEmbed(total, playable, reResolved, unavailable, unavailableTracks = [], checking = false) {
        if (checking) {
            return MusicEmbedManager.createStatusEmbed({
                title: '🔎 Checking Queue...',
                description: `Total: ${total}\n\nVerifying playable audio sources...`
            });
        }

        const musicEmoji = EmojiHelper.getMusicEmoji();
        let desc = `${musicEmoji} Total: ${total}\n✅ Playable: ${playable}\n⚠️ Re-resolved: ${reResolved}\n❌ Unavailable: ${unavailable}`;
        if (Array.isArray(unavailableTracks) && unavailableTracks.length > 0) {
            desc += '\n\n**Unavailable tracks:**\n' + unavailableTracks.slice(0, 10).map((t, idx) => `• ${t.title || 'Unknown'} - ${t.artist || 'Unknown'}`).join('\n');
            if (unavailableTracks.length > 10) {
                desc += `\n*... and ${unavailableTracks.length - 10} more*`;
            }
        }

        return MusicEmbedManager.createStatusEmbed({
            title: '🔎 Queue Check Complete',
            description: desc
        });
    }

    /**
     * Queue Embed (Spec 30: Queue Embed)
     * Format:
     * 🎵 QUEUE
     * ▶️ **1. Aaj Ki Raat**
     * 2. Tum Hi Ho
     * 3. Apna Bana Le
     * 
     * Page 1/5
     * 47 songs total
     */
    static createQueueEmbed(player, page = 1) {
        const allSongs = [];
        if (player?.currentTrack) {
            allSongs.push({ ...player.currentTrack, isCurrent: true });
        }
        if (Array.isArray(player?.queue)) {
            for (const t of player.queue) {
                allSongs.push({ ...t, isCurrent: false });
            }
        }

        const totalSongs = allSongs.length;
        if (totalSongs === 0) {
            return MusicEmbedManager.createEmptyQueueEmbed();
        }

        const pageSize = 10;
        const totalPages = Math.max(1, Math.ceil(totalSongs / pageSize));
        const safePage = Math.max(1, Math.min(totalPages, page));

        const startIndex = (safePage - 1) * pageSize;
        const pageTracks = allSongs.slice(startIndex, startIndex + pageSize);

        const lines = pageTracks.map((t, idx) => {
            const num = startIndex + idx + 1;
            const title = (t.title || 'Unknown Title').replace(/[\r\n]+/g, ' ').trim();
            const artist = (t.artist || t.author || t.channelTitle || '').replace(/[\r\n]+/g, ' ').trim();
            const artistSuffix = artist ? ` - ${artist}` : '';
            if (t.isCurrent) {
                return `${appEmojis.play} **${num}. ${title}${artistSuffix}**`;
            } else {
                return `${num}. ${title}${artistSuffix}`;
            }
        });

        const desc = `${lines.join('\n')}\n\nPage ${safePage}/${totalPages}\n\n${totalSongs} songs total`;

        const musicEmoji = EmojiHelper.getMusicEmoji(player?.guild);
        const embed = MusicEmbedManager.createStatusEmbed({
            title: `${musicEmoji} QUEUE`,
            description: desc,
            color: '#FF69B4'
        });
        embed.setFooter({ text: `Page ${safePage}/${totalPages} • ${totalSongs} songs total • Swarika • Music System` });
        return embed;
    }

    createQueueEmbed(player, page = 1) {
        return MusicEmbedManager.createQueueEmbed(player, page);
    }

    static createQueueButtons(currentPage, totalPages) {
        const prevButton = new ButtonBuilder()
            .setCustomId(`queue_prev_${currentPage - 1}`)
            .setLabel('Previous')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('◀')
            .setDisabled(currentPage <= 1);

        const nextButton = new ButtonBuilder()
            .setCustomId(`queue_next_${currentPage + 1}`)
            .setLabel('Next')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji(appEmojis.asObject('play'))
            .setDisabled(currentPage >= totalPages);

        const closeButton = new ButtonBuilder()
            .setCustomId('queue_close')
            .setLabel('Close')
            .setStyle(ButtonStyle.Danger)
            .setEmoji('✖');

        return new ActionRowBuilder().addComponents(prevButton, nextButton, closeButton);
    }

    static createVoiceJoinEmbed(channelName, member = null) {
        const reqMention = member
            ? (typeof member === 'object' && member.id ? `<@${member.id}>` : (member.user?.id ? `<@${member.user.id}>` : `${member}`))
            : null;
        let desc = `Connected to **${channelName || 'Voice Channel'}**`;
        if (reqMention) {
            desc += `\n\nRequested by: ${reqMention}`;
        }
        return MusicEmbedManager.createStatusEmbed({
            title: '🔊 Joined Voice Channel',
            description: desc,
            member
        });
    }

    static createVoiceAlreadyConnectedEmbed(channelName) {
        return MusicEmbedManager.createStatusEmbed({
            title: '🔊 Already Connected',
            description: `I'm already connected to **${channelName || 'your voice channel'}**.\n\nDo not disconnect/reconnect unnecessarily.`
        });
    }

    static createVoiceAlreadyInUseEmbed(channelName) {
        return MusicEmbedManager.createStatusEmbed({
            title: '🔊 Already In Use',
            description: `I'm currently connected to **${channelName || 'another voice channel'}**.\n\nDo not automatically move the bot unless the existing bot permissions/settings explicitly allow it.`
        });
    }

    /**
     * Playlist ekleme mesajını gösterir (ilk şarkı çalıyorken kalan şarkıların eklendiğini bildirir)
     */
    async showPlaylistAdditionMessage(player, tracks, member, interaction, isPlaylist, playlistStats = null) {
        const playlistName = tracks[0]?.playlistName || 'Playlist';
        const stats = playlistStats || {
            total: tracks.length,
            added: tracks.length,
            failedCount: 0,
            failedTracks: [],
            currentTitle: player.currentTrack?.title
        };
        if (!stats.currentTitle && player.currentTrack) {
            stats.currentTitle = player.currentTrack.title;
        }
        const ui = require('../ui/components');
        const Formatters = require('./designSystem/formatters');
        const v2Payload = ui.createStatusContainerPayload({
            state: 'success',
            emoji: ui.uiConfig.emojis.playlist,
            title: 'Playlist Queued',
            message: `Queued **${stats.added || tracks.length}** tracks from **${Formatters.escapeMarkdown(playlistName, 70)}**.`,
            thumbnailUrl: ui.resolveThumbnail({ track: tracks[0], guild: player.guild, client: this.client }),
            buttons: [
                new ButtonBuilder().setCustomId('queue_view').setLabel('View Queue').setStyle(ButtonStyle.Secondary).setEmoji('📜')
            ]
        });

        let sentMsg = null;
        try {
            if (interaction && ('deferred' in interaction || 'replied' in interaction)) {
                if (interaction.deferred || interaction.replied) {
                    sentMsg = await interaction.followUp(v2Payload).catch(() => {});
                }
            } else if (interaction && typeof interaction.edit === 'function' && interaction.author?.id === this.client?.user?.id) {
                sentMsg = await interaction.edit(v2Payload).catch(() => {});
            } else if (player.textChannel) {
                sentMsg = await player.textChannel.send(v2Payload).catch(() => {});
            }
        } catch (error) {
            console.error('Error sending playlist addition container:', error);
        }

        if (sentMsg) {
            MusicEmbedManager.scheduleMessageDeletion(sentMsg, 5000);
        }
    }

    /**
     * Yeni müzik embed'i oluşturur (çalan müzik yokken)
     * Handles Now Playing History System:
     * Deletes temporary searching message/interaction, and sends brand-new Now Playing embed.
     */
    async createNewMusicEmbed(player, track, member, interaction) {
        let message = null;

        // If this is a slash/prefix loading reply and no Now Playing card exists yet, edit the loading message into Now Playing
        if (interaction && !player.nowPlayingMessage && (typeof interaction.editReply === 'function' || typeof interaction.edit === 'function')) {
            try {
                const screens = require('../ui/screens');
                const v2Payload = screens.createNowPlayingPayload(player, track, { disabled: false });
                if (typeof interaction.editReply === 'function') {
                    message = await interaction.editReply(v2Payload).catch(() => null);
                } else {
                    message = await interaction.edit(v2Payload).catch(() => null);
                }
                if (message) {
                    player.nowPlayingMessage = message;
                    player.currentNowPlayingMessageId = message.id;
                    player.currentNowPlayingChannelId = message.channelId;
                    player._lastNowPlayingTrackId = track.canonicalId || track.id || track.url || `${track.title}:${track.addedAt || ''}`;
                }
            } catch (_) {}
        }

        if (!message) {
            // Delete temporary searching message if present (never delete permanent or playback messages)
            if (interaction && !interaction.isPermanent && !interaction.nowPlaying && !interaction.isNowPlaying && !interaction.skipAction && !interaction.isSkipAction && !interaction.stopAction && !interaction.isStopAction && !interaction.playbackHistory && !interaction.isPlaybackHistory) {
                try {
                    if (typeof interaction.delete === 'function') {
                        await interaction.delete().catch(() => {});
                    } else if (typeof interaction.deleteReply === 'function') {
                        await interaction.deleteReply().catch(() => {});
                    }
                } catch (_) {}
            }

            // Send or edit Now Playing message in channel
            message = await this.sendNewNowPlayingEmbed(player, track);
        }

        // Fallback for mocked unit tests where player.textChannel is missing
        if (!message && interaction) {
            try {
                const screens = require('../ui/screens');
                const v2Payload = screens.createNowPlayingPayload(player, track, { disabled: false });
                if (typeof interaction.edit === 'function') {
                    message = await interaction.edit(v2Payload).catch(() => null);
                } else if (typeof interaction.editReply === 'function') {
                    message = await interaction.editReply(v2Payload).catch(() => null);
                }
                if (message) {
                    player.nowPlayingMessage = message;
                    player.currentNowPlayingMessageId = message.id;
                    player.currentNowPlayingChannelId = message.channelId;
                }
            } catch (_) {}
        }

        if (message) {
            this.startLiveNowPlayingUpdater(player);
        }

        if (member?.id) {
            player.requesterId = member.id;
        }

        return { success: true, message: 'Now playing', isNewEmbed: true, nowPlayingMessage: message };
    }

    /**
     * Kuyruğa şarkı eklenmesi durumunu yönetir
     */
    async handleQueueAddition(player, tracks, member, interaction, isPlaylist, playlistStats = null) {
        // Mevcut embed'i güncelle
        if (player.nowPlayingMessage && player.currentTrack) {
            await this.updateNowPlayingEmbed(player).catch(() => {});
        }

        const ui = require('../ui/components');
        const Formatters = require('./designSystem/formatters');
        let v2Payload;
        if (isPlaylist && tracks.length > 1) {
            const name = Formatters.escapeMarkdown(tracks[0]?.playlistName || 'Playlist', 70);
            v2Payload = ui.createStatusContainerPayload({
                state: 'success',
                emoji: ui.uiConfig.emojis.playlist,
                title: 'Playlist Queued',
                message: `Added **${tracks.length}** tracks from **${name}** to the queue.`,
                thumbnailUrl: ui.resolveThumbnail({ track: tracks[0], guild: player.guild, client: this.client }),
                buttons: [
                    new ButtonBuilder().setCustomId('queue_view').setLabel('View Queue').setStyle(ButtonStyle.Secondary).setEmoji('📜')
                ]
            });
        } else {
            const firstTrack = tracks[0];
            firstTrack.requestedBy = firstTrack.requestedBy || member;
            const queueIndex = player.queue.findIndex(t =>
                t === firstTrack ||
                (t.url && firstTrack.url && t.url === firstTrack.url) ||
                (t.title === firstTrack.title && t.addedAt === firstTrack.addedAt)
            );
            const position = queueIndex !== -1 ? (queueIndex + 1) : player.queue.length;
            const tTitle = Formatters.cleanTitle(firstTrack.title || 'Track', 75);
            const tLink = (firstTrack.url && /^https?:\/\//.test(firstTrack.url)) ? `[${tTitle}](${firstTrack.url})` : `**${tTitle}**`;
            const dur = firstTrack.duration ? Formatters.formatCompactDuration(firstTrack.duration) : 'Unknown';
            v2Payload = ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.music,
                title: 'Added to Queue',
                message: `${tLink}\n**Duration: ${dur}**\n-# Position #${position} in queue`,
                thumbnailUrl: ui.resolveThumbnail({ track: firstTrack, guild: player.guild, client: this.client }),
                buttons: [
                    new ButtonBuilder().setCustomId('queue_view').setLabel('View Queue').setStyle(ButtonStyle.Secondary).setEmoji('📜')
                ]
            });
        }

        let infoMessage;
        if (interaction) {
            try {
                if ('deferred' in interaction || 'replied' in interaction) {
                    if (interaction.deferred || interaction.replied) {
                        infoMessage = await interaction.editReply(v2Payload);
                    } else if (typeof interaction.reply === 'function') {
                        infoMessage = await interaction.reply(v2Payload);
                    }
                } else if (typeof interaction.edit === 'function') {
                    infoMessage = await interaction.edit(v2Payload);
                } else if (typeof interaction.reply === 'function') {
                    infoMessage = await interaction.reply(v2Payload);
                }
            } catch (_) {}
        }
        if (!infoMessage && player.textChannel) {
            infoMessage = await player.textChannel.send(v2Payload).catch(() => {});
        }

        if (infoMessage) {
            MusicEmbedManager.scheduleMessageDeletion(infoMessage, 4500);
        } else if (interaction && ('deferred' in interaction || 'replied' in interaction)) {
            MusicEmbedManager.scheduleMessageDeletion(interaction, 4500);
        }

        return { success: true, message: 'Added to queue', isNewEmbed: false };
    }

    /**
     * Determines real playback audio source accurately (Spec 10)
     * Never show Spotify when actual playback source is YouTube.
     * Never show YouTube when actual playback source is Spotify.
     */
    static getRealSourceDisplay(track) {
        if (!track) return `${appEmojis.play} Source: YouTube`;

        const pSource = String(track.playbackSource || '').toLowerCase().trim();
        const sSource = String(track.source || track.sourcePlatform || track.platform || '').toLowerCase().trim();
        const url = String(track.url || track.sourceUrl || '').toLowerCase();

        if (track.requestedSource === 'spotify' && pSource === 'youtube') {
            return `${EmojiHelper.getSpotifyEmoji()} Catalog: Spotify · ${appEmojis.play} Playback: YouTube`;
        }

        // 1. SoundCloud
        if (pSource.includes('soundcloud') || sSource.includes('soundcloud') || url.includes('soundcloud.com')) {
            return '☁️ Source: SoundCloud';
        }

        // 2. Direct Audio stream
        if (pSource.includes('direct') || sSource.includes('direct') || url.match(/\.(mp3|wav|ogg|flac|m4a|aac)(\?.*)?$/i)) {
            return '🔗 Source: Direct Audio';
        }

        // 3. Spotify: ONLY when real playback is actually Spotify (not resolved to YouTube)
        if (
            (pSource === 'spotify' || (!pSource && sSource === 'spotify')) &&
            !sSource.includes('resolved') &&
            !pSource.includes('youtube') &&
            !url.includes('youtube.com') &&
            !url.includes('youtu.be')
        ) {
            return '🎧 Source: Spotify';
        }

        // 4. YouTube (default / resolved playback source)
        return `${appEmojis.play} Source: YouTube`;
    }

    /**
     * Now Playing Embed Generator (Final Now Playing UI Specification)
     * - Consistent Title: 🎵 NOW PLAYING (or ⏸️ PAUSED)
     * - Prominent Song Title: [**Song Title**](url) (clickable, safely truncated)
     * - Secondary Artist: *Artist Name* (underneath)
     * - Clean Blockquote Metadata:
     *   > ⏱️ Duration: `3:42` (or `Live / Unknown`)
     *   > 👤 Requested by: @User
     *   > ▶️ Source: YouTube (or 🎧 Spotify / ☁️ SoundCloud / 🔗 Direct Audio)
     * - Thumbnail on the right
     * - Consistent Brand Accent Color (#FF69B4 or Guild Branding)
     * - Clean Footer with Timestamp
     */
    async createNowPlayingEmbed(player, track, guildId) {
        if (!track) {
            return MusicEmbedManager.createNoMusicEmbed();
        }

        // 1. Prominent Track Title (Safely truncated and made clickable if URL exists)
        const cleanTitle = (track.title || 'Unknown Title').replace(/[\r\n]+/g, ' ').trim();
        const truncatedTitle = cleanTitle.length > 95 ? cleanTitle.slice(0, 92) + '...' : cleanTitle;
        const safeTitle = truncatedTitle.replace(/\[/g, '(').replace(/\]/g, ')');
        const hasValidUrl = track.url && typeof track.url === 'string' && track.url.startsWith('http');
        const titleDisplay = hasValidUrl ? `[**${safeTitle}**](${track.url})` : `**${safeTitle}**`;

        // 2. Secondary Artist directly underneath
        let rawArtist = track.artist || track.author || track.channelTitle || '';
        if (Array.isArray(track.artists) && track.artists.length > 0) {
            rawArtist = track.artists.join(', ');
        }
        rawArtist = String(rawArtist).replace(/[\r\n]+/g, ' ').trim();

        let artistLine = '';
        if (rawArtist && rawArtist.toLowerCase() !== 'unknown' && rawArtist.toLowerCase() !== 'unknown artist' && rawArtist.toLowerCase() !== cleanTitle.toLowerCase()) {
            const safeArtist = rawArtist.length > 80 ? rawArtist.slice(0, 77) + '...' : rawArtist;
            artistLine = `*${safeArtist}*\n\n`;
        } else {
            artistLine = '\n\n';
        }

        // 3. Normalized Duration (Spec 8)
        const durationSec = Number(track.duration) || 0;
        let durationFormatted = 'Live / Unknown';
        if (track.isLive) {
            durationFormatted = 'Live / Unknown';
        } else if (durationSec > 0) {
            const hours = Math.floor(durationSec / 3600);
            const minutes = Math.floor((durationSec % 3600) / 60);
            const secs = Math.floor(durationSec % 60);
            const pad = (n) => n.toString().padStart(2, '0');
            durationFormatted = hours > 0 ? `${hours}:${pad(minutes)}:${pad(secs)}` : `${minutes}:${pad(secs)}`;
        } else if (track.durationFormatted && typeof track.durationFormatted === 'string' && track.durationFormatted !== '0s') {
            durationFormatted = track.durationFormatted;
        }

        // 4. Requester mention (Spec 9)
        const requesterMention = this.getRequesterMention(track, player);

        // 5. Accurate Playback Source (Spec 10)
        const sourceLine = `> ${MusicEmbedManager.getRealSourceDisplay(track)}`;

        // 5b. Live Progress Bar & Playback Status (Loop / Volume / Filter)
        const Formatters = require('./designSystem/formatters');
        const rawPosMs = Number(
            player?.lavalinkPlayer?.position ??
            player?.lastPlaybackPosition ??
            (player?.startTime && !player?.paused ? (Date.now() - player.startTime) : 0)
        ) || 0;
        const currentSec = Math.max(0, Math.floor(rawPosMs / 1000));
        const progressLine = track.isLive
            ? '🔴 Live Broadcast'
            : Formatters.createProgressBar(currentSec, durationSec);

        const volVal = player?.volume ?? 100;
        const loopVal = player?.loop === 'track' ? 'Track' : (player?.loop === 'queue' ? 'Queue' : 'Off');
        const filterVal = player?.currentFilter ? String(player.currentFilter).toUpperCase() : 'Off';
        const statusLine = `> 🔊 Volume: \`${volVal}%\` • ${appEmojis.loop} Loop: \`${loopVal}\` • 🎛️ Filter: \`${filterVal}\``;

        // Check if paused due to empty voice channel (Spec 30)
        const isEmptyVc = player?.state === 'EMPTY_VC_PAUSED' || player?.pauseReasons?.has('empty_vc') || player?.pauseReasons?.has('alone');

        // Build clean compact description matching target UI (Spec 4, 30, 37)
        let description = `${titleDisplay}\n${artistLine}${progressLine}\n\n> ⏱️ Duration: \`${durationFormatted}\`\n> 👤 Requested by: ${requesterMention}\n${sourceLine}\n${statusLine}`;
        if (isEmptyVc) {
            description = `${titleDisplay}\n${artistLine}> ⚠️ **No listeners in the voice channel.**\n> ⏳ *Waiting for someone to join...*\n\n${progressLine}\n\n> ⏱️ Duration: \`${durationFormatted}\`\n> 👤 Requested by: ${requesterMention}\n${sourceLine}\n${statusLine}`;
        }

        // 6. Consistent Title (Spec 5, 30, 37)
        const musicEmoji = EmojiHelper.getMusicEmoji(player?.guild, this.client);
        let title = player?.paused ? `${appEmojis.pause} PAUSED` : `${musicEmoji} NOW PLAYING`;
        if (isEmptyVc) {
            title = `${appEmojis.pause} Playback Paused`;
        }

        // 7. Branding & Colors (Swarika Royal Violet #7C3AED default with custom server override)
        let embedColor = '#7C3AED';
        let footerText = 'Music • Swarika';
        try {
            const CustomBrandingManager = require('./CustomBrandingManager');
            const brandingMgr = new CustomBrandingManager();
            const gId = guildId || player?.guild?.id;
            const branding = brandingMgr.getBranding(gId);
            if (branding?.active && branding?.embedColor) {
                embedColor = branding.embedColor;
            }
            if (branding?.active && branding?.nickname) {
                footerText = `Music • ${branding.nickname}`;
            }
        } catch (_) {}

        const embed = MusicEmbedManager.createBaseEmbed(embedColor)
            .setTitle(title)
            .setDescription(description)
            .setFooter({ text: footerText })
            .setTimestamp();

        // 8. Song Thumbnail (Spec 11)
        const thumbnail = track.thumbnail || track.resolvedThumbnail || track.artwork || track.cover || null;
        if (thumbnail && typeof thumbnail === 'string' && (thumbnail.startsWith('http://') || thumbnail.startsWith('https://'))) {
            embed.setThumbnail(thumbnail);
        }

        return embed;
    }

    /**
     * Mevcut müzik embed'ini günceller (Stale Message & Race Condition Protected)
     */
    async updateNowPlayingEmbed(player) {
        if (!player.nowPlayingMessage || !player.currentTrack) return;
        if (player._isUpdatingEmbed) return;
        if (player._rateLimitUntil && Date.now() < player._rateLimitUntil) return;
        player._isUpdatingEmbed = true;

        try {
            const screens = require('../ui/screens');
            const v2Payload = screens.createNowPlayingPayload(player, player.currentTrack, { disabled: false });
            await player.nowPlayingMessage.edit(v2Payload);
        } catch (error) {
            if (error.code === 10008 || error.status === 404) {
                // Stale message: deleted or inaccessible
                player.nowPlayingMessage = null;
                this.stopLiveNowPlayingUpdater(player);
            } else if (error.status === 429) {
                const retryMs = Number(error.retryAfter || error.retry_after || 5) * 1000;
                player._rateLimitUntil = Date.now() + Math.max(5000, retryMs);
            } else {
                console.error('Error updating now playing embed:', error.message);
            }
        } finally {
            player._isUpdatingEmbed = false;
        }
    }

    /**
     * Starts an 8-second rate-limit-aware live progress updater for the active Now Playing message.
     */
    startLiveNowPlayingUpdater(player) {
        if (!player) return;
        this.stopLiveNowPlayingUpdater(player);
        player._liveNowPlayingInterval = setInterval(() => {
            if (!player || player._cleanedUp || !player.currentTrack || !player.nowPlayingMessage) {
                this.stopLiveNowPlayingUpdater(player);
                return;
            }
            if (player.paused) return;
            if (player._rateLimitUntil && Date.now() < player._rateLimitUntil) return;
            const stateSig = `${player.currentTrack?.url || player.currentTrack?.title}|${Boolean(player.paused)}|${player.loop}|${Boolean(player.shuffle)}|${Boolean(player.autoplay)}|${player.queue?.length || 0}`;
            if (player._lastUiSig === stateSig) return;
            player._lastUiSig = stateSig;
            this.updateNowPlayingEmbed(player).catch(() => {});
        }, 30000);
        if (player._liveNowPlayingInterval.unref) {
            player._liveNowPlayingInterval.unref();
        }
    }

    /**
     * Stops the live progress updater for a player.
     */
    stopLiveNowPlayingUpdater(player) {
        if (player?._liveNowPlayingInterval) {
            clearInterval(player._liveNowPlayingInterval);
            player._liveNowPlayingInterval = null;
        }
    }

    /**
     * Creates and sends a BRAND-NEW Now Playing embed for a newly started track.
     * Enforces Now Playing History System:
     * 1. Validates real track start and prevents duplicate events.
     * 2. Disables controls on previous player message (leaving it visible in channel history).
     * 3. Sends a brand-new message to player.textChannel with active controls.
     * 4. Updates current player state (currentNowPlayingMessageId, currentNowPlayingChannelId).
     */
    async sendNewNowPlayingEmbed(player, track, isReplay = false) {
        if (!player || !track) return null;

        // Unique track identifier for deduplication
        const trackId = track.canonicalId || track.id || track.url || `${track.title}:${track.addedAt || ''}`;

        // Prevent duplicate player embeds for the exact same track instance
        if (!isReplay && player._lastNowPlayingTrackObj === track && player.nowPlayingMessage) {
            return player.nowPlayingMessage;
        }

        if (player._isSendingNowPlaying) {
            return player.nowPlayingMessage;
        }
        player._isSendingNowPlaying = true;

        try {
            // Build the new Components V2 Now Playing payload
            const screens = require('../ui/screens');
            const v2Payload = screens.createNowPlayingPayload(player, track, { disabled: false });

            // Update card in place on track change; send new message only if none exists or edit fails
            const targetChannel = player.textChannel || player.channel;
            let newMessage = null;

            if (player.nowPlayingMessage && typeof player.nowPlayingMessage.edit === 'function') {
                newMessage = await player.nowPlayingMessage.edit(v2Payload).catch(() => null);
            }

            if (!newMessage && targetChannel && typeof targetChannel.send === 'function') {
                newMessage = await targetChannel.send(v2Payload).catch(() => null);
            }

            if (newMessage) {
                // Step 4: Update player state & mark message as permanent playback history
                newMessage.isPermanent = true;
                newMessage.nowPlaying = true;
                newMessage.isNowPlaying = true;
                newMessage.playbackHistory = true;
                newMessage.isPlaybackHistory = true;
                player.nowPlayingMessage = newMessage;
                player.currentNowPlayingMessageId = newMessage.id;
                player.currentNowPlayingChannelId = newMessage.channelId;
                player.currentTrackId = trackId;
                player._lastNowPlayingTrackId = trackId;
                player._lastNowPlayingTrackObj = track;
                const reqId = track.requestedBy?.id || track.requestedBy?.user?.id || player.requesterId;
                if (reqId) player.requesterId = reqId;

                // Persist state if supported
                if (typeof player.scheduleStatePersist === 'function') {
                    player.scheduleStatePersist('nowplaying_history', 0);
                }
            }

            return newMessage;
        } catch (error) {
            console.error('❌ Failed to send new now playing embed:', error.message || error);
            return null;
        } finally {
            player._isSendingNowPlaying = false;
        }
    }

    /**
     * Şarkı bittiğinde çağrılır
     */
    async handleTrackEnd(player) {
        if (player.queue.length > 0) {
            // Sıradaki şarkıya geç
            const nextTrack = player.queue.shift();
            player.currentTrack = nextTrack;

            await player.play();
            await this.sendNewNowPlayingEmbed(player, nextTrack);
        } else {
            // Tüm şarkılar bitti
            await this.handlePlaybackEnd(player);
        }
    }

    /**
     * Tüm müzikler bittiğinde çağrılır
     */
    async handlePlaybackEnd(player) {
        this.stopLiveNowPlayingUpdater(player);
        const ui = require('../ui/components');
        const endPayload = ui.createStatusContainerPayload({
            state: 'info',
            emoji: ui.uiConfig.emojis.music,
            title: 'Queue ended',
            message: 'There are no more songs in the queue.'
        });

        // Replace Now Playing card in place with "Queue ended" container
        let replaced = false;
        if (player.nowPlayingMessage && typeof player.nowPlayingMessage.edit === 'function') {
            try {
                await player.nowPlayingMessage.edit(endPayload);
                replaced = true;
            } catch (_) {}
        }

        if (!replaced && player.textChannel && typeof player.textChannel.send === 'function') {
            try {
                const endMsg = await player.textChannel.send(endPayload).catch(() => null);
                if (endMsg) {
                    MusicEmbedManager.scheduleMessageDeletion(endMsg, 6000);
                }
            } catch (_) {}
        }

        player.currentTrack = null;
    }

    /**
     * Kontrol butonlarını oluşturur
     */
    async createControlButtons(player, disabled = false) {
        const guildId = player.guild?.id;
        const sessionId = player.sessionId;
        const requesterId = player.requesterId;

        // Previous button
        const hasPrevious = Boolean(player.previousTracks && player.previousTracks.length > 0);
        const previousButton = new ButtonBuilder()
            .setCustomId(`music_previous:${requesterId}:${sessionId}`)
            .setLabel('Previous')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji(appEmojis.asObject('previous'))
            .setDisabled(disabled || !hasPrevious);

        // Pause/Resume button
        const pauseButton = new ButtonBuilder()
            .setCustomId(`music_pause:${requesterId}:${sessionId}`)
            .setLabel(player.paused ? 'Resume' : 'Pause')
            .setStyle(player.paused ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setEmoji(appEmojis.asObject(player.paused ? 'play' : 'pause'))
            .setDisabled(disabled);

        // Skip button
        const skipButton = new ButtonBuilder()
            .setCustomId(`music_skip:${requesterId}:${sessionId}`)
            .setLabel('Skip')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji(appEmojis.asObject('skip'))
            .setDisabled(disabled || (!player.queue || player.queue.length === 0));

        // Stop button
        const stopButton = new ButtonBuilder()
            .setCustomId(`music_stop:${requesterId}:${sessionId}`)
            .setLabel('Stop')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji(appEmojis.asObject('stop'))
            .setDisabled(disabled);

        // Loop button - cycles through off -> track -> queue
        let loopLabel = 'Loop';
        let loopStyle = ButtonStyle.Secondary;
        if (player.loop) {
            loopLabel = 'Loop: ON';
            loopStyle = ButtonStyle.Success;
        }

        const loopButton = new ButtonBuilder()
            .setCustomId(`music_loop:${requesterId}:${sessionId}`)
            .setLabel(loopLabel)
            .setStyle(loopStyle)
            .setEmoji(appEmojis.asObject('loop'))
            .setDisabled(disabled);

        // Queue button
        const queueButton = new ButtonBuilder()
            .setCustomId('queue_view')
            .setLabel('Queue')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('🎵')
            .setDisabled(disabled);

        // Shuffle button
        const hasShuffleQueue = Boolean(player.queue && player.queue.length >= 2);
        const shuffleButton = new ButtonBuilder()
            .setCustomId(`music_shuffle:${requesterId}:${sessionId}`)
            .setLabel('Shuffle')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji(appEmojis.asObject('shuffle'))
            .setDisabled(disabled || !hasShuffleQueue);

        // Volume button
        const volumeButton = new ButtonBuilder()
            .setCustomId(`music_volume:${requesterId}:${sessionId}`)
            .setLabel('Volume')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('🔊')
            .setDisabled(disabled);

        // Like button
        const likeButton = new ButtonBuilder()
            .setCustomId(`music_like:${requesterId}:${sessionId}`)
            .setLabel('Like')
            .setStyle(ButtonStyle.Secondary)
            .setEmoji('♥')
            .setDisabled(disabled);

        // Autoplay button (server/player specific)
        const isAutoplay = Boolean(player.autoplay);
        const autoplayButton = new ButtonBuilder()
            .setCustomId(`music_autoplay:${requesterId}:${sessionId}`)
            .setLabel(isAutoplay ? 'Autoplay: ON' : 'Autoplay')
            .setStyle(isAutoplay ? ButtonStyle.Success : ButtonStyle.Secondary)
            .setEmoji(appEmojis.asObject('autoplay'))
            .setDisabled(disabled);

        // ROW 1: Previous, Pause, Skip, Stop, Loop (5 buttons)
        const row1 = new ActionRowBuilder()
            .addComponents(previousButton, pauseButton, skipButton, stopButton, loopButton);

        // ROW 2: Queue, Shuffle, Volume, Like, Autoplay (5 buttons)
        const row2 = new ActionRowBuilder()
            .addComponents(queueButton, shuffleButton, volumeButton, likeButton, autoplayButton);

        return [row1, row2];
    }

    /**
     * Format seconds into compact string e.g. 3m 29s or 1h 12m 45s or 45s
     */
    formatCompactDuration(seconds) {
        if (!seconds || isNaN(seconds) || seconds <= 0) return '0s';
        const total = Math.floor(seconds);
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const remainingSec = total % 60;

        if (hours > 0) {
            return `${hours}h ${minutes}m ${remainingSec}s`;
        }
        if (minutes > 0) {
            return `${minutes}m ${remainingSec}s`;
        }
        return `${remainingSec}s`;
    }

    /**
     * Kuyruk ekleme mesajı oluşturur
     */
    async createQueueAdditionMessage(tracks, guildId, isPlaylist) {
        if (isPlaylist) {
            return await LanguageManager.getTranslation(guildId, 'musicmanager.playlist_added_to_queue', {
                count: tracks.length
            });
        } else {
            const track = tracks[0];
            const title = track?.title || 'Unknown Track';
            return await LanguageManager.getTranslation(guildId, 'musicmanager.track_added_to_queue', {
                title: title
            });
        }
    }

    /**
     * Format seconds into mm:ss or hh:mm:ss
     */
    formatTime(seconds) {
        if (!seconds || isNaN(seconds) || seconds < 0) return '00:00';
        const totalSeconds = Math.floor(seconds);
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const remainingSeconds = totalSeconds % 60;
        const pad = (n) => n.toString().padStart(2, '0');
        if (hours > 0) {
            return `${pad(hours)}:${pad(minutes)}:${pad(remainingSeconds)}`;
        }
        return `${pad(minutes)}:${pad(remainingSeconds)}`;
    }

    /**
     * Formats duration (e.g. 03:42)
     */
    formatDuration(seconds) {
        return this.formatTime(seconds);
    }

    /**
     * Creates a clean progress indicator bar: e.g. 01:24 ━━━━━━━━━━━ 03:42
     */
    createProgressBar(currentSeconds, totalSeconds) {
        if (!totalSeconds || totalSeconds <= 0) return null;
        const current = Math.min(totalSeconds, Math.max(0, currentSeconds));
        const progress = current / totalSeconds;
        const totalBars = 11;
        const filledBars = Math.min(totalBars, Math.max(0, Math.round(progress * totalBars)));
        const emptyBars = Math.max(0, totalBars - filledBars);

        let bar;
        if (filledBars === 0) {
            bar = '🔘' + '━'.repeat(totalBars - 1);
        } else if (filledBars >= totalBars) {
            bar = '━'.repeat(totalBars - 1) + '🔘';
        } else {
            bar = '━'.repeat(filledBars - 1) + '🔘' + '━'.repeat(emptyBars);
        }

        return `${this.formatTime(current)} ${bar} ${this.formatTime(totalSeconds)}`;
    }

    /**
     * Get requester mention: <@userId> or Unknown
     */
    getRequesterMention(track, player) {
        const id = track?.requestedBy?.id ||
                   track?.requestedBy?.user?.id ||
                   (typeof track?.requestedBy === 'string' ? track.requestedBy : null) ||
                   track?.requester?.id ||
                   track?.requester?.user?.id ||
                   (typeof track?.requester === 'string' ? track.requester : null) ||
                   track?.requesterId ||
                   player?.requesterId;
        if (id) return `<@${id}>`;
        if (track?.requestedBy?.username) return `@${track.requestedBy.username}`;
        if (track?.requester?.username) return `@${track.requester.username}`;
        return 'Unknown';
    }

    /**
     * Get requester display tag for footer
     */
    getRequesterTag(track, player) {
        const user = track?.requestedBy?.user || (track?.requestedBy?.username ? track.requestedBy : null);
        if (user?.username) return user.username;
        if (track?.requestedBy?.displayName) return track.requestedBy.displayName;
        const id = track?.requestedBy?.id || track?.requesterId || player?.requesterId;
        if (id) return `<@${id}>`;
        return 'Unknown';
    }

    /**
     * Platform display name with curated emoji
     */
    getPlatformDisplay(platform) {
        const p = (platform || '').toLowerCase();
        switch (p) {
            case 'youtube':
                return '🔴 YouTube';
            case 'spotify':
                return '🟢 Spotify';
            case 'soundcloud':
                return '🟠 SoundCloud';
            case 'direct':
                return '🔗 Direct';
            default:
                return '🔴 YouTube';
        }
    }

    /**
     * Platform emoji'si
     */
    getPlatformEmoji(platform) {
        const emojis = {
            youtube: '🔴',
            spotify: '🟢',
            soundcloud: '🟠',
            direct: '🔗'
        };
        return emojis[platform] || EmojiHelper.getMusicEmoji();
    }
}

module.exports = MusicEmbedManager;
