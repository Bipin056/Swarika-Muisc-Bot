/**
 * Swarika™ — Centralized Owner, Staff & No-Prefix Access Manager
 * - Owners are loaded ONLY from .env (OWNER_IDS / OWNER_ID / BOT_OWNER_ID) and cannot be removed.
 * - Staff and per-user no-prefix preferences are persisted in database/teamStaff.json and cached in memory.
 */

const fs = require('fs');
const path = require('path');
const Logger = require('../src/utils/Logger');

const DB_PATH = path.join(__dirname, '..', 'database', 'teamStaff.json');
const { PERMISSION_GROUPS, ASSIGNABLE_GROUPS, PERMISSION_PRESETS } = require('../config/permissions');

class AccessManager {
    constructor() {
        this.staffCache = new Map(); // userId -> { userId, addedBy, addedAt }
        this.staffPerms = new Map(); // userId -> { preset, groups: [], allow: [], deny: [] }
        this.noPrefixPrefs = new Map(); // userId -> boolean (default true)
        this.load();
    }

    getOwnerIds() {
        const raw = [
            process.env.OWNER_IDS || '',
            process.env.OWNER_ID || '',
            process.env.BOT_OWNER_ID || ''
        ].join(',');

        const ids = new Set();
        for (const part of raw.split(/[\s,;]+/)) {
            const clean = part.trim();
            if (/^\d{15,22}$/.test(clean)) {
                ids.add(clean);
            }
        }
        // Fallback from config if env wasn't populated
        try {
            const cfgOwner = require('../config')?.bot?.ownerId;
            if (cfgOwner && /^\d{15,22}$/.test(String(cfgOwner).trim())) {
                ids.add(String(cfgOwner).trim());
            }
        } catch (_) {}
        return ids;
    }

    isOwner(userId) {
        if (!userId) return false;
        return this.getOwnerIds().has(String(userId).trim());
    }

    isStaff(userId) {
        if (!userId) return false;
        return this.staffCache.has(String(userId).trim());
    }

    isTeam(userId) {
        return this.isOwner(userId) || this.isStaff(userId);
    }

    load() {
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            if (!fs.existsSync(DB_PATH)) {
                fs.writeFileSync(DB_PATH, JSON.stringify({ staff: {}, perms: {}, noPrefixPrefs: {} }, null, 2), 'utf8');
                return;
            }
            const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
            this.staffCache.clear();
            this.staffPerms.clear();
            this.noPrefixPrefs.clear();

            for (const [uid, rec] of Object.entries(parsed.staff || {})) {
                if (/^\d{15,22}$/.test(uid)) {
                    this.staffCache.set(uid, {
                        userId: uid,
                        addedBy: rec.addedBy || 'unknown',
                        addedAt: Number(rec.addedAt) || Date.now()
                    });
                }
            }
            for (const [uid, p] of Object.entries(parsed.perms || {})) {
                if (/^\d{15,22}$/.test(uid) && this.staffCache.has(uid)) {
                    this.staffPerms.set(uid, {
                        preset: String(p.preset || 'helper'),
                        groups: Array.isArray(p.groups) ? p.groups.filter(g => ASSIGNABLE_GROUPS.includes(g)) : [],
                        allow: Array.isArray(p.allow) ? [...new Set(p.allow.map(c => String(c).toLowerCase()))] : [],
                        deny: Array.isArray(p.deny) ? [...new Set(p.deny.map(c => String(c).toLowerCase()))] : []
                    });
                }
            }
            for (const [uid, val] of Object.entries(parsed.noPrefixPrefs || {})) {
                this.noPrefixPrefs.set(String(uid), Boolean(val));
            }
        } catch (err) {
            Logger.error('Access', 'Failed to load teamStaff.json', err);
        }
    }

    save() {
        const payload = {
            staff: Object.fromEntries(this.staffCache.entries()),
            perms: Object.fromEntries(this.staffPerms.entries()),
            noPrefixPrefs: Object.fromEntries(this.noPrefixPrefs.entries())
        };
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(DB_PATH, JSON.stringify(payload, null, 2), 'utf8');
        } catch (err) {
            Logger.error('Access', 'Failed to save teamStaff.json', err);
        }
    }

    _buildPresetRecord(presetKey = 'helper') {
        const key = String(presetKey || 'helper').toLowerCase();
        const def = PERMISSION_PRESETS[key] || PERMISSION_PRESETS.helper;
        return {
            preset: PERMISSION_PRESETS[key] ? key : 'helper',
            groups: [...def.groups],
            allow: [...def.allow],
            deny: [...def.deny]
        };
    }

    getStaffPermissions(userId) {
        const clean = String(userId || '').trim();
        if (!this.staffPerms.has(clean)) {
            return this._buildPresetRecord('helper');
        }
        const rec = this.staffPerms.get(clean);
        return {
            preset: rec.preset,
            groups: [...rec.groups],
            allow: [...rec.allow],
            deny: [...rec.deny]
        };
    }

    addStaff(targetId, addedById, presetName = 'helper') {
        const cleanId = String(targetId || '').replace(/[<@!>]/g, '').trim();
        if (!/^\d{15,22}$/.test(cleanId)) {
            return { ok: false, message: 'Invalid Discord user ID.' };
        }
        if (this.isOwner(cleanId)) {
            return { ok: false, message: `<@${cleanId}> is already a Bot Owner.` };
        }
        if (this.staffCache.has(cleanId)) {
            return { ok: false, message: `<@${cleanId}> is already in the Staff list.` };
        }
        const presetKey = String(presetName || 'helper').toLowerCase();
        if (!PERMISSION_PRESETS[presetKey]) {
            return { ok: false, message: `Unknown preset \`${presetName}\`. Valid presets: \`${Object.keys(PERMISSION_PRESETS).join('`, `')}\`.` };
        }
        const record = {
            userId: cleanId,
            addedBy: String(addedById || 'unknown'),
            addedAt: Date.now()
        };
        this.staffCache.set(cleanId, record);
        this.staffPerms.set(cleanId, this._buildPresetRecord(presetKey));
        this.save();
        this.logTeamAction('staff_add', addedById, `Added <@${cleanId}> (${cleanId}) as Staff with preset=${presetKey}`);
        return { ok: true, record, preset: presetKey };
    }

    removeStaff(targetId, removedById) {
        const cleanId = String(targetId || '').replace(/[<@!>]/g, '').trim();
        if (!/^\d{15,22}$/.test(cleanId)) {
            return { ok: false, message: 'Invalid Discord user ID.' };
        }
        if (this.isOwner(cleanId)) {
            return { ok: false, message: 'Bot Owners cannot be removed.' };
        }
        if (!this.staffCache.has(cleanId)) {
            return { ok: false, message: `<@${cleanId}> is not in the Staff list.` };
        }
        this.staffCache.delete(cleanId);
        this.staffPerms.delete(cleanId); // Delete all grants on removal
        this.save();
        this.logTeamAction('staff_remove', removedById, `Removed <@${cleanId}> (${cleanId}) from Staff and cleared all grants`);
        return { ok: true, userId: cleanId };
    }

    setPreset(targetId, presetName, actorId) {
        const cleanId = String(targetId || '').replace(/[<@!>]/g, '').trim();
        if (!this.isStaff(cleanId)) return { ok: false, message: `<@${cleanId}> is not a Staff member.` };
        const key = String(presetName || '').toLowerCase();
        if (!PERMISSION_PRESETS[key]) {
            return { ok: false, message: `Invalid preset \`${presetName}\`. Use \`helper\`, \`moderator\`, or \`manager\`.` };
        }
        this.staffPerms.set(cleanId, this._buildPresetRecord(key));
        this.save();
        this.logTeamAction('perms_preset', actorId, `Set preset=${key} for <@${cleanId}> (${cleanId})`);
        return { ok: true, perms: this.getStaffPermissions(cleanId) };
    }

    setStaffGroups(targetId, groups, actorId) {
        const cleanId = String(targetId || '').replace(/[<@!>]/g, '').trim();
        if (!this.isStaff(cleanId)) return { ok: false, message: `<@${cleanId}> is not a Staff member.` };
        const current = this.getStaffPermissions(cleanId);
        const validGroups = [...new Set((groups || []).filter(g => ASSIGNABLE_GROUPS.includes(g)))];
        let nextDeny = current.deny;
        try {
            const { TEAM_COMMAND_MAP } = require('../handlers/teamCommands');
            nextDeny = current.deny.filter(c => !validGroups.includes(TEAM_COMMAND_MAP.get(c)?.group));
        } catch (_) {}
        this.staffPerms.set(cleanId, {
            preset: 'custom',
            groups: validGroups,
            allow: current.allow,
            deny: nextDeny
        });
        this.save();
        this.logTeamAction('perms_groups', actorId, `Updated groups=[${validGroups.join(', ')}] for <@${cleanId}> (${cleanId})`);
        return { ok: true, perms: this.getStaffPermissions(cleanId) };
    }

    grantPermission(targetId, permTarget, actorId, commandMap) {
        const cleanId = String(targetId || '').replace(/[<@!>]/g, '').trim();
        if (!this.isStaff(cleanId)) return { ok: false, message: `<@${cleanId}> is not a Staff member.` };
        const target = String(permTarget || '').toLowerCase().trim();
        if (!target) return { ok: false, message: 'Specify a permission group or command name.' };

        const current = this.getStaffPermissions(cleanId);
        if (target === 'owner_only') {
            return { ok: false, message: '`owner_only` permissions can never be granted to staff.' };
        }

        if (ASSIGNABLE_GROUPS.includes(target)) {
            if (!current.groups.includes(target)) current.groups.push(target);
            // Clear explicit denies for commands in this group
            if (commandMap) {
                current.deny = current.deny.filter(c => commandMap.get(c)?.group !== target);
            }
            current.preset = 'custom';
            this.staffPerms.set(cleanId, current);
            this.save();
            this.logTeamAction('perms_grant', actorId, `Granted group "${target}" to <@${cleanId}> (${cleanId})`);
            return { ok: true, kind: 'group', target, perms: this.getStaffPermissions(cleanId) };
        }

        const cmdDef = commandMap?.get(target);
        if (!cmdDef) {
            return { ok: false, message: `Unknown group or team command: \`${target}\`.` };
        }
        if (cmdDef.ownerOnly || cmdDef.group === 'owner_only') {
            return { ok: false, message: `\`${cmdDef.name}\` is **Owner-Only** and can never be granted to staff.` };
        }
        const canonical = cmdDef.name.toLowerCase();
        current.deny = current.deny.filter(c => c !== canonical);
        if (!current.allow.includes(canonical)) current.allow.push(canonical);
        current.preset = 'custom';
        this.staffPerms.set(cleanId, current);
        this.save();
        this.logTeamAction('perms_grant', actorId, `Granted command "${canonical}" to <@${cleanId}> (${cleanId})`);
        return { ok: true, kind: 'command', target: canonical, perms: this.getStaffPermissions(cleanId) };
    }

    revokePermission(targetId, permTarget, actorId, commandMap) {
        const cleanId = String(targetId || '').replace(/[<@!>]/g, '').trim();
        if (!this.isStaff(cleanId)) return { ok: false, message: `<@${cleanId}> is not a Staff member.` };
        const target = String(permTarget || '').toLowerCase().trim();
        if (!target) return { ok: false, message: 'Specify a permission group or command name.' };

        const current = this.getStaffPermissions(cleanId);
        if (ASSIGNABLE_GROUPS.includes(target)) {
            current.groups = current.groups.filter(g => g !== target);
            if (commandMap) {
                current.allow = current.allow.filter(c => commandMap.get(c)?.group !== target);
            }
            current.preset = 'custom';
            this.staffPerms.set(cleanId, current);
            this.save();
            this.logTeamAction('perms_revoke', actorId, `Revoked group "${target}" from <@${cleanId}> (${cleanId})`);
            return { ok: true, kind: 'group', target, perms: this.getStaffPermissions(cleanId) };
        }

        const cmdDef = commandMap?.get(target);
        if (!cmdDef) {
            return { ok: false, message: `Unknown group or team command: \`${target}\`.` };
        }
        const canonical = cmdDef.name.toLowerCase();
        current.allow = current.allow.filter(c => c !== canonical);
        if (!current.deny.includes(canonical)) current.deny.push(canonical);
        current.preset = 'custom';
        this.staffPerms.set(cleanId, current);
        this.save();
        this.logTeamAction('perms_revoke', actorId, `Revoked command "${canonical}" from <@${cleanId}> (${cleanId})`);
        return { ok: true, kind: 'command', target: canonical, perms: this.getStaffPermissions(cleanId) };
    }

    /**
     * Single source of truth for per-staff command authorization.
     */
    checkAccess(userId, commandName, commandDef = null) {
        if (!userId) return { allowed: false, missingGroup: 'team_access' };
        if (this.isOwner(userId)) return { allowed: true };
        if (!this.isStaff(userId)) return { allowed: false, missingGroup: 'team_access' };

        const cmdName = String(commandName || '').toLowerCase().trim();
        if (cmdName === 'shelp') return { allowed: true };

        let def = commandDef;
        if (!def) {
            try {
                const { TEAM_COMMAND_MAP } = require('../handlers/teamCommands');
                def = TEAM_COMMAND_MAP.get(cmdName) || null;
            } catch (_) {}
        }

        // Public commands (play, ping, stats, etc.) are allowed for staff
        if (!def) return { allowed: true };

        if (def.ownerOnly || def.group === 'owner_only') {
            return { allowed: false, missingGroup: 'owner_only' };
        }

        const canonical = String(def.name || cmdName).toLowerCase();
        const group = def.group || 'owner_only';
        const perms = this.getStaffPermissions(userId);

        if (perms.deny.includes(canonical)) {
            return { allowed: false, missingGroup: group };
        }
        if (perms.allow.includes(canonical)) {
            return { allowed: true };
        }
        if (perms.groups.includes(group)) {
            return { allowed: true };
        }
        return { allowed: false, missingGroup: group };
    }

    canUse(userId, commandName, commandDef = null) {
        return this.checkAccess(userId, commandName, commandDef).allowed;
    }

    listStaff() {
        return Array.from(this.staffCache.values()).sort((a, b) => a.addedAt - b.addedAt);
    }

    isNoPrefixEnabled(userId) {
        if (!this.isTeam(userId)) return false;
        const clean = String(userId).trim();
        if (!this.noPrefixPrefs.has(clean)) return true; // Default ON for team
        return this.noPrefixPrefs.get(clean) === true;
    }

    setNoPrefixEnabled(userId, enabled) {
        const clean = String(userId).trim();
        this.noPrefixPrefs.set(clean, Boolean(enabled));
        this.save();
        return Boolean(enabled);
    }

    async logTeamAction(action, actorId, details, guildId = null) {
        const msg = `[TeamAudit] action=${action} actor=${actorId} guild=${guildId || 'DM/Global'} details="${details}"`;
        Logger.info('TeamAudit', msg);
        try {
            require('./botState').recordAudit(action, actorId, details, guildId);
        } catch (_) {}

        const webhookUrl = process.env.TEAM_LOG_WEBHOOK_URL || process.env.ERROR_WEBHOOK_URL;
        if (!webhookUrl || !webhookUrl.startsWith('https://')) return;

        try {
            await fetch(webhookUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    embeds: [{
                        title: `🛡️ Team Action: ${action}`,
                        description: `**Actor:** <@${actorId}> (\`${actorId}\`)\n**Guild:** \`${guildId || 'Global'}\`\n**Details:** ${String(details).slice(0, 1000)}`,
                        color: 0x3B82F6,
                        timestamp: new Date().toISOString()
                    }]
                }),
                signal: AbortSignal.timeout(3000)
            }).catch(() => {});
        } catch (_) {}
    }
}

module.exports = new AccessManager();
