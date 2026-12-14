const playbackMetrics = require('./services/PlaybackMetrics');
const {
    AudioPlayerStatus,
    createAudioPlayer,
    createAudioResource,
    VoiceConnectionStatus,
    joinVoiceChannel,
    entersState,
    StreamType
} = require('@discordjs/voice');
const { EmbedBuilder } = require('discord.js');
const config = require('../config');
const YouTube = require('./YouTube');
const Spotify = require('./Spotify');
const SoundCloud = require('./SoundCloud');
const DirectLink = require('./DirectLink');
const LanguageManager = require('./LanguageManager');
const ErrorHandler = require('./ErrorHandler');
const PlayerStateManager = require('./PlayerStateManager');
const SearchCache = require('./SearchCache');
const prism = require('prism-media');
const ffmpegPath = require('ffmpeg-static');
const { promisify } = require('util');
const chalk = require('chalk');
const { pipeline, Readable } = require('stream');
const pipelineAsync = promisify(pipeline);
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const crypto = require('crypto');

// Cache directory for downloaded audio files
const CACHE_DIR = path.join(__dirname, '..', 'audio_cache');

// Ensure cache directory exists
if (!fsSync.existsSync(CACHE_DIR)) {
    fsSync.mkdirSync(CACHE_DIR, { recursive: true });
}

let cachedFetch;
async function ensureFetch() {
    if (cachedFetch) return cachedFetch;
    if (typeof global.fetch === 'function') {
        cachedFetch = global.fetch.bind(global);
    } else {
        const mod = await import('node-fetch');
        cachedFetch = mod.default;
    }
    return cachedFetch;
}

/**
 * Explicit Player States (Spec 12 & State Machine Architecture)
 */
const PlayerState = Object.freeze({
    IDLE: 'IDLE',
    SEARCHING: 'SEARCHING',
    RESOLVING: 'RESOLVING',
    CONNECTING: 'CONNECTING',
    READY: 'READY',
    LOADING_TRACK: 'LOADING_TRACK',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    USER_PAUSED: 'USER_PAUSED',
    EMPTY_VC_PAUSED: 'EMPTY_VC_PAUSED',
    STOPPED_BY_USER: 'STOPPED_BY_USER',
    RECOVERING: 'RECOVERING',
    RECONNECTING: 'RECONNECTING',
    TRANSITIONING: 'TRANSITIONING',
    STOPPING: 'STOPPING',
    DESTROYED: 'DESTROYED',
    DISCONNECTED: 'DISCONNECTED'
});

const diagnostics = require('./PlaybackDiagnostics');

class MusicPlayer {
    static idleTimers = new Map(); // guildId -> timer (guarantees exactly ONE timer per guild across the process)

    constructor(guild, textChannel, voiceChannel) {
        this.guild = guild;
        this.textChannel = textChannel;
        this.voiceChannel = voiceChannel;

        // Session generation token to prevent stale timer / reconnect race conditions
        this.sessionGeneration = 1;
        this.pendingPlayCount = 0;
        this._cleanedUp = false;

        // Audio player setup
        this.audioPlayer = createAudioPlayer();
        this.connection = null;
        this.resource = null;
        this.lavalinkPlayer = null;
        this.backend = 'legacy';

        // Queue management
        this.queue = [];
        this.currentTrack = null;
        this.previousTracks = [];

        // Player settings
        const GuildSettingsManager = require('./GuildSettingsManager');
        this.volume = GuildSettingsManager.getDefaultVolume(guild?.id);
        const defaultLoop = GuildSettingsManager.getDefaultLoop(guild?.id);
        this.loop = defaultLoop === 'off' ? false : defaultLoop; // false, 'track', 'queue'
        this.shuffle = false;
        this.autoplay = GuildSettingsManager.getDefaultAutoplay(guild?.id); // false, true, or context mode
        this.recentAutoplayTracks = []; // Tracks recent autoplay URLs/IDs to prevent repetition
        this.paused = false;

        // Timestamps
        this.startTime = null;
        this.pausedTime = 0;

        // Filters
        this.currentFilter = null;

        // UI Management
        this.nowPlayingMessage = null;
        this.currentNowPlayingMessageId = null;
        this.currentNowPlayingChannelId = null;
        this._lastNowPlayingTrackId = null;
        this._isSendingNowPlaying = false;
        this.requesterId = null;
        this.lastVoiceStatus = null;

        // Autoplay 3.0: In-memory session tracking & initiator
        const UserProfileManager = require('./UserProfileManager');
        this.sessionProfile = UserProfileManager.createSessionProfile();
        this.sessionUserId = null;

        // Session management - unique ID to prevent old button interactions
        this.sessionId = Date.now().toString(36) + Math.random().toString(36).substr(2);

        this.preloadDepth = Math.min(5, Math.max(1, Number.parseInt(process.env.PRELOAD_DEPTH ?? '2', 10) || 2));
        this.queueGeneration = 0;
        this.nodePreparations = new WeakMap();
        this.preloadedStreams = new Map(); // trackUrl -> streamInfo
        this.preloadingQueue = []; // URLs being preloaded

        // Voice connection recovery system
        this.isRecovering = false;
        this.maxRecoveryAttempts = 5;
        this.recoveryAttempts = 0;
        this.recoveryInterval = null;
        this.connectionHealthCheck = null;

        // Playback lifecycle state
        this.trackTimer = null;
        this.isTransitioning = false;
        this.pendingEndReason = null;
        this.currentTrackRetries = 0;
        this.skipRequested = false;
        this.stopRequested = false;
        this.expectedTrackEndTs = null;
        this.currentTrackCache = null;
        this.activeStreamInfo = null;
        this.lastPlaybackPosition = 0;
        this.currentTrackStartOffsetMs = 0;

        // Persistence management
        this.stateSyncInterval = null;
        this.stateSyncIntervalMs = 5000;
        this.stateSaveTimeout = null;

        // Pause management
        this.pauseReasons = new Set();

        // Voice Channel Listener Safety System (Spec 1, 3, 11, 12)
        this.state = PlayerState.IDLE;
        this.EMPTY_VC_GRACE_PERIOD = Number(config.emptyVcGracePeriod) || 7000; // 7 seconds default (Spec 3)
        this.emptyVcTimer = null;
        this.periodicSafetyInterval = null;

        // Free Server 3-Minute VC Idle Timeout (Configurable via FREE_VC_IDLE_TIMEOUT, default: 180s)
        this.inactivityTimer = null;
        this.inactivityTimeoutMs = 2 * 60 * 1000;
        this.FREE_VC_IDLE_TIMEOUT = Number(config.freeVcIdleTimeout) || 180000;
        this.idleDisconnectTimer = null;
        this.isProcessingPlaylist = false;

        // Local file caching
        this.currentDownloadedFile = null; // Path to currently playing downloaded file
        this.downloadedFiles = new Set(); // Track all downloaded files for cleanup
        this.downloadingFiles = new Set(); // Track files currently being downloaded to prevent duplicates

        // Events setup
        this.setupEvents();
    }

    get playerState() {
        return this.state;
    }

    set playerState(newState) {
        this.setPlayerState(newState, 'property_setter');
    }

    /**
     * Validates and transitions player state according to the playback state machine.
     * Prevents invalid transitions such as playing from DESTROYED or destroying while play is pending.
     * @param {string} newState
     * @param {string} [reason='']
     * @returns {boolean} Whether state was successfully transitioned
     */
    setPlayerState(newState, reason = '') {
        const oldState = this.state;
        if (oldState === newState) return true;

        // Disallow transitioning from DESTROYED or DISCONNECTED without establishing a new session
        if ((oldState === PlayerState.DESTROYED || oldState === PlayerState.DISCONNECTED) && newState !== PlayerState.IDLE && newState !== PlayerState.CONNECTING) {
            console.warn(`[PlayerState] Blocked invalid transition from ${oldState} to ${newState} (Guild: ${this.guild?.id})`);
            return false;
        }

        // Protect active play requests from premature destruction (unless explicit shutdown/destroy)
        if (newState === PlayerState.DESTROYED && this.pendingPlayCount > 0 && !reason?.includes('shutdown') && !reason?.includes('destroy') && !reason?.includes('stop')) {
            console.warn(`[PlayerState] Play request pending (${this.pendingPlayCount}); deferring destruction (Guild: ${this.guild?.id})`);
            return false;
        }

        this.state = newState;
        try {
            diagnostics.log(`STATE_TRANSITION`, {
                guildId: this.guild?.id,
                sessionId: this.sessionId,
                sessionGeneration: this.sessionGeneration,
                backend: this.backend,
                playerState: newState,
                details: { from: oldState, to: newState, reason }
            });
        } catch (_) {}

        return true;
    }

    /**
     * Calculates the number of real human listeners in the bot's current voice channel.
     * Excludes the bot itself, other bots, and automated accounts.
     * Always evaluates the bot's CURRENT voice channel. (Spec 1, 8, 9, 10)
     * @returns {number}
     */
    getHumanListenerCount() {
        try {
            const VoiceStateManager = require('./VoiceStateManager');
            const botMember = this.guild?.members?.me;
            const channelId = this.voiceChannel?.id || botMember?.voice?.channelId;
            if (!channelId) return 0;

            const channel = this.guild?.channels?.cache?.get(channelId) || this.voiceChannel;
            return VoiceStateManager.getHumanListenerCount(this.guild, channelId, channel);
        } catch (error) {
            console.error(`[VOICE] Guild ${this.guild?.id}: Error counting human listeners:`, error);
            return 0; // Fail safe (Spec 39)
        }
    }

    /**
     * Handles empty voice channel detection (0 human listeners).
     * Enforces Level 1 and Level 2 Voice Safety (Spec 2, 3, 4, 33).
     * @param {string} triggerReason
     */
    handleEmptyVC(triggerReason = 'voice_update') {
        const guildId = this.guild?.id || 'unknown';
        const sessionId = this.sessionId;
        const sessionGen = this.sessionGeneration;
        const isCurrentSession = () => this.sessionId === sessionId &&
            this.sessionGeneration === sessionGen &&
            this.state !== PlayerState.DISCONNECTED &&
            this.state !== PlayerState.DESTROYED &&
            (!this.guild?.client?.players?.has(guildId) || this.guild.client.players.get(guildId) === this);

        // Safety: Do not schedule empty-VC disconnect if a play request or track load is actively in flight
        if (this.pendingPlayCount > 0 ||
            this.state === PlayerState.LOADING_TRACK ||
            this.state === PlayerState.CONNECTING ||
            this.state === PlayerState.RESOLVING ||
            this.state === PlayerState.SEARCHING) {
            return;
        }

        console.log(`[VOICE] Guild ${guildId}: human listeners = 0`);

        // If grace timer already running, do not duplicate (Spec 11, 37)
        if (this.emptyVcTimer) {
            return;
        }

        console.log(`[VOICE] Guild ${guildId}: empty-VC grace timer started`);
        try {
            diagnostics.log('AUTOLEAVE_TIMER_SCHEDULED', {
                guildId,
                sessionId,
                sessionGeneration: sessionGen,
                playerState: this.state,
                details: { triggerReason, type: 'empty_vc', graceMs: this.EMPTY_VC_GRACE_PERIOD || 7000 }
            });
        } catch (_) {}

        this.emptyVcTimer = setTimeout(async () => {
            this.emptyVcTimer = null;
            if (!isCurrentSession()) return;

            // Prevent race: Re-check if a play request or track load began while timer was running
            if (this.pendingPlayCount > 0 ||
                this.state === PlayerState.LOADING_TRACK ||
                this.state === PlayerState.CONNECTING ||
                this.state === PlayerState.PLAYING) {
                return;
            }

            // Re-check human listeners upon timer expiration
            const currentListeners = this.getHumanListenerCount();
            if (currentListeners > 0) {
                console.log(`[VOICE] Guild ${guildId}: listener returned before grace expired`);
                this.handleHumanListenerReturned();
                return;
            }

            console.log(`[VOICE] Guild ${guildId}: empty VC confirmed`);

            try {
                diagnostics.log('AUTOLEAVE_EXECUTED', {
                    guildId,
                    sessionId,
                    sessionGeneration: sessionGen,
                    playerState: this.state,
                    details: { reason: 'empty_vc_confirmed' }
                });
            } catch (_) {}

            // Pause playback, freeze queue, stop autoplay (Spec 2, 4, 5, 17)
            this.setPlayerState(PlayerState.EMPTY_VC_PAUSED, 'empty_vc_confirmed');
            this.pauseFor('empty_vc');
            this.pauseFor('alone');

            console.log(`[PLAYER] Guild ${guildId}: playback paused — no human listeners`);
            console.log(`[PLAYER] Guild ${guildId}: queue frozen`);

            // Update Now Playing embed if active (Spec 30)
            const embedManager = global.clients?.musicEmbedManager || this.guild?.client?.musicEmbedManager;
            if (embedManager && this.currentTrack) {
                await embedManager.updateNowPlayingEmbed(this).catch(() => {});
            }

            // Discord edits yield to joins, stops, and replacement sessions.
            if (!isCurrentSession() || this.state === PlayerState.STOPPED_BY_USER) return;
            if (this.getHumanListenerCount() > 0) {
                await this.handleHumanListenerReturned();
                return;
            }

            // Check 24/7 Mode (Spec 4)
            if (this.is247Enabled()) {
                console.log(`[VOICE] Guild ${guildId}: keeping connection — 24/7 enabled`);
                this.setVoiceChannelStatus('24/7 Music (Waiting for listeners)');
            } else {
                console.log(`[VOICE] Guild ${guildId}: disconnecting — 24/7 disabled`);
                this.setVoiceChannelStatus('');
                this.cleanup();
                const client = this.guild?.client;
                if (client?.players?.get(guildId) === this) {
                    client.players.delete(guildId);
                }
            }
        }, Number.isFinite(this.EMPTY_VC_GRACE_PERIOD) ? this.EMPTY_VC_GRACE_PERIOD : 7000);
    }

    /**
     * Handles human listener returning to the bot's voice channel (Spec 16, 33).
     */
    async handleHumanListenerReturned() {
        const guildId = this.guild?.id || 'unknown';

        // Cancel grace timer if running (Spec 11)
        if (this.emptyVcTimer) {
            clearTimeout(this.emptyVcTimer);
            this.emptyVcTimer = null;
            try {
                diagnostics.log('AUTOLEAVE_TIMER_CANCELLED', {
                    guildId,
                    sessionId: this.sessionId,
                    sessionGeneration: this.sessionGeneration,
                    details: { reason: 'human_returned' }
                });
            } catch (_) {}
        }

        // Clear alone/empty_vc pause flags
        this.pauseReasons.delete('empty_vc');
        this.pauseReasons.delete('alone');

        // Check explicit player states (Spec 13, 14, 15, 16)
        if (this.state === PlayerState.USER_PAUSED || this.pauseReasons.has('manual') || this.pauseReasons.has('user')) {
            this.state = PlayerState.USER_PAUSED;
            console.log(`[VOICE] Guild ${guildId}: listener returned but user paused, remaining paused`);
            return;
        }

        if (this.state === PlayerState.STOPPED_BY_USER) {
            console.log(`[VOICE] Guild ${guildId}: listener returned but stopped by user, remaining stopped`);
            return;
        }

        if (this.state === PlayerState.DISCONNECTED) {
            console.log(`[VOICE] Guild ${guildId}: listener returned but disconnected, not auto-reconnecting`);
            return;
        }

        if (this.state === PlayerState.EMPTY_VC_PAUSED) {
            console.log(`[VOICE] Guild ${guildId}: listener returned`);
            console.log(`[PLAYER] Guild ${guildId}: resuming EMPTY_VC_PAUSED session`);

            this.resumeFor('empty_vc');

            // If we have a current track that was paused, update Now Playing embed
            const embedManager = global.clients?.musicEmbedManager || this.guild?.client?.musicEmbedManager;
            if (embedManager && this.currentTrack) {
                await embedManager.updateNowPlayingEmbed(this).catch(() => {});
            }
        }
    }

    startPeriodicSafetyCheck() {
        if (this.periodicSafetyInterval) return;
        this.periodicSafetyInterval = setInterval(() => {
            try {
                if (this.state === PlayerState.PLAYING || (this.currentTrack && !this.paused)) {
                    const humans = this.getHumanListenerCount();
                    if (humans === 0) {
                        this.handleEmptyVC('periodic_safety_check');
                    }
                }
            } catch (_) {}
        }, 15000);
    }

    stopPeriodicSafetyCheck() {
        if (this.periodicSafetyInterval) {
            clearInterval(this.periodicSafetyInterval);
            this.periodicSafetyInterval = null;
        }
    }

    /**
     * Check if 24/7 mode is active for this guild
     * @returns {boolean}
     */
    is247Enabled() {
        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager.is247Enabled(this.guild?.id)) {
                return true;
            }
            const DJManager = require('./DJManager');
            return DJManager.is247Enabled(this.guild?.id);
        } catch (_) {
            return Boolean(config.twentyFourSeven);
        }
    }

    /**
     * Update Discord Voice Channel status (fire-and-forget, non-blocking)
     * Formats:
     * - YouTube: <:YouTube:1555834446861570068>・<Song Title>
     * - Spotify: <:spotify_lightsoutop:1425487707638857880>・<Song Title>
     * - Fallback: 🎵・<Song Title>
     * @param {object|string} [statusInput]
     */
    async setVoiceChannelStatus(statusInput = '') {
        try {
            const vcStatus = require('../utils/vcStatus');
            const channel = this.voiceChannel || this.guild?.channels?.cache?.get(this.voiceChannel?.id);
            const client = this.guild?.client || channel?.client;
            const guildId = this.guild?.id;
            if (!guildId) return;

            if (statusInput === '' || statusInput === null) {
                this.lastVoiceStatus = '';
                await vcStatus.clearVcStatus(guildId, client, channel?.id);
                return;
            }

            const trackObj = typeof statusInput === 'object'
                ? statusInput
                : (this.currentTrack && (statusInput === this.currentTrack.title || statusInput === this.currentTrack.name)
                    ? this.currentTrack
                    : statusInput);

            await vcStatus.setVcStatus(guildId, trackObj, client, channel?.id);
        } catch (_) {
            // Status updates must never crash or block playback
        }
    }

    recordEngineStart() {
        const trace = this.engineTrace;
        if (!trace || trace.track !== this.currentTrack) return;
        this.engineTrace = null;
        const now = performance.now();
        playbackMetrics.record('engineStartup', trace.id, now - trace.start);
        if (trace.commandStart !== undefined) playbackMetrics.record('commandToEngineStart', trace.id, now - trace.commandStart);
        if (trace.transition !== undefined) playbackMetrics.record('queueTransition', trace.id, now - trace.transition);
    }

    setupEvents() {
        // Audio player events
        this.audioPlayer.on(AudioPlayerStatus.Playing, () => {
            this.recordEngineStart();
            // When resuming, adjust startTime to account for elapsed offset
            if (this.paused && this.pausedTime > 0) {
                // Resuming from pause - keep the accumulated pausedTime
                this.startTime = Date.now();
            } else if (!this.startTime) {
                // First time playing - set start time accounting for any offset
                this.startTime = Date.now();
            }
            this.paused = false;
        });

        this.audioPlayer.on(AudioPlayerStatus.Paused, () => {
            if (this.startTime) {
                this.pausedTime += Date.now() - this.startTime;
            }
            this.paused = true;
        });

        this.audioPlayer.on(AudioPlayerStatus.Idle, () => {
            this.onPlayerIdle('idle');
        });

        this.audioPlayer.on('error', (error) => {
            console.error('🎵 Audio player error:', error);

            // If it's a stream error and we have a current track, try to recovery
            if (this.currentTrack && error.message &&
                (error.message.includes('stream') || error.message.includes('network'))) {
                this.startConnectionRecovery();
            } else {
                this.handleError(error);
            }
        });

        // Start connection health monitoring
        this.startConnectionHealthCheck();

        // Voice connection events will be set up in setupConnectionEvents()
        this.setupConnectionEvents();
    }

    setupConnectionEvents() {
        if (!this.connection) return;

        this.connection.on(VoiceConnectionStatus.Disconnected, async (oldState, newState) => {

            // Don't trigger recovery if we're already recovering or if user disconnected bot
            if (this.isRecovering || newState.reason === 'Manual disconnect') {
                return;
            }

            // Try to auto-reconnect immediately for network disconnections
            try {
                await entersState(this.connection, VoiceConnectionStatus.Connecting, 5000);
                // If we get here, Discord is trying to reconnect automatically
                await entersState(this.connection, VoiceConnectionStatus.Ready, 10000);

            } catch (error) {
                // Auto-reconnect failed, start our recovery system if music is playing or 24/7 is enabled
                if ((this.currentTrack && !this.paused) || this.is247Enabled()) {
                    this.startConnectionRecovery();
                }
            }
        });

        this.connection.on(VoiceConnectionStatus.Destroyed, () => {
            // Start recovery if we have music playing or 24/7 mode is active
            if (((this.currentTrack && !this.paused) || this.is247Enabled()) && !this.isRecovering) {
                this.startConnectionRecovery();
            }
        });

        this.connection.on('error', (error) => {
            console.error('🚨 Voice connection error:', error);
            if ((this.currentTrack && !this.paused) || this.is247Enabled()) {
                this.startConnectionRecovery();
            }
        });

        // Monitor connection status changes
        this.connection.on('stateChange', (oldState, newState) => {
            if (newState.status === VoiceConnectionStatus.Ready) {
                // Connection recovered successfully
                if (this.isRecovering) {
                    this.stopConnectionRecovery();
                }
                this.recoveryAttempts = 0;
            }
        });
    }

    startConnectionHealthCheck() {
        // Check connection health every 30 seconds
        this.connectionHealthCheck = setInterval(async () => {
            try {
                // If using Lavalink backend, Shoukaku/Lavalink handles player lifecycle
                if (this.backend === 'lavalink' || (this.shouldUseLavalink() && this.lavalinkPlayer)) {
                    return;
                }

                // Check connection health for legacy voice connection
                if (!this.connection || this.connection.state?.status === VoiceConnectionStatus.Destroyed) {
                    if (this.currentTrack && !this.paused && !this.isRecovering) {
                        this.startConnectionRecovery();
                    }
                }

                // Check if voice channel still exists
                if (this.voiceChannel?.id) {
                    const channel = this.guild?.channels?.cache?.get(this.voiceChannel.id);
                    if (!channel) {
                        this.cleanup();
                        return;
                    }
                }
            } catch (error) {
                console.error('❌ Health check error:', error);
            }
        }, 30000);
    }

    async startConnectionRecovery() {
        if (this.isRecovering) return;

        this.isRecovering = true;
        this.recoveryAttempts = 0;

        // Save current playback position
        this.savePlaybackPosition();

        // Start recovery attempts
        this.recoveryInterval = setInterval(async () => {
            this.recoveryAttempts++;
            playbackMetrics.countReconnect();
            if (this.recoveryAttempts > this.maxRecoveryAttempts) {
                this.stopConnectionRecovery();
                return;
            }

            try {
                // Check if voice channel still exists and bot is still in it
                if (!this.voiceChannel || !this.voiceChannel.id) {
                    this.stopConnectionRecovery();
                    return;
                }
                const channel = this.guild?.channels?.cache?.get(this.voiceChannel.id);
                if (!channel) {
                    this.stopConnectionRecovery();
                    return;
                }

                // Try to reconnect
                const reconnected = await this.forceReconnect();

                if (reconnected) {
                    // Resume playback from where we left off
                    await this.resumePlaybackAfterRecovery();
                    this.stopConnectionRecovery();
                }
            } catch (error) {
                console.error(`❌ Recovery attempt ${this.recoveryAttempts} failed:`, error);
            }
        }, 3000); // Try every 3 seconds
    }

    stopConnectionRecovery() {
        if (this.recoveryInterval) {
            clearInterval(this.recoveryInterval);
            this.recoveryInterval = null;
        }
        this.isRecovering = false;
        this.recoveryAttempts = 0;
    }

    savePlaybackPosition() {
        if (this.startTime && !this.paused) {
            const elapsedMs = (Date.now() - this.startTime) + this.pausedTime;
            const totalMs = this.currentTrackStartOffsetMs + elapsedMs;
            this.lastPlaybackPosition = totalMs;
        }
    }

    async forceReconnect() {
        try {
            // If running on Lavalink, do not force a legacy @discordjs/voice reconnect
            if (this.backend === 'lavalink' || (this.shouldUseLavalink() && this.lavalinkPlayer)) {
                return false;
            }

            // Destroy old connection safely without throwing if already destroyed
            if (this.connection) {
                try {
                    if (this.connection.state?.status !== VoiceConnectionStatus.Destroyed) {
                        this.connection.destroy();
                    }
                } catch (_) {}
                this.connection = null;
            }

            // Guard against missing voiceChannel
            if (!this.voiceChannel || !this.voiceChannel.id) {
                const botMember = this.guild?.members?.me;
                const channelId = botMember?.voice?.channelId;
                if (channelId && this.guild?.channels?.cache) {
                    this.voiceChannel = this.guild.channels.cache.get(channelId) || null;
                }
            }

            if (!this.voiceChannel || !this.voiceChannel.id) {
                return false;
            }

            // Create new connection
            if (this._cleanedUp) return false;
            this.connection = joinVoiceChannel({
                channelId: this.voiceChannel.id,
                guildId: this.guild.id,
                adapterCreator: this.guild.voiceAdapterCreator,
            });

            // Set up events for new connection
            this.setupConnectionEvents();

            // Subscribe audio player
            this.connection.subscribe(this.audioPlayer);

            // Wait for connection to be ready
            await entersState(this.connection, VoiceConnectionStatus.Ready, 15000);
            return true;
        } catch (error) {
            console.error('❌ Force reconnect failed:', error);
            return false;
        }
    }

    async resumePlaybackAfterRecovery() {
        if (!this.currentTrack) return;

        try {
            const resumeMs = this.resource
                ? this.currentTrackStartOffsetMs + (this.resource.playbackDuration || 0)
                : this.lastPlaybackPosition || 0;
            await this.play(null, resumeMs);

        } catch (error) {
            console.error('❌ Failed to resume playback:', error);
            // Try to continue with next track
            await this.handleTrackEnd('error');
        }
    }

    async connect() {
        if (this.shouldUseLavalink()) {
            try {
                const nodePlayer = await this.prepareNodeVoice();
                return Boolean(nodePlayer);
            } catch (err) {
                console.warn('[MusicPlayer] Lavalink prepareNodeVoice in connect() failed:', err.message);
                // Node connection failed; legacy fallback will attempt below if permitted
            }
        }
        if (this.connection?.joinConfig?.channelId === this.voiceChannel?.id && this.connection) {
            if (this.connection.state.status === VoiceConnectionStatus.Ready) return true;
        }
        if (!this.pendingConnect) {
            this.pendingConnect = this.openConnection().finally(() => { this.pendingConnect = null; });
        }
        return this.pendingConnect;
    }

    async openConnection() {
        try {
            // Wait for guild's WebSocket to be ready (critical for sharding)
            if (!this.guild.voiceAdapterCreator) {
                // Wait up to 10 seconds for the adapter to become available
                const maxWait = 10000;
                const startTime = Date.now();

                while (!this.guild.voiceAdapterCreator && (Date.now() - startTime) < maxWait) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                    // Try to fetch the guild again to refresh its state
                    if (this.guild.client) {
                        try {
                            const freshGuild = await this.guild.client.guilds.fetch(this.guild.id);
                            if (freshGuild && freshGuild.voiceAdapterCreator) {
                                // Update our guild reference
                                Object.assign(this.guild, freshGuild);
                                break;
                            }
                        } catch (e) {
                            // Ignore fetch errors
                        }
                    }
                }

                if (!this.guild.voiceAdapterCreator) {
                    throw new Error('Guild voice adapter not ready after waiting');
                }
            }

            // Guard against missing or cleared voiceChannel reference
            if (!this.voiceChannel || !this.voiceChannel.id) {
                const botMember = this.guild?.members?.me;
                const channelId = botMember?.voice?.channelId;
                if (channelId && this.guild?.channels?.cache) {
                    this.voiceChannel = this.guild.channels.cache.get(channelId) || null;
                }
            }

            if (!this.voiceChannel || !this.voiceChannel.id) {
                console.error('❌ Failed to connect to voice channel: No valid voice channel found');
                return false;
            }

            if (this._cleanedUp) return false;
            this.connection = joinVoiceChannel({
                channelId: this.voiceChannel.id,
                guildId: this.guild.id,
                adapterCreator: this.guild.voiceAdapterCreator,
            });

            // Set up connection events
            this.setupConnectionEvents();

            this.connection.subscribe(this.audioPlayer);

            // Wait for connection to be ready
            await entersState(this.connection, VoiceConnectionStatus.Ready, 30000);
            return true;
        } catch (error) {
            console.error('❌ Failed to connect to voice channel:', error.message);
            return false;
        }
    }

    async moveToChannel(newChannel) {
        if (!newChannel) return false;

        this.voiceChannel = newChannel;

        if (this.connection) {
            try {
                this.connection.rejoin({
                    channelId: newChannel.id,
                    selfDeaf: true,
                    selfMute: false
                });

                await entersState(this.connection, VoiceConnectionStatus.Ready, 15000);

                // Section 8 & 26: Recalculate human listeners in NEW channel immediately!
                const humans = this.getHumanListenerCount();
                if (humans === 0) {
                    this.handleEmptyVC('bot_moved_empty_vc');
                } else {
                    this.handleHumanListenerReturned();
                }

                return true;
            } catch (error) {
                console.error('❌ Failed to rejoin new voice channel:', error);
                try {
                    this.connection.destroy();
                } catch (destroyError) {
                    console.error('❌ Error destroying old connection:', destroyError);
                }
                this.connection = null;
            }
        }

        const connected = await this.connect();
        if (connected) {
            const humans = this.getHumanListenerCount();
            if (humans === 0) {
                this.handleEmptyVC('bot_moved_empty_vc');
            } else {
                this.handleHumanListenerReturned();
            }
        }
        return connected;
    }

    disconnect() {
        this.clearIdleDisconnectTimer(false);
        if (this.connection && this.connection.state && this.connection.state.status !== 'destroyed') {
            try {
                this.connection.destroy();
            } catch (error) {
            }
        }
        this.connection = null;
    }

    async addTrack(query, requestedBy, platform = 'auto') {
        try {
            let tracks = [];

            // Determine platform and get track info
            if (platform === 'auto') {
                platform = this.detectPlatform(query);
            }

            switch (platform) {
                case 'youtube':
                    tracks = await YouTube.search(query, 1, this.guild.id);
                    break;
                case 'spotify':
                    // Check if it's a Spotify URL for consistency
                    if (Spotify.isSpotifyURL(query)) {
                        tracks = await Spotify.getFromURL(query, this.guild.id);
                    } else {
                        tracks = await Spotify.search(query, 1, 'track', this.guild.id);
                    }
                    break;
                case 'soundcloud':
                    tracks = await SoundCloud.search(query, 1, this.guild.id);
                    break;
                case 'direct':
                    tracks = await DirectLink.getInfo(query);
                    break;
                default:
                    // Default to YouTube search
                    tracks = await YouTube.search(query, 1, this.guild.id);
            }

            if (!tracks || tracks.length === 0) {
                const errorMsg = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.no_results_found');
                return { success: false, message: errorMsg };
            }

            // Cancel any idle disconnect timer because new tracks are being added to the player
            this.clearIdleDisconnectTimer(true);
            if (this.emptyVcTimer) {
                clearTimeout(this.emptyVcTimer);
                this.emptyVcTimer = null;
            }

            // Add tracks to queue
            const addedTracks = [];
            const wasIdle = !this.currentTrack; // Remember state BEFORE modification

            for (const track of tracks.slice(0, config.bot.maxPlaylistSize)) {
                track.requestedBy = requestedBy;
                track.addedAt = Date.now();

                if (requestedBy?.id && requestedBy.id !== this.guild?.client?.user?.id) {
                    this.sessionUserId = String(requestedBy.id);
                }

                if (this.currentTrack) {
                    this.queue.push(track);
                } else {
                    this.currentTrack = track;
                }
                if (track && (track.requestedSource === 'spotify' || track.platform === 'spotify')) {
                    console.log('[Music] Spotify track queued');
                }
                require('./services/QueueService').ensureTrackUid(track);
                addedTracks.push(track);
            }


            this.prepareUpcoming();

            // Auto-play if not currently playing
            if (wasIdle) {
                // Player was idle, start playing the first added track from beginning
                if (addedTracks.length > 0) {
                    this.currentTrack = addedTracks[0];
                    await this.play(null, 0);
                }
            } else if (!this.lavalinkPlayer && this.backend !== 'lavalink' && !this.isTransitioning && this.audioPlayer.state && this.audioPlayer.state.status === AudioPlayerStatus.Idle) {
                // Legacy player exists and is idle - start next from queue
                await this.play(null, 0);
            }

            const result = {
                success: true,
                tracks: addedTracks,
                isPlaylist: tracks.length > 1,
                position: this.queue.length
            };

            await this.persistState('queue-update');
            return result;

        } catch (error) {
            const errorMsg = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.error_adding_track');
            return { success: false, message: errorMsg };
        }
    }

    /**
     * Downloads audio stream to a local file
     * Works with YouTube, Spotify, SoundCloud, and DirectLink
     */
    async downloadTrack(track, streamUrl, streamInfo) {
        // Generate unique filename based on URL to enable caching
        const hash = crypto.createHash('md5')
            .update(track.url)
            .digest('hex');
        const extension = '.opus';
        const filename = `track_${hash}${extension}`;
        const filepath = path.join(CACHE_DIR, filename);

        try {
            // Check if already downloaded (cache hit)
            if (fsSync.existsSync(filepath)) {
                const stats = await fs.stat(filepath);
                if (stats.size > 0) {
                    this.downloadedFiles.add(filepath);
                    this.scheduleStatePersist('download-cache-hit', 500);
                    return filepath;
                }
            }

            // Check if already downloading - wait for it to complete
            if (this.downloadingFiles.has(filepath)) {
                // Wait for the file to be downloaded (max 60 seconds)
                for (let i = 0; i < 60; i++) {
                    await new Promise(resolve => setTimeout(resolve, 1000));

                    if (fsSync.existsSync(filepath)) {
                        const stats = await fs.stat(filepath);
                        if (stats.size > 0) {
                            this.downloadedFiles.add(filepath);
                            this.scheduleStatePersist('download-wait-complete', 500);
                            return filepath;
                        }
                    }
                }

                this.downloadingFiles.delete(filepath);
                throw new Error('Download timeout - file not ready after 60 seconds');
            }

            // Mark as downloading
            this.downloadingFiles.add(filepath);

            // For Spotify and SoundCloud - we need to use the YouTube URL
            // These platforms have DRM protection and can't be downloaded directly
            const isSpotify = (
                track.platform === 'spotify' ||
                track.requestedSource === 'spotify' ||
                (typeof track.url === 'string' && (track.url.includes('spotify.com') || track.url.startsWith('spotify:')))
            );

            let downloadUrl = track.playbackUrl || track.youtubeUrl;

            if (isSpotify || (typeof downloadUrl === 'string' && (downloadUrl.includes('spotify.com') || downloadUrl.startsWith('spotify:')))) {
                if (!downloadUrl || downloadUrl.includes('spotify.com') || downloadUrl.startsWith('spotify:')) {
                    const SpotifyManager = require('./SpotifyManager');
                    downloadUrl = await SpotifyManager.resolveYouTubeTrack(track, this.guild?.id);
                    if (!downloadUrl || downloadUrl.includes('spotify.com') || downloadUrl.startsWith('spotify:')) {
                        this.downloadingFiles.delete(filepath);
                        throw new Error("Couldn't find a playable version of this Spotify track.");
                    }
                }
                track.youtubeUrl = downloadUrl;
                track.playbackUrl = downloadUrl;
                track.requestedSource = 'spotify';
                track.playbackSource = 'youtube';
            } else if (track.platform === 'soundcloud') {
                // For SoundCloud, we must use the YouTube equivalent
                if (track.youtubeUrl) {
                    downloadUrl = track.youtubeUrl;
                } else {
                    const cacheKey = `${track.title} ${track.artist}`;
                    const cached = SearchCache.get(cacheKey) || (track.url ? SearchCache.get(track.url) : null);
                    if (cached && (cached.youtubeUrl || cached.url)) {
                        downloadUrl = cached.youtubeUrl || cached.url;
                        track.youtubeUrl = downloadUrl;
                    } else {
                        const YouTube = require('./YouTube');
                        const results = await YouTube.search(`${track.title} ${track.artist || ''}`.trim(), 5, this.guild?.id);
                        const match = Array.isArray(results) && results.find(cand => {
                            const candTitle = (cand.title || '').toLowerCase();
                            const words = track.title.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 2);
                            return words.length === 0 || words.some(w => candTitle.includes(w));
                        });
                        if (match && match.url) {
                            downloadUrl = match.url;
                            track.youtubeUrl = downloadUrl;
                            SearchCache.set(cacheKey, match);
                            if (track.url) SearchCache.set(track.url, match);
                        } else {
                            this.downloadingFiles.delete(filepath);
                            throw new Error('No Safe Match Found');
                        }
                    }
                }
            } else {
                downloadUrl = track.url;
            }

            // CRITICAL GUARD: Spotify URLs must NEVER reach yt-dlp
            if (typeof downloadUrl === 'string' && (downloadUrl.includes('spotify.com') || downloadUrl.startsWith('spotify:'))) {
                console.error('[Spotify] BUG: raw Spotify URL reached audio extractor:', downloadUrl);
                this.downloadingFiles.delete(filepath);
                throw new Error("Couldn't find a playable version of this Spotify track.");
            }

            // For YouTube, Spotify (via YouTube), SoundCloud (via YouTube) - use YouTube fallback client chain
            if (track.platform === 'youtube' || track.platform === 'spotify' || track.requestedSource === 'spotify' || track.platform === 'soundcloud') {
                await YouTube.executeWithClientFallback(downloadUrl, {
                    output: filepath,
                    format: 'bestaudio/best',
                    preferFreeFormats: true,
                    ffmpegLocation: ffmpegPath,
                    postprocessorArgs: {
                        'ffmpeg': ['-c:a', 'libopus', '-b:a', '128k']
                    },
                    extractAudio: true,
                    audioFormat: 'opus'
                });

            } else {
                // For DirectLink - fetch and transcode with FFmpeg
                const fetch = await ensureFetch();
                const response = await fetch(streamUrl, {
                    headers: streamInfo?.httpHeaders || {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                    }
                });

                if (!response.ok) {
                    this.downloadingFiles.delete(filepath);
                    throw new Error(`Failed to fetch: ${response.status}`);
                }

                let audioStream;
                if (typeof response.body?.getReader === 'function' && typeof Readable.fromWeb === 'function') {
                    audioStream = Readable.fromWeb(response.body);
                } else {
                    audioStream = response.body;
                }

                // Transcode to opus
                const ffmpegProcess = playbackMetrics.createFFmpeg(prism.FFmpeg, {
                    command: ffmpegPath,
                    args: [
                        '-i', 'pipe:0',
                        '-f', 'opus',
                        '-ar', '48000',
                        '-ac', '2',
                        '-b:a', '128k',
                        '-y',
                        filepath
                    ]
                });

                audioStream.pipe(ffmpegProcess);

                await new Promise((resolve, reject) => {
                    ffmpegProcess.on('close', (code) => {
                        if (code === 0) resolve();
                        else reject(new Error(`FFmpeg exited with code ${code}`));
                    });
                    ffmpegProcess.on('error', reject);
                });
            }

            // Verify file
            const stats = await fs.stat(filepath);
            if (stats.size === 0) {
                await fs.unlink(filepath).catch(() => { });
                this.downloadingFiles.delete(filepath);
                throw new Error('Downloaded file is empty');
            }

            this.downloadedFiles.add(filepath);
            this.downloadingFiles.delete(filepath); // Remove from downloading set
            this.scheduleStatePersist('download-complete', 500);
            return filepath;

        } catch (error) {
            this.downloadingFiles.delete(filepath); // Remove from downloading set on error
            console.error(`❌ Download failed for ${track.title}:`, error.message);
            throw error;
        }
    }

    /**
     * Deletes a downloaded audio file
     */
    async deleteDownloadedFile(filepath) {
        if (!filepath) return;

        try {
            await fs.unlink(filepath);
            this.downloadedFiles.delete(filepath);
            this.scheduleStatePersist('download-removed', 500);
        } catch (error) {
            if (error.code !== 'ENOENT') {
                console.error(`❌ Failed to delete file ${filepath}:`, error.message);
            }
        }
    }

    shouldUseLavalink() {
        const configured = process.env.AUDIO_BACKEND || config.bot?.audioBackend || 'lavalink';
        if (configured.toLowerCase() === 'legacy') return false;
        const LavalinkManager = require('./LavalinkManager');
        return LavalinkManager.isNodeReady();
    }

    setupLavalinkPlayerEvents(shoukakuPlayer) {
        if (!shoukakuPlayer || shoukakuPlayer._hasLillyEvents) return;
        shoukakuPlayer._hasLillyEvents = true;

        shoukakuPlayer.on('start', () => {
            if (this.lavalinkPlayer !== shoukakuPlayer) return;
            this.recordEngineStart();
            this.startTime = Date.now();
            this.paused = false;
            this.setPlayerState(PlayerState.PLAYING, 'lavalinkTrackStart');
            try { require('./YouTubeHealth').recordSuccess('lavalink'); } catch (_) {}
            try {
                diagnostics.log('TRACK_START_EVENT', {
                    guildId: this.guild.id,
                    sessionId: this.sessionId,
                    sessionGeneration: this.sessionGeneration,
                    backend: 'lavalink',
                    track: this.currentTrack?.title || this.currentTrack?.id
                });
            } catch (_) {}
            this.setVoiceChannelStatus(this.currentTrack);
            if (this.currentTrack) {
                try {
                    const UserProfileManager = require('./UserProfileManager');
                    UserProfileManager.recordTrackStart(this, this.currentTrack);
                } catch (_) {}
            }
        });

        shoukakuPlayer.on('end', async (data) => {
            if (this._cleanedUp || this.lavalinkPlayer !== shoukakuPlayer) return;
            const endReason = typeof data === 'string' ? data : (data?.reason || 'complete');
            try {
                diagnostics.log('TRACK_END_EVENT', {
                    guildId: this.guild.id,
                    sessionId: this.sessionId,
                    sessionGeneration: this.sessionGeneration,
                    backend: 'lavalink',
                    details: { endReason }
                });
            } catch (_) {}
            if (endReason === 'replaced' || endReason === 'stopped') return;
            if (this.isTransitioning) return;
            try {
                await this.handleTrackEnd(endReason === 'finished' ? 'complete' : endReason);
            } catch (err) {
                console.error('[LavalinkPlayer] Error in handleTrackEnd:', err);
            }
        });

        shoukakuPlayer.on('exception', async (error) => {
            if (this._cleanedUp || this.lavalinkPlayer !== shoukakuPlayer) return;
            const severity = error?.exception?.severity || error?.severity || 'UNKNOWN';
            const message = error?.exception?.message || error?.message || 'Track exception';
            try {
                diagnostics.log('TRACK_EXCEPTION_EVENT', {
                    guildId: this.guild.id,
                    sessionId: this.sessionId,
                    sessionGeneration: this.sessionGeneration,
                    backend: 'lavalink',
                    errorCategory: `${severity}: ${message}`,
                    track: this.currentTrack?.title
                });
            } catch (_) {}
            console.error('[LavalinkPlayer] Exception during playback', { severity, message });
            try {
                if (/youtube|sabr|login|client|format|403|unavailable/i.test(message)) {
                    require('./YouTubeHealth').recordFailure(message);
                }
            } catch (_) {}

            if (this.currentTrack?._retriedEncoding) {
                const crypto = require('crypto');
                const errorId = crypto.randomBytes(3).toString('hex');
                try {
                    const YouTube = require('./YouTube');
                    YouTube.markVideoFailed(this.currentTrack?.url || this.currentTrack?.id, errorId, message);
                } catch (_) {}
                this.notifyTrackSkipped(this.currentTrack?.title, `Track failed across all sources; skipping to the next track. [ID: ${errorId}]`).catch(() => {});
                return this.handleTrackEnd('error');
            }
            if (this.currentTrack && !this.isTransitioning) {
                // Retry once through alternate Lavalink source (ytmsearch -> scsearch) before legacy yt-dlp
                if (!this.currentTrack._retriedAltSource) {
                    this.currentTrack._retriedAltSource = true;
                    delete this.currentTrack.encoded;
                    try {
                        const LavalinkManager = require('./LavalinkManager');
                        if (LavalinkManager.isNodeReady()) {
                            const q = `${this.currentTrack.title || ''} ${this.currentTrack.primaryArtist || this.currentTrack.artist || ''}`.trim();
                            for (const prefix of ['ytmsearch', 'scsearch']) {
                                const res = await LavalinkManager.resolve(`${prefix}:${q}`).catch(() => null);
                                const list = Array.isArray(res?.data) ? res.data : (res?.data?.tracks || res?.tracks || []);
                                const cand = list[0];
                                const enc = cand?.encoded || cand?.track;
                                if (enc) {
                                    this.currentTrack.encoded = enc;
                                    this.currentTrack._retriedEncoding = true;
                                    await shoukakuPlayer.playTrack({ track: { encoded: enc } });
                                    return;
                                }
                            }
                        }
                    } catch (_) {}
                }

                this.currentTrack._retriedEncoding = true;
                delete this.currentTrack.encoded;
                this.backend = 'legacy';
                this.lavalinkPlayer = null;
                try {
                    await this.play(null, this.lastPlaybackPosition || 0);
                } catch (fallbackErr) {
                    const crypto = require('crypto');
                    const errorId = crypto.randomBytes(3).toString('hex');
                    try {
                        const YouTube = require('./YouTube');
                        YouTube.markVideoFailed(this.currentTrack?.url || this.currentTrack?.id, errorId, fallbackErr?.message || message);
                    } catch (_) {}
                    this.notifyTrackSkipped(this.currentTrack?.title, `Track failed across all sources; skipping to the next track. [ID: ${errorId}]`).catch(() => {});
                    await this.handleTrackEnd('error');
                }
            }
        });

        shoukakuPlayer.on('stuck', async (data) => {
            if (this._cleanedUp || this.lavalinkPlayer !== shoukakuPlayer) return;
            try {
                diagnostics.log('TRACK_STUCK_EVENT', {
                    guildId: this.guild.id,
                    sessionId: this.sessionId,
                    sessionGeneration: this.sessionGeneration,
                    backend: 'lavalink',
                    track: this.currentTrack?.title,
                    details: { thresholdMs: data?.thresholdMs }
                });
            } catch (_) {}
            console.warn('[LavalinkPlayer] Track stuck, skipping to next track...');
            this.notifyTrackSkipped(this.currentTrack?.title, 'Audio stream stalled; skipping to the next track.').catch(() => {});
            await this.handleTrackEnd('stuck');
        });

        shoukakuPlayer.on('closed', () => {
            if (this.lavalinkPlayer === shoukakuPlayer) this.lavalinkPlayer = null;
        });
    }

    async prepareNodeVoice() {
        const manager = require('./LavalinkManager');
        const existing = this.lavalinkPlayer || manager.getPlayer(this.guild.id);
        if (existing) {
            this.lavalinkPlayer = existing;
            return existing;
        }

        // Cancel any pending idle or empty-VC timers while voice is connecting
        this.clearIdleDisconnectTimer(true);
        if (this.emptyVcTimer) {
            clearTimeout(this.emptyVcTimer);
            this.emptyVcTimer = null;
        }

        if (!this.pendingNodeJoin) {
            const shardId = this.guild.shard?.id ?? (this.guild.shardId || 0);
            this.setPlayerState(PlayerState.CONNECTING, 'prepareNodeVoice');
            try {
                diagnostics.log('DISCORD_VOICE_CONNECTING', {
                    guildId: this.guild.id,
                    sessionId: this.sessionId,
                    sessionGeneration: this.sessionGeneration,
                    backend: 'lavalink',
                    details: { channelId: this.voiceChannel?.id, shardId }
                });
            } catch (_) {}

            this.pendingNodeJoin = manager.shoukaku.joinVoiceChannel({
                guildId: this.guild.id,
                channelId: this.voiceChannel.id,
                shardId: shardId,
                deaf: true
            }).then(player => {
                if (this._cleanedUp || this.state === PlayerState.DESTROYED) {
                    player.destroy();
                    throw new Error('Voice session ended');
                }
                this.setupLavalinkPlayerEvents(player);
                this.lavalinkPlayer = player;
                this.backend = 'lavalink';
                this.setPlayerState(PlayerState.READY, 'voiceConnected');
                try {
                    diagnostics.log('DISCORD_VOICE_READY', {
                        guildId: this.guild.id,
                        sessionId: this.sessionId,
                        sessionGeneration: this.sessionGeneration,
                        backend: 'lavalink',
                        details: { channelId: this.voiceChannel?.id }
                    });
                    diagnostics.log('PLAYER_CREATED', {
                        guildId: this.guild.id,
                        sessionId: this.sessionId,
                        sessionGeneration: this.sessionGeneration,
                        backend: 'lavalink',
                        node: player.node?.name
                    });
                } catch (_) {}
                return player;
            }).catch(err => {
                try {
                    diagnostics.log('DISCORD_VOICE_CONNECTING', {
                        guildId: this.guild.id,
                        sessionId: this.sessionId,
                        sessionGeneration: this.sessionGeneration,
                        backend: 'lavalink',
                        errorCategory: err.message
                    });
                } catch (_) {}
                throw err;
            }).finally(() => { this.pendingNodeJoin = null; });
        }
        return this.pendingNodeJoin;
    }

    async playViaLavalink(seekMs = 0) {
        const LavalinkManager = require('./LavalinkManager');
        if (!LavalinkManager.isNodeReady()) return false;
        if (!this.currentTrack) return false;

        // Ensure voiceChannel is valid
        if (!this.voiceChannel || !this.voiceChannel.id) {
            const botMember = this.guild?.members?.me;
            const channelId = botMember?.voice?.channelId;
            if (channelId && this.guild?.channels?.cache) {
                this.voiceChannel = this.guild.channels.cache.get(channelId) || null;
            }
        }
        if (!this.voiceChannel || !this.voiceChannel.id) {
            console.error('❌ [Lavalink] Cannot play: No valid voice channel found');
            return false;
        }

        // Disconnect legacy connection if active without telling Discord Gateway to leave the channel
        if (this.connection) {
            try {
                if (this.connection.state?.status !== 'destroyed') {
                    this.connection.destroy(false);
                }
            } catch (_) {}
            this.connection = null;
        }

        const shoukakuPlayer = await this.prepareNodeVoice();
        this.backend = 'lavalink';
        this.setPlayerState(PlayerState.LOADING_TRACK, 'playViaLavalink');

        const track = this.currentTrack;
        const preparation = this.nodePreparations.get(track);
        if (preparation) await preparation.catch(() => {});
        if (this._cleanedUp || this.currentTrack !== track) return false;
        if (track.preparedUntil && track.preparedUntil <= Date.now()) delete track.encoded;
        delete track.preparedUntil;
        let encoded = track.encoded;
        if (!encoded) {
            const SpotifyManager = require('./SpotifyManager');
            const isSpotify = (
                this.currentTrack.platform === 'spotify' ||
                this.currentTrack.requestedSource === 'spotify' ||
                (typeof this.currentTrack.url === 'string' && (this.currentTrack.url.includes('spotify.com') || this.currentTrack.url.startsWith('spotify:')))
            );

            let target = this.currentTrack.playbackUrl || this.currentTrack.youtubeUrl;

            // Spotify-First: Spotify provides metadata identity, while YouTube is the playable audio mirror
            if (isSpotify) {
                if (!target || target.includes('spotify.com') || target.startsWith('spotify:')) {
                    target = await SpotifyManager.resolveYouTubeTrack(this.currentTrack, this.guild.id);
                }
                target = target || `ytsearch:"${this.currentTrack.title}" "${this.currentTrack.primaryArtist || this.currentTrack.artist || ''}"`;
                this.currentTrack.requestedSource = 'spotify';
                this.currentTrack.playbackSource = 'lavalink/youtube';
            } else if (!target) {
                target = this.currentTrack.url || `ytsearch:${this.currentTrack.title} ${this.currentTrack.artist || ''}`;
            }

            // Internal guard: target must NEVER be a raw Spotify URL
            if (typeof target === 'string' && (target.includes('spotify.com') || target.startsWith('spotify:'))) {
                target = `ytsearch:"${this.currentTrack.title}" "${this.currentTrack.primaryArtist || this.currentTrack.artist || ''}"`;
            }

            let res = await LavalinkManager.resolve(target);

            // Handle invalidation & fallback if cached video was deleted / unavailable
            if (!res || (!Array.isArray(res.data) && !res.data?.encoded && !res.data?.track)) {
                if (this.currentTrack.platform === 'spotify' || this.currentTrack.requestedSource === 'spotify') {
                    SpotifyManager.invalidateMatch(this.currentTrack.spotifyTrackId || this.currentTrack.id);
                    this.currentTrack.youtubeUrl = null;
                    const freshUrl = await SpotifyManager.resolveYouTubeTrack(this.currentTrack, this.guild.id);
                    if (freshUrl) {
                        res = await LavalinkManager.resolve(freshUrl);
                    }
                }
            }

            if (res) {
                if (Array.isArray(res.data) && res.data.length > 0 && res.data[0]) {
                    encoded = res.data[0]?.encoded || res.data[0]?.track;
                } else if (res.data?.encoded || res.data?.track) {
                    encoded = res.data.encoded || res.data.track;
                } else if (res.data?.tracks && Array.isArray(res.data.tracks) && res.data.tracks.length > 0 && res.data.tracks[0]) {
                    encoded = res.data.tracks[0]?.encoded || res.data.tracks[0]?.track;
                } else if (Array.isArray(res.tracks) && res.tracks.length > 0) {
                    encoded = res.tracks[0]?.encoded || res.tracks[0]?.track;
                }
            }

            // Fallback for Lavalink: ordered alternate sources (ytmsearch -> ytsearch -> scsearch)
            if (!encoded) {
                const YouTube = require('./YouTube');
                const queryText = `${this.currentTrack.title || ''} ${this.currentTrack.primaryArtist || this.currentTrack.artist || ''}`.trim();
                const prefixes = isSpotify || this.currentTrack.platform === 'apple'
                    ? ['ytmsearch', 'ytsearch', 'scsearch']
                    : ['ytmsearch', 'scsearch', 'ytsearch'];

                for (const prefix of prefixes) {
                    const searchRes = await LavalinkManager.resolve(`${prefix}:${queryText}`).catch(() => null);
                    if (!searchRes) continue;
                    const tracksList = Array.isArray(searchRes.data)
                        ? searchRes.data
                        : (searchRes.data?.tracks || (searchRes.data?.encoded ? [searchRes.data] : (searchRes.tracks || [])));

                    const validCandidate = tracksList.find(cand => {
                        if (!cand) return false;
                        const info = cand.info || cand;
                        if (info.uri && YouTube.isVideoFailed(info.uri)) return false;
                        const candTitle = (info.title || '').toLowerCase();
                        const candAuthor = (info.author || '').toLowerCase();
                        const words = (this.currentTrack.title || '').toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 2);
                        const artist = (this.currentTrack.primaryArtist || this.currentTrack.artist || '').toLowerCase();
                        const titleMatch = words.length === 0 || words.some(w => candTitle.includes(w));
                        const artistMatch = !artist || candTitle.includes(artist) || candAuthor.includes(artist);
                        return titleMatch || artistMatch;
                    }) || tracksList[0];

                    if (validCandidate) {
                        encoded = validCandidate.encoded || validCandidate.track;
                        if (encoded) break;
                    }
                }
            }
        }

        if (!encoded) {
            throw new Error(`No Safe Match Found`);
        }

        if (this._cleanedUp || this.currentTrack !== track) return false;
        this.currentTrack.encoded = encoded;
        const trace = this.engineTrace;
        if (trace) playbackMetrics.record('nodeTrackReady', trace.id, performance.now() - trace.start);

        try {
            diagnostics.log('PLAY_REQUEST_SENT_TO_NODE', {
                guildId: this.guild.id,
                sessionId: this.sessionId,
                sessionGeneration: this.sessionGeneration,
                backend: 'lavalink',
                track: this.currentTrack?.title,
                node: shoukakuPlayer.node?.name
            });
        } catch (_) {}

        await shoukakuPlayer.playTrack({ track: { encoded } });

        if (seekMs > 0) {
            await shoukakuPlayer.seekTo(seekMs).catch(() => {});
        }

        this.paused = false;
        this.startTime = Date.now();
        this.setPlayerState(PlayerState.PLAYING, 'playViaLavalink');
        this.setVoiceChannelStatus(this.currentTrack);
        this.scheduleStatePersist('play-lavalink', 0);
        console.log(chalk.green(`[Lavalink] Playing: ${this.currentTrack.title}`));

        // Background next-track & autoplay preparation (sub-second transitions)
        this.prepareNextTrack();

        return true;
    }

    async play(trackIndex = null, seekMs = 0) {
        try {
            // Level 2 Listener Safety Check (Spec 6, 21, 41)
            const humanCount = this.getHumanListenerCount();
            if (humanCount === 0) {
                console.log(`[PLAYER] Guild ${this.guild?.id}: playback blocked — no human listeners (humanCount=0)`);
                this.state = PlayerState.EMPTY_VC_PAUSED;
                this.handleEmptyVC('play_attempt');
                return { success: false, message: 'Playback paused — no listeners in voice channel.' };
            }

            // Cancel any idle disconnect timer because playback is starting/resuming
            this.clearIdleDisconnectTimer(true);
            if (this.emptyVcTimer) {
                clearTimeout(this.emptyVcTimer);
                this.emptyVcTimer = null;
            }

            this.state = PlayerState.PLAYING;
            this.startPeriodicSafetyCheck();

            // If no current track, get from queue
            if (!this.currentTrack) {
                if (this.queue.length === 0) {
                    const errorMsg = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.no_tracks_in_queue');
                    return { success: false, message: errorMsg };
                }
                this.currentTrack = this.queue.shift();
            }

            // If specific track requested
            if (trackIndex !== null && this.queue[trackIndex]) {
                this.currentTrack = this.queue.splice(trackIndex, 1)[0];
            }

            this.engineTrace = { track: this.currentTrack, start: performance.now(),
                id: this.currentTrack.requestId || playbackMetrics.requestId(),
                commandStart: this.currentTrack.commandStart, transition: this.transitionStarted };
            delete this.currentTrack.commandStart;
            this.transitionStarted = undefined;
            // Lavalink audio backend migration (Spec 45, 46, 47)
            if (this.shouldUseLavalink()) {
                try {
                    const playedViaLavalink = await this.playViaLavalink(seekMs);
                    if (playedViaLavalink) {
                        return { success: true };
                    }
                } catch (lavalinkErr) {
                    console.log(chalk.yellow(`[Playback] Lavalink error (${lavalinkErr.message}), falling back to legacy audio engine...`));
                    this.backend = 'legacy';
                    const preservedVoiceChannel = this.voiceChannel;
                    if (this.lavalinkPlayer) {
                        try { this.lavalinkPlayer.destroy(); } catch (_) {}
                        this.lavalinkPlayer = null;
                    }
                    if (!this.voiceChannel && preservedVoiceChannel) {
                        this.voiceChannel = preservedVoiceChannel;
                    }
                }
            }

            // Connect to voice channel if not connected (Legacy @discordjs/voice fallback)
            if (this.connection?.state?.status !== VoiceConnectionStatus.Ready) {
                const connected = await this.connect();
                if (!connected) {
                    const errorMsg = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.failed_connect_voice');
                    return { success: false, message: errorMsg };
                }
            }

            // Reset lifecycle flags for new playback (keep skipRequested until handleTrackEnd finishes)
            this.pendingEndReason = null;
            this.stopRequested = false;
            const resumeFromMs = Math.max(0, Math.floor(Number(seekMs) || 0));
            const resumeFromSeconds = resumeFromMs / 1000;
            this.currentTrackStartOffsetMs = resumeFromMs;
            this.lastPlaybackPosition = resumeFromMs;
            this.pausedTime = 0;
            this.startTime = null; // Will be set when Playing event fires

            // Get audio stream - check preloaded first!
            const isSpotify = (
                this.currentTrack.platform === 'spotify' ||
                this.currentTrack.requestedSource === 'spotify' ||
                (typeof this.currentTrack.url === 'string' && (this.currentTrack.url.includes('spotify.com') || this.currentTrack.url.startsWith('spotify:')))
            );

            let streamUrl = this.currentTrack.playbackUrl || this.currentTrack.youtubeUrl || this.currentTrack.url;
            let streamInfo;

            // Try to reuse cache when resuming
            if (resumeFromMs > 0) {
                const cached = this.getCachedStreamForCurrentTrack(resumeFromSeconds);
                if (cached) {
                    streamInfo = cached;
                }
            }

            // Check if stream is already preloaded (only for fresh playback)
            const preloadedKey = this.currentTrack.url;
            const preloaded = (!streamInfo && resumeFromMs === 0)
                ? (this.preloadedStreams.get(preloadedKey) || (this.currentTrack.playbackUrl ? this.preloadedStreams.get(this.currentTrack.playbackUrl) : null))
                : null;
            if (!streamInfo && preloaded && preloaded.expiresAt > Date.now()) {
                streamInfo = preloaded.info;
                // Remove from cache since we're using it
                this.preloadedStreams.delete(preloadedKey);
                if (this.currentTrack.playbackUrl) this.preloadedStreams.delete(this.currentTrack.playbackUrl);
            }

            if (!streamInfo) {
                if (isSpotify) {
                    const SpotifyManager = require('./SpotifyManager');
                    let resolvedUrl = this.currentTrack.playbackUrl || this.currentTrack.youtubeUrl;

                    if (!resolvedUrl || resolvedUrl.includes('spotify.com') || resolvedUrl.startsWith('spotify:')) {
                        resolvedUrl = await SpotifyManager.resolveYouTubeTrack(this.currentTrack, this.guild?.id);
                    }

                    if (resolvedUrl && !resolvedUrl.includes('spotify.com')) {
                        streamUrl = resolvedUrl;
                        this.currentTrack.youtubeUrl = resolvedUrl;
                        this.currentTrack.playbackUrl = resolvedUrl;
                        this.currentTrack.requestedSource = 'spotify';
                        this.currentTrack.playbackSource = 'youtube';
                        try {
                            streamInfo = await playbackMetrics.measure('streamResolution', this.engineTrace?.id, () => YouTube.getStream(streamUrl, this.guild.id, resumeFromSeconds));
                        } catch (streamErr) {
                            // Invalidate cached mapping on failure and retry fresh match
                            SpotifyManager.invalidateMatch(this.currentTrack.spotifyTrackId || this.currentTrack.id);
                            this.currentTrack.youtubeUrl = null;
                            this.currentTrack.playbackUrl = null;
                            resolvedUrl = await SpotifyManager.resolveYouTubeTrack(this.currentTrack, this.guild?.id);
                            if (resolvedUrl && !resolvedUrl.includes('spotify.com')) {
                                streamUrl = resolvedUrl;
                                this.currentTrack.youtubeUrl = resolvedUrl;
                                this.currentTrack.playbackUrl = resolvedUrl;
                                streamInfo = await playbackMetrics.measure('streamResolution', this.engineTrace?.id, () => YouTube.getStream(streamUrl, this.guild.id, resumeFromSeconds));
                            } else {
                                throw streamErr;
                            }
                        }
                    } else {
                        const errorMsg = "Couldn't find a playable version of this Spotify track.";
                        throw new Error(errorMsg);
                    }
                } else {
                    // Get stream normally for non-Spotify platforms
                    switch (this.currentTrack.platform) {
                        case 'youtube':
                            try {
                                streamInfo = await playbackMetrics.measure('streamResolution', this.engineTrace?.id, () => YouTube.getStream(streamUrl, this.guild.id, resumeFromSeconds));
                            } catch (ytErr) {
                                if (this.currentTrack?.title) {
                                    const fallbackQuery = `${this.currentTrack.title} ${this.currentTrack.primaryArtist || this.currentTrack.artist || ''}`.trim();
                                    const scTracks = await SoundCloud.search(fallbackQuery, 1, this.guild.id).catch(() => []);
                                    if (Array.isArray(scTracks) && scTracks[0]?.url) {
                                        streamInfo = await SoundCloud.getStream(scTracks[0].url, this.guild.id, resumeFromSeconds);
                                    } else {
                                        throw ytErr;
                                    }
                                } else {
                                    throw ytErr;
                                }
                            }
                            break;

                        case 'soundcloud':
                            streamInfo = await playbackMetrics.measure('streamResolution', this.engineTrace?.id, () => SoundCloud.getStream(streamUrl, this.guild.id, resumeFromSeconds));
                            break;

                        case 'direct':
                            streamInfo = await playbackMetrics.measure('streamResolution', this.engineTrace?.id, () => DirectLink.getStream(streamUrl, resumeFromSeconds));
                            break;

                        default:
                            const errorMsg = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.unsupported_platform').replace('{platform}', this.currentTrack.platform);
                            throw new Error(errorMsg);
                    }
                }
            }


            if (!streamInfo) {
                const errorMsg = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.failed_get_audio_stream');
                throw new Error(errorMsg);
            }

            // Handle both old (string) and new (object) stream formats
            let streamUrl_final;

            if (typeof streamInfo === 'string') {
                streamUrl_final = streamInfo;
            } else if (streamInfo && typeof streamInfo === 'object') {
                if (streamInfo.stream) {
                    streamUrl_final = streamInfo.stream;
                } else {
                    streamUrl_final = streamInfo.url;
                }
            } else {
                streamUrl_final = streamInfo;
            }

            // Check if we can reuse the current downloaded file (for loop track mode)
            let downloadedFile;
            let shouldDownload = false;

            if (this.currentDownloadedFile && fsSync.existsSync(this.currentDownloadedFile)) {
                // Reuse existing file if it's the same track
                downloadedFile = this.currentDownloadedFile;
            } else {
                // Check if already pre-downloaded
                const hash = crypto.createHash('md5').update(this.currentTrack.url).digest('hex');
                const filepath = path.join(CACHE_DIR, `track_${hash}.opus`);

                if (fsSync.existsSync(filepath)) {
                    const stats = fsSync.statSync(filepath);
                    if (stats.size > 0) {
                        downloadedFile = filepath;
                        this.downloadedFiles.add(filepath);
                        this.currentDownloadedFile = filepath;
                    } else {
                        shouldDownload = true;
                    }
                } else {
                    shouldDownload = true;
                }
            }

            // If we need to download, start streaming immediately while downloading in background
            if (shouldDownload) {
                // Start download in background (don't await)
                const hash = crypto.createHash('md5').update(this.currentTrack.url).digest('hex');
                const filepath = path.join(CACHE_DIR, `track_${hash}.opus`);

                // Store track reference for background download (currentTrack might change)
                const trackToDownload = this.currentTrack;

                // Download in background
                this.downloadTrack(trackToDownload, streamUrl_final, streamInfo)
                    .then(file => {
                        // Only update if we're still on the same track
                        if (this.currentTrack && this.currentTrack.url === trackToDownload.url) {
                            this.currentDownloadedFile = file;
                        }
                    })
                    .catch(err => {
                        if (err && err.message) {
                            console.error(`⚠️ Background download failed: ${err.message}`);
                        }
                    });

                // Stream directly for immediate playback
                let audioStream;
                if (typeof streamInfo === 'object' && streamInfo.stream) {
                    audioStream = streamInfo.stream;
                } else if (typeof streamUrl_final === 'string') {
                    const fetch = await ensureFetch();

                    try {
                        const response = await fetch(streamUrl_final, {
                            headers: streamInfo?.httpHeaders || {
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                            }
                        });

                        if (!response.ok) throw new Error(`Failed to fetch stream: ${response.status}`);

                        audioStream = typeof response.body?.getReader === 'function' && typeof Readable.fromWeb === 'function'
                            ? Readable.fromWeb(response.body)
                            : response.body;
                    } catch (fetchError) {
                        // Wait for download to complete
                        for (let i = 0; i < 30; i++) {
                            await new Promise(resolve => setTimeout(resolve, 1000));
                            if (fsSync.existsSync(filepath)) {
                                const stats = fsSync.statSync(filepath);
                                if (stats.size > 0) {
                                    shouldDownload = false; // Switch to file mode
                                    downloadedFile = filepath;
                                    break;
                                }
                            }
                        }

                        if (!downloadedFile) throw fetchError;
                    }
                } else {
                    audioStream = streamUrl_final;
                }

                // If streaming failed and we got a downloaded file, skip to file playback
                if (!audioStream && downloadedFile) {
                    shouldDownload = false; // Fall through to file playback
                } else if (audioStream) {
                    // Create FFmpeg process for streaming
                    const seekArgs = resumeFromMs > 0
                        ? ['-ss', (resumeFromMs / 1000).toFixed(3)]
                        : [];

                    const ffmpegProcess = playbackMetrics.createFFmpeg(prism.FFmpeg, {
                        command: ffmpegPath,
                        args: [
                            ...seekArgs,  // Add seek if resuming
                            '-analyzeduration', '0',
                            '-loglevel', '0',
                            '-i', 'pipe:0',
                            '-f', 's16le',
                            '-ar', '48000',
                            '-ac', '2'
                        ]
                    });

                    ffmpegProcess.on('error', (err) => {
                        if (err.message && err.message.includes('Premature close')) return;
                        console.error('❌ FFmpeg streaming error:', err.message);
                    });

                    audioStream.pipe(ffmpegProcess);

                    this.resource = createAudioResource(ffmpegProcess, {
                        inputType: StreamType.Raw,
                        inlineVolume: true,
                        metadata: {
                            title: this.currentTrack.title,
                            url: this.currentTrack.url,
                            duration: streamInfo.duration || this.currentTrack.duration,
                            bitrate: streamInfo.bitrate || 128
                        }
                    });
                }
            }

            // File playback mode (either pre-downloaded or fallback from streaming)
            if (!shouldDownload && downloadedFile) {
                console.log(`🎵 Playing from cached file: ${path.basename(downloadedFile)} (seek: ${resumeFromMs}ms)`);

                const seekArgs = resumeFromMs > 0
                    ? ['-ss', (resumeFromMs / 1000).toFixed(3)]
                    : [];

                const ffmpegProcess = playbackMetrics.createFFmpeg(prism.FFmpeg, {
                    command: ffmpegPath,
                    args: [
                        ...seekArgs,  // Add seek BEFORE input for faster seeking
                        '-i', downloadedFile,
                        '-analyzeduration', '0',
                        '-loglevel', '0',
                        '-f', 's16le',
                        '-ar', '48000',
                        '-ac', '2'
                    ]
                });

                ffmpegProcess.on('error', (err) => {
                    if (err.message && err.message.includes('Premature close')) return;
                    console.error('❌ FFmpeg playback error:', err.message);
                });

                this.resource = createAudioResource(ffmpegProcess, {
                    inputType: StreamType.Raw,
                    inlineVolume: true,
                    metadata: {
                        title: this.currentTrack.title,
                        url: this.currentTrack.url,
                        duration: (streamInfo && streamInfo.duration) || this.currentTrack.duration,
                        bitrate: (streamInfo && streamInfo.bitrate) || 128
                    }
                });
            }

            // Ensure we have a resource
            if (!this.resource) {
                throw new Error('Failed to create audio resource');
            }

            // Set volume
            if (this.resource.volume) {
                this.resource.volume.setVolume(this.volume / 100);
            }

            // Update track duration from stream info if available
            if (streamInfo && streamInfo.duration && streamInfo.duration > 0) {
                this.currentTrack.duration = streamInfo.duration;
            }

            console.log(`▶️  Playing: ${this.currentTrack.title} (${this.currentTrack.duration}s, offset: ${resumeFromMs}ms)`);

            // Autoplay 3.0: Record track start for recommendation learning
            if (resumeFromMs === 0 && this.currentTrack) {
                try {
                    const UserProfileManager = require('./UserProfileManager');
                    UserProfileManager.recordTrackStart(this, this.currentTrack);
                } catch (_) {}
            }

            if (this._cleanedUp || this.connection?.state?.status !== VoiceConnectionStatus.Ready) throw new Error('Voice connection lost during preparation');
            // Play the resource
            this.cancelPacketProbe?.();
            const resource = this.resource;
            const trace = this.engineTrace;
            if (trace) {
                playbackMetrics.record('resourceReady', trace.id, performance.now() - trace.start);
                this.cancelPacketProbe = require('./services/FirstVoicePacket')(this.connection,
                    () => this.audioPlayer.state.resource === resource && this.currentTrack === trace.track,
                    () => {
                        const now = performance.now();
                        playbackMetrics.record('firstOutgoingPacket', trace.id, now - trace.start);
                        if (trace.commandStart !== undefined) playbackMetrics.record('commandToPacket', trace.id, now - trace.commandStart);
                        if (trace.transition !== undefined) playbackMetrics.record('transitionToPacket', trace.id, now - trace.transition);
                    });
            }
            this.audioPlayer.play(this.resource);
            this.setVoiceChannelStatus(this.currentTrack);

            if (this.pauseReasons.size > 0) {
                console.log(`⏸️  Paused due to: ${Array.from(this.pauseReasons).join(', ')}`);
                this.audioPlayer.pause();
            }

            // Store active stream info for quick resume
            const baseSourceUrl = typeof streamInfo === 'object'
                ? (streamInfo.rawUrl || streamInfo.url || (typeof streamUrl_final === 'string' ? streamUrl_final : null))
                : streamUrl_final;

            this.activeStreamInfo = {
                trackKey: this.getTrackCacheKey(this.currentTrack),
                platform: this.currentTrack.platform,
                fetchedAt: Date.now(),
                resumeSupported: typeof streamInfo === 'object' ? Boolean(streamInfo.canSeek) : false,
                baseUrl: baseSourceUrl,
                info: typeof streamInfo === 'object' ? streamInfo : { url: streamUrl_final }
            };

            // Cache current stream for future resume attempts
            this.currentTrackCache = this.activeStreamInfo;

            // Schedule watchdog to ensure proper completion and prevent premature transitions
            this.scheduleTrackWatchdog(streamInfo);

            this.startStateSync();
            await this.persistState(resumeFromMs > 0 ? 'resume-playback' : 'play');

            // Background next-track & autoplay preparation
            this.prepareNextTrack();

            return { success: true, track: this.currentTrack };

        } catch (error) {
            // Clean up downloaded file on error
            if (this.currentDownloadedFile) {
                await this.deleteDownloadedFile(this.currentDownloadedFile);
                this.currentDownloadedFile = null;
            }

            const errorMsg = await ErrorHandler.handle(error, this.guild.id, 'MusicPlayer.play');
            await this.handleError(error, errorMsg);
            return { success: false, message: errorMsg };
        }
    }

    scheduleTrackWatchdog(streamInfo = null) {
        if (this.trackTimer) {
            clearTimeout(this.trackTimer);
        }

        const streamDuration = streamInfo && Number(streamInfo.duration) > 0 ? Number(streamInfo.duration) : null;
        const trackDuration = this.currentTrack && Number(this.currentTrack.duration) > 0 ? Number(this.currentTrack.duration) : null;
        const durationSeconds = streamDuration || trackDuration;

        if (durationSeconds && durationSeconds > 0) {
            // Calculate remaining time considering the start offset (in seconds)
            const startOffsetSeconds = Math.floor((this.currentTrackStartOffsetMs || 0) / 1000);
            const remainingSeconds = Math.max(1, durationSeconds - startOffsetSeconds);

            this.expectedTrackEndTs = Date.now() + (remainingSeconds * 1000);
            // Add 4 seconds buffer, but ensure minimum 5 seconds timeout
            const timeoutMs = Math.max(remainingSeconds * 1000 + 4000, 5000);

            console.log(`🕒 Track watchdog: ${remainingSeconds}s remaining (${durationSeconds}s total, ${startOffsetSeconds}s offset)`);
            this.trackTimer = setTimeout(() => this.ensureTrackCompletion(), timeoutMs);
        } else {
            // Fallback watchdog: check every 5 minutes for streams without known duration
            this.expectedTrackEndTs = null;
            this.trackTimer = setTimeout(() => this.ensureTrackCompletion(), 5 * 60 * 1000);
        }
    }

    getTrackCacheKey(track) {
        if (!track) return null;
        return track.id || track.url || `${track.title}-${track.duration}`;
    }

    getCachedStreamForCurrentTrack(seekSeconds) {
        if (!this.currentTrackCache) return null;
        const key = this.getTrackCacheKey(this.currentTrack);
        if (!key || this.currentTrackCache.trackKey !== key) return null;
        if (!this.currentTrackCache.resumeSupported || !this.currentTrackCache.baseUrl) return null;
        const seekUrl = this.applySeekToUrl(this.currentTrackCache.baseUrl, seekSeconds);
        if (!seekUrl) return null;

        return {
            ...this.currentTrackCache.info,
            url: seekUrl,
            canSeek: true,
            fromCache: true,
            duration: this.currentTrackCache.info?.duration || this.currentTrack.duration
        };
    }

    applySeekToUrl(baseUrl, seekSeconds) {
        if (!baseUrl) return null;
        if (seekSeconds <= 0) return baseUrl;

        let url = baseUrl.replace(/(&|\?)begin=\d+/g, '');
        url = url.replace(/(&|\?)start=\d+/g, '');

        const isYouTubeStream = /googlevideo\.com/i.test(url);
        if (!isYouTubeStream) {
            // TODO: add support for other providers when available
            return null;
        }

        const separator = url.includes('?') ? '&' : '?';
        const startMs = Math.max(0, Math.floor(seekSeconds * 1000));
        return `${url}${separator}begin=${startMs}`;
    }

    ensureTrackCompletion() {
        if (!this.currentTrack) {
            this.trackTimer = null;
            return;
        }

        const status = this.audioPlayer.state?.status;

        if (status === AudioPlayerStatus.Playing) {
            const playbackMs = this.lavalinkPlayer ? (this.lavalinkPlayer.position || 0) : (this.resource?.playbackDuration || 0);
            const durationMs = (Number(this.currentTrack.duration) || 0) * 1000;

            if (durationMs > 0 && playbackMs + 1500 < durationMs) {
                const remainingMs = Math.max(durationMs - playbackMs, 2000);
                this.trackTimer = setTimeout(() => this.ensureTrackCompletion(), remainingMs);
                return;
            }

            // Gracefully stop to emit Idle and let lifecycle handler run
            if (!this.pendingEndReason) {
                this.pendingEndReason = 'watchdog';
            }
            this.audioPlayer.stop();
            this.trackTimer = null;
            return;
        }

        if (status === AudioPlayerStatus.Idle || status === AudioPlayerStatus.AutoPaused) {
            // Idle handler will take care, nothing to do
            this.trackTimer = null;
            return;
        }

        // Unknown state, keep watching
        this.trackTimer = setTimeout(() => this.ensureTrackCompletion(), 2000);
    }

    onPlayerIdle(trigger = 'idle') {
        if (this.isTransitioning || this._skipInFlight || this.skipRequested) return;
        const reason = this.consumePendingEndReason(trigger);
        const track = this.currentTrack;

        // Slight delay to allow playback stats to finalize
        setTimeout(() => {
            if (this.isTransitioning || this._skipInFlight || this.skipRequested) return;
            if (this.currentTrack !== track || this.state === PlayerState.DISCONNECTED) return;
            this.handleTrackEnd(reason).catch(console.error);
        }, 60);
    }

    consumePendingEndReason(defaultReason = 'idle') {
        const reason = this.pendingEndReason || defaultReason;
        this.pendingEndReason = null;
        return reason;
    }

    pause(reason = 'manual') {
        if (reason === 'manual' || reason === 'user') {
            this.state = PlayerState.USER_PAUSED;
        }
        return this.pauseFor(reason);
    }

    resume(reason = 'manual') {
        if (reason === 'manual' || reason === 'user') {
            this.state = PlayerState.PLAYING;
            this.pauseReasons.delete('user');
            this.pauseReasons.delete('manual');
        }
        return this.resumeFor(reason);
    }

    pauseFor(reason = null) {
        if (reason) {
            this.pauseReasons.add(reason);
            this.scheduleStatePersist('pause-update', 200);
            if (reason === 'empty_vc' || reason === 'alone') {
                this.state = PlayerState.EMPTY_VC_PAUSED;
            } else if (reason === 'user' || reason === 'manual') {
                this.state = PlayerState.USER_PAUSED;
            }
        }

        if (this.lavalinkPlayer) {
            this.lavalinkPlayer.setPaused(true);
            this.paused = true;
            this.scheduleStatePersist('pause', 0);
            return true;
        }

        const status = this.audioPlayer.state.status;
        if (status === AudioPlayerStatus.Paused) {
            this.paused = true;
            this.scheduleStatePersist('pause', 0);
            return true;
        }

        if (status === AudioPlayerStatus.Playing) {
            const paused = this.audioPlayer.pause();
            if (paused) {
                this.paused = true;
                this.scheduleStatePersist('pause', 0);
                return true;
            }
        }

        return false;
    }

    resumeFor(reason = null) {
        if (reason) {
            this.pauseReasons.delete(reason);
            this.scheduleStatePersist('resume-update', 200);
        }

        if (this.pauseReasons.size > 0) {
            return false;
        }

        this.state = PlayerState.PLAYING;

        if (this.lavalinkPlayer) {
            this.lavalinkPlayer.setPaused(false);
            this.paused = false;
            this.scheduleStatePersist('resume', 0);
            return true;
        }

        const status = this.audioPlayer.state.status;
        if (status === AudioPlayerStatus.Paused) {
            const resumed = this.audioPlayer.unpause();
            if (resumed) {
                this.paused = false;
                this.scheduleStatePersist('resume', 0);
                return true;
            }
            return false;
        }

        if (status === AudioPlayerStatus.Playing) {
            this.paused = false;
            this.scheduleStatePersist('resume', 0);
            return true;
        }

        return false;
    }

    startInactivityTimer() {
        this.handleEmptyVC('inactivity_timer');
    }

    clearInactivityTimer(shouldResume = true) {
        if (this.emptyVcTimer) {
            clearTimeout(this.emptyVcTimer);
            this.emptyVcTimer = null;
        }
        if (this.inactivityTimer) {
            clearTimeout(this.inactivityTimer);
            this.inactivityTimer = null;
        }
        this.clearIdleDisconnectTimer(false);

        if (shouldResume) {
            this.handleHumanListenerReturned();
        } else {
            this.pauseReasons.delete('alone');
            this.pauseReasons.delete('empty_vc');
        }
    }

    /**
     * Starts the 3-minute idle countdown for non-premium / non-24/7 guilds.
     * If no new music action occurs within timeoutMs, the bot disconnects from the voice channel.
     * @param {number} [durationMs]
     */
    startIdleDisconnectTimer(durationMs = null) {
        const guildId = this.guild?.id || 'unknown';
        const timeoutMs = durationMs !== null && durationMs !== undefined
            ? Number(durationMs)
            : (Number(config.freeVcIdleTimeout) || this.FREE_VC_IDLE_TIMEOUT || 180000);
        const timeoutSeconds = Math.round(timeoutMs / 1000);

        // Cancel any existing idle timer for this guild first (safety: only ONE per guild)
        this.clearIdleDisconnectTimer(false);

        // Do NOT apply idle disconnect to Premium 24/7 mode
        if (this.is247Enabled()) {
            return;
        }

        // Do NOT start if player was stopped by user or is disconnected
        if (this.state === PlayerState.STOPPED_BY_USER || this.state === PlayerState.DISCONNECTED || this.state === PlayerState.DESTROYED) {
            return;
        }

        // Do NOT start if play request is in flight, track loading, queue has tracks, active track, transitioning, or playlist processing
        if (this.pendingPlayCount > 0 ||
            this.state === PlayerState.LOADING_TRACK ||
            this.state === PlayerState.CONNECTING ||
            this.state === PlayerState.RESOLVING ||
            this.state === PlayerState.SEARCHING ||
            this.queue.length > 0 ||
            this.currentTrack ||
            this.isTransitioning ||
            this.isProcessingPlaylist) {
            return;
        }

        console.log(`[VC] Free server idle timer started — ${timeoutSeconds}s`);
        try {
            diagnostics.log('AUTOLEAVE_TIMER_SCHEDULED', {
                guildId,
                sessionId: this.sessionId,
                sessionGeneration: this.sessionGeneration,
                playerState: this.state,
                details: { timeoutMs, timeoutSeconds, type: 'free_idle' }
            });
        } catch (_) {}

        const capturedGen = this.sessionGeneration;
        const timer = setTimeout(() => {
            this.idleDisconnectTimer = null;
            MusicPlayer.idleTimers.delete(guildId);

            if (this.sessionGeneration !== capturedGen || this._cleanedUp || this.state === PlayerState.DESTROYED) {
                return;
            }

            // Re-verify conditions before disconnecting
            if (this.pendingPlayCount > 0 ||
                this.state === PlayerState.LOADING_TRACK ||
                this.state === PlayerState.CONNECTING ||
                this.state === PlayerState.PLAYING ||
                this.queue.length > 0 ||
                this.currentTrack ||
                this.isTransitioning ||
                this.isProcessingPlaylist) {
                return;
            }
            if (this.is247Enabled()) {
                return;
            }

            console.log('[VC] Free server idle timeout reached — disconnecting');
            try {
                diagnostics.log('AUTOLEAVE_EXECUTED', {
                    guildId,
                    sessionId: this.sessionId,
                    sessionGeneration: capturedGen,
                    playerState: this.state,
                    details: { reason: 'free_idle_timeout_reached' }
                });
            } catch (_) {}

            this.setVoiceChannelStatus('').catch(() => {});
            this.cleanup();
            const client = this.guild?.client;
            if (client?.players) {
                client.players.delete(guildId);
            }
        }, timeoutMs);

        this.idleDisconnectTimer = timer;
        MusicPlayer.idleTimers.set(guildId, timer);
    }

    /**
     * Clears the idle disconnect timer for this guild.
     * @param {boolean} [playbackResumed=false] If true and a timer was active, logs cancellation
     */
    clearIdleDisconnectTimer(playbackResumed = false) {
        const guildId = this.guild?.id || 'unknown';
        const hadTimer = Boolean(this.idleDisconnectTimer || MusicPlayer.idleTimers.has(guildId));

        if (this.idleDisconnectTimer) {
            clearTimeout(this.idleDisconnectTimer);
            this.idleDisconnectTimer = null;
        }

        const staticTimer = MusicPlayer.idleTimers.get(guildId);
        if (staticTimer) {
            clearTimeout(staticTimer);
            MusicPlayer.idleTimers.delete(guildId);
        }

        if (hadTimer) {
            try {
                diagnostics.log('AUTOLEAVE_TIMER_CANCELLED', {
                    guildId,
                    sessionId: this.sessionId,
                    sessionGeneration: this.sessionGeneration,
                    details: { playbackResumed, reason: playbackResumed ? 'playback_resumed' : 'timer_cleared' }
                });
            } catch (_) {}

            if (playbackResumed) {
                console.log('[VC] Free server idle timer cancelled — playback resumed');
            }
        }
    }

    stop() {
        this.state = PlayerState.STOPPED_BY_USER;
        this.queueGeneration = (this.queueGeneration || 0) + 1;
        this._reprepareQueued = false;
        this.preloadingQueue = [];
        if (this.preloadedStreams?.clear) {
            this.preloadedStreams.clear();
        }
        if (this.emptyVcTimer) {
            clearTimeout(this.emptyVcTimer);
            this.emptyVcTimer = null;
        }
        this.stopPeriodicSafetyCheck();
        this.clearInactivityTimer(false);
        this.clearIdleDisconnectTimer(false);
        this.pauseReasons.clear();
        this.paused = false;

        this.stopStateSync();
        if (this.guild?.id) {
            if (this.is247Enabled()) {
                this.persistState('247_stop').catch(() => {});
            } else {
                PlayerStateManager.removeState(this.guild.id).catch(() => { });
            }
        }

        // Clear track timer
        if (this.trackTimer) {
            clearTimeout(this.trackTimer);
            this.trackTimer = null;
        }

        // Clean up current downloaded file
        if (this.currentDownloadedFile) {
            this.deleteDownloadedFile(this.currentDownloadedFile);
            this.currentDownloadedFile = null;
        }

        // Clean up all downloaded files
        for (const filepath of this.downloadedFiles) {
            this.deleteDownloadedFile(filepath);
        }
        this.downloadedFiles.clear();

        this.queue = [];
        this.currentTrack = null;
        this.pendingEndReason = 'stop';
        this.stopRequested = true;
        this.currentTrackStartOffsetMs = 0;
        this.lastPlaybackPosition = 0;

        if (this.lavalinkPlayer) {
            try { this.lavalinkPlayer.stopTrack(); } catch (_) {}
        }
        this.audioPlayer.stop(true);

        // Disable controls on current player message (keep completed history visible!)
        if (this.nowPlayingMessage) {
            const embedManager = global.clients?.musicEmbedManager || (this.guild?.client?.musicEmbedManager);
            if (embedManager) {
                embedManager.createControlButtons(this, true).then(disabledButtons => {
                    this.nowPlayingMessage?.edit({ components: disabledButtons }).catch(() => {});
                }).catch(() => {});
            }
        }

        if (this.is247Enabled()) {
            this.setVoiceChannelStatus('24/7 Music');
        } else {
            this.setVoiceChannelStatus('');
            this.disconnect();
        }
    }

    skip(skipperId = null) {
        if (this.currentTrack) {
            // Level 2 Listener Safety Check (Spec 22)
            const humanCount = this.getHumanListenerCount();
            if (humanCount === 0) {
                console.log(`[PLAYER] Guild ${this.guild?.id}: skip blocked — no human listeners, queue frozen`);
                this.state = PlayerState.EMPTY_VC_PAUSED;
                this.handleEmptyVC('skip_empty_vc');
                return false;
            }

            if (skipperId && skipperId !== this.guild?.client?.user?.id) {
                this.sessionUserId = String(skipperId);
            }

            // Clear track timer
            if (this.trackTimer) {
                clearTimeout(this.trackTimer);
                this.trackTimer = null;
            }

            if (this._skipInFlight) {
                return true;
            }

            // Ensure a stuck transition flag never swallows a manual skip
            if (this.isTransitioning) {
                this.isTransitioning = false;
            }

            this.pendingEndReason = 'skip';
            this.skipRequested = true;
            this.stopRequested = false;
            this.state = PlayerState.PLAYING;
            this._skipInFlight = true;

            // Only stop Lavalink track explicitly when nothing is queued next;
            // otherwise playTrack() atomically replaces the active track without a PATCH race.
            if (this.lavalinkPlayer && this.queue.length === 0 && !this.autoplay) {
                try { Promise.resolve(this.lavalinkPlayer.stopTrack()).catch(() => {}); } catch (_) {}
            }
            if (this.backend !== 'lavalink') {
                try { this.audioPlayer.stop(true); } catch (_) {}
            }

            // Immediately transition to next track in queue
            this.handleTrackEnd('skip')
                .catch(err => {
                    console.error('[MusicPlayer] Error during skip transition:', err);
                })
                .finally(() => {
                    this._skipInFlight = false;
                });

            this.scheduleStatePersist('skip', 0);
            return true;
        }
        return false;
    }

    async previous() {
        if (this.previousTracks.length > 0) {
            // Level 2 Listener Safety Check (Spec 24)
            const humanCount = this.getHumanListenerCount();
            if (humanCount === 0) {
                console.log(`[PLAYER] Guild ${this.guild?.id}: previous blocked — no human listeners`);
                this.state = PlayerState.EMPTY_VC_PAUSED;
                this.handleEmptyVC('previous_empty_vc');
                return false;
            }

            const prevTrack = this.previousTracks.pop();
            if (this.currentTrack) {
                this.queue.unshift(this.currentTrack);
            }
            this.currentTrack = prevTrack;
            if (this.lavalinkPlayer) {
                try { this.lavalinkPlayer.stopTrack(); } catch (_) {}
            }
            this.isTransitioning = true;
            try {
                await this.play(null, 0);
                const MusicEmbedManager = require('./MusicEmbedManager');
                if (global.clients && global.clients.musicEmbedManager) {
                    await global.clients.musicEmbedManager.sendNewNowPlayingEmbed(this, this.currentTrack);
                }
            } finally {
                this.isTransitioning = false;
            }
            this.scheduleStatePersist('previous', 0);
            return true;
        }
        return false;
    }

    async seek(seconds) {
        if (!this.currentTrack) return false;
        const seekMs = Math.max(0, Math.floor(seconds * 1000));

        if (this.lavalinkPlayer) {
            await this.lavalinkPlayer.seekTo(seekMs).catch(() => {});
            this.lastPlaybackPosition = seekMs;
            if (this.nowPlayingMessage && this.guild?.client?.musicEmbedManager) {
                await this.guild.client.musicEmbedManager.updateNowPlayingEmbed(this).catch(() => {});
            }
            return true;
        }

        await this.play(null, seekMs);
        if (this.nowPlayingMessage && this.guild?.client?.musicEmbedManager) {
            await this.guild.client.musicEmbedManager.updateNowPlayingEmbed(this).catch(() => {});
        }
        return true;
    }

    setVolume(volume) {
        this.volume = Math.max(0, Math.min(100, volume));
        if (this.lavalinkPlayer) {
            try { this.lavalinkPlayer.setGlobalVolume(this.volume); } catch (_) {}
        }
        if (this.resource && this.resource.volume) {
            this.resource.volume.setVolume(this.volume / 100);
        }
        this.scheduleStatePersist('volume', 200);
        return this.volume;
    }

    shuffleQueue() {
        if (this.queue.length > 1) {
            for (let i = this.queue.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
            }
            this.scheduleStatePersist('shuffle-queue', 200);
            try { require('./services/QueueService').notifyQueueChanged(this.guild?.id); } catch (_) {}
            return true;
        }
        return false;
    }

    setLoop(mode) {
        // mode: false, 'track', 'queue'
        this.loop = mode;
        this.scheduleStatePersist('loop', 200);
        return this.loop;
    }

    setShuffle(enabled) {
        this.shuffle = enabled;
        this.scheduleStatePersist('shuffle-toggle', 200);
        return this.shuffle;
    }

    /**
     * Sends a friendly, non-technical warning when a track is skipped due to error/stuck.
     */
    async notifyTrackSkipped(trackTitle, reason) {
        try {
            if (!this.textChannel || typeof this.textChannel.send !== 'function') return;
            const MusicEmbedManager = require('./MusicEmbedManager');
            const ui = require('../ui/components');
            const safeTitle = String(trackTitle || 'Current track').slice(0, 80);
            const msg = await this.textChannel.send(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Track Skipped',
                message: `**${safeTitle}**\n${reason}`
            })).catch(() => null);
            if (msg) MusicEmbedManager.scheduleMessageDeletion(msg, 8000);
        } catch (_) {}
    }

    /**
     * Applies a Lavalink v4 audio filter preset or clears active filters.
     * @param {string|null} filterName - 'bassboost' | 'nightcore' | '8d' | 'vaporwave' | 'karaoke' | 'tremolo' | 'off' | null
     * @returns {Promise<{ success: boolean, filter: string|null, message?: string }>}
     */
    async setFilter(filterName) {
        const normalized = filterName ? String(filterName).toLowerCase().trim() : 'off';
        const presets = {
            off: {},
            none: {},
            clear: {},
            bassboost: {
                equalizer: [
                    { band: 0, gain: 0.25 },
                    { band: 1, gain: 0.2 },
                    { band: 2, gain: 0.15 },
                    { band: 3, gain: 0.08 }
                ]
            },
            nightcore: {
                timescale: { speed: 1.2, pitch: 1.2, rate: 1.0 }
            },
            vaporwave: {
                timescale: { speed: 0.85, pitch: 0.8, rate: 1.0 }
            },
            '8d': {
                rotation: { rotationHz: 0.2 }
            },
            karaoke: {
                karaoke: { level: 1.0, monoLevel: 1.0, filterBand: 220.0, filterWidth: 100.0 }
            },
            tremolo: {
                tremolo: { frequency: 4.0, depth: 0.6 }
            }
        };

        if (!(normalized in presets)) {
            return { success: false, filter: this.currentFilter, message: 'Unsupported audio filter preset.' };
        }

        const isClearing = normalized === 'off' || normalized === 'none' || normalized === 'clear';
        this.currentFilter = isClearing ? null : normalized;

        if (this.lavalinkPlayer && typeof this.lavalinkPlayer.setFilters === 'function') {
            try {
                await this.lavalinkPlayer.setFilters(presets[normalized]);
            } catch (err) {
                return { success: false, filter: this.currentFilter, message: 'Failed to apply filter on audio node.' };
            }
        }

        this.scheduleStatePersist('filter', 200);
        if (this.nowPlayingMessage && this.guild?.client?.musicEmbedManager) {
            await this.guild.client.musicEmbedManager.updateNowPlayingEmbed(this).catch(() => {});
        }
        return { success: true, filter: this.currentFilter };
    }

    clearQueue() {
        const cleared = this.queue.length;
        this.queue = [];
        this.queueGeneration = (this.queueGeneration || 0) + 1;
        this._reprepareQueued = false;
        this.preloadingQueue = [];
        if (this.preloadedStreams?.clear) {
            this.preloadedStreams.clear();
        }
        console.log(`[QueueEngine] Queue cleared (${cleared} tracks); cancelled background jobs (gen=${this.queueGeneration})`);
        this.scheduleStatePersist('clear-queue', 0);
        try { require('./services/QueueService').notifyQueueChanged(this.guild?.id); } catch (_) {}
        return cleared;
    }

    removeFromQueue(index) {
        if (index >= 0 && index < this.queue.length) {
            const removed = this.queue.splice(index, 1)[0];
            this.scheduleStatePersist('queue-remove', 200);
            try { require('./services/QueueService').notifyQueueChanged(this.guild?.id); } catch (_) {}
            return removed;
        }
        return null;
    }

    moveInQueue(from, to) {
        if (from >= 0 && from < this.queue.length && to >= 0 && to < this.queue.length) {
            const track = this.queue.splice(from, 1)[0];
            this.queue.splice(to, 0, track);
            this.scheduleStatePersist('queue-move', 200);
            try { require('./services/QueueService').notifyQueueChanged(this.guild?.id); } catch (_) {}
            return true;
        }
        return false;
    }

    getQueue() {
        return {
            current: this.currentTrack,
            queue: this.queue,
            previous: this.previousTracks,
            totalTracks: (this.currentTrack ? 1 : 0) + this.queue.length,
            duration: this.getTotalDuration(),
        };
    }

    getTotalDuration() {
        let total = 0;
        if (this.currentTrack && this.currentTrack.duration) {
            total += this.currentTrack.duration;
        }
        this.queue.forEach(track => {
            if (track.duration) total += track.duration;
        });
        return total;
    }

    getCurrentTime() {
        if (this.lavalinkPlayer) return Math.max(0, this.lavalinkPlayer.position || 0);
        const playbackDuration = this.audioPlayer?.state?.resource?.playbackDuration;
        if (typeof playbackDuration === 'number' && Number.isFinite(playbackDuration)) {
            return this.currentTrackStartOffsetMs + playbackDuration;
        }

        if (!this.startTime) return this.currentTrackStartOffsetMs;
        if (this.paused) {
            return this.currentTrackStartOffsetMs + this.pausedTime;
        }
        return this.currentTrackStartOffsetMs + (Date.now() - this.startTime) + this.pausedTime;
    }

    // Timer-based track completion - no more unreliable Idle events!

    async handleTrackEnd(reason = 'idle') {
        if (this.isTransitioning) {
            return;
        }

        if (this.state === PlayerState.STOPPED_BY_USER || this.stopRequested) {
            return;
        }

        this.isTransitioning = true;
        const endedAt = performance.now();

        try {
            if (this.trackTimer) {
                clearTimeout(this.trackTimer);
                this.trackTimer = null;
            }

            const finishedTrack = this.currentTrack;
            const playbackMs = this.resource?.playbackDuration || 0;
            const totalPlaybackMs = this.currentTrackStartOffsetMs + playbackMs;
            this.lastPlaybackPosition = totalPlaybackMs;
            const durationMs = finishedTrack && Number(finishedTrack.duration) > 0 ? Number(finishedTrack.duration) * 1000 : 0;
            const manualSkip = reason === 'skip' || reason === 'stop' || this.skipRequested || this.pendingEndReason === 'skip';
            const endedUnexpectedly = Boolean(finishedTrack) && !manualSkip && reason !== 'complete' && durationMs > 0 && totalPlaybackMs + 1500 < durationMs;

            if (endedUnexpectedly) {
                this.currentTrackRetries += 1;
                if (this.currentTrackRetries <= 2) {
                    // Attempt to resume the same track from the last known position
                    await this.play(null, totalPlaybackMs);
                    return;
                } else {
                }
            } else {
                this.currentTrackRetries = 0;
            }

            if (!finishedTrack) {
                this.resource = null;
                return;
            }

            // Autoplay 3.0: Record playback outcome for online recommendation learning
            try {
                const UserProfileManager = require('./UserProfileManager');
                UserProfileManager.recordPlaybackResult(
                    this,
                    finishedTrack,
                    reason,
                    totalPlaybackMs,
                    durationMs
                );
            } catch (profileErr) {
                // Online learning errors must never crash or interrupt playback
            }

            this.previousTracks.push(finishedTrack);
            if (this.previousTracks.length > 50) {
                this.previousTracks.shift();
            }

            // Clean up resources for the completed track without touching upcoming queue metadata
            await this.cleanupCompletedTrackResources(finishedTrack);
            try { require('./services/QueueService').notifyQueueChanged(this.guild?.id); } catch (_) {}

            // Level 2 Listener Safety Check (Spec 6, 23, 41)
            const humanCount = this.getHumanListenerCount();
            if (humanCount === 0) {
                console.log(`[PLAYER] Guild ${this.guild?.id}: playback paused — no human listeners`);
                console.log(`[PLAYER] Guild ${this.guild?.id}: queue frozen`);
                this.state = PlayerState.EMPTY_VC_PAUSED;
                this.handleEmptyVC('track_end');
                return;
            }

            if (this.loop === 'track' && !['skip', 'error', 'stuck', 'loadFailed'].includes(reason)) {
                // Loop track from beginning
                await this.play(null, 0);
                return;
            }

            if (this.loop === 'queue' && !['error', 'stuck', 'loadFailed'].includes(reason)) {
                this.queue.push(finishedTrack);
            }

            this.resource = null;
            this.expectedTrackEndTs = null;
            this.startTime = null;
            this.pausedTime = 0;
            this.lastPlaybackPosition = 0;
            this.currentTrackStartOffsetMs = 0;
            this.currentTrackCache = null;

            if (this.queue.length > 0) {
                if (this.shuffle) {
                    const randomIndex = Math.floor(Math.random() * this.queue.length);
                    this.currentTrack = this.queue.splice(randomIndex, 1)[0];
                } else {
                    this.currentTrack = this.queue.shift();
                }

                this.transitionStarted = endedAt;
                // Play next track from beginning (cancel any idle timer)
                this.clearIdleDisconnectTimer(true);
                await this.play(null, 0);

                const embedManager = global.clients?.musicEmbedManager || this.guild?.client?.musicEmbedManager;
                if (embedManager && this.currentTrack) {
                    await embedManager.sendNewNowPlayingEmbed(this, this.currentTrack);
                }

                return;
            }

            if (this.autoplay) {
                this.currentTrackRetries = 0;
                await this.handleAutoplay(finishedTrack);
                if (this.currentTrack) {
                    return;
                }
            }

            this.currentTrack = null;
            this.currentTrackCache = null;
            this.currentTrackStartOffsetMs = 0;
            this.isTransitioning = false;

            console.log('[Music] Playback ended — queue empty');

            if (this.is247Enabled()) {
                this.setVoiceChannelStatus('24/7 Music');
            } else {
                this.setVoiceChannelStatus('');
            }

            const MusicEmbedManager = require('./MusicEmbedManager');
            if (global.clients && global.clients.musicEmbedManager) {
                await global.clients.musicEmbedManager.handlePlaybackEnd(this);
            } else {
                await this.showQueueCompleted();
            }

            this.clearInactivityTimer(false);
            if (this.guild?.id) {
                await PlayerStateManager.removeState(this.guild.id);
            }

            // Start 3-minute idle countdown for non-premium servers (if 24/7 is not enabled)
            if (!this.is247Enabled()) {
                this.startIdleDisconnectTimer();
            }
        } finally {
            this.isTransitioning = false;
            this.skipRequested = false;
            this.stopRequested = false;
            this.pendingEndReason = null;
        }
    }

    async handleAutoplay(finishedTrack = null) {
        if (!this.autoplay) return;

        // Level 2 Listener Safety Check (Spec 17)
        const humanCount = this.getHumanListenerCount();
        if (humanCount === 0) {
            console.log(`[PLAYER] Guild ${this.guild?.id}: autoplay dormant — no human listeners`);
            this.state = PlayerState.EMPTY_VC_PAUSED;
            this.handleEmptyVC('autoplay_empty_vc');
            return;
        }

        try {
            // Analyze the most relevant track (finished track, or current track, or last previous track)
            const baseTrack = finishedTrack || this.currentTrack || (this.previousTracks.length > 0 ? this.previousTracks[this.previousTracks.length - 1] : null);
            if (!baseTrack) {
                console.log(chalk.yellow('⚠️ Autoplay: No base track available to find related songs.'));
                return;
            }

            // Check pre-cached recommendation first (0ms latency!)
            const CacheManager = require('./services/CacheManager');
            const key = baseTrack.canonicalId || baseTrack.id || baseTrack.url;
            let selectedTrack = null;
            const cachedRecs = key ? CacheManager.getRecommendation(key) : null;
            if (cachedRecs && cachedRecs.length > 0) {
                selectedTrack = { ...cachedRecs[0] };
            }

            if (!selectedTrack) {
                const AutoplayEngine = require('./AutoplayEngine');
                selectedTrack = await AutoplayEngine.findNextTrack(this, baseTrack);
            }

            if (!selectedTrack) {
                console.log(chalk.yellow('⚠️ Autoplay: No suitable related track found.'));
                return;
            }

            // Assign requester info
            selectedTrack.requestedBy = this.guild.members.me?.user || { id: this.guild.client?.user?.id, username: 'Autoplay' };
            selectedTrack.addedAt = Date.now();

            // Add to queue
            this.queue.push(selectedTrack);

            // Start playing from beginning
            this.currentTrack = this.queue.shift();
            await this.play(null, 0);

            // Send brand-new now playing embed for autoplay track
            const MusicEmbedManager = require('./MusicEmbedManager');
            if (global.clients && global.clients.musicEmbedManager) {
                await global.clients.musicEmbedManager.sendNewNowPlayingEmbed(this, this.currentTrack);
            }

        } catch (error) {
            console.error('❌ Autoplay error:', error.message || error);
        }
    }

    /**
     * Pre-resolves next queue item's metadata and playable mirror in the background.
     * With Lavalink: resolves canonical playable identifier/encoded track without downloading full audio.
     */
    prepareNextTrack() {
        if (this.getHumanListenerCount() === 0) return;

        if (!this.queue || this.queue.length === 0) {
            if (this.autoplay && this.currentTrack) {
                this.prepareAutoplayRecommendation(this.currentTrack);
            }
            return;
        }

        this.prepareUpcoming();
    }

    /**
     * Pre-fetches context-aware autoplay recommendation in background before track ends.
     */
    prepareAutoplayRecommendation(currentTrack) {
        if (!currentTrack || currentTrack._autoplayResolving) return;
        currentTrack._autoplayResolving = true;

        (async () => {
            try {
                const AutoplayEngine = require('./AutoplayEngine');
                const CacheManager = require('./services/CacheManager');
                const candidate = await AutoplayEngine.findNextTrack(this, currentTrack);
                if (candidate) {
                    const key = currentTrack.canonicalId || currentTrack.id || currentTrack.url;
                    if (key) {
                        CacheManager.setRecommendation(key, [candidate]);
                    }
                }
            } catch (_) {
            } finally {
                currentTrack._autoplayResolving = false;
            }
        })();
    }

    async handleError(error, userMessage = null) {
        const MusicEmbedManager = require('./MusicEmbedManager');

        // Try to skip to next track on error
        if (this.queue.length > 0) {
            // Send error to text channel before skipping
            if (this.textChannel) {
                try {
                    const ui = require('../ui/components');
                    await this.textChannel.send(ui.createStatusContainerPayload({
                        state: 'error',
                        title: 'Playback Error',
                        message: typeof userMessage === 'string' && userMessage ? userMessage : `Could not play **${this.currentTrack?.title || 'track'}**; skipping.`
                    }));
                } catch (_) { }
            }
            this.currentTrack = this.queue.shift();
            await this.play(null, 0);
        } else {
            const trackTitle = this.currentTrack?.title;
            this.currentTrack = null;
            if (this.textChannel) {
                try {
                    const ui = require('../ui/components');
                    await this.textChannel.send(ui.createStatusContainerPayload({
                        state: 'error',
                        title: 'Playback Error',
                        message: typeof userMessage === 'string' && userMessage ? userMessage : `Could not play **${trackTitle || 'track'}**.`
                    }));
                } catch (_) { }
            }
        }
    }

    detectPlatform(query) {
        if (!query || typeof query !== 'string') return 'youtube';
        const q = query.trim().toLowerCase();
        if (q.includes('youtube.com') || q.includes('youtu.be')) {
            return 'youtube';
        } else if (q.includes('spotify.com') || q.startsWith('spotify:')) {
            return 'spotify';
        } else if (q.includes('soundcloud.com')) {
            return 'soundcloud';
        } else if (q.match(/^https?:\/\/.*\.(mp3|wav|ogg|flac|m4a|aac|wma|opus|webm|mp4)$/i)) {
            return 'direct';
        }
        return 'youtube'; // Default to YouTube search
    }

    async cleanupCompletedTrackResources(track) {
        if (!track) return;
        try {
            if (this.resource?.playStream && typeof this.resource.playStream.destroy === 'function') {
                this.resource.playStream.destroy();
            }
            if (this.resource && typeof this.resource === 'object') {
                this.resource = null;
            }
            this.activeStreamInfo = null;
            if (this.loop !== 'track') {
                if (track.url) this.preloadedStreams.delete(track.url);
                if (track.playbackUrl) this.preloadedStreams.delete(track.playbackUrl);
                if (this.currentDownloadedFile) {
                    await this.deleteDownloadedFile(this.currentDownloadedFile);
                    this.currentDownloadedFile = null;
                }
            }
            console.log(`[QueueEngine] Cleaned up resources for completed track: ${track.title || 'Unknown'}`);
        } catch (err) {
            console.warn('[QueueEngine] Resource cleanup warning:', err?.message || err);
        }
    }

    async prepareUpcoming() {
        if (this._cleanedUp) return;
        if (this.preparingUpcoming) {
            this._reprepareQueued = true;
            return;
        }
        const gen = this.queueGeneration || 0;
        const depth = Math.max(1, Number(this.preloadDepth) || 2);
        const upcoming = this.queue.slice(0, depth);
        const urls = new Set(upcoming.map(track => track.url));
        const now = Date.now();
        for (const [url, entry] of this.preloadedStreams.entries()) {
            if ((!urls.has(url) && url !== this.currentTrack?.url) || (entry?.expiresAt && entry.expiresAt <= now)) {
                this.preloadedStreams.delete(url);
            }
        }
        while (this.preloadedStreams.size > 5) {
            const oldestKey = this.preloadedStreams.keys().next().value;
            this.preloadedStreams.delete(oldestKey);
        }
        if (upcoming.length === 0) return;

        // Pause background preparation if the buffer is already full
        const alreadyReady = upcoming.filter(t => this.shouldUseLavalink()
            ? (t.encoded && t.preparedUntil && t.preparedUntil > now)
            : (this.preloadedStreams.get(t.url)?.expiresAt > now)).length;
        if (alreadyReady >= upcoming.length) {
            console.log(`[QueueEngine] Buffer full (${alreadyReady}/${depth}); pausing background preparation`);
            return;
        }

        this.preparingUpcoming = true;
        this._reprepareQueued = false;
        try {
            for (const track of upcoming) {
                if (this._cleanedUp || (this.queueGeneration || 0) !== gen) {
                    console.log(`[QueueEngine] Cancelled background preparation (gen=${gen} -> ${this.queueGeneration})`);
                    break;
                }
                if (!this.queue.slice(0, depth).includes(track)) continue;
                if (this.shouldUseLavalink()) {
                    if (track.encoded && track.preparedUntil && track.preparedUntil > Date.now()) continue;
                    const preparation = this.prepareNodeTrack(track);
                    this.nodePreparations.set(track, preparation);
                    try { await preparation; }
                    finally { this.nodePreparations.delete(track); }
                } else {
                    if (this.preloadedStreams.get(track.url)?.expiresAt > Date.now()) continue;
                    await this.preloadTrack(track, gen);
                }
            }
        } catch (err) {
            console.warn('[Playback] Lookahead failed. Playback will resolve on demand:', err?.message || err);
        } finally {
            this.preparingUpcoming = false;
            if (this._reprepareQueued && !this._cleanedUp && (this.queueGeneration || 0) === gen) {
                this._reprepareQueued = false;
                this.prepareUpcoming();
            }
        }
    }

    async prepareNodeTrack(track) {
        if (track.platform === 'spotify' && !track.youtubeUrl) {
            await require('./services/MirrorResolver').resolveMirror(track, this.guild.id);
        }
        let target = track.youtubeUrl || track.playbackUrl || track.url;
        if (!target || /spotify\.com/i.test(target)) {
            if (!track.title) return;
            target = `ytmsearch:${track.title} ${track.primaryArtist || track.artist || ''}`.trim();
        }
        const result = await require('./LavalinkManager').resolve(target);
        const encoded = result?.data?.encoded
            || (Array.isArray(result?.data) ? result.data[0]?.encoded : null)
            || result?.data?.tracks?.[0]?.encoded
            || result?.tracks?.[0]?.encoded;
        if (encoded && !this._cleanedUp &&
            (this.currentTrack === track || this.queue.slice(0, Math.max(2, Number(this.preloadDepth) || 2)).includes(track))) {
            track.encoded = encoded;
            track.preparedUntil = Date.now() + 10 * 60 * 1000;
        }
    }

    // Stream-first preloading system (no full-playlist disk downloads)
    async preloadTrack(track, expectedGeneration = null) {
        if (!track || !track.url) return;
        const gen = expectedGeneration !== null ? expectedGeneration : (this.queueGeneration || 0);
        if (this._cleanedUp || (this.queueGeneration || 0) !== gen) return;

        // Lavalink path: only encode the track, never download audio to disk
        if (this.shouldUseLavalink()) {
            if (track.encoded && track.preparedUntil && track.preparedUntil > Date.now()) return;
            await this.prepareNodeTrack(track);
            return;
        }

        const existing = this.preloadedStreams.get(track.url);
        if (existing && existing.expiresAt > Date.now()) return;
        if (this.preloadingQueue.includes(track.url)) return;

        this.preloadingQueue.push(track.url);

        try {
            let streamUrl;
            let streamInfo;

            const isSpotify = (
                track.platform === 'spotify' ||
                track.requestedSource === 'spotify' ||
                (typeof track.url === 'string' && (track.url.includes('spotify.com') || track.url.startsWith('spotify:')))
            );

            if (isSpotify) {
                const SpotifyManager = require('./SpotifyManager');
                streamUrl = track.playbackUrl || track.youtubeUrl;
                if (!streamUrl || streamUrl.includes('spotify.com')) {
                    streamUrl = await SpotifyManager.resolveYouTubeTrack(track, this.guild?.id);
                }
                if (streamUrl && !streamUrl.includes('spotify.com')) {
                    track.playbackUrl = streamUrl;
                    track.youtubeUrl = streamUrl;
                    track.requestedSource = 'spotify';
                    track.playbackSource = 'youtube';
                    streamInfo = await YouTube.getStream(streamUrl, this.guild.id);
                }
            } else {
                streamUrl = track.url;
                switch (track.platform) {
                    case 'youtube':
                        streamInfo = await YouTube.getStream(streamUrl, this.guild.id);
                        break;
                    case 'soundcloud':
                        streamInfo = await SoundCloud.getStream(streamUrl, this.guild.id);
                        break;
                    case 'direct':
                        streamInfo = await DirectLink.getStream(streamUrl);
                        break;
                }
            }

            if (this._cleanedUp || (this.queueGeneration || 0) !== gen) return;
            if (!this.queue.slice(0, Math.max(1, Number(this.preloadDepth) || 2)).includes(track)) return;

            if (streamInfo) {
                this.preloadedStreams.set(track.url, {
                    expiresAt: Date.now() + 240000, // 4 min stream URL TTL
                    info: streamInfo,
                    track: track,
                    downloaded: false
                });
                console.log(`[QueueEngine] Background prepared stream for: ${track.title}`);
            }
        } catch (error) {
            if (error && error.message) {
                console.warn(`[QueueEngine] Stream preparation failed for ${track.title}:`, error.message);
            }
        } finally {
            const index = this.preloadingQueue.indexOf(track.url);
            if (index > -1) this.preloadingQueue.splice(index, 1);
        }
    }

    getPlatformEmoji(platform) {
        const emojis = {
            youtube: '🔴',
            spotify: '🟢',
            soundcloud: '🟠',
            direct: '🔗'
        };
        return emojis[platform] || '🎵';
    }

    async showQueueCompleted() {
        if (!this.nowPlayingMessage || !this.textChannel) return;

        try {
            const completedTitle = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.queue_completed');
            const completedDesc = await LanguageManager.getTranslation(this.guild.id, 'musicplayer.queue_completed_desc');

            const ui = require('../ui/components');
            await this.nowPlayingMessage.edit(ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.music,
                title: completedTitle || 'Queue ended',
                message: completedDesc || 'There are no more songs in the queue.'
            }));

        } catch (error) {
            // Message might be deleted, clear reference
            this.nowPlayingMessage = null;
        }
    }

    serializeTrack(track) {
        if (!track) return null;

        const requester = track.requestedBy || null;
        const requesterId = requester?.id || track.requesterId || null;
        const requesterTag = requester?.tag || requester?.user?.tag || track.requesterTag || null;

        return {
            id: track.id || null,
            title: track.title || null,
            url: track.url || null,
            duration: typeof track.duration === 'number' ? track.duration : Number(track.duration) || null,
            thumbnail: track.thumbnail || null,
            artist: track.artist || null,
            primaryArtist: track.primaryArtist || track.artist || null,
            artists: track.artists || (track.artist ? [track.artist] : []),
            album: track.album || null,
            platform: track.platform || null,
            requestedSource: track.requestedSource || track.platform || 'youtube',
            metadataSource: track.metadataSource || track.platform || 'youtube',
            playbackSource: track.playbackSource || track.sourcePlatform || 'youtube',
            sourcePlatform: track.sourcePlatform || track.playbackSource || 'youtube',
            spotifyId: track.spotifyId || track.spotifyTrackId || null,
            spotifyTrackId: track.spotifyTrackId || track.spotifyId || null,
            uploader: track.uploader || null,
            youtubeUrl: track.youtubeUrl || null,
            soundcloudUrl: track.soundcloudUrl || null,
            spotifyUrl: track.spotifyUrl || null,
            isLive: track.isLive || track.live || false,
            addedAt: track.addedAt || Date.now(),
            requesterId,
            requesterTag,
            extra: track.extra || null
        };
    }

    deserializeTrack(data) {
        if (!data) return null;

        const track = {
            id: data.id || null,
            title: data.title || null,
            url: data.url || null,
            duration: typeof data.duration === 'number' ? data.duration : Number(data.duration) || null,
            thumbnail: data.thumbnail || null,
            artist: data.artist || null,
            album: data.album || null,
            platform: data.platform || null,
            requestedSource: data.requestedSource || data.platform || 'youtube',
            metadataSource: data.metadataSource || data.platform || 'youtube',
            playbackSource: data.playbackSource || data.sourcePlatform || 'youtube',
            sourcePlatform: data.sourcePlatform || data.playbackSource || 'youtube',
            spotifyId: data.spotifyId || data.spotifyTrackId || null,
            spotifyTrackId: data.spotifyTrackId || data.spotifyId || null,
            primaryArtist: data.primaryArtist || data.artist || null,
            artists: data.artists || (data.artist ? [data.artist] : []),
            uploader: data.uploader || null,
            youtubeUrl: data.youtubeUrl || null,
            soundcloudUrl: data.soundcloudUrl || null,
            spotifyUrl: data.spotifyUrl || null,
            isLive: Boolean(data.isLive),
            addedAt: data.addedAt || Date.now(),
            extra: data.extra || null
        };

        if (data.requesterId) {
            const cachedMember = this.guild?.members?.cache?.get?.(data.requesterId) || null;
            track.requestedBy = cachedMember || { id: data.requesterId, tag: data.requesterTag || data.requesterId };
            track.requesterId = data.requesterId;
            track.requesterTag = data.requesterTag || null;
        }

        return track;
    }

    serializeState() {
        const guildId = this.guild?.id;
        if (!guildId) return null;

        return {
            guildId,
            voiceChannelId: this.voiceChannel?.id || null,
            textChannelId: this.textChannel?.id || null,
            currentTrack: this.serializeTrack(this.currentTrack),
            queue: this.queue.map(track => this.serializeTrack(track)).filter(Boolean),
            previousTracks: this.previousTracks.slice(-10).map(track => this.serializeTrack(track)).filter(Boolean),
            volume: this.volume,
            loop: this.loop,
            shuffle: this.shuffle,
            autoplay: this.autoplay,
            paused: this.paused,
            pauseReasons: Array.from(this.pauseReasons || []),
            playbackPositionMs: this.getCurrentTime() || 0,
            currentTrackStartOffsetMs: this.currentTrackStartOffsetMs || 0,
            lastPlaybackPosition: this.lastPlaybackPosition || 0,
            requesterId: this.requesterId || null,
            nowPlayingMessageId: this.nowPlayingMessage?.id || null,
            nowPlayingChannelId: this.nowPlayingMessage?.channelId || this.textChannel?.id || null,
            sessionId: this.sessionId,
            downloadedFiles: Array.from(this.downloadedFiles || [])
                .filter(Boolean)
                .map(filepath => path.resolve(filepath)),
            currentDownloadedFile: this.currentDownloadedFile ? path.resolve(this.currentDownloadedFile) : null,
            updatedAt: Date.now()
        };
    }

    async restoreFromState(state) {
        if (!state || !this.guild?.id) return;
        this.stopStateSync();
        this.pauseReasons = new Set();
        this.preloadedStreams.clear();
        this.preloadingQueue = [];

        this.volume = typeof state.volume === 'number' ? state.volume : this.volume;
        this.loop = state.loop ?? false;
        this.shuffle = state.shuffle ?? false;
        this.autoplay = state.autoplay ?? false;
        this.requesterId = state.requesterId || this.requesterId;

        this.previousTracks = (state.previousTracks || [])
            .map(serialized => this.deserializeTrack(serialized))
            .filter(Boolean);

        const restoredQueue = (state.queue || [])
            .map(serialized => this.deserializeTrack(serialized))
            .filter(Boolean);

        this.queue = restoredQueue;
        this.currentTrack = this.deserializeTrack(state.currentTrack) || null;

        if (!this.currentTrack && this.queue.length > 0) {
            this.currentTrack = this.queue.shift();
        }

        const validDownloads = new Set();
        for (const file of state.downloadedFiles || []) {
            if (!file) continue;
            try {
                // Resolve relative paths against CACHE_DIR
                const fullPath = path.isAbsolute(file) ? file : path.join(CACHE_DIR, file);
                if (fsSync.existsSync(fullPath)) {
                    validDownloads.add(path.resolve(fullPath));
                } else {
                    console.log(`❌ Missing cached file: ${path.basename(file)}`);
                }
            } catch (error) {
                console.log(`⚠️ Error checking file ${path.basename(file)}: ${error.message}`);
            }
        }
        this.downloadedFiles = validDownloads;

        if (state.currentDownloadedFile) {
            const fullPath = path.isAbsolute(state.currentDownloadedFile) ? state.currentDownloadedFile : path.join(CACHE_DIR, state.currentDownloadedFile);
            if (fsSync.existsSync(fullPath)) {
                this.currentDownloadedFile = path.resolve(fullPath);
            } else {
                this.currentDownloadedFile = null;
            }
        } else {
            this.currentDownloadedFile = null;
        }

        const resumeMsRaw = Number(state.playbackPositionMs) || 0;
        const trackDurationMs = this.currentTrack?.duration ? Number(this.currentTrack.duration) * 1000 : null;
        let resumeMs = Math.max(0, resumeMsRaw);
        if (trackDurationMs && resumeMs > Math.max(trackDurationMs - 2000, 0)) {
            resumeMs = 0;
        }

        this.currentTrackStartOffsetMs = Math.max(Number(state.currentTrackStartOffsetMs) || 0, 0);
        this.lastPlaybackPosition = resumeMs;
        this.paused = false;

        if (!this.connection) {
            try {
                const connected = await this.connect();
                if (!connected) {
                    throw new Error('Failed to reconnect to voice channel');
                }
            } catch (error) {
                console.error('❌ Failed to connect during restore:', error.message);
                throw new Error('Failed to reconnect to voice channel');
            }
        }

        if (!this.currentTrack) {
            if (this.is247Enabled()) {
                await this.setVoiceChannelStatus('24/7 Music').catch(() => {});
                return;
            }
            await PlayerStateManager.removeState(this.guild.id);
            return;
        }

        await this.play(null, resumeMs);

        if (this.resource?.volume) {
            this.resource.volume.setVolume(this.volume / 100);
        }

        const embedManager = global.clients?.musicEmbedManager;
        if (embedManager && this.textChannel) {
            try {
                const embed = await embedManager.createNowPlayingEmbed(this, this.currentTrack, this.guild.id);
                const buttons = await embedManager.createControlButtons(this);

                let nowPlayingMessage = null;
                if (state.nowPlayingMessageId) {
                    nowPlayingMessage = await this.textChannel.messages.fetch(state.nowPlayingMessageId).catch(() => null);
                }

                const screens = require('../ui/screens');
                const v2Payload = screens.createNowPlayingPayload(this, this.currentTrack, { disabled: false });
                if (nowPlayingMessage) {
                    await nowPlayingMessage.edit(v2Payload);
                    this.nowPlayingMessage = nowPlayingMessage;
                } else {
                    this.nowPlayingMessage = await this.textChannel.send(v2Payload);
                }
                this.currentNowPlayingMessageId = this.nowPlayingMessage?.id || null;
                this.currentNowPlayingChannelId = this.nowPlayingMessage?.channelId || this.textChannel?.id || null;
            } catch (error) {
                console.error('❌ Failed to rebuild now playing embed during restore:', error?.message || error);
            }
        }

        if (this.textChannel && this.currentTrack) {
            try {
                const resumeMessage = await LanguageManager.getTranslation(this.guild.id, 'buttonhandler.music_resumed');
                const positionSeconds = Math.floor(resumeMs / 1000);
                const positionFormatted = this.formatDuration(positionSeconds);

                const ui = require('../ui/components');
                await this.textChannel.send(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: ui.uiConfig.emojis.play,
                    title: 'Playback Resumed',
                    message: `Resumed **${this.currentTrack?.title || 'track'}**.`
                }));
            } catch (error) {
                // Ignore if message cannot be sent
            }
        }

        this.scheduleStatePersist('restored', 1000);
    }

    async persistState(reason = 'manual', immediate = false) {
        try {
            if (!this.guild?.id) return;

            // Cancel pending save if this is immediate
            if (immediate && this.pendingStateSave) {
                clearTimeout(this.pendingStateSave);
                this.pendingStateSave = null;
            }

            if (!this.currentTrack && this.queue.length === 0) {
                await PlayerStateManager.removeState(this.guild.id);
                return;
            }

            const state = this.serializeState();
            if (!state) {
                await PlayerStateManager.removeState(this.guild.id);
                return;
            }

            state.reason = reason;
            await PlayerStateManager.saveState(this.guild.id, state);
        } catch (error) {
            console.error(`❌ Failed to persist player state for guild ${this.guild?.id}:`, error.message || error);
        }
    }

    startStateSync() {
        if (this.stateSyncInterval) return;

        this.stateSyncInterval = setInterval(() => {
            if (!this.guild?.id) return;
            if (!this.currentTrack && this.queue.length === 0) return;

            this.persistState('interval').catch(() => { });
        }, this.stateSyncIntervalMs);
    }

    stopStateSync() {
        if (this.stateSyncInterval) {
            clearInterval(this.stateSyncInterval);
            this.stateSyncInterval = null;
        }

        this.cancelStateSave();
    }

    cancelStateSave() {
        if (this.stateSaveTimeout) {
            clearTimeout(this.stateSaveTimeout);
            this.stateSaveTimeout = null;
        }
    }

    // ==================== LYRICS SYSTEM ====================

    fetchAndStartLyrics() {
        // Disabled for Phase 2 - lyrics excluded from playback
    }

    hasLyrics() {
        return false;
    }

    // ==================== END LYRICS SYSTEM ====================

    scheduleStatePersist(reason = 'update', delay = 200) {
        this.cancelStateSave();
        this.stateSaveTimeout = setTimeout(() => {
            this.stateSaveTimeout = null;
            this.persistState(reason).catch(() => { });
        }, Math.max(delay, 0));
    }

    formatDuration(seconds) {
        // Ensure seconds is integer and handle floating point errors
        const totalSeconds = Math.floor(Number(seconds) || 0);
        const minutes = Math.floor(totalSeconds / 60);
        const remainingSeconds = totalSeconds % 60;
        return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
    }

    cleanup(isShutdown = false) {
        this.cancelPacketProbe?.();
        if (this._cleanedUp) return;
        this._cleanedUp = true;
        this.sessionGeneration = (this.sessionGeneration || 1) + 1;
        this.setPlayerState(PlayerState.DESTROYED, isShutdown ? 'shutdown' : 'cleanup');

        try {
            diagnostics.log('PLAYER_DESTROYED', {
                guildId: this.guild?.id,
                sessionId: this.sessionId,
                sessionGeneration: this.sessionGeneration,
                backend: this.backend,
                details: { isShutdown }
            });
            diagnostics.log('VOICE_DISCONNECTED', {
                guildId: this.guild?.id,
                sessionId: this.sessionId,
                sessionGeneration: this.sessionGeneration,
                backend: this.backend,
                details: { isShutdown }
            });
        } catch (_) {}

        try {
            if (this.nowPlayingMessage?.edit) {
                this.nowPlayingMessage.edit({ components: [] }).catch(error => {
                    console.warn('[PLAYER] Could not retire controls', { guildId: this.guild?.id, code: error.code });
                });
            }
            this.clearInactivityTimer(false);
            this.clearIdleDisconnectTimer(false);
            this.stopStateSync();

            // During shutdown, save state before cleanup
            if (isShutdown && this.guild?.id) {
                this.persistState('shutdown').catch(() => { });
            } else if (this.guild?.id) {
                PlayerStateManager.removeState(this.guild.id).catch(() => { });
            }

            // Clean up all downloaded files (unless shutdown)
            if (!isShutdown) {
                if (this.currentDownloadedFile) {
                    this.deleteDownloadedFile(this.currentDownloadedFile);
                    this.currentDownloadedFile = null;
                }

                for (const filepath of this.downloadedFiles) {
                    this.deleteDownloadedFile(filepath);
                }
                this.downloadedFiles.clear();
            }

            // Stop recovery system
            this.stopConnectionRecovery();

            // Clear health check timer & live UI updater
            if (this.connectionHealthCheck) {
                clearInterval(this.connectionHealthCheck);
                this.connectionHealthCheck = null;
            }
            if (this._liveNowPlayingInterval) {
                clearInterval(this._liveNowPlayingInterval);
                this._liveNowPlayingInterval = null;
            }
            if (this.emptyVcTimer) {
                clearTimeout(this.emptyVcTimer);
                this.emptyVcTimer = null;
            }
            if (this.preloadedStreams?.clear) {
                this.preloadedStreams.clear();
            }
            this.recentAutoplayTracks = [];

            // Clear track timer
            if (this.trackTimer) {
                clearTimeout(this.trackTimer);
                this.trackTimer = null;
            }

            // Stop audio player
            if (this.audioPlayer) {
                this.audioPlayer.stop();
                this.audioPlayer.removeAllListeners();
            }

            // Clean up Lavalink player if active
            if (this.lavalinkPlayer) {
                try {
                    this.lavalinkPlayer.removeAllListeners();
                    const manager = require('./LavalinkManager').getShoukaku();
                    const disposal = manager?.leaveVoiceChannel
                        ? manager.leaveVoiceChannel(this.guild.id) : this.lavalinkPlayer.destroy();
                    Promise.resolve(disposal).catch(error => {
                        console.warn('[PLAYER] Lavalink cleanup failed', { guildId: this.guild?.id, code: error.code });
                    });
                } catch (_) {}
                this.lavalinkPlayer = null;
            }

            // Disconnect from voice channel
            if (this.connection) {
                if (typeof this.connection.removeAllListeners === 'function') {
                    this.connection.removeAllListeners();
                }
                if (this.connection.state && this.connection.state.status !== 'destroyed') {
                    try {
                        this.connection.destroy();
                    } catch (error) {
                        console.error('Error destroying connection:', error);
                    }
                }
                this.connection = null;
            }

            // Clear VC status on cleanup
            this.setVoiceChannelStatus('').catch(() => {});

            // Clear resources
            if (this.resource) {
                try {
                    this.resource.playStream.destroy();
                } catch (e) {
                    // Stream might already be destroyed
                }
                this.resource = null;
            }

            // Clear preloaded streams
            this.preloadedStreams.clear();
            this.preloadingQueue = [];

            // Clear player data
            this.queue = [];
            this.currentTrack = null;
            this.previousTracks = [];
            this.startTime = null;
            this.pausedTime = 0;
            this.currentTrackCache = null;
            this.activeStreamInfo = null;

            // Clear recovery data
            this.isRecovering = false;
            this.recoveryAttempts = 0;
            this.lastPlaybackPosition = 0;
            this.currentTrackStartOffsetMs = 0;

            // Clear UI references
            this.nowPlayingMessage = null;
            this.requesterId = null;
            this.voiceChannel = null;
            this.textChannel = null;

            // Reset pause state
            this.pauseReasons.clear();
            this.paused = false;
            this.setPlayerState(PlayerState.DESTROYED, isShutdown ? 'shutdown_complete' : 'cleanup_complete');
            if (this.emptyVcTimer) {
                clearTimeout(this.emptyVcTimer);
                this.emptyVcTimer = null;
            }
            this.stopPeriodicSafetyCheck();
        } catch (error) {
            console.error('❌ Error during cleanup:', error);
        }
    }



    getStatus() {
        return {
            connected: !!this.connection,
            playing: this.audioPlayer?.state?.status === AudioPlayerStatus.Playing,
            paused: this.audioPlayer?.state?.status === AudioPlayerStatus.Paused,
            queue: this.queue.length,
            volume: this.volume,
            loop: this.loop,
            shuffle: this.shuffle,
            currentTrack: this.currentTrack,
            voiceChannel: this.voiceChannel?.name,
            textChannel: this.textChannel?.name,
        };
    }

    // Clean up resources when destroying the player
    destroy() {
        this.cancelPacketProbe?.();
        this._cleanedUp = true;
        this.setPlayerState(PlayerState.DESTROYED, 'destroy');
        this.clearIdleDisconnectTimer(false);
        if (this.emptyVcTimer) {
            clearTimeout(this.emptyVcTimer);
            this.emptyVcTimer = null;
        }
        this.stopPeriodicSafetyCheck();

        // Clear track timer
        if (this.trackTimer) {
            clearTimeout(this.trackTimer);
            this.currentTrackCache = null;
            this.activeStreamInfo = null;
            this.lastPlaybackPosition = 0;
        }

        // Clear preloaded streams
        if (this.preloadedStreams) {
            this.preloadedStreams.clear();
        }

        // Stop audio and disconnect
        if (this.audioPlayer) {
            this.audioPlayer.stop();
        }

        if (this.lavalinkPlayer) {
            try {
                this.lavalinkPlayer.removeAllListeners();
                this.lavalinkPlayer.destroy();
            } catch (_) {}
            this.lavalinkPlayer = null;
        }

        this.setVoiceChannelStatus('').catch(() => {});

        if (this.connection) {
            try {
                if (this.connection.state?.status !== VoiceConnectionStatus.Destroyed) {
                    this.connection.destroy();
                }
            } catch (_) {}
            this.connection = null;
        }
    }
}

MusicPlayer.PlayerState = PlayerState;
module.exports = MusicPlayer;
module.exports.PlayerState = PlayerState;
