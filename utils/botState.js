/**
 * Swarika™ — Persistent Bot Control & Blacklist Store
 * Manages maintenance mode, custom activity status, and user/server blacklists.
 */

const fs = require('fs');
const path = require('path');
const Logger = require('../src/utils/Logger');

const DB_PATH = path.join(__dirname, '..', 'database', 'botControl.json');

class BotStateStore {
    constructor() {
        this.maintenance = { enabled: false, updatedBy: null, updatedAt: null };
        this.activity = null; // { name, type }
        this.blacklistedUsers = new Map();
        this.blacklistedServers = new Map();
        this.badges = new Map();           // userId -> string[]
        this.disabledCommands = new Map(); // cmd -> { reason, disabledBy, disabledAt }
        this.cooldowns = new Map();        // cmd -> seconds
        this.defaultPrefix = '.';
        this.lastBackupAt = null;
        this.cmdLogs = [];   // max 200
        this.errorLogs = []; // max 100
        this.auditLogs = []; // max 200
        this.load();
    }

    load() {
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            if (!fs.existsSync(DB_PATH)) {
                this.save();
                return;
            }
            const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
            if (data.maintenance && typeof data.maintenance === 'object') {
                this.maintenance = {
                    enabled: Boolean(data.maintenance.enabled),
                    updatedBy: data.maintenance.updatedBy || null,
                    updatedAt: data.maintenance.updatedAt || null
                };
            }
            if (data.activity && data.activity.name) {
                this.activity = {
                    name: String(data.activity.name).slice(0, 128),
                    type: String(data.activity.type || 'LISTENING').toUpperCase()
                };
            }
            this.blacklistedUsers.clear();
            for (const [id, rec] of Object.entries(data.blacklist?.users || {})) {
                this.blacklistedUsers.set(String(id), rec);
            }
            this.blacklistedServers.clear();
            for (const [id, rec] of Object.entries(data.blacklist?.servers || {})) {
                this.blacklistedServers.set(String(id), rec);
            }
            this.badges.clear();
            for (const [id, arr] of Object.entries(data.badges || {})) {
                if (Array.isArray(arr)) this.badges.set(String(id), [...new Set(arr.map(String))]);
            }
            this.disabledCommands.clear();
            for (const [cmd, rec] of Object.entries(data.disabledCommands || {})) {
                this.disabledCommands.set(String(cmd).toLowerCase(), rec);
            }
            this.cooldowns.clear();
            for (const [cmd, sec] of Object.entries(data.cooldowns || {})) {
                const n = Number(sec);
                if (!isNaN(n) && n >= 0) this.cooldowns.set(String(cmd).toLowerCase(), n);
            }
            if (typeof data.defaultPrefix === 'string' && data.defaultPrefix.trim()) {
                this.defaultPrefix = data.defaultPrefix.trim().slice(0, 5);
            }
            this.lastBackupAt = data.lastBackupAt ? Number(data.lastBackupAt) : null;
            this.cmdLogs = Array.isArray(data.cmdLogs) ? data.cmdLogs.slice(-200) : [];
            this.errorLogs = Array.isArray(data.errorLogs) ? data.errorLogs.slice(-100) : [];
            this.auditLogs = Array.isArray(data.auditLogs) ? data.auditLogs.slice(-200) : [];
        } catch (err) {
            Logger.error('BotState', 'Failed to load botControl.json', err);
        }
    }

    _buildPayload() {
        return {
            maintenance: this.maintenance,
            activity: this.activity,
            blacklist: {
                users: Object.fromEntries(this.blacklistedUsers.entries()),
                servers: Object.fromEntries(this.blacklistedServers.entries())
            },
            badges: Object.fromEntries(this.badges.entries()),
            disabledCommands: Object.fromEntries(this.disabledCommands.entries()),
            cooldowns: Object.fromEntries(this.cooldowns.entries()),
            defaultPrefix: this.defaultPrefix,
            lastBackupAt: this.lastBackupAt,
            cmdLogs: this.cmdLogs.slice(-200),
            errorLogs: this.errorLogs.slice(-100),
            auditLogs: this.auditLogs.slice(-200)
        };
    }

    save() {
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            const dir = path.dirname(DB_PATH);
            fs.promises.mkdir(dir, { recursive: true })
                .then(() => fs.promises.writeFile(DB_PATH, JSON.stringify(this._buildPayload(), null, 2), 'utf8'))
                .catch(err => Logger.error('BotState', 'Failed to save botControl.json', err));
        }, 250);
        if (this._saveTimer.unref) this._saveTimer.unref();
    }

    saveSync() {
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(DB_PATH, JSON.stringify(this._buildPayload(), null, 2), 'utf8');
        } catch (err) {
            Logger.error('BotState', 'Failed to save botControl.json synchronously', err);
        }
    }

    isMaintenanceMode() {
        return Boolean(this.maintenance?.enabled);
    }

    setMaintenanceMode(enabled, actorId = null) {
        this.maintenance = {
            enabled: Boolean(enabled),
            updatedBy: actorId ? String(actorId) : null,
            updatedAt: Date.now()
        };
        this.save();
        return this.maintenance.enabled;
    }

    getActivity() {
        return this.activity ? { ...this.activity } : null;
    }

    setActivity(name, type = 'LISTENING') {
        const cleanName = String(name || '').trim().slice(0, 128);
        if (!cleanName) return null;
        const validTypes = ['PLAYING', 'LISTENING', 'WATCHING', 'COMPETING'];
        const upper = String(type || 'LISTENING').toUpperCase();
        const resolvedType = validTypes.includes(upper) ? upper : 'LISTENING';
        this.activity = { name: cleanName, type: resolvedType };
        this.save();
        return this.activity;
    }

    isBlacklistedUser(userId) {
        return userId ? this.blacklistedUsers.has(String(userId)) : false;
    }

    isBlacklistedGuild(guildId) {
        return guildId ? this.blacklistedServers.has(String(guildId)) : false;
    }

    addBlacklist(type, id, reason, addedBy) {
        const cleanId = String(id).trim();
        const record = {
            id: cleanId,
            type,
            reason: String(reason || 'No reason provided').slice(0, 200),
            addedBy: String(addedBy || 'unknown'),
            addedAt: Date.now()
        };
        if (type === 'server') {
            this.blacklistedServers.set(cleanId, record);
        } else {
            this.blacklistedUsers.set(cleanId, record);
        }
        this.save();
        return record;
    }

    removeBlacklist(id) {
        const cleanId = String(id).trim();
        let removed = false;
        if (this.blacklistedUsers.delete(cleanId)) removed = true;
        if (this.blacklistedServers.delete(cleanId)) removed = true;
        if (removed) this.save();
        return removed;
    }

    listBlacklist() {
        return [
            ...Array.from(this.blacklistedServers.values()),
            ...Array.from(this.blacklistedUsers.values())
        ].sort((a, b) => b.addedAt - a.addedAt);
    }

    // Badges
    getBadges(userId) {
        return [...(this.badges.get(String(userId)) || [])];
    }

    addBadge(userId, badge) {
        const uid = String(userId).trim();
        const b = String(badge).trim();
        const list = this.getBadges(uid);
        if (!list.some(x => x.toLowerCase() === b.toLowerCase())) {
            list.push(b);
            this.badges.set(uid, list);
            this.save();
        }
        return list;
    }

    removeBadge(userId, badge) {
        const uid = String(userId).trim();
        const b = String(badge).trim().toLowerCase();
        const list = this.getBadges(uid).filter(x => x.toLowerCase() !== b);
        if (list.length === 0) this.badges.delete(uid);
        else this.badges.set(uid, list);
        this.save();
        return list;
    }

    listBadges() {
        return Array.from(this.badges.entries()).map(([userId, badges]) => ({ userId, badges }));
    }

    // Command toggle & cooldowns & default prefix
    setCommandDisabled(cmd, disabled, reason = '', actorId = null) {
        const key = String(cmd).toLowerCase().trim();
        if (disabled) {
            this.disabledCommands.set(key, {
                reason: String(reason || 'Temporarily disabled by bot staff.').slice(0, 200),
                disabledBy: actorId ? String(actorId) : null,
                disabledAt: Date.now()
            });
        } else {
            this.disabledCommands.delete(key);
        }
        this.save();
    }

    getDisabledCommand(cmd) {
        return this.disabledCommands.get(String(cmd || '').toLowerCase().trim()) || null;
    }

    setCooldown(cmd, seconds) {
        const key = String(cmd).toLowerCase().trim();
        const sec = Math.max(0, Number(seconds) || 0);
        this.cooldowns.set(key, sec);
        this.save();
        return sec;
    }

    getCooldownMs(cmd, defaultMs = 0) {
        const key = String(cmd || '').toLowerCase().trim();
        return this.cooldowns.has(key) ? this.cooldowns.get(key) * 1000 : defaultMs;
    }

    getDefaultPrefix() {
        return this.defaultPrefix || '.';
    }

    setDefaultPrefix(prefix) {
        const clean = String(prefix || '').trim().slice(0, 5);
        if (!clean) return null;
        this.defaultPrefix = clean;
        this.save();
        return this.defaultPrefix;
    }

    setLastBackupAt(ts = Date.now()) {
        this.lastBackupAt = ts;
        this.save();
    }

    // Command, Error, and Audit logs
    recordCommandUse(userId, guildId, command) {
        this.cmdLogs.push({ userId: String(userId), guildId: String(guildId || 'DM'), command: String(command), at: Date.now() });
        if (this.cmdLogs.length > 200) this.cmdLogs = this.cmdLogs.slice(-200);
    }

    getUserCommandCount(userId) {
        const uid = String(userId);
        return this.cmdLogs.filter(l => l.userId === uid).length;
    }

    getCommandLogs(filter = null) {
        const list = [...this.cmdLogs].reverse();
        if (!filter) return list;
        const f = String(filter).toLowerCase().replace(/[<@!>]/g, '').trim();
        return list.filter(l => l.userId === f || l.guildId === f || l.command.toLowerCase() === f);
    }

    recordError(source, errOrMsg) {
        const crypto = require('crypto');
        const id = crypto.randomBytes(3).toString('hex');
        const message = typeof errOrMsg === 'string' ? errOrMsg : (errOrMsg?.message || 'Unknown error');
        const stack = typeof errOrMsg === 'object' && errOrMsg?.stack ? String(errOrMsg.stack).slice(0, 1500) : String(message);
        const entry = { id, source: String(source || 'Bot'), message: String(message).slice(0, 300), stack, at: Date.now() };
        this.errorLogs.push(entry);
        if (this.errorLogs.length > 100) this.errorLogs = this.errorLogs.slice(-100);
        this.save();
        return id;
    }

    getErrorLogs(count = 10) {
        const n = Math.max(1, Math.min(50, Number(count) || 10));
        return [...this.errorLogs].reverse().slice(0, n);
    }

    getErrorById(errorId) {
        const clean = String(errorId || '').trim().toLowerCase();
        return this.errorLogs.find(e => e.id.toLowerCase() === clean) || null;
    }

    recordAudit(action, actorId, details, guildId = null) {
        this.auditLogs.push({
            action: String(action),
            actorId: String(actorId),
            details: String(details).slice(0, 300),
            guildId: String(guildId || 'DM/Global'),
            at: Date.now()
        });
        if (this.auditLogs.length > 200) this.auditLogs = this.auditLogs.slice(-200);
    }

    getAuditLogs(userFilter = null) {
        const list = [...this.auditLogs].reverse();
        if (!userFilter) return list;
        const f = String(userFilter).replace(/[<@!>]/g, '').trim();
        return list.filter(a => a.actorId === f || a.details.includes(f));
    }
}

module.exports = new BotStateStore();
