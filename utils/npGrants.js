/**
 * Swarika™ — Global No-Prefix Grant Manager
 * Persists in database/npGrants.json and caches in memory.
 * Grants apply across ALL servers for PUBLIC commands only.
 */

const fs = require('fs');
const path = require('path');
const Logger = require('../src/utils/Logger');
const PremiumManager = require('../src/PremiumManager');
const botState = require('./botState');

const DB_PATH = path.join(__dirname, '..', 'database', 'npGrants.json');

class NoPrefixGrantManager {
    constructor() {
        this.grants = new Map();          // userId -> { userId, expiresAt, grantedBy, grantedAt }
        this.userToggles = new Map();     // userId -> boolean (default true)
        this.serverOverrides = new Map(); // guildId -> boolean
        this.channelOverrides = new Map();// guildId -> string[]
        this.pendingExpiryNotice = new Set(); // userId -> one-time notice
        this.load();
        this.startExpiryWatcher();
    }

    load() {
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            if (!fs.existsSync(DB_PATH)) {
                fs.writeFileSync(DB_PATH, JSON.stringify({ grants: {}, userToggles: {}, serverOverrides: {}, channelOverrides: {} }, null, 2), 'utf8');
                return;
            }
            const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
            this.grants.clear();
            this.userToggles.clear();
            this.serverOverrides.clear();
            this.channelOverrides.clear();

            for (const [uid, rec] of Object.entries(parsed.grants || {})) {
                if (/^\d{15,22}$/.test(uid)) {
                    this.grants.set(uid, {
                        userId: uid,
                        expiresAt: rec.expiresAt ? Number(rec.expiresAt) : null,
                        grantedBy: rec.grantedBy || 'unknown',
                        grantedAt: Number(rec.grantedAt) || Date.now()
                    });
                }
            }
            for (const [uid, val] of Object.entries(parsed.userToggles || {})) {
                this.userToggles.set(String(uid), Boolean(val));
            }
            for (const [gid, val] of Object.entries(parsed.serverOverrides || {})) {
                this.serverOverrides.set(String(gid), Boolean(val));
            }
            for (const [gid, list] of Object.entries(parsed.channelOverrides || {})) {
                if (Array.isArray(list)) this.channelOverrides.set(String(gid), list.map(String));
            }
        } catch (err) {
            Logger.error('NpGrants', 'Failed to load npGrants.json', err);
        }
    }

    save() {
        const payload = {
            grants: Object.fromEntries(this.grants.entries()),
            userToggles: Object.fromEntries(this.userToggles.entries()),
            serverOverrides: Object.fromEntries(this.serverOverrides.entries()),
            channelOverrides: Object.fromEntries(this.channelOverrides.entries())
        };
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(DB_PATH, JSON.stringify(payload, null, 2), 'utf8');
        } catch (err) {
            Logger.error('NpGrants', 'Failed to save npGrants.json', err);
        }
    }

    grant(userId, durationStr = 'lifetime', actorId = 'unknown') {
        const cleanId = String(userId || '').replace(/[<@!>]/g, '').trim();
        if (!/^\d{15,22}$/.test(cleanId)) {
            return { ok: false, message: 'Invalid Discord user ID.' };
        }
        const parsed = PremiumManager.parseDurationExtended(durationStr || 'lifetime');
        if (!parsed) {
            return { ok: false, message: 'Invalid duration. Use `30m`, `12h`, `7d`, `1mo`, `1y`, or `lifetime`.' };
        }
        const now = Date.now();
        const existing = this.grants.get(cleanId);
        let expiresAt = null;
        if (!parsed.isLifetime) {
            const base = existing?.expiresAt && existing.expiresAt > now ? existing.expiresAt : now;
            expiresAt = base + parsed.ms;
        }
        const record = {
            userId: cleanId,
            expiresAt,
            grantedBy: String(actorId),
            grantedAt: now
        };
        this.grants.set(cleanId, record);
        this.pendingExpiryNotice.delete(cleanId);
        this.save();
        return { ok: true, extended: Boolean(existing), record };
    }

    revoke(userId) {
        const cleanId = String(userId || '').replace(/[<@!>]/g, '').trim();
        if (!this.grants.has(cleanId)) {
            return { ok: false, message: `<@${cleanId}> does not have an active global no-prefix grant.` };
        }
        this.grants.delete(cleanId);
        this.pendingExpiryNotice.delete(cleanId);
        this.save();
        return { ok: true, userId: cleanId };
    }

    clearAll() {
        const count = this.grants.size;
        this.grants.clear();
        this.pendingExpiryNotice.clear();
        this.save();
        return count;
    }

    getGrant(userId) {
        const cleanId = String(userId || '').trim();
        const rec = this.grants.get(cleanId);
        if (!rec) return null;
        if (rec.expiresAt && Date.now() >= rec.expiresAt) {
            this.grants.delete(cleanId);
            this.pendingExpiryNotice.add(cleanId);
            this.save();
            return null;
        }
        return rec;
    }

    list() {
        const now = Date.now();
        const active = [];
        let pruned = false;
        for (const [uid, rec] of this.grants.entries()) {
            if (rec.expiresAt && now >= rec.expiresAt) {
                this.grants.delete(uid);
                this.pendingExpiryNotice.add(uid);
                pruned = true;
            } else {
                active.push(rec);
            }
        }
        if (pruned) this.save();
        return active.sort((a, b) => b.grantedAt - a.grantedAt);
    }

    isSelfEnabled(userId) {
        const clean = String(userId || '').trim();
        if (!this.userToggles.has(clean)) return true;
        return this.userToggles.get(clean) === true;
    }

    setSelfEnabled(userId, enabled) {
        const clean = String(userId || '').trim();
        this.userToggles.set(clean, Boolean(enabled));
        this.save();
        return Boolean(enabled);
    }

    setServerOverride(guildId, enabled) {
        const gid = String(guildId || '').trim();
        if (enabled === null) {
            this.serverOverrides.delete(gid);
        } else {
            this.serverOverrides.set(gid, Boolean(enabled));
        }
        this.save();
    }

    getServerOverride(guildId) {
        return this.serverOverrides.has(guildId) ? this.serverOverrides.get(guildId) : null;
    }

    setChannelAllowlist(guildId, channelIds) {
        const gid = String(guildId || '').trim();
        if (!channelIds || channelIds.length === 0) {
            this.channelOverrides.delete(gid);
        } else {
            this.channelOverrides.set(gid, [...new Set(channelIds.map(String))]);
        }
        this.save();
    }

    getChannelAllowlist(guildId) {
        return this.channelOverrides.get(String(guildId || '').trim()) || null;
    }

    consumeExpiryNotice(userId) {
        const clean = String(userId || '').trim();
        if (this.pendingExpiryNotice.has(clean)) {
            this.pendingExpiryNotice.delete(clean);
            return true;
        }
        return false;
    }

    hasActiveGrant(userId, guildId = null, channelId = null) {
        const clean = String(userId || '').trim();
        if (!clean || botState.isBlacklistedUser(clean)) return false;

        if (guildId) {
            const srv = this.getServerOverride(guildId);
            if (srv === false) return false;
            const chList = this.getChannelAllowlist(guildId);
            if (chList && chList.length > 0 && channelId && !chList.includes(String(channelId))) {
                return false;
            }
            if (srv === true) return this.isSelfEnabled(clean);
        }

        const grant = this.getGrant(clean);
        if (!grant) return false;
        return this.isSelfEnabled(clean);
    }

    startExpiryWatcher() {
        const timer = setInterval(() => {
            this.list();
        }, 5 * 60 * 1000);
        if (timer.unref) timer.unref();
    }
}

module.exports = new NoPrefixGrantManager();
