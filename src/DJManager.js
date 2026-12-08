const fs = require('fs');
const path = require('path');
const { PermissionFlagsBits } = require('discord.js');
const config = require('../config');

const DB_FILE_PATH = path.join(__dirname, '..', 'database', 'djSettings.json');

class DJManager {
    constructor() {
        this.filePath = DB_FILE_PATH;
        this.cache = new Map(); // guildId -> { djRoleId, djMode }
        this.ensureFileExists();
        this.loadSettings();
    }

    ensureFileExists() {
        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            if (!fs.existsSync(this.filePath)) {
                fs.writeFileSync(this.filePath, JSON.stringify({ guilds: {} }, null, 4), 'utf8');
            }
        } catch (error) {
            console.error('❌ Failed to ensure DJ settings file exists:', error.message);
        }
    }

    loadSettings() {
        try {
            const content = fs.readFileSync(this.filePath, 'utf8');
            const data = JSON.parse(content);
            const guilds = data.guilds || {};
            for (const [guildId, settings] of Object.entries(guilds)) {
                this.cache.set(guildId, settings);
            }
        } catch (error) {
            console.error('❌ Failed to load DJ settings:', error.message);
        }
    }

    saveSettings() {
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => {
            this._saveTimer = null;
            const guilds = {};
            for (const [guildId, settings] of this.cache.entries()) {
                guilds[guildId] = settings;
            }
            fs.promises.writeFile(this.filePath, JSON.stringify({ guilds }, null, 4), 'utf8').catch(error => {
                console.error('❌ Failed to save DJ settings:', error.message);
            });
        }, 200);
        if (this._saveTimer.unref) this._saveTimer.unref();
    }

    saveSync() {
        if (this._saveTimer) {
            clearTimeout(this._saveTimer);
            this._saveTimer = null;
        }
        try {
            const guilds = {};
            for (const [guildId, settings] of this.cache.entries()) {
                guilds[guildId] = settings;
            }
            fs.writeFileSync(this.filePath, JSON.stringify({ guilds }, null, 4), 'utf8');
        } catch (error) {
            console.error('❌ Failed to save DJ settings:', error.message);
        }
    }

    getSettings(guildId) {
        if (!guildId) return { 
            djRoleId: null, 
            djMode: false, 
            allowNormalUsersPlay: true, 
            twentyFourSeven: false 
        };
        if (this.cache.has(guildId)) {
            return this.cache.get(guildId);
        }
        const defaultSettings = {
            djRoleId: config.dj?.roleId || process.env.DJ_ROLE_ID || null,
            djMode: config.dj?.mode || (process.env.DJ_MODE === 'true') || false,
            allowNormalUsersPlay: config.dj?.allowNormalUsersPlay !== undefined 
                ? config.dj.allowNormalUsersPlay 
                : (process.env.ALLOW_NORMAL_USERS_PLAY !== 'false'),
            twentyFourSeven: config.twentyFourSeven !== undefined 
                ? config.twentyFourSeven 
                : (process.env.TWENTY_FOUR_SEVEN === 'true')
        };
        this.cache.set(guildId, defaultSettings);
        return defaultSettings;
    }

    isDJModeEnabled(guildId) {
        const settings = this.getSettings(guildId);
        return Boolean(settings.djMode);
    }

    canNormalUsersPlay(guildId) {
        const settings = this.getSettings(guildId);
        return settings.allowNormalUsersPlay !== undefined ? Boolean(settings.allowNormalUsersPlay) : true;
    }

    setAllowNormalUsersPlay(guildId, allowed) {
        if (!guildId) return;
        const current = this.getSettings(guildId);
        current.allowNormalUsersPlay = Boolean(allowed);
        this.cache.set(guildId, current);
        this.saveSettings();
    }

    is247Enabled(guildId) {
        const settings = this.getSettings(guildId);
        return settings.twentyFourSeven !== undefined ? Boolean(settings.twentyFourSeven) : Boolean(config.twentyFourSeven);
    }

    set247Mode(guildId, enabled) {
        if (!guildId) return;
        const current = this.getSettings(guildId);
        current.twentyFourSeven = Boolean(enabled);
        this.cache.set(guildId, current);
        this.saveSettings();
    }

    getDJRoleId(guildId) {
        const settings = this.getSettings(guildId);
        return settings.djRoleId || null;
    }

    setDJRole(guildId, roleId) {
        if (!guildId) return;
        const current = this.getSettings(guildId);
        current.djRoleId = roleId;
        this.cache.set(guildId, current);
        this.saveSettings();
    }

    removeDJRole(guildId) {
        if (!guildId) return;
        const current = this.getSettings(guildId);
        current.djRoleId = null;
        this.cache.set(guildId, current);
        this.saveSettings();
    }

    setDJMode(guildId, enabled) {
        if (!guildId) return;
        const current = this.getSettings(guildId);
        current.djMode = Boolean(enabled);
        this.cache.set(guildId, current);
        this.saveSettings();
    }

    /**
     * Check if a member has the DJ role
     * @param {import('discord.js').GuildMember} member
     * @param {import('discord.js').Guild} guild
     * @returns {boolean}
     */
    isDJ(member, guild) {
        if (!member) return false;
        const djRoleId = this.getDJRoleId(guild?.id);
        const rolesCache = member.roles?.cache;
        if (!rolesCache) return false;

        if (djRoleId && typeof rolesCache.has === 'function' && rolesCache.has(djRoleId)) {
            return true;
        }

        if (typeof rolesCache.some === 'function') {
            return rolesCache.some(r => r?.name?.toLowerCase() === 'dj' || r?.name?.toLowerCase().includes('dj'));
        }

        if (typeof rolesCache.values === 'function') {
            for (const r of rolesCache.values()) {
                if (r?.name?.toLowerCase() === 'dj' || r?.name?.toLowerCase().includes('dj')) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Check if a member has permission to manage DJ settings (Owner or Administrator)
     * @param {import('discord.js').GuildMember} member
     * @param {import('discord.js').Guild} guild
     * @returns {boolean}
     */
    canManageDJ(member, guild) {
        if (!member || !guild) return false;
        if (guild.ownerId === member.id) return true;
        if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;
        return false;
    }

    /**
     * Check if a member has permission to start music playback (.p, .play, /play)
     * Mode A: Normal users can play (ALLOW_NORMAL_USERS_PLAY=true)
     * Mode B: Only DJ, Admin, and Server Owner can play (ALLOW_NORMAL_USERS_PLAY=false)
     * @param {import('discord.js').GuildMember} member
     * @param {import('discord.js').Guild} guild
     * @returns {boolean}
     */
    canStartPlayback(member, guild) {
        if (!member || !guild) return false;

        // 1. Server Owner always has full permissions
        if (guild.ownerId === member.id) return true;

        // 2. Administrator always has full permissions
        if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;

        // 3. DJ role always has playback permissions
        if (this.isDJ(member, guild)) return true;

        // 4. Normal members: based on allowNormalUsersPlay setting
        return this.canNormalUsersPlay(guild.id);
    }

    /**
     * Check if a member has permission to control music playback
     * Priority: Server Owner -> Administrator -> DJ Role -> Normal Member
     * If DJ Mode is OFF, anyone can control music.
     * @param {import('discord.js').GuildMember} member
     * @param {import('discord.js').Guild} guild
     * @returns {boolean}
     */
    canControl(member, guild) {
        if (!member || !guild) return false;

        // 1. Server Owner always bypasses DJ restrictions
        if (guild.ownerId === member.id) return true;

        // 2. Administrator always bypasses DJ restrictions
        if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;

        // 3. If DJ Mode is OFF, anyone can control music
        if (!this.isDJModeEnabled(guild.id)) return true;

        // 4. If DJ Mode is ON, verify DJ role
        return this.isDJ(member, guild);
    }

    /**
     * Centralized music control permission helper.
     * Evaluates Server Owner, Administrator, DJ Role, and Requester ownership.
     * @param {import('discord.js').GuildMember} member
     * @param {import('./MusicPlayer')} [player]
     * @returns {boolean}
     */
    canControlMusic(member, player = null) {
        if (!member) return false;
        const guild = player?.guild || member.guild;
        if (!guild) return false;

        // 1. Server Owner always bypasses DJ restrictions
        if (guild.ownerId === member.id) return true;

        // 2. Administrator always bypasses DJ restrictions
        if (member.permissions?.has(PermissionFlagsBits.Administrator)) return true;

        // 3. If DJ Mode is OFF, anyone can control music
        if (!this.isDJModeEnabled(guild.id)) return true;

        // 4. If DJ Mode is ON:
        // A. DJ role members can control
        if (this.isDJ(member, guild)) return true;

        // B. Track requester may control their own requested track
        if (player && player.currentTrack) {
            const requesterId = player.currentTrack.requestedBy?.id ||
                                player.currentTrack.requestedBy?.user?.id ||
                                (typeof player.currentTrack.requestedBy === 'string' ? player.currentTrack.requestedBy : null) ||
                                (typeof player.currentTrack.requester === 'string' ? player.currentTrack.requester : player.currentTrack.requester?.id) ||
                                player.requesterId;
            if (requesterId && requesterId === member.id) {
                return true;
            }
        }

        return false;
    }
}

module.exports = new DJManager();
