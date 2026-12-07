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
        if (!guildId) {
            return { prefix: defaultPrefix, defaultVolume: defaultVol, announceChannelId: null };
        }
        const key = String(guildId);
        if (!this.cache.has(key)) {
            this.cache.set(key, {
                prefix: defaultPrefix,
                defaultVolume: defaultVol,
                announceChannelId: null
            });
        }
        return this.cache.get(key);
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
        const s = this.getSettings(guildId);
        s.announceChannelId = channelId ? String(channelId) : null;
        this.cache.set(String(guildId), s);
        this.save();
        return s.announceChannelId;
    }
}

module.exports = new GuildSettingsManager();
