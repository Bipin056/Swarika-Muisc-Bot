/**
 * Swarika — Centralized Production Help Centre Documentation System
 * Single Source of Truth for:
 * - Public Help: .help, .commands, /help, /commands
 * - Private Staff / Owner Help: .shelp
 * - Interactive category dropdown (StringSelectMenu) & navigation buttons
 * - Strict zero-leakage privacy enforcement between Public and Staff/Owner
 * - Dynamic category command counts
 * - Compact command pills (Diva-quality, mobile-friendly UX)
 * - Single-command detail views (.help <cmd>, .shelp <cmd>)
 */

const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder
} = require('discord.js');
const config = require('../config');
const AuthorizationManager = require('./AuthorizationManager');

const SUPPORT_SERVER_URL = config.bot?.supportServer || 'https://discord.gg/HmF4ysfae4';
const WEBSITE_URL = config.bot?.website || 'https://swarika.app';
const EMBED_COLOR = config.bot?.embedColor || '#FF6B6B';

// =========================================================================
// COMMAND REGISTRY METADATA
// =========================================================================

const PUBLIC_COMMANDS = {
    config: [
        {
            name: 'autoplay',
            syntax: 'autoplay',
            aliases: 'None',
            description: 'Toggles intelligent automatic music recommendations when queue ends.',
            usage: '.autoplay',
            permission: 'Everyone',
            example: '.autoplay'
        },
        {
            name: '247',
            syntax: '247',
            aliases: 'None',
            description: 'Keeps Swarika permanently connected in your voice channel with auto-reconnect.',
            usage: '.247',
            permission: 'Server Admin (Server Premium)',
            example: '.247'
        },
        {
            name: 'djmode',
            syntax: 'djmode <on|off>',
            aliases: 'None',
            description: 'Enables or disables DJ Mode for server music controls.',
            usage: '/djmode status:on',
            permission: 'Server Admin',
            example: '/djmode status:on'
        },
        {
            name: 'djrole',
            syntax: 'djrole <set|remove|show>',
            aliases: 'None',
            description: 'Configures or inspects the DJ role for server music controls.',
            usage: '/djrole set role:@DJ',
            permission: 'Server Admin',
            example: '/djrole set role:@DJ'
        },
        {
            name: 'custom',
            syntax: 'custom <avatar|banner|bio|nickname|preview|status|reset>',
            aliases: '.branding',
            description: 'Customizes bot avatar, banner, bio, or nickname for this server.',
            usage: '.custom nickname Swarika VIP',
            permission: 'Server Owner (Server Premium)',
            example: '.custom preview'
        }
    ],
    music: [
        {
            name: 'play',
            syntax: 'play <query or URL>',
            aliases: '.p',
            description: 'Search and play any track from YouTube, Spotify, or direct audio streams.',
            usage: '.play <song or URL>',
            permission: 'Everyone',
            example: '.play Tum Hi Ho'
        },
        {
            name: 'search',
            syntax: 'search <query>',
            aliases: 'None',
            description: 'Search YouTube and interactively pick from top matching songs.',
            usage: '.search <query>',
            permission: 'Everyone',
            example: '.search Arijit Singh Hits'
        },
        {
            name: 'pause',
            syntax: 'pause',
            aliases: '.pa',
            description: 'Pauses active playback stream.',
            usage: '.pause',
            permission: 'Everyone',
            example: '.pause'
        },
        {
            name: 'resume',
            syntax: 'resume',
            aliases: '.r',
            description: 'Resumes paused playback.',
            usage: '.resume',
            permission: 'Everyone',
            example: '.resume'
        },
        {
            name: 'skip',
            syntax: 'skip',
            aliases: '.s',
            description: 'Skips the currently playing song to the next queued item.',
            usage: '.skip',
            permission: 'Everyone',
            example: '.skip'
        },
        {
            name: 'stop',
            syntax: 'stop',
            aliases: '.st',
            description: 'Stops playback immediately, clears upcoming queue, and leaves voice channel.',
            usage: '.stop',
            permission: 'Everyone',
            example: '.stop'
        },
        {
            name: 'nowplaying',
            syntax: 'nowplaying',
            aliases: '.np',
            description: 'Displays the currently playing song, visual progress bar, source, and requester.',
            usage: '.nowplaying',
            permission: 'Everyone',
            example: '.nowplaying'
        },
        {
            name: 'volume',
            syntax: 'volume <1-100>',
            aliases: '.v',
            description: 'Adjusts output audio volume percentage (default: 100%).',
            usage: '.volume 80',
            permission: 'Everyone',
            example: '.volume 80'
        },
        {
            name: 'seek',
            syntax: 'seek <time>',
            aliases: 'None',
            description: 'Jumps directly to a specific timestamp within the current song (e.g. 1m30s, 90s).',
            usage: '.seek 1m30s',
            permission: 'Everyone',
            example: '.seek 90s'
        },
        {
            name: 'previous',
            syntax: 'previous',
            aliases: '.prev',
            description: 'Replays the previously finished track from playback history.',
            usage: '.previous',
            permission: 'Everyone',
            example: '.previous'
        },
        {
            name: 'replay',
            syntax: 'replay',
            aliases: '.restart',
            description: 'Restarts the current track from 0:00.',
            usage: '.replay',
            permission: 'Everyone',
            example: '.replay'
        },
        {
            name: 'join',
            syntax: 'join',
            aliases: '.connect',
            description: 'Connects Swarika to your current voice channel without starting playback.',
            usage: '.join',
            permission: 'Everyone',
            example: '.join'
        },
        {
            name: 'disconnect',
            syntax: 'disconnect',
            aliases: '.dc, .leave',
            description: 'Safely disconnects the bot from the current voice channel.',
            usage: '.disconnect',
            permission: 'Everyone',
            example: '.disconnect'
        }
    ],
    queue: [
        {
            name: 'queue',
            syntax: 'queue [page]',
            aliases: '.q',
            description: 'Displays active queue with pagination and duration totals.',
            usage: '.queue [page]',
            permission: 'Everyone',
            example: '.queue 2'
        },
        {
            name: 'shuffle',
            syntax: 'shuffle',
            aliases: '.sh',
            description: 'Randomizes the order of all pending tracks in the server queue.',
            usage: '.shuffle',
            permission: 'Everyone',
            example: '.shuffle'
        },
        {
            name: 'loop',
            syntax: 'loop [track|queue|off]',
            aliases: '.l',
            description: 'Cycles repeat modes: Off → Track → Queue → Off.',
            usage: '.loop',
            permission: 'Everyone',
            example: '.loop track'
        },
        {
            name: 'remove',
            syntax: 'remove <position>',
            aliases: '.rm',
            description: 'Removes a specific track number from the active queue.',
            usage: '.remove 3',
            permission: 'Everyone',
            example: '.remove 3'
        },
        {
            name: 'clear',
            syntax: 'clear',
            aliases: 'None',
            description: 'Clears all pending tracks from the queue while keeping current track.',
            usage: '.clear',
            permission: 'Everyone',
            example: '.clear'
        },
        {
            name: 'move',
            syntax: 'move <from> <to>',
            aliases: 'None',
            description: 'Moves a song from one position in the queue to another.',
            usage: '.move 4 1',
            permission: 'Everyone',
            example: '.move 4 1'
        },
        {
            name: 'jump',
            syntax: 'jump <position>',
            aliases: 'None',
            description: 'Instantly skips to a specific song number in the queue.',
            usage: '.jump 5',
            permission: 'Everyone',
            example: '.jump 5'
        },
        {
            name: 'history',
            syntax: 'history',
            aliases: '.recent',
            description: 'Shows list of recently played tracks in this server session.',
            usage: '.history',
            permission: 'Everyone',
            example: '.history'
        },
        {
            name: 'queueinfo',
            syntax: 'queueinfo',
            aliases: '.qi',
            description: 'Detailed analytics on total queue length, estimated duration, and tracks.',
            usage: '.queueinfo',
            permission: 'Everyone',
            example: '.queueinfo'
        },
        {
            name: 'checkqueue',
            syntax: 'checkqueue',
            aliases: '.cq',
            description: 'Verifies queue integrity, playable stream health, and metadata.',
            usage: '.checkqueue',
            permission: 'Everyone',
            example: '.checkqueue'
        }
    ],
    playlist: [
        {
            name: 'playlist',
            syntax: 'playlist <URL or keyword>',
            aliases: '.pl, /playlist',
            description: 'Loads and enqueues public YouTube or Spotify playlists with automatic track progression.',
            usage: '.playlist <URL or keyword>',
            permission: 'Everyone',
            example: '.playlist https://open.spotify.com/playlist/...'
        }
    ],
    premium: [
        {
            name: 'premium info',
            syntax: 'premium info [guildId]',
            aliases: '.prem info',
            description: 'Check server premium subscription status, plan, expiry, and enabled features.',
            usage: '.premium info',
            permission: 'Everyone',
            example: '.premium info'
        },
        {
            name: 'premium status',
            syntax: 'premium status [guildId]',
            aliases: '.prem status',
            description: 'Compact status overview of server premium.',
            usage: '.premium status',
            permission: 'Everyone',
            example: '.premium status'
        },
        {
            name: 'premium features',
            syntax: 'premium features [guildId]',
            aliases: '.prem features',
            description: 'Inspect enabled and available premium capabilities for this server.',
            usage: '.premium features',
            permission: 'Everyone',
            example: '.premium features'
        }
    ],
    noprefix: [
        {
            name: 'noprefix status',
            syntax: 'noprefix status',
            aliases: '.np status',
            description: 'Check your personal Global No-Prefix entitlement status and expiration.',
            usage: '.noprefix status',
            permission: 'Everyone',
            example: '.noprefix status'
        }
    ]
};

const STAFF_COMMANDS = {
    config: [
        {
            name: 'autoplay',
            syntax: 'autoplay',
            description: 'Toggles intelligent automatic music recommendations.',
            usage: '.autoplay',
            permission: 'STAFF'
        },
        {
            name: '247',
            syntax: '247',
            description: 'Permanent voice channel presence toggle.',
            usage: '.247',
            permission: 'STAFF'
        },
        {
            name: 'djmode',
            syntax: 'djmode <on|off>',
            description: 'Enables or disables DJ Mode for server music controls.',
            usage: '/djmode status:on',
            permission: 'STAFF'
        },
        {
            name: 'djrole',
            syntax: 'djrole <set|remove|show>',
            description: 'Configures or inspects the DJ role for server music controls.',
            usage: '/djrole set role:@DJ',
            permission: 'STAFF'
        },
        {
            name: 'custom',
            syntax: 'custom <avatar|banner|bio|nickname|preview|status|reset>',
            description: 'Customizes bot branding for the current server.',
            usage: '.custom preview',
            permission: 'STAFF'
        }
    ],
    premium: [
        {
            name: 'premium grant',
            syntax: 'premium grant <guildId> <duration>',
            description: 'Activates Server Premium for a guild (e.g. 30d, 90d, 1y, permanent).',
            usage: '.premium grant 123456789 30d',
            permission: 'PREMIUM_GRANT'
        },
        {
            name: 'premium extend',
            syntax: 'premium extend <guildId> <duration>',
            description: 'Extends existing Server Premium subscription duration.',
            usage: '.premium extend 123456789 30d',
            permission: 'PREMIUM_EXTEND'
        },
        {
            name: 'premium revoke',
            syntax: 'premium revoke <guildId>',
            description: 'Revokes active Server Premium while preserving subscription history.',
            usage: '.premium revoke 123456789',
            permission: 'PREMIUM_REVOKE'
        },
        {
            name: 'premium list',
            syntax: 'premium list [page]',
            description: 'Paginated directory of currently active Premium servers.',
            usage: '.premium list 1',
            permission: 'PREMIUM_VIEW'
        },
        {
            name: 'premium info',
            syntax: 'premium info [guildId]',
            description: 'Inspect server premium details and state.',
            usage: '.premium info 123456789',
            permission: 'Everyone'
        },
        {
            name: 'premium status',
            syntax: 'premium status [guildId]',
            description: 'Compact server premium status view.',
            usage: '.premium status 123456789',
            permission: 'Everyone'
        },
        {
            name: 'premium features',
            syntax: 'premium features [guildId]',
            description: 'Check server premium capabilities.',
            usage: '.premium features 123456789',
            permission: 'Everyone'
        }
    ],
    noprefix: [
        {
            name: 'noprefix global add',
            syntax: 'noprefix global add <User/ID> <duration>',
            description: 'Grants Global Individual No-Prefix entitlement (e.g. 7d, 30d, 90d, 1y).',
            usage: '.noprefix global add @User 30d',
            permission: 'NOPREFIX_GRANT'
        },
        {
            name: 'noprefix global remove',
            syntax: 'noprefix global remove <User/ID>',
            description: 'Revokes Global Individual No-Prefix entitlement.',
            usage: '.noprefix global remove @User',
            permission: 'NOPREFIX_REVOKE'
        },
        {
            name: 'noprefix global info',
            syntax: 'noprefix global info <User/ID>',
            description: 'Inspect user global no-prefix status and expiration.',
            usage: '.noprefix global info @User',
            permission: 'NOPREFIX_VIEW'
        },
        {
            name: 'noprefix global list',
            syntax: 'noprefix global list [page]',
            description: 'Directory of all active Global No-Prefix recipients.',
            usage: '.noprefix global list 1',
            permission: 'NOPREFIX_VIEW'
        }
    ],
    tickets: [
        {
            name: 'ticket setup',
            syntax: 'ticket setup',
            description: 'Launches interactive ticket configuration wizard.',
            usage: '.ticket setup',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket config',
            syntax: 'ticket config',
            description: 'Displays current ticket system configuration and mappings.',
            usage: '.ticket config',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket panel setup',
            syntax: 'ticket panel setup [#channel]',
            description: 'Sets up ticket panel in the designated channel.',
            usage: '.ticket panel setup #support',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket panel preview',
            syntax: 'ticket panel preview',
            description: 'Previews the interactive ticket creation panel.',
            usage: '.ticket panel preview',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket panel deploy',
            syntax: 'ticket panel deploy',
            description: 'Deploys or refreshes the persistent ticket panel with dropdown.',
            usage: '.ticket panel deploy',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket panel disable',
            syntax: 'ticket panel disable',
            description: 'Disables the ticket creation panel.',
            usage: '.ticket panel disable',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket category list',
            syntax: 'ticket category list',
            description: 'Lists all configured ticket support categories.',
            usage: '.ticket category list',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket category add',
            syntax: 'ticket category add <name>',
            description: 'Adds a new support ticket category.',
            usage: '.ticket category add General Help',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket category edit',
            syntax: 'ticket category edit <id>',
            description: 'Edits an existing ticket category configuration.',
            usage: '.ticket category edit billing',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket category remove',
            syntax: 'ticket category remove <id>',
            description: 'Deletes a support ticket category.',
            usage: '.ticket category remove billing',
            permission: 'TICKET_MANAGE'
        },
        {
            name: 'ticket info',
            syntax: 'ticket info <ticketId>',
            description: 'Displays metadata, logs, and participants for a ticket.',
            usage: '.ticket info tkt_12345',
            permission: 'TICKET_MANAGE'
        }
    ],
    customer: [
        {
            name: 'customer info',
            syntax: 'customer info <User/ID>',
            description: 'Inspects customer profile, Discord identity, and linked data.',
            usage: '.customer info @User',
            permission: 'CUSTOMER_VIEW'
        },
        {
            name: 'customer subscriptions',
            syntax: 'customer subscriptions <User/ID>',
            description: 'Views customer subscription history and active plans.',
            usage: '.customer subscriptions @User',
            permission: 'CUSTOMER_VIEW'
        },
        {
            name: 'customer orders',
            syntax: 'customer orders <User/ID>',
            description: 'Views customer invoice and purchase orders history.',
            usage: '.customer orders @User',
            permission: 'CUSTOMER_VIEW'
        },
        {
            name: 'customer premium',
            syntax: 'customer premium <User/ID>',
            description: 'Views customer associated premium servers and entitlements.',
            usage: '.customer premium @User',
            permission: 'CUSTOMER_VIEW'
        }
    ],
    diagnostics: [
        {
            name: 'musicstatus',
            syntax: 'musicstatus',
            description: 'Inspect audio node latency, cache statistics, and player telemetry.',
            usage: '.musicstatus',
            permission: 'STAFF'
        },
        {
            name: 'botmusicstatus',
            syntax: 'botmusicstatus',
            description: 'Diagnostic alias for .musicstatus.',
            usage: '.botmusicstatus',
            permission: 'STAFF'
        }
    ],
    '247': [
        {
            name: 'premium 247',
            syntax: 'premium 247 <guildId> <on|off|status>',
            description: 'Remotely configure 24/7 permanent voice status for a guild.',
            usage: '.premium 247 123456789 on',
            permission: '247_MANAGE'
        },
        {
            name: '247',
            syntax: '247',
            description: 'Toggle 24/7 permanent voice presence in current server.',
            usage: '.247',
            permission: '247_MANAGE'
        }
    ],
    owner: [
        {
            name: 'owner ping',
            syntax: 'owner ping',
            description: 'Measures Gateway, REST, and WebSocket latency.',
            usage: '.owner ping',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner stats',
            syntax: 'owner stats',
            description: 'Heap memory, node version, guild and active player counts.',
            usage: '.owner stats',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner guilds',
            syntax: 'owner guilds',
            description: 'Detailed list of connected server guilds.',
            usage: '.owner guilds',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner leave',
            syntax: 'owner leave <guildId>',
            description: 'Instructs bot to leave a specific guild.',
            usage: '.owner leave 123456789',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner sync',
            syntax: 'owner sync',
            description: 'Forces re-synchronization of global slash commands.',
            usage: '.owner sync',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner reload',
            syntax: 'owner reload',
            description: 'Hot reloads in-memory command modules and handlers.',
            usage: '.owner reload',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner reloadcmd',
            syntax: 'owner reloadcmd <cmd>',
            description: 'Hot reloads specific command file.',
            usage: '.owner reloadcmd play',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner restart',
            syntax: 'owner restart',
            description: 'Graceful bot process restart.',
            usage: '.owner restart',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner shutdown',
            syntax: 'owner shutdown',
            description: 'Gracefully persists state and terminates bot process.',
            usage: '.owner shutdown',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner maintenance',
            syntax: 'owner maintenance <on|off>',
            description: 'Toggles global maintenance mode lock.',
            usage: '.owner maintenance on',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner staff add',
            syntax: 'owner staff add <User/ID> [duration]',
            description: 'Registers authorized staff member account.',
            usage: '.owner staff add @User',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner staff remove',
            syntax: 'owner staff remove <User/ID>',
            description: 'Revokes staff member account.',
            usage: '.owner staff remove @User',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner staff list',
            syntax: 'owner staff list',
            description: 'Lists all registered staff accounts.',
            usage: '.owner staff list',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner staff info',
            syntax: 'owner staff info <User/ID>',
            description: 'Inspects staff permissions and grant history.',
            usage: '.owner staff info @User',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner staff permission add',
            syntax: 'owner staff permission add <User/ID> <permission>',
            description: 'Grants specific staff permission to user.',
            usage: '.owner staff permission add @User PREMIUM_GRANT',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner staff permission remove',
            syntax: 'owner staff permission remove <User/ID> <permission>',
            description: 'Revokes specific staff permission from user.',
            usage: '.owner staff permission remove @User PREMIUM_GRANT',
            permission: 'PRIMARY_OWNER'
        },
        {
            name: 'owner staff permissions',
            syntax: 'owner staff permissions <User/ID>',
            description: 'Shows assigned permissions for a staff member.',
            usage: '.owner staff permissions @User',
            permission: 'PRIMARY_OWNER'
        }
    ]
};

class HelpSystem {
    constructor() {
        this.supportServerUrl = SUPPORT_SERVER_URL;
        this.websiteUrl = WEBSITE_URL;
        this.embedColor = EMBED_COLOR;
    }

    /**
     * Resolves the official bot invite URL.
     */
    getInviteUrl(client) {
        const clientId = client?.user?.id || config.discord?.clientId;
        if (config.bot?.invite) return config.bot.invite;
        if (clientId) {
            return `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=8&scope=bot%20applications.commands`;
        }
        return this.supportServerUrl;
    }

    /**
     * Returns dynamic count of commands in a category.
     */
    getCategoryCount(catKey, isStaff = false) {
        if (isStaff && STAFF_COMMANDS[catKey]) {
            return STAFF_COMMANDS[catKey].length;
        }
        if (PUBLIC_COMMANDS[catKey]) {
            return PUBLIC_COMMANDS[catKey].length;
        }
        return 0;
    }

    /**
     * Finds command metadata for single command inspection (.help <cmd>).
     */
    findCommand(query, isStaff = false) {
        if (!query) return null;
        const q = query.trim().toLowerCase().replace(/^\./, '');

        if (!isStaff) {
            // Check public commands only - ZERO staff leakage
            for (const [cat, list] of Object.entries(PUBLIC_COMMANDS)) {
                for (const cmd of list) {
                    if (cmd.name.toLowerCase() === q) return { ...cmd, category: cat };
                    if (cmd.aliases && cmd.aliases.toLowerCase().includes(q)) return { ...cmd, category: cat };
                }
            }
            return null;
        }

        // Check staff commands
        for (const [cat, list] of Object.entries(STAFF_COMMANDS)) {
            for (const cmd of list) {
                if (cmd.name.toLowerCase() === q || cmd.name.toLowerCase().endsWith(' ' + q)) {
                    return { ...cmd, category: cat, isStaff: true };
                }
            }
        }

        // Also check public commands as fallback for staff view
        for (const [cat, list] of Object.entries(PUBLIC_COMMANDS)) {
            for (const cmd of list) {
                if (cmd.name.toLowerCase() === q) return { ...cmd, category: cat, isStaff: false };
                if (cmd.aliases && cmd.aliases.toLowerCase().includes(q)) return { ...cmd, category: cat, isStaff: false };
            }
        }
        return null;
    }

    /**
     * Generates Public Help Payload.
     */
    generatePublicHelp({ client, category = 'home', commandQuery = null }) {
        const botAvatar = client?.user?.displayAvatarURL?.() || null;
        const inviteUrl = this.getInviteUrl(client);
        const normCat = (category || 'home').toLowerCase().trim();

        // 1. Single Command Detail View (.help <command>)
        if (commandQuery) {
            const cmd = this.findCommand(commandQuery, false);
            if (cmd) {
                const embed = new EmbedBuilder()
                    .setTitle(`📖 Command: .${cmd.name}`)
                    .setColor(this.embedColor)
                    .setDescription(
                        `\`${cmd.syntax}\`\n\n` +
                        `${cmd.description}\n\n` +
                        `**Aliases:** \`${cmd.aliases}\`\n` +
                        `**Usage:** \`${cmd.usage}\`\n` +
                        `**Permission:** ${cmd.permission}\n` +
                        `**Example:** \`${cmd.example}\``
                    )
                    .setFooter({ text: 'Swarika • Help Centre' });

                if (botAvatar) embed.setThumbnail(botAvatar);

                const urlRow = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setLabel('Support ↗')
                        .setStyle(ButtonStyle.Link)
                        .setEmoji('🎧')
                        .setURL(this.supportServerUrl),
                    new ButtonBuilder()
                        .setLabel('Invite Swarika ↗')
                        .setStyle(ButtonStyle.Link)
                        .setEmoji('➕')
                        .setURL(inviteUrl)
                );
                return { embeds: [embed], components: [urlRow] };
            }
        }

        let embed = new EmbedBuilder().setColor(this.embedColor);
        if (botAvatar) embed.setThumbnail(botAvatar);

        // 2. Category Views
        if (normCat === 'config') {
            const cmds = PUBLIC_COMMANDS.config;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`⚙️ Configuration [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.help <command>\` for detailed information.*\n\n` +
                    `**Features:**\n` +
                    `• \`.autoplay\` — Intelligent recommendation engine\n` +
                    `• \`.247\` — Permanent voice channel presence\n` +
                    `• \`/djmode\` & \`/djrole\` — Role-based music controls\n` +
                    `• \`.custom\` — Server-specific bot appearance`
                )
                .setFooter({ text: 'Swarika • Help Centre' });
        } else if (normCat === 'music') {
            const cmds = PUBLIC_COMMANDS.music;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`🎵 Music [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.help <command>\` for detailed information.*\n\n` +
                    `**Popular Aliases:**\n` +
                    `\`play\` → \`.p\` • \`pause\` → \`.pa\` • \`resume\` → \`.r\`\n` +
                    `\`skip\` → \`.s\` • \`stop\` → \`.st\` • \`nowplaying\` → \`.np\`\n` +
                    `\`volume\` → \`.v\` • \`previous\` → \`.prev\` • \`replay\` → \`.restart\`\n` +
                    `\`join\` → \`.connect\` • \`disconnect\` → \`.dc\` / \`.leave\``
                )
                .setFooter({ text: 'Swarika • Help Centre' });
        } else if (normCat === 'queue') {
            const cmds = PUBLIC_COMMANDS.queue;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`📜 Queue [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.help <command>\` for detailed information.*\n\n` +
                    `**Queue Controls:**\n` +
                    `• \`.queue\` (\`.q\`) — View paginated song queue\n` +
                    `• \`.shuffle\` (\`.sh\`) — Randomize queued tracks\n` +
                    `• \`.loop\` (\`.l\`) — Toggle track/queue repeat\n` +
                    `• \`.remove\` (\`.rm\`) — Drop specific track number\n` +
                    `• \`.clear\` — Flush queue keeping current song\n` +
                    `• \`.checkqueue\` (\`.cq\`) — Verify stream health`
                )
                .setFooter({ text: 'Swarika • Help Centre' });
        } else if (normCat === 'playlist') {
            const cmds = PUBLIC_COMMANDS.playlist;
            embed
                .setTitle(`📋 Playlist [${cmds.length}]`)
                .setDescription(
                    `\`playlist\`\n\n` +
                    `*Use \`.help <command>\` for detailed information.*\n\n` +
                    `**Aliases:** \`.pl\` • \`/playlist\`\n\n` +
                    `**Usage:**\n` +
                    `• \`.playlist <URL>\` — Load public YouTube/Spotify playlist\n` +
                    `• \`.playlist <keyword>\` — Search and enqueue curated playlist\n\n` +
                    `*Playlists resolve sequentially and advance automatically.*`
                )
                .setFooter({ text: 'Swarika • Help Centre' });
        } else if (normCat === 'premium') {
            const cmds = PUBLIC_COMMANDS.premium;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`💎 Premium [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.help <command>\` for detailed information.*\n\n` +
                    `**Feature Summary:**\n` +
                    `♾️ **24/7 Mode** — Permanent voice presence\n` +
                    `🎨 **Custom Bot Branding** — Customize avatar, banner, nickname & bio\n` +
                    `⚡ **Enhanced Music** — High-fidelity streams & priority audio\n` +
                    `📋 **Advanced Queue** — Full queue manipulation\n` +
                    `🤖 **Enhanced Autoplay** — Contextual smart recommendations\n` +
                    `👤 **Server Owner No-Prefix** — Prefix-free music execution`
                )
                .setFooter({ text: 'Swarika • Help Centre' });
        } else if (normCat === 'noprefix') {
            const cmds = PUBLIC_COMMANDS.noprefix;
            embed
                .setTitle(`⚡ No-Prefix [${cmds.length}]`)
                .setDescription(
                    `\`noprefix status\`\n\n` +
                    `Use supported commands without \`.\` when you have active No-Prefix access.\n\n` +
                    `**Example:**\n` +
                    `\`.play Tum Hi Ho\` → \`play Tum Hi Ho\`\n\n` +
                    `**Entitlement Types:**\n` +
                    `• **Global Individual No-Prefix:**\n` +
                    `Personal entitlement tied to your Discord User ID. Works across all servers.\n\n` +
                    `• **Server Premium No-Prefix:**\n` +
                    `Guild-scoped Premium capability for the Discord Server Owner.\n\n` +
                    `*Note: \`.np\` alone remains Now Playing.*`
                )
                .setFooter({ text: 'Swarika • Help Centre' });
        } else {
            // Home Screen (Default)
            embed
                .setTitle('🎵 Swarika Help Centre')
                .setDescription(
                    `Premium music experience with fast search, smooth playback, powerful queue controls, playlists and advanced server features.\n\n` +
                    `**Quick Start**\n` +
                    `• Join a voice channel and use \`.play <song or URL>\`\n` +
                    `• Use \`.help <command>\` for detailed command information\n\n` +
                    `**FEATURES**\n` +
                    `🎵 **Music** — Fast music search & playback\n` +
                    `📜 **Queue** — Powerful queue management\n` +
                    `📋 **Playlist** — Playlist playback\n` +
                    `💎 **Premium** — Advanced server features\n` +
                    `⚡ **No-Prefix** — Prefix-free commands for eligible users\n\n` +
                    `━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
                    `💎 **SWARIKA PREMIUM**\n` +
                    `Unlock the full Swarika experience.\n` +
                    `♾️ 24/7 Mode • ⚡ Enhanced Music • 📋 Advanced Queue\n` +
                    `🤖 Enhanced Autoplay • 🎨 Custom Bot Branding • 👤 Server Owner No-Prefix`
                )
                .setFooter({ text: 'Swarika • Help Centre' });
        }

        // Component 1: Dropdown Menu (Strict Exact Order per Spec 8)
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId('help_select')
            .setPlaceholder('Select a category...')
            .addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel('Configuration')
                    .setValue('config')
                    .setDescription('Autoplay, 24/7, DJ mode & Custom branding')
                    .setEmoji('⚙️')
                    .setDefault(normCat === 'config'),
                new StringSelectMenuOptionBuilder()
                    .setLabel('Music')
                    .setValue('music')
                    .setDescription('Playback, stream, audio controls & summons')
                    .setEmoji('🎵')
                    .setDefault(normCat === 'music'),
                new StringSelectMenuOptionBuilder()
                    .setLabel('Queue')
                    .setValue('queue')
                    .setDescription('Queue list, loops, shuffle, move & history')
                    .setEmoji('📜')
                    .setDefault(normCat === 'queue'),
                new StringSelectMenuOptionBuilder()
                    .setLabel('Playlist')
                    .setValue('playlist')
                    .setDescription('Curated playlists & external collection imports')
                    .setEmoji('📋')
                    .setDefault(normCat === 'playlist'),
                new StringSelectMenuOptionBuilder()
                    .setLabel('Premium')
                    .setValue('premium')
                    .setDescription('Server upgrades, feature status & info')
                    .setEmoji('💎')
                    .setDefault(normCat === 'premium'),
                new StringSelectMenuOptionBuilder()
                    .setLabel('No-Prefix')
                    .setValue('noprefix')
                    .setDescription('Prefix-free commands & entitlement status')
                    .setEmoji('⚡')
                    .setDefault(normCat === 'noprefix')
            );
        const rowSelect = new ActionRowBuilder().addComponents(selectMenu);

        // External URL Buttons
        const rowButtonsUrl = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setLabel('Support ↗')
                .setStyle(ButtonStyle.Link)
                .setEmoji('🎧')
                .setURL(this.supportServerUrl),
            new ButtonBuilder()
                .setLabel('Website ↗')
                .setStyle(ButtonStyle.Link)
                .setEmoji('🌐')
                .setURL(this.websiteUrl),
            new ButtonBuilder()
                .setLabel('Invite Swarika ↗')
                .setStyle(ButtonStyle.Link)
                .setEmoji('➕')
                .setURL(inviteUrl)
        );

        return {
            embeds: [embed],
            components: [rowSelect, rowButtonsUrl]
        };
    }

    /**
     * Generates Private Staff / Owner Help Payload (.shelp).
     */
    generateStaffHelp({ client, userId, category = 'home', commandQuery = null }) {
        const botAvatar = client?.user?.displayAvatarURL?.() || null;
        const isOwner = AuthorizationManager.isBotOwner(userId, client);
        const isStaff = AuthorizationManager.isStaff(userId);

        const canPremium = AuthorizationManager.canGrantPremium(userId) || isOwner;
        const canNoPrefix = AuthorizationManager.canGrantNoPrefix(userId) || isOwner;
        const can247 = AuthorizationManager.canManage247(userId) || isOwner;
        const canCustomer = AuthorizationManager.canViewCustomer(userId) || isOwner;
        const canTickets = AuthorizationManager.canManageTickets(userId) || isOwner;
        const hasAnyStaffPerm = isOwner || isStaff || canPremium || canNoPrefix || can247 || canCustomer || canTickets;

        // Strict authorization denial
        if (!hasAnyStaffPerm) {
            const denyEmbed = new EmbedBuilder()
                .setTitle('⛔ Access Denied')
                .setDescription('You do not have staff permissions to view internal operational commands.')
                .setColor('#FF0000')
                .setFooter({ text: 'Swarika • Staff Operations' });
            return { embeds: [denyEmbed], components: [] };
        }

        // 1. Single Command Detail View (.shelp <command>)
        if (commandQuery) {
            const cmd = this.findCommand(commandQuery, true);
            if (cmd) {
                const embed = new EmbedBuilder()
                    .setTitle(`🛡️ Staff Command: .${cmd.name}`)
                    .setColor(this.embedColor)
                    .setDescription(
                        `\`${cmd.syntax}\`\n\n` +
                        `${cmd.description}\n\n` +
                        `**Required Permission:** \`${cmd.permission || 'Staff'}\`\n` +
                        `**Usage:** \`${cmd.usage || '.' + cmd.name}\``
                    )
                    .setFooter({ text: 'Swarika • Staff Operations' });

                if (botAvatar) embed.setThumbnail(botAvatar);

                return { embeds: [embed], components: [] };
            }
        }

        const normCat = (category || 'home').toLowerCase().trim();
        let embed = new EmbedBuilder().setColor(this.embedColor);
        if (botAvatar) embed.setThumbnail(botAvatar);

        // Staff Category Views
        if (normCat === 'config') {
            const cmds = STAFF_COMMANDS.config;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`⚙️ Configuration [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**Server Configuration Modules:**\n` +
                    `• \`.autoplay\` — Intelligent recommendation engine\n` +
                    `• \`.247\` — Permanent voice channel presence\n` +
                    `• \`/djmode\` & \`/djrole\` — Role-based music controls\n` +
                    `• \`.custom\` — Server-specific bot appearance`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });
        } else if (normCat === 'premium' && canPremium) {
            const cmds = STAFF_COMMANDS.premium;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`💎 Premium Management [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**Key Operational Commands:**\n` +
                    `• \`.premium grant <guildId> <duration>\` — Activate Server Premium\n` +
                    `• \`.premium extend <guildId> <duration>\` — Extend existing subscription\n` +
                    `• \`.premium revoke <guildId>\` — Revoke premium preserving history\n` +
                    `• \`.premium list [page]\` — Paginated directory of active servers`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });
        } else if (normCat === 'noprefix' && canNoPrefix) {
            const cmds = STAFF_COMMANDS.noprefix;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`⚡ No-Prefix Management [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**Key Operational Commands:**\n` +
                    `• \`.noprefix global add <User/ID> <duration>\` — Grant user entitlement\n` +
                    `• \`.noprefix global remove <User/ID>\` — Revoke entitlement\n` +
                    `• \`.noprefix global info <User/ID>\` — Inspect user status\n` +
                    `• \`.noprefix global list\` — List active global users`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });
        } else if (normCat === 'tickets' && canTickets) {
            const cmds = STAFF_COMMANDS.tickets;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`🎫 Ticket Configuration [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**Configuration Commands:**\n` +
                    `• \`.ticket setup\` & \`.ticket config\` — Setup & status\n` +
                    `• \`.ticket panel setup/deploy/disable\` — Deploy interactive panel\n` +
                    `• \`.ticket category add/edit/remove\` — Category management\n\n` +
                    `*Note: Ticket actions (claim, close, etc.) remain strictly button-based.*`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });
        } else if (normCat === 'customer' && canCustomer) {
            const cmds = STAFF_COMMANDS.customer;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`📊 Customer Directory [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**Customer Lookups:**\n` +
                    `• \`.customer info <User/ID>\` — User profile & identity\n` +
                    `• \`.customer subscriptions <User/ID>\` — Active & past subscriptions\n` +
                    `• \`.customer orders <User/ID>\` — Transaction and order logs\n` +
                    `• \`.customer premium <User/ID>\` — Associated server entitlements`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });
        } else if (normCat === 'diagnostics') {
            const cmds = STAFF_COMMANDS.diagnostics;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`🔧 Internal Diagnostics [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**System Telemetry:**\n` +
                    `• \`.musicstatus\` — Real-time audio node, cache, and latency health\n` +
                    `• \`.botmusicstatus\` — Full player diagnostic report`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });
        } else if (normCat === '247' && can247) {
            const cmds = STAFF_COMMANDS['247'];
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`♾️ 24/7 Voice Management [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**Management Controls:**\n` +
                    `• \`.premium 247 <guildId> <on|off|status>\` — Remote guild control\n` +
                    `• \`.247\` — Local server toggle`
                )
                .setFooter({ text: 'Swarika • Staff Operations' });
        } else if (normCat === 'owner' && isOwner) {
            const cmds = STAFF_COMMANDS.owner;
            const pills = cmds.map(c => `\`${c.name}\``).join(' ');
            embed
                .setTitle(`👑 Bot Owner Control Catalog [${cmds.length}]`)
                .setDescription(
                    `${pills}\n\n` +
                    `*Use \`.shelp <command>\` for detailed parameter specifications.*\n\n` +
                    `**System & Process:**\n` +
                    `• \`.owner ping\` • \`.owner stats\` • \`.owner guilds\` • \`.owner leave\`\n` +
                    `• \`.owner sync\` • \`.owner reload\` • \`.owner restart\` • \`.owner shutdown\`\n` +
                    `• \`.owner maintenance on|off\`\n\n` +
                    `**Staff Administration:**\n` +
                    `• \`.owner staff add/remove/list/info\`\n` +
                    `• \`.owner staff permission add/remove\``
                )
                .addFields(
                    {
                        name: '⚙️ Core System Operations (Permission: Primary Bot Owner)',
                        value:
                            '• `.owner ping` — Gateway, REST, and WebSocket ping\n' +
                            '• `.owner stats` — Memory heap, uptime, guilds, and player stats\n' +
                            '• `.owner guilds` — Detailed list of connected servers\n' +
                            '• `.owner leave <guildId>` — Instruct bot to leave a specific guild\n' +
                            '• `.owner sync` — Force re-sync global and guild slash commands\n' +
                            '• `.owner reload` — In-memory reload of handlers and modules\n' +
                            '• `.owner reloadcmd <cmd>` — Hot reload specific command file\n' +
                            '• `.owner restart` — Graceful bot process restart\n' +
                            '• `.owner shutdown` — Graceful state persistence and shutdown\n' +
                            '• `.owner maintenance <on|off>` — Toggle maintenance lock',
                        inline: false
                    },
                    {
                        name: '🛡️ Staff Team Management (Permission: Primary Bot Owner)',
                        value:
                            '• `.owner staff add <@User/ID> [duration]` — Add staff member\n' +
                            '• `.owner staff remove <@User/ID>` — Revoke staff member\n' +
                            '• `.owner staff list` — View all registered staff accounts\n' +
                            '• `.owner staff info <@User/ID>` — Inspect staff permissions\n' +
                            '• `.owner staff permission add <@User/ID> <permission>` — Grant permission\n' +
                            '• `.owner staff permission remove <@User/ID> <permission>` — Revoke permission\n' +
                            '• `.owner staff permissions <@User/ID>` — View assigned permissions',
                        inline: false
                    }
                )
                .setFooter({ text: 'Swarika • Owner Operations' });
        } else if (normCat === 'staff') {
            embed
                .setTitle('🛡️ Swarika Staff Operations Center')
                .setDescription(
                    `Operational commands accessible based on your assigned staff permissions.\n` +
                    `*Sensitive commands are hidden from external public servers.*`
                );

            if (canPremium || isOwner) {
                embed.addFields({
                    name: '💎 Premium Management (Permission: Premium Grant)',
                    value:
                        '• `.premium grant <guildId> <duration>` — Grant Server Premium\n' +
                        '• `.premium extend <guildId> <duration>` — Extend existing Premium\n' +
                        '• `.premium revoke <guildId>` — Revoke active Premium (preserves history)\n' +
                        '• `.premium list [page]` — List all active premium guilds\n' +
                        '• `.premium info <guildId>` / `.premium status <guildId>`',
                    inline: false
                });
            }

            if (canNoPrefix || isOwner) {
                embed.addFields({
                    name: '⚡ No-Prefix Operations (Permission: No-Prefix Manage)',
                    value:
                        '• `.noprefix global add <@User/ID> <7d|30d|90d|1y>` (Alias: `.np global add`)\n' +
                        '• `.noprefix global remove <@User/ID>` (Alias: `.np global remove`)\n' +
                        '• `.noprefix global info <@User/ID>` (Alias: `.np global info`)\n' +
                        '• `.noprefix global list` (Alias: `.np global list`)\n' +
                        '• `.noprefix trial setup [#channel]` / `.noprefix trial status` — 7-Day Trial\n' +
                        '• `.noprefix trial reset <@User/ID>` — (Bot Owner) Reset trial eligibility',
                    inline: false
                });
            }

            if (canTickets || isOwner) {
                embed.addFields({
                    name: '🎫 Ticket Management (Permission: Ticket Manage)',
                    value:
                        '• `.ticket setup` — Interactive configuration wizard\n' +
                        '• `.ticket config` — View current ticket configuration\n' +
                        '• `.ticket panel setup [#channel]` / `.ticket panel deploy` — Deploy panel\n' +
                        '• `.ticket panel preview` / `.ticket panel disable` — Preview or disable panel\n' +
                        '• `.ticket category list` / `.ticket category add/edit/remove` — Categories\n' +
                        '• `.ticket info <ticketId>` — View ticket details & log\n' +
                        '*Note: Claim, Close, Reopen, and User Management are handled via in-channel buttons.*',
                    inline: false
                });
            }

            if (canCustomer || isOwner) {
                embed.addFields({
                    name: '👥 Customer Support (Permission: Customer View)',
                    value:
                        '• `.customer info <@User/ID>` — Inspect customer profile & Discord identity\n' +
                        '• `.customer subscriptions <@User/ID>` — Customer subscription history\n' +
                        '• `.customer orders <@User/ID>` — Customer invoice & order history\n' +
                        '• `.customer premium <@User/ID>` — Customer premium servers & entitlements',
                    inline: false
                });
            }

            embed.addFields({
                name: '📊 Internal Diagnostics (Permission: Staff Member)',
                value: '• `.musicstatus` / `.botmusicstatus` — Inspect audio node latency, cache stats & player state',
                inline: false
            });

            if (can247 || isOwner) {
                embed.addFields({
                    name: '📻 24/7 Voice Management (Permission: 24/7 Voice Manage)',
                    value: '• `.premium 247 <guildId> <on|off|status>` — Remotely manage 24/7 voice status',
                    inline: false
                });
            }

            embed.setFooter({ text: 'Swarika • Staff Operations' });
        } else {
            // Staff Home Screen
            embed
                .setTitle('🛡️ Swarika Staff Help Centre')
                .setDescription(
                    `Operational commands and management tools available according to your assigned permissions.\n\n` +
                    `**Quick Start**\n` +
                    `• Select a category from the dropdown menu below\n` +
                    `• Use \`.shelp <command>\` for detailed command specifications\n\n` +
                    `**AUTHORIZED OPERATIONAL DOMAINS**\n` +
                    `${canPremium ? '💎 **Premium Management** — Grant, extend, revoke & inspect server subscriptions\n' : ''}` +
                    `${canNoPrefix ? '⚡ **No-Prefix Operations** — Grant, revoke & inspect global individual entitlements\n' : ''}` +
                    `${canTickets ? '🎫 **Ticket Configuration** — Manage categories, panels & settings\n' : ''}` +
                    `${canCustomer ? '📊 **Customer Support** — Inspect customer profiles, orders & subscriptions\n' : ''}` +
                    `🔧 **Diagnostics** — Real-time telemetry, cache hits & stream metrics\n` +
                    `${can247 ? '♾️ **24/7 Management** — Voice session persistence configuration\n' : ''}` +
                    `${isOwner ? '👑 **Owner Control** — Unrestricted system, process & staff administration\n' : ''}`
                )
                .addFields({
                    name: '🛡️ Staff Operations',
                    value: 'Authorized operational modules: ' + [
                        canPremium ? '💎 Premium' : null,
                        canNoPrefix ? '⚡ No-Prefix' : null,
                        canTickets ? '🎫 Tickets' : null,
                        canCustomer ? '📊 Customer' : null,
                        '🔧 Diagnostics',
                        can247 ? '♾️ 24/7' : null
                    ].filter(Boolean).join(' • '),
                    inline: false
                });

            if (isOwner) {
                embed.addFields({
                    name: '👑 Bot Owner',
                    value: 'Unrestricted system, process & staff administration',
                    inline: false
                });
            }

            embed.setFooter({ text: 'Swarika • Staff Operations' });
        }

        // Build Staff Dropdown Menu based strictly on actual permissions
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId('shelp_select')
            .setPlaceholder('Select a staff category...');

        selectMenu.addOptions(
            new StringSelectMenuOptionBuilder()
                .setLabel('Staff Home')
                .setValue('home')
                .setDescription('Overview of available operational modules')
                .setEmoji('🛡️')
                .setDefault(normCat === 'home'),
            new StringSelectMenuOptionBuilder()
                .setLabel('Configuration')
                .setValue('config')
                .setDescription('Autoplay, 24/7, DJ mode & branding settings')
                .setEmoji('⚙️')
                .setDefault(normCat === 'config')
        );

        if (canPremium) {
            selectMenu.addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel('Premium Management')
                    .setValue('premium')
                    .setDescription('Grant, extend, revoke & list server subscriptions')
                    .setEmoji('💎')
                    .setDefault(normCat === 'premium')
            );
        }
        if (canNoPrefix) {
            selectMenu.addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel('No-Prefix Management')
                    .setValue('noprefix')
                    .setDescription('Add, remove & list global no-prefix accounts')
                    .setEmoji('⚡')
                    .setDefault(normCat === 'noprefix')
            );
        }
        if (canTickets) {
            selectMenu.addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel('Ticket Configuration')
                    .setValue('tickets')
                    .setDescription('Panels, setup & category definitions')
                    .setEmoji('🎫')
                    .setDefault(normCat === 'tickets')
            );
        }
        if (canCustomer) {
            selectMenu.addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel('Customer Directory')
                    .setValue('customer')
                    .setDescription('Customer profile, subscription & order lookup')
                    .setEmoji('👤')
                    .setDefault(normCat === 'customer')
            );
        }
        selectMenu.addOptions(
            new StringSelectMenuOptionBuilder()
                .setLabel('Diagnostics')
                .setValue('diagnostics')
                .setDescription('Telemetry, node latency & audio stream state')
                .setEmoji('🔍')
                .setDefault(normCat === 'diagnostics')
        );
        if (can247) {
            selectMenu.addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel('24/7 Management')
                    .setValue('247')
                    .setDescription('Permanent voice session management')
                    .setEmoji('🎵')
                    .setDefault(normCat === '247')
            );
        }
        if (isOwner) {
            selectMenu.addOptions(
                new StringSelectMenuOptionBuilder()
                    .setLabel('Owner Control')
                    .setValue('owner')
                    .setDescription('Primary Bot Owner core administration')
                    .setEmoji('👑')
                    .setDefault(normCat === 'owner')
            );
        }

        const rowSelect = new ActionRowBuilder().addComponents(selectMenu);

        return { embeds: [embed], components: [rowSelect] };
    }

    /**
     * Centralized Public / Staff router.
     */
    generateHelp(options = {}) {
        const {
            client = null,
            userId = null,
            category = 'home',
            commandQuery = null,
            isStaffHelp = false,
            guildId = null,
            isOfficialGuild = false,
            userPermissions = [],
            isOwner = false
        } = options;

        const effectiveOwner = isOwner || (userId && AuthorizationManager.isBotOwner(userId, client));
        const effectivePerms = (userPermissions && userPermissions.length > 0)
            ? userPermissions
            : (userId ? AuthorizationManager.getEffectivePermissions(userId) : []);
        const hasStaffPerms = effectiveOwner || effectivePerms.length > 0;

        const normCat = category ? String(category).toLowerCase().trim() : null;

        // If explicitly requesting staff help, staff category, or owner category:
        if (isStaffHelp || normCat === 'staff' || normCat === 'owner') {
            const res = this.generateStaffHelp({ client, userId, category: normCat === 'owner' ? 'owner' : (normCat === 'staff' ? 'staff' : (normCat || 'home')), commandQuery });
            if (res.embeds?.[0]?.data && !res.embeds[0].data.fields) {
                res.embeds[0].data.fields = [];
            }
            return res;
        }

        // If in Official Guild and user is authorized staff/owner and on home screen:
        if (isOfficialGuild && hasStaffPerms && (!normCat || normCat === 'home')) {
            const res = this.generateStaffHelp({ client, userId, category: 'home', commandQuery });
            if (res.embeds?.[0]?.data && !res.embeds[0].data.fields) {
                res.embeds[0].data.fields = [];
            }
            return res;
        }

        // Otherwise return Public Help
        const res = this.generatePublicHelp({ client, category: normCat || 'home', commandQuery });
        if (res.embeds?.[0]?.data && !res.embeds[0].data.fields) {
            res.embeds[0].data.fields = [];
        }
        return res;
    }

    /**
     * Handles interactive button clicks on Help menus.
     * @param {import('discord.js').ButtonInteraction} interaction
     */
    async handleButtonInteraction(interaction) {
        if (!interaction.isButton()) return;
        const customId = interaction.customId;

        if (customId.startsWith('help_cat:')) {
            const category = customId.split(':')[1] || 'home';
            const payload = this.generatePublicHelp({
                client: interaction.client,
                category
            });
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(payload).catch(() => {});
            } else {
                await interaction.update(payload).catch(() => {});
            }
            return;
        }

        if (customId.startsWith('shelp_cat:')) {
            const category = customId.split(':')[1] || 'home';
            const payload = this.generateStaffHelp({
                client: interaction.client,
                userId: interaction.user.id,
                category
            });
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(payload).catch(() => {});
            } else {
                await interaction.update(payload).catch(() => {});
            }
            return;
        }
    }

    /**
     * Handles interactive dropdown category selections.
     * @param {import('discord.js').StringSelectMenuInteraction} interaction
     */
    async handleSelectMenuInteraction(interaction) {
        if (!interaction.isStringSelectMenu()) return;
        const customId = interaction.customId;
        const selectedValue = interaction.values?.[0] || 'home';

        if (customId === 'help_select') {
            const payload = this.generatePublicHelp({
                client: interaction.client,
                category: selectedValue
            });
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(payload).catch(() => {});
            } else {
                await interaction.update(payload).catch(() => {});
            }
            return;
        }

        if (customId === 'shelp_select') {
            const payload = this.generateStaffHelp({
                client: interaction.client,
                userId: interaction.user.id,
                category: selectedValue
            });
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply(payload).catch(() => {});
            } else {
                await interaction.update(payload).catch(() => {});
            }
            return;
        }
    }
}

module.exports = new HelpSystem();
