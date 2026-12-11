/**
 * Swarika — Official Discord Music Bot
 * Production Command Dispatcher
 * 
 * Handles:
 * 1. Primary prefix: '.' commands and aliases
 * 2. @Bot mention commands (<@BOT_ID> and <@!BOT_ID>)
 * 3. Centralized Help & Commands system (.help, .commands)
 * 4. Separate Global Individual No-Prefix & Guild Premium No-Prefix
 * 5. Bot-Owner only management (.owner ...)
 * 6. Authorized Staff commands (.premium, .noprefix, .customer, .ticket, .musicstatus)
 * 7. Server-level premium 24/7 management
 * 8. Advanced queue management, seeking, history, and diagnostics
 */

const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits } = require('discord.js');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const ui = require('../ui/components');
const MusicPlayer = require('../src/MusicPlayer');
const MusicEmbedManager = require('../src/MusicEmbedManager');
const PremiumManager = require('../src/PremiumManager');
const EntitlementManager = require('../src/EntitlementManager');
const AuthorizationManager = require('../src/AuthorizationManager');
const CustomBrandingManager = require('../src/CustomBrandingManager');
const DJManager = require('../src/DJManager');
const LanguageManager = require('../src/LanguageManager');
const ErrorHandler = require('../src/ErrorHandler');
const EmojiHelper = require('../src/EmojiHelper');
const { performance } = require('perf_hooks');
const LavalinkManager = require('../src/LavalinkManager');
const HelpSystem = require('../src/HelpSystem');
const TicketManager = require('../src/TicketManager');
const NoPrefixTrialManager = require('../src/noprefix/NoPrefixTrialManager');
const PingService = require('../src/services/PingService');
const playCommand = require('../commands/play');
const searchCommand = require('../commands/search');
const GuildSettingsManager = require('../src/GuildSettingsManager');

const PRIMARY_PREFIX = '.';

// In-flight play requests: `${guildId}:${userId}:${query}` -> Promise
const inFlightPlayRequests = new Map();

// Cooldown map: `${guildId}:${userId}:${command}` -> timestamp
const commandCooldowns = new Map();
const COOLDOWN_DURATIONS = {
    play: 2500,
    playlist: 2500,
    search: 2500,
    premium: 1000,
    ping: 3000,
    latency: 3000
};

// Recognized bare words for no-prefix mode (Spec 18 & 19)
const KNOWN_NO_PREFIX_COMMANDS = new Set([
    'p', 'play',
    'pl', 'playlist',
    's', 'skip',
    'pa', 'pause',
    'r', 'resume',
    'q', 'queue',
    'np', 'nowplaying',
    'st', 'stop',
    'v', 'volume',
    'l', 'loop',
    'sh', 'shuffle',
    'remove', 'rm',
    'clear',
    'move',
    'jump',
    'seek',
    'previous', 'prev',
    'replay', 'restart',
    'dc', 'disconnect', 'leave',
    'join', 'connect',
    'history', 'recent',
    'queueinfo', 'qi',
    'autoplay',
    '247',
    'search',
    'checkqueue', 'cq',
    'custom',
    'ping', 'latency'
]);

const COMMAND_ALIASES = {
    search: 'search',
    p: 'play',
    play: 'play',
    pl: 'playlist',
    playlist: 'playlist',
    s: 'skip',
    skip: 'skip',
    pa: 'pause',
    pause: 'pause',
    r: 'resume',
    resume: 'resume',
    q: 'queue',
    queue: 'queue',
    np: 'nowplaying',
    nowplaying: 'nowplaying',
    st: 'stop',
    stop: 'stop',
    v: 'volume',
    volume: 'volume',
    l: 'loop',
    loop: 'loop',
    sh: 'shuffle',
    shuffle: 'shuffle',
    rm: 'remove',
    remove: 'remove',
    clear: 'clear',
    move: 'move',
    jump: 'jump',
    seek: 'seek',
    prev: 'previous',
    previous: 'previous',
    replay: 'replay',
    restart: 'replay',
    dc: 'disconnect',
    disconnect: 'disconnect',
    leave: 'disconnect',
    join: 'join',
    connect: 'join',
    history: 'history',
    recent: 'history',
    qi: 'queueinfo',
    queueinfo: 'queueinfo',
    autoplay: 'autoplay',
    '247': '247',
    filter: 'filters',
    filters: 'filters',
    help: 'help',
    commands: 'help',
    shelp: 'shelp',
    staff: 'staff',
    noprefix: 'noprefix',
    premium: 'premium',
    prem: 'premium',
    owner: 'owner',
    blacklist: 'blacklist',
    bl: 'blacklist',
    guilds: 'guilds',
    guild: 'guild',
    leaveguild: 'leaveguild',
    forcestop: 'forcestop',
    restartnode: 'restartnode',
    reloadcommands: 'reloadcommands',
    reloademojis: 'reloademojis',
    setstatus: 'setstatus',
    maintenance: 'maintenance',
    diag: 'diag',
    ytstatus: 'ytstatus',
    perms: 'perms',
    perm: 'perms',
    permissions: 'perms',
    staffpanel: 'staffpanel',
    sp: 'staffpanel',
    np: 'np',
    npgrant: 'np',
    npgrants: 'np',
    userinfo: 'userinfo',
    uinfo: 'userinfo',
    badge: 'badge',
    badges: 'badge',
    resetdata: 'resetdata',
    guildplayers: 'guildplayers',
    gp: 'guildplayers',
    announce: 'announce',
    broadcast: 'announce',
    nodes: 'nodes',
    lavalinknodes: 'nodes',
    forcestopall: 'forcestopall',
    setavatar: 'setavatar',
    setname: 'setname',
    setbanner: 'setbanner',
    prefix: 'prefix',
    toggle: 'toggle',
    cooldown: 'cooldown',
    cmdlogs: 'cmdlogs',
    errors: 'errors',
    error: 'error',
    audit: 'audit',
    dbstats: 'dbstats',
    cmdaudit: 'cmdaudit',
    redeem: 'redeem',
    ping: 'ping',
    latency: 'ping',
    stats: 'stats',
    musicstatus: 'musicstatus',
    botmusicstatus: 'musicstatus',
    checkqueue: 'checkqueue',
    cq: 'checkqueue',
    custom: 'custom',
    branding: 'custom',
    customer: 'customer',
    ticket: 'ticket',
    tickets: 'ticket'
};

const ALL_COMMAND_MAP = new Map(Object.entries(COMMAND_ALIASES));

/**
 * Parses user input time into seconds (Spec 65)
 * Supports: 90s, 1m 30s, 00:45, 01:20:30, 90
 */
function parseSeekTime(str) {
    if (!str || typeof str !== 'string') return null;
    const s = str.trim().toLowerCase();

    // Colon format: hh:mm:ss or mm:ss
    if (s.includes(':')) {
        const parts = s.split(':').map(p => parseInt(p, 10));
        if (parts.some(isNaN)) return null;
        if (parts.length === 3) {
            return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
        } else if (parts.length === 2) {
            return (parts[0] * 60) + parts[1];
        }
        return null;
    }

    // Units format: 1h 2m 30s, 1m 30s, 90s
    let totalSeconds = 0;
    let matched = false;

    const hourMatch = s.match(/(\d+)\s*h/);
    if (hourMatch) { totalSeconds += parseInt(hourMatch[1], 10) * 3600; matched = true; }

    const minMatch = s.match(/(\d+)\s*m/);
    if (minMatch) { totalSeconds += parseInt(minMatch[1], 10) * 60; matched = true; }

    const secMatch = s.match(/(\d+)\s*s/);
    if (secMatch) { totalSeconds += parseInt(secMatch[1], 10); matched = true; }

    if (matched) return totalSeconds;

    // Direct number
    const num = parseInt(s, 10);
    return isNaN(num) ? null : num;
}

/**
 * Format seconds into mm:ss or hh:mm:ss
 */
function formatTime(seconds) {
    if (!seconds || isNaN(seconds) || seconds < 0) return '00:00';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = (n) => n.toString().padStart(2, '0');
    if (hrs > 0) {
        return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Formats duration compact string e.g. 3m 45s
 */
function formatCompactDuration(seconds) {
    if (!seconds || isNaN(seconds) || seconds <= 0) return '0s';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const remainingSec = total % 60;
    if (hrs > 0) return `${hrs}h ${mins}m ${remainingSec}s`;
    if (mins > 0) return `${mins}m ${remainingSec}s`;
    return `${remainingSec}s`;
}

/**
 * Centralized Message Handler for Prefix, @Bot, and No-Prefix Commands
 * @param {import('discord.js').Message} message
 * @param {import('discord.js').Client} client
 */
async function handleMessage(message, client) {
    try {
        if (!message || !message.guild || message.author?.bot) return;

        const botState = require('../utils/botState');
        const access = require('../utils/access');
        if (botState.isBlacklistedUser(message.author.id)) return;
        if (botState.isBlacklistedGuild(message.guild.id)) return;

        const botClient = client || message.client;
        const botId = botClient.user?.id;
        const content = (message.content || '').trim();
        if (!content) return;

        let command = '';
        let rawArgs = '';
        let isNoPrefix = false;

        // 1. Check for Bot Mention (<@BOT_ID> or <@!BOT_ID>)
        const mentionRegex = new RegExp(`^<@!?${botId}>(.*)$`);
        const mentionMatch = content.match(mentionRegex);

        if (mentionMatch) {
            const afterMention = mentionMatch[1].trim();
            if (!afterMention) return; // Bare mention, ignore
            const spaceIdx = afterMention.search(/\s/);
            if (spaceIdx === -1) {
                command = afterMention.toLowerCase();
                rawArgs = '';
            } else {
                command = afterMention.slice(0, spaceIdx).toLowerCase();
                rawArgs = afterMention.slice(spaceIdx).trim();
            }
        }
        // 2. Check for Guild Prefix (default from botState)
        const guildPrefix = GuildSettingsManager.getPrefix(message.guild.id) || botState.getDefaultPrefix() || PRIMARY_PREFIX;
        if (!command && content.startsWith(guildPrefix)) {
            const rawWithoutPrefix = content.slice(guildPrefix.length).trim();
            if (!rawWithoutPrefix) return;
            const spaceIdx = rawWithoutPrefix.search(/\s/);
            if (spaceIdx === -1) {
                command = rawWithoutPrefix.toLowerCase();
                rawArgs = '';
            } else {
                command = rawWithoutPrefix.slice(0, spaceIdx).toLowerCase();
                rawArgs = rawWithoutPrefix.slice(spaceIdx).trim();
            }
        }
        // 3. No prefix: Team (Owner + Staff) ALL commands OR Entitlement music-only no-prefix
        if (!command) {
            const access = require('../utils/access');
            const userId = message.author.id;
            const guildId = message.guild.id;
            const guildOwnerId = message.guild.ownerId;

            const isTeamMember = access.isTeam(userId);
            const teamNoPrefixOn = isTeamMember && access.isNoPrefixEnabled(userId);

            // Parse first token
            const spaceIdx = content.search(/\s/);
            const firstToken = (spaceIdx === -1 ? content : content.slice(0, spaceIdx)).toLowerCase();

            if (teamNoPrefixOn) {
                // Team members can run ANY registered command without prefix (O(1) Map lookup)
                const { TEAM_COMMAND_MAP } = require('../handlers/teamCommands');
                const inMap = ALL_COMMAND_MAP.has(firstToken) || TEAM_COMMAND_MAP.has(firstToken) || botClient?.commands?.has?.(firstToken);
                if (!inMap) return;
                // Optional channel reply-permission check to avoid accidental triggers
                const me = message.guild.members?.me;
                if (me && message.channel?.permissionsFor && !message.channel.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)) {
                    return;
                }
                command = firstToken;
                rawArgs = spaceIdx === -1 ? '' : content.slice(spaceIdx).trim();
                isNoPrefix = true;
            } else {
                if (isTeamMember) return; // Team member disabled their own .noprefix

                const npGrants = require('../utils/npGrants');
                const { TEAM_COMMAND_MAP } = require('../handlers/teamCommands');
                if (npGrants.hasActiveGrant(userId, guildId, message.channel?.id)) {
                    // Granted users get access ONLY to public commands, never team commands
                    const isBareNp = firstToken === 'np' && spaceIdx === -1;
                    if (!ALL_COMMAND_MAP.has(firstToken) || (!isBareNp && TEAM_COMMAND_MAP.has(firstToken)) || firstToken === 'shelp') {
                        return;
                    }
                    command = firstToken;
                    rawArgs = spaceIdx === -1 ? '' : content.slice(spaceIdx).trim();
                    isNoPrefix = true;
                } else {
                    const isGlobalUser = EntitlementManager.isGlobalNoPrefixUser(userId);
                    const isGuildOwnerNoPrefix = !isGlobalUser && EntitlementManager.hasGuildNoPrefix(guildId, userId, guildOwnerId);

                    if (!isGlobalUser && !isGuildOwnerNoPrefix) {
                        return; // Regular users must use prefix
                    }

                    if (!KNOWN_NO_PREFIX_COMMANDS.has(firstToken)) {
                        return;
                    }

                    command = firstToken;
                    rawArgs = spaceIdx === -1 ? '' : content.slice(spaceIdx).trim();
                    isNoPrefix = true;
                }
            }
        }

        if (!command) return;

        const { TEAM_COMMAND_MAP } = require('../handlers/teamCommands');
        if (botState.isMaintenanceMode() && !access.isTeam(message.author.id) && (ALL_COMMAND_MAP.has(command) || TEAM_COMMAND_MAP.has(command))) {
            const ui = require('../ui/components');
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Maintenance Mode Active',
                message: 'The bot is currently in **Maintenance Mode**. Only Bot Owners & Staff can use commands right now. Please try again shortly.'
            })).catch(() => { });
        }

        // One-time expiry notice for previously granted global no-prefix users
        try {
            const npGrants = require('../utils/npGrants');
            if (!isNoPrefix && npGrants.consumeExpiryNotice(message.author.id)) {
                message.channel?.send?.(ui.createStatusContainerPayload({
                    state: 'info',
                    title: 'No-Prefix Expired',
                    message: `<@${message.author.id}>, your global no-prefix grant has expired. Please use \`${guildPrefix}\` before commands.`
                })).catch(() => { });
            }
        } catch (_) { }

        // Auto-delete user's command message if optional setting enabled
        // (Spec 79: preserve default non-destructive behavior)

        // Dispatch to centralized command handlers
        await dispatchCommand(message, command, rawArgs, botClient, isNoPrefix);

    } catch (error) {
        console.error('[Dispatcher] Error handling message command:', error);
    }
}

/**
 * Central Command Dispatcher with Alias Mapping
 */
async function dispatchCommand(message, command, rawArgs, client, isNoPrefix) {
    const guild = message.guild;
    const member = message.member || await guild.members.fetch(message.author.id).catch(() => null);
    if (!member) return;

    // Allow globally-granted non-team users to toggle their own no-prefix (.noprefix on|off)
    if (command === 'noprefix') {
        const access = require('../utils/access');
        const npGrants = require('../utils/npGrants');
        const subArg = (rawArgs || '').trim().toLowerCase();
        if (!access.isTeam(member.id) && npGrants.getGrant(member.id) && ['on', 'off'].includes(subArg)) {
            const enabled = npGrants.setSelfEnabled(member.id, subArg === 'on');
            return await message.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: '⚡',
                title: `Global No-Prefix ${enabled ? 'Enabled' : 'Disabled'}`,
                message: `Your personal no-prefix mode is now **${enabled ? 'ON' : 'OFF'}**.`
            }));
        }
    }

    // Team-only commands (PREFIX-ONLY & No-Prefix for Team)
    const canonical = ALL_COMMAND_MAP.get(command) || command;
    const { TEAM_COMMAND_MAP } = require('../handlers/teamCommands');
    const { normalizeSubcommand } = require('../handlers/commandRegistry');
    const access = require('../utils/access');
    const trimmedArgs = (rawArgs || '').trim();
    const firstArgToken = trimmedArgs.split(/\s+/)[0] || '';
    const normSub = normalizeSubcommand(firstArgToken);
    const isKnownNpSub = ['add', 'remove', 'list', 'check', 'clear', 'server', 'channel'].includes(normSub);
    const hasNpAccess = access.isTeam(member.id) || access.canUse(member.id, 'np');
    // Rule: bare ".np" = Now Playing for everyone.
    // For team/np_manage users, ".np <anything>" NEVER runs Now Playing.
    // For non-team users, ".np <knownSub>" routes to teamCmd (which denies them cleanly), while bare ".np" runs Now Playing.
    const isBareNowPlaying = command === 'np' && (!trimmedArgs || (!hasNpAccess && !isKnownNpSub));
    const teamCmd = isBareNowPlaying ? null : (TEAM_COMMAND_MAP.get(command) || TEAM_COMMAND_MAP.get(canonical));
    if (teamCmd) {
        const access = require('../utils/access');
        const ui = require('../ui/components');
        if (!access.isTeam(member.id)) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'No Permission',
                message: 'This command is restricted to **Owner / Staff** team members only.'
            })).catch(() => { });
        }
        const permCheck = access.checkAccess(member.id, teamCmd.name, teamCmd);
        if (!permCheck.allowed) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'No Permission',
                message: permCheck.missingGroup === 'owner_only'
                    ? 'This command is restricted to **Bot Owners** only.'
                    : `Missing permission: \`${permCheck.missingGroup}\``
            })).catch(() => { });
        }
        const CommandDebouncer = require('../src/utils/CommandDebouncer');
        const cd = CommandDebouncer.check(`team:${teamCmd.name}`, member.id, 600);
        if (!cd.allowed) return;

        access.logTeamAction(teamCmd.name, member.id, rawArgs || '(no args)', guild.id).catch(() => { });
        return await teamCmd.execute(message, rawArgs, client, member);
    }

    // Record command usage for .cmdlogs & .userinfo
    const botState = require('../utils/botState');
    botState.recordCommandUse(member.id, guild.id, canonical);

    // Global command toggle check (.toggle <cmd> off)
    if (!TEAM_COMMAND_MAP.has(canonical)) {
        const disabledInfo = botState.getDisabledCommand(canonical);
        if (disabledInfo) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Command Temporarily Disabled',
                message: `\`${canonical}\` is currently disabled.\n**Reason:** ${disabledInfo.reason}`
            })).catch(() => { });
        }
    }

    // Check cooldown for commands (supports live .cooldown overrides)
    const cooldownDuration = botState.getCooldownMs(canonical, COOLDOWN_DURATIONS[command] || 0);
    if (cooldownDuration > 0) {
        const cooldownKey = `${guild.id}:${member.id}:${command}`;
        const lastExecuted = commandCooldowns.get(cooldownKey) || 0;
        const now = Date.now();
        if (now - lastExecuted < cooldownDuration) {
            return; // Throttle quietly to prevent spam
        }
        commandCooldowns.set(cooldownKey, now);
    }

    // Resolve aliases to canonical handlers
    switch (command) {
        case 'p':
        case 'play':
            return await handlePlay(message, rawArgs, client, member);

        case 'pl':
        case 'playlist':
            return await handlePlaylist(message, rawArgs, client, member);

        case 'search':
            return await handleSearch(message, rawArgs, client, member);

        case 's':
        case 'skip':
            return await handleSkip(message, client, member);

        case 'pa':
        case 'pause':
            return await handlePause(message, client, member);

        case 'r':
        case 'resume':
            return await handleResume(message, client, member);

        case 'q':
        case 'queue':
            return await handleQueue(message, rawArgs, client);

        case 'np':
        case 'nowplaying':
            if (rawArgs && (rawArgs.trim().toLowerCase().startsWith('global') || rawArgs.trim().toLowerCase().startsWith('trial'))) {
                return await handleNoPrefixCommand(message, rawArgs, client, member);
            }
            return await handleNowPlaying(message, client);

        case 'st':
        case 'stop':
            return await handleStop(message, client, member);

        case 'v':
        case 'volume':
            return await handleVolume(message, rawArgs, client, member);

        case 'l':
        case 'loop':
            return await handleLoop(message, client, member);

        case 'sh':
        case 'shuffle':
            return await handleShuffle(message, client, member);

        case 'remove':
        case 'rm':
            return await handleRemove(message, rawArgs, client, member);

        case 'clear':
        case 'clearqueue':
            return await handleClear(message, client, member);

        case 'previewui':
            return await handlePreviewUI(message, client, member);

        case 'move':
            return await handleMove(message, rawArgs, client, member);

        case 'jump':
            return await handleJump(message, rawArgs, client, member);

        case 'seek':
            return await handleSeek(message, rawArgs, client, member);

        case 'previous':
        case 'prev':
            return await handlePrevious(message, client, member);

        case 'replay':
        case 'restart':
            return await handleReplay(message, client, member);

        case 'dc':
        case 'disconnect':
        case 'leave':
            return await handleDisconnect(message, client, member);

        case 'join':
        case 'connect':
            return await handleJoin(message, client, member);

        case 'history':
        case 'recent':
            return await handleHistory(message, rawArgs, client);

        case 'queueinfo':
        case 'qi':
            return await handleQueueInfo(message, client);

        case 'autoplay':
            return await handleAutoplay(message, client, member);

        case 'filter':
        case 'filters':
            return await handleFilter(message, rawArgs, client, member);

        case '247':
            return await handle247(message, rawArgs, client, member);

        case 'premium':
        case 'prem':
            return await handlePremium(message, rawArgs, client, member);

        case 'noprefix': {
            const access = require('../utils/access');
            const npGrants = require('../utils/npGrants');
            const subArg = (rawArgs || '').trim().toLowerCase();
            if (!access.isTeam(member.id) && npGrants.getGrant(member.id) && ['on', 'off'].includes(subArg)) {
                const enabled = npGrants.setSelfEnabled(member.id, subArg === 'on');
                return await message.reply(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: '⚡',
                    title: `Global No-Prefix ${enabled ? 'Enabled' : 'Disabled'}`,
                    message: `Your personal no-prefix mode is now **${enabled ? 'ON' : 'OFF'}**.`
                }));
            }
            return await handleNoPrefixCommand(message, rawArgs, client, member);
        }

        case 'redeem': {
            const code = (rawArgs || '').trim().split(/\s+/)[0];
            if (!code) {
                return await message.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Usage',
                    message: 'Usage: `.redeem <code>`'
                }));
            }
            const res = PremiumManager.redeemCode(code, member.id);
            return await message.reply(ui.createStatusContainerPayload({
                state: res.ok ? 'success' : 'warning',
                emoji: ui.uiConfig.emojis.premium,
                title: res.ok ? 'Premium Code Redeemed' : 'Redeem Failed',
                message: res.ok ? `Activated **${res.duration}** User Premium for <@${member.id}>!` : res.message
            }));
        }

        case 'custom':
        case 'branding':
            return await handleCustom(message, rawArgs, client, member);

        case 'owner':
            return await handleOwner(message, rawArgs, client, member);

        case 'musicstatus':
        case 'botmusicstatus':
            return await handleMusicStatus(message, client);

        case 'checkqueue':
        case 'cq':
            return await handleCheckQueue(message, client, member);

        case 'help':
        case 'commands':
            return await handleHelp(message, rawArgs, client, member);

        case 'shelp':
            return await handleShelp(message, rawArgs, client, member);

        case 'staff':
            return await handleStaff(message, rawArgs, client, member);


        case 'customer':
            return await handleCustomer(message, rawArgs, client, member);

        case 'ticket':
        case 'tickets':
            return await handleTicket(message, rawArgs, client, member);

        case 'ping':
        case 'latency':
            return await handlePing(message, client);

        case 'stats': {
            const statsCmd = require('../commands/stats');
            const fakeInteraction = {
                client,
                guild: message.guild,
                user: message.author,
                member,
                channel: message.channel,
                reply: (payload) => message.reply(payload)
            };
            return await statsCmd.execute(fakeInteraction, client);
        }

        default:
            // Unrecognized command
            return;
    }
}

// =========================================================================
// COMMAND HANDLERS
// =========================================================================

/**
 * .p <song> / .play <song>
 */
async function handlePlay(message, query, client, member) {
    const commandStart = performance.now();
    let searchMsg = null;
    const ui = require('../ui/components');
    const Formatters = require('../src/designSystem/formatters');
    try {
        if (!query) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Song Required',
                message: 'Please provide a song name or URL. Example: `.p Tum Hi Ho`'
            }));
        }

        // Voice channel checks
        const voiceChannel = member.voice?.channel;
        if (!voiceChannel) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Voice Channel Required',
                message: 'Join a voice channel first to play music.'
            }));
        }

        // Playback permission check (ALLOW_NORMAL_USERS_PLAY)
        if (!DJManager.canStartPlayback(member, message.guild)) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'DJ Permission Required',
                message: "You don't have permission to play music here."
            }));
        }

        // Bot voice permissions
        const guild = message.guild;
        const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
        const permissions = botMember ? voiceChannel.permissionsFor(botMember) : null;
        if (permissions && (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak))) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'Missing Permissions',
                message: 'I do not have permission to connect and speak in your voice channel.'
            }));
        }

        // Bot voice channel conflict
        const botVoiceChannel = botMember?.voice?.channel;
        if (botVoiceChannel && botVoiceChannel.id !== voiceChannel.id) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Different Voice Channel',
                message: 'You must be in the same voice channel as the bot.'
            }));
        }

        // In-flight deduplication: prevent duplicate identical requests from same user
        const dedupeKey = `${guild.id}:${member.id}:${query.toLowerCase().trim()}`;
        if (inFlightPlayRequests.has(dedupeKey)) {
            return await inFlightPlayRequests.get(dedupeKey);
        }

        // Get or initialize player
        if (!client.players) client.players = new Map();
        let player = client.players.get(guild.id);
        if (!player) {
            player = new MusicPlayer(guild, message.channel, voiceChannel);
            client.players.set(guild.id, player);
        }
        if (player.pendingPlayCount && player.voiceChannel?.id !== voiceChannel.id) {
            return message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
        }
        player.voiceChannel = voiceChannel;
        player.textChannel = message.channel;

        // Send searching status embed (Spec 30: Searching / Loading Embed)
        const isSpotify = query.includes('spotify.com');
        const isYoutube = query.includes('youtube.com') || query.includes('youtu.be');
        const searchPlatform = isSpotify ? 'spotify' : (isYoutube ? 'youtube' : null);
        if (player.pendingPlayCount >= 32) {
            return message.reply('The playback queue is busy. Please try again shortly.');
        }
        const previous = player.pendingPlayCommit || Promise.resolve();
        let release;
        const slot = new Promise(resolve => { release = resolve; });
        player.pendingPlayCommit = previous.then(() => slot);
        player.pendingPlayCount = (player.pendingPlayCount || 0) + 1;
        player.clearIdleDisconnectTimer(true);
        if (player.emptyVcTimer) {
            clearTimeout(player.emptyVcTimer);
            player.emptyVcTimer = null;
        }

        const diagnostics = require('../src/PlaybackDiagnostics');
        const executionPromise = (async () => {
            const metrics = require('../src/services/PlaybackMetrics');
            const id = metrics.requestId();
            try {
                diagnostics.log('PLAY_REQUEST_RECEIVED', {
                    correlationId: id,
                    guildId: guild.id,
                    sessionId: player.sessionId,
                    sessionGeneration: player.sessionGeneration,
                    backend: player.backend,
                    track: query
                });
            } catch (_) { }

            metrics.record('commandValidation', id, performance.now() - commandStart);
            const YouTubeHealth = require('../src/YouTubeHealth');
            const isDegradedPlain = YouTubeHealth.isDegraded() && !/^https?:\/\//i.test(query.trim());
            const searchBody = isDegradedPlain
                ? `YouTube is having issues right now, searching another source...\nLooking for \`${Formatters.escapeMarkdown(query, 100)}\``
                : `Looking for \`${Formatters.escapeMarkdown(query, 100)}\``;
            const [reply, trackData, ready] = await Promise.all([
                metrics.measure('ack', id, async () => {
                    const reply = await message.reply(ui.createLoadingContainerPayload({
                        title: 'Searching...',
                        message: searchBody,
                        requesterId: member?.id
                    }));
                    metrics.record('commandToAck', id, performance.now() - commandStart);
                    return reply;
                }),
                metrics.measure('search', id, async () => {
                    try {
                        diagnostics.log('SEARCH_STARTED', { correlationId: id, guildId: guild.id, track: query });
                    } catch (_) { }
                    const res = await Promise.race([
                        playCommand.getTrackData(query, guild.id),
                        new Promise(resolve => setTimeout(() => resolve({ success: false, timedOut: true, tracks: [] }), 10000))
                    ]);
                    try {
                        diagnostics.log('SEARCH_COMPLETED', {
                            correlationId: id,
                            guildId: guild.id,
                            track: query,
                            details: { count: res?.tracks?.length || 0, success: Boolean(res?.success) }
                        });
                    } catch (_) { }
                    return res;
                }),
                metrics.measure('voice', id, async () => {
                    if (!player.shouldUseLavalink()) return player.connect();
                    if (player.connection) return true; // Existing legacy connection migrates during playback.
                    try { return Boolean(await player.prepareNodeVoice()); }
                    catch { return true; } // Playback owns node retry and legacy fallback.
                })
            ]);
            searchMsg = reply;
            await previous;
            if (client.players.get(guild.id) !== player || member.voice.channelId !== voiceChannel.id ||
                player.voiceChannel?.id !== voiceChannel.id) {
                await searchMsg.edit(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Playback Cancelled',
                    message: 'Playback cancelled because the voice session changed.'
                })).catch(() => { });
                return;
            }

            if (!ready) {
                await searchMsg.edit(ui.createStatusContainerPayload({
                    state: 'error',
                    title: 'Voice Connection Failed',
                    message: 'Voice connection could not be established.'
                })).catch(() => { });
                return;
            }
            if (!trackData.success) {
                player.startIdleDisconnectTimer();
                if (searchMsg) {
                    await searchMsg.edit(ui.createStatusContainerPayload({
                        state: 'warning',
                        emoji: ui.uiConfig.emojis.search,
                        title: 'Could Not Find Track',
                        message: trackData?.timedOut
                            ? `Search timed out for \`${Formatters.escapeMarkdown(query, 80)}\`.`
                            : `Could not find that track: \`${Formatters.escapeMarkdown(query, 80)}\`.`
                    })).catch(() => { });
                }
                return;
            }

            if (!client.musicEmbedManager) {
                client.musicEmbedManager = new MusicEmbedManager(client);
            }

            if (!player.currentTrack && trackData.tracks?.length) {
                trackData.tracks = [...trackData.tracks];
                trackData.tracks[0] = { ...trackData.tracks[0], requestId: id, commandStart };
            }
            // Process track data into player and render Now Playing or Track Queued embed in-place
            await client.musicEmbedManager.handleMusicData(guild.id, trackData, member, searchMsg);
        })();

        inFlightPlayRequests.set(dedupeKey, executionPromise);
        try {
            await executionPromise;
        } finally {
            release();
            if (--player.pendingPlayCount === 0) player.pendingPlayCommit = null;
            inFlightPlayRequests.delete(dedupeKey);
        }

    } catch (error) {
        console.error('[Command:Play] Error:', error);
        const errEmbed = MusicEmbedManager.createPlaybackErrorEmbed(query, 'An unexpected error occurred while processing playback.');
        if (searchMsg) {
            await searchMsg.edit({ content: null, embeds: [errEmbed] }).catch(() => { });
        } else {
            await message.reply(ui.fromLegacyEmbed(errEmbed)).catch(() => { });
        }
    }
}

/**
 * .playlist <keyword or url> / .pl <keyword or url>
 * Supports both keyword search (e.g. .playlist Arijit Singh Hits) and direct playlist URLs (YouTube, Spotify, etc.)
 */
async function handlePlaylist(message, query, client, member) {
    let searchMsg = null;
    try {
        if (!query) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Playlist Required', 'Please provide a playlist name, keyword or URL.\n\nExamples:\n`.playlist Arijit Singh Hits`\n`.playlist https://www.youtube.com/playlist?list=...`')));
        }

        // Voice channel checks
        const voiceChannel = member.voice?.channel;
        if (!voiceChannel) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceRequiredEmbed()));
        }

        // Playback permission check (ALLOW_NORMAL_USERS_PLAY)
        if (!DJManager.canStartPlayback(member, message.guild)) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createPermissionDeniedEmbed("You don't have permission to play music here.")));
        }

        // Bot voice permissions
        const guild = message.guild;
        const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
        const permissions = botMember ? voiceChannel.permissionsFor(botMember) : null;
        if (permissions && (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak))) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createPermissionDeniedEmbed('I do not have permission to connect and speak in your voice channel.')));
        }

        // Bot voice channel conflict
        const botVoiceChannel = botMember?.voice?.channel;
        if (botVoiceChannel && botVoiceChannel.id !== voiceChannel.id) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
        }

        // In-flight deduplication: prevent duplicate identical requests from same user
        const dedupeKey = `${guild.id}:${member.id}:playlist:${query.toLowerCase().trim()}`;
        if (inFlightPlayRequests.has(dedupeKey)) {
            return await inFlightPlayRequests.get(dedupeKey);
        }

        // Get or initialize player
        if (!client.players) client.players = new Map();
        let player = client.players.get(guild.id);
        if (!player) {
            player = new MusicPlayer(guild, message.channel, voiceChannel);
            client.players.set(guild.id, player);
        }
        player.voiceChannel = voiceChannel;
        player.textChannel = message.channel;

        const PlaylistSearchService = require('../src/services/PlaylistSearchService');
        const Formatters = require('../src/designSystem/formatters');
        const isUrl = PlaylistSearchService.isPlaylistUrl(query);
        const platform = isUrl ? PlaylistSearchService.detectPlatform(query) : null;

        // Send Components V2 searching status container
        searchMsg = await message.reply(ui.createLoadingContainerPayload({
            title: 'Searching...',
            message: `Looking for Playlist: \`${Formatters.escapeMarkdown(query, 100)}\``,
            requesterId: member?.id
        }));

        const executionPromise = (async () => {
            const playlistResult = await Promise.race([
                PlaylistSearchService.resolvePlaylist(query, { guildId: guild.id }),
                new Promise(resolve => setTimeout(() => resolve({ success: false, timedOut: true, tracks: [] }), 10000))
            ]);

            if (!playlistResult.success || !playlistResult.tracks || playlistResult.tracks.length === 0) {
                if (searchMsg) {
                    await searchMsg.edit(ui.createStatusContainerPayload({
                        state: 'warning',
                        emoji: ui.uiConfig.emojis.playlist,
                        title: 'Playlist Not Found',
                        message: playlistResult?.timedOut
                            ? `Timed out searching playlist \`${Formatters.escapeMarkdown(query, 80)}\`.`
                            : `I couldn't find a playlist for \`${Formatters.escapeMarkdown(query, 80)}\`.`
                    })).catch(() => {});
                }
                return;
            }

            if (!isUrl && playlistResult.identifiedPlaylist && searchMsg) {
                const identified = playlistResult.identifiedPlaylist;
                const sourceLabel = identified.platform === 'spotify' ? 'Spotify' : 'YouTube';
                await searchMsg.edit(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.playlist,
                    title: 'Playlist Identified',
                    thumbnailUrl: identified.thumbnail || null,
                    message: `**Playlist:** ${Formatters.escapeMarkdown(identified.title, 80)}\n**Source:** \`${sourceLabel}\` • **Tracks:** \`${identified.trackCount || playlistResult.tracks.length}\``
                })).catch(() => {});
            }

            if (!client.musicEmbedManager) {
                client.musicEmbedManager = new MusicEmbedManager(client);
            }

            // Process playlist track data into player and render Now Playing or Playlist Queued container
            await client.musicEmbedManager.handleMusicData(guild.id, playlistResult, member, searchMsg);
        })();

        inFlightPlayRequests.set(dedupeKey, executionPromise);
        try {
            await executionPromise;
        } finally {
            inFlightPlayRequests.delete(dedupeKey);
        }

    } catch (error) {
        console.error('[Command:Playlist] Error:', error);
        const errPayload = ui.createStatusContainerPayload({
            state: 'error',
            title: 'Playlist Error',
            message: `An unexpected error occurred while processing \`${query.slice(0, 60)}\`.`
        });
        if (searchMsg) {
            await searchMsg.edit(errPayload).catch(() => {});
        } else {
            await message.reply(errPayload).catch(() => {});
        }
    }
}

/**
 * .search <song or artist>
 */
async function handleSearch(message, query, client, member) {
    if (!query) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Search Query Required', 'Please provide a song name or artist to search. Example: `.search Tum Hi Ho`')));
    }
    await searchCommand.executeMessage(message, query, client);
}

/**
 * .s / .skip
 */
async function handleSkip(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    const skippedTrack = player.currentTrack;
    player.skip();
    await message.react('⏭️').catch(() => {});
}

/**
 * .pa / .pause
 */
async function handlePause(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    if (player.paused) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Playback Paused', 'Playback is already paused.')));
    }

    player.pause();
    await message.react('⏸️').catch(() => {});
    if (client.musicEmbedManager) {
        await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => { });
    }
}

/**
 * .r / .resume
 */
async function handleResume(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    if (!player.paused) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Playback Active', 'Playback is already playing.')));
    }

    player.resume();
    await message.react('▶️').catch(() => {});
    if (client.musicEmbedManager) {
        await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => { });
    }
}

/**
 * .st / .stop
 */
async function handleStop(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    const queueLength = player.queue ? player.queue.length : 0;
    player.stop();
    player.setVoiceChannelStatus('');
    const stopMsg = await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createStopEmbed(queueLength, member))).catch(() => { });
    if (stopMsg) {
        stopMsg.isPermanent = true;
        stopMsg.stopAction = true;
        stopMsg.isStopAction = true;
        stopMsg.playbackHistory = true;
        stopMsg.isPlaybackHistory = true;
    }
}

/**
 * .v <number> / .volume <number>
 */
async function handleVolume(message, args, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!args) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVolumeEmbed(player.volume, null)));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    const volume = parseInt(args, 10);
    if (isNaN(volume) || volume < 0 || volume > 200) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Volume', 'Please specify a volume between 0 and 200.')));
    }

    if (player.volume === volume) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVolumeEmbed(volume, member)));
    }

    player.setVolume(volume);
    const volMsg = await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVolumeEmbed(volume, member))).catch(() => { });
    if (volMsg) MusicEmbedManager.scheduleMessageDeletion(volMsg, 4000);
}

/**
 * .l / .loop
 */
async function handleLoop(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    // Toggle: off -> track -> queue -> off
    let newMode;
    if (!player.loop) {
        newMode = 'track';
    } else if (player.loop === 'track') {
        newMode = 'queue';
    } else {
        newMode = false;
    }

    player.loop = newMode;
    if (client.musicEmbedManager) {
        await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => { });
    }
    const loopMsg = await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createLoopEmbed(newMode, member))).catch(() => { });
    if (loopMsg) MusicEmbedManager.scheduleMessageDeletion(loopMsg, 4000);
}

/**
 * .sh / .shuffle
 */
async function handleShuffle(message, client, member) {
    const QueueService = require('../src/services/QueueService');
    const player = client.players?.get(message.guild.id);
    if (!player || player.queue.length < 2) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'warning',
            title: 'Queue Too Small',
            message: 'Need at least 2 songs in the queue to shuffle.'
        }));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'warning',
            title: 'Same Voice Channel Required',
            message: 'You must be in the same voice channel as the bot.'
        }));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'DJ Required',
            message: 'DJ mode is active. Only DJs or staff can shuffle the queue.'
        }));
    }

    const res = QueueService.shuffleQueue(player);
    return await message.reply(ui.createStatusContainerPayload({
        state: 'success',
        emoji: ui.uiConfig.emojis.shuffle,
        title: 'Queue Shuffled',
        message: `Shuffled **${res.count}** queued tracks.`
    }));
}

/**
 * .autoplay
 */
async function handleFilter(message, rawArgs, client, member) {
    const guild = message.guild;
    const player = client.players.get(guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }
    if (!member.voice?.channel || (player.voiceChannel?.id && player.voiceChannel.id !== member.voice.channel.id)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }
    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }
    const preset = (rawArgs || '').trim().toLowerCase();
    if (!preset) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createInfoEmbed(
            'Available Audio Filters',
            'Usage: `.filters <preset>`\nPresets: `bassboost`, `nightcore`, `8d`, `vaporwave`, `karaoke`, `tremolo`, `off`\nActive: `' + (player.currentFilter || 'off') + '`',
            guild.id
        )));
    }
    const res = await player.setFilter(preset);
    if (!res.success) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Filter Error', res.message || 'Unsupported filter.')));
    }
    const msg = res.filter ? `Enabled **${res.filter.toUpperCase()}** audio filter.` : 'Cleared all active audio filters.';
    return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSuccessEmbed('Audio Filters Updated', msg, guild.id)));
}

async function handleAutoplay(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!member.voice?.channel || member.voice.channel.id !== player.voiceChannel?.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSameVoiceRequiredEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    player.autoplay = !player.autoplay;
    if (client.musicEmbedManager) {
        await client.musicEmbedManager.updateNowPlayingEmbed(player).catch(() => { });
    }

    const autoMsg = await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createAutoplayEmbed(player.autoplay, member))).catch(() => { });
    if (autoMsg) MusicEmbedManager.scheduleMessageDeletion(autoMsg, 4000);
}

/**
 * .remove <position> / .rm <position>
 */
async function handleRemove(message, args, client, member) {
    const QueueService = require('../src/services/QueueService');
    const player = client.players?.get(message.guild.id);
    if (!player || player.queue.length === 0) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: ui.uiConfig.emojis.queue,
            title: 'Queue Empty',
            message: 'The queue is empty. Use `/play` to add tracks!'
        }));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'DJ Required',
            message: 'DJ mode is active. Only DJs or staff can remove tracks.'
        }));
    }

    const pos = parseInt(args, 10);
    const res = isNaN(pos) ? { ok: false, message: `Must be between 1 and ${player.queue.length}.` } : QueueService.removeByPosition(player, pos);
    if (!res.ok) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'warning',
            title: 'Invalid Position',
            message: res.message
        }));
    }

    return await message.reply(ui.createStatusContainerPayload({
        state: 'success',
        emoji: '🗑️',
        title: 'Track Removed',
        message: `Removed **${res.track?.title || 'Track'}** from position \`#${res.position}\`.`
    }));
}

/**
 * .clear / .clearqueue
 */
async function handleClear(message, client, member) {
    const QueueService = require('../src/services/QueueService');
    const player = client.players?.get(message.guild.id);
    if (!player || player.queue.length === 0) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: ui.uiConfig.emojis.queue,
            title: 'Queue Empty',
            message: 'The queue is already empty.'
        }));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'DJ Required',
            message: 'DJ mode is active. Only DJs or staff can clear the queue.'
        }));
    }

    const res = QueueService.clearQueue(player);
    return await message.reply(ui.createStatusContainerPayload({
        state: 'success',
        emoji: '🧹',
        title: 'Queue Cleared',
        message: `Cleared **${res.count}** upcoming track(s) from the queue.`
    }));
}

/**
 * .move <from> <to>
 */
async function handleMove(message, args, client, member) {
    const QueueService = require('../src/services/QueueService');
    const player = client.players?.get(message.guild.id);
    if (!player || player.queue.length < 2) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'warning',
            title: 'Queue Too Small',
            message: 'Need at least 2 tracks in queue to move positions.'
        }));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'DJ Required',
            message: 'DJ mode is active. Only DJs or staff can move tracks.'
        }));
    }

    const parts = args.split(/\s+/).map(p => parseInt(p, 10));
    const from = parts[0];
    const to = parts[1];
    const res = (isNaN(from) || isNaN(to))
        ? { ok: false, message: `Example: \`.move 5 2\` (1 to ${player.queue.length})` }
        : QueueService.moveByPositions(player, from, to);

    if (!res.ok) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'warning',
            title: 'Cannot Move Track',
            message: res.message
        }));
    }

    return await message.reply(ui.createStatusContainerPayload({
        state: 'success',
        emoji: ui.uiConfig.emojis.queue,
        title: 'Track Moved',
        message: `Moved **${res.track?.title || 'Track'}** from \`#${res.from}\` to \`#${res.to}\`.`
    }));
}

/**
 * .jump <position>
 */
async function handleJump(message, args, client, member) {
    const QueueService = require('../src/services/QueueService');
    const player = client.players?.get(message.guild.id);
    if (!player || player.queue.length === 0) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'info',
            emoji: ui.uiConfig.emojis.queue,
            title: 'Queue Empty',
            message: 'The queue is empty. Use `/play` to add tracks!'
        }));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'DJ Required',
            message: 'DJ mode is active. Only DJs or staff can jump to tracks.'
        }));
    }

    const pos = parseInt(args, 10);
    const res = isNaN(pos)
        ? { ok: false, message: `Must be between 1 and ${player.queue.length}.` }
        : await QueueService.jumpByPosition(player, pos);

    if (!res.ok) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'warning',
            title: 'Invalid Position',
            message: res.message
        }));
    }

    return await message.reply(ui.createStatusContainerPayload({
        state: 'success',
        emoji: ui.uiConfig.emojis.play,
        title: 'Jumping to Track',
        message: `Now playing **${res.track?.title || 'Track'}** (was \`#${pos}\`).`
    }));
}

/**
 * .seek <time>
 */
async function handleSeek(message, args, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    const targetSeconds = parseSeekTime(args);
    if (targetSeconds === null || targetSeconds < 0) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Seek Time', 'Examples: `.seek 90s`, `.seek 1m 30s`, `.seek 01:20`')));
    }

    const duration = Number(player.currentTrack.duration) || 0;
    if (duration > 0 && targetSeconds > duration) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Seek Time', `Cannot seek past track duration (${formatTime(duration)}).`)));
    }

    await player.seek(targetSeconds);
    const targetFormatted = formatTime(targetSeconds);
    const durFormatted = duration > 0 ? formatTime(duration) : '--:--';
    await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSeekEmbed(player.currentTrack, `${targetFormatted} / ${durFormatted}`, member)));
}

/**
 * .previous / .prev
 */
async function handlePrevious(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    if (!player.previousTracks || player.previousTracks.length === 0) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('No Previous Tracks', 'No previous tracks available in history.')));
    }

    const prevTrack = player.previousTracks[player.previousTracks.length - 1];
    const success = await player.previous();
    if (success) {
        const prevMsg = await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createPreviousEmbed(prevTrack, member))).catch(() => { });
        if (prevMsg) MusicEmbedManager.scheduleMessageDeletion(prevMsg, 4000);
    } else {
        const errMsg = await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Playback Error', 'Could not play previous track.'))).catch(() => { });
        if (errMsg) MusicEmbedManager.scheduleMessageDeletion(errMsg, 6000);
    }
}

/**
 * .replay / .restart
 */
async function handleReplay(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    await player.seek(0);
    const repMsg = await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createReplayEmbed(player.currentTrack, member))).catch(() => { });
    if (repMsg) MusicEmbedManager.scheduleMessageDeletion(repMsg, 4000);
    if (client.musicEmbedManager && player.currentTrack) {
        await client.musicEmbedManager.sendNewNowPlayingEmbed(player, player.currentTrack, true);
    }
}

/**
 * .dc / .disconnect / .leave
 */
async function handleDisconnect(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!DJManager.canControlMusic(member, player)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    player.stop();
    player.setVoiceChannelStatus('');
    if (player.connection) {
        try { player.connection.destroy(); } catch (_) { }
    }
    client.players.delete(message.guild.id);

    await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDisconnectEmbed(false)));
}

/**
 * .join / .connect
 */
async function handleJoin(message, client, member) {
    const voiceChannel = member.voice?.channel;
    if (!voiceChannel) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceRequiredEmbed('Join a voice channel first, then use `.join`.')));
    }

    const guild = message.guild;
    const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const currentBotChannel = botMember?.voice?.channel;

    // Check if bot is already connected in the same voice channel
    if (currentBotChannel && currentBotChannel.id === voiceChannel.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceAlreadyConnectedEmbed(currentBotChannel.name)));
    }

    // Check if bot is already in another voice channel (protect active session)
    if (currentBotChannel && currentBotChannel.id !== voiceChannel.id) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceAlreadyInUseEmbed(currentBotChannel.name)));
    }

    // Check bot permissions
    const permissions = botMember ? voiceChannel.permissionsFor(botMember) : null;
    if (permissions && (!permissions.has(PermissionFlagsBits.Connect) || !permissions.has(PermissionFlagsBits.Speak))) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createPermissionDeniedEmbed('I do not have permission to connect and speak in your voice channel.')));
    }

    // Reuse existing player manager without resetting queue or playback state
    if (!client.players) client.players = new Map();
    let player = client.players.get(guild.id);
    if (!player) {
        player = new MusicPlayer(guild, message.channel, voiceChannel);
        client.players.set(guild.id, player);
    } else {
        player.voiceChannel = voiceChannel;
        player.textChannel = message.channel;
    }

    try {
        if (!player.connection && !player.lavalinkPlayer) {
            await player.connect();
        }
    } catch (connErr) {
        console.error('[Join] Failed to connect to voice channel:', connErr);
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Connection Failed', 'Could not connect to the voice channel.')));
    }

    await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createVoiceJoinEmbed(voiceChannel.name, member)));
}

/**
 * .history / .recent
 */
async function handleHistory(message, args, client) {
    const player = client.players?.get(message.guild.id);
    const history = player?.previousTracks || [];

    if (history.length === 0) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createStatusEmbed({ title: '📜 History Empty', description: 'No recently played tracks recorded in this session.' })));
    }

    const page = parseInt(args, 10) || 1;
    const itemsPerPage = 10;
    const totalPages = Math.ceil(history.length / itemsPerPage) || 1;
    const safePage = Math.max(1, Math.min(totalPages, page));

    const startIdx = (safePage - 1) * itemsPerPage;
    const pageTracks = history.slice().reverse().slice(startIdx, startIdx + itemsPerPage);

    let desc = '';
    pageTracks.forEach((t, i) => {
        const num = startIdx + i + 1;
        const dur = MusicEmbedManager.formatCompactDuration(t.duration);
        desc += `**${num}.** [${t.title}](${t.url}) (${dur})\n`;
    });

    const embed = MusicEmbedManager.createStatusEmbed({
        title: '📜 Recently Played Tracks',
        description: desc || 'No tracks.'
    }).setFooter({ text: `Page ${safePage}/${totalPages} • Total: ${history.length} songs` });

    await message.reply(ui.fromLegacyEmbed(embed));
}

/**
 * .q / .queue [page]
 */
async function handleQueue(message, args, client) {
    const screens = require('../ui/screens');
    const QueueService = require('../src/services/QueueService');
    const player = client.players?.get(message.guild.id) || { guild: message.guild, queue: [] };
    const page = parseInt(args, 10) || 1;
    const { payload, currentPage } = screens.createQueuePayload(player, page, { ownerId: message.author?.id });
    const sent = await message.reply(payload);
    if (sent?.id && client.players?.get(message.guild.id)) {
        QueueService.registerOpenQueueMessage({
            guildId: message.guild.id,
            message: sent,
            client,
            ownerId: message.author?.id,
            page: currentPage
        });
    }
    return sent;
}

/**
 * .previewui — Renders sample Queue Screen and Track Controls Panel
 */
async function handlePreviewUI(message, client, member) {
    const screens = require('../ui/screens');
    const sampleRequester = { id: member?.id || message.author?.id || '123456789012345678', displayName: member?.displayName || message.author?.username || 'PreviewUser' };
    const samplePlayer = {
        guild: message.guild || { id: '888000000000000001', name: 'Swarika Community', client },
        loop: 'off',
        autoplay: false,
        volume: 100,
        currentTrack: {
            uid: 'cur00001',
            title: 'Blinding Lights',
            artist: 'The Weeknd',
            duration: 200,
            url: 'https://www.youtube.com/watch?v=4NRXx6U8ABQ',
            thumbnail: 'https://i.ytimg.com/vi/4NRXx6U8ABQ/hqdefault.jpg',
            requestedBy: sampleRequester
        },
        queue: [
            { uid: 'trk00001', title: 'Midnight City', artist: 'M83', duration: 243, url: 'https://www.youtube.com/watch?v=dX3k_QDnzHE', thumbnail: 'https://i.ytimg.com/vi/dX3k_QDnzHE/hqdefault.jpg', requestedBy: sampleRequester },
            { uid: 'trk00002', title: 'Kesariya (From "Brahmastra")', artist: 'Arijit Singh', duration: 268, url: 'https://www.youtube.com/watch?v=BddP6PYo2gs', thumbnail: 'https://i.ytimg.com/vi/BddP6PYo2gs/hqdefault.jpg', requestedBy: sampleRequester },
            { uid: 'trk00003', title: 'Starboy', artist: 'The Weeknd', duration: 230, url: 'https://www.youtube.com/watch?v=34Na4j8AVgA', thumbnail: 'https://i.ytimg.com/vi/34Na4j8AVgA/hqdefault.jpg', requestedBy: sampleRequester },
            { uid: 'trk00004', title: 'Nightcall', artist: 'Kavinsky', duration: 258, url: 'https://www.youtube.com/watch?v=MV_3Dpw-BRY', thumbnail: 'https://i.ytimg.com/vi/MV_3Dpw-BRY/hqdefault.jpg', requestedBy: sampleRequester },
            { uid: 'trk00005', title: 'Levitating', artist: 'Dua Lipa', duration: 203, url: 'https://www.youtube.com/watch?v=TUVcZfQe-Kw', thumbnail: 'https://i.ytimg.com/vi/TUVcZfQe-Kw/hqdefault.jpg', requestedBy: sampleRequester },
            { uid: 'trk00006', title: 'Save Your Tears', artist: 'The Weeknd', duration: 215, url: 'https://www.youtube.com/watch?v=XXYlFuWEuKI', thumbnail: 'https://i.ytimg.com/vi/XXYlFuWEuKI/hqdefault.jpg', requestedBy: sampleRequester }
        ]
    };

    const queuePreview = screens.createQueuePayload(samplePlayer, 1, { ownerId: sampleRequester.id });
    const trackPreview = screens.createTrackControlsPayload({
        player: samplePlayer,
        track: samplePlayer.queue[1],
        position: 2,
        totalUpcoming: samplePlayer.queue.length,
        guildId: samplePlayer.guild.id
    });

    await message.reply(queuePreview.payload);
    return await message.channel.send(trackPreview);
}

/**
 * .np / .nowplaying
 */
async function handleNowPlaying(message, client) {
    const player = client.players?.get(message.guild.id);
    if (!player || !player.currentTrack) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createNoMusicEmbed()));
    }

    if (!client.musicEmbedManager) {
        client.musicEmbedManager = new MusicEmbedManager(client);
    }

    const embed = await client.musicEmbedManager.createNowPlayingEmbed(player, player.currentTrack, message.guild.id);
    const buttons = await client.musicEmbedManager.createControlButtons(player);

    await message.reply(ui.fromLegacyEmbed(embed, { extraRows: buttons }));
}

/**
 * .checkqueue / .cq (Spec 23 & 24)
 * Asynchronously checks every queued song for a valid playable source with 3-5 concurrency.
 * Re-resolves broken tracks via YouTube / Spotify fallback without mutating queue order or downloading audio.
 */
async function handleCheckQueue(message, client, member) {
    const player = client.players?.get(message.guild.id);
    if (!player || (!player.currentTrack && (!player.queue || player.queue.length === 0))) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createEmptyQueueEmbed()));
    }

    const tracksToCheck = [...(player.queue || [])];
    const total = tracksToCheck.length;

    const initialEmbed = MusicEmbedManager.createQueueCheckEmbed(total, 0, 0, 0, [], true);
    const checkMsg = await message.reply(ui.fromLegacyEmbed(initialEmbed)).catch(() => null);

    const YouTube = require('../src/YouTube');
    const LavalinkManager = require('../src/LavalinkManager');
    const SearchService = require('../src/services/SearchService');
    const Spotify = require('../src/Spotify');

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
                const legacy = await YouTube.search(`${title} ${artist}`.trim(), 3, message.guild.id);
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
        } catch (_) { }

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
                        const leg = await YouTube.search(sq, 3, message.guild.id);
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
        } catch (_) { }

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

    const finalEmbed = MusicEmbedManager.createQueueCheckEmbed(total, playableCount, reResolvedCount, unavailableCount, unavailableTracks, false);

    if (checkMsg) {
        await checkMsg.edit({ content: null, embeds: [finalEmbed] }).catch(() => { });
    } else {
        await message.reply(ui.fromLegacyEmbed(finalEmbed)).catch(() => { });
    }
}

/**
 * .queueinfo / .qi
 */
async function handleQueueInfo(message, client) {
    return await handleQueue(message, '', client);
}

/**
 * .247 on / .247 off / .247 status (Server Premium Feature)
 */
async function handle247(message, args, client, member) {
    const guild = message.guild;
    const sub = (args || '').trim().toLowerCase();

    // Check if guild is premium
    const isPremium = PremiumManager.isPremiumGuild(guild.id);

    if (sub === 'status' || !sub) {
        const is247 = PremiumManager.is247Enabled(guild.id);
        const player = client.players?.get(guild.id);
        const vcName = player?.voiceChannel?.name || guild.members.me?.voice?.channel?.name || 'Not Connected';
        const humanListeners = player ? (typeof player.getHumanListenerCount === 'function' ? player.getHumanListenerCount() : 0) : 0;

        let playbackDisplay = `${ui.uiConfig.emojis.stop} Stopped`;
        if (player?.currentTrack) {
            if (is247 && humanListeners === 0) {
                playbackDisplay = `${ui.uiConfig.emojis.pause} Connected — Waiting for listeners`;
            } else if (player.state === 'EMPTY_VC_PAUSED' || player.pauseReasons?.has('empty_vc') || player.pauseReasons?.has('alone')) {
                playbackDisplay = `${ui.uiConfig.emojis.pause} Waiting for listeners`;
            } else if (player.paused || player.state === 'USER_PAUSED') {
                playbackDisplay = `${ui.uiConfig.emojis.pause} Paused`;
            } else {
                playbackDisplay = `${ui.uiConfig.emojis.play} Playing`;
            }
        }

        const embed = new EmbedBuilder()
            .setTitle('📻 24/7 STATUS')
            .setColor('#FF69B4')
            .addFields(
                { name: 'Status', value: is247 ? '✅ Enabled' : '❌ Disabled', inline: true },
                { name: 'Voice', value: vcName, inline: true },
                { name: 'Human Listeners', value: `${humanListeners}`, inline: true },
                { name: 'Playback', value: playbackDisplay, inline: false }
            )
            .setFooter({ text: 'Swarika • Voice Listener Safety System' })
            .setTimestamp();

        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    // Premium required for toggling
    if (!isPremium) {
        const embed = new EmbedBuilder()
            .setTitle('🔒 PREMIUM REQUIRED')
            .setDescription('24/7 Voice Channel Mode is a Swarika Premium feature.\nPlease upgrade this server or visit our official support server.')
            .setColor('#FF69B4');
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    // Permission check for controlling 24/7 in premium server (Server Owner / Admin / DJ)
    const isOwner = guild.ownerId === member.id;
    const isAdmin = member.permissions.has(PermissionFlagsBits.Administrator);
    const isDJ = DJManager.isDJ(member, guild);

    if (!isOwner && !isAdmin && !isDJ && !PremiumManager.isBotOwner(member.id, client)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createDJRequiredEmbed()));
    }

    if (sub === 'on') {
        const vc = member.voice?.channel;
        const voiceChannelId = vc ? vc.id : null;
        PremiumManager.set247Mode(guild.id, true, voiceChannelId, member.user.tag);

        const player = client.players?.get(guild.id);
        if (player) {
            player.clearInactivityTimer(true);
            player.setVoiceChannelStatus('24/7 Music');
        }

        const embed = new EmbedBuilder()
            .setTitle('📻 24/7 Mode Enabled')
            .setDescription('The bot will now stay in the voice channel permanently and reconnect automatically.')
            .setColor('#FF69B4');
        return await message.reply(ui.fromLegacyEmbed(embed));

    } else if (sub === 'off') {
        PremiumManager.set247Mode(guild.id, false, null, member.user.tag);

        const player = client.players?.get(guild.id);
        if (player) {
            if (!player.currentTrack) {
                player.setVoiceChannelStatus('');
                if (player.queue.length === 0) {
                    player.startIdleDisconnectTimer();
                }
            }
        }

        const embed = new EmbedBuilder()
            .setTitle('📻 24/7 Mode Disabled')
            .setDescription('Normal inactivity disconnection has been restored.')
            .setColor('#FF69B4');
        return await message.reply(ui.fromLegacyEmbed(embed));
    } else {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Usage', 'Usage: `.247 on`, `.247 off`, or `.247 status`')));
    }
}

/**
 * .premium / .prem ... (Swarika Premium Command System)
 */
async function handlePremium(message, rawArgs, client, member) {
    const isOwner = AuthorizationManager.isBotOwner(member.id, client);
    const isStaff = AuthorizationManager.isStaff(member.id);
    const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
    const sub = tokens[0]?.toLowerCase() || 'status';

    switch (sub) {
        case 'add':
        case 'grant': {
            if (!AuthorizationManager.canGrantPremium(member.id)) {
                return await message.reply('⛔ Access Denied: `PREMIUM_GRANT` permission or Bot Owner access required.');
            }

            const guildId = tokens[1] || message.guild.id;
            const duration = tokens[2] || 'permanent';

            let resolvedName = 'Unknown Server';
            try {
                const targetGuild = await client.guilds.fetch(guildId).catch(() => null);
                if (targetGuild) resolvedName = targetGuild.name;
            } catch (_) { }

            const result = PremiumManager.addPremium(guildId, {
                duration,
                grantedBy: member.user.tag,
                guildName: resolvedName
            });

            // Synchronize with EntitlementManager
            await EntitlementManager.grantGuildPremium(guildId, duration, member.id, `Manual Grant by ${member.user.tag}`);

            const record = PremiumManager.getGuildRecord(guildId);
            const expiryDisplay = record?.expiresAt
                ? `<t:${Math.floor(record.expiresAt / 1000)}:d>`
                : 'Permanent';

            const embed = new EmbedBuilder()
                .setTitle('✅ Premium Activated')
                .setDescription('Premium has been activated successfully.')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .addFields(
                    { name: 'Server', value: `**${resolvedName}** (\`${guildId}\`)`, inline: false },
                    { name: 'Plan', value: `${duration}`, inline: true },
                    { name: 'Duration', value: `${duration}`, inline: true },
                    { name: 'Expires', value: expiryDisplay, inline: true },
                    { name: 'Granted By', value: member.user.tag, inline: true },
                    {
                        name: 'Included Features',
                        value: '• ♾️ 24/7 Mode\n• 🎨 Custom Bot Branding\n• ⚡ Enhanced Music & Advanced Queue\n• 🤖 Enhanced Autoplay\n• 👤 Server Owner No-Prefix',
                        inline: false
                    }
                )
                .setFooter({ text: 'Swarika • Premium' });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'extend': {
            if (!AuthorizationManager.canExtendPremium(member.id)) {
                return await message.reply('⛔ Access Denied: `PREMIUM_EXTEND` permission or Bot Owner access required.');
            }

            const guildId = tokens[1];
            const duration = tokens[2];
            if (!guildId || !duration) {
                return await message.reply('❌ Usage: `.premium extend <guildId> <duration>` (e.g. `30d`, `90d`, `1y`)');
            }

            const existingRecord = PremiumManager.getGuildRecord(guildId);
            const prevExpiryDate = existingRecord?.expiresAt
                ? `<t:${Math.floor(existingRecord.expiresAt / 1000)}:d>`
                : (existingRecord?.plan === 'permanent' ? 'Permanent' : 'None');

            const result = PremiumManager.extendPremium(guildId, duration, member.user.tag);
            EntitlementManager.extendGuildPremium(guildId, duration, member.id);

            if (!result.success) {
                return await message.reply(`❌ ${result.error || 'Failed to extend premium.'}`);
            }

            const newExpiryDate = result.record?.expiresAt
                ? `<t:${Math.floor(result.record.expiresAt / 1000)}:d>`
                : 'Permanent';

            let resolvedName = result.record?.guildName || 'Discord Server';
            try {
                const targetGuild = await client.guilds.fetch(guildId).catch(() => null);
                if (targetGuild) resolvedName = targetGuild.name;
            } catch (_) { }

            const embed = new EmbedBuilder()
                .setTitle('✅ Premium Extended')
                .setDescription('Premium subscription has been extended successfully.')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .addFields(
                    { name: 'Server', value: `**${resolvedName}** (\`${guildId}\`)`, inline: false },
                    { name: 'Extension', value: `${duration}`, inline: true },
                    { name: 'Previous Expiry', value: prevExpiryDate, inline: true },
                    { name: 'New Expiry', value: newExpiryDate, inline: true },
                    { name: 'Updated By', value: member.user.tag, inline: true }
                )
                .setFooter({ text: 'Swarika • Premium' });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'remove':
        case 'revoke': {
            if (!AuthorizationManager.canRevokePremium(member.id)) {
                return await message.reply('⛔ Access Denied: `PREMIUM_REVOKE` permission or Bot Owner access required.');
            }

            const guildId = tokens[1] || message.guild.id;
            let resolvedName = 'Discord Server';
            try {
                const targetGuild = await client.guilds.fetch(guildId).catch(() => null);
                if (targetGuild) resolvedName = targetGuild.name;
            } catch (_) { }

            const existingRecord = PremiumManager.getGuildRecord(guildId);
            const prevPlan = existingRecord?.plan || 'Active';
            const prevExpiry = existingRecord?.expiresAt
                ? `<t:${Math.floor(existingRecord.expiresAt / 1000)}:d>`
                : 'Permanent';

            const result = PremiumManager.removePremium(guildId, member.user.tag);
            EntitlementManager.revokeGuildPremium(guildId, member.id, `Manual Revoke by ${member.user.tag}`);

            if (!result.success) {
                return await message.reply(`❌ ${result.error}`);
            }

            const embed = new EmbedBuilder()
                .setTitle('✅ Premium Revoked')
                .setDescription('Server premium subscription has been revoked.')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .addFields(
                    { name: 'Server', value: `**${resolvedName}** (\`${guildId}\`)`, inline: false },
                    { name: 'Resulting Status', value: '⚪ Inactive', inline: true },
                    { name: 'Previous Plan', value: prevPlan, inline: true },
                    { name: 'Previous Expiry', value: prevExpiry, inline: true },
                    { name: 'Revoked By', value: member.user.tag, inline: true },
                    { name: 'History', value: 'Preserved', inline: true }
                )
                .setFooter({ text: 'Swarika • Premium' });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'features': {
            const guildId = tokens[1] || message.guild.id;
            let resolvedName = 'Discord Server';
            try {
                const targetGuild = await client.guilds.fetch(guildId).catch(() => null);
                if (targetGuild) resolvedName = targetGuild.name;
            } catch (_) { }

            const embed = new EmbedBuilder()
                .setTitle('💎 Swarika Premium Features')
                .setDescription(
                    `Explore features available for Premium servers:\n\n` +
                    `♾️ **24/7 Mode**\nKeeps Swarika connected in your voice channel permanently with auto-reconnect.\n\n` +
                    `🎨 **Custom Bot Branding**\nPersonalize bot avatar, banner, bio, and nickname for your server.\n\n` +
                    `⚡ **Enhanced Audio & Queue**\nHigh-fidelity playback, volume controls, and advanced queue manipulation.\n\n` +
                    `🤖 **Enhanced Autoplay**\nContext-aware automatic song recommendations when queue ends.\n\n` +
                    `👤 **Server Owner No-Prefix**\nServer owners can execute music commands directly without prefix.`
                )
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setFooter({ text: 'Swarika • Premium Features' });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'status': {
            const guildId = tokens[1] || message.guild.id;
            const isPrem = EntitlementManager.hasGuildPremium(guildId);
            const record = PremiumManager.getGuildRecord(guildId) || {};
            let resolvedName = record.guildName || 'Discord Server';
            try {
                const targetGuild = await client.guilds.fetch(guildId).catch(() => null);
                if (targetGuild) resolvedName = targetGuild.name;
            } catch (_) { }

            const expiryText = (isPrem && record.expiresAt)
                ? `<t:${Math.floor(record.expiresAt / 1000)}:d>`
                : (isPrem ? 'Permanent' : 'None');

            const embed = new EmbedBuilder()
                .setTitle('💎 Premium Status')
                .setDescription(`**${resolvedName}** (\`${guildId}\`)`)
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .addFields(
                    { name: 'Status', value: isPrem ? '🟢 Active' : '⚪ Inactive', inline: true },
                    { name: 'Plan', value: isPrem ? (record.plan || 'Active') : 'Free Tier', inline: true },
                    { name: 'Expires', value: expiryText, inline: true },
                    {
                        name: 'Enabled Features',
                        value: isPrem
                            ? `• ♾️ 24/7 Mode: ${record.twentyFourSeven?.enabled ? '🟢 Enabled' : '⚪ Disabled'}\n• 🎨 Custom Branding: 🟢 Available\n• 👤 Server Owner No-Prefix: 🟢 Enabled\n• ⚡ Enhanced Music & Advanced Queue`
                            : '⚪ None (Upgrade to unlock 24/7, Custom Branding, and more)',
                        inline: false
                    }
                )
                .setFooter({ text: 'Swarika • Premium' });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'info': {
            const guildId = tokens[1] || message.guild.id;
            const isPrem = PremiumManager.isPremiumGuild(guildId);
            const record = PremiumManager.getGuildRecord(guildId) || {};

            let serverName = record.guildName || 'Discord Server';
            try {
                const fetched = await client.guilds.fetch(guildId).catch(() => null);
                if (fetched) serverName = fetched.name;
            } catch (_) { }

            const expiryText = (isPrem && record.expiresAt)
                ? `<t:${Math.floor(record.expiresAt / 1000)}:d>`
                : (isPrem ? 'Permanent' : 'None');

            const embed = new EmbedBuilder()
                .setTitle('💎 Swarika Premium')
                .setDescription(`**${serverName}**`)
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .addFields(
                    {
                        name: 'Subscription Status',
                        value: `• **Status:** ${isPrem ? '🟢 Active' : '⚪ Inactive'}\n• **Plan:** ${isPrem ? (record.plan || 'Active') : 'Free Tier'}`,
                        inline: true
                    },
                    {
                        name: 'Subscription Details',
                        value: `• **Expires:** ${expiryText}\n• **Granted:** ${record.grantedAt ? `<t:${Math.floor(record.grantedAt / 1000)}:d>` : 'None'}\n• **Granted By:** ${record.grantedBy || 'None'}`,
                        inline: true
                    },
                    {
                        name: 'Premium Features',
                        value: `• ♾️ 24/7 Mode: ${record.twentyFourSeven?.enabled ? '🟢 Enabled' : '⚪ Disabled'}\n• ⚡ Server No-Prefix: ${record.noPrefixUsers?.length || 0} user(s)\n• 🎨 Custom Branding: ${isPrem ? '🟢 Available' : '⚪ Locked'}`,
                        inline: false
                    },
                    {
                        name: 'Relevant Guild ID',
                        value: `\`${guildId}\``,
                        inline: false
                    }
                )
                .setFooter({ text: 'Swarika • Premium' });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'list': {
            if (!AuthorizationManager.canViewPremium(member.id)) {
                return await message.reply('⛔ Access Denied: `PREMIUM_VIEW` permission or Bot Owner access required.');
            }

            const premiumGuilds = PremiumManager.getAllPremiumGuilds();
            if (premiumGuilds.length === 0) {
                return await message.reply('📋 No active premium servers currently registered.');
            }

            const page = parseInt(tokens[1], 10) || 1;
            const itemsPerPage = 5;
            const totalPages = Math.ceil(premiumGuilds.length / itemsPerPage) || 1;
            const safePage = Math.max(1, Math.min(totalPages, page));

            const startIdx = (safePage - 1) * itemsPerPage;
            const pageGuilds = premiumGuilds.slice(startIdx, startIdx + itemsPerPage);

            let desc = '';
            pageGuilds.forEach((g, i) => {
                const num = startIdx + i + 1;
                const is247 = g.twentyFourSeven?.enabled ? '🟢 Active' : '⚪ Disabled';
                const noprefixCount = g.noPrefixUsers?.length || 0;

                let statusDisplay = '🟢 Active';
                if (g.status === 'expired' || (g.expiresAt && g.expiresAt < Date.now())) {
                    statusDisplay = '🔴 Expired';
                } else if (g.status === 'inactive' || g.active === false) {
                    statusDisplay = '⚪ Inactive';
                }

                let expiry = 'Permanent';
                if (g.expiresAt) {
                    expiry = `<t:${Math.floor(g.expiresAt / 1000)}:d>`;
                }

                desc += `${num}. ✨ **${g.guildName || 'Unknown Server'}**\n\`${g.guildId}\`\n${statusDisplay} · ${expiry}\n♾️ 24/7: ${is247} · ⚡ No-Prefix: ${noprefixCount} user(s)\n\n`;
            });

            const embed = new EmbedBuilder()
                .setTitle('👑 Swarika Premium — Active Servers')
                .setDescription(`Currently active Premium servers directory:\n\n${desc.trim()}`)
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setFooter({ text: `Swarika • Page ${safePage}/${totalPages} • Total: ${premiumGuilds.length} servers` });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case '247': {
            if (!AuthorizationManager.canManage247(member.id)) {
                return await message.reply('⛔ Access Denied: `247_MANAGE` permission or Bot Owner access required.');
            }

            const guildId = tokens[1];
            const state = tokens[2]?.toLowerCase();
            if (!guildId || !['on', 'off', 'status'].includes(state)) {
                return await message.reply('❌ Usage: `.premium 247 <guildId> on/off/status`');
            }

            if (state === 'status') {
                const is247 = PremiumManager.is247Enabled(guildId);
                return await message.reply(`📻 24/7 status for guild \`${guildId}\`: **${is247 ? 'ON' : 'OFF'}**`);
            }

            const enable = state === 'on';
            const res = PremiumManager.set247Mode(guildId, enable, null, `Remote:${member.user.tag}`);
            if (!res.success) {
                return await message.reply(`❌ ${res.message || res.error}`);
            }

            const player = client.players?.get(guildId);
            if (player) {
                if (enable) {
                    player.clearInactivityTimer(true);
                    player.setVoiceChannelStatus('24/7 Music');
                } else if (!player.currentTrack) {
                    player.setVoiceChannelStatus('');
                    if (player.queue.length === 0) {
                        player.startIdleDisconnectTimer();
                    }
                }
            }

            return await message.reply(`📻 Remotely set 24/7 mode to **${enable ? 'ON' : 'OFF'}** for guild \`${guildId}\`.`);
        }

        default:
            return await message.reply('❌ Available premium commands: `grant`, `extend`, `revoke`, `info`, `status`, `features`, `list`, `247`.');
    }
}

/**
 * .noprefix ... (Global Individual No-Prefix & Server Premium Guild No-Prefix Management)
 */
async function handleNoPrefixCommand(message, rawArgs, client, member) {
    const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
    const sub = tokens[0]?.toLowerCase() || 'help';

    // Team member personal no-prefix toggle: .noprefix on | off
    if (sub === 'on' || sub === 'off') {
        const access = require('../utils/access');
        const ui = require('../ui/components');
        if (!access.isTeam(member.id)) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'error',
                title: 'No Permission',
                message: 'Only **Swarika Staff & Owners** can toggle personal no-prefix mode.'
            }));
        }
        const enabled = access.setNoPrefixEnabled(member.id, sub === 'on');
        return await message.reply(ui.createStatusContainerPayload({
            state: 'success',
            title: 'No-Prefix Updated',
            message: enabled
                ? 'Personal no-prefix mode is now **Enabled** (`on`).'
                : 'Personal no-prefix mode is now **Disabled** (`off`). Use `.noprefix on` to re-enable.'
        }));
    }

    // 1. Guild commands: .noprefix guild status / add / remove / list
    if (sub === 'guild') {
        const action = tokens[1]?.toLowerCase() || 'status';
        if (action === 'status') {
            const isPrem = EntitlementManager.hasGuildPremium(message.guild.id);
            const ownerId = message.guild.ownerId;
            const embed = new EmbedBuilder()
                .setTitle('⚡ Guild No-Prefix Status')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setDescription(`**Server Premium:** ${isPrem ? '🟢 Active' : '⚪ Inactive'}\n**Guild Owner:** <@${ownerId}>\n**Owner Guild No-Prefix:** ${isPrem ? '🟢 Unlocked' : '⚪ Locked'}\n\n*Note: Server Premium Guild No-Prefix is strictly for the Discord Server Owner of this server. It does not grant Global No-Prefix.*`);
            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (action === 'list') {
            const targetGuildId = tokens[2] || message.guild.id;
            const users = PremiumManager.getNoPrefixUsers(targetGuildId);
            const desc = users.length > 0
                ? users.map((u, i) => `${i + 1}. <@${u}> (\`${u}\`)`).join('\n')
                : 'No users currently allowlisted for no-prefix in this server.';

            const embed = new EmbedBuilder()
                .setTitle('⚡ Server No-Prefix Users')
                .setDescription(`**Server ID:** \`${targetGuildId}\`\n\n${desc}\n\n**Total:** ${users.length} user(s)`)
                .setColor(config.bot?.embedColor || '#FF6B6B');

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (action === 'add' || action === 'remove') {
            if (!AuthorizationManager.canGrantNoPrefix(member.id)) {
                return await message.reply('⛔ Access Denied: `NOPREFIX_GRANT` permission or Bot Owner access required.');
            }
            const targetGuildId = tokens[2] && /^\d{17,20}$/.test(tokens[2]) && tokens[3] ? tokens[2] : message.guild.id;
            const targetUser = tokens[3] || tokens[2];
            if (!targetUser) {
                return await message.reply(`❌ Usage: \`.noprefix guild ${action} [guildId] <@User/ID>\``);
            }
            const cleanUserId = targetUser.replace(/[<@!>]/g, '').trim();

            if (action === 'add') {
                const res = PremiumManager.addNoPrefixUser(targetGuildId, cleanUserId, member.user?.tag || member.id);
                if (!res.success) return await message.reply(`❌ ${res.message || res.error}`);
                const embed = new EmbedBuilder()
                    .setTitle('⚡ Guild No-Prefix Granted')
                    .setColor(config.bot?.embedColor || '#FF6B6B')
                    .addFields(
                        { name: 'User', value: `<@${cleanUserId}> (\`${cleanUserId}\`)`, inline: true },
                        { name: 'Server', value: `\`${targetGuildId}\``, inline: true },
                        { name: 'Status', value: '🟢 Active', inline: true },
                        { name: 'Granted By', value: member.user?.tag || member.id, inline: true }
                    );
                return await message.reply(ui.fromLegacyEmbed(embed));
            } else {
                const res = PremiumManager.removeNoPrefixUser(targetGuildId, cleanUserId, member.user?.tag || member.id);
                if (!res.success) return await message.reply(`❌ ${res.error}`);
                const embed = new EmbedBuilder()
                    .setTitle('⚡ Guild No-Prefix Revoked')
                    .setColor(config.bot?.embedColor || '#FF6B6B')
                    .setDescription(`Removed <@${cleanUserId}> from guild no-prefix allowlist in server \`${targetGuildId}\`.`);
                return await message.reply(ui.fromLegacyEmbed(embed));
            }
        }

        return await message.reply('❌ Usage: `.noprefix guild status` or `.noprefix guild add/remove/list [guildId] <@User>`');
    }

    // 2. 7-Day No-Prefix Trial System Commands (Section 51-60)
    if (sub === 'trial') {
        const trialAction = tokens[1]?.toLowerCase();
        const target = tokens[2];

        if (trialAction === 'setup') {
            if (!AuthorizationManager.canGrantNoPrefix(member.id) && !AuthorizationManager.isBotOwner(member.id, client)) {
                return await message.reply('⛔ Access Denied: `NOPREFIX_GRANT` permission or Bot Owner access required.');
            }
            const targetChannelId = target?.replace(/[<#>]/g, '').trim() || message.channel.id;
            const res = await NoPrefixTrialManager.deployTrialPanel(message.guild, targetChannelId);
            if (!res.success) {
                return await message.reply(`❌ Failed to deploy trial panel: ${res.error}`);
            }
            return await message.reply(`✅ 7-Day No-Prefix Trial Panel deployed in <#${targetChannelId}>.`);
        }

        if (trialAction === 'preview') {
            if (!AuthorizationManager.canViewNoPrefix(member.id) && !AuthorizationManager.isBotOwner(member.id, client)) {
                return await message.reply('⛔ Access Denied: `NOPREFIX_VIEW` permission or Bot Owner access required.');
            }
            const embed = NoPrefixTrialManager.embedBuilder.buildTrialPanelEmbed({}, client);
            const row = NoPrefixTrialManager.embedBuilder.buildTrialButtonRow({});
            return await message.reply({ content: '🔍 **Trial Panel Preview:**', embeds: [embed], components: [row] });
        }

        if (trialAction === 'edit') {
            if (!AuthorizationManager.canGrantNoPrefix(member.id) && !AuthorizationManager.isBotOwner(member.id, client)) {
                return await message.reply('⛔ Access Denied: `NOPREFIX_GRANT` permission or Bot Owner access required.');
            }
            const field = tokens[2]?.toLowerCase();
            const val = tokens.slice(3).join(' ').trim();
            if (!field || !val) {
                return await message.reply('❌ Usage: `.noprefix trial edit <title | description | color> <new value>`');
            }
            const currentRec = AuthorizationManager.db.data.noPrefixTrialPanels?.[message.guild.id];
            const cfg = currentRec?.configuration || {};
            if (field === 'title') cfg.title = val;
            else if (field === 'description' || field === 'desc') cfg.description = val;
            else if (field === 'color') cfg.color = val;
            else return await message.reply('❌ Field must be title, description, or color.');

            if (currentRec) {
                currentRec.configuration = cfg;
                AuthorizationManager.db.save();
                if (currentRec.channelId) {
                    await NoPrefixTrialManager.deployTrialPanel(message.guild, currentRec.channelId, cfg);
                }
            }
            return await message.reply(`✅ Updated trial panel **${field}**.`);
        }

        if (trialAction === 'status') {
            if (!AuthorizationManager.canViewNoPrefix(member.id) && !AuthorizationManager.isBotOwner(member.id, client)) {
                return await message.reply('⛔ Access Denied: `NOPREFIX_VIEW` permission or Bot Owner access required.');
            }
            const stats = NoPrefixTrialManager.getStats();
            const embed = new EmbedBuilder()
                .setTitle('⚡ 7-Day No-Prefix Trial System Status')
                .setColor('#FFD700')
                .addFields(
                    { name: 'Total Trials Claimed', value: `${stats.totalClaimed}`, inline: true },
                    { name: 'Currently Active Trials', value: `${stats.active}`, inline: true },
                    { name: 'Expired Trials', value: `${stats.expired}`, inline: true }
                )
                .setFooter({ text: 'Swarika • Free Trial Diagnostics' })
                .setTimestamp();
            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (trialAction === 'reset') {
            // STRICTLY BOT OWNER ONLY (Section 59 & 60)
            if (!AuthorizationManager.isBotOwner(member.id, client)) {
                return await message.reply('⛔ Access Denied: Only the Primary Bot Owner can reset trial eligibility.');
            }
            if (!target) {
                return await message.reply('❌ Usage: `.noprefix trial reset <@User/ID>`');
            }
            const res = NoPrefixTrialManager.resetTrialEligibility(target, member.id);
            return await message.reply(res.message);
        }

        // Default trial help
        const embed = new EmbedBuilder()
            .setTitle('⚡ 7-Day No-Prefix Free Trial Operations')
            .setColor('#FFD700')
            .setDescription('Manage the 7-day free trial program for Swarika No-Prefix.')
            .addFields({
                name: 'Available Commands',
                value:
                    '• `.noprefix trial setup [#channel]` — Deploy public trial panel\n' +
                    '• `.noprefix trial preview` — Preview the trial panel embed & button\n' +
                    '• `.noprefix trial edit <title|description|color> <val>` — Edit trial panel\n' +
                    '• `.noprefix trial status` — System statistics for trial claims\n' +
                    '• `.noprefix trial reset <@User/ID>` — (Bot Owner Only) Reset user trial eligibility'
            })
            .setFooter({ text: 'Swarika • 7-Day Trial System' });
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    // 3. Global & Individual Entitlement Commands
    let action = '';
    let targetResolvable = '';
    let duration = null;

    if (sub === 'global') {
        action = tokens[1]?.toLowerCase() || 'help';
        targetResolvable = tokens[2] || '';
        duration = tokens[3] ? tokens[3].toLowerCase().trim() : null;
    } else if (['grant', 'revoke', 'add', 'remove', 'info', 'list', 'status'].includes(sub)) {
        action = sub;
        targetResolvable = tokens[1] || '';
        duration = tokens[2] ? tokens[2].toLowerCase().trim() : null;
    } else {
        action = 'help';
    }

    switch (action) {
        case 'add':
        case 'grant': {
            if (!AuthorizationManager.canGrantNoPrefix(member.id)) {
                return await message.reply('⛔ Access Denied: Bot Owner or `NOPREFIX_GRANT` permission required.');
            }
            if (!targetResolvable) {
                return await message.reply('❌ Usage: `.noprefix global add <@User/ID> [duration]` (e.g. `30d`, `90d`, `1y`, or omit for permanent)');
            }
            const cleanUserId = targetResolvable.replace(/[<@!>]/g, '').trim();
            if (!cleanUserId || !/^\d{17,20}$/.test(cleanUserId)) {
                return await message.reply('❌ Please provide a valid Discord User ID or @mention.');
            }

            const res = await EntitlementManager.grantIndividualNoPrefix(cleanUserId, duration, member.user?.tag || member.id, 'Global No-Prefix');
            PremiumManager.addGlobalNoPrefixUser(cleanUserId, duration || 'permanent', member.user?.tag || member.id);

            const expiresDisplay = res.record?.expiresAt
                ? `<t:${Math.floor(res.record.expiresAt / 1000)}:F> (<t:${Math.floor(res.record.expiresAt / 1000)}:R>)`
                : 'Never (Permanent)';

            const embed = new EmbedBuilder()
                .setTitle('⚡ Global No-Prefix Granted')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setDescription(`Successfully granted Global Individual No-Prefix entitlement to <@${cleanUserId}>.`)
                .addFields(
                    { name: 'User', value: `<@${cleanUserId}>\n\`${cleanUserId}\``, inline: true },
                    { name: 'Entitlement Type', value: '`global_no_prefix`', inline: true },
                    { name: 'Status', value: '🟢 Active', inline: true },
                    { name: 'Duration / Plan', value: res.record?.plan || (duration || 'permanent'), inline: true },
                    { name: 'Expires At', value: expiresDisplay, inline: true },
                    { name: 'Granted By', value: member.user?.tag || member.id, inline: true },
                    { name: 'Scope', value: '🌐 Global across all eligible servers (no server ownership required)', inline: false }
                )
                .setFooter({ text: 'Swarika • Global Entitlement System' })
                .setTimestamp();

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'remove':
        case 'revoke': {
            if (!AuthorizationManager.canRevokeNoPrefix(member.id)) {
                return await message.reply('⛔ Access Denied: Bot Owner or `NOPREFIX_REVOKE` permission required.');
            }
            if (!targetResolvable) {
                return await message.reply('❌ Usage: `.noprefix global remove <@User/ID>`');
            }
            const cleanUserId = targetResolvable.replace(/[<@!>]/g, '').trim();
            if (!cleanUserId || !/^\d{17,20}$/.test(cleanUserId)) {
                return await message.reply('❌ Please provide a valid Discord User ID or @mention.');
            }

            const res = EntitlementManager.revokeIndividualNoPrefix(cleanUserId, member.user?.tag || member.id);
            PremiumManager.removeGlobalNoPrefixUser(cleanUserId, member.user?.tag || member.id);

            if (!res.success && !res.record) {
                return await message.reply(`❌ ${res.error || 'User does not have an active Global No-Prefix entitlement.'}`);
            }

            const embed = new EmbedBuilder()
                .setTitle('⚡ Global No-Prefix Revoked')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setDescription(`Global Individual No-Prefix has been revoked for <@${cleanUserId}>.`)
                .addFields(
                    { name: 'User', value: `<@${cleanUserId}>\n\`${cleanUserId}\``, inline: true },
                    { name: 'Status', value: '⚪ Inactive', inline: true },
                    { name: 'Revoked By', value: member.user?.tag || member.id, inline: true }
                )
                .setFooter({ text: 'Swarika • Global Entitlement System' })
                .setTimestamp();

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'status':
        case 'info': {
            const targetId = targetResolvable ? targetResolvable.replace(/[<@!>]/g, '').trim() : member.id;
            const isSelf = targetId === member.id;
            if (!isSelf && !AuthorizationManager.canViewNoPrefix(member.id)) {
                return await message.reply('⛔ Access Denied: You may only view your own status unless you have `NOPREFIX_VIEW` permission or Bot Owner access.');
            }

            const record = EntitlementManager.getUserNoPrefix(targetId);
            const isGlobalActive = EntitlementManager.isGlobalNoPrefixUser(targetId);

            let statusText = '⚪ Inactive';
            if (isGlobalActive) {
                statusText = '🟢 Active';
            } else if (record && record.status === 'expired') {
                statusText = '⌛ Expired';
            } else if (record && (record.status === 'revoked' || record.active === false)) {
                statusText = '🚫 Revoked';
            }

            const expiresDisplay = record?.expiresAt
                ? `<t:${Math.floor(record.expiresAt / 1000)}:d>`
                : (record ? 'Permanent' : 'None');

            const embed = new EmbedBuilder()
                .setTitle('⚡ No-Prefix')
                .setDescription(`**Global Individual No-Prefix**\nUser: <@${targetId}> (\`${targetId}\`)`)
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .addFields(
                    { name: 'Status', value: statusText, inline: true },
                    { name: 'Type', value: 'Global Individual', inline: true },
                    { name: 'Expires', value: expiresDisplay, inline: true },
                    { name: 'Scope', value: '🌐 Global across all servers', inline: true },
                    { name: 'Example', value: '`play Tum Hi Ho`', inline: true }
                )
                .setFooter({ text: 'Swarika • No-Prefix' });

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        case 'list': {
            if (!AuthorizationManager.canViewNoPrefix(member.id)) {
                return await message.reply('⛔ Access Denied: `NOPREFIX_VIEW` permission or Bot Owner access required.');
            }

            const globalUsers = EntitlementManager.getAllGlobalNoPrefixUsers();
            if (globalUsers.length === 0) {
                return await message.reply('📋 No active users currently granted Global No-Prefix access.');
            }

            const page = parseInt(targetResolvable, 10) || 1;
            const itemsPerPage = 10;
            const totalPages = Math.ceil(globalUsers.length / itemsPerPage) || 1;
            const safePage = Math.max(1, Math.min(totalPages, page));

            const startIdx = (safePage - 1) * itemsPerPage;
            const pageUsers = globalUsers.slice(startIdx, startIdx + itemsPerPage);

            let desc = '';
            pageUsers.forEach((uid, i) => {
                const rec = EntitlementManager.getUserNoPrefix(uid);
                const expiry = rec?.expiresAt ? `<t:${Math.floor(rec.expiresAt / 1000)}:R>` : 'Permanent';
                desc += `**${startIdx + i + 1}.** <@${uid}> (\`${uid}\`) — ${expiry} [${rec?.plan || 'Active'}]\n`;
            });

            const embed = new EmbedBuilder()
                .setTitle('⚡ Global No-Prefix Directory')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setDescription(`**Scope:** 🌐 ALL Eligible Guilds\n\n${desc}`)
                .setFooter({ text: `Page ${safePage}/${totalPages} • Total: ${globalUsers.length} user(s)` })
                .setTimestamp();

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        default: {
            const embed = new EmbedBuilder()
                .setTitle('⚡ Global No-Prefix Management')
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setDescription('Global No-Prefix is a user-level entitlement working across all servers.')
                .addFields(
                    {
                        name: 'Management Commands (Bot Owner / Authorized Staff)', value:
                            '`.noprefix global add <@User/ID> [duration]` — Grant global no-prefix access\n' +
                            '`.noprefix global remove <@User/ID>` — Revoke global no-prefix access\n' +
                            '`.noprefix global info <@User/ID>` — Check user entitlement details\n' +
                            '`.noprefix global list` — List all global no-prefix users\n' +
                            '`.noprefix grant <@User/ID> [duration]` — Canonical alias to grant\n' +
                            '`.noprefix revoke <@User/ID>` — Canonical alias to revoke\n' +
                            '`.noprefix info [@User/ID]` — Canonical alias for info'
                    },
                    { name: 'Server Premium Guild Status', value: '`.noprefix guild status` — View guild owner no-prefix status' }
                )
                .setFooter({ text: 'Swarika • Global Entitlement System' });
            return await message.reply(ui.fromLegacyEmbed(embed));
        }
    }
}

/**
 * .musicstatus / .botmusicstatus (System Diagnostics & Telemetry)
 */
async function handleMusicStatus(message, client) {
    const player = client.players?.get(message.guild.id);
    const lavalinkReady = LavalinkManager.isNodeReady();
    const is247 = PremiumManager.is247Enabled(message.guild.id);
    const CacheManager = require('../src/services/CacheManager');
    const SearchService = require('../src/services/SearchService');
    const SpotifyManager = require('../src/SpotifyManager');
    const cacheStats = CacheManager.getStats();

    const spotifyStatus = SpotifyManager.isConfigured() ? '🟢 Ready' : '🟡 Fallback';
    const lavalinkStatus = lavalinkReady ? '🟢 Ready' : '🟡 Offline (Fallback)';
    const latestLatency = SearchService.latestLatencyMs ? `${SearchService.latestLatencyMs}ms` : '< 10ms';
    const searchEngine = lavalinkReady ? 'Lavalink REST + Spotify' : 'Spotify + yt-dlp';
    const audioBackend = lavalinkReady ? 'Lavalink Player' : 'Legacy (FFmpeg/yt-dlp)';

    let voiceConn = '⚪ Idle';
    if (player?.connection) {
        voiceConn = `🟢 Connected (${player.voiceChannel?.name || 'Voice'})`;
    } else if (player?.lavalinkPlayer) {
        voiceConn = `🟢 Lavalink (${player.voiceChannel?.name || 'Voice'})`;
    }

    const embed = new EmbedBuilder()
        .setTitle('🔧 Swarika System Diagnostics')
        .setDescription('Real-time operational health and service telemetry.')
        .setColor(config.bot?.embedColor || '#FF6B6B')
        .addFields(
            {
                name: '🌐 Core Services',
                value: `• **Discord Gateway:** 🟢 Online\n• **Spotify API:** ${spotifyStatus}\n• **Lavalink:** ${lavalinkStatus}`,
                inline: false
            },
            {
                name: '🔎 Search & Audio',
                value: `• **Search:** ${searchEngine}\n• **Audio:** ${audioBackend}\n• **Search Latency:** ${latestLatency || 'Not Available'}`,
                inline: false
            },
            {
                name: '🗂️ Cache',
                value: cacheStats
                    ? `• **Search:** ${cacheStats.searchHits} Hits / ${cacheStats.searchMisses} Misses (${cacheStats.searchHitRate})\n• **Mirror:** ${cacheStats.mirrorHits} Hits / ${cacheStats.mirrorMisses} Misses (${cacheStats.mirrorHitRate})\n• **Entries:** Spotify ${cacheStats.entries?.spotifySearch ?? 0} · Lavalink ${cacheStats.entries?.lavalinkSearch ?? 0} · Mirrors ${cacheStats.entries?.mirrors ?? 0}`
                    : '• **Cache:** Not Available',
                inline: false
            },
            {
                name: '🎧 Voice',
                value: `• **Connection:** ${voiceConn}\n• **Active Queue:** ${player ? `${player.queue.length} track(s)` : '0 tracks'}\n• **24/7 Mode:** ${is247 ? '🟢 Enabled' : '⚪ Disabled'}`,
                inline: false
            }
        )
        .setFooter({ text: 'Swarika • System Diagnostics' })
        .setTimestamp();

    await message.reply(ui.fromLegacyEmbed(embed));
}

/**
 * .custom avatar <url> | banner <url> | bio <text> | nickname <name> | preview | status | reset <field/all>
 */
async function handleCustom(message, rawArgs, client, member) {
    if (!message.guild) return;

    const tokens = rawArgs.split(/\s+/).filter(Boolean);
    const sub = tokens[0]?.toLowerCase();

    if (!sub || sub === 'help') {
        const screens = require('../ui/screens');
        const prefix = GuildSettingsManager.getPrefix(message.guild?.id) || '.';
        return await message.reply(screens.createOwnerHelpPayload({ prefix, guild: message.guild, client }));
    }

    // Section 8: Strict Authorization Check (Server Owner with Server Premium OR Bot Owner debug bypass)
    const isBotOwner = AuthorizationManager.isBotOwner(member.id, client);
    const isServerOwner = message.guild.ownerId === member.id;
    const hasPremium = EntitlementManager.hasGuildPremium(message.guild.id);
    const premRec = EntitlementManager.getGuildPremium(message.guild.id);
    console.log('[Custom] Premium verification:', {
        guildId: message.guild.id,
        premiumStatus: hasPremium,
        subscriptionTier: premRec?.tier || premRec?.plan || 'none',
        expiryDate: premRec?.expiresAt ? new Date(premRec.expiresAt).toISOString() : (hasPremium ? 'Lifetime' : 'none'),
        verificationResult: hasPremium || isBotOwner
    });

    if (!isServerOwner && !isBotOwner) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
            'Access Denied',
            'Custom Bot Branding is exclusive to the Discord Server Owner.'
        )));
    }

    if (!hasPremium && !isBotOwner) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
            'Server Premium Required',
            'Custom Bot Branding is a Server Premium feature exclusive to Server Owners.\nUse `/premium` or visit our website to upgrade this server.'
        )));
    }

    // Section 13: Per-guild/per-user cooldown protection
    const actionKey = sub === 'reset' ? `reset_${tokens[1]?.toLowerCase() || 'all'}` : sub;
    const cd = CustomBrandingManager.checkCooldown(message.guild.id, member.id, actionKey || 'default');
    if (cd.limited) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
            'Cooldown Active',
            `Please wait ${cd.remaining}s before updating custom branding again.`
        )));
    }

    // Section 5: .custom preview
    if (sub === 'preview') {
        const branding = CustomBrandingManager.getBranding(message.guild.id);
        const embed = new EmbedBuilder()
            .setTitle(`🎨 Custom Branding Preview: ${message.guild.name}`)
            .setColor(branding.embedColor || config.bot?.embedColor || '#FF6B6B')
            .addFields(
                { name: 'Guild', value: message.guild.name, inline: true },
                { name: 'Bot Nickname', value: branding.nickname || '*(Default)*', inline: true },
                { name: 'Premium Status', value: branding.isPremium ? '🟢 Active (Server Premium)' : '⚪ Inactive', inline: true },
                { name: 'Bot Avatar', value: branding.avatar ? `[View Avatar](${branding.avatar})` : '*(Default)*', inline: true },
                { name: 'Bot Banner', value: branding.banner ? `[View Banner](${branding.banner})` : '*(Default)*', inline: true },
                { name: 'Bot Bio', value: branding.bio || '*(Default)*', inline: false }
            )
            .setFooter({ text: 'Swarika • Custom Branding' })
            .setTimestamp();

        if (branding.avatar) embed.setThumbnail(branding.avatar);
        if (branding.banner) embed.setImage(branding.banner);

        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    // Section 6: .custom status
    if (sub === 'status') {
        const branding = CustomBrandingManager.getBranding(message.guild.id);
        const embed = new EmbedBuilder()
            .setTitle(`🎨 Custom Branding Status: ${message.guild.name}`)
            .setColor(branding.embedColor || config.bot?.embedColor || '#FF6B6B')
            .setDescription('Current guild custom branding configuration status:')
            .addFields(
                { name: 'Avatar', value: branding.avatar ? '✅ Custom' : '⚪ Default', inline: true },
                { name: 'Banner', value: branding.banner ? '✅ Custom' : '⚪ Default', inline: true },
                { name: 'Bio', value: branding.bio ? '✅ Custom' : '⚪ Default', inline: true },
                { name: 'Nickname', value: branding.nickname ? '✅ Custom' : '⚪ Default', inline: true },
                { name: 'Premium', value: branding.isPremium ? '✅ Active' : '⚪ Inactive', inline: true }
            )
            .setFooter({ text: 'Swarika • Custom Branding' })
            .setTimestamp();

        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    // Section 7: .custom reset <avatar|banner|bio|nickname|all>
    if (sub === 'reset') {
        const field = tokens[1]?.toLowerCase();
        const validFields = ['avatar', 'banner', 'bio', 'about', 'nickname', 'nick', 'name', 'all'];
        if (!field || !validFields.includes(field)) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
                'Invalid Reset Field',
                'Usage: `.custom reset <avatar | banner | bio | nickname | all>`'
            )));
        }
        const res = await CustomBrandingManager.resetBranding(message.guild.id, field, member.id, message.guild);
        if (res.success) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSuccessEmbed('Branding Reset', res.message)));
        }
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Error', res.message)));
    }

    // Section 4: .custom nickname <name>
    if (sub === 'nickname' || sub === 'nick') {
        const nick = tokens.slice(1).join(' ').trim();
        if (!nick) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
                'Missing Nickname',
                'Usage: `.custom nickname <new name>`'
            )));
        }
        const res = await CustomBrandingManager.setBranding(message.guild.id, { nickname: nick }, member.id, message.guild);
        if (res.success) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSuccessEmbed('Nickname Updated', `Server bot nickname updated to: **${nick}**`)));
        }
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Error', res.message)));
    }

    // Section 1 & 16: .custom avatar <url/attachment>
    if (sub === 'avatar') {
        const attachment = message.attachments?.first();
        const urlArg = tokens[1]?.trim();
        const avatarUrl = attachment ? attachment.url : urlArg;

        if (!avatarUrl) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
                'Missing Image',
                'Usage: `.custom avatar <image URL or attachment>`'
            )));
        }
        const res = await CustomBrandingManager.setBranding(message.guild.id, { avatar: avatarUrl }, member.id, message.guild);
        if (res.success) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSuccessEmbed('Avatar Updated', 'Server bot avatar updated successfully.')));
        }
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Error', res.message)));
    }

    // Section 2 & 16: .custom banner <url/attachment>
    if (sub === 'banner') {
        const attachment = message.attachments?.first();
        const urlArg = tokens[1]?.trim();
        const bannerUrl = attachment ? attachment.url : urlArg;

        if (!bannerUrl) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
                'Missing Image',
                'Usage: `.custom banner <image URL or attachment>`'
            )));
        }
        const res = await CustomBrandingManager.setBranding(message.guild.id, { banner: bannerUrl }, member.id, message.guild);
        if (res.success) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSuccessEmbed('Banner Updated', 'Server bot banner updated successfully.')));
        }
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Error', res.message)));
    }

    // Section 3: .custom bio <text>
    if (sub === 'bio' || sub === 'about') {
        const bio = tokens.slice(1).join(' ').trim();
        if (!bio) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
                'Missing Bio Text',
                'Usage: `.custom bio <text>`'
            )));
        }
        const res = await CustomBrandingManager.setBranding(message.guild.id, { bio }, member.id, message.guild);
        if (res.success) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createSuccessEmbed('Bio Updated', 'Server bot bio updated successfully.')));
        }
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Error', res.message)));
    }

    const usageText = '• `.custom avatar <URL or attachment>` - Set custom bot avatar for this server\n' +
        '• `.custom banner <URL or attachment>` - Set custom bot banner for this server\n' +
        '• `.custom bio <text>` - Set custom bot bio for this server\n' +
        '• `.custom nickname <name>` - Set custom bot nickname for this server\n' +
        '• `.custom preview` - View current guild branding preview\n' +
        '• `.custom status` - View current branding configuration status\n' +
        '• `.custom reset <avatar | banner | bio | nickname | all>` - Reset branding properties';

    return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createStatusEmbed({
        title: '🎨 Custom Bot Branding Commands',
        description: usageText,
        color: config.bot?.embedColor || '#FF6B6B',
        member
    })));
}

/**
 * .help / .commands [category | command]
 */
async function handleHelp(message, rawArgs, client, member) {
    const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
    const firstArg = tokens[0]?.toLowerCase() || null;

    const screens = require('../ui/screens');
    const { scheduleHelpExpiry } = require('../commands/help');
    const prefix = GuildSettingsManager.getPrefix(message.guild?.id) || '.';

    const opts = {
        client,
        guild: message.guild,
        userId: member.id,
        prefix,
        category: 'home',
        commandQuery: firstArg
    };

    const payload = screens.createHelpPayload(opts);
    const sent = await message.reply(payload);
    scheduleHelpExpiry(sent, opts);
    return sent;
}

async function handleStaff(message, rawArgs, client, member) {
    const access = require('../utils/access');
    const ui = require('../ui/components');
    const screens = require('../ui/screens');

    if (!access.isOwner(member.id)) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'No Permission',
            message: 'Only **Bot Owners** can manage bot staff.'
        }));
    }

    const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
    const sub = (tokens[0] || 'list').toLowerCase();

    if (sub === 'add') {
        const rawTarget = tokens[1];
        const targetId = rawTarget?.replace(/[<@!>]/g, '').trim();
        const presetName = tokens[2] || 'helper';
        if (!targetId) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Missing User',
                message: 'Usage: `.staff add <@user | userId> [helper|moderator|manager]`'
            }));
        }
        const res = access.addStaff(targetId, member.id, presetName);
        if (!res.ok) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                emoji: '🛡️',
                title: 'Cannot Add Staff',
                message: res.message
            }));
        }
        const cleanTarget = res.record.userId;
        if (!AuthorizationManager.isBotOwner(cleanTarget, client)) {
            AuthorizationManager.addStaff(cleanTarget, null, member.id);
        }
        const targetUser = client.users.cache.get(cleanTarget) || await client.users.fetch(cleanTarget).catch(() => null);
        const currentPerms = AuthorizationManager.getEffectivePermissions(cleanTarget);
        return await message.reply(screens.createStaffPermissionsPayload({
            targetId: cleanTarget,
            targetTag: targetUser?.username || targetUser?.tag || null,
            avatarUrl: targetUser?.displayAvatarURL?.({ size: 128 }) || null,
            permissions: currentPerms,
            allPermissions: AuthorizationManager.permissionsList || [],
            preset: res.preset || presetName,
            guild: message.guild,
            client
        }));
    }

    if (sub === 'remove' || sub === 'rm') {
        const rawTarget = tokens[1];
        const targetId = rawTarget?.replace(/[<@!>]/g, '').trim();
        if (!targetId) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Missing User',
                message: 'Usage: `.staff remove <@user | userId>`'
            }));
        }
        const res = access.removeStaff(targetId, member.id);
        if (res.ok && !AuthorizationManager.isBotOwner(res.userId, client)) {
            AuthorizationManager.removeStaff(res.userId, member.id);
        }
        return await message.reply(ui.createStatusContainerPayload({
            state: res.ok ? 'success' : 'warning',
            emoji: '🛡️',
            title: res.ok ? 'Staff Removed' : 'Cannot Remove Staff',
            message: res.ok ? `Removed <@${res.userId}> (\`${res.userId}\`) from bot Staff.` : res.message
        }));
    }

    if (sub === 'preset') {
        const targetId = tokens[1]?.replace(/[<@!>]/g, '').trim();
        const presetName = tokens[2]?.toLowerCase();
        if (!targetId || !presetName) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Invalid Usage',
                message: 'Usage: `.staff preset <@user | userId> <helper|moderator|manager>`'
            }));
        }
        const res = access.setPreset(targetId, presetName, member.id);
        return await message.reply(ui.createStatusContainerPayload({
            state: res.ok ? 'success' : 'warning',
            emoji: '🛡️',
            title: res.ok ? 'Staff Preset Updated' : 'Cannot Update Preset',
            message: res.ok ? `Updated <@${targetId}> preset to \`${presetName}\`.` : res.message
        }));
    }

    if (sub === 'permission' || sub === 'perm' || sub === 'perms') {
        const firstArg = tokens[1]?.toLowerCase();
        const isDirectTarget = firstArg && !['add', 'remove', 'rm'].includes(firstArg);
        if (isDirectTarget) {
            const targetId = tokens[1]?.replace(/[<@!>]/g, '').trim();
            if (!targetId || !/^\d{17,20}$/.test(targetId)) {
                return await message.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Invalid User',
                    message: 'Usage: `.staff perm <@user | userId>` or `.staff perm <add|remove> <@user | userId> <PERMISSION>`'
                }));
            }
            if (!access.isTeam(targetId) && !AuthorizationManager.isStaff(targetId)) {
                access.addStaff(targetId, member.id, 'helper');
            }
            if (!AuthorizationManager.isBotOwner(targetId, client) && !AuthorizationManager.getStaffInfo(targetId)) {
                AuthorizationManager.addStaff(targetId, null, member.id);
            }
            const targetUser = client.users.cache.get(targetId) || await client.users.fetch(targetId).catch(() => null);
            const staffPerms = access.getStaffPermissions(targetId);
            return await message.reply(screens.createStaffPermissionsPayload({
                targetId,
                targetTag: targetUser?.username || targetUser?.tag || null,
                avatarUrl: targetUser?.displayAvatarURL?.({ size: 128 }) || null,
                permissions: AuthorizationManager.getEffectivePermissions(targetId),
                allPermissions: AuthorizationManager.permissionsList || [],
                preset: staffPerms?.preset || 'helper',
                guild: message.guild,
                client
            }));
        }

        const permAction = firstArg;
        const targetId = tokens[2]?.replace(/[<@!>]/g, '').trim();
        const perm = tokens[3]?.toUpperCase();
        if (!permAction || !targetId || !perm || !['add', 'remove', 'rm'].includes(permAction)) {
            return await message.reply(ui.createStatusContainerPayload({
                state: 'warning',
                title: 'Invalid Usage',
                message: 'Usage: `.staff perm <@user | userId>` or `.staff perm <add|remove> <@user | userId> <PERMISSION>`'
            }));
        }
        const res = permAction === 'add'
            ? AuthorizationManager.grantPermission(targetId, perm, member.id)
            : AuthorizationManager.revokePermission(targetId, perm, member.id);
        return await message.reply(ui.createStatusContainerPayload({
            state: res.success ? 'success' : 'warning',
            emoji: '🛡️',
            title: res.success ? (permAction === 'add' ? 'Permission Granted' : 'Permission Revoked') : 'Permission Error',
            message: res.success
                ? `${permAction === 'add' ? 'Granted' : 'Revoked'} \`${perm}\` ${permAction === 'add' ? 'to' : 'from'} <@${targetId}>.\n**Current:** ${(res.permissions || []).map(p => `\`${p}\``).join(', ') || 'None'}`
                : (res.error || 'Failed to update permission.')
        }));
    }

    const page = parseInt(tokens[1] || '1', 10) || 1;
    return await message.reply(screens.createStaffListPayload(access.listStaff(), page, message.guild, client));
}

/**
 * .shelp [category | command] — Staff & Owner Private Help Centre
 */
async function handleShelp(message, rawArgs, client, member) {
    const access = require('../utils/access');
    const ui = require('../ui/components');
    const screens = require('../ui/screens');
    const { scheduleShelpExpiry } = require('../commands/shelp');
    const userId = member.id;

    if (!access.isTeam(userId)) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'No Permission',
            message: 'This panel is restricted to **Swarika Staff & Owners**.'
        }));
    }

    access.logTeamAction('shelp', userId, `Opened staff help panel (${rawArgs || 'home'})`, message.guild?.id);

    const prefix = GuildSettingsManager.getPrefix(message.guild?.id) || '.';
    const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
    const category = tokens[0]?.toLowerCase() || 'home';

    const opts = {
        client,
        guild: message.guild,
        userId,
        userName: member.user?.username || 'Team Member',
        prefix,
        isOwner: access.isOwner(userId),
        noPrefixEnabled: access.isNoPrefixEnabled(userId),
        category,
        commandQuery: rawArgs?.trim() || null
    };

    const sent = await message.reply(screens.createStaffHelpPayload(opts));
    scheduleShelpExpiry(sent, opts);
    return sent;
}

/**
 * .customer info <@User/ID> | subscriptions <@User/ID> | orders <@User/ID> | premium <@User/ID>
 */
async function handleCustomer(message, rawArgs, client, member) {
    const access = require('../utils/access');
    if (!access.canUse(member.id, 'customer')) {
        return await message.reply(ui.createStatusContainerPayload({
            state: 'error',
            title: 'Access Denied',
            message: 'Missing permission: `user_tools` (or Bot Owner access).'
        }));
    }

    const tokens = rawArgs.split(/\s+/).filter(Boolean);
    const sub = tokens[0]?.toLowerCase();
    const rawTarget = tokens[1]?.replace(/[<@!>]/g, '').trim();

    if (!sub || !['info', 'subscriptions', 'orders', 'premium'].includes(sub)) {
        const embed = new EmbedBuilder()
            .setTitle('👤 Customer Management')
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .setDescription('Customer Support and SaaS CRM operations (Authorized Staff Only).')
            .addFields({
                name: 'Available Operations',
                value:
                    '• `.customer info <@User/ID>` — Comprehensive customer profile & history\n' +
                    '• `.customer subscriptions <@User/ID>` — Active/past subscriptions\n' +
                    '• `.customer orders <@User/ID>` — Order history and transactions\n' +
                    '• `.customer premium <@User/ID>` — User entitlement & premium status'
            })
            .setFooter({ text: 'Swarika • Customer Data' });
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    if (!rawTarget || !/^\d{17,20}$/.test(rawTarget)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed(
            'Invalid Target',
            `Please specify a valid user mention or ID.\n**Usage:** \`.customer ${sub} <@User/ID>\``
        )));
    }

    const dbData = AuthorizationManager.db.data;
    const userProfile = dbData.users ? dbData.users[rawTarget] : null;
    const userEntitlement = dbData.entitlements?.users ? dbData.entitlements.users[rawTarget] : null;

    // Find guild premiums owned or granted to this user
    const ownedGuildPremiums = [];
    if (dbData.entitlements?.guilds) {
        for (const [gId, ent] of Object.entries(dbData.entitlements.guilds)) {
            if (ent.grantedBy === rawTarget || ent.ownerId === rawTarget) {
                ownedGuildPremiums.push({ guildId: gId, ...ent });
            }
        }
    }

    // Subscriptions
    const userSubs = Object.values(dbData.subscriptions || {}).filter(s => s.userId === rawTarget);

    // Orders
    const userOrders = Object.values(dbData.orders || {}).filter(o => o.userId === rawTarget);

    if (sub === 'info') {
        const embed = new EmbedBuilder()
            .setTitle(`👤 Customer Profile: ${userProfile?.username || rawTarget}`)
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .addFields(
                { name: 'User ID', value: `\`${rawTarget}\``, inline: true },
                { name: 'Global No-Prefix', value: userEntitlement?.active ? '🟢 Active' : '⚪ Inactive', inline: true },
                { name: 'Subscriptions', value: `${userSubs.length} recorded`, inline: true },
                { name: 'Completed Orders', value: `${userOrders.length} recorded`, inline: true },
                { name: 'Registered Email', value: userProfile?.email || '*(None)*', inline: true },
                { name: 'Associated Guilds', value: ownedGuildPremiums.length > 0 ? ownedGuildPremiums.map(g => `\`${g.guildId}\``).join(', ') : 'None', inline: false }
            )
            .setFooter({ text: 'Swarika • Customer Data' })
            .setTimestamp();
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    if (sub === 'subscriptions') {
        if (userSubs.length === 0) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createStatusEmbed({
                title: `Subscriptions for ${rawTarget}`,
                description: 'No active or historical subscriptions found for this user.',
                color: config.bot?.embedColor || '#FF6B6B'
            })));
        }
        const desc = userSubs.map(s =>
            `**ID:** \`${s.id}\` | **Plan:** \`${s.planId}\`\n**Status:** ${s.status === 'active' ? '🟢 Active' : s.status?.toUpperCase() || 'UNKNOWN'} | **Expires:** ${s.currentPeriodEnd ? `<t:${Math.floor(s.currentPeriodEnd / 1000)}:R>` : 'Never'}`
        ).join('\n\n');

        const embed = new EmbedBuilder()
            .setTitle(`📦 Customer Subscriptions: ${rawTarget}`)
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .setDescription(desc)
            .setFooter({ text: 'Swarika • Customer Data' });
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    if (sub === 'orders') {
        if (userOrders.length === 0) {
            return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createStatusEmbed({
                title: `Orders for ${rawTarget}`,
                description: 'No orders found for this user.',
                color: config.bot?.embedColor || '#FF6B6B'
            })));
        }
        const desc = userOrders.map(o =>
            `**Order:** \`${o.id}\` | **Total:** ${o.currency || 'USD'} ${o.amount}\n**Status:** ${o.status === 'completed' ? '🟢 Completed' : o.status?.toUpperCase() || 'COMPLETED'} | **Date:** <t:${Math.floor(o.createdAt / 1000)}:d>`
        ).join('\n\n');

        const embed = new EmbedBuilder()
            .setTitle(`💳 Customer Orders: ${rawTarget}`)
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .setDescription(desc)
            .setFooter({ text: 'Swarika • Customer Data' });
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    if (sub === 'premium') {
        const embed = new EmbedBuilder()
            .setTitle(`💎 Customer Premium Entitlements: ${rawTarget}`)
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .addFields(
                { name: 'Global Individual No-Prefix', value: userEntitlement?.active ? `🟢 Active (${userEntitlement.plan || 'Permanent'})` : '⚪ Inactive', inline: true },
                { name: 'Server Premium Grants', value: ownedGuildPremiums.length > 0 ? ownedGuildPremiums.map(g => `• Guild \`${g.guildId}\` (${g.active ? '🟢 Active' : '⚪ Inactive'})`).join('\n') : 'None', inline: false }
            )
            .setFooter({ text: 'Swarika • Customer Data' });
        return await message.reply(ui.fromLegacyEmbed(embed));
    }
}

/**
 * .ticket create | claim | close | reopen | add | remove | info
 */
async function handleTicket(message, rawArgs, client, member) {
    const tokens = rawArgs.split(/\s+/).filter(Boolean);
    const sub = tokens[0]?.toLowerCase();

    if (!sub || sub === 'help') {
        const screens = require('../ui/screens');
        const prefix = GuildSettingsManager.getPrefix(message.guild?.id) || '.';
        return await message.reply(screens.createOwnerHelpPayload({ prefix, guild: message.guild, client }));
    }
    const guild = message.guild;

    if (!guild) {
        return await message.reply('❌ Ticket commands can only be used inside a server.');
    }

    const access = require('../utils/access');
    const isStaff = access.isTeam(member.id) || access.isOwner(member.id);

    // Button-only workflow notice for deprecated action commands (Section 21, 22, 23, 40)
    if (['claim', 'unclaim', 'close', 'reopen', 'add', 'remove', 'rename'].includes(sub)) {
        const noticeEmbed = new EmbedBuilder()
            .setTitle('⚠️ Button-Based Ticket Workflow')
            .setColor('#FFA500')
            .setDescription(
                `Ticket actions (**Claim, Unclaim, Close, Add User, Remove User, Rename**) are managed exclusively through interactive buttons inside ticket channels.\n\n` +
                `• Use the **👤 Claim** button inside a ticket to claim it.\n` +
                `• Use the **🔒 Close** button inside a ticket to close it.\n` +
                `• Use the **➕ Add User** or **➖ Remove User** buttons to manage participants.`
            )
            .setFooter({ text: 'Swarika • Ticket System' });
        return await message.reply(ui.fromLegacyEmbed(noticeEmbed));
    }

    if (!sub || sub === 'help') {
        const embed = new EmbedBuilder()
            .setTitle('🎫 Swarika Ticket Management System')
            .setColor('#FF69B4')
            .setDescription('Support ticket management inside the Official Support Server.')
            .addFields(
                {
                    name: 'Public Commands',
                    value: '• `.ticket info [ticketId]` — View details for your tickets'
                }
            );

        if (isStaff) {
            embed.addFields({
                name: 'Staff & Setup Commands',
                value:
                    '• `.ticket setup` — Interactive configuration wizard\n' +
                    '• `.ticket config` — View current ticket configuration\n' +
                    '• `.ticket panel setup [#channel]` — Set panel channel\n' +
                    '• `.ticket panel preview` — Preview public ticket panel\n' +
                    '• `.ticket panel deploy [#channel]` — Deploy public ticket panel\n' +
                    '• `.ticket panel disable` — Disable ticket system\n' +
                    '• `.ticket category list` — List all ticket categories\n' +
                    '• `.ticket category add <id> <emoji> <name>` — Add category\n' +
                    '• `.ticket category edit <id> <field> <value>` — Edit category\n' +
                    '• `.ticket category remove <id>` — Remove category'
            });
        }

        embed.setFooter({ text: 'Swarika • Support Center' });
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    // .ticket info [ticketId]
    if (sub === 'info') {
        const ticketId = tokens[1];
        if (!ticketId) {
            const myTickets = TicketManager.getUserTickets(member.id);
            if (myTickets.length === 0) {
                const embed = new EmbedBuilder()
                    .setTitle('🎫 Your Support Tickets')
                    .setColor('#FF69B4')
                    .setDescription('You have no open or past tickets on record.')
                    .setFooter({ text: 'Swarika • Support Tickets' });
                return await message.reply(ui.fromLegacyEmbed(embed));
            }
            const desc = myTickets.slice(0, 5).map(t =>
                `• **\`#${t.id || t.ticketId}\`** — [${t.categoryName || t.type}] **${(t.status || 'OPEN').toUpperCase()}** (<t:${Math.floor(t.createdAt / 1000)}:R>)`
            ).join('\n');
            const embed = new EmbedBuilder()
                .setTitle('🎫 Your Support Tickets')
                .setColor('#FF69B4')
                .setDescription(desc)
                .setFooter({ text: 'Swarika • Support Tickets' });
            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        const ticket = TicketManager.getTicket(ticketId);
        if (!ticket) {
            return await message.reply(`❌ Ticket \`${ticketId}\` was not found.`);
        }

        const infoEmbed = TicketManager.embedBuilder.buildInfoEmbed(ticket, guild);
        return await message.reply(ui.fromLegacyEmbed(infoEmbed));
    }

    // All subsequent configuration commands require Staff or Bot Owner permissions
    if (!isStaff) {
        return await message.reply('⛔ Access Denied: You do not have permission to manage the ticket system.');
    }

    const config = TicketManager.getGuildConfig(guild.id);

    // .ticket setup (Section 34 & 35)
    if (sub === 'setup') {
        return await TicketManager.startSetupWizard(message, member);
    }

    // .ticket config
    if (sub === 'config') {
        const accessRoles = config.accessRoleIds?.map(r => `<@&${r}>`).join(', ') || '@Ticket Support, @Staff';
        const pingRole = config.pingRoleId ? (config.pingRoleId === 'none' ? 'None (No Ping)' : `<@&${config.pingRoleId}>`) : '@Ticket Support';
        const embed = new EmbedBuilder()
            .setTitle(`⚙️ Ticket Configuration — ${guild.name}`)
            .setColor('#FF69B4')
            .addFields(
                { name: 'System Status', value: config.enabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
                { name: 'Panel Channel', value: config.panelChannelId ? `<#${config.panelChannelId}>` : '*(Not configured)*', inline: true },
                { name: 'Transcript Channel', value: config.transcriptChannelId ? `<#${config.transcriptChannelId}>` : '*(Disabled)*', inline: true },
                { name: 'Log Channel', value: config.logChannelId ? `<#${config.logChannelId}>` : '*(Disabled)*', inline: true },
                { name: 'Access Roles', value: accessRoles, inline: false },
                { name: 'Ping Role', value: pingRole, inline: true },
                { name: 'Categories', value: `${config.categories?.filter(c => c.enabled !== false).length} enabled / ${config.categories?.length} total`, inline: true },
                { name: 'Auto-Close Timeout', value: `${config.settings?.autoCloseHours || 48} hours`, inline: true }
            )
            .setFooter({ text: 'Swarika • Ticket System Configuration' })
            .setTimestamp();
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    // .ticket panel <setup | preview | deploy | disable>
    if (sub === 'panel') {
        const panelAction = tokens[1]?.toLowerCase();

        if (panelAction === 'setup') {
            const chanResolvable = tokens[2] || message.channel.id;
            const targetChannelId = chanResolvable.replace(/[<#>]/g, '').trim();
            config.panelChannelId = targetChannelId;
            TicketManager.updateGuildConfig(guild.id, { panelChannelId: targetChannelId });
            return await message.reply(`✅ Ticket panel channel set to <#${targetChannelId}>. Run \`.ticket panel deploy\` to deploy.`);
        }

        if (panelAction === 'preview') {
            const embed = TicketManager.embedBuilder.buildPanelEmbed(config.panelEmbed || {}, client);
            const rows = TicketManager.panelBuilder.buildCategoryDropdowns(config.categories, config.dropdownPlaceholder || '🎫 Select a ticket category...');
            return await message.reply({ content: '🔍 **Ticket Panel Preview:**', embeds: [embed], components: rows });
        }

        if (panelAction === 'deploy') {
            const chanResolvable = tokens[2];
            const targetChannelId = chanResolvable ? chanResolvable.replace(/[<#>]/g, '').trim() : config.panelChannelId;
            const res = await TicketManager.deployPanel(guild, targetChannelId);
            if (!res.success) {
                return await message.reply(`❌ Failed to deploy panel: ${res.error}`);
            }
            return await message.reply(`🚀 Ticket Panel successfully deployed to <#${res.channelId}>!`);
        }

        if (panelAction === 'disable') {
            config.enabled = false;
            TicketManager.updateGuildConfig(guild.id, { enabled: false });
            return await message.reply('🛑 Ticket system disabled.');
        }

        return await message.reply('❌ Usage: `.ticket panel <setup | preview | deploy | disable>`');
    }

    // .ticket category <list | add | edit | remove>
    if (sub === 'category') {
        const catAction = tokens[1]?.toLowerCase();

        if (catAction === 'list') {
            let desc = '';
            config.categories.forEach((c, i) => {
                const status = c.enabled !== false ? '✅' : '❌';
                const parent = c.parentCategoryId ? `<#${c.parentCategoryId}>` : 'Default';
                desc += `**${i + 1}.** ${c.emoji || '📁'} **${c.name}** (\`${c.categoryId}\`) — ${status}\n↳ Parent: ${parent} | Form: ${c.formConfig?.enabled ? 'Yes' : 'No'}\n`;
            });
            const embed = new EmbedBuilder()
                .setTitle(`📋 Ticket Categories (${config.categories.length})`)
                .setColor('#FF69B4')
                .setDescription(desc || 'No categories configured.')
                .setFooter({ text: 'Swarika • Ticket System' });
            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (catAction === 'add') {
            const catId = tokens[2]?.toLowerCase().replace(/[^a-z0-9_-]/g, '');
            const emoji = tokens[3] || '🎫';
            const name = tokens.slice(4).join(' ') || catId;
            if (!catId) {
                return await message.reply('❌ Usage: `.ticket category add <id> <emoji> <name>`');
            }
            if (config.categories.some(c => c.categoryId === catId)) {
                return await message.reply(`❌ A category with ID \`${catId}\` already exists.`);
            }
            const newCat = {
                categoryId: catId,
                name,
                description: `Support requests for ${name}`,
                emoji,
                enabled: true,
                position: config.categories.length + 1,
                parentCategoryId: null,
                channelNameFormat: `${catId.slice(0, 8)}-{username}`,
                ticketLimit: 1,
                cooldown: 30,
                formConfig: { enabled: false }
            };
            config.categories.push(newCat);
            TicketManager.updateGuildConfig(guild.id, { categories: config.categories });
            return await message.reply(`✅ Added category **${emoji} ${name}** (\`${catId}\`).`);
        }

        if (catAction === 'remove') {
            const catId = tokens[2]?.toLowerCase();
            if (!catId) return await message.reply('❌ Usage: `.ticket category remove <categoryId>`');
            const idx = config.categories.findIndex(c => c.categoryId === catId);
            if (idx === -1) return await message.reply(`❌ Category \`${catId}\` not found.`);
            const removed = config.categories.splice(idx, 1)[0];
            TicketManager.updateGuildConfig(guild.id, { categories: config.categories });
            return await message.reply(`✅ Removed category **${removed.name}** (\`${catId}\`).`);
        }

        if (catAction === 'edit') {
            const catId = tokens[2]?.toLowerCase();
            const field = tokens[3]?.toLowerCase();
            const val = tokens.slice(4).join(' ');
            if (!catId || !field) {
                return await message.reply('❌ Usage: `.ticket category edit <id> <name|emoji|description|parent|limit|enable|disable> [value]`');
            }
            const cat = config.categories.find(c => c.categoryId === catId);
            if (!cat) return await message.reply(`❌ Category \`${catId}\` not found.`);

            if (field === 'enable') cat.enabled = true;
            else if (field === 'disable') cat.enabled = false;
            else if (field === 'name') cat.name = val;
            else if (field === 'emoji') cat.emoji = val;
            else if (field === 'description' || field === 'desc') cat.description = val;
            else if (field === 'parent') cat.parentCategoryId = val.replace(/[<#>]/g, '').trim() || null;
            else if (field === 'limit') cat.ticketLimit = parseInt(val, 10) || 1;
            else return await message.reply('❌ Unknown edit field. Supported: name, emoji, description, parent, limit, enable, disable.');

            TicketManager.updateGuildConfig(guild.id, { categories: config.categories });
            return await message.reply(`✅ Updated category \`${catId}\` property **${field}**.`);
        }

        return await message.reply('❌ Usage: `.ticket category <list | add | edit | remove>`');
    }

    return await message.reply('❌ Unrecognized ticket command. Type `.ticket` for help.');
}

/**
 * .ping / .latency (Public Latency Diagnostic Command)
 * Measures Discord WebSocket latency and real bot response latency using high-resolution performance timer.
 */
async function handlePing(message, client) {
    try {
        const start = performance.now();
        const botClient = client || message.client;
        const wsPing = Math.round(botClient?.ws?.ping ?? -1);
        const lavalink = PingService.getLavalinkStatus();
        const uptime = PingService.getUptimeString(botClient);

        // Step 1: Send initial placeholder embed
        const initialEmbed = PingService.createPingEmbed({
            wsPing,
            responseMs: null,
            lavalink,
            uptime
        });

        const sent = await message.reply(ui.fromLegacyEmbed(initialEmbed));

        // Step 2: Measure real round-trip response time via performance.now()
        const responseMs = Math.round(performance.now() - start);

        // Step 3: Edit message with actual response latency and calculated status
        const finalEmbed = PingService.createPingEmbed({
            wsPing,
            responseMs,
            lavalink,
            uptime
        });

        await sent.edit(ui.fromLegacyEmbed(finalEmbed)).catch(() => { });
    } catch (error) {
        console.error('[Command:Ping] Error in .ping command:', error);
        const errEmbed = MusicEmbedManager.createGenericErrorEmbed('Command Error', 'An error occurred while calculating system latency.');
        await message.reply(ui.fromLegacyEmbed(errEmbed)).catch(() => { });
    }
}

/**
 * .owner commands (Primary Bot Owner Only)
 * .owner ping, stats, guilds, leave, sync, reload, reloadcmd, restart, shutdown, maintenance, staff
 */
async function handleOwner(message, rawArgs, client, member) {
    if (!AuthorizationManager.isBotOwner(member.id, client)) {
        return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Access Denied', 'Only the Primary Bot Owner can execute owner commands.')));
    }

    const tokens = rawArgs.split(/\s+/).filter(Boolean);
    const sub = tokens[0]?.toLowerCase();

    if (!sub || sub === 'help') {
        const screens = require('../ui/screens');
        const prefix = GuildSettingsManager.getPrefix(message.guild?.id) || '.';
        return await message.reply(screens.createOwnerHelpPayload({ prefix, guild: message.guild, client }));
    }

    if (sub === 'ping') {
        const sent = await message.reply('🏓 Pinging...');
        const latency = sent.createdTimestamp - message.createdTimestamp;
        const apiLatency = Math.round(client.ws.ping);
        const embed = new EmbedBuilder()
            .setTitle('🏓 Pong!')
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .addFields(
                { name: 'Roundtrip Latency', value: `⏱️ ${latency}ms`, inline: true },
                { name: 'WebSocket Ping', value: `💓 ${apiLatency}ms`, inline: true }
            )
            .setFooter({ text: 'Swarika • Owner Operations' });
        return await sent.edit({ content: null, embeds: [embed] });
    }

    if (sub === 'stats') {
        const guildsCount = client.guilds.cache.size;
        const usersCount = client.guilds.cache.reduce((acc, g) => acc + (g.memberCount || 0), 0);
        const playersCount = client.players ? client.players.size : 0;
        const uptime = process.uptime();
        const uptimeStr = `${Math.floor(uptime / 3600)}h ${Math.floor((uptime % 3600) / 60)}m ${Math.floor(uptime % 60)}s`;

        const embed = new EmbedBuilder()
            .setTitle('👑 System Diagnostics & Metrics')
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .addFields(
                { name: 'Bot Status', value: '🟢 Online', inline: true },
                { name: 'Guilds', value: `${guildsCount}`, inline: true },
                { name: 'Users', value: `${usersCount}`, inline: true },
                { name: 'Voice Sessions', value: `${playersCount}`, inline: true },
                { name: 'Memory', value: `${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)} MB`, inline: true },
                { name: 'Uptime', value: uptimeStr, inline: true }
            )
            .setFooter({ text: 'Swarika • Owner Operations' })
            .setTimestamp();
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    if (sub === 'guilds') {
        const guildList = client.guilds.cache.map(g => `• **${g.name}** (\`${g.id}\`) — ${g.memberCount} members`).slice(0, 25).join('\n');
        const embed = new EmbedBuilder()
            .setTitle(`🌐 Connected Guilds (${client.guilds.cache.size} total)`)
            .setDescription(guildList || 'No guilds found.')
            .setColor(config.bot?.embedColor || '#FF6B6B')
            .setFooter({ text: 'Swarika • System Administration' });
        return await message.reply(ui.fromLegacyEmbed(embed));
    }

    if (sub === 'leave') {
        const targetGuildId = tokens[1]?.trim();
        if (!targetGuildId) {
            return await message.reply('Usage: `.owner leave <guildId>`');
        }
        const targetGuild = client.guilds.cache.get(targetGuildId);
        if (!targetGuild) {
            return await message.reply(`❌ Guild with ID \`${targetGuildId}\` was not found in cache.`);
        }
        await targetGuild.leave();
        return await message.reply(`✅ Successfully left guild **${targetGuild.name}** (\`${targetGuildId}\`).`);
    }

    if (sub === 'sync') {
        try {
            if (client.slashCommands && client.application) {
                const commandsData = Array.from(client.slashCommands.values()).map(c => c.data || c);
                await client.application.commands.set(commandsData);
                return await message.reply(`✅ Successfully synchronized ${commandsData.length} global slash commands.`);
            }
            return await message.reply('⚠️ Slash command collection not accessible.');
        } catch (err) {
            return await message.reply(`❌ Failed to sync slash commands: ${err.message}`);
        }
    }

    if (sub === 'reload' || sub === 'reloadcmd') {
        try {
            // Clear require cache for command modules
            const commandsDir = path.join(__dirname, '..', 'commands');
            if (fs.existsSync(commandsDir)) {
                const files = fs.readdirSync(commandsDir);
                let count = 0;
                for (const file of files) {
                    if (file.endsWith('.js')) {
                        const fullPath = require.resolve(path.join(commandsDir, file));
                        delete require.cache[fullPath];
                        count++;
                    }
                }
                return await message.reply(`✅ Successfully reloaded ${count} command modules.`);
            }
            return await message.reply('✅ System modules refreshed.');
        } catch (err) {
            return await message.reply(`❌ Reload error: ${err.message}`);
        }
    }

    if (sub === 'maintenance') {
        const state = tokens[1]?.toLowerCase();
        if (state === 'on') {
            AuthorizationManager.db.data.meta = AuthorizationManager.db.data.meta || {};
            AuthorizationManager.db.data.meta.maintenance = true;
            AuthorizationManager.db.save();
            return await message.reply('🛠️ **Maintenance Mode ENABLED.** Non-owner actions restricted.');
        } else if (state === 'off') {
            AuthorizationManager.db.data.meta = AuthorizationManager.db.data.meta || {};
            AuthorizationManager.db.data.meta.maintenance = false;
            AuthorizationManager.db.save();
            return await message.reply('✅ **Maintenance Mode DISABLED.** Normal operations resumed.');
        } else {
            const current = AuthorizationManager.db.data.meta?.maintenance ? 'ENABLED' : 'DISABLED';
            return await message.reply(`Maintenance Mode is currently **${current}**.\nUsage: \`.owner maintenance on|off\``);
        }
    }

    if (sub === 'restart') {
        await message.reply('🔄 Restarting Swarika process...');
        process.exit(0);
    }

    if (sub === 'shutdown') {
        await message.reply('🛑 Shutting down Swarika...');
        client.destroy();
        process.exit(0);
    }

    if (sub === 'staff') {
        const action = tokens[1]?.toLowerCase();
        if (action === 'list') {
            const staffList = Object.entries(AuthorizationManager.db.data.staff || {});
            if (staffList.length === 0) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createStatusEmbed({
                    title: '🛡️ Authorized Staff Directory',
                    description: 'No external staff accounts currently registered.',
                    color: config.bot?.embedColor || '#FF6B6B'
                })));
            }
            const desc = staffList.map(([id, s]) => {
                const perms = (s.permissions || []).length > 0 ? (s.permissions || []).map(p => `\`${p}\``).join(', ') : 'None';
                return `<@${id}> (\`${id}\`)\n**Status:** ${s.active ? '🟢 Active' : '⚪ Inactive'}\n**Permissions:** ${perms}\n**Expires:** ${s.expiresAt ? `<t:${Math.floor(s.expiresAt / 1000)}:R>` : 'Never'}`;
            }).join('\n\n');
            const embed = new EmbedBuilder()
                .setTitle('🛡️ Authorized Staff Directory')
                .setDescription(desc)
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setFooter({ text: `Swarika • Staff System • ${staffList.length} staff member(s)` })
                .setTimestamp();
            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (action === 'info') {
            const rawTarget = tokens[2];
            const target = rawTarget?.replace(/[<@!>]/g, '').trim();
            if (!target || !/^\d{17,20}$/.test(target)) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Target', 'Usage: `.owner staff info <@User/ID>`')));
            }
            const staffInfo = AuthorizationManager.getStaffInfo(target);
            if (!staffInfo) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Not Found', `<@${target}> is not registered in the staff database.`)));
            }
            const perms = (staffInfo.permissions || []).length > 0
                ? staffInfo.permissions.map(p => `• \`${p}\``).join('\n')
                : 'None';
            const embed = new EmbedBuilder()
                .setTitle(`🛡️ Staff Profile: <@${target}>`)
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .addFields(
                    { name: 'User ID', value: `\`${target}\``, inline: true },
                    { name: 'Status', value: staffInfo.active ? '🟢 Active' : '⚪ Inactive', inline: true },
                    { name: 'Added By', value: `<@${staffInfo.addedBy}>` || 'Unknown', inline: true },
                    { name: 'Expires', value: staffInfo.expiresAt ? `<t:${Math.floor(staffInfo.expiresAt / 1000)}:R>` : 'Never', inline: true },
                    { name: 'Permissions', value: perms, inline: false }
                )
                .setFooter({ text: 'Swarika • Staff System' })
                .setTimestamp();
            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (action === 'add') {
            const rawTarget = tokens[2];
            const target = rawTarget?.replace(/[<@!>]/g, '').trim();
            const duration = tokens[3] || null;

            if (!target || !/^\d{17,20}$/.test(target)) {
                return await message.reply({
                    embeds: [MusicEmbedManager.createGenericErrorEmbed('Invalid Target', 'Please provide a valid user mention or ID.\n\n**Usage:** `.owner staff add <@User/ID> [duration]`')]
                });
            }

            // Safety: Primary Bot Owner cannot be added as staff
            if (AuthorizationManager.isBotOwner(target, client)) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Action Redundant', `<@${target}> is already the Primary Bot Owner with unrestricted system access.`)));
            }

            // Add staff member (sync both AuthorizationManager and utils/access)
            const res = AuthorizationManager.addStaff(target, null, member.id, duration);
            if (!res.success) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Staff Add Failed', res.error || 'Failed to add staff member.')));
            }
            try { require('../utils/access').addStaff(target, member.id, 'helper'); } catch (_) {}

            let targetUser = client.users.cache.get(target);
            if (!targetUser) {
                targetUser = await client.users.fetch(target).catch(() => null);
            }

            const perms = res.record?.permissions || [];
            const permissionsText = perms.length > 0
                ? perms.map(p => `• \`${p}\``).join('\n')
                : 'None';

            const embed = new EmbedBuilder()
                .setTitle('✅ Staff Member Added')
                .setColor('#FF69B4')
                .setDescription(
                    `The user has been added to the Bot Staff team.\n\n` +
                    `**User:** <@${target}>\n` +
                    `**User ID:** \`${target}\`\n` +
                    `**Status:** Active\n\n` +
                    `**Permissions:**\n${permissionsText}`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });

            if (targetUser && typeof targetUser.displayAvatarURL === 'function') {
                embed.setThumbnail(targetUser.displayAvatarURL({ dynamic: true, size: 128 }));
            }

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (action === 'remove') {
            const rawTarget = tokens[2];
            const target = rawTarget?.replace(/[<@!>]/g, '').trim();

            if (!target || !/^\d{17,20}$/.test(target)) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Target', 'Please provide a valid user mention or ID.\n\n**Usage:** `.owner staff remove <@User/ID>`')));
            }

            // Safety: Primary Bot Owner can NEVER be removed
            if (AuthorizationManager.isBotOwner(target, client)) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Action Forbidden', 'The Primary Bot Owner cannot be removed from staff.')));
            }

            // Safety: Staff member cannot remove themselves
            if (String(member.id) === String(target)) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Action Forbidden', 'You cannot remove yourself from the Bot Staff team.')));
            }

            const staffInfo = AuthorizationManager.getStaffInfo(target);
            if (!staffInfo || !staffInfo.active) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Not a Staff Member', `<@${target}> is not currently a registered staff member.`)));
            }

            const res = AuthorizationManager.removeStaff(target, member.id);
            if (!res.success) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Removal Failed', res.error || 'Failed to remove staff member.')));
            }

            let targetUser = client.users.cache.get(target);
            if (!targetUser) {
                targetUser = await client.users.fetch(target).catch(() => null);
            }

            const embed = new EmbedBuilder()
                .setTitle('✅ Staff Member Removed')
                .setColor('#FF69B4')
                .setDescription(
                    `The user has been removed from the Bot Staff team.\n\n` +
                    `**User:** <@${target}>\n` +
                    `**User ID:** \`${target}\`\n` +
                    `**Status:** Removed\n\n` +
                    `All staff permissions have been revoked.`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });

            if (targetUser && typeof targetUser.displayAvatarURL === 'function') {
                embed.setThumbnail(targetUser.displayAvatarURL({ dynamic: true, size: 128 }));
            }

            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        if (action === 'permission') {
            const permAction = tokens[2]?.toLowerCase();
            const target = tokens[3]?.replace(/[<@!>]/g, '')?.trim();
            const perm = tokens[4]?.toUpperCase();

            if (!target || !perm) {
                return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Invalid Usage', 'Usage: `.owner staff permission <add/remove> <@User/ID> <PERMISSION>`')));
            }

            if (permAction === 'add') {
                const res = AuthorizationManager.grantPermission(target, perm, member.id);
                if (!res.success) {
                    return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Permission Error', res.error || 'Failed to grant permission.')));
                }
                const embed = new EmbedBuilder()
                    .setTitle('🛡️ Staff Permission Granted')
                    .setColor(config.bot?.embedColor || '#FF6B6B')
                    .setDescription(`Granted \`${perm}\` to <@${target}>.\n\n**Current Permissions:**\n${(res.permissions || []).map(p => `• \`${p}\``).join('\n')}`)
                    .setFooter({ text: 'Swarika • Staff System' })
                    .setTimestamp();
                return await message.reply(ui.fromLegacyEmbed(embed));
            } else if (permAction === 'remove') {
                const res = AuthorizationManager.revokePermission(target, perm, member.id);
                if (!res.success) {
                    return await message.reply(ui.fromLegacyEmbed(MusicEmbedManager.createGenericErrorEmbed('Permission Error', res.error || 'Failed to revoke permission.')));
                }
                const embed = new EmbedBuilder()
                    .setTitle('🛡️ Staff Permission Revoked')
                    .setColor(config.bot?.embedColor || '#FF6B6B')
                    .setDescription(`Revoked \`${perm}\` from <@${target}>.\n\n**Current Permissions:**\n${(res.permissions || []).length > 0 ? (res.permissions || []).map(p => `• \`${p}\``).join('\n') : 'None'}`)
                    .setFooter({ text: 'Swarika • Staff System' })
                    .setTimestamp();
                return await message.reply(ui.fromLegacyEmbed(embed));
            }
        }

        if (action === 'permissions') {
            const target = tokens[2]?.replace(/[<@!>]/g, '')?.trim();
            if (!target) {
                return await message.reply('Usage: `.owner staff permissions <@User/ID>`');
            }
            const perms = AuthorizationManager.getEffectivePermissions(target);
            const embed = new EmbedBuilder()
                .setTitle(`🛡️ Staff Permissions: <@${target}>`)
                .setColor(config.bot?.embedColor || '#FF6B6B')
                .setDescription(perms.length > 0 ? perms.map(p => `• \`${p}\``).join('\n') : 'No assigned permissions.')
                .setFooter({ text: 'Swarika • Staff System' });
            return await message.reply(ui.fromLegacyEmbed(embed));
        }

        return await message.reply({
            embeds: [MusicEmbedManager.createGenericErrorEmbed('Invalid Usage', 'Available staff commands:\n• `.owner staff add <@User/ID> [duration]`\n• `.owner staff remove <@User/ID>`\n• `.owner staff list`\n• `.owner staff info <@User/ID>`\n• `.owner staff permission add/remove <@User/ID> <PERMISSION>`\n• `.owner staff permissions <@User/ID>`')]
        });
    }

    const screens = require('../ui/screens');
    const prefix = GuildSettingsManager.getPrefix(message.guild?.id) || '.';
    return await message.reply(screens.createOwnerHelpPayload({ prefix, guild: message.guild, client }));
}

handleMessage.handleMessage = handleMessage;
handleMessage.handlePrefixCommand = handleMessage;
handleMessage.PREFIX = PRIMARY_PREFIX;
handleMessage.parseSeekTime = parseSeekTime;
handleMessage.COMMAND_ALIASES = COMMAND_ALIASES;

module.exports = handleMessage;
module.exports.handleMessage = handleMessage;
module.exports.handlePrefixCommand = handleMessage;
module.exports.handleCustomer = handleCustomer;
module.exports.PREFIX = PRIMARY_PREFIX;
module.exports.parseSeekTime = parseSeekTime;
module.exports.COMMAND_ALIASES = COMMAND_ALIASES;