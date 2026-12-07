/**
 * Swarika™ — Single Source of Truth Command Registry & Completeness Auditor
 * Auto-discovers slash commands (commands/), prefix-only public commands (prefix/handler.js),
 * and team-only commands (handlers/teamCommands.js).
 * Generates /help, .shelp, search, .perms, .diag, and startup audit counts.
 */

const fs = require('fs');
const path = require('path');
const Logger = require('../src/utils/Logger');

const SUBCOMMAND_SYNONYMS = Object.freeze({
    add: 'add',
    grant: 'add',
    give: 'add',
    remove: 'remove',
    revoke: 'remove',
    rm: 'remove',
    delete: 'remove',
    del: 'remove',
    list: 'list',
    all: 'list',
    ls: 'list',
    check: 'check',
    status: 'check',
    info: 'check',
    clear: 'clear',
    reset: 'clear',
    server: 'server',
    guild: 'server',
    channel: 'channel'
});

function normalizeSubcommand(raw) {
    const clean = String(raw || '').toLowerCase().trim();
    return SUBCOMMAND_SYNONYMS[clean] || clean;
}

const INTENTIONAL_DUAL_ROUTES = new Set(['np', 'premium', 'noprefix']);

const PUBLIC_MODULE_META = [
    { key: 'music', label: 'Music', emoji: '🎵' },
    { key: 'queue', label: 'Queue', emoji: '📜' },
    { key: 'playlists', label: 'Playlists', emoji: '💿' },
    { key: 'favorites', label: 'Favorites', emoji: '❤️' },
    { key: 'autoplay_247', label: 'Autoplay and 24/7', emoji: '♾️' },
    { key: 'premium', label: 'Premium', emoji: '💎' },
    { key: 'settings', label: 'Settings', emoji: '⚙️' },
    { key: 'info', label: 'Info', emoji: 'ℹ️' },
    { key: 'other', label: 'Other', emoji: '🧩' }
];

const STAFF_MODULE_META = [
    { key: 'staff', label: 'Staff', emoji: '🛡️', ownerOnly: false },
    { key: 'np_manage', label: 'No-Prefix', emoji: '⚡', ownerOnly: false },
    { key: 'user_tools', label: 'User Tools', emoji: '👤', ownerOnly: false },
    { key: 'premium_mgr', label: 'Premium Manager', emoji: '💎', ownerOnly: false },
    { key: 'blacklist', label: 'Blacklist', emoji: '⛔', ownerOnly: false },
    { key: 'server_tools', label: 'Server Tools', emoji: '🌐', ownerOnly: false },
    { key: 'player_tools', label: 'Player Tools', emoji: '🎵', ownerOnly: false },
    { key: 'bot_control', label: 'Bot Control', emoji: '⚙️', ownerOnly: false },
    { key: 'command_control', label: 'Command Control', emoji: '🎛️', ownerOnly: false },
    { key: 'logs_stats', label: 'Logs and Stats', emoji: '📊', ownerOnly: false },
    { key: 'announcements', label: 'Announcements', emoji: '📢', ownerOnly: true },
    { key: 'owner_only', label: 'Owner Only', emoji: '👑', ownerOnly: true },
    { key: 'other_team', label: 'Other', emoji: '🧩', ownerOnly: false }
];

// Metadata for public slash commands (augmented from commands/*.js)
const SLASH_META = {
    play: { module: 'music', aliases: ['p'], usage: '/play <song or url>', example: '/play yaari', perms: 'Voice Channel', keywords: ['song', 'stream', 'audio', 'youtube', 'spotify'] },
    search: { module: 'music', aliases: [], usage: '/search <query>', example: '/search kesariya', perms: 'Voice Channel', keywords: ['find', 'lookup', 'results'] },
    skip: { module: 'music', aliases: ['s'], usage: '/skip', example: '/skip', perms: 'Voice Channel / DJ', keywords: ['next', 'track'] },
    previous: { module: 'music', aliases: ['prev'], usage: '/previous', example: '/previous', perms: 'Voice Channel / DJ', keywords: ['back', 'last'] },
    seek: { module: 'music', aliases: [], usage: '/seek <time>', example: '/seek 1m 30s', perms: 'Voice Channel / DJ', keywords: ['jump', 'timestamp', 'forward', 'rewind'] },
    filters: { module: 'music', aliases: ['filter'], usage: '/filters', example: '/filters', perms: 'Voice Channel / DJ', keywords: ['bassboost', 'nightcore', '8d', 'equalizer'] },
    join: { module: 'music', aliases: ['connect'], usage: '/join', example: '/join', perms: 'Voice Channel', keywords: ['vc', 'summon', 'voice'] },
    nowplaying: { module: 'music', aliases: ['np'], usage: '/nowplaying', example: '/nowplaying', perms: 'Everyone', keywords: ['current', 'song', 'playing'] },
    queue: { module: 'queue', aliases: ['q'], usage: '/queue [page]', example: '/queue 1', perms: 'Everyone', keywords: ['list', 'upcoming', 'tracks'] },
    loop: { module: 'queue', aliases: ['l'], usage: '/loop', example: '/loop', perms: 'Voice Channel / DJ', keywords: ['repeat', 'cycle'] },
    shuffle: { module: 'queue', aliases: ['sh'], usage: '/shuffle', example: '/shuffle', perms: 'Voice Channel / DJ', keywords: ['random', 'mix'] },
    checkqueue: { module: 'queue', aliases: ['cq'], usage: '/checkqueue', example: '/checkqueue', perms: 'Everyone', keywords: ['validate', 'broken', 'health'] },
    playlist: { module: 'playlists', aliases: ['pl'], usage: '/playlist <create|add|play|list|delete>', example: '/playlist list', perms: 'Everyone', keywords: ['saved', 'album', 'custom'] },
    autoplay: { module: 'autoplay_247', aliases: [], usage: '/autoplay', example: '/autoplay', perms: 'Voice Channel / DJ', keywords: ['radio', 'auto', 'recommend'] },
    '247': { module: 'autoplay_247', aliases: [], usage: '/247', example: '/247', perms: 'Premium / Manage Server', keywords: ['always', 'stay', 'vc'] },
    premium: { module: 'premium', aliases: ['prem'], usage: '/premium [status]', example: '/premium', perms: 'Everyone', keywords: ['vip', 'pro', 'upgrade', 'subscription'] },
    settings: { module: 'settings', aliases: [], usage: '/settings <show|prefix|volume|announce>', example: '/settings prefix !', perms: 'Manage Server', keywords: ['config', 'server', 'setup'] },
    volume: { module: 'settings', aliases: ['v'], usage: '/volume <0-100>', example: '/volume 80', perms: 'Voice Channel / DJ', keywords: ['loud', 'sound', 'gain'] },
    djrole: { module: 'settings', aliases: [], usage: '/djrole <set|remove|show>', example: '/djrole set @DJ', perms: 'Manage Server', keywords: ['dj', 'role'] },
    djmode: { module: 'settings', aliases: [], usage: '/djmode <on|off>', example: '/djmode on', perms: 'Manage Server', keywords: ['dj', 'lock'] },
    language: { module: 'settings', aliases: [], usage: '/language', example: '/language', perms: 'Manage Server', keywords: ['locale', 'translate', 'lang'] },
    help: { module: 'info', aliases: [], usage: '/help [category|command]', example: '/help play', perms: 'Everyone', keywords: ['guide', 'docs', 'support'] },
    commands: { module: 'info', aliases: [], usage: '/commands', example: '/commands', perms: 'Everyone', keywords: ['list', 'help'] },
    ping: { module: 'info', aliases: ['latency'], usage: '/ping', example: '/ping', perms: 'Everyone', keywords: ['ms', 'ws', 'speed'] },
    stats: { module: 'info', aliases: [], usage: '/stats', example: '/stats', perms: 'Everyone', keywords: ['uptime', 'memory', 'servers', 'nodes'] },
    privacy: { module: 'info', aliases: [], usage: '/privacy', example: '/privacy', perms: 'Everyone', keywords: ['data', 'gdpr', 'delete'] },
    terms: { module: 'info', aliases: [], usage: '/terms', example: '/terms', perms: 'Everyone', keywords: ['tos', 'rules', 'legal'] },
    about: { module: 'info', aliases: [], usage: '/about', example: '/about', perms: 'Everyone', keywords: ['info', 'version', 'credits'] },
    support: { module: 'info', aliases: [], usage: '/support', example: '/support', perms: 'Everyone', keywords: ['discord', 'invite', 'help'] },
    profile: { module: 'playlists', aliases: [], usage: '/profile <view|reset>', example: '/profile view', perms: 'Everyone', keywords: ['favorites', 'data', 'reset', 'stats'] }
};

// Prefix-only public commands implemented in prefix/handler.js
const PREFIX_ONLY_PUBLIC = [
    { name: 'pause', aliases: ['pa'], module: 'music', description: 'Pause the currently playing track', usage: '.pause', example: '.pause', perms: 'Voice Channel / DJ', keywords: ['halt', 'freeze'] },
    { name: 'resume', aliases: ['r'], module: 'music', description: 'Resume a paused track', usage: '.resume', example: '.resume', perms: 'Voice Channel / DJ', keywords: ['unpause', 'continue'] },
    { name: 'stop', aliases: ['st'], module: 'music', description: 'Stop playback and clear the queue', usage: '.stop', example: '.stop', perms: 'Voice Channel / DJ', keywords: ['end', 'halt'] },
    { name: 'replay', aliases: ['restart'], module: 'music', description: 'Restart the current track from the beginning', usage: '.replay', example: '.replay', perms: 'Voice Channel / DJ', keywords: ['again', 'startover'] },
    { name: 'disconnect', aliases: ['dc', 'leave'], module: 'music', description: 'Disconnect the bot from the voice channel', usage: '.disconnect', example: '.dc', perms: 'Voice Channel / DJ', keywords: ['kick', 'leavevc'] },
    { name: 'remove', aliases: ['rm'], module: 'queue', description: 'Remove a track from the queue by position', usage: '.remove <position>', example: '.remove 3', perms: 'Voice Channel / DJ', keywords: ['delete', 'drop'] },
    { name: 'clear', aliases: [], module: 'queue', description: 'Clear all upcoming tracks in the queue', usage: '.clear', example: '.clear', perms: 'Voice Channel / DJ', keywords: ['empty', 'wipe'] },
    { name: 'move', aliases: [], module: 'queue', description: 'Move a queued track to a new position', usage: '.move <from> <to>', example: '.move 4 1', perms: 'Voice Channel / DJ', keywords: ['reorder', 'swap'] },
    { name: 'jump', aliases: [], module: 'queue', description: 'Jump directly to a track in the queue', usage: '.jump <position>', example: '.jump 5', perms: 'Voice Channel / DJ', keywords: ['skipto'] },
    { name: 'history', aliases: ['recent'], module: 'queue', description: 'View recently played tracks in this server', usage: '.history', example: '.history', perms: 'Everyone', keywords: ['played', 'past'] },
    { name: 'queueinfo', aliases: ['qi'], module: 'queue', description: 'Show queue summary metrics (track count, total duration, loop/autoplay state)', usage: '.queueinfo', example: '.qi', perms: 'Everyone', keywords: ['summary', 'duration', 'metrics'] },
    { name: 'redeem', aliases: [], module: 'premium', description: 'Redeem a premium activation code', usage: '.redeem <code>', example: '.redeem SWK-ABCD-1234', perms: 'Everyone', keywords: ['code', 'activate', 'voucher'] },
    { name: 'custom', aliases: ['branding'], module: 'premium', description: 'Customize bot nickname, avatar, and embed color for your server', usage: '.custom <preview|nickname|avatar|color|reset>', example: '.custom preview', perms: 'Server Owner + Premium', keywords: ['brand', 'avatar', 'nickname', 'theme'] },
    { name: 'ticket', aliases: ['tickets'], module: 'other', description: 'View support ticket info or manage support tickets', usage: '.ticket <info|help|setup|config>', example: '.ticket info', perms: 'Everyone / Staff', keywords: ['support', 'helpdesk', 'issue'] }
];

function walkCommandFiles(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...walkCommandFiles(full));
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            out.push(full);
        }
    }
    return out;
}

class CommandRegistry {
    constructor() {
        this.all = [];
        this.publicCommands = [];
        this.teamCommands = [];
        this.byName = new Map();
        this.validationWarnings = [];
        this._loaded = false;
    }

    build(force = false) {
        if (this._loaded && !force) return this;
        this.all = [];
        this.publicCommands = [];
        this.teamCommands = [];
        this.byName.clear();
        this.validationWarnings = [];

        const register = (entry) => {
            const missing = [];
            if (!entry.description) { missing.push('description'); entry.description = 'No description provided.'; }
            if (!entry.usage) { missing.push('usage'); entry.usage = `${entry.slash ? '/' : '.'}${entry.name}`; }
            if (!entry.example) { missing.push('example'); entry.example = entry.usage; }
            if (!entry.module) { missing.push('module'); entry.module = entry.teamOnly ? 'other_team' : 'other'; }
            if (!entry.group) { missing.push('group'); entry.group = entry.teamOnly ? 'owner_only' : 'public'; }
            if (!entry.risk) { missing.push('risk'); entry.risk = 'low'; }
            if (!Array.isArray(entry.keywords)) entry.keywords = [];
            if (!Array.isArray(entry.aliases)) entry.aliases = [];
            if (missing.length > 0) {
                const warn = `Missing metadata [${missing.join(', ')}] in ${entry.sourceFile || 'unknown'} for "${entry.name}"`;
                this.validationWarnings.push(warn);
                Logger.warn('CommandRegistry', warn);
            }

            this.all.push(entry);
            if (entry.teamOnly) this.teamCommands.push(entry);
            else this.publicCommands.push(entry);

            const key = entry.name.toLowerCase();
            if (!this.byName.has(key)) this.byName.set(key, entry);
        };

        // 1. Discover all files in commands/ (including subfolders)
        const commandsDir = path.join(__dirname, '..', 'commands');
        const files = walkCommandFiles(commandsDir);
        for (const filePath of files) {
            const rel = path.relative(path.join(__dirname, '..'), filePath).replace(/\\/g, '/');
            try {
                const mod = require(filePath);
                const name = (mod?.data?.name || mod?.name || path.basename(filePath, '.js')).toLowerCase();
                const isTeam = Boolean(mod?.teamOnly || mod?.slash === false);
                if (isTeam) continue; // Team commands are loaded from TEAM_COMMANDS below (shelp, staff)

                const meta = SLASH_META[name] || {};
                register({
                    name,
                    aliases: meta.aliases || mod.aliases || [],
                    description: mod?.data?.description || mod.description || '',
                    usage: meta.usage || mod.usage || `/${name}`,
                    example: meta.example || mod.example || `/${name}`,
                    module: meta.module || mod.module || 'other',
                    group: 'public',
                    risk: 'low',
                    perms: meta.perms || 'Everyone',
                    keywords: meta.keywords || [],
                    slash: true,
                    teamOnly: false,
                    ownerOnly: false,
                    sourceFile: rel
                });
            } catch (err) {
                Logger.warn('CommandRegistry', `Failed inspecting ${rel}: ${err.message}`);
            }
        }

        // 2. Register prefix-only public commands
        for (const p of PREFIX_ONLY_PUBLIC) {
            register({
                ...p,
                group: 'public',
                risk: 'low',
                slash: false,
                teamOnly: false,
                ownerOnly: false,
                sourceFile: 'prefix/handler.js'
            });
        }

        // 3. Register all team commands from handlers/teamCommands.js + shelp
        const { TEAM_COMMANDS } = require('./teamCommands');
        for (const t of TEAM_COMMANDS) {
            register({
                name: t.name.toLowerCase(),
                aliases: t.aliases || [],
                description: t.description || '',
                usage: t.usage || `.${t.name}`,
                example: t.example || t.usage || `.${t.name}`,
                module: t.module || 'other_team',
                group: t.group || 'owner_only',
                risk: t.risk || 'low',
                keywords: t.keywords || [t.group, t.module].filter(Boolean),
                slash: false,
                teamOnly: true,
                ownerOnly: Boolean(t.ownerOnly),
                sourceFile: 'handlers/teamCommands.js'
            });
        }

        // Add shelp itself to team registry
        register({
            name: 'shelp',
            aliases: [],
            description: 'Open the interactive Staff & Owner Help Panel or search staff commands',
            usage: '.shelp [category|keyword]',
            example: '.shelp customer',
            module: 'staff',
            group: 'staff_view',
            risk: 'low',
            keywords: ['staffhelp', 'adminhelp', 'panel', 'search'],
            slash: false,
            teamOnly: true,
            ownerOnly: false,
            sourceFile: 'commands/shelp.js'
        });

        this._loaded = true;
        return this;
    }

    getPublicModules() {
        this.build();
        return PUBLIC_MODULE_META.map(meta => {
            const cmds = this.publicCommands
                .filter(c => c.module === meta.key)
                .map(c => ({
                    name: c.name,
                    aliases: c.aliases,
                    desc: c.description,
                    usage: c.usage,
                    example: c.example,
                    perms: c.perms,
                    slash: c.slash
                }));
            return { ...meta, commands: cmds };
        }).filter(m => m.commands.length > 0);
    }

    getStaffModules({ userId = null, isOwner = false } = {}) {
        this.build();
        const access = require('../utils/access');
        return STAFF_MODULE_META.map(meta => {
            const cmds = this.teamCommands
                .filter(c => c.module === meta.key || (meta.key === 'logs_stats' && c.module === 'logs_view'))
                .filter(c => !userId || isOwner || access.canUse(userId, c.name, c))
                .map(c => ({
                    name: c.name,
                    aliases: c.aliases,
                    desc: c.description,
                    usage: c.usage,
                    example: c.example,
                    ownerOnly: c.ownerOnly,
                    group: c.group,
                    risk: c.risk
                }));

            // Include /stats and /ping in Logs and Stats for convenience
            if (meta.key === 'logs_stats') {
                for (const pubName of ['stats', 'ping']) {
                    const pub = this.byName.get(pubName);
                    if (pub && !cmds.some(x => x.name === pubName)) {
                        cmds.push({
                            name: pub.name,
                            aliases: pub.aliases,
                            desc: pub.description,
                            usage: pub.usage,
                            example: pub.example,
                            ownerOnly: false,
                            group: 'public',
                            risk: 'low'
                        });
                    }
                }
            }
            return { ...meta, commands: cmds };
        }).filter(m => (!m.ownerOnly || isOwner) && m.commands.length > 0);
    }

    searchCommands(query, { scope = 'all', userId = null, isOwner = false } = {}) {
        this.build();
        const clean = String(query || '').toLowerCase().replace(/^[./]+/, '').trim();
        if (!clean) return [];
        const access = require('../utils/access');

        let pool = this.all;
        if (scope === 'public') pool = this.publicCommands;
        if (scope === 'team') {
            pool = this.teamCommands.filter(c => !userId || isOwner || access.canUse(userId, c.name, c));
        }

        const exact = [];
        const partial = [];
        for (const cmd of pool) {
            if (cmd.name === clean || cmd.aliases.includes(clean)) {
                exact.push(cmd);
            } else {
                const hay = [cmd.name, ...cmd.aliases, cmd.description, cmd.module, cmd.group, ...cmd.keywords].join(' ').toLowerCase();
                if (hay.includes(clean)) partial.push(cmd);
            }
        }
        return [...exact, ...partial];
    }

    getCounts() {
        this.build();
        const total = this.all.length;
        const publicCount = this.publicCommands.length;
        const teamCount = this.teamCommands.length;
        const slashCount = this.all.filter(c => c.slash).length;
        const prefixOnlyCount = this.all.filter(c => !c.slash).length;
        return { total, publicCount, teamCount, slashCount, prefixOnlyCount };
    }

    getStartupSummaryLine() {
        const c = this.getCounts();
        return `Commands loaded: ${c.total} (public: ${c.publicCount}, team-only: ${c.teamCount}, slash: ${c.slashCount}, prefix-only: ${c.prefixOnlyCount})`;
    }

    runCompletenessAudit() {
        this.build();
        const mismatches = [];

        // 1. Check every file on disk in commands/ is in registry (or teamCommands)
        const commandsDir = path.join(__dirname, '..', 'commands');
        const diskFiles = walkCommandFiles(commandsDir);
        for (const f of diskFiles) {
            const mod = require(f);
            const name = (mod?.data?.name || mod?.name || path.basename(f, '.js')).toLowerCase();
            if (!this.byName.has(name)) {
                mismatches.push(`On disk but not in registry: commands/${path.basename(f)} (${name})`);
            }
        }

        // 2. Check every top-level case in prefix/handler.js dispatchCommand is in registry
        const handlerPath = path.join(__dirname, '..', 'prefix', 'handler.js');
        if (fs.existsSync(handlerPath)) {
            const src = fs.readFileSync(handlerPath, 'utf8');
            const switchSection = src.split('switch (command)')[1]?.split('default:')[0] || '';
            const caseMatches = [...switchSection.matchAll(/case\s+'([^']+)':/g)].map(m => m[1]);
            for (const cName of caseMatches) {
                const inReg = this.byName.has(cName) || this.all.some(cmd => cmd.aliases.includes(cName));
                if (!inReg) {
                    mismatches.push(`Prefix handler case "${cName}" missing from registry`);
                }
            }
        }

        // 3. Check every public command appears in getPublicModules()
        const pubModules = this.getPublicModules();
        const pubShown = new Set(pubModules.flatMap(m => m.commands.map(c => c.name)));
        for (const cmd of this.publicCommands) {
            if (!pubShown.has(cmd.name)) {
                mismatches.push(`Public command "${cmd.name}" missing from /help modules`);
            }
        }

        // 4. Check every team command appears in getStaffModules({ isOwner: true })
        const staffModules = this.getStaffModules({ isOwner: true });
        const staffShown = new Set(staffModules.flatMap(m => m.commands.map(c => c.name)));
        for (const cmd of this.teamCommands) {
            if (!staffShown.has(cmd.name)) {
                mismatches.push(`Team command "${cmd.name}" missing from .shelp modules`);
            }
        }

        // 5. Check for undocumented duplicate names/aliases across public & team commands
        const seen = new Map();
        for (const cmd of this.all) {
            const keys = [cmd.name, ...(cmd.aliases || [])];
            for (const k of keys) {
                const prev = seen.get(k);
                if (prev && prev !== cmd.name && !INTENTIONAL_DUAL_ROUTES.has(k)) {
                    mismatches.push(`Undocumented duplicate name/alias "${k}" on "${cmd.name}" (already used by "${prev}")`);
                } else if (!prev) {
                    seen.set(k, cmd.name);
                }
            }
        }

        return {
            ok: mismatches.length === 0,
            mismatches,
            intentionalDualRoutes: Array.from(INTENTIONAL_DUAL_ROUTES),
            counts: this.getCounts(),
            publicModules: pubModules.map(m => ({ key: m.key, label: m.label, count: m.commands.length })),
            staffModules: staffModules.map(m => ({ key: m.key, label: m.label, count: m.commands.length }))
        };
    }
}

const registryInstance = new CommandRegistry();
registryInstance.SUBCOMMAND_SYNONYMS = SUBCOMMAND_SYNONYMS;
registryInstance.normalizeSubcommand = normalizeSubcommand;
registryInstance.INTENTIONAL_DUAL_ROUTES = INTENTIONAL_DUAL_ROUTES;
module.exports = registryInstance;
