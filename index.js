const { Client, GatewayIntentBits, Collection, Events, ActivityType, Options } = require('discord.js');
const { getVoiceConnection } = require('@discordjs/voice');
const fs = require('fs');
const fsPromises = require('fs').promises;
const path = require('path');
const config = require('./config');
const Logger = require('./src/utils/Logger');
const PlayerStateManager = require('./src/PlayerStateManager');
const MusicPlayer = require('./src/MusicPlayer');
const { handleMessage } = require('./prefix/handler');
const { registerCommands, loadCommands: loadCommandModules } = require('./handlers/registerCommands');
const chalk = require('chalk');

// Ensure ffmpeg and ffprobe from static packages are available in PATH for any process
try {
    const ffmpegPath = require('ffmpeg-static');
    if (ffmpegPath) {
        const ffmpegDir = path.dirname(ffmpegPath);
        for (const key of ['PATH', 'Path', 'path']) {
            if (process.env[key] !== undefined) {
                if (!process.env[key].includes(ffmpegDir)) {
                    process.env[key] = `${ffmpegDir}${path.delimiter}${process.env[key]}`;
                }
            }
        }
        if (!process.env.PATH && !process.env.Path) {
            process.env.PATH = ffmpegDir;
        }
    }
} catch (e) {}

try {
    const ffprobeStatic = require('ffprobe-static');
    if (ffprobeStatic?.path) {
        const ffprobeDir = path.dirname(ffprobeStatic.path);
        for (const key of ['PATH', 'Path', 'path']) {
            if (process.env[key] !== undefined) {
                if (!process.env[key].includes(ffprobeDir)) {
                    process.env[key] = `${ffprobeDir}${path.delimiter}${process.env[key]}`;
                }
            }
        }
        if (!process.env.PATH && !process.env.Path) {
            process.env.PATH = ffprobeDir;
        }
    }
} catch (e) {}

// Ensure logs directory exists
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
}

// System dependency checks for production
function checkSystemDependencies() {
    const { execSync } = require('child_process');
    let ffmpegAvailable = false;
    let ffprobeAvailable = false;
    let ytdlpAvailable = false;

    // Check FFmpeg
    try {
        const ffmpegPath = require('ffmpeg-static');
        if (ffmpegPath && fs.existsSync(ffmpegPath)) {
            ffmpegAvailable = true;
        }
    } catch (_) {}

    if (!ffmpegAvailable) {
        try {
            execSync('ffmpeg -version', { stdio: 'ignore' });
            ffmpegAvailable = true;
        } catch (_) {}
    }

    // Check FFprobe
    try {
        const ffprobeStatic = require('ffprobe-static');
        if (ffprobeStatic?.path && fs.existsSync(ffprobeStatic.path)) {
            ffprobeAvailable = true;
        }
    } catch (_) {}

    if (!ffprobeAvailable) {
        try {
            execSync('ffprobe -version', { stdio: 'ignore' });
            ffprobeAvailable = true;
        } catch (_) {
            ffprobeAvailable = false;
        }
    }

    // Check yt-dlp & JS runtime health
    try {
        const ytdl = require('youtube-dl-exec');
        if (ytdl) {
            ytdlpAvailable = true;
            require('./src/YouTube').checkYtDlpHealth();
        }
    } catch (_) {}

    console.log(ffmpegAvailable ? chalk.green('[System] FFmpeg: available') : chalk.yellow('[System] FFmpeg: NOT FOUND'));
    console.log(ffprobeAvailable ? chalk.green('[System] FFprobe: available') : chalk.gray('[System] FFprobe: NOT FOUND'));
    console.log(ytdlpAvailable ? chalk.green('[System] yt-dlp: available') : chalk.red('[System] yt-dlp: NOT FOUND'));
    return { ffmpegAvailable, ffprobeAvailable, ytdlpAvailable };
}

// Command definitions are loaded synchronously in loadCommands() and deployed asynchronously after login.

// Clean up audio cache directory on startup and periodically
async function cleanupAudioCache(client = null) {
    const cacheDir = path.join(__dirname, 'audio_cache');

    try {
        if (fs.existsSync(cacheDir)) {
            const files = await fsPromises.readdir(cacheDir);
            const protectedFiles = PlayerStateManager.getProtectedCacheFiles();

            // Protect active player files from deletion
            if (client?.players) {
                for (const player of client.players.values()) {
                    if (player.currentDownloadedFile) {
                        protectedFiles.add(path.resolve(player.currentDownloadedFile));
                    }
                    if (player.downloadedFiles) {
                        for (const f of player.downloadedFiles) {
                            if (f) protectedFiles.add(path.resolve(f));
                        }
                    }
                }
            }

            let deletedCount = 0;
            let skippedCount = 0;

            for (const file of files) {
                const absolutePath = path.join(cacheDir, file);

                if (protectedFiles.has(path.resolve(absolutePath))) {
                    skippedCount++;
                    continue;
                }

                try {
                    await fsPromises.unlink(absolutePath);
                    deletedCount++;
                } catch (err) {
                    if (err.code === 'EBUSY' || err.code === 'EPERM') {
                        skippedCount++;
                    } else {
                        console.error(chalk.yellow(`[Cache] Could not delete ${file}: ${err.message}`));
                    }
                }
            }
        } else {
            fs.mkdirSync(cacheDir, { recursive: true });
        }
    } catch (error) {
        console.error(chalk.red('[Cache] Failed to cleanup audio cache:'), error.message);
    }
}

async function restoreSavedPlayers(client) {
    const savedStates = PlayerStateManager.getAllStates();
    const entries = Object.entries(savedStates || {});
    if (entries.length === 0) return;

    console.log(chalk.cyan(`🔄 Found ${entries.length} saved session(s) to restore...`));

    for (const [guildId, state] of entries) {
        try {
            // Wait for guild to be available in cache
            let guild = client.guilds.cache.get(guildId);

            if (!guild) {
                // Try fetching with retry logic for sharding
                let retries = 3;
                while (!guild && retries > 0) {
                    try {
                        await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
                        guild = await client.guilds.fetch(guildId).catch(() => null);
                        if (guild) break;
                    } catch (error) {
                        retries--;
                    }
                }
            }

            if (!guild) {
                console.log(chalk.yellow(`⚠️ Guild ${guildId} not found or not accessible, removing state...`));
                await PlayerStateManager.removeState(guildId);
                continue;
            }

            const voiceChannelId = state.voiceChannelId;
            const textChannelId = state.textChannelId;

            if (!voiceChannelId || !textChannelId) {
                await PlayerStateManager.removeState(guildId);
                continue;
            }

            let voiceChannel = guild.channels.cache.get(voiceChannelId) || null;
            if (!voiceChannel) {
                voiceChannel = await guild.channels.fetch(voiceChannelId).catch(() => null);
            }

            let textChannel = guild.channels.cache.get(textChannelId) || null;
            if (!textChannel) {
                textChannel = await guild.channels.fetch(textChannelId).catch(() => null);
            }

            const isVoiceValid = voiceChannel && typeof voiceChannel.isVoiceBased === 'function' && voiceChannel.isVoiceBased();
            const isTextValid = textChannel && typeof textChannel.isTextBased === 'function' && textChannel.isTextBased();

            if (!isVoiceValid || !isTextValid) {
                console.log(chalk.yellow(`⚠️ Invalid channels for guild ${guild.name}, removing state...`));
                await PlayerStateManager.removeState(guildId);
                continue;
            }

            const player = new MusicPlayer(guild, textChannel, voiceChannel);
            client.players.set(guildId, player);

            try {
                await player.restoreFromState(state);
                console.log(chalk.green(`✅ Successfully restored session for guild ${guild.name}`));
            } catch (error) {
                console.error(chalk.red(`❌ Failed to restore music session for guild ${guild.name} (${guildId}):`), error.message);
                client.players.delete(guildId);
                player.cleanup();
                await PlayerStateManager.removeState(guildId);
            }
        } catch (error) {
            console.error(chalk.red(`❌ Error during session restoration for guild ${guildId}:`), error.message);
            await PlayerStateManager.removeState(guildId);
        }
    }

    // Also restore idle 24/7 connections for active premium guilds
    try {
        const PremiumManager = require('./src/PremiumManager');
        const premiumGuilds = PremiumManager.getAllPremiumGuilds();
        for (const [pGuildId, pData] of Object.entries(premiumGuilds || {})) {
            if (pData?.twentyFourSeven?.enabled && pData?.twentyFourSeven?.voiceChannelId) {
                if (client.players.has(pGuildId)) continue; // already restored
                let pGuild = client.guilds.cache.get(pGuildId);
                if (!pGuild) {
                    pGuild = await client.guilds.fetch(pGuildId).catch(() => null);
                }
                if (!pGuild) continue;

                let pVc = pGuild.channels.cache.get(pData.twentyFourSeven.voiceChannelId);
                if (!pVc) {
                    pVc = await pGuild.channels.fetch(pData.twentyFourSeven.voiceChannelId).catch(() => null);
                }
                if (!pVc || typeof pVc.isVoiceBased !== 'function' || !pVc.isVoiceBased()) continue;

                let pTc = pGuild.channels.cache.find(c => c.isTextBased() && c.permissionsFor(pGuild.members.me)?.has('SendMessages')) || null;
                if (!pTc) {
                    pTc = pGuild.systemChannel || pGuild.channels.cache.find(c => c.isTextBased()) || null;
                }
                if (!pTc) continue;

                const player = new MusicPlayer(pGuild, pTc, pVc);
                client.players.set(pGuildId, player);
                await player.connect().catch(() => null);
                await player.setVoiceChannelStatus('24/7 Music').catch(() => null);
                console.log(chalk.green(`✅ [24/7] Restored idle 24/7 connection for guild ${pGuild.name} (${pGuildId})`));
            }
        }
    } catch (err) {
        console.error('⚠️ [24/7] Error restoring idle 24/7 connections:', err.message);
    }
}

// Initialize Discord Client immediately without artificial startup delay
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildMembers,
    ],
    makeCache: Options.cacheWithLimits({
        MessageManager: 25,
        ReactionManager: 0,
        StageInstanceManager: 0,
        PresenceManager: 0,
        GuildStickerManager: 0,
        ThreadManager: 0,
        GuildBanManager: 0,
        GuildInviteManager: 0,
        GuildScheduledEventManager: 0,
        AutoModerationRuleManager: 0
    }),
    sweepers: {
        ...Options.DefaultSweeperSettings,
        messages: {
            interval: 300,
            lifetime: 900
        },
        users: {
            interval: 1800,
            filter: () => (user) => user.id !== client.user?.id
        }
    }
    // ShardingManager automatically sets shard ID and count via environment variables
    // No need to specify shards/shardCount here - they are auto-injected
});

// Fail loudly if MessageContent intent is missing from client configuration
if (!client.options.intents?.has?.(GatewayIntentBits.MessageContent)) {
    console.error(chalk.red('❌ FATAL: GatewayIntentBits.MessageContent is required for prefix & team no-prefix commands. Enable it in index.js and the Discord Developer Portal.'));
    process.exit(1);
}

    // Collections for commands and music players
    client.commands = new Collection();
    client.players = new Collection();

    // Initialize Music Embed Manager
    const MusicEmbedManager = require('./src/MusicEmbedManager');
    client.musicEmbedManager = new MusicEmbedManager(client);

    // Global reference for MusicPlayer'dan erişim
    if (!global.clients) global.clients = {};
    global.clients.musicEmbedManager = client.musicEmbedManager;

    // Dedicated Lavalink Connection Manager (migration phase)
    const LavalinkManager = require('./src/LavalinkManager');
    client.lavalink = LavalinkManager;
    client.lavalinkManager = LavalinkManager;

    // Load command files safely with per-file error isolation
    const loadCommands = () => {
        loadCommandModules(client);
    };

    // Load event handlers with duplicate event registration protection
    const loadEvents = () => {
        const eventsPath = path.join(__dirname, 'events');

        if (!fs.existsSync(eventsPath)) {
            fs.mkdirSync(eventsPath, { recursive: true });
        }

        try {
            const eventFiles = fs.readdirSync(eventsPath).filter(file => file.endsWith('.js'));
            const registeredEvents = new Set();

            for (const file of eventFiles) {
                const filePath = path.join(eventsPath, file);
                const event = require(filePath);

                if (!event || !event.name || typeof event.execute !== 'function') {
                    continue;
                }

                if (registeredEvents.has(event.name)) {
                    console.warn(chalk.yellow(`⚠ Warning: Event ${event.name} is already registered. Skipping duplicate from ${file}.`));
                    continue;
                }
                registeredEvents.add(event.name);

                if (event.once) {
                    client.once(event.name, (...args) => event.execute(...args));
                } else {
                    client.on(event.name, (...args) => event.execute(...args));
                }
                console.log(chalk.green(`✅ Loaded event: ${event.name}`));
            }
        } catch (error) {
            console.log(chalk.yellow('⚠ No events directory found, using default events.'));
        }
    };

    // Self diagnostics reporter (Requirement 18)
    const runStartupDiagnostics = () => {
        const SpotifyManager = require('./src/SpotifyManager');
        const isLavalink = client.lavalinkManager?.isNodeReady();
        const isSpotify = SpotifyManager.isConfigured();
        if (!isLavalink) {
            console.log(chalk.gray('[Diagnostic] Status: Degraded (Lavalink OFFLINE — legacy playback active, commands/controls fully functional)'));
        }
    };

    // Basic ready event
    client.once(Events.ClientReady, async () => {
        if (client.shard) {
            console.log(chalk.green(`✅ [SHARD ${client.shard.ids[0]}] ${client.user.tag} is online and ready!`));
            console.log(chalk.cyan(`🎵 [SHARD ${client.shard.ids[0]}] Music bot serving ${client.guilds.cache.size} servers on this shard!`));
        } else {
            console.log(chalk.green(`✅ ${client.user.tag} is online and ready!`));
            console.log(chalk.cyan(`🎵 Music bot serving ${client.guilds.cache.size} servers!`));
        }

        // Fetch custom application emojis on startup & install outgoing-message safety net
        const appEmojis = require('./config/emojis');
        await appEmojis.loadApplicationEmojis(client).catch(() => {});
        require('./utils/outgoingGuard').installOutgoingGuard();
        const vcStatus = require('./utils/vcStatus');
        vcStatus.logVcStatusMode();

        // Print loaded team & registry command counts + run completeness audit
        const teamCmds = require('./handlers/teamCommands');
        const commandRegistry = require('./handlers/commandRegistry');
        console.log(chalk.cyan(`🛡️ Team commands loaded: ${teamCmds.TEAM_COMMANDS.length}/${teamCmds.TEAM_COMMANDS.length}`));
        console.log(chalk.cyan(`📚 ${commandRegistry.getStartupSummaryLine()}`));
        const audit = commandRegistry.runCompletenessAudit();
        if (!audit.ok) {
            Logger.warn('CommandAudit', `Startup command audit found ${audit.mismatches.length} mismatch(es): ${audit.mismatches.join(' | ')}`);
        }

        // Register slash commands immediately after ClientReady and print startup report
        await registerCommands({ client });

        // Initialize Lavalink connection + 1-minute node health monitor
        await LavalinkManager.init(client).catch(() => {});
        LavalinkManager.startHealthMonitor(60000);

        // Start YouTube health monitor (startup + every 30 minutes)
        require('./src/YouTubeHealth').startMonitoring();

        // Run non-blocking startup self diagnostics
        runStartupDiagnostics();

        // Log total guild count across all shards (only if running with sharding)
        if (client.shard) {
            setTimeout(() => {
                client.shard.fetchClientValues('guilds.cache.size')
                    .then(results => {
                        const totalGuilds = results.reduce((acc, guildCount) => acc + guildCount, 0);
                        console.log(chalk.magenta(`🌐 [SHARD ${client.shard.ids[0]}] Total servers across all shards: ${totalGuilds}`));
                    })
                    .catch(err => {
                        if (!err.message.includes('still being spawned')) {
                            console.error(chalk.red('Error fetching total guild count:'), err);
                        }
                    });
            }, 10000);
        }

        // Set bot activity stably (restore persisted custom status if set, refresh every 15 minutes)
        const botState = require('./utils/botState');
        const applyActivity = () => {
            try {
                const custom = botState.getActivity();
                const actName = custom?.name || `${config.bot.status}`;
                const actType = custom?.type && ActivityType[custom.type[0] + custom.type.slice(1).toLowerCase()] !== undefined
                    ? ActivityType[custom.type[0] + custom.type.slice(1).toLowerCase()]
                    : ActivityType.Listening;
                client.user.setActivity({ name: actName, type: actType });
            } catch (_) {}
        };
        applyActivity();
        setInterval(applyActivity, 15 * 60 * 1000);

        // Schedule periodic hourly cleanup of stale audio files
        setInterval(() => cleanupAudioCache(client), 60 * 60 * 1000);

        // Session restore
        if (!client.shard) {
            console.log(chalk.cyan('⏳ Non-sharded mode: waiting for guilds to be fully cached...'));
            await new Promise(resolve => setTimeout(resolve, 5000));
            await client.restoreSessions();
        }
    });

    // Add restore function to client for shard manager to call
    client.restoreSessions = async function () {
        console.log(chalk.cyan(`[SHARD ${client.shard?.ids?.[0] ?? 'N/A'}] 🔄 Starting session restore...`));
        await restoreSavedPlayers(client);
        await cleanupAudioCache();
        console.log(chalk.green(`[SHARD ${client.shard?.ids?.[0] ?? 'N/A'}] ✅ Session restore complete`));
    };

    // Note: interactionCreate is dispatched via events/interactionCreate.js

    // Handle prefix commands (.p, .play)
    client.on(Events.MessageCreate, async message => {
        try {
            await handleMessage(message, client);
        } catch (error) {
            console.error(chalk.red('❌ Error handling prefix command:'), error);
        }
    });

    // Handle voice state updates via centralized VoiceStateManager
    const VoiceStateManager = require('./src/VoiceStateManager');
    client.voiceStateManager = VoiceStateManager;
    client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
        try {
            await VoiceStateManager.handleVoiceStateUpdate(oldState, newState, client);
        } catch (error) {
            Logger.error('VoiceState', 'Unhandled error in VoiceStateManager:', error);
        }
    });

    // Clean up player when its voice channel is deleted
    client.on(Events.ChannelDelete, async (channel) => {
        try {
            if (!channel?.guild) return;
            const player = client.players?.get(channel.guild.id);
            if (!player) return;
            if (player.voiceChannel?.id === channel.id) {
                Logger.info('ChannelDelete', `Voice channel ${channel.id} deleted in guild ${channel.guild.id}; cleaning up player.`);
                player.cleanup();
                client.players.delete(channel.guild.id);
                await PlayerStateManager.removeState(channel.guild.id).catch(() => {});
            }
        } catch (error) {
            Logger.error('ChannelDelete', 'Error cleaning up deleted voice channel:', error);
        }
    });

    // Clean up player and saved state when bot is kicked or removed from a guild
    client.on(Events.GuildDelete, async (guild) => {
        try {
            if (!guild?.id) return;
            const player = client.players?.get(guild.id);
            if (player) {
                Logger.info('GuildDelete', `Removed from guild ${guild.id}; cleaning up player.`);
                const vcStatus = require('./utils/vcStatus');
                await vcStatus.clearVcStatus(guild.id, client, player.voiceChannel?.id).catch(() => {});
                player.cleanup();
                client.players.delete(guild.id);
            }
            await PlayerStateManager.removeState(guild.id).catch(() => {});
        } catch (error) {
            Logger.error('GuildDelete', 'Error cleaning up removed guild:', error);
        }
    });

    // Error handling - distinguishes recoverable network/API blips from fatal errors
    process.on('unhandledRejection', (reason, promise) => {
        // Discord API transient interaction error handling
        if (reason && reason.code) {
            switch (reason.code) {
                case 10062: // Unknown interaction (expired)
                    console.log(chalk.gray('[Discord] Interaction expired, safely ignoring...'));
                    return;
                case 40060: // Interaction already acknowledged
                    console.log(chalk.gray('[Discord] Interaction already acknowledged, safely ignoring...'));
                    return;
                case 50013: // Missing permissions
                    console.error(chalk.yellow('[Discord] Missing permissions for Discord action'));
                    return;
            }
        }

        // Recoverable network errors (e.g. undici CONTENT_LENGTH_MISMATCH, socket drops)
        const msg = reason?.message || String(reason || '');
        const code = reason?.code || '';
        if (
            code === 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH' ||
            code === 'ECONNRESET' ||
            code === 'ETIMEDOUT' ||
            code === 'EAI_AGAIN' ||
            code === 'ERR_ASSERTION' ||
            reason?.name === 'AssertionError' ||
            msg.includes('CONTENT_LENGTH_MISMATCH') ||
            msg.includes('terminated') ||
            msg.includes('other side closed') ||
            msg.includes('fetch failed') ||
            msg.includes('assert(!this.paused)') ||
            msg.includes('!this.paused')
        ) {
            console.log(chalk.yellow(`[System] Recoverable network/assertion error (${code || reason?.name || 'network'}), continuing...`));
            return;
        }

        // Voice connection errors
        if (msg.includes('IP discovery')) {
            client.players.forEach(player => {
                if (player && player.cleanup) {
                    player.cleanup();
                }
            });
            client.players.clear();
            return;
        }

        console.error(chalk.red('[Error] Unhandled Rejection:'), reason);
    });

    process.on('uncaughtException', (error) => {
        // Don't exit on transient Discord API or network errors
        if (error.code === 10062 || error.code === 40060) {
            console.log(chalk.gray('[Discord] Interaction exception handled, continuing...'));
            return;
        }

        const msg = error.message || '';
        if (
            error.code === 'UND_ERR_RES_CONTENT_LENGTH_MISMATCH' ||
            error.code === 'ECONNRESET' ||
            error.code === 'ETIMEDOUT' ||
            error.code === 'ERR_ASSERTION' ||
            error.name === 'AssertionError' ||
            msg.includes('terminated') ||
            msg.includes('CONTENT_LENGTH_MISMATCH') ||
            msg.includes('ECONNRESET') ||
            msg.includes('ETIMEDOUT') ||
            msg.includes('assert(!this.paused)') ||
            msg.includes('!this.paused')
        ) {
            console.log(chalk.yellow(`[System] Recoverable network/assertion exception (${error.code || error.name || 'network'}) handled, continuing...`));
            return;
        }

        console.error(chalk.red('[Error] Fatal uncaughtException:'), error);

        // For fatal errors, perform graceful shutdown so PM2 restarts process cleanly
        gracefulShutdown('uncaughtException', 1);
    });

    // Graceful shutdown handler
    let isShuttingDown = false;
    const gracefulShutdown = async (signal, exitCode = 0) => {
        if (isShuttingDown) return;
        isShuttingDown = true;

        console.log(chalk.yellow(`\n[System] Graceful shutdown initiated (${signal})...`));

        try {
            // Save all active player states before shutdown
            const savePromises = [];
            for (const [guildId, player] of client.players) {
                if (player && typeof player.persistState === 'function') {
                    savePromises.push(player.persistState('shutdown', true).catch(err => {
                        console.error(chalk.red(`[Error] Failed to save state for guild ${guildId}:`), err.message);
                    }));
                }
            }

            await Promise.race([
                Promise.all(savePromises),
                new Promise(resolve => setTimeout(resolve, 2000))
            ]);

            // Disconnect all voice connections safely
            client.players.forEach((player, guildId) => {
                try {
                    if (player.stop) player.stop();
                    const connection = getVoiceConnection(guildId);
                    if (connection) connection.destroy();
                } catch (_) {}
            });

            // Safely close Lavalink connection
            try {
                if (client.lavalinkManager && typeof client.lavalinkManager.disconnect === 'function') {
                    client.lavalinkManager.disconnect();
                }
            } catch (_) {}

            // Flush persistent stores & close HTTP server before exit
            try {
                require('./web/server').stop();
            } catch (_) {}
            try {
                require('./src/PlatformDatabase').saveSync();
            } catch (_) {}
            try {
                require('./utils/botState').saveSync();
                require('./utils/npGrants').save();
                require('./src/DJManager').saveSync();
            } catch (_) {}

            client.destroy();
            console.log(chalk.green('[System] Graceful shutdown completed. Exiting cleanly.'));
        } catch (err) {
            console.error(chalk.red('[System] Error during shutdown:'), err.message);
        }

        process.exit(exitCode);
    };

    // Register process shutdown signals
    process.on('SIGINT', () => gracefulShutdown('SIGINT', 0));
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM', 0));

    // Windows console support
    if (process.platform === 'win32') {
        const readline = require('readline');
        if (process.stdin.isTTY) {
            readline.createInterface({
                input: process.stdin,
                output: process.stdout
            }).on('SIGINT', () => gracefulShutdown('SIGINT', 0));
        }
    }

    // Fail-fast environment validation
    function validateEnvironment() {
        const missing = [];
        if (!config.discord?.token) missing.push('DISCORD_TOKEN');
        if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
            missing.push('SESSION_SECRET (required in production)');
        }
        if (missing.length > 0) {
            console.error(chalk.red(`❌ Missing required environment variable(s): ${missing.join(', ')}`));
            console.error(chalk.yellow('Copy .env.example to .env and fill in the required values before starting.'));
            process.exit(1);
        }
    }

    // Initialize bot
    const init = async () => {
        try {
            console.log(chalk.blue('🤖 Starting Discord Music Bot...'));
            validateEnvironment();

            // Check system dependencies at startup
            checkSystemDependencies();

            // Load commands and events
            loadCommands();
            loadEvents();

            // Login to Discord
            console.log(chalk.cyan('[Discord] Connecting to Discord Gateway...'));
            await client.login(config.discord.token);

            // Start SaaS Web Server & Platform Portal
            try {
                const webServer = require('./web/server');
                webServer.setDiscordClient(client);
                await webServer.start();
            } catch (webErr) {
                console.warn(chalk.yellow(`[WebServer] Note: ${webErr.message}`));
            }

        } catch (error) {
            console.error(chalk.red('❌ Failed to start bot:'), error);
            process.exit(1);
        }
    };

    // Start the bot
    init();

    module.exports = client;