const { SlashCommandBuilder } = require('discord.js');
const MusicEmbedManager = require('../src/MusicEmbedManager');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('checkqueue')
        .setDescription('Checks every queued song for a valid playable source asynchronously'),

    async execute(interaction, client) {
        try {
            const ui = require('../ui/components');
            const guild = interaction.guild;
            if (!guild) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Server Only',
                    message: 'This command can only be used in a server.',
                    ephemeral: true
                }));
            }

            const player = client.players?.get(guild.id);
            if (!player || (!player.currentTrack && (!player.queue || player.queue.length === 0))) {
                return await interaction.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.queue,
                    title: 'Queue Empty',
                    message: 'There are no tracks in the queue.',
                    ephemeral: true
                }));
            }

            await interaction.deferReply();

            const YouTube = require('../src/YouTube');
            const LavalinkManager = require('../src/LavalinkManager');
            const SearchService = require('../src/services/SearchService');
            const Spotify = require('../src/Spotify');

            const tracksToCheck = [...(player.queue || [])];
            const total = tracksToCheck.length;

            let playableCount = 0;
            let reResolvedCount = 0;
            let unavailableCount = 0;
            const unavailableTracks = [];

            const validateItem = async (track) => {
                const title = track.title || 'Unknown Title';
                const artist = track.artist || track.author || '';

                // Check if track already has a valid YouTube or direct playable URL
                let isValid = false;
                if (track.url && (track.url.includes('youtube.com') || track.url.includes('youtu.be'))) {
                    try {
                        if (LavalinkManager.isNodeReady()) {
                            const res = await LavalinkManager.resolve(track.url);
                            if (res && res.data && (res.loadType === 'track' || res.data?.encoded || (Array.isArray(res.data) && res.data.length > 0))) {
                                isValid = true;
                            }
                        } else {
                            const info = await YouTube.getVideoDetails(track.url);
                            if (info && info.title) {
                                isValid = true;
                            }
                        }
                    } catch (_) {
                        isValid = false;
                    }
                } else if (track.url && !track.url.includes('spotify.com')) {
                    isValid = true;
                }

                if (isValid) {
                    playableCount++;
                    return;
                }

                // Invalid or unresolved: Step 1 - Try YouTube again
                try {
                    const query = artist ? `"${title}" "${artist}"` : title;
                    let candidates = [];
                    if (LavalinkManager.isNodeReady()) {
                        candidates = await SearchService.searchLavalink(query, 'ytsearch', 3);
                    }
                    if (!candidates || candidates.length === 0) {
                        const legacy = await YouTube.search(`${title} ${artist}`.trim(), 3, guild.id);
                        candidates = (legacy || []).map(r => SearchService.normalizeLegacyTrack(r));
                    }

                    if (Array.isArray(candidates) && candidates.length > 0) {
                        const ranked = SearchService.rankYouTubeCandidates(candidates, `${title} ${artist}`);
                        const best = ranked[0] || candidates[0];
                        if (best && best.url) {
                            track.url = best.url;
                            track.source = 'spotify-resolved';
                            track.platform = 'youtube';
                            track.playbackSource = 'youtube';
                            if (best.duration && !track.duration) track.duration = best.duration;
                            if (best.thumbnail && !track.thumbnail) track.thumbnail = best.thumbnail;
                            reResolvedCount++;
                            return;
                        }
                    }
                } catch (_) {}

                // Step 2 & 3: If YouTube fails, use Spotify metadata then search YouTube again
                try {
                    if (track.spotifyUrl || (track.url && track.url.includes('spotify.com'))) {
                        const spotifyMeta = await Spotify.getTrack(track.spotifyUrl || track.url);
                        if (spotifyMeta && spotifyMeta.title) {
                            const sq = `${spotifyMeta.title} ${spotifyMeta.artist || ''}`.trim();
                            let ytRes = [];
                            if (LavalinkManager.isNodeReady()) {
                                ytRes = await SearchService.searchLavalink(sq, 'ytsearch', 3);
                            }
                            if (!ytRes || ytRes.length === 0) {
                                const leg = await YouTube.search(sq, 3, guild.id);
                                ytRes = (leg || []).map(r => SearchService.normalizeLegacyTrack(r));
                            }
                            if (Array.isArray(ytRes) && ytRes.length > 0) {
                                const ranked = SearchService.rankYouTubeCandidates(ytRes, sq);
                                const best = ranked[0] || ytRes[0];
                                if (best && best.url) {
                                    track.url = best.url;
                                    track.title = spotifyMeta.title;
                                    track.artist = spotifyMeta.artist;
                                    track.source = 'spotify-resolved';
                                    track.platform = 'youtube';
                                    track.playbackSource = 'youtube';
                                    reResolvedCount++;
                                    return;
                                }
                            }
                        }
                    }
                } catch (_) {}

                // Step 5: Mark unavailable
                unavailableCount++;
                unavailableTracks.push({ title, artist });
            };

            // Bounded concurrency pool (Spec 24: 3-5 concurrent)
            const concurrency = 4;
            for (let i = 0; i < tracksToCheck.length; i += concurrency) {
                const batch = tracksToCheck.slice(i, i + concurrency);
                await Promise.all(batch.map(t => validateItem(t)));
            }

            let reportDesc = `Total: ${total}\n✅ Playable: ${playableCount}\n⚠️ Re-resolved: ${reResolvedCount}\n❌ Unavailable: ${unavailableCount}`;
            if (unavailableTracks.length > 0) {
                reportDesc += '\n\n**Unavailable:**\n' + unavailableTracks.slice(0, 10).map((t, idx) => `${idx + 1}. ${t.title} - ${t.artist || 'Unknown'}`).join('\n');
                if (unavailableTracks.length > 10) {
                    reportDesc += `\n*... and ${unavailableTracks.length - 10} more*`;
                }
            }

            await interaction.editReply(ui.createStatusContainerPayload({
                state: unavailableCount > 0 ? 'warning' : 'success',
                emoji: ui.uiConfig.emojis.queue,
                title: 'Queue Validation Complete',
                message: `**Total:** ${total} • **Playable:** ${playableCount} • **Re-resolved:** ${reResolvedCount} • **Unavailable:** ${unavailableCount}`
            }));

        } catch (error) {
            console.error('Error in /checkqueue:', error);
            const ui = require('../ui/components');
            const errPayload = ui.createStatusContainerPayload({
                state: 'error',
                title: 'Queue Check Error',
                message: 'An error occurred while checking the queue.',
                ephemeral: !interaction.deferred
            });
            if (interaction.deferred) {
                await interaction.editReply(errPayload);
            } else {
                await interaction.reply(errPayload);
            }
        }
    }
};
