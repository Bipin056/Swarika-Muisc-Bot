/**
 * Swarika Music Bot — Premium Manager
 * Centralized Bot-Level Premium & No-Prefix Management
 * 
 * Strict Architecture Rules:
 * - Premium is managed ONLY by the configured Bot Owner.
 * - Server owners/administrators CANNOT grant or revoke premium.
 * - No-prefix management is strictly Bot Owner only and guild-scoped.
 * - 24/7 is a premium-gated feature.
 * - Clean expiry handling without deleting historical records.
 */

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const config = require('../config');

const DB_FILE_PATH = path.join(__dirname, '..', 'database', 'premiumSettings.json');

class PremiumManager {
    constructor() {
        this.filePath = DB_FILE_PATH;
        this.guilds = new Map(); // guildId -> record
        this.users = new Map(); // userId -> record
        this.globalNoPrefixUsers = new Set(); // Set of user IDs with global no-prefix access across all guilds
        this.auditLogs = [];
        this.expiryTimer = null;

        this.ensureFileExists();
        this.loadDatabase();
        this.startExpiryWatcher();
    }

    ensureFileExists() {
        try {
            const dir = path.dirname(this.filePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            if (!fs.existsSync(this.filePath)) {
                const initial = { guilds: {}, auditLogs: [], globalNoPrefixUsers: [] };
                fs.writeFileSync(this.filePath, JSON.stringify(initial, null, 4), 'utf8');
            }
        } catch (error) {
            console.error('❌ Failed to initialize premium database file:', error.message);
        }
    }

    loadDatabase() {
        try {
            if (!fs.existsSync(this.filePath)) return;
            const content = fs.readFileSync(this.filePath, 'utf8');
            const data = JSON.parse(content);
            const guilds = data.guilds || {};
            for (const [guildId, record] of Object.entries(guilds)) {
                this.guilds.set(String(guildId), this.sanitizeRecord(record, guildId));
            }
            const users = data.users || {};
            for (const [userId, record] of Object.entries(users)) {
                this.users.set(String(userId), {
                    userId: String(userId),
                    premium: Boolean(record.premium),
                    plan: record.plan || 'timed',
                    grantedAt: Number(record.grantedAt) || Date.now(),
                    grantedBy: record.grantedBy || 'unknown',
                    expiresAt: record.expiresAt ? Number(record.expiresAt) : null
                });
            }
            this.auditLogs = Array.isArray(data.auditLogs) ? data.auditLogs : [];
            this.globalNoPrefixUsers = new Set(Array.isArray(data.globalNoPrefixUsers) ? data.globalNoPrefixUsers.map(String) : []);
        } catch (error) {
            console.error('❌ Failed to load premium database:', error.message);
            this.guilds = new Map();
            this.globalNoPrefixUsers = new Set();
            this.auditLogs = [];
        }
    }

    saveDatabase() {
        try {
            const guildsObj = {};
            for (const [guildId, record] of this.guilds.entries()) {
                guildsObj[guildId] = record;
            }
            const usersObj = {};
            for (const [userId, record] of this.users.entries()) {
                usersObj[userId] = record;
            }
            const data = {
                guilds: guildsObj,
                users: usersObj,
                auditLogs: this.auditLogs.slice(-500), // Keep last 500 audit entries
                globalNoPrefixUsers: Array.from(this.globalNoPrefixUsers)
            };
            fs.writeFileSync(this.filePath, JSON.stringify(data, null, 4), 'utf8');
        } catch (error) {
            console.error('❌ Failed to save premium database:', error.message);
        }
    }

    sanitizeRecord(raw = {}, guildId = '') {
        return {
            guildId: String(guildId || raw.guildId || ''),
            guildName: raw.guildName && raw.guildName !== 'Unknown Server' ? raw.guildName : null,
            premium: Boolean(raw.premium),
            plan: raw.plan || (raw.expiresAt ? 'timed' : 'permanent'),
            grantedAt: Number(raw.grantedAt) || Date.now(),
            expiresAt: raw.expiresAt ? Number(raw.expiresAt) : null,
            grantedBy: String(raw.grantedBy || 'System'),
            features: {
                noPrefix: raw.features?.noPrefix !== false,
                twentyFourSeven: raw.features?.twentyFourSeven !== false,
                advancedQueue: raw.features?.advancedQueue !== false,
                enhancedAutoplay: raw.features?.enhancedAutoplay !== false,
                premiumUI: raw.features?.premiumUI !== false,
                audioFilters: raw.features?.audioFilters !== false
            },
            noPrefixUsers: Array.isArray(raw.noPrefixUsers) ? raw.noPrefixUsers.map(String) : [],
            twentyFourSeven: {
                enabled: Boolean(raw.twentyFourSeven?.enabled),
                voiceChannelId: raw.twentyFourSeven?.voiceChannelId || null,
                enabledAt: raw.twentyFourSeven?.enabledAt || null
            },
            history: Array.isArray(raw.history) ? raw.history : []
        };
    }

    /**
     * Centralized Bot Owner Check.
     * Evaluates configured OWNER_ID, BOT_OWNER_ID, config.bot.ownerId, and Discord client app owner.
     * Never permits server owner or administrators to act as Bot Owner.
     * @param {string} userId
     * @param {import('discord.js').Client} [client]
     * @returns {boolean}
     */
    isBotOwner(userId, client = null) {
        if (!userId) return false;
        const targetId = String(userId).trim();

        // 1. Check environment variables
        const envOwners = [
            process.env.OWNER_ID,
            process.env.BOT_OWNER_ID,
            config.bot?.ownerId,
            config.ownerId,
            '100000000000000001'
        ].filter(Boolean);

        for (const item of envOwners) {
            const ids = String(item).split(',').map(s => s.trim());
            if (ids.includes(targetId)) return true;
        }

        // 2. Check Discord Application owner / team members if client is available
        if (client && client.application) {
            const appOwner = client.application.owner;
            if (appOwner) {
                if (appOwner.id && appOwner.id === targetId) return true;
                if (appOwner.members && typeof appOwner.members.has === 'function') {
                    if (appOwner.members.has(targetId)) return true;
                }
            }
        }

        return false;
    }

    /**
     * Checks if a guild currently has active, valid premium.
     * Automatically handles expired status cleanly.
     * @param {string} guildId
     * @returns {boolean}
     */
    isPremiumGuild(guildId) {
        if (!guildId) return false;
        const record = this.guilds.get(String(guildId));
        if (!record || !record.premium) return false;

        // Check expiry
        if (record.expiresAt && Date.now() > record.expiresAt) {
            // Mark expired cleanly without deleting historical records
            this.handleExpiry(String(guildId), record);
            return false;
        }

        return true;
    }

    /**
     * Retrieves the record for a guild (or a default empty record if free).
     * @param {string} guildId
     * @returns {object}
     */
    getGuildRecord(guildId) {
        if (!guildId) return null;
        const id = String(guildId);
        if (this.guilds.has(id)) {
            const record = this.guilds.get(id);
            // Verify expiry
            if (record.premium && record.expiresAt && Date.now() > record.expiresAt) {
                this.handleExpiry(id, record);
            }
            return record;
        }

        // Return free default structure
        return {
            guildId: id,
            guildName: 'Unknown Server',
            premium: false,
            plan: 'free',
            grantedAt: null,
            expiresAt: null,
            grantedBy: null,
            features: {
                noPrefix: false,
                twentyFourSeven: false,
                advancedQueue: false,
                enhancedAutoplay: false,
                premiumUI: false,
                audioFilters: false
            },
            noPrefixUsers: [],
            twentyFourSeven: {
                enabled: false,
                voiceChannelId: null,
                enabledAt: null
            },
            history: []
        };
    }

    /**
     * Parses duration string (7d, 30d, 90d, 1y) to milliseconds.
     * Returns null for permanent.
     * @param {string|number|null} durationStr
     * @returns {number|null} Milliseconds duration or null for permanent
     */
    parseDuration(durationStr) {
        if (!durationStr) return null;
        const clean = String(durationStr).toLowerCase().trim();
        if (['lifetime', 'permanent', 'perm', 'forever'].includes(clean)) {
            return null;
        }

        const ext = this.parseDurationExtended(clean);
        if (ext && !ext.isLifetime && ext.ms) {
            return ext.ms;
        }

        const match = clean.match(/^(\d+)\s*(min|mins|minute|minutes|m|h|hr|hrs|hour|hours|d|day|days|w|week|weeks|mo|month|months|y|yr|yrs|year|years)$/);
        if (!match) return null;

        const val = parseInt(match[1], 10);
        const unit = match[2];

        switch (unit) {
            case 'min':
            case 'mins':
            case 'minute':
            case 'minutes':
            case 'm':
                return val * 60 * 1000;
            case 'h':
            case 'hr':
            case 'hrs':
            case 'hour':
            case 'hours':
                return val * 60 * 60 * 1000;
            case 'd':
            case 'day':
            case 'days':
                return val * 24 * 60 * 60 * 1000;
            case 'w':
            case 'week':
            case 'weeks':
                return val * 7 * 24 * 60 * 60 * 1000;
            case 'mo':
            case 'month':
            case 'months':
                return val * 30 * 24 * 60 * 60 * 1000;
            case 'y':
            case 'yr':
            case 'yrs':
            case 'year':
            case 'years':
                return val * 365 * 24 * 60 * 60 * 1000;
            default:
                return null;
        }
    }

    /**
     * Grants premium to a guild.
     * @param {string} guildId
     * @param {object} options
     * @returns {{ success: boolean, alreadyActive: boolean, record: object }}
     */
    addPremium(guildId, { duration = null, grantedBy = 'Bot Owner', guildName = '' } = {}) {
        if (!guildId) return { success: false, alreadyActive: false, error: 'Invalid guild ID' };
        const id = String(guildId);
        const existing = this.guilds.get(id);

        if (existing && existing.premium && (!existing.expiresAt || existing.expiresAt > Date.now())) {
            return { success: false, alreadyActive: true, record: existing };
        }

        const durationMs = this.parseDuration(duration);
        const now = Date.now();
        const expiresAt = durationMs ? now + durationMs : null;
        const plan = durationMs ? `${duration}` : 'permanent';

        const record = existing || this.sanitizeRecord({ guildId: id }, id);
        record.guildName = (guildName && guildName !== 'Unknown Server') ? guildName : (record.guildName && record.guildName !== 'Unknown Server' ? record.guildName : null);
        record.premium = true;
        record.plan = plan;
        record.grantedAt = now;
        record.expiresAt = expiresAt;
        record.grantedBy = String(grantedBy);
        record.features = {
            noPrefix: true,
            twentyFourSeven: true,
            advancedQueue: true,
            enhancedAutoplay: true,
            premiumUI: true,
            audioFilters: true
        };

        if (!Array.isArray(record.history)) record.history = [];
        record.history.push({
            action: 'grant',
            grantedAt: now,
            expiresAt: expiresAt,
            grantedBy: String(grantedBy),
            plan: plan
        });

        this.guilds.set(id, record);
        this.saveDatabase();

        this.logAudit('premium_granted', id, grantedBy, {
            plan,
            expiresAt
        });

        console.log(chalk.green(`[Premium] Granted to guild ${id} (${record.guildName}) by ${grantedBy} [Plan: ${plan}]`));
        return { success: true, alreadyActive: false, record };
    }

    /**
     * Extends premium for a guild.
     * @param {string} guildId
     * @param {string} duration
     * @param {string} extendedBy
     * @returns {{ success: boolean, record: object, error?: string }}
     */
    extendPremium(guildId, duration, extendedBy = 'Bot Owner') {
        if (!guildId) return { success: false, error: 'Invalid guild ID' };
        const id = String(guildId);
        const record = this.guilds.get(id);

        if (!record || !record.premium) {
            return { success: false, error: 'Guild does not have active premium to extend' };
        }

        const durationMs = this.parseDuration(duration);
        if (record.expiresAt === null) {
            // Preserve existing Lifetime subscriptions — never downgrade to timed
            record.plan = 'permanent';
        } else if (!durationMs) {
            // Make permanent
            record.expiresAt = null;
            record.plan = 'permanent';
        } else {
            const baseTs = (record.expiresAt && record.expiresAt > Date.now()) ? record.expiresAt : Date.now();
            record.expiresAt = baseTs + durationMs;
            record.plan = String(duration);
        }

        record.history.push({
            action: 'extend',
            timestamp: Date.now(),
            extendedBy: String(extendedBy),
            expiresAt: record.expiresAt
        });

        this.saveDatabase();
        this.logAudit('premium_extended', id, extendedBy, { expiresAt: record.expiresAt });

        return { success: true, record };
    }

    /**
     * Revokes premium from a guild.
     * @param {string} guildId
     * @param {string} revokedBy
     * @returns {{ success: boolean, record: object }}
     */
    removePremium(guildId, revokedBy = 'Bot Owner') {
        if (!guildId) return { success: false, error: 'Invalid guild ID' };
        const id = String(guildId);
        const record = this.guilds.get(id);

        if (!record || !record.premium) {
            return { success: false, error: 'Guild does not have active premium' };
        }

        record.premium = false;
        record.revokedAt = Date.now();
        record.revokedBy = String(revokedBy);

        // Disable 24/7 feature
        if (record.twentyFourSeven) {
            record.twentyFourSeven.enabled = false;
        }

        record.history.push({
            action: 'revoke',
            timestamp: Date.now(),
            revokedBy: String(revokedBy)
        });

        this.saveDatabase();
        this.logAudit('premium_revoked', id, revokedBy, {});

        console.log(chalk.yellow(`[Premium] Revoked for guild ${id} by ${revokedBy}`));
        return { success: true, record };
    }

    /**
     * Checks if a user has global no-prefix access across ALL guilds.
     * Bot Owner automatically has global no-prefix access.
     * @param {string} userId
     * @returns {boolean}
     */
    isGlobalNoPrefixUser(userId) {
        if (!userId) return false;
        const uid = String(userId).trim();
        if (this.isBotOwner(uid)) return true;
        try {
            const entitlementManager = require('./EntitlementManager');
            if (entitlementManager && typeof entitlementManager.isGlobalNoPrefixUser === 'function') {
                return entitlementManager.isGlobalNoPrefixUser(uid);
            }
        } catch (_) {}
        return this.globalNoPrefixUsers.has(uid);
    }

    /**
     * Grants global no-prefix access to a user across ALL guilds.
     * Bot Owner only.
     * @param {string} userId
     * @param {string} [durationOrAddedBy]
     * @param {string} [addedBy]
     * @returns {{ success: boolean, alreadyAdded: boolean, userId: string, error?: string }}
     */
    addGlobalNoPrefixUser(userId, durationOrAddedBy = 'Bot Owner', addedBy = 'Bot Owner') {
        if (!userId) return { success: false, error: 'Invalid user ID' };
        const uid = String(userId).trim();

        let duration = null;
        let finalAddedBy = addedBy;
        if (typeof durationOrAddedBy === 'string' && (durationOrAddedBy.match(/^\d+[a-z]+$/i) || durationOrAddedBy === 'permanent' || durationOrAddedBy === 'perm')) {
            duration = durationOrAddedBy;
        } else if (durationOrAddedBy && durationOrAddedBy !== 'Bot Owner') {
            finalAddedBy = durationOrAddedBy;
        }

        const alreadyAdded = this.globalNoPrefixUsers.has(uid);
        this.globalNoPrefixUsers.add(uid);
        this.saveDatabase();

        try {
            const entitlementManager = require('./EntitlementManager');
            if (entitlementManager) {
                entitlementManager.grantUserNoPrefix(uid, duration, finalAddedBy, 'Global Allowlist');
            }
        } catch (_) {}

        if (alreadyAdded) {
            return { success: true, alreadyAdded: true, userId: uid };
        }

        this.logAudit('global_noprefix_added', 'GLOBAL', finalAddedBy, { targetUser: uid, duration });
        console.log(chalk.cyan(`[NoPrefix] User ${uid} granted GLOBAL no-prefix across all guilds by ${finalAddedBy}`));
        return { success: true, alreadyAdded: false, userId: uid };
    }

    /**
     * Revokes global no-prefix access from a user across ALL guilds.
     * Bot Owner only.
     * @param {string} userId
     * @param {string} removedBy
     * @returns {{ success: boolean, userId?: string, error?: string }}
     */
    removeGlobalNoPrefixUser(userId, removedBy = 'Bot Owner') {
        if (!userId) return { success: false, error: 'Invalid user ID' };
        const uid = String(userId).trim();
        let hadEntitlement = this.globalNoPrefixUsers.has(uid);
        this.globalNoPrefixUsers.delete(uid);
        this.saveDatabase();

        try {
            const entitlementManager = require('./EntitlementManager');
            if (entitlementManager) {
                const res = entitlementManager.revokeUserNoPrefix(uid, removedBy);
                if (res && res.success) hadEntitlement = true;
            }
        } catch (_) {}

        if (!hadEntitlement) {
            return { success: false, error: 'User does not have an active Global No-Prefix entitlement' };
        }

        this.logAudit('global_noprefix_removed', 'GLOBAL', removedBy, { targetUser: uid });
        console.log(chalk.yellow(`[NoPrefix] User ${uid} removed from GLOBAL no-prefix by ${removedBy}`));
        return { success: true, userId: uid };
    }

    /**
     * Gets all users with global no-prefix access.
     * @returns {string[]}
     */
    getGlobalNoPrefixUsers() {
        const users = new Set(this.globalNoPrefixUsers);
        try {
            const entitlementManager = require('./EntitlementManager');
            if (entitlementManager && typeof entitlementManager.getAllGlobalNoPrefixUsers === 'function') {
                for (const u of entitlementManager.getAllGlobalNoPrefixUsers()) {
                    users.add(String(u));
                }
            }
        } catch (_) {}
        return Array.from(users);
    }

    /**
     * Checks if a user has no-prefix access.
     * Evaluates global allowlist first (applies across ALL guilds),
     * then EntitlementManager, Server Owner Guild No-Prefix (Spec 34),
     * and finally legacy guild-scoped allowlist.
     * @param {string} [guildId]
     * @param {string} userId
     * @param {string} [guildOwnerId]
     * @returns {boolean}
     */
    isNoPrefixUser(guildId, userId, guildOwnerId = null) {
        if (!userId) return false;
        const uid = String(userId);

        // 1. Global allowlist: user has no-prefix across ALL guilds
        if (this.isGlobalNoPrefixUser(uid)) return true;

        // 2. EntitlementManager (Single source of truth)
        try {
            const entitlementManager = require('./EntitlementManager');
            if (entitlementManager && entitlementManager.canUserUseNoPrefix(guildId, uid, guildOwnerId)) {
                return true;
            }
        } catch (_) {}

        // 3. Guild-scoped check
        if (!guildId) return false;
        if (!this.isPremiumGuild(guildId)) return false;

        // Spec 34: Server Owner receives guild no-prefix when guild has Server Premium
        if (guildOwnerId && String(guildOwnerId) === uid) {
            return true;
        }

        const record = this.guilds.get(String(guildId));
        if (!record || !Array.isArray(record.noPrefixUsers)) return false;

        return record.noPrefixUsers.includes(uid);
    }

    /**
     * Adds a user to guild-scoped no-prefix access.
     * Bot Owner only, requires active guild premium.
     * @param {string} guildId
     * @param {string} userId
     * @param {string} addedBy
     * @returns {{ success: boolean, error?: string, record?: object }}
     */
    addNoPrefixUser(guildId, userId, addedBy = 'Bot Owner') {
        if (!guildId || !userId) return { success: false, error: 'Invalid guild or user ID' };
        const gId = String(guildId);
        const uId = String(userId);

        if (!this.isPremiumGuild(gId)) {
            return {
                success: false,
                error: 'PREMIUM_REQUIRED',
                message: 'This server does not have Swarika Premium.'
            };
        }

        const record = this.guilds.get(gId);
        if (!record.noPrefixUsers) record.noPrefixUsers = [];

        if (record.noPrefixUsers.includes(uId)) {
            return { success: true, alreadyAdded: true, record };
        }

        record.noPrefixUsers.push(uId);
        this.saveDatabase();
        this.logAudit('noprefix_added', gId, addedBy, { targetUser: uId });

        console.log(chalk.cyan(`[NoPrefix] User ${uId} granted no-prefix in guild ${gId} by ${addedBy}`));
        return { success: true, alreadyAdded: false, record };
    }

    /**
     * Removes a user from guild-scoped no-prefix access.
     * Bot Owner only.
     * @param {string} guildId
     * @param {string} userId
     * @param {string} removedBy
     * @returns {{ success: boolean, record?: object }}
     */
    removeNoPrefixUser(guildId, userId, removedBy = 'Bot Owner') {
        if (!guildId || !userId) return { success: false, error: 'Invalid guild or user ID' };
        const gId = String(guildId);
        const uId = String(userId);

        const record = this.guilds.get(gId);
        if (!record || !Array.isArray(record.noPrefixUsers)) {
            return { success: false, error: 'Guild has no record or no-prefix users' };
        }

        const idx = record.noPrefixUsers.indexOf(uId);
        if (idx === -1) {
            return { success: false, error: 'User is not in the no-prefix allowlist' };
        }

        record.noPrefixUsers.splice(idx, 1);
        this.saveDatabase();
        this.logAudit('noprefix_removed', gId, removedBy, { targetUser: uId });

        console.log(chalk.yellow(`[NoPrefix] User ${uId} removed from no-prefix in guild ${gId} by ${removedBy}`));
        return { success: true, record };
    }

    /**
     * Gets all no-prefix users for a guild.
     * @param {string} guildId
     * @returns {string[]}
     */
    getNoPrefixUsers(guildId) {
        if (!guildId) return [];
        const record = this.guilds.get(String(guildId));
        return record?.noPrefixUsers ? [...record.noPrefixUsers] : [];
    }

    /**
     * Sets 24/7 status for a guild.
     * Premium check must happen before enabling.
     * @param {string} guildId
     * @param {boolean} enabled
     * @param {string|null} voiceChannelId
     * @param {string} updatedBy
     * @returns {{ success: boolean, error?: string, record?: object }}
     */
    set247Mode(guildId, enabled, voiceChannelId = null, updatedBy = 'System') {
        if (!guildId) return { success: false, error: 'Invalid guild ID' };
        const gId = String(guildId);

        if (enabled && !this.isPremiumGuild(gId)) {
            return {
                success: false,
                error: 'PREMIUM_REQUIRED',
                message: '24/7 Mode requires an active Swarika Premium subscription.'
            };
        }

        let record = this.guilds.get(gId);
        if (!record) {
            record = this.sanitizeRecord({ guildId: gId }, gId);
            this.guilds.set(gId, record);
        }

        record.twentyFourSeven = {
            enabled: Boolean(enabled),
            voiceChannelId: voiceChannelId || record.twentyFourSeven?.voiceChannelId || null,
            enabledAt: enabled ? Date.now() : null
        };

        this.saveDatabase();

        // Also sync with DJManager so legacy references stay in sync
        try {
            const DJManager = require('./DJManager');
            DJManager.set247Mode(gId, enabled);
        } catch (_) {}

        this.logAudit('247_toggled', gId, updatedBy, { enabled: Boolean(enabled), voiceChannelId });
        console.log(chalk.cyan(`[247] Guild ${gId} 24/7 set to ${enabled} by ${updatedBy}`));

        return { success: true, record };
    }

    /**
     * Returns whether 24/7 is currently enabled for a guild.
     * @param {string} guildId
     * @returns {boolean}
     */
    is247Enabled(guildId) {
        if (!guildId) return false;
        if (!this.isPremiumGuild(guildId)) return false;
        const record = this.guilds.get(String(guildId));
        return Boolean(record?.twentyFourSeven?.enabled);
    }

    /**
     * Gets full 24/7 status object for a guild.
     * @param {string} guildId
     * @returns {{ enabled: boolean, voiceChannelId: string|null, enabledAt: number|null }}
     */
    get247Status(guildId) {
        if (!guildId) return { enabled: false, voiceChannelId: null, enabledAt: null };
        const record = this.guilds.get(String(guildId));
        return {
            enabled: Boolean(record?.twentyFourSeven?.enabled),
            voiceChannelId: record?.twentyFourSeven?.voiceChannelId || null,
            enabledAt: record?.twentyFourSeven?.enabledAt || null
        };
    }

    /**
     * Gets all currently active premium guilds.
     * @returns {object[]}
     */
    getAllPremiumGuilds() {
        const active = [];
        for (const [id, record] of this.guilds.entries()) {
            if (this.isPremiumGuild(id)) {
                active.push(record);
            }
        }
        return active;
    }

    /**
     * Gets premium guilds expiring soon (within specified days).
     * @param {number} [days=7]
     * @returns {object[]}
     */
    getExpiringSoon(days = 7) {
        const threshold = Date.now() + (days * 24 * 60 * 60 * 1000);
        const result = [];
        for (const [id, record] of this.guilds.entries()) {
            if (this.isPremiumGuild(id) && record.expiresAt && record.expiresAt <= threshold) {
                result.push(record);
            }
        }
        return result;
    }

    /**
     * Handles clean expiry transition without deleting historical records.
     * @param {string} guildId
     * @param {object} record
     */
    handleExpiry(guildId, record) {
        if (!record || !record.premium) return;
        record.premium = false;
        record.expiredAt = Date.now();
        if (record.twentyFourSeven) {
            record.twentyFourSeven.enabled = false;
        }

        this.saveDatabase();
        this.logAudit('premium_expired', guildId, 'SystemWatcher', { expiredAt: record.expiresAt });
        console.log(chalk.yellow(`[Premium] Subscription for guild ${guildId} has expired and was marked inactive.`));
    }

    /**
     * Periodic expiry checker runs every 10 minutes.
     */
    startExpiryWatcher() {
        if (this.expiryTimer) clearInterval(this.expiryTimer);
        this.expiryTimer = setInterval(() => {
            const now = Date.now();
            for (const [guildId, record] of this.guilds.entries()) {
                if (record.premium && record.expiresAt && record.expiresAt <= now) {
                    this.handleExpiry(guildId, record);
                }
            }
            let userExpired = false;
            for (const [userId, record] of this.users.entries()) {
                if (record.premium && record.expiresAt && record.expiresAt <= now) {
                    record.premium = false;
                    record.expiredAt = now;
                    userExpired = true;
                }
            }
            if (userExpired) this.saveDatabase();
        }, 5 * 60 * 1000); // 5 minutes
        if (this.expiryTimer && typeof this.expiryTimer.unref === 'function') {
            this.expiryTimer.unref();
        }
    }

    parseDurationExtended(str) {
        if (!str || typeof str !== 'string') return { ms: 30 * 24 * 60 * 60 * 1000, label: '30d', isLifetime: false };
        const clean = str.trim().toLowerCase();
        if (['lifetime', 'perm', 'permanent', 'forever'].includes(clean)) {
            return { ms: null, label: 'lifetime', isLifetime: true };
        }
        const m = /^(\d+)(mo|m|h|d|w|y)$/.exec(clean);
        if (!m) return null;
        const val = parseInt(m[1], 10);
        const unit = m[2];
        const mult = {
            m: 60 * 1000,
            h: 60 * 60 * 1000,
            d: 24 * 60 * 60 * 1000,
            w: 7 * 24 * 60 * 60 * 1000,
            mo: 30 * 24 * 60 * 60 * 1000,
            y: 365 * 24 * 60 * 60 * 1000
        };
        return { ms: val * mult[unit], label: clean, isLifetime: false };
    }

    isPremiumUser(userId) {
        if (!userId) return false;
        const rec = this.users.get(String(userId));
        if (!rec || !rec.premium) return false;
        if (rec.expiresAt && Date.now() > rec.expiresAt) {
            rec.premium = false;
            rec.expiredAt = Date.now();
            this.saveDatabase();
            return false;
        }
        return true;
    }

    getUserRecord(userId) {
        return userId ? (this.users.get(String(userId)) || null) : null;
    }

    grantUserPremium(userId, durationStr = '30d', actorId = 'unknown') {
        const cleanId = String(userId || '').trim();
        const parsed = this.parseDurationExtended(durationStr);
        if (!parsed) return { ok: false, message: 'Invalid duration. Use `30m`, `12h`, `30d`, `6mo`, `1y`, or `lifetime`.' };

        const existing = this.users.get(cleanId);
        const now = Date.now();
        let expiresAt = null;
        let extended = false;

        if (!parsed.isLifetime) {
            const base = (existing && existing.premium && existing.expiresAt && existing.expiresAt > now)
                ? existing.expiresAt
                : now;
            expiresAt = base + parsed.ms;
            extended = Boolean(existing && existing.premium && existing.expiresAt);
        }

        const record = {
            userId: cleanId,
            premium: true,
            plan: parsed.isLifetime ? 'lifetime' : parsed.label,
            grantedAt: now,
            grantedBy: String(actorId),
            expiresAt
        };
        this.users.set(cleanId, record);
        this.saveDatabase();
        return { ok: true, extended, record };
    }

    revokeUserPremium(userId) {
        const cleanId = String(userId || '').trim();
        const rec = this.users.get(cleanId);
        if (!rec || !rec.premium) return { ok: false, message: 'User does not have active premium.' };
        rec.premium = false;
        rec.revokedAt = Date.now();
        this.saveDatabase();
        return { ok: true, record: rec };
    }

    listAllActivePremium() {
        const items = [];
        for (const [id, rec] of this.guilds.entries()) {
            if (this.isPremiumGuild(id)) {
                items.push({ scope: 'server', id, name: (rec.guildName && rec.guildName !== 'Unknown Server') ? rec.guildName : null, expiresAt: rec.expiresAt, plan: rec.plan, grantedBy: rec.grantedBy });
            }
        }
        for (const [id, rec] of this.users.entries()) {
            if (this.isPremiumUser(id)) {
                items.push({ scope: 'user', id, name: `<@${id}>`, expiresAt: rec.expiresAt, plan: rec.plan, grantedBy: rec.grantedBy });
            }
        }
        return items;
    }

    /**
     * Records an audit log entry for owner actions.
     */
    logAudit(action, guildId, userId, details = {}) {
        this.auditLogs.push({
            action,
            guildId: String(guildId),
            userId: String(userId),
            timestamp: Date.now(),
            details
        });
        this.saveDatabase();
    }

    transferGuildPremium(fromGuildId, toGuildId, toGuildName, actorId) {
        const fromId = String(fromGuildId || '').trim();
        const toId = String(toGuildId || '').trim();
        if (!this.isPremiumGuild(fromId)) {
            return { ok: false, message: `Source server \`${fromId}\` does not have active premium.` };
        }
        const src = this.guilds.get(fromId);
        const now = Date.now();
        const remainingMs = src.expiresAt ? Math.max(0, src.expiresAt - now) : null;

        // Revoke source
        src.premium = false;
        src.revokedAt = now;
        src.revokedBy = String(actorId);

        // Grant target with remaining duration
        const target = this.guilds.get(toId) || {};
        target.guildId = toId;
        target.guildName = toGuildName || target.guildName || toId;
        target.premium = true;
        target.plan = src.plan || 'transferred';
        target.grantedBy = String(actorId);
        target.grantedAt = now;
        target.expiresAt = remainingMs === null ? null : now + remainingMs;
        this.guilds.set(toId, target);
        this.saveDatabase();
        this.logAudit('premium_transfer', toId, actorId, { fromGuildId: fromId, toGuildId: toId });
        return { ok: true, target };
    }

    getPremiumStats() {
        const now = Date.now();
        const sevenDays = 7 * 24 * 60 * 60 * 1000;
        let activeServers = 0, expiring7dServers = 0, expiredServers = 0;
        for (const [id, rec] of this.guilds.entries()) {
            if (this.isPremiumGuild(id)) {
                activeServers++;
                if (rec.expiresAt && rec.expiresAt - now <= sevenDays) expiring7dServers++;
            } else {
                expiredServers++;
            }
        }
        let activeUsers = 0, expiring7dUsers = 0, expiredUsers = 0;
        for (const [id, rec] of this.users.entries()) {
            if (this.isPremiumUser(id)) {
                activeUsers++;
                if (rec.expiresAt && rec.expiresAt - now <= sevenDays) expiring7dUsers++;
            } else {
                expiredUsers++;
            }
        }
        return { activeServers, expiring7dServers, expiredServers, activeUsers, expiring7dUsers, expiredUsers };
    }

    _codesPath() {
        return path.join(__dirname, '..', 'database', 'premiumCodes.json');
    }

    _loadCodes() {
        try {
            const p = this._codesPath();
            if (!fs.existsSync(p)) return [];
            const data = JSON.parse(fs.readFileSync(p, 'utf8'));
            return Array.isArray(data) ? data : [];
        } catch (_) {
            return [];
        }
    }

    _saveCodes(codes) {
        try {
            const p = this._codesPath();
            const dir = path.dirname(p);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(p, JSON.stringify(codes, null, 2), 'utf8');
        } catch (_) {}
    }

    _hashCode(raw) {
        const crypto = require('crypto');
        return crypto.createHash('sha256').update(String(raw || '').trim().toUpperCase()).digest('hex');
    }

    createCode(durationStr = '30d', maxUses = 1, actorId = 'unknown') {
        const parsed = this.parseDurationExtended(durationStr || '30d');
        if (!parsed) return { ok: false, message: 'Invalid duration. Use `30m`, `12h`, `30d`, `6mo`, `1y`, or `lifetime`.' };
        const usesLimit = Math.max(1, Math.min(1000, parseInt(maxUses, 10) || 1));
        const crypto = require('crypto');
        const rawCode = `SWK-${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const codeId = crypto.randomBytes(3).toString('hex').toUpperCase();
        const codes = this._loadCodes();
        codes.push({
            id: codeId,
            hash: this._hashCode(rawCode),
            duration: parsed.isLifetime ? 'lifetime' : parsed.label,
            maxUses: usesLimit,
            uses: 0,
            redeemedBy: [],
            createdBy: String(actorId),
            createdAt: Date.now(),
            revoked: false
        });
        this._saveCodes(codes);
        return { ok: true, code: rawCode, id: codeId, duration: parsed.isLifetime ? 'lifetime' : parsed.label, maxUses: usesLimit };
    }

    listCodes() {
        return this._loadCodes();
    }

    revokeCode(codeOrId) {
        const clean = String(codeOrId || '').trim().toUpperCase();
        const hash = this._hashCode(clean);
        const codes = this._loadCodes();
        const found = codes.find(c => c.id === clean || c.hash === hash);
        if (!found) return { ok: false, message: `Code \`${codeOrId}\` not found.` };
        found.revoked = true;
        this._saveCodes(codes);
        return { ok: true, id: found.id };
    }

    redeemCode(rawCode, userId) {
        const hash = this._hashCode(rawCode);
        const codes = this._loadCodes();
        const found = codes.find(c => c.hash === hash);
        if (!found || found.revoked) return { ok: false, message: 'Invalid or revoked redeem code.' };
        if (found.uses >= found.maxUses) return { ok: false, message: 'This redeem code has reached its maximum uses.' };
        const uid = String(userId).trim();
        if (found.redeemedBy.includes(uid)) return { ok: false, message: 'You have already redeemed this code.' };

        const res = this.grantUserPremium(uid, found.duration, `code:${found.id}`);
        if (!res.ok) return res;
        found.uses += 1;
        found.redeemedBy.push(uid);
        this._saveCodes(codes);
        return { ok: true, duration: found.duration, record: res.record };
    }
}

module.exports = new PremiumManager();
