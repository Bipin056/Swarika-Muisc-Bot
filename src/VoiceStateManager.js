/**
 * Swarika Music Bot — Voice State Manager
 * Centralized, idempotent voice-state lifecycle manager.
 * 
 * Responsibilities:
 * 1. Single authoritative listener for Discord VoiceStateUpdate events.
 * 2. Strict channel membership transition detection (filters out mute/deafen/stream/camera changes).
 * 3. Never disconnect or pause merely because the /play requester left the channel.
 * 4. Maintain playback as long as at least ONE eligible human listener is in the channel.
 * 5. Ignore the bot itself, other bots, and automated accounts.
 * 6. Dual-source listener counting (channel.members + guild.voiceStates.cache).
 * 7. Enforces exact Empty-Channel Policy:
 *    - 24/7 OFF: 5-10s grace period -> disconnect, stop audio, preserve queue.
 *    - 24/7 ON: 5-10s grace period -> pause, freeze queue/autoplay, keep connection.
 * 8. Stale timer cancellation on join, track start, or new session.
 * 9. Explicit state tracking (PLAYING, USER_PAUSED, EMPTY_VC_PAUSED, STOPPED_BY_USER, etc.).
 */

const chalk = require('chalk');

class VoiceStateManager {
    /**
     * Counts eligible human listeners in the specified voice channel.
     * Evaluates both guild.voiceStates.cache and channel.members to prevent
     * dropping un-cached member objects.
     * 
     * @param {object} guild - Discord.js Guild
     * @param {string} channelId - Voice channel ID
     * @param {object} [channelObj] - Optional channel instance
     * @returns {number}
     */
    static getHumanListenerCount(guild, channelId, channelObj = null) {
        if (!guild || !channelId) return 0;

        try {
            const botMember = guild.members?.me;
            const botId = botMember?.id || guild.client?.user?.id;
            const channel = channelObj || guild.channels?.cache?.get(channelId);

            const humanUserIds = new Set();

            // 1. Authoritative source: guild.voiceStates.cache
            if (guild.voiceStates?.cache) {
                for (const [userId, state] of guild.voiceStates.cache) {
                    if (state.channelId !== channelId) continue;
                    if (botId && String(userId) === String(botId)) continue;

                    const member = state.member || guild.members?.cache?.get(userId);
                    const user = member?.user || guild.client?.users?.cache?.get(userId);

                    if (user?.bot || member?.user?.bot || member?.bot) {
                        continue;
                    }

                    humanUserIds.add(String(userId));
                }
            }

            // 2. Channel members collection/map
            if (channel?.members) {
                const membersList = channel.members.values
                    ? Array.from(channel.members.values())
                    : (Array.isArray(channel.members) ? channel.members : []);

                for (const member of membersList) {
                    const memberId = member?.id || member?.user?.id;
                    if (!memberId) continue;
                    if (botId && String(memberId) === String(botId)) continue;
                    if (member?.user?.bot || member?.bot) continue;

                    humanUserIds.add(String(memberId));
                }
            }

            return humanUserIds.size;
        } catch (error) {
            console.error(`[VOICE-STATE] Guild ${guild?.id}: Error counting human listeners:`, error);
            return 0;
        }
    }

    /**
     * Main dispatch method for VoiceStateUpdate events.
     * 
     * @param {object} oldState - Discord.js VoiceState
     * @param {object} newState - Discord.js VoiceState
     * @param {object} client - Discord.js Client
     */
    static async handleVoiceStateUpdate(oldState, newState, client) {
        const guild = oldState?.guild || newState?.guild;
        if (!guild) return;

        const player = client.players?.get(guild.id);
        if (!player) return;

        const botMember = guild.members?.me;
        const botId = botMember?.id ?? client.user?.id;
        const involvesBot = oldState.id === botId || newState.id === botId;
        const membershipChanged = oldState.channelId !== newState.channelId;

        // 1. Filter out unrelated user voice-state changes (mute, deafen, streaming, camera)
        if (!membershipChanged && !involvesBot) {
            return;
        }

        // 2. Handle Bot-specific voice-state changes
        if (involvesBot) {
            const oldChannelId = oldState.channelId;
            const newChannelId = newState.channelId;

            // Bot was disconnected from voice
            if (oldChannelId && !newChannelId) {
                console.log(`[VOICE] Guild ${guild.id}: Bot disconnected from voice channel`);
                try {
                    const embedManager = client.musicEmbedManager || global.clients?.musicEmbedManager;
                    player.pendingEndReason = 'forced-disconnect';
                    player.queue = [];
                    player.currentTrack = null;

                    if (embedManager) {
                        await embedManager.handlePlaybackEnd(player).catch(() => {});
                    } else if (typeof player.showQueueCompleted === 'function') {
                        await player.showQueueCompleted().catch(() => {});
                    }
                } catch (error) {
                    console.error('[VOICE] Error updating UI after disconnect:', error);
                } finally {
                    player.cleanup();
                    if (client.players.get(guild.id) === player) client.players.delete(guild.id);
                }
                return;
            }

            // Bot was moved to a different voice channel
            if (newChannelId && oldChannelId !== newChannelId) {
                console.log(`[VOICE] Guild ${guild.id}: Bot moved to new voice channel ${newChannelId}`);
                if (newState.channel) {
                    await player.moveToChannel(newState.channel).catch(() => {});
                    player.clearInactivityTimer(false);
                    if (client.musicEmbedManager) {
                        await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => {});
                    }
                }

                // Check listeners in the new channel
                const humansInNewChannel = this.getHumanListenerCount(guild, newChannelId, newState.channel);
                if (humansInNewChannel === 0) {
                    player.handleEmptyVC('bot_moved_empty_vc');
                } else {
                    player.handleHumanListenerReturned();
                }
                return;
            }

            // Bot was server muted or unmuted
            const wasMuted = oldState.serverMute || oldState.serverDeaf || oldState.suppress;
            const isMuted = newState.serverMute || newState.serverDeaf || newState.suppress;

            if (!wasMuted && isMuted) {
                const paused = player.pauseFor('mute');
                if (paused && client.musicEmbedManager) {
                    await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => {});
                }
            } else if (wasMuted && !isMuted) {
                const resumed = player.resumeFor('mute');
                if (client.musicEmbedManager && (resumed || !player.pauseReasons.has('mute'))) {
                    await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => {});
                }
            }
            return;
        }

        // 3. User channel transitions relative to the bot's current voice channel
        const currentBotChannelId = player.voiceChannel?.id || botMember?.voice?.channelId;
        if (!currentBotChannelId) return;

        const userLeftBotChannel = oldState.channelId === currentBotChannelId && newState.channelId !== currentBotChannelId;
        const userJoinedBotChannel = oldState.channelId !== currentBotChannelId && newState.channelId === currentBotChannelId;

        // If the user's move was completely unrelated to the bot's channel, ignore
        if (!userLeftBotChannel && !userJoinedBotChannel) {
            return;
        }

        // Verify that the bot's voice channel still exists
        let channel = guild.channels?.cache?.get(currentBotChannelId);
        if (!channel && guild.channels?.fetch) {
            try {
                channel = await guild.channels.fetch(currentBotChannelId);
            } catch (error) {
                console.warn('[VOICE] Channel lookup failed; preserving session', { guildId: guild.id, code: error.code });
                return;
            }
        }

        if (client.players.get(guild.id) !== player) return;

        if (!channel) {
            // Channel was legitimately deleted
            console.log(`[VOICE] Guild ${guild.id}: voice channel deleted, safely cleaning up`);
            player.cleanup();
            client.players.delete(guild.id);
            return;
        }

        // Calculate current human listeners in the bot's channel
        const humanCount = this.getHumanListenerCount(guild, currentBotChannelId, channel);

        if (userLeftBotChannel) {
            if (humanCount === 0) {
                // The last human listener left: initiate graceful empty-VC handling
                player.handleEmptyVC('voice_state_update');
            } else {
                // Requester or another user left, but at least 1 human remains: NEVER disconnect or pause!
                console.log(`[VOICE] Guild ${guild.id}: User left, ${humanCount} human listener(s) remain — playback continues`);
                // Ensure any pending empty-VC timer is cancelled if humans are present
                if (player.emptyVcTimer) {
                    player.handleHumanListenerReturned();
                }
            }
        } else if (userJoinedBotChannel) {
            if (humanCount > 0) {
                // A human joined/returned to the channel
                player.handleHumanListenerReturned();
            }
        }
    }
}

module.exports = VoiceStateManager;
