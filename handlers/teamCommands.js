/**
 * Swarika™ — Unified Team (Staff & Owner) Command Registry & Executor
 * All team commands are PREFIX-ONLY (and NO-PREFIX for team members).
 * Every command uses Components V2 containers, safe error handling, and audit logging.
 */

const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits, ActivityType } = require('discord.js');
const access = require('../utils/access');
const botState = require('../utils/botState');
const npGrants = require('../utils/npGrants');
const ui = require('../ui/components');
const PremiumManager = require('../src/PremiumManager');
const LavalinkManager = require('../src/LavalinkManager');
const PlayerStateManager = require('../src/PlayerStateManager');
const Formatters = require('../src/designSystem/formatters');

const { PERMISSION_GROUPS, ASSIGNABLE_GROUPS, PERMISSION_PRESETS } = require('../config/permissions');

const { normalizeSubcommand } = require('./commandRegistry');

const pendingConfirmations = new Map(); // key -> { expiresAt, commandName, onConfirm }
const pendingStaffPanels = new Map();   // key `${ownerId}:${targetId}` -> { expiresAt, selectedGroups }

function cleanId(raw) {
    return String(raw || '').replace(/[<@!&#>]/g, '').trim();
}

function isValidSnowflake(id) {
    return /^\d{15,22}$/.test(id);
}

function formatDurationLeft(expiresAt) {
    if (!expiresAt) return 'Lifetime';
    const diff = expiresAt - Date.now();
    if (diff <= 0) return 'Expired';
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins}m`;
}

function formatPremiumExpiryDate(expiresAt) {
    if (!expiresAt) return 'Lifetime';
    const ts = Number(expiresAt);
    if (!Number.isFinite(ts) || ts <= 0) return 'Lifetime';
    return new Date(ts).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
    });
}

async function resolveGuildDisplayName(client, guildId) {
    const id = String(guildId || '').trim();
    if (!id) return 'Server Not Accessible';
    try {
        const cached = client?.guilds?.cache?.get(id);
        if (cached?.name) return cached.name;
        if (typeof client?.guilds?.fetch === 'function') {
            const fetched = await client.guilds.fetch(id).catch(() => null);
            if (fetched?.name) return fetched.name;
        }
    } catch (_) {}
    return 'Server Not Accessible';
}

async function buildActivePremiumListPayload({ client, guild, page = 1, actorId }) {
    const allItems = PremiumManager.listAllActivePremium();
    const perPage = 5;
    const totalPages = Math.max(1, Math.ceil(allItems.length / perPage));
    const currentPage = Math.max(1, Math.min(Number(page) || 1, totalPages));
    const start = (currentPage - 1) * perPage;
    const slice = allItems.slice(start, start + perPage);

    const blocks = [];
    for (let i = 0; i < slice.length; i++) {
        const item = slice[i];
        const num = String(start + i + 1).padStart(2, '0');
        let displayName;
        if (item.scope === 'server') {
            const resolved = await resolveGuildDisplayName(client, item.id);
            displayName = Formatters.escapeMarkdown(resolved, 60);
        } else {
            const cachedUser = client?.users?.cache?.get(item.id) || (typeof client?.users?.fetch === 'function' ? await client.users.fetch(item.id).catch(() => null) : null);
            displayName = Formatters.escapeMarkdown(cachedUser?.username || cachedUser?.tag || `User ${item.id}`, 60);
        }
        const idLabel = item.scope === 'server' ? 'Server ID' : 'User ID';
        const expiryText = formatPremiumExpiryDate(item.expiresAt);
        blocks.push(`**${num}. ${displayName}**\n🆔 ${idLabel}: \`${item.id}\`\n⏳ Expires: ${expiryText}`);
    }

    const container = ui.createContainer(ui.uiConfig.colors.primary);
    container.addTextDisplayComponents(ui.createHeader(ui.uiConfig.emojis.premium, 'Active Premium Subscriptions'));

    const bodyText = blocks.length > 0 ? blocks.join('\n\n') : 'No active premium subscriptions.';
    const thumb = ui.resolveThumbnail({ guild, client });
    const section = ui.createTrackSection(bodyText, thumb);
    if (typeof section.setThumbnailAccessory === 'function') {
        container.addSectionComponents(section);
    } else {
        container.addTextDisplayComponents(section);
    }

    container.addSeparatorComponents(ui.createSeparator());
    container.addTextDisplayComponents(new ui.TextDisplayBuilder().setContent(`📄 Page ${currentPage}/${totalPages} • ${allItems.length} Total`));

    if (totalPages > 1) {
        container.addActionRowComponents(ui.createButtonRow([
            new ui.ButtonBuilder()
                .setCustomId(`team_page:premium:${currentPage - 1}:${actorId}`)
                .setLabel('Prev')
                .setStyle(ui.ButtonStyle.Secondary)
                .setDisabled(currentPage <= 1),
            new ui.ButtonBuilder()
                .setCustomId(`team_page:premium:${currentPage + 1}:${actorId}`)
                .setLabel('Next')
                .setStyle(ui.ButtonStyle.Secondary)
                .setDisabled(currentPage >= totalPages)
        ]));
    }

    container.addSeparatorComponents(ui.createSeparator());
    container.addTextDisplayComponents(ui.createFooter());
    return ui.buildV2Payload(container);
}

function buildPaginatedContainer({ title, emoji, items, page = 1, kind, actorId, emptyText = 'No entries found.', thumbnailUrl = null }) {
    const perPage = 10;
    const totalPages = Math.max(1, Math.ceil(items.length / perPage));
    const currentPage = Math.max(1, Math.min(page, totalPages));
    const slice = items.slice((currentPage - 1) * perPage, currentPage * perPage);

    const bodyLines = slice.length === 0
        ? [emptyText]
        : slice.map((line, idx) => `\`${String((currentPage - 1) * perPage + idx + 1).padStart(2, '0')}\` » ${line}`);

    const container = ui.createContainer(ui.uiConfig.colors.primary);
    container.addTextDisplayComponents(ui.createHeader(emoji, title));
    const body = `${ui.createBlockquoteList(bodyLines)}\n\n-# Page \`${currentPage}/${totalPages}\` • \`${items.length}\` total`;
    const section = ui.createTrackSection(body, thumbnailUrl);
    if (typeof section.setThumbnailAccessory === 'function') {
        container.addSectionComponents(section);
    } else {
        container.addTextDisplayComponents(section);
    }

    if (totalPages > 1) {
        container.addActionRowComponents(ui.createButtonRow([
            new ui.ButtonBuilder()
                .setCustomId(`team_page:${kind}:${currentPage - 1}:${actorId}`)
                .setLabel('Prev')
                .setStyle(ui.ButtonStyle.Secondary)
                .setDisabled(currentPage <= 1),
            new ui.ButtonBuilder()
                .setCustomId(`team_page:${kind}:${currentPage + 1}:${actorId}`)
                .setLabel('Next')
                .setStyle(ui.ButtonStyle.Secondary)
                .setDisabled(currentPage >= totalPages)
        ]));
    }
    container.addSeparatorComponents(ui.createSeparator());
    container.addTextDisplayComponents(ui.createFooter());
    return ui.buildV2Payload(container);
}

function buildNpGrantCard({ target, actorId, record, durationLabel = 'Lifetime', extended = false }) {
    const avatarUrl = typeof target?.displayAvatarURL === 'function' ? target.displayAvatarURL({ size: 256 }) : null;
    const ts = record?.expiresAt ? Math.floor(record.expiresAt / 1000) : null;
    const expiresLine = ts ? `<t:${ts}:F> • <t:${ts}:R>` : 'Never';
    const title = extended ? 'No-Prefix Extended' : 'No-Prefix Granted';

    const container = ui.createContainer(ui.uiConfig.colors.success);
    const body = [
        `## ⚡ | ${title}`,
        '',
        `> ✅ » **User:** <@${target.id}>  \`${target.id}\``,
        `> ⚡ » **Scope:** Global (all servers)`,
        `> ⏱️ » **Duration:** \`${durationLabel}\``,
        `> 📅 » **Expires:** ${expiresLine}`,
        `> 🛡️ » **Granted by:** <@${actorId}>`,
        '',
        '-# Applies instantly. Works for public commands only.'
    ].join('\n');

    const section = ui.createTrackSection(body, avatarUrl);
    if (typeof section.setThumbnailAccessory === 'function') {
        container.addSectionComponents(section);
    } else {
        container.addTextDisplayComponents(section);
    }

    container.addSeparatorComponents(ui.createSeparator());
    container.addActionRowComponents(new ui.ActionRowBuilder().addComponents(
        new ui.ButtonBuilder().setCustomId(`np_action:revoke:${actorId}:${target.id}`).setLabel('Revoke').setStyle(ui.ButtonStyle.Danger),
        new ui.ButtonBuilder().setCustomId(`np_action:status:${actorId}:${target.id}`).setLabel('View Status').setStyle(ui.ButtonStyle.Secondary),
        new ui.ButtonBuilder().setCustomId(`np_action:extend:${actorId}:${target.id}`).setLabel('Extend (+7d)').setStyle(ui.ButtonStyle.Primary)
    ));
    container.addSeparatorComponents(ui.createSeparator());
    container.addTextDisplayComponents(new ui.TextDisplayBuilder().setContent(`-# Staff Panel · Powered By ${ui.uiConfig.brandName}`));
    return ui.buildV2Payload(container);
}

function createConfirmationPayload({ title, message, action, actorId, targetId = 'none', commandName = null, onConfirm }) {
    const token = `${action}:${actorId}:${targetId}`;
    pendingConfirmations.set(token, {
        expiresAt: Date.now() + 30000,
        commandName: commandName || action,
        onConfirm
    });
    const timer = setTimeout(() => pendingConfirmations.delete(token), 31000);
    if (timer.unref) timer.unref();

    return ui.createStatusContainerPayload({
        state: 'warning',
        title,
        message: `${message}\n\n-# This confirmation expires in \`30s\`.`,
        buttons: [
            new ui.ButtonBuilder().setCustomId(`team_confirm:${token}`).setLabel('Confirm').setStyle(ui.ButtonStyle.Danger),
            new ui.ButtonBuilder().setCustomId(`team_cancel:${actorId}`).setLabel('Cancel').setStyle(ui.ButtonStyle.Secondary)
        ]
    });
}

async function resolveUserSafely(client, rawId) {
    const id = cleanId(rawId);
    if (!isValidSnowflake(id)) return null;
    try {
        return client?.users?.cache?.get(id) || (await client?.users?.fetch?.(id).catch(() => null)) || { id, bot: false };
    } catch (_) {
        return { id, bot: false };
    }
}

// ============================================================================
// TEAM COMMAND DEFINITIONS
// ============================================================================

const TEAM_COMMANDS = [
    // 1. STAFF
    {
        name: 'staff',
        aliases: [],
        module: 'staff',
        group: 'staff_view',
        risk: 'low',
        ownerOnly: false, // add/remove enforce ownerOnly internally; list is staff_view
        description: 'Manage bot staff members (add/remove Owner only; list Staff+)',
        usage: '.staff <add|remove|list> [@user|ID] [preset]',
        example: '.staff list',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const sub = normalizeSubcommand(tokens[0] || 'list');

            if (sub === 'add') {
                if (!access.isOwner(member.id)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can add staff.' }));
                }
                if (!tokens[1]) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.staff add <@user|ID> [helper|moderator|manager]`' }));
                }
                const target = await resolveUserSafely(client, tokens[1]);
                if (!target) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Invalid User', message: 'Provide a valid Discord user mention or ID.' }));
                }
                if (target.bot) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Cannot Add Bot', message: 'Bots cannot be added to the Staff team.' }));
                }
                const presetArg = (tokens[2] || 'helper').toLowerCase();
                const res = access.addStaff(target.id, member.id, presetArg);
                if (!res.ok) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', emoji: '🛡️', title: 'Cannot Add Staff', message: res.message }));
                }
                const AuthorizationManager = require('../src/AuthorizationManager');
                const screens = require('../ui/screens');
                if (!AuthorizationManager.isBotOwner(target.id, client)) {
                    AuthorizationManager.addStaff(target.id, null, member.id);
                }
                return message.reply(screens.createStaffPermissionsPayload({
                    targetId: target.id,
                    targetTag: target.username || target.tag || null,
                    avatarUrl: target.displayAvatarURL?.({ size: 128 }) || null,
                    permissions: AuthorizationManager.getEffectivePermissions(target.id),
                    allPermissions: AuthorizationManager.permissionsList || [],
                    preset: res.preset || presetArg,
                    guild: message.guild,
                    client
                }));
            }

            if (sub === 'remove' || sub === 'rm') {
                if (!access.isOwner(member.id)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can remove staff.' }));
                }
                if (!tokens[1]) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.staff remove <@user|ID>`' }));
                }
                const id = cleanId(tokens[1]);
                if (!isValidSnowflake(id)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Invalid User', message: 'Provide a valid Discord user mention or ID.' }));
                }
                const res = access.removeStaff(id, member.id);
                if (res.ok) {
                    const AuthorizationManager = require('../src/AuthorizationManager');
                    if (!AuthorizationManager.isBotOwner(id, client)) {
                        AuthorizationManager.removeStaff(id, member.id);
                    }
                }
                return message.reply(ui.createStatusContainerPayload({
                    state: res.ok ? 'success' : 'warning',
                    emoji: '🛡️',
                    title: res.ok ? 'Staff Removed' : 'Cannot Remove Staff',
                    message: res.ok ? `Removed <@${id}> (\`${id}\`) from Staff.` : res.message
                }));
            }

            if (sub === 'preset') {
                if (!access.isOwner(member.id)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can change staff presets.' }));
                }
                const id = cleanId(tokens[1] || '');
                const presetArg = (tokens[2] || '').toLowerCase();
                if (!isValidSnowflake(id) || !presetArg) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.staff preset <@user|ID> <helper|moderator|manager>`' }));
                }
                const res = access.setPreset(id, presetArg, member.id);
                return message.reply(ui.createStatusContainerPayload({
                    state: res.ok ? 'success' : 'warning',
                    emoji: '🛡️',
                    title: res.ok ? 'Staff Preset Updated' : 'Cannot Update Preset',
                    message: res.ok ? `Updated <@${id}> preset to \`${presetArg}\`.` : res.message
                }));
            }

            if (sub === 'perm' || sub === 'perms' || sub === 'permission') {
                if (!access.isOwner(member.id)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can manage staff permissions.' }));
                }
                const AuthorizationManager = require('../src/AuthorizationManager');
                const screens = require('../ui/screens');
                const firstArg = tokens[1]?.toLowerCase();
                if (firstArg && !['add', 'remove', 'rm'].includes(firstArg)) {
                    const id = cleanId(tokens[1]);
                    if (!isValidSnowflake(id)) {
                        return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Invalid User', message: 'Usage: `.staff perm <@user|ID>` or `.staff perm <add|remove> <@user|ID> <PERMISSION>`' }));
                    }
                    if (!access.isTeam(id)) access.addStaff(id, member.id, 'helper');
                    if (!AuthorizationManager.isBotOwner(id, client) && !AuthorizationManager.getStaffInfo(id)) {
                        AuthorizationManager.addStaff(id, null, member.id);
                    }
                    const targetUser = await resolveUserSafely(client, id);
                    const rec = access.getStaffPermissions(id);
                    return message.reply(screens.createStaffPermissionsPayload({
                        targetId: id,
                        targetTag: targetUser?.username || targetUser?.tag || null,
                        avatarUrl: targetUser?.displayAvatarURL?.({ size: 128 }) || null,
                        permissions: AuthorizationManager.getEffectivePermissions(id),
                        allPermissions: AuthorizationManager.permissionsList || [],
                        preset: rec?.preset || 'helper',
                        guild: message.guild,
                        client
                    }));
                }

                const permAction = firstArg;
                const id = cleanId(tokens[2] || '');
                const perm = tokens[3]?.toUpperCase();
                if (!permAction || !isValidSnowflake(id) || !perm || !['add', 'remove', 'rm'].includes(permAction)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.staff perm <@user|ID>` or `.staff perm <add|remove> <@user|ID> <PERMISSION>`' }));
                }
                const res = permAction === 'add'
                    ? AuthorizationManager.grantPermission(id, perm, member.id)
                    : AuthorizationManager.revokePermission(id, perm, member.id);
                return message.reply(ui.createStatusContainerPayload({
                    state: res.success ? 'success' : 'warning',
                    emoji: '🛡️',
                    title: res.success ? (permAction === 'add' ? 'Permission Granted' : 'Permission Revoked') : 'Permission Error',
                    message: res.success
                        ? `${permAction === 'add' ? 'Granted' : 'Revoked'} \`${perm}\` ${permAction === 'add' ? 'to' : 'from'} <@${id}>.\n**Current:** ${(res.permissions || []).map(p => `\`${p}\``).join(', ') || 'None'}`
                        : (res.error || 'Failed to update permission.')
                }));
            }

            if (sub === 'list') {
                const page = parseInt(tokens[1] || '1', 10) || 1;
                const list = access.listStaff().map(s => `<@${s.userId}> (\`${s.userId}\`) • Added by <@${s.addedBy}> on \`${new Date(s.addedAt).toISOString().slice(0, 10)}\``);
                return message.reply(buildPaginatedContainer({
                    title: 'Bot Staff Directory',
                    emoji: '🛡️',
                    items: list,
                    page,
                    kind: 'staff',
                    actorId: member.id,
                    emptyText: 'No staff members configured.',
                    thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
                }));
            }

            return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.staff <add|remove|list> [@user|ID]`' }));
        }
    },
    {
        name: 'noprefix',
        aliases: ['np_toggle'],
        module: 'staff',
        group: 'staff_view',
        risk: 'low',
        ownerOnly: false,
        description: 'Toggle your personal team no-prefix mode on/off',
        usage: '.noprefix [on|off]',
        example: '.noprefix off',
        async execute(message, rawArgs, _client, member) {
            const sub = (rawArgs || '').trim().toLowerCase();
            if (!sub) {
                const current = access.isNoPrefixEnabled(member.id);
                return message.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    title: 'No-Prefix Status',
                    message: `Your personal no-prefix mode is currently **${current ? 'Enabled' : 'Disabled'}** (\`${current ? 'on' : 'off'}\`).`
                }));
            }
            if (sub !== 'on' && sub !== 'off') {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.noprefix [on|off]`' }));
            }
            const enabled = access.setNoPrefixEnabled(member.id, sub === 'on');
            return message.reply(ui.createStatusContainerPayload({
                state: 'success',
                title: 'No-Prefix Updated',
                message: `Personal no-prefix mode is now **${enabled ? 'Enabled' : 'Disabled'}** (\`${enabled ? 'on' : 'off'}\`).`
            }));
        }
    },

    // 2. PREMIUM MANAGER
    {
        name: 'premium',
        aliases: ['prem'],
        module: 'premium_mgr',
        group: 'premium_manage',
        risk: 'high',
        ownerOnly: false,
        description: 'Manage server & user premium subscriptions (add/remove/status/list)',
        usage: '.premium <add|remove|status|list> [server|user] [id] [duration]',
        example: '.premium add server 123456789012345678 30d',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const rawSub = (tokens[0] || '').toLowerCase();
            const normSub = normalizeSubcommand(rawSub);
            const sub = normSub === 'check' ? 'status' : normSub;

            if (!sub || !['add', 'remove', 'status', 'info', 'list', 'transfer', 'stats', 'code'].includes(sub)) {
                return message.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Premium Manager Usage',
                    message: '`.premium add [server|user] <id> [30m|12h|30d|6mo|1y|lifetime]`\n`.premium remove [server|user] <id>`\n`.premium status [server|user] <id>`\n`.premium list [page]`\n`.premium transfer <fromGuildId> <toGuildId>`\n`.premium stats`\n`.premium code <create|list|revoke> ...`'
                }));
            }

            if (sub === 'stats') {
                const s = PremiumManager.getPremiumStats();
                return message.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.premium,
                    title: 'Premium Statistics',
                    message: ui.createBlockquoteList([
                        `**Servers:** Active \`${s.activeServers}\` • Expiring ≤7d \`${s.expiring7dServers}\` • Expired \`${s.expiredServers}\``,
                        `**Users:** Active \`${s.activeUsers}\` • Expiring ≤7d \`${s.expiring7dUsers}\` • Expired \`${s.expiredUsers}\``
                    ])
                }));
            }

            if (sub === 'transfer') {
                const fromId = cleanId(tokens[1]);
                const toId = cleanId(tokens[2]);
                if (!isValidSnowflake(fromId) || !isValidSnowflake(toId)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.premium transfer <fromGuildId> <toGuildId>`' }));
                }
                const toName = client?.guilds?.cache?.get(toId)?.name || toId;
                const res = PremiumManager.transferGuildPremium(fromId, toId, toName, member.id);
                return message.reply(ui.createStatusContainerPayload({
                    state: res.ok ? 'success' : 'warning',
                    emoji: ui.uiConfig.emojis.premium,
                    title: res.ok ? 'Premium Transferred' : 'Transfer Failed',
                    message: res.ok ? `Transferred server premium from \`${fromId}\` → \`${toId}\` (**${toName}**).` : res.message
                }));
            }

            if (sub === 'code') {
                const codeAction = (tokens[1] || '').toLowerCase();
                if (codeAction === 'create') {
                    const dur = tokens[2] || '30d';
                    const uses = tokens[3] || '1';
                    const res = PremiumManager.createCode(dur, uses, member.id);
                    return message.reply(ui.createStatusContainerPayload({
                        state: res.ok ? 'success' : 'warning',
                        emoji: ui.uiConfig.emojis.premium,
                        title: res.ok ? 'Redeem Code Created' : 'Code Creation Failed',
                        message: res.ok
                            ? `**Code:** \`${res.code}\` (ID: \`${res.id}\`)\n**Duration:** \`${res.duration}\` • **Max Uses:** \`${res.maxUses}\`\n-# Users can activate it with \`.redeem ${res.code}\`.`
                            : res.message
                    }));
                }
                if (codeAction === 'list') {
                    const codes = PremiumManager.listCodes();
                    const lines = codes.slice(0, 15).map(c =>
                        `\`${c.id}\` • \`${c.duration}\` • Uses: \`${c.uses}/${c.maxUses}\` • ${c.revoked ? '❌ Revoked' : '🟢 Active'}`
                    );
                    return message.reply(ui.createStatusContainerPayload({
                        state: 'info',
                        emoji: ui.uiConfig.emojis.premium,
                        title: `Premium Redeem Codes (${codes.length})`,
                        message: lines.length ? ui.createBlockquoteList(lines) : 'No redeem codes created.'
                    }));
                }
                if (codeAction === 'revoke') {
                    if (!tokens[2]) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.premium code revoke <code|id>`' }));
                    const res = PremiumManager.revokeCode(tokens[2]);
                    return message.reply(ui.createStatusContainerPayload({
                        state: res.ok ? 'success' : 'warning',
                        title: res.ok ? 'Code Revoked' : 'Not Found',
                        message: res.ok ? `Revoked redeem code \`${res.id}\`.` : res.message
                    }));
                }
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.premium code <create|list|revoke> [duration] [uses]`' }));
            }

            if (sub === 'list') {
                const page = parseInt(tokens[1] || '1', 10) || 1;
                const payload = await buildActivePremiumListPayload({
                    client,
                    guild: message.guild,
                    page,
                    actorId: member.id
                });
                return message.reply(payload);
            }

            let scope = null;
            let rawTarget = tokens[1];
            let durationArg = tokens[2];
            let detectedNote = '';

            if (rawTarget && ['server', 'guild', 'user'].includes(rawTarget.toLowerCase())) {
                scope = rawTarget.toLowerCase() === 'user' ? 'user' : 'server';
                rawTarget = tokens[2];
                durationArg = tokens[3];
            }

            const targetId = cleanId(rawTarget);
            if (!isValidSnowflake(targetId)) {
                return message.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Invalid Target ID',
                    message: 'Usage: `.premium <add|remove|status> [server|user] <id> [duration]`'
                }));
            }

            if (!scope) {
                const isKnownGuild = Boolean(
                    client?.guilds?.cache?.has(targetId) ||
                    PremiumManager.guilds.has(targetId) ||
                    (typeof client?.guilds?.fetch === 'function' && await client.guilds.fetch(targetId).catch(() => null))
                );
                scope = isKnownGuild ? 'server' : 'user';
                detectedNote = `\n-# Auto-detected scope: \`${scope}\``;
            }

            if (sub === 'add' || sub === 'give' || sub === 'grant') {
                const dur = durationArg || '30d';
                if (scope === 'server') {
                    const parsed = PremiumManager.parseDurationExtended(dur);
                    if (!parsed) {
                        return message.reply(ui.createStatusContainerPayload({
                            state: 'warning',
                            title: 'Invalid Duration',
                            message: 'Valid durations: `30m`, `12h`, `1d`, `7d`, `14d`, `30d`, `90d`, `365d`, `6mo`, `1y`, or `lifetime`.'
                        }));
                    }
                    const resolvedName = await resolveGuildDisplayName(client, targetId);
                    const storedGuildName = resolvedName !== 'Server Not Accessible' ? resolvedName : '';
                    return message.reply(createConfirmationPayload({
                        title: 'Confirm Server Premium Grant',
                        message: `Grant/extend **Server Premium** for **${Formatters.escapeMarkdown(resolvedName, 60)}** (\`${targetId}\`) • Duration: \`${parsed.isLifetime ? 'Lifetime' : parsed.label}\`?${detectedNote}`,
                        action: 'premium_add',
                        actorId: member.id,
                        targetId,
                        commandName: 'premium',
                        onConfirm: async () => {
                            const existing = PremiumManager.isPremiumGuild(targetId);
                            const res = existing
                                ? PremiumManager.extendPremium(targetId, parsed.isLifetime ? 'permanent' : parsed.label, member.id)
                                : PremiumManager.addPremium(targetId, {
                                    duration: parsed.isLifetime ? null : parsed.label,
                                    grantedBy: member.id,
                                    guildName: storedGuildName
                                });
                            const expTs = res?.record?.expiresAt;
                            const expText = expTs ? `${formatPremiumExpiryDate(expTs)} (<t:${Math.floor(expTs / 1000)}:R>)` : '`Lifetime`';
                            return `${existing ? 'Extended' : 'Granted'} Server Premium for **${Formatters.escapeMarkdown(resolvedName, 60)}** (\`${targetId}\`) • Expires: ${expText}`;
                        }
                    }));
                } else {
                    const parsed = PremiumManager.parseDurationExtended(dur);
                    if (!parsed) {
                        return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Invalid Duration', message: 'Valid durations: `30m`, `12h`, `1d`, `7d`, `14d`, `30d`, `90d`, `365d`, `6mo`, `1y`, or `lifetime`.' }));
                    }
                    return message.reply(createConfirmationPayload({
                        title: 'Confirm User Premium Grant',
                        message: `Grant/extend **User Premium** for <@${targetId}> (\`${targetId}\`) • Duration: \`${parsed.isLifetime ? 'Lifetime' : parsed.label}\`?${detectedNote}`,
                        action: 'premium_add_user',
                        actorId: member.id,
                        targetId,
                        commandName: 'premium',
                        onConfirm: async () => {
                            const res = PremiumManager.grantUserPremium(targetId, dur, member.id);
                            const expTs = res.record?.expiresAt;
                            const expText = expTs ? `${formatPremiumExpiryDate(expTs)} (<t:${Math.floor(expTs / 1000)}:R>)` : '`Lifetime`';
                            return `${res.extended ? 'Extended' : 'Granted'} User Premium for <@${targetId}> (\`${targetId}\`) • Expires: ${expText}`;
                        }
                    }));
                }
            }

            if (sub === 'remove' || sub === 'revoke') {
                if (scope === 'server') {
                    const res = PremiumManager.removePremium(targetId, member.id);
                    return message.reply(ui.createStatusContainerPayload({
                        state: res?.success ? 'success' : 'warning',
                        title: res?.success ? 'Server Premium Revoked' : 'Not Active',
                        message: `${res?.message || `Revoked premium for server \`${targetId}\`.`}${detectedNote}`
                    }));
                } else {
                    const res = PremiumManager.revokeUserPremium(targetId);
                    return message.reply(ui.createStatusContainerPayload({
                        state: res.ok ? 'success' : 'warning',
                        title: res.ok ? 'User Premium Revoked' : 'Not Active',
                        message: `${res.ok ? `Revoked premium for <@${targetId}>.` : res.message}${detectedNote}`
                    }));
                }
            }

            // status / check
            if (scope === 'server') {
                const active = PremiumManager.isPremiumGuild(targetId);
                const rec = PremiumManager.getGuildRecord(targetId);
                const resolvedName = await resolveGuildDisplayName(client, targetId);
                const expDisplay = !active
                    ? '`Inactive / Expired`'
                    : (rec?.expiresAt ? `${formatPremiumExpiryDate(rec.expiresAt)} (<t:${Math.floor(rec.expiresAt / 1000)}:R>)` : '`Lifetime`');
                return message.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.premium,
                    title: 'Server Premium Status',
                    message: [
                        `**Server:** ${Formatters.escapeMarkdown(resolvedName, 60)} (\`${targetId}\`)`,
                        `**Status:** ${active ? '✅ Active' : '⚪ Inactive'}`,
                        `**Expires:** ${expDisplay}`,
                        `**Granted by:** ${rec?.grantedBy ? `<@${rec.grantedBy}>` : '`N/A`'}${detectedNote}`
                    ].join('\n')
                }));
            } else {
                const active = PremiumManager.isPremiumUser(targetId);
                const rec = PremiumManager.getUserRecord(targetId);
                const expDisplay = !active
                    ? '`Inactive / Expired`'
                    : (rec?.expiresAt ? `${formatPremiumExpiryDate(rec.expiresAt)} (<t:${Math.floor(rec.expiresAt / 1000)}:R>)` : '`Lifetime`');
                return message.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: ui.uiConfig.emojis.premium,
                    title: 'User Premium Status',
                    message: [
                        `**User:** <@${targetId}> (\`${targetId}\`) • **Status:** ${active ? '✅ Active' : '⚪ Inactive'}`,
                        `**Expires:** ${expDisplay}`,
                        `**Granted by:** ${rec?.grantedBy ? `<@${rec.grantedBy}>` : '`N/A`'}${detectedNote}`
                    ].join('\n')
                }));
            }
        }
    },

    // 3. BLACKLIST
    {
        name: 'blacklist',
        aliases: ['bl'],
        module: 'blacklist',
        group: 'blacklist_manage',
        risk: 'high',
        ownerOnly: false,
        description: 'Blacklist or unblacklist users and servers',
        usage: '.blacklist <add|remove|list> <id> [reason]',
        example: '.blacklist list',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const sub = normalizeSubcommand(tokens[0] || 'list');

            if (sub === 'list') {
                const page = parseInt(tokens[1] || '1', 10) || 1;
                const items = botState.listBlacklist().map(b =>
                    `[${b.type.toUpperCase()}] \`${b.id}\` • ${Formatters.escapeMarkdown(b.reason, 50)} • By <@${b.addedBy}> (\`${new Date(b.addedAt).toISOString().slice(0, 10)}\`)`
                );
                return message.reply(buildPaginatedContainer({
                    title: 'Blacklist Directory',
                    emoji: '⛔',
                    items,
                    page,
                    kind: 'blacklist',
                    actorId: member.id,
                    emptyText: 'No users or servers are blacklisted.',
                    thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
                }));
            }

            const targetId = cleanId(tokens[1]);
            if (!isValidSnowflake(targetId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.blacklist <add|remove|list> <id> [reason]`' }));
            }

            if (sub === 'add') {
                if (access.isOwner(targetId) || access.isStaff(targetId) || targetId === client?.user?.id) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Protected Target', message: 'Cannot blacklist a Bot Owner, Staff member, or the bot itself.' }));
                }
                const inGuild = client?.guilds?.cache?.get(targetId);
                const type = inGuild ? 'server' : 'user';
                const reason = tokens.slice(2).join(' ') || 'No reason provided';
                return message.reply(createConfirmationPayload({
                    title: 'Confirm Blacklist',
                    message: `Blacklist ${type} \`${targetId}\`${inGuild ? ` (**${inGuild.name}**, bot will leave)` : ''}?\n**Reason:** ${Formatters.escapeMarkdown(reason, 120)}`,
                    action: 'blacklist_add',
                    actorId: member.id,
                    targetId,
                    commandName: 'blacklist',
                    onConfirm: async () => {
                        botState.addBlacklist(type, targetId, reason, member.id);
                        if (inGuild) await inGuild.leave().catch(() => {});
                        return `Blacklisted ${type} \`${targetId}\`${inGuild ? ` and left **${inGuild.name}**` : ''}.`;
                    }
                }));
            }

            if (sub === 'remove' || sub === 'rm') {
                const ok = botState.removeBlacklist(targetId);
                return message.reply(ui.createStatusContainerPayload({
                    state: ok ? 'success' : 'warning',
                    emoji: '⛔',
                    title: ok ? 'Removed from Blacklist' : 'Not Blacklisted',
                    message: ok ? `Removed \`${targetId}\` from the blacklist.` : `\`${targetId}\` is not blacklisted.`
                }));
            }

            return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.blacklist <add|remove|list> <id> [reason]`' }));
        }
    },

    // 4. SERVER TOOLS
    {
        name: 'guilds',
        aliases: [],
        module: 'server_tools',
        group: 'server_tools',
        risk: 'low',
        ownerOnly: false,
        description: 'List all connected servers (paginated)',
        usage: '.guilds list [page]',
        example: '.guilds list',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const page = parseInt(tokens[tokens[0] === 'list' ? 1 : 0] || '1', 10) || 1;
            const guilds = Array.from(client?.guilds?.cache?.values() || []).map(g =>
                `**${Formatters.escapeMarkdown(g.name, 40)}** (\`${g.id}\`) • \`${g.memberCount || 0}\` members • ${PremiumManager.isPremiumGuild(g.id) ? '💎' : 'Free'} • Owner: \`${g.ownerId}\``
            );
            return message.reply(buildPaginatedContainer({
                title: 'Connected Servers',
                emoji: '🌐',
                items: guilds,
                page,
                kind: 'guilds',
                actorId: member.id,
                emptyText: 'Bot is not in any servers.',
                thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
            }));
        }
    },
    {
        name: 'guild',
        aliases: [],
        module: 'server_tools',
        group: 'server_tools',
        risk: 'low',
        ownerOnly: false,
        description: 'Inspect detailed information about a guild',
        usage: '.guild info <guildId>',
        example: '.guild info 200000000000000001',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const sub = (tokens[0] || '').toLowerCase();

            if (sub === 'premium') {
                const targetId = cleanId(tokens[1]);
                const state = (tokens[2] || '').toLowerCase();
                if (!isValidSnowflake(targetId) || !['on', 'off'].includes(state)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.guild premium <guildId> <on|off>`' }));
                }
                const gName = client?.guilds?.cache?.get(targetId)?.name || targetId;
                if (state === 'on') {
                    PremiumManager.addPremium(targetId, gName, '30d', member.id);
                    return message.reply(ui.createStatusContainerPayload({ state: 'success', emoji: ui.uiConfig.emojis.premium, title: 'Guild Premium Enabled', message: `Enabled 30d premium for \`${targetId}\` (**${gName}**).` }));
                } else {
                    PremiumManager.removePremium(targetId, member.id);
                    return message.reply(ui.createStatusContainerPayload({ state: 'success', emoji: ui.uiConfig.emojis.premium, title: 'Guild Premium Disabled', message: `Disabled premium for \`${targetId}\` (**${gName}**).` }));
                }
            }

            if (sub === 'blacklist') {
                const targetId = cleanId(tokens[1]);
                if (!isValidSnowflake(targetId)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.guild blacklist <guildId> [reason]`' }));
                }
                const g = client?.guilds?.cache?.get(targetId);
                const reason = tokens.slice(2).join(' ') || 'Blacklisted by staff';
                return message.reply(createConfirmationPayload({
                    title: 'Confirm Guild Blacklist & Leave',
                    message: `Blacklist server \`${targetId}\`${g ? ` (**${g.name}**)` : ''} and leave immediately?\n**Reason:** ${Formatters.escapeMarkdown(reason, 120)}`,
                    action: 'guild_blacklist',
                    actorId: member.id,
                    targetId,
                    commandName: 'guild',
                    onConfirm: async () => {
                        botState.addBlacklist('server', targetId, reason, member.id);
                        if (g) await g.leave().catch(() => {});
                        return `Blacklisted server \`${targetId}\`${g ? ` and left **${g.name}**` : ''}.`;
                    }
                }));
            }

            const targetId = cleanId(sub === 'info' ? tokens[1] : tokens[0]);
            if (!isValidSnowflake(targetId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.guild info <guildId>`' }));
            }
            const g = client?.guilds?.cache?.get(targetId);
            if (!g) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Guild Not Found', message: `Bot is not in server \`${targetId}\`.` }));
            }
            const hasPlayer = Boolean(client?.players?.get(targetId));
            const isPrem = PremiumManager.isPremiumGuild(targetId);
            const isBl = botState.isBlacklistedGuild(targetId);
            return message.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: '🌐',
                title: `Guild Info — ${g.name}`,
                thumbnailUrl: typeof g.iconURL === 'function' ? g.iconURL({ extension: 'png', size: 256 }) : null,
                message: [
                    `**ID:** \`${g.id}\` • **Owner:** <@${g.ownerId}> (\`${g.ownerId}\`)`,
                    `**Members:** \`${g.memberCount || 0}\` • **Locale:** \`${g.preferredLocale || 'en-US'}\` • **Boost Tier:** \`${g.premiumTier ?? 0}\``,
                    `**Created:** <t:${Math.floor((g.createdTimestamp || Date.now()) / 1000)}:D>`,
                    `**Active Player:** \`${hasPlayer ? 'Yes' : 'No'}\` • **Premium:** \`${isPrem ? 'Yes' : 'No'}\` • **Blacklisted:** \`${isBl ? 'Yes' : 'No'}\``
                ].join('\n')
            }));
        }
    },
    {
        name: 'leaveguild',
        aliases: [],
        module: 'server_tools',
        group: 'server_tools',
        risk: 'high',
        ownerOnly: false,
        description: 'Leave a guild (with confirmation, cleans up player & VC status)',
        usage: '.leaveguild <guildId>',
        example: '.leaveguild 123456789012345678',
        async execute(message, rawArgs, client, member) {
            const targetId = cleanId((rawArgs || '').trim().split(/\s+/)[0]);
            if (!isValidSnowflake(targetId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.leaveguild <guildId>`' }));
            }
            const g = client?.guilds?.cache?.get(targetId);
            if (!g) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Guild Not Found', message: `Bot is not in server \`${targetId}\`.` }));
            }
            return message.reply(createConfirmationPayload({
                title: 'Confirm Leave Guild',
                message: `Are you sure you want the bot to leave **${Formatters.escapeMarkdown(g.name, 60)}** (\`${targetId}\`)?`,
                action: 'leaveguild',
                actorId: member.id,
                targetId,
                onConfirm: async () => {
                    const player = client.players?.get(targetId);
                    if (player) {
                        const vcStatus = require('../utils/vcStatus');
                        await vcStatus.clearVcStatus(targetId, client, player.voiceChannel?.id).catch(() => {});
                        player.cleanup();
                        client.players.delete(targetId);
                    }
                    await g.leave();
                    return `Left **${Formatters.escapeMarkdown(g.name, 60)}** (\`${targetId}\`) and cleaned up resources.`;
                }
            }));
        }
    },

    // 5. PLAYER TOOLS
    {
        name: 'musicstatus',
        aliases: ['botmusicstatus'],
        module: 'player_tools',
        group: 'player_tools',
        risk: 'low',
        ownerOnly: false,
        description: 'Paginated list of all active voice players',
        usage: '.musicstatus [page]',
        example: '.musicstatus',
        async execute(message, rawArgs, client, member) {
            const page = parseInt((rawArgs || '').trim().split(/\s+/)[0] || '1', 10) || 1;
            const VoiceStateManager = require('../src/VoiceStateManager');
            const items = Array.from(client?.players?.entries() || []).map(([gId, p]) => {
                const posSec = Math.floor((p.lavalinkPlayer?.position || p.lastPlaybackPosition || 0) / 1000);
                const listeners = p.voiceChannel ? VoiceStateManager.getHumanListenerCount(p.guild, p.voiceChannel.id, p.voiceChannel) : 0;
                const trackName = Formatters.cleanTitle(p.currentTrack?.title || 'Idle', 35);
                return `**${Formatters.escapeMarkdown(p.guild?.name || gId, 25)}** • VC: \`${p.voiceChannel?.name || 'N/A'}\` • ${trackName} (\`${Formatters.formatDuration(posSec)}\`) • Queue: \`${p.queue?.length || 0}\` • Listeners: \`${listeners}\``;
            });
            return message.reply(buildPaginatedContainer({
                title: 'Active Music Players',
                emoji: ui.uiConfig.emojis.music,
                items,
                page,
                kind: 'musicstatus',
                actorId: member.id,
                emptyText: 'No active music players right now.',
                thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
            }));
        }
    },
    {
        name: 'forcestop',
        aliases: [],
        module: 'player_tools',
        group: 'player_tools',
        risk: 'high',
        ownerOnly: false,
        description: 'Force stop playback and clean up a guild player (or all with confirmation)',
        usage: '.forcestop <guildId|all>',
        example: '.forcestop 200000000000000001',
        async execute(message, rawArgs, client, member) {
            const arg = (rawArgs || '').trim().split(/\s+/)[0]?.toLowerCase();
            if (!arg) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.forcestop <guildId|all>`' }));
            }
            if (arg === 'all') {
                const count = client?.players?.size || 0;
                return message.reply(createConfirmationPayload({
                    title: 'Confirm Force-Stop All',
                    message: `Stop and destroy all **${count}** active player(s)?`,
                    action: 'forcestopall',
                    actorId: member.id,
                    targetId: 'all',
                    onConfirm: async () => {
                        const vcStatus = require('../utils/vcStatus');
                        for (const [gId, p] of client.players.entries()) {
                            await vcStatus.clearVcStatus(gId, client, p.voiceChannel?.id).catch(() => {});
                            p.cleanup();
                        }
                        client.players.clear();
                        return `Force-stopped **${count}** active player(s).`;
                    }
                }));
            }
            const targetId = cleanId(arg);
            if (!isValidSnowflake(targetId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Invalid Guild ID', message: 'Usage: `.forcestop <guildId|all>`' }));
            }
            const player = client?.players?.get(targetId);
            if (!player) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'No Active Player', message: `No active player found for guild \`${targetId}\`.` }));
            }
            const vcStatus = require('../utils/vcStatus');
            await vcStatus.clearVcStatus(targetId, client, player.voiceChannel?.id).catch(() => {});
            player.cleanup();
            client.players.delete(targetId);
            return message.reply(ui.createStatusContainerPayload({ state: 'success', title: 'Player Stopped', message: `Force-stopped player and cleared queue for \`${targetId}\`.` }));
        }
    },
    {
        name: 'restartnode',
        aliases: [],
        module: 'player_tools',
        group: 'bot_control',
        risk: 'high',
        ownerOnly: false,
        description: 'Trigger a Lavalink reconnect cycle and restore players',
        usage: '.restartnode',
        example: '.restartnode',
        async execute(message, _rawArgs, client, member) {
            const loadingMsg = await message.reply(ui.createLoadingContainerPayload({
                title: 'Reconnecting Lavalink...',
                message: 'Restarting Lavalink node connection...',
                requesterId: member.id
            }));
            const start = performance.now();
            try {
                LavalinkManager.disconnect();
                const ok = await LavalinkManager.init(client);
                const ms = Math.round(performance.now() - start);
                if (ok) {
                    await LavalinkManager.recoverPlayersAfterReconnect().catch(() => {});
                }
                return loadingMsg.edit(ui.createStatusContainerPayload({
                    state: ok ? 'success' : 'warning',
                    title: ok ? 'Lavalink Reconnected' : 'Lavalink Unavailable',
                    message: ok
                        ? `Node connected in \`${ms}ms\`. Active players restored.`
                        : `Could not reach Lavalink node (\`${ms}ms\`). Legacy fallback remains active.`
                }));
            } catch (err) {
                return loadingMsg.edit(ui.createStatusContainerPayload({ state: 'error', title: 'Reconnect Failed', message: 'Lavalink reconnect encountered an error.' }));
            }
        }
    },

    // 6. BOT CONTROL
    {
        name: 'reloadcommands',
        aliases: [],
        module: 'bot_control',
        group: 'bot_control',
        risk: 'medium',
        ownerOnly: false,
        description: 'Reload command files and re-register public slash commands via REST',
        usage: '.reloadcommands',
        example: '.reloadcommands',
        async execute(message, _rawArgs, client) {
            const { registerCommands } = require('../handlers/registerCommands');
            const res = await registerCommands({ client });
            return message.reply(ui.createStatusContainerPayload({
                state: res.ok ? 'success' : 'error',
                title: res.ok ? 'Commands Reloaded' : 'Reload Failed',
                message: res.ok
                    ? `Registered \`${res.count}\` slash command(s) (\`${res.scope}\`).\nSkipped prefix-only: \`${(res.skippedPrefixOnly || []).join(', ') || 'none'}\`\nFailed: \`${res.invalid?.length || 0}\``
                    : `Error: \`${res.error}\``
            }));
        }
    },
    {
        name: 'reloademojis',
        aliases: [],
        module: 'bot_control',
        group: 'bot_control',
        risk: 'low',
        ownerOnly: false,
        description: 'Re-verify application emojis and report fallbacks',
        usage: '.reloademojis',
        example: '.reloademojis',
        async execute(message, _rawArgs, client) {
            const appEmojis = require('../config/emojis');
            const res = await appEmojis.loadApplicationEmojis(client);
            return message.reply(ui.createStatusContainerPayload({
                state: res.missing.length === 0 ? 'success' : 'warning',
                title: 'Application Emojis Checked',
                message: `**Verified:** \`${res.verified.join(', ') || 'none'}\`\n**Missing (using fallback):** \`${res.missing.join(', ') || 'none'}\``
            }));
        }
    },
    {
        name: 'setstatus',
        aliases: [],
        module: 'bot_control',
        group: 'bot_control',
        risk: 'medium',
        ownerOnly: false,
        description: 'Update and persist bot activity status (max 128 chars)',
        usage: '.setstatus [playing|listening|watching|competing] <text>',
        example: '.setstatus listening Swarika Music',
        async execute(message, rawArgs, client) {
            const raw = (rawArgs || '').trim();
            if (!raw) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.setstatus [playing|listening|watching|competing] <text>`' }));
            }
            const parts = raw.split(/\s+/);
            const first = parts[0].toLowerCase();
            const typeMap = { playing: 'PLAYING', listening: 'LISTENING', watching: 'WATCHING', competing: 'COMPETING' };
            let type = 'LISTENING';
            let text = raw;
            if (typeMap[first] && parts.length > 1) {
                type = typeMap[first];
                text = parts.slice(1).join(' ');
            }
            const saved = botState.setActivity(text, type);
            const djsType = ActivityType[saved.type[0] + saved.type.slice(1).toLowerCase()] ?? ActivityType.Listening;
            client?.user?.setActivity?.({ name: saved.name, type: djsType });
            return message.reply(ui.createStatusContainerPayload({
                state: 'success',
                title: 'Status Updated',
                message: `Activity set to **${saved.type}** \`${saved.name}\` (persisted).`
            }));
        }
    },
    {
        name: 'maintenance',
        aliases: [],
        module: 'bot_control',
        group: 'bot_control',
        risk: 'high',
        ownerOnly: false,
        description: 'Toggle maintenance mode on/off (restricts bot to team)',
        usage: '.maintenance <on|off>',
        example: '.maintenance on',
        async execute(message, rawArgs, _client, member) {
            const arg = (rawArgs || '').trim().toLowerCase();
            if (!arg) {
                const active = botState.isMaintenanceMode();
                return message.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    title: 'Maintenance Status',
                    message: `Maintenance mode is currently **${active ? 'ON' : 'OFF'}**.`
                }));
            }
            if (arg !== 'on' && arg !== 'off') {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.maintenance <on|off>`' }));
            }
            const enabled = botState.setMaintenanceMode(arg === 'on', member.id);
            return message.reply(ui.createStatusContainerPayload({
                state: 'success',
                title: 'Maintenance Mode Updated',
                message: enabled
                    ? 'Maintenance mode is now **ON**. Only Owners & Staff can use commands.'
                    : 'Maintenance mode is now **OFF**. All users can use the bot.'
            }));
        }
    },

    // 8. OWNER ONLY
    {
        name: 'owner',
        aliases: [],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'high',
        ownerOnly: true,
        description: 'Owner-only lifecycle & backup tools (shutdown, restart, backup)',
        usage: '.owner <shutdown|restart|backup>',
        example: '.owner backup',
        async execute(message, rawArgs, client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'This command is restricted to **Bot Owners**.' }));
            }
            const sub = (rawArgs || '').trim().split(/\s+/)[0]?.toLowerCase();
            if (!sub || sub === 'help') {
                const screens = require('../ui/screens');
                const GuildSettingsManager = require('../src/GuildSettingsManager');
                const prefix = GuildSettingsManager.getPrefix(message.guild?.id) || '.';
                return message.reply(screens.createOwnerHelpPayload({ prefix, guild: message.guild, client }));
            }
            if (!['shutdown', 'restart', 'backup'].includes(sub)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Owner Usage', message: 'Usage: `.owner <help|shutdown|restart|backup>`' }));
            }

            if (sub === 'backup') {
                const backupsRoot = path.join(__dirname, '..', 'backups');
                const ts = new Date().toISOString().replace(/[:.]/g, '-');
                const destDir = path.join(backupsRoot, `backup-${ts}`);
                fs.mkdirSync(destDir, { recursive: true });

                const dbDir = path.join(__dirname, '..', 'database');
                let totalBytes = 0;
                if (fs.existsSync(dbDir)) {
                    const outDb = path.join(destDir, 'database');
                    fs.mkdirSync(outDb, { recursive: true });
                    for (const file of fs.readdirSync(dbDir)) {
                        if (file.endsWith('.json')) {
                            const src = path.join(dbDir, file);
                            const dst = path.join(outDb, file);
                            fs.copyFileSync(src, dst);
                            totalBytes += fs.statSync(dst).size;
                        }
                    }
                }
                botState.setLastBackupAt(Date.now());
                for (const cfgFile of ['application.yml', 'package.json']) {
                    const src = path.join(__dirname, '..', cfgFile);
                    if (fs.existsSync(src)) {
                        const dst = path.join(destDir, cfgFile);
                        fs.copyFileSync(src, dst);
                        totalBytes += fs.statSync(dst).size;
                    }
                }
                // Keep last 5 backups only
                const existing = fs.readdirSync(backupsRoot).filter(d => d.startsWith('backup-')).sort();
                while (existing.length > 5) {
                    const oldest = existing.shift();
                    fs.rmSync(path.join(backupsRoot, oldest), { recursive: true, force: true });
                }
                const kb = (totalBytes / 1024).toFixed(1);
                return message.reply(ui.createStatusContainerPayload({
                    state: 'success',
                    emoji: '👑',
                    title: 'Database Backup Created',
                    message: `Saved to \`backups/backup-${ts}\` (\`${kb} KB\`, keeping last \`5\`).`
                }));
            }

            if (sub === 'shutdown' || sub === 'restart') {
                const isRestart = sub === 'restart';
                return message.reply(createConfirmationPayload({
                    title: isRestart ? 'Confirm Bot Restart' : 'Confirm Bot Shutdown',
                    message: `Are you sure you want to **${sub}** the bot? Active queues & states will be saved first.`,
                    action: sub,
                    actorId: member.id,
                    targetId: 'bot',
                    onConfirm: async () => {
                        for (const [gId, player] of (client.players || new Map()).entries()) {
                            if (typeof player.persistState === 'function') {
                                await player.persistState(sub, true).catch(() => {});
                            }
                            player.cleanup(true);
                        }
                        try { LavalinkManager.disconnect(); } catch (_) {}
                        setTimeout(() => {
                            try { client.destroy(); } catch (_) {}
                            process.exit(isRestart ? 1 : 0); // PM2/Docker restarts cleanly on exit
                        }, 500);
                        return `State persisted. Initiating ${sub}...`;
                    }
                }));
            }
        }
    },
    {
        name: 'diag',
        aliases: [],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'low',
        ownerOnly: true,
        description: 'Dry-run diagnostic check of every team command and permission checks',
        usage: '.diag',
        example: '.diag',
        async execute(message, _rawArgs, _client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can run `.diag`.' }));
            }
            const lines = [];
            let passed = 0;
            for (const cmd of TEAM_COMMANDS) {
                const valid = Boolean(cmd.name && cmd.module && cmd.group && cmd.risk && typeof cmd.execute === 'function' && cmd.usage);
                if (valid) passed++;
                lines.push(`${valid ? '✅' : '❌'} \`${cmd.name}\` (\`${cmd.group}\` • ${cmd.risk}) — ${valid ? 'OK' : 'FAIL: missing handler/metadata'}`);
            }
            // Granular permission engine checks
            const ownerOk = access.canUse(member.id, 'owner');
            const regDenied = !access.canUse('000000000000000001', 'musicstatus');
            const helperOk = Boolean(PERMISSION_PRESETS.helper?.groups?.includes('staff_view'));
            const permCheckOk = ownerOk && regDenied && helperOk;
            lines.push(`${permCheckOk ? '✅' : '❌'} \`permissions\` (canUse engine) — ${permCheckOk ? 'PASS (Owner=allow, NonTeam=deny, Presets=loaded)' : 'FAIL'}`);
            return message.reply(ui.createStatusContainerPayload({
                state: passed === TEAM_COMMANDS.length && permCheckOk ? 'success' : 'warning',
                emoji: '🩺',
                title: `Team Command Diagnostics (${passed}/${TEAM_COMMANDS.length})`,
                message: ui.createBlockquoteList(lines)
            }));
        }
    },
    {
        name: 'ytstatus',
        aliases: [],
        module: 'logs_view',
        group: 'logs_view',
        risk: 'low',
        ownerOnly: false,
        description: 'Shows YouTube plugin, yt-dlp, OAuth/poToken, and fallback health status',
        usage: '.ytstatus',
        example: '.ytstatus',
        async execute(message) {
            const YouTubeHealth = require('../src/YouTubeHealth');
            const YouTube = require('../src/YouTube');
            const status = YouTubeHealth.getStatus();
            const ytdlp = YouTube.getHealthStatus();

            const lastOk = status.lastSuccessAt ? `<t:${Math.floor(status.lastSuccessAt / 1000)}:R>` : '`Never`';
            const lastFailAt = status.lastFailureAt ? `<t:${Math.floor(status.lastFailureAt / 1000)}:R>` : '`Never`';
            const lastFailReason = status.lastFailureReason
                ? `\`${Formatters.escapeMarkdown(status.lastFailureReason, 120)}\``
                : '`None`';
            const ytdlpAge = ytdlp.ageDays !== null ? ` (${ytdlp.ageDays}d old${ytdlp.outdated ? ' ⚠️' : ''})` : '';

            const lines = [
                `**Health State:** ${status.degraded ? '🔴 Degraded (SoundCloud preferred)' : '🟢 Healthy'}`,
                `**Lavalink Nodes:** \`${(LavalinkManager.getNodeHealthSummary?.() || []).map(h => `${h.name}: ${h.ok ? `OK (${h.latencyMs}ms)` : h.reason}`).join(' | ') || 'None'}\``,
                `**youtube-plugin:** \`${status.pluginVersion}\` • **Clients:** \`${status.activeClients.join(', ')}\``,
                `**Last Success:** ${lastOk} • **Last Failure:** ${lastFailAt}`,
                `**Last Failure Reason:** ${lastFailReason}`,
                `**yt-dlp:** \`${ytdlp.version || 'unknown'}\`${ytdlpAge} • **JS Runtime:** \`${ytdlp.jsRuntime || 'Missing ⚠️'}\``,
                `**OAuth:** \`${status.oauthConfigured ? 'Configured' : 'Not Set'}\` • **poToken:** \`${status.poTokenConfigured ? 'Configured' : 'Not Set'}\` • **Cookies:** \`${status.cookiesConfigured ? 'Loaded' : 'Not Set'}\``
            ];

            return message.reply(ui.createStatusContainerPayload({
                state: status.degraded ? 'warning' : 'info',
                emoji: ui.uiConfig.emojis.youtube,
                title: 'YouTube Playback Status',
                message: ui.createBlockquoteList(lines)
            }));
        }
    },
    {
        name: 'perms',
        aliases: ['perm', 'permissions'],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'high',
        ownerOnly: true,
        description: 'Inspect and manage per-staff granular permissions and presets (Owner only)',
        usage: '.perms <list|@user|grant|revoke|preset> ...',
        example: '.perms grant @user premium_manage',
        async execute(message, rawArgs, client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can manage permissions.' }));
            }
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const sub = (tokens[0] || 'list').toLowerCase();

            if (sub === 'list') {
                const page = parseInt(tokens[1] || '1', 10) || 1;
                const items = TEAM_COMMANDS.map(c =>
                    `\`${c.name}\` • Group: \`${c.group}\` • Risk: \`${c.risk}\` • ${c.ownerOnly ? '👑 Owner-Only' : '🛡️ Staff-Assignable'}`
                );
                return message.reply(buildPaginatedContainer({
                    title: 'Team Command Permissions Registry',
                    emoji: '🔐',
                    items,
                    page,
                    kind: 'perms',
                    actorId: member.id,
                    emptyText: 'No team commands registered.',
                    thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
                }));
            }

            if (sub === 'grant' || sub === 'revoke') {
                const targetId = cleanId(tokens[1]);
                const permTarget = tokens[2];
                if (!isValidSnowflake(targetId) || !permTarget) {
                    return message.reply(ui.createStatusContainerPayload({
                        state: 'warning',
                        title: 'Usage',
                        message: `Usage: \`.perms ${sub} <@user|ID> <group|command>\`\n**Groups:** \`${ASSIGNABLE_GROUPS.join('`, `')}\``
                    }));
                }
                const res = sub === 'grant'
                    ? access.grantPermission(targetId, permTarget, member.id, TEAM_COMMAND_MAP)
                    : access.revokePermission(targetId, permTarget, member.id, TEAM_COMMAND_MAP);
                return message.reply(ui.createStatusContainerPayload({
                    state: res.ok ? 'success' : 'warning',
                    emoji: '🔐',
                    title: res.ok ? `Permission ${sub === 'grant' ? 'Granted' : 'Revoked'}` : 'Permission Update Failed',
                    message: res.ok
                        ? `${sub === 'grant' ? 'Granted' : 'Revoked'} ${res.kind} \`${res.target}\` for <@${targetId}>.\n**Groups:** \`${res.perms.groups.join(', ') || 'none'}\``
                        : res.message
                }));
            }

            if (sub === 'preset') {
                const targetId = cleanId(tokens[1]);
                const presetName = tokens[2];
                if (!isValidSnowflake(targetId) || !presetName) {
                    return message.reply(ui.createStatusContainerPayload({
                        state: 'warning',
                        title: 'Usage',
                        message: `Usage: \`.perms preset <@user|ID> <${Object.keys(PERMISSION_PRESETS).join('|')}>\``
                    }));
                }
                const res = access.setPreset(targetId, presetName, member.id);
                return message.reply(ui.createStatusContainerPayload({
                    state: res.ok ? 'success' : 'warning',
                    emoji: '🔐',
                    title: res.ok ? 'Preset Applied' : 'Preset Failed',
                    message: res.ok
                        ? `Applied preset \`${res.perms.preset}\` to <@${targetId}>.\n**Groups:** \`${res.perms.groups.join(', ') || 'none'}\``
                        : res.message
                }));
            }

            // Inspect specific staff member: .perms @user|ID
            const inspectId = cleanId(tokens[0]);
            if (!isValidSnowflake(inspectId)) {
                return message.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Permissions Usage',
                    message: '`.perms list [page]`\n`.perms <@user|ID>`\n`.perms grant <@user|ID> <group|command>`\n`.perms revoke <@user|ID> <group|command>`\n`.perms preset <@user|ID> <helper|moderator|manager>`'
                }));
            }
            if (access.isOwner(inspectId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'info', emoji: '👑', title: 'Bot Owner', message: `<@${inspectId}> is a **Bot Owner** (.env) and always has full access.` }));
            }
            if (!access.isStaff(inspectId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Not Staff', message: `<@${inspectId}> is not in the Staff directory.` }));
            }
            const p = access.getStaffPermissions(inspectId);
            return message.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: '🔐',
                title: 'Staff Permissions Profile',
                message: ui.createBlockquoteList([
                    `**Staff Member:** <@${inspectId}> (\`${inspectId}\`)`,
                    `**Preset:** \`${p.preset}\``,
                    `**Groups:** \`${p.groups.join(', ') || 'none'}\``,
                    `**Extra Granted Commands:** \`${p.allow.join(', ') || 'none'}\``,
                    `**Denied Commands:** \`${p.deny.join(', ') || 'none'}\``
                ])
            }));
        }
    },
    {
        name: 'staffpanel',
        aliases: ['sp'],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'high',
        ownerOnly: true,
        description: 'Open an interactive Components V2 permission panel for a staff member (Owner only)',
        usage: '.staffpanel <@user|ID>',
        example: '.staffpanel @user',
        async execute(message, rawArgs, _client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can open `.staffpanel`.' }));
            }
            const targetId = cleanId((rawArgs || '').trim().split(/\s+/)[0]);
            if (!isValidSnowflake(targetId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.staffpanel <@user|ID>`' }));
            }
            if (!access.isStaff(targetId)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Not Staff', message: `<@${targetId}> is not in the Staff list. Add them first with \`.staff add <@user|ID>\`.` }));
            }
            const current = access.getStaffPermissions(targetId);
            const panelKey = `${member.id}:${targetId}`;
            pendingStaffPanels.set(panelKey, { expiresAt: Date.now() + 120000, selectedGroups: [...current.groups] });
            const timer = setTimeout(() => pendingStaffPanels.delete(panelKey), 121000);
            if (timer.unref) timer.unref();

            return message.reply(buildStaffPanelPayload(member.id, targetId, current.groups, current.preset));
        }
    },
    {
        name: 'np',
        aliases: ['npgrant', 'npgrants'],
        module: 'np_manage',
        group: 'np_manage',
        risk: 'medium',
        ownerOnly: false,
        description: 'Manage global no-prefix grants for any user, server, or channel',
        usage: '.np <add|remove|list|check|clear|server|channel> ...',
        example: '.np add @user 7d',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const sub = normalizeSubcommand(tokens[0] || '');

            if (!sub || !['add', 'remove', 'list', 'check', 'clear', 'server', 'channel'].includes(sub)) {
                return message.reply(ui.createStatusContainerPayload({
                    state: 'warning',
                    title: 'Global No-Prefix Usage',
                    message: '`.np add <@user|ID> [30m|12h|7d|1mo|1y|lifetime]`\n`.np remove <@user|ID>`\n`.np list [page]`\n`.np check <@user|ID>`\n`.np clear` (Owner only)\n`.np server <guildId> <on|off>`\n`.np channel <guildId> <channelId|clear>`\n**Example:** `.np add @User 7d`'
                }));
            }

            if (sub === 'list') {
                const page = parseInt(tokens[1] || '1', 10) || 1;
                const items = npGrants.list().map(g =>
                    `<@${g.userId}> (\`${g.userId}\`) • ${g.expiresAt ? `Expires <t:${Math.floor(g.expiresAt / 1000)}:R>` : '`Lifetime`'} • By <@${g.grantedBy}> (\`${new Date(g.grantedAt).toISOString().slice(0, 10)}\`)`
                );
                return message.reply(buildPaginatedContainer({
                    title: 'Global No-Prefix Grants',
                    emoji: '⚡',
                    items,
                    page,
                    kind: 'np',
                    actorId: member.id,
                    emptyText: 'No active global no-prefix grants.',
                    thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
                }));
            }

            if (sub === 'clear') {
                if (!access.isOwner(member.id)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can clear all no-prefix grants.' }));
                }
                return message.reply(createConfirmationPayload({
                    title: 'Confirm Clear All No-Prefix Grants',
                    message: `Remove **all** (${npGrants.list().length}) global no-prefix grants?`,
                    action: 'np_clear',
                    actorId: member.id,
                    commandName: 'np',
                    onConfirm: async () => {
                        const removed = npGrants.clearAll();
                        return `Cleared \`${removed}\` global no-prefix grants.`;
                    }
                }));
            }

            if (sub === 'server') {
                const gid = cleanId(tokens[1]);
                const state = (tokens[2] || '').toLowerCase();
                if (!isValidSnowflake(gid) || !['on', 'off', 'reset'].includes(state)) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.np server <guildId> <on|off|reset>`' }));
                }
                npGrants.setServerOverride(gid, state === 'reset' ? null : state === 'on');
                return message.reply(ui.createStatusContainerPayload({ state: 'success', emoji: '⚡', title: 'Server No-Prefix Override', message: `Server \`${gid}\` no-prefix override set to \`${state.toUpperCase()}\`.` }));
            }

            if (sub === 'channel') {
                const gid = cleanId(tokens[1]);
                const chArg = (tokens[2] || '').toLowerCase();
                if (!isValidSnowflake(gid) || !chArg) {
                    return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.np channel <guildId> <channelId|clear>`' }));
                }
                if (chArg === 'clear' || chArg === 'reset') {
                    npGrants.setChannelAllowlist(gid, []);
                    return message.reply(ui.createStatusContainerPayload({ state: 'success', emoji: '⚡', title: 'Channel Restriction Cleared', message: `Cleared no-prefix channel allowlist for server \`${gid}\`.` }));
                }
                const chId = cleanId(chArg);
                if (!isValidSnowflake(chId)) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Invalid Channel', message: 'Provide a valid channel ID or `clear`.' }));
                const existing = npGrants.getChannelAllowlist(gid) || [];
                existing.push(chId);
                npGrants.setChannelAllowlist(gid, existing);
                return message.reply(ui.createStatusContainerPayload({ state: 'success', emoji: '⚡', title: 'Channel Allowlist Updated', message: `Restricted no-prefix in \`${gid}\` to: ${existing.map(c => `<#${c}>`).join(', ')}` }));
            }

            const target = await resolveUserSafely(client, tokens[1]);
            if (!target) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Invalid User', message: 'Provide a valid `@user` mention or Discord user ID.' }));
            }

            if (sub === 'add') {
                if (target.bot) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Cannot Grant Bot', message: 'Bots cannot be granted no-prefix.' }));
                const dur = tokens[2] || 'lifetime';
                const res = npGrants.grant(target.id, dur, member.id);
                if (!res.ok) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Invalid Input', message: res.message }));
                const durationLabel = res.record.expiresAt ? dur : 'Lifetime';
                return message.reply(buildNpGrantCard({ target, actorId: member.id, record: res.record, durationLabel, extended: res.extended }));
            }

            if (sub === 'remove' || sub === 'rm') {
                const res = npGrants.revoke(target.id);
                return message.reply(ui.createStatusContainerPayload({
                    state: res.ok ? 'success' : 'warning',
                    emoji: '⚡',
                    title: res.ok ? 'No-Prefix Revoked' : 'Not Found',
                    message: res.ok ? `Revoked global no-prefix from <@${target.id}> (\`${target.id}\`).` : res.message
                }));
            }

            if (sub === 'check') {
                const rec = npGrants.getGrant(target.id);
                const selfOn = npGrants.isSelfEnabled(target.id);
                return message.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: '⚡',
                    title: 'No-Prefix Status Check',
                    message: ui.createBlockquoteList([
                        `**User:** <@${target.id}> (\`${target.id}\`)`,
                        `**Global Grant:** ${rec ? '🟢 Active' : '🔴 None'}`,
                        `**Expiry:** ${rec ? (rec.expiresAt ? `<t:${Math.floor(rec.expiresAt / 1000)}:R>` : '`Lifetime`') : '`N/A`'}`,
                        `**Granted By:** ${rec ? `<@${rec.grantedBy}>` : '`N/A`'}`,
                        `**User Self-Toggle:** \`${selfOn ? 'ON' : 'OFF'}\``
                    ])
                }));
            }
        }
    },
    {
        name: 'userinfo',
        aliases: ['uinfo'],
        module: 'user_tools',
        group: 'user_tools',
        risk: 'low',
        ownerOnly: false,
        description: 'View a detailed user profile summary',
        usage: '.userinfo <@user|ID>',
        example: '.userinfo 100000000000000001',
        async execute(message, rawArgs, client) {
            const target = await resolveUserSafely(client, (rawArgs || '').trim().split(/\s+/)[0]);
            if (!target) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.userinfo <@user|ID>`' }));
            }
            const badges = botState.getBadges(target.id);
            const sharedGuilds = Array.from(client?.guilds?.cache?.values() || []).filter(g => g.members?.cache?.has(target.id)).length;
            const roleLabel = access.isOwner(target.id) ? 'Owner' : (access.isStaff(target.id) ? `Staff (${access.getStaffPermissions(target.id).preset})` : 'User');
            const created = target.createdTimestamp ? `<t:${Math.floor(target.createdTimestamp / 1000)}:D>` : '`Unknown`';
            return message.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: '👤',
                title: `User Info — ${target.tag || target.username || target.id}`,
                thumbnailUrl: typeof target.displayAvatarURL === 'function' ? target.displayAvatarURL({ size: 256 }) : null,
                message: ui.createBlockquoteList([
                    `**Tag / ID:** \`${target.tag || target.id}\` (\`${target.id}\`)`,
                    `**Created:** ${created}`,
                    `**Staff Level:** \`${roleLabel}\` • **Blacklisted:** \`${botState.isBlacklistedUser(target.id) ? 'Yes' : 'No'}\``,
                    `**User Premium:** \`${PremiumManager.isPremiumUser(target.id) ? 'Active' : 'None'}\` • **Global No-Prefix:** \`${npGrants.getGrant(target.id) ? 'Active' : 'None'}\``,
                    `**Badges:** \`${badges.length ? badges.join(', ') : 'None'}\``,
                    `**Shared Guilds (cached):** \`${sharedGuilds}\` • **Recent Commands Used:** \`${botState.getUserCommandCount(target.id)}\``
                ])
            }));
        }
    },
    {
        name: 'badge',
        aliases: ['badges'],
        module: 'user_tools',
        group: 'user_tools',
        risk: 'medium',
        ownerOnly: false,
        description: 'Manage profile badges (Owner, Staff, Supporter, Premium)',
        usage: '.badge <add|remove|list> [@user|ID] [badge]',
        example: '.badge add @user Supporter',
        async execute(message, rawArgs, client) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const sub = (tokens[0] || '').toLowerCase();
            if (sub === 'list') {
                const entries = botState.listBadges();
                const lines = entries.slice(0, 20).map(e => `<@${e.userId}> (\`${e.userId}\`) • \`${e.badges.join(', ')}\``);
                return message.reply(ui.createStatusContainerPayload({
                    state: 'info',
                    emoji: '🏅',
                    title: `Profile Badges (${entries.length})`,
                    message: lines.length ? ui.createBlockquoteList(lines) : 'No custom profile badges assigned.'
                }));
            }
            if (!['add', 'remove', 'rm'].includes(sub) || !tokens[1] || !tokens[2]) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.badge <add|remove|list> [@user|ID] [Owner|Staff|Supporter|Premium]`' }));
            }
            const target = await resolveUserSafely(client, tokens[1]);
            if (!target) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Invalid User', message: 'Provide a valid user mention or ID.' }));
            const badgeName = tokens.slice(2).join(' ').slice(0, 24);
            const updated = sub === 'add' ? botState.addBadge(target.id, badgeName) : botState.removeBadge(target.id, badgeName);
            return message.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: '🏅',
                title: sub === 'add' ? 'Badge Added' : 'Badge Removed',
                message: `Updated badges for <@${target.id}>: \`${updated.join(', ') || 'none'}\``
            }));
        }
    },
    {
        name: 'resetdata',
        aliases: [],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'high',
        ownerOnly: true,
        description: 'Clear a user\'s saved playlists and favorites (Owner only)',
        usage: '.resetdata <@user|ID>',
        example: '.resetdata 100000000000000001',
        async execute(message, rawArgs, client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can reset user data.' }));
            }
            const target = await resolveUserSafely(client, (rawArgs || '').trim().split(/\s+/)[0]);
            if (!target) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.resetdata <@user|ID>`' }));
            return message.reply(createConfirmationPayload({
                title: 'Confirm User Data Reset',
                message: `Clear all saved playlists and liked tracks for <@${target.id}> (\`${target.id}\`)?`,
                action: 'resetdata',
                actorId: member.id,
                targetId: target.id,
                commandName: 'resetdata',
                onConfirm: async () => {
                    try {
                        const UserProfileManager = require('../src/UserProfileManager');
                        if (typeof UserProfileManager.resetUser === 'function') {
                            UserProfileManager.resetUser(target.id);
                        } else if (UserProfileManager.profiles?.delete) {
                            UserProfileManager.profiles.delete(target.id);
                            UserProfileManager.save?.();
                        }
                    } catch (_) {}
                    return `Cleared saved playlists and favorites for <@${target.id}> (\`${target.id}\`).`;
                }
            }));
        }
    },
    {
        name: 'guildplayers',
        aliases: ['gp'],
        module: 'server_tools',
        group: 'server_tools',
        risk: 'low',
        ownerOnly: false,
        description: 'Inspect a specific server\'s active player, queue, and listeners',
        usage: '.guildplayers <guildId>',
        example: '.guildplayers 200000000000000001',
        async execute(message, rawArgs, client) {
            const gid = cleanId((rawArgs || '').trim().split(/\s+/)[0]);
            if (!isValidSnowflake(gid)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.guildplayers <guildId>`' }));
            }
            const p = client?.players?.get(gid);
            if (!p) {
                return message.reply(ui.createStatusContainerPayload({ state: 'info', emoji: '🎵', title: 'No Active Player', message: `No active player in server \`${gid}\`.` }));
            }
            const VoiceStateManager = require('../src/VoiceStateManager');
            const listeners = p.voiceChannel ? VoiceStateManager.getHumanListenerCount(p.guild, p.voiceChannel.id, p.voiceChannel) : 0;
            return message.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: ui.uiConfig.emojis.music,
                title: `Guild Player — ${p.guild?.name || gid}`,
                message: ui.createBlockquoteList([
                    `**Now Playing:** ${p.currentTrack?.title ? Formatters.escapeMarkdown(p.currentTrack.title, 80) : '`Nothing`'}`,
                    `**Voice Channel:** \`${p.voiceChannel?.name || 'N/A'}\` • **Listeners:** \`${listeners}\``,
                    `**Queue Length:** \`${p.queue?.length || 0}\` • **Paused:** \`${p.paused ? 'Yes' : 'No'}\``
                ])
            }));
        }
    },
    {
        name: 'announce',
        aliases: ['broadcast'],
        module: 'announcements',
        group: 'owner_only',
        risk: 'high',
        ownerOnly: true,
        description: 'Broadcast an announcement container to every server\'s announce channel (Owner only)',
        usage: '.announce <message>',
        example: '.announce Scheduled maintenance at 02:00 UTC.',
        async execute(message, rawArgs, client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can send global announcements.' }));
            }
            const text = (rawArgs || '').trim();
            if (!text) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.announce <message>`' }));

            const GuildSettingsManager = require('../src/GuildSettingsManager');
            const guilds = Array.from(client?.guilds?.cache?.values() || []);
            return message.reply(createConfirmationPayload({
                title: 'Announcement Preview & Confirmation',
                message: `**Preview:**\n> ${Formatters.escapeMarkdown(text, 600)}\n\nSend to configured announce channels across \`${guilds.length}\` servers?`,
                action: 'announce',
                actorId: member.id,
                commandName: 'announce',
                onConfirm: async () => {
                    let sent = 0, skipped = 0, failed = 0;
                    const payload = ui.createStatusContainerPayload({ state: 'info', emoji: '📢', title: 'Bot Announcement', message: text });
                    for (const g of guilds) {
                        const chId = GuildSettingsManager.getAnnounceChannel?.(g.id) || GuildSettingsManager.get?.(g.id)?.announceChannelId;
                        if (!chId) { skipped++; continue; }
                        const ch = g.channels?.cache?.get(chId);
                        if (!ch || typeof ch.send !== 'function') { failed++; continue; }
                        try {
                            await ch.send(payload);
                            sent++;
                            await new Promise(r => setTimeout(r, 150));
                        } catch (_) {
                            failed++;
                        }
                    }
                    return `Announcement finished: \`${sent}\` sent • \`${skipped}\` no announce channel • \`${failed}\` failed.`;
                }
            }));
        }
    },
    {
        name: 'nodes',
        aliases: ['lavalinknodes'],
        module: 'player_tools',
        group: 'player_tools',
        risk: 'low',
        ownerOnly: false,
        description: 'List Lavalink nodes with status, latency, players, CPU, and memory',
        usage: '.nodes',
        example: '.nodes',
        async execute(message) {
            const nodes = Array.from(LavalinkManager.getNodes().entries());
            const healthSummary = LavalinkManager.getNodeHealthSummary?.() || [];
            if (nodes.length === 0 && healthSummary.length === 0) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', emoji: '🔌', title: 'Lavalink Nodes', message: 'No Lavalink nodes are currently configured.' }));
            }
            const lines = (nodes.length > 0 ? nodes : healthSummary.map(h => [h.name, { state: h.ok ? 2 : 0, stats: null }])).map(([name, node]) => {
                const h = healthSummary.find(x => x.name === name);
                const lat = h?.latencyMs ?? LavalinkManager.nodeLatencies?.get(name);
                const stats = node.stats || {};
                const cpu = stats.cpu?.lavalinkLoad !== undefined ? `${(stats.cpu.lavalinkLoad * 100).toFixed(1)}%` : 'N/A';
                const memMb = stats.memory?.used ? `${(stats.memory.used / 1024 / 1024).toFixed(0)}MB` : 'N/A';
                const players = stats.playingPlayers ?? stats.players ?? 0;
                const stateText = node.state === 2 ? 'CONNECTED' : (h && !h.ok ? h.reason : String(node.state));
                return `**${name}** • State: \`${stateText}\` • Ping: \`${lat !== null && lat !== undefined ? lat + 'ms' : 'N/A'}\` • Players: \`${players}\` • CPU: \`${cpu}\` • Mem: \`${memMb}\``;
            });
            return message.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: '🔌',
                title: `Lavalink Nodes (${lines.length})`,
                message: ui.createBlockquoteList(lines)
            }));
        }
    },
    {
        name: 'forcestopall',
        aliases: [],
        module: 'player_tools',
        group: 'owner_only',
        risk: 'high',
        ownerOnly: true,
        description: 'Stop every active player across all servers (Owner only)',
        usage: '.forcestopall',
        example: '.forcestopall',
        async execute(message, _rawArgs, client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can run `.forcestopall`.' }));
            }
            const count = client?.players?.size || 0;
            return message.reply(createConfirmationPayload({
                title: 'Confirm Force-Stop All Players',
                message: `Stop and disconnect all \`${count}\` active players?`,
                action: 'forcestopall',
                actorId: member.id,
                commandName: 'forcestopall',
                onConfirm: async () => {
                    let stopped = 0;
                    for (const [gid, p] of (client?.players?.entries() || [])) {
                        try { p.disconnect?.(); client.players.delete(gid); stopped++; } catch (_) {}
                    }
                    return `Force-stopped \`${stopped}\` active players.`;
                }
            }));
        }
    },
    {
        name: 'setavatar',
        aliases: [],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'medium',
        ownerOnly: true,
        description: 'Update the bot avatar URL (Owner only)',
        usage: '.setavatar <url>',
        example: '.setavatar https://example.com/avatar.png',
        async execute(message, rawArgs, client, member) {
            if (!access.isOwner(member.id)) return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Owner only.' }));
            const url = (rawArgs || '').trim().split(/\s+/)[0];
            if (!/^https?:\/\/.+/i.test(url)) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.setavatar <https://...>`\n-# Note: Discord rate-limits avatar changes.' }));
            try {
                await client.user.setAvatar(url);
                return message.reply(ui.createStatusContainerPayload({ state: 'success', title: 'Avatar Updated', message: 'Bot avatar updated.\n-# Note: Discord enforces an avatar cooldown.' }));
            } catch (e) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Update Failed', message: e.message }));
            }
        }
    },
    {
        name: 'setname',
        aliases: [],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'medium',
        ownerOnly: true,
        description: 'Update the bot username (Owner only)',
        usage: '.setname <username>',
        example: '.setname Swarika Music',
        async execute(message, rawArgs, client, member) {
            if (!access.isOwner(member.id)) return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Owner only.' }));
            const name = (rawArgs || '').trim();
            if (name.length < 2 || name.length > 32) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Username must be 2–32 characters.\n-# Note: Discord rate-limits username changes.' }));
            try {
                await client.user.setUsername(name);
                return message.reply(ui.createStatusContainerPayload({ state: 'success', title: 'Username Updated', message: `Username set to \`${name}\`.\n-# Note: Discord enforces a username cooldown.` }));
            } catch (e) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Update Failed', message: e.message }));
            }
        }
    },
    {
        name: 'setbanner',
        aliases: [],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'medium',
        ownerOnly: true,
        description: 'Update the bot banner URL (Owner only)',
        usage: '.setbanner <url>',
        example: '.setbanner https://example.com/banner.png',
        async execute(message, rawArgs, client, member) {
            if (!access.isOwner(member.id)) return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Owner only.' }));
            const url = (rawArgs || '').trim().split(/\s+/)[0];
            if (!/^https?:\/\/.+/i.test(url)) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.setbanner <https://...>`\n-# Note: Discord rate-limits banner changes.' }));
            try {
                await client.user.setBanner(url);
                return message.reply(ui.createStatusContainerPayload({ state: 'success', title: 'Banner Updated', message: 'Bot banner updated.\n-# Note: Discord enforces a banner cooldown.' }));
            } catch (e) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Update Failed', message: e.message }));
            }
        }
    },
    {
        name: 'prefix',
        aliases: [],
        module: 'command_control',
        group: 'bot_control',
        risk: 'medium',
        ownerOnly: false,
        description: 'Change the default prefix or reset a server\'s custom prefix',
        usage: '.prefix <default <val> | reset <guildId>>',
        example: '.prefix default !',
        async execute(message, rawArgs) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const sub = (tokens[0] || '').toLowerCase();
            if (sub === 'default' && tokens[1]) {
                const val = botState.setDefaultPrefix(tokens[1]);
                return message.reply(ui.createStatusContainerPayload({ state: 'success', emoji: '⚙️', title: 'Default Prefix Updated', message: `Default prefix for new servers is now \`${val}\`.` }));
            }
            if (sub === 'reset' && isValidSnowflake(cleanId(tokens[1]))) {
                const gid = cleanId(tokens[1]);
                const GuildSettingsManager = require('../src/GuildSettingsManager');
                GuildSettingsManager.setPrefix?.(gid, botState.getDefaultPrefix());
                return message.reply(ui.createStatusContainerPayload({ state: 'success', emoji: '⚙️', title: 'Guild Prefix Reset', message: `Reset prefix for \`${gid}\` to \`${botState.getDefaultPrefix()}\`.` }));
            }
            return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.prefix default <value>` or `.prefix reset <guildId>`' }));
        }
    },
    {
        name: 'toggle',
        aliases: [],
        module: 'command_control',
        group: 'bot_control',
        risk: 'high',
        ownerOnly: false,
        description: 'Globally enable or disable a public command',
        usage: '.toggle <command> <on|off> [reason]',
        example: '.toggle search off Maintenance',
        async execute(message, rawArgs, _client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const cmd = (tokens[0] || '').toLowerCase();
            const state = (tokens[1] || '').toLowerCase();
            if (!cmd || !['on', 'off'].includes(state)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.toggle <command> <on|off> [reason]`' }));
            }
            if (TEAM_COMMAND_MAP.has(cmd)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Cannot Toggle Team Command', message: 'Team & safety commands cannot be globally disabled.' }));
            }
            const reason = tokens.slice(2).join(' ');
            botState.setCommandDisabled(cmd, state === 'off', reason, member.id);
            return message.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: '⚙️',
                title: state === 'off' ? 'Command Disabled' : 'Command Enabled',
                message: `Command \`${cmd}\` is now **${state === 'off' ? 'DISABLED' : 'ENABLED'}** globally.`
            }));
        }
    },
    {
        name: 'cooldown',
        aliases: [],
        module: 'command_control',
        group: 'bot_control',
        risk: 'medium',
        ownerOnly: false,
        description: 'Adjust a command\'s cooldown in seconds without restarting',
        usage: '.cooldown <command> <seconds>',
        example: '.cooldown play 5',
        async execute(message, rawArgs) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const cmd = (tokens[0] || '').toLowerCase();
            const sec = Number(tokens[1]);
            if (!cmd || isNaN(sec) || sec < 0 || sec > 3600) {
                return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.cooldown <command> <0-3600 seconds>`' }));
            }
            const saved = botState.setCooldown(cmd, sec);
            return message.reply(ui.createStatusContainerPayload({
                state: 'success',
                emoji: '⏱️',
                title: 'Cooldown Updated',
                message: `Cooldown for \`${cmd}\` set to \`${saved}s\`.`
            }));
        }
    },
    {
        name: 'cmdlogs',
        aliases: [],
        module: 'logs_stats',
        group: 'logs_view',
        risk: 'low',
        ownerOnly: false,
        description: 'View paginated recent command usage logs',
        usage: '.cmdlogs [user|guild|command] [page]',
        example: '.cmdlogs play',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const isNum = tokens[0] && /^\d{1,3}$/.test(tokens[0]);
            const filter = isNum ? null : tokens[0] || null;
            const page = isNum ? parseInt(tokens[0], 10) : (parseInt(tokens[1] || '1', 10) || 1);
            const items = botState.getCommandLogs(filter).map(l =>
                `\`${l.command}\` • User: <@${l.userId}> • Guild: \`${l.guildId}\` • <t:${Math.floor(l.at / 1000)}:R>`
            );
            return message.reply(buildPaginatedContainer({
                title: 'Recent Command Logs',
                emoji: '📜',
                items,
                page,
                kind: 'cmdlogs',
                actorId: member.id,
                emptyText: 'No command logs recorded yet.',
                thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
            }));
        }
    },
    {
        name: 'errors',
        aliases: [],
        module: 'logs_stats',
        group: 'logs_view',
        risk: 'low',
        ownerOnly: false,
        description: 'View recent error IDs and stack summaries (Owner & Managers)',
        usage: '.errors [count]',
        example: '.errors 10',
        async execute(message, rawArgs, _client, member) {
            const perms = access.getStaffPermissions(member.id);
            if (!access.isOwner(member.id) && perms.preset !== 'manager' && !perms.groups.includes('logs_view')) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Restricted to Owners and Managers.' }));
            }
            const count = parseInt((rawArgs || '').trim().split(/\s+/)[0] || '10', 10) || 10;
            const list = botState.getErrorLogs(count);
            const lines = list.map(e => `\`${e.id}\` • **${e.source}** • ${Formatters.escapeMarkdown(e.message, 80)} • <t:${Math.floor(e.at / 1000)}:R>`);
            return message.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: '🚨',
                title: `Recent Errors (${list.length})`,
                message: lines.length ? ui.createBlockquoteList(lines) : 'No errors recorded.'
            }));
        }
    },
    {
        name: 'error',
        aliases: [],
        module: 'logs_stats',
        group: 'logs_view',
        risk: 'low',
        ownerOnly: false,
        description: 'Inspect the full log entry for an error ID',
        usage: '.error <errorId>',
        example: '.error a1b2c3',
        async execute(message, rawArgs) {
            const id = (rawArgs || '').trim().split(/\s+/)[0];
            if (!id) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Usage', message: 'Usage: `.error <errorId>`' }));
            const entry = botState.getErrorById(id);
            if (!entry) return message.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Not Found', message: `No error found with ID \`${id}\`.` }));
            return message.reply(ui.createStatusContainerPayload({
                state: 'error',
                emoji: '🚨',
                title: `Error Detail — ${entry.id}`,
                message: `**Source:** \`${entry.source}\` • <t:${Math.floor(entry.at / 1000)}:R>\n\`\`\`\n${entry.stack.slice(0, 1200)}\n\`\`\``
            }));
        }
    },
    {
        name: 'audit',
        aliases: [],
        module: 'logs_stats',
        group: 'logs_view',
        risk: 'low',
        ownerOnly: false,
        description: 'View paginated staff audit log',
        usage: '.audit [@user|ID] [page]',
        example: '.audit',
        async execute(message, rawArgs, client, member) {
            const tokens = (rawArgs || '').trim().split(/\s+/).filter(Boolean);
            const isNum = tokens[0] && /^\d{1,3}$/.test(tokens[0]);
            const userFilter = isNum ? null : tokens[0] || null;
            const page = isNum ? parseInt(tokens[0], 10) : (parseInt(tokens[1] || '1', 10) || 1);
            const items = botState.getAuditLogs(userFilter).map(a =>
                `\`${a.action}\` • By <@${a.actorId}> • ${Formatters.escapeMarkdown(a.details, 60)} • <t:${Math.floor(a.at / 1000)}:R>`
            );
            return message.reply(buildPaginatedContainer({
                title: 'Staff Audit Log',
                emoji: '📋',
                items,
                page,
                kind: 'audit',
                actorId: member.id,
                emptyText: 'No audit entries recorded.',
                thumbnailUrl: ui.resolveThumbnail({ guild: message.guild, client })
            }));
        }
    },
    {
        name: 'dbstats',
        aliases: [],
        module: 'logs_stats',
        group: 'logs_view',
        risk: 'low',
        ownerOnly: false,
        description: 'View database size, record counts, and last backup time',
        usage: '.dbstats',
        example: '.dbstats',
        async execute(message) {
            const dbDir = path.join(__dirname, '..', 'database');
            let totalBytes = 0, fileCount = 0;
            if (fs.existsSync(dbDir)) {
                for (const f of fs.readdirSync(dbDir)) {
                    if (f.endsWith('.json')) {
                        fileCount++;
                        totalBytes += fs.statSync(path.join(dbDir, f)).size;
                    }
                }
            }
            const lastBk = botState.lastBackupAt ? `<t:${Math.floor(botState.lastBackupAt / 1000)}:R>` : '`Never`';
            return message.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: '🗄️',
                title: 'Database Statistics',
                message: ui.createBlockquoteList([
                    `**JSON Files:** \`${fileCount}\` • **Total Size:** \`${(totalBytes / 1024).toFixed(1)} KB\``,
                    `**Staff:** \`${access.listStaff().length}\` • **Global No-Prefix:** \`${npGrants.list().length}\``,
                    `**Blacklisted:** \`${botState.listBlacklist().length}\` • **Active Premium:** \`${PremiumManager.listAllActivePremium().length}\``,
                    `**Last Backup:** ${lastBk}`
                ])
            }));
        }
    },
    {
        name: 'customer',
        aliases: [],
        module: 'user_tools',
        group: 'user_tools',
        risk: 'low',
        ownerOnly: false,
        description: 'View customer CRM profile, subscriptions, orders & entitlements',
        usage: '.customer <info|subscriptions|orders|premium> <@user|ID>',
        example: '.customer info 100000000000000001',
        async execute(message, rawArgs, client, member) {
            const { handleCustomer } = require('../prefix/handler');
            if (typeof handleCustomer === 'function') {
                return await handleCustomer(message, rawArgs, client, member);
            }
            return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Unavailable', message: 'Customer handler unavailable.' }));
        }
    },
    {
        name: 'cmdaudit',
        aliases: [],
        module: 'owner_only',
        group: 'owner_only',
        risk: 'low',
        ownerOnly: true,
        description: 'Audit disk command files, registry, and help panels for mismatches (Owner only)',
        usage: '.cmdaudit',
        example: '.cmdaudit',
        async execute(message, _rawArgs, _client, member) {
            if (!access.isOwner(member.id)) {
                return message.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can run `.cmdaudit`.' }));
            }
            const commandRegistry = require('./commandRegistry');
            const audit = commandRegistry.runCompletenessAudit();
            const c = audit.counts;
            const lines = [
                `**Registry Total:** \`${c.total}\` (Public: \`${c.publicCount}\` • Team: \`${c.teamCount}\` • Slash: \`${c.slashCount}\` • Prefix-Only: \`${c.prefixOnlyCount}\`)`,
                `**Public Help Modules:** ${audit.publicModules.map(m => `${m.label} (${m.count})`).join(', ')}`,
                `**Staff Help Modules:** ${audit.staffModules.map(m => `${m.label} (${m.count})`).join(', ')}`,
                `**Mismatches:** \`${audit.mismatches.length}\`${audit.mismatches.length ? `\n${audit.mismatches.map(x => `• ${x}`).join('\n')}` : ' (Zero mismatches)'}`
            ];
            return message.reply(ui.createStatusContainerPayload({
                state: audit.ok ? 'success' : 'warning',
                emoji: '🔍',
                title: `Command Completeness Audit — ${audit.ok ? 'PASS' : 'MISMATCHES FOUND'}`,
                message: ui.createBlockquoteList(lines)
            }));
        }
    }
];

function buildStaffPanelPayload(ownerId, targetId, selectedGroups, presetLabel = 'custom') {
    const container = ui.createContainer(ui.uiConfig.colors.primary);
    container.addTextDisplayComponents(ui.createHeader('🔐', 'Staff Permission Panel'));
    container.addTextDisplayComponents(new ui.TextDisplayBuilder().setContent(
        `Managing permissions for <@${targetId}> (\`${targetId}\`)\n` +
        `**Current Preset:** \`${presetLabel}\`\n` +
        `**Selected Groups:** \`${selectedGroups.join(', ') || 'none'}\`\n` +
        `-# Panel expires in \`2m\`. Only <@${ownerId}> can control it.`
    ));
    container.addSeparatorComponents(ui.createSeparator());

    const select = new ui.StringSelectMenuBuilder()
        .setCustomId(`staffpanel:select:${ownerId}:${targetId}`)
        .setPlaceholder('Select permission groups...')
        .setMinValues(0)
        .setMaxValues(ASSIGNABLE_GROUPS.length)
        .addOptions(ASSIGNABLE_GROUPS.map(g => ({
            label: PERMISSION_GROUPS[g].label,
            value: g,
            description: PERMISSION_GROUPS[g].description.slice(0, 100),
            default: selectedGroups.includes(g)
        })));
    container.addActionRowComponents(new ui.ActionRowBuilder().addComponents(select));
    container.addActionRowComponents(new ui.ActionRowBuilder().addComponents(
        new ui.ButtonBuilder().setCustomId(`staffpanel:save:${ownerId}:${targetId}`).setLabel('Save').setStyle(ui.ButtonStyle.Success),
        new ui.ButtonBuilder().setCustomId(`staffpanel:reset:${ownerId}:${targetId}`).setLabel('Reset (Helper)').setStyle(ui.ButtonStyle.Secondary)
    ));
    container.addTextDisplayComponents(ui.createFooter());
    return ui.buildV2Payload(container);
}

function buildNpGrantCard({ target, actorId, record, durationLabel = 'Lifetime', extended = false }) {
    const avatarUrl = typeof target?.displayAvatarURL === 'function' ? target.displayAvatarURL({ size: 256 }) : null;
    const ts = record?.expiresAt ? Math.floor(record.expiresAt / 1000) : null;
    const expiresLine = ts ? `<t:${ts}:F> • <t:${ts}:R>` : 'Never';
    const title = extended ? 'No-Prefix Extended' : 'No-Prefix Granted';

    const container = ui.createContainer(ui.uiConfig.colors.success);
    const body = [
        `## ⚡ | ${title}`,
        '',
        `> ✅ » **User:** <@${target.id}>  \`${target.id}\``,
        `> ⚡ » **Scope:** Global (all servers)`,
        `> ⏱️ » **Duration:** \`${durationLabel}\``,
        `> 📅 » **Expires:** ${expiresLine}`,
        `> 🛡️ » **Granted by:** <@${actorId}>`,
        '',
        '-# Applies instantly. Works for public commands only.'
    ].join('\n');

    const section = ui.createTrackSection(body, avatarUrl);
    if (typeof section.setThumbnailAccessory === 'function') {
        container.addSectionComponents(section);
    } else {
        container.addTextDisplayComponents(section);
    }

    container.addSeparatorComponents(ui.createSeparator());
    container.addActionRowComponents(new ui.ActionRowBuilder().addComponents(
        new ui.ButtonBuilder().setCustomId(`np_action:revoke:${actorId}:${target.id}`).setLabel('Revoke').setStyle(ui.ButtonStyle.Danger),
        new ui.ButtonBuilder().setCustomId(`np_action:status:${actorId}:${target.id}`).setLabel('View Status').setStyle(ui.ButtonStyle.Secondary),
        new ui.ButtonBuilder().setCustomId(`np_action:extend:${actorId}:${target.id}`).setLabel('Extend (+7d)').setStyle(ui.ButtonStyle.Primary)
    ));
    container.addSeparatorComponents(ui.createSeparator());
    container.addTextDisplayComponents(new ui.TextDisplayBuilder().setContent(`-# Staff Panel · Powered By ${ui.uiConfig.brandName}`));
    return ui.buildV2Payload(container);
}

const TEAM_COMMAND_MAP = new Map();
for (const cmd of TEAM_COMMANDS) {
    TEAM_COMMAND_MAP.set(cmd.name.toLowerCase(), cmd);
    for (const alias of (cmd.aliases || [])) {
        TEAM_COMMAND_MAP.set(alias.toLowerCase(), cmd);
    }
}

async function handleTeamCommandInteraction(interaction, client) {
    const customId = interaction.customId;
    if (customId.startsWith('np_action:')) {
        const [, action, actorId, targetId] = customId.split(':');
        const permCheck = access.checkAccess(interaction.user.id, 'np');
        if (!permCheck.allowed) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Missing Permission', message: `Missing permission: \`${permCheck.missingGroup}\``, ephemeral: true }));
        }
        if (actorId && actorId !== interaction.user.id && !access.isOwner(interaction.user.id)) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Not Your Action', message: 'Only the requester or a Bot Owner can use these controls.', ephemeral: true }));
        }
        const target = await resolveUserSafely(client, targetId) || { id: targetId };
        if (action === 'revoke') {
            const res = npGrants.revoke(targetId);
            access.logTeamAction('np_revoke_btn', interaction.user.id, `Revoked global no-prefix for ${targetId}`, interaction.guild?.id);
            return interaction.update(ui.createStatusContainerPayload({
                state: res.ok ? 'success' : 'warning',
                emoji: '⚡',
                title: res.ok ? 'No-Prefix Revoked' : 'Not Active',
                message: res.ok ? `Revoked global no-prefix from <@${targetId}> (\`${targetId}\`).` : res.message
            }));
        }
        if (action === 'status') {
            const rec = npGrants.getGrant(targetId);
            const selfOn = npGrants.isSelfEnabled(targetId);
            return interaction.reply(ui.createStatusContainerPayload({
                state: 'info',
                emoji: '⚡',
                title: 'No-Prefix Status',
                ephemeral: true,
                message: ui.createBlockquoteList([
                    `**User:** <@${targetId}> (\`${targetId}\`)`,
                    `**Global Grant:** ${rec ? '🟢 Active' : '🔴 None'}`,
                    `**Expires:** ${rec ? (rec.expiresAt ? `<t:${Math.floor(rec.expiresAt / 1000)}:F> • <t:${Math.floor(rec.expiresAt / 1000)}:R>` : 'Never') : '`N/A`'}`,
                    `**User Self-Toggle:** \`${selfOn ? 'ON' : 'OFF'}\``
                ])
            }));
        }
        if (action === 'extend') {
            const res = npGrants.grant(targetId, '7d', interaction.user.id);
            if (!res.ok) {
                return interaction.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Extend Failed', message: res.message, ephemeral: true }));
            }
            access.logTeamAction('np_extend_btn', interaction.user.id, `Extended global no-prefix (+7d) for ${targetId}`, interaction.guild?.id);
            const durationLabel = res.record.expiresAt ? '+7d' : 'Lifetime';
            return interaction.update(buildNpGrantCard({ target, actorId: interaction.user.id, record: res.record, durationLabel, extended: true }));
        }
    }

    if (customId.startsWith('team_cancel:')) {
        const actorId = customId.split(':')[1];
        if (actorId !== interaction.user.id) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Not Your Action', message: 'Only the requester can cancel this.', ephemeral: true }));
        }
        return interaction.update(ui.createStatusContainerPayload({ state: 'info', title: 'Cancelled', message: 'Action was cancelled.' }));
    }

    if (customId.startsWith('staffpanel:')) {
        const [, action, ownerId, targetId] = customId.split(':');
        if (!access.isOwner(interaction.user.id)) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Only **Bot Owners** can modify staff permissions.', ephemeral: true }));
        }
        if (ownerId !== interaction.user.id) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Not Your Panel', message: 'Only the owner who opened this panel can control it.', ephemeral: true }));
        }
        const panelKey = `${ownerId}:${targetId}`;
        const state = pendingStaffPanels.get(panelKey);
        if (!state || Date.now() > state.expiresAt) {
            pendingStaffPanels.delete(panelKey);
            return interaction.update(ui.createStatusContainerPayload({ state: 'warning', title: 'Panel Expired', message: 'This staff permission panel expired after 2 minutes.' }));
        }
        if (action === 'select') {
            state.selectedGroups = Array.isArray(interaction.values) ? [...interaction.values] : [];
            return interaction.update(buildStaffPanelPayload(ownerId, targetId, state.selectedGroups, 'pending save'));
        }
        if (action === 'save') {
            const res = access.setStaffGroups(targetId, state.selectedGroups, interaction.user.id);
            pendingStaffPanels.delete(panelKey);
            return interaction.update(ui.createStatusContainerPayload({
                state: res.ok ? 'success' : 'warning',
                emoji: '🔐',
                title: res.ok ? 'Permissions Saved' : 'Save Failed',
                message: res.ok ? `Updated groups for <@${targetId}>: \`${res.perms.groups.join(', ') || 'none'}\`` : res.message
            }));
        }
        if (action === 'reset') {
            const res = access.setPreset(targetId, 'helper', interaction.user.id);
            pendingStaffPanels.delete(panelKey);
            return interaction.update(ui.createStatusContainerPayload({
                state: res.ok ? 'success' : 'warning',
                emoji: '🔐',
                title: res.ok ? 'Permissions Reset' : 'Reset Failed',
                message: res.ok ? `Reset <@${targetId}> to preset \`helper\`.` : res.message
            }));
        }
    }

    if (customId.startsWith('team_confirm:')) {
        const token = customId.slice('team_confirm:'.length);
        const [, actorId] = token.split(':');
        if (!access.isTeam(interaction.user.id) || actorId !== interaction.user.id) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'You cannot confirm this action.', ephemeral: true }));
        }
        const entry = pendingConfirmations.get(token);
        if (!entry || Date.now() > entry.expiresAt) {
            pendingConfirmations.delete(token);
            return interaction.update(ui.createStatusContainerPayload({ state: 'warning', title: 'Expired', message: 'This confirmation has expired.' }));
        }
        const permCheck = access.checkAccess(interaction.user.id, entry.commandName);
        if (!permCheck.allowed) {
            pendingConfirmations.delete(token);
            return interaction.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Missing Permission', message: `Missing permission: \`${permCheck.missingGroup}\``, ephemeral: true }));
        }
        pendingConfirmations.delete(token);
        const resultMsg = await entry.onConfirm();
        return interaction.update(ui.createStatusContainerPayload({ state: 'success', title: 'Confirmed', message: resultMsg }));
    }

    if (customId.startsWith('team_page:')) {
        const [, kind, pageStr, actorId] = customId.split(':');
        if (!access.isTeam(interaction.user.id)) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'error', title: 'No Permission', message: 'Restricted to Staff & Owners.', ephemeral: true }));
        }
        if (actorId && actorId !== interaction.user.id) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'warning', title: 'Not Your Menu', message: 'Only the requester can paginate this list.', ephemeral: true }));
        }
        const kindCheck = access.checkAccess(interaction.user.id, kind);
        if (!kindCheck.allowed) {
            return interaction.reply(ui.createStatusContainerPayload({ state: 'error', title: 'Missing Permission', message: `Missing permission: \`${kindCheck.missingGroup}\``, ephemeral: true }));
        }
        const page = parseInt(pageStr, 10) || 1;
        let items = [];
        let title = 'Directory';
        let emoji = '📋';
        let emptyText = 'No entries.';
        if (kind === 'staff') {
            title = 'Bot Staff Directory'; emoji = '🛡️';
            items = access.listStaff().map(s => `<@${s.userId}> (\`${s.userId}\`) • Added by <@${s.addedBy}> on \`${new Date(s.addedAt).toISOString().slice(0, 10)}\``);
        } else if (kind === 'premium') {
            const payload = await buildActivePremiumListPayload({
                client,
                guild: interaction.guild,
                page,
                actorId
            });
            return interaction.update(payload);
        } else if (kind === 'blacklist') {
            title = 'Blacklist Directory'; emoji = '⛔';
            items = botState.listBlacklist().map(b => `[${b.type.toUpperCase()}] \`${b.id}\` • ${Formatters.escapeMarkdown(b.reason, 50)} • By <@${b.addedBy}> (\`${new Date(b.addedAt).toISOString().slice(0, 10)}\`)`);
        } else if (kind === 'guilds') {
            title = 'Connected Servers'; emoji = '🌐';
            items = Array.from(client?.guilds?.cache?.values() || []).map(g => `**${Formatters.escapeMarkdown(g.name, 40)}** (\`${g.id}\`) • \`${g.memberCount || 0}\` members • ${PremiumManager.isPremiumGuild(g.id) ? '💎' : 'Free'} • Owner: \`${g.ownerId}\``);
        } else if (kind === 'perms') {
            title = 'Team Command Permissions Registry'; emoji = '🔐';
            items = TEAM_COMMANDS.map(c =>
                `\`${c.name}\` • Group: \`${c.group}\` • Risk: \`${c.risk}\` • ${c.ownerOnly ? '👑 Owner-Only' : '🛡️ Staff-Assignable'}`
            );
        } else if (kind === 'np') {
            title = 'Global No-Prefix Grants'; emoji = '⚡';
            items = npGrants.list().map(g =>
                `<@${g.userId}> (\`${g.userId}\`) • ${g.expiresAt ? `Expires <t:${Math.floor(g.expiresAt / 1000)}:R>` : '`Lifetime`'} • By <@${g.grantedBy}> (\`${new Date(g.grantedAt).toISOString().slice(0, 10)}\`)`
            );
        } else if (kind === 'cmdlogs') {
            title = 'Recent Command Logs'; emoji = '📜';
            items = botState.getCommandLogs().map(l =>
                `\`${l.command}\` • User: <@${l.userId}> • Guild: \`${l.guildId}\` • <t:${Math.floor(l.at / 1000)}:R>`
            );
        } else if (kind === 'audit') {
            title = 'Staff Audit Log'; emoji = '📋';
            items = botState.getAuditLogs().map(a =>
                `\`${a.action}\` • By <@${a.actorId}> • ${Formatters.escapeMarkdown(a.details, 60)} • <t:${Math.floor(a.at / 1000)}:R>`
            );
        } else if (kind === 'musicstatus') {
            title = 'Active Music Players'; emoji = ui.uiConfig.emojis.music;
            const VoiceStateManager = require('../src/VoiceStateManager');
            items = Array.from(client?.players?.entries() || []).map(([gId, p]) => {
                const posSec = Math.floor((p.lavalinkPlayer?.position || p.lastPlaybackPosition || 0) / 1000);
                const listeners = p.voiceChannel ? VoiceStateManager.getHumanListenerCount(p.guild, p.voiceChannel.id, p.voiceChannel) : 0;
                return `**${Formatters.escapeMarkdown(p.guild?.name || gId, 25)}** • VC: \`${p.voiceChannel?.name || 'N/A'}\` • Queue: \`${p.queue?.length || 0}\` • Listeners: \`${listeners}\` (\`${Formatters.formatDuration(posSec)}\`)`;
            });
        }
        return interaction.update(buildPaginatedContainer({ title, emoji, items, page, kind, actorId, emptyText, thumbnailUrl: ui.resolveThumbnail({ guild: interaction.guild, client }) }));
    }
}

module.exports = {
    TEAM_COMMANDS,
    TEAM_COMMAND_MAP,
    handleTeamCommandInteraction
};
