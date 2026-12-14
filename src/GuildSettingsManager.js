/**
 * Swarika™ — Per-Server Settings Manager
 * Stores guild-specific prefix, defaultVolume, and announceChannelId.
 */

const fs = require('fs');
const path = require('path');
const config = require('../config');
const Logger = require('./utils/Logger');

const DB_PATH = path.join(__dirname, '..', 'database', 'guildSettings.json');

class GuildSettingsManager {
    constructor() {
        this.filePath = DB_PATH;
        this.cache = new Map();
        this.ensureFile();
        this.load();
    }

    ensureFile() {
        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            if (!fs.existsSync(this.filePath)) {
                fs.writeFileSync(this.filePath, JSON.stringify({ guilds: {} }, null, 2), 'utf8');
            }
        } catch (err) {
            Logger.error('GuildSettings', 'Failed to initialize guildSettings.json', err);
        }
    }

    load() {
        try {
            const raw = fs.readFileSync(this.filePath, 'utf8');
            const parsed = JSON.parse(raw);
            const guilds = parsed.guilds || {};
            for (const [id, data] of Object.entries(guilds)) {
                this.cache.set(String(id), data);
            }
        } catch (err) {
            Logger.error('GuildSettings', 'Failed to load guildSettings.json', err);
        }
    }

    save() {
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            const guilds = {};
            for (const [id, data] of this.cache.entries()) {
                guilds[id] = data;
            }
            fs.promises.writeFile(this.filePath, JSON.stringify({ guilds }, null, 2), 'utf8').catch(err => {
                Logger.error('GuildSettings', 'Failed to save guildSettings.json asynchronously', err);
            });
        }, 100);
        if (this._saveTimer.unref) this._saveTimer.unref();
    }

    getSettings(guildId) {
        const defaultPrefix = process.env.DEFAULT_PREFIX || '.';
        const defaultVol = Number(config.bot?.defaultVolume) || 100;
        const defaults = {
            prefix: defaultPrefix,
            defaultVolume: defaultVol,
            announceChannelId: null,
            allowedChannels: [],
            restrictedChannels: [],
            defaultAutoplay: false,
            defaultLoop: 'off'
        };
        if (!guildId) {
            return { ...defaults };
        }
        const key = String(guildId);
        if (!this.cache.has(key)) {
            this.cache.set(key, { ...defaults });
        }
        const stored = this.cache.get(key) || {};
        // Merge read-time defaults without rewriting legacy records on startup
        return {
            prefix: typeof stored.prefix === 'string' && stored.prefix.trim() ? stored.prefix : defaults.prefix,
            defaultVolume: Number.isFinite(Number(stored.defaultVolume)) ? Math.max(0, Math.min(100, Math.round(Number(stored.defaultVolume)))) : defaults.defaultVolume,
            announceChannelId: stored.announceChannelId ? String(stored.announceChannelId) : null,
            allowedChannels: Array.isArray(stored.allowedChannels) ? stored.allowedChannels.map(String) : [],
            restrictedChannels: Array.isArray(stored.restrictedChannels) ? stored.restrictedChannels.map(String) : [],
            defaultAutoplay: typeof stored.defaultAutoplay === 'boolean' ? stored.defaultAutoplay : defaults.defaultAutoplay,
            defaultLoop: ['off', 'track', 'queue'].includes(stored.defaultLoop) ? stored.defaultLoop : defaults.defaultLoop
        };
    }

    static normalizeChannelIds(channelIds) {
        if (!Array.isArray(channelIds)) return null;
        const unique = [];
        const seen = new Set();
        for (const raw of channelIds) {
            const id = String(raw || '').trim();
            if (!/^\d{15,22}$/.test(id)) return null;
            if (!seen.has(id)) {
                seen.add(id);
                unique.push(id);
            }
        }
        if (unique.length > 50) return null;
        return unique;
    }

    getPrefix(guildId) {
        return this.getSettings(guildId).prefix || '.';
    }

    setPrefix(guildId, prefix) {
        if (!guildId || !prefix) return null;
        const clean = String(prefix).trim().slice(0, 5);
        if (!clean) return null;
        const s = this.getSettings(guildId);
        s.prefix = clean;
        this.cache.set(String(guildId), s);
        this.save();
        return clean;
    }

    getDefaultVolume(guildId) {
        const v = Number(this.getSettings(guildId).defaultVolume);
        return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 100;
    }

    setDefaultVolume(guildId, volume) {
        if (!guildId) return null;
        const v = Math.max(0, Math.min(100, Math.round(Number(volume))));
        if (!Number.isFinite(v)) return null;
        const s = this.getSettings(guildId);
        s.defaultVolume = v;
        this.cache.set(String(guildId), s);
        this.save();
        return v;
    }

    getAnnounceChannelId(guildId) {
        return this.getSettings(guildId).announceChannelId || null;
    }

    setAnnounceChannelId(guildId, channelId) {
        if (!guildId) return null;
        const clean = channelId === null || channelId === '' ? null : String(channelId).trim();
        if (clean !== null && !/^\d{15,22}$/.test(clean)) return undefined;
        const s = this.getSettings(guildId);
        s.announceChannelId = clean;
        this.cache.set(String(guildId), s);
        this.save();
        return s.announceChannelId;
    }

    getAllowedChannels(guildId) {
        return this.getSettings(guildId).allowedChannels;
    }

    setAllowedChannels(guildId, channelIds) {
        if (!guildId) return null;
        const normalized = GuildSettingsManager.normalizeChannelIds(channelIds);
        if (!normalized) return null;
        const s = this.getSettings(guildId);
        s.allowedChannels = normalized;
        // Keep allowedChannels and restrictedChannels disjoint
        const allowedSet = new Set(normalized);
        s.restrictedChannels = s.restrictedChannels.filter(id => !allowedSet.has(id));
        this.cache.set(String(guildId), s);
        this.save();
        return s.allowedChannels;
    }

    getRestrictedChannels(guildId) {
        return this.getSettings(guildId).restrictedChannels;
    }

    setRestrictedChannels(guildId, channelIds) {
        if (!guildId) return null;
        const normalized = GuildSettingsManager.normalizeChannelIds(channelIds);
        if (!normalized) return null;
        const s = this.getSettings(guildId);
        s.restrictedChannels = normalized;
        // Keep allowedChannels and restrictedChannels disjoint
        const restrictedSet = new Set(normalized);
        s.allowedChannels = s.allowedChannels.filter(id => !restrictedSet.has(id));
        this.cache.set(String(guildId), s);
        this.save();
        return s.restrictedChannels;
    }

    getDefaultAutoplay(guildId) {
        return Boolean(this.getSettings(guildId).defaultAutoplay);
    }

    setDefaultAutoplay(guildId, enabled) {
        if (!guildId) return null;
        const s = this.getSettings(guildId);
        s.defaultAutoplay = Boolean(enabled);
        this.cache.set(String(guildId), s);
        this.save();
        return s.defaultAutoplay;
    }

    getDefaultLoop(guildId) {
        return this.getSettings(guildId).defaultLoop;
    }

    setDefaultLoop(guildId, mode) {
        if (!guildId) return null;
        if (!['off', 'track', 'queue'].includes(mode)) return null;
        const s = this.getSettings(guildId);
        s.defaultLoop = mode;
        this.cache.set(String(guildId), s);
        this.save();
        return s.defaultLoop;
    }
}

module.exports = new GuildSettingsManager();
