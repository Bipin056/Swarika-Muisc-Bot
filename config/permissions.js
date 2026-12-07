/**
 * Swarika™ — Granular Staff Permission Groups & Editable Presets
 */

const PERMISSION_GROUPS = {
    staff_view: { label: 'Staff View', description: 'View staff list & toggle own no-prefix' },
    np_manage: { label: 'No-Prefix Grants', description: 'Grant, revoke, and inspect global no-prefix access' },
    user_tools: { label: 'User Tools', description: 'Inspect user profiles and manage profile badges' },
    logs_view: { label: 'Logs & Health View', description: 'View YouTube/system status, logs, audits & dbstats' },
    player_tools: { label: 'Player Tools', description: 'Inspect music status, Lavalink nodes & force-stop players' },
    blacklist_manage: { label: 'Blacklist Manage', description: 'Add, remove, and list blacklisted users/guilds' },
    premium_manage: { label: 'Premium Manage', description: 'Grant, revoke, transfer, and manage premium & codes' },
    server_tools: { label: 'Server Tools', description: 'List servers, inspect guild info, players & leave guilds' },
    bot_control: { label: 'Bot Control', description: 'Restart Lavalink, reload, status, maintenance, prefix, toggle & cooldown' },
    owner_only: { label: 'Owner Only', description: 'Strictly reserved for Bot Owners in .env (not assignable)' }
};

const ASSIGNABLE_GROUPS = Object.keys(PERMISSION_GROUPS).filter(g => g !== 'owner_only');

// Editable presets — starting points; owner can grant/revoke individual commands or groups
const PERMISSION_PRESETS = {
    helper: {
        label: 'Helper',
        groups: ['staff_view', 'logs_view'],
        allow: ['musicstatus'],
        deny: []
    },
    moderator: {
        label: 'Moderator',
        groups: ['staff_view', 'logs_view', 'blacklist_manage'],
        allow: ['musicstatus', 'forcestop'],
        deny: []
    },
    manager: {
        label: 'Manager',
        groups: ['staff_view', 'logs_view', 'blacklist_manage', 'premium_manage'],
        allow: ['musicstatus', 'forcestop', 'guilds', 'guild'],
        deny: ['leaveguild']
    }
};

module.exports = {
    PERMISSION_GROUPS,
    ASSIGNABLE_GROUPS,
    PERMISSION_PRESETS
};
