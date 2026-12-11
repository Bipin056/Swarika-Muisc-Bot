/**
 * Swarika Entitlement Manager
 * Single Source of Truth for:
 * - Server Premium (Guild Entitlement)
 * - Individual No-Prefix (User Entitlement)
 * - Server Owner Guild No-Prefix
 * - Feature Gates (24/7, Custom Branding, Advanced Queue, Audio Filters)
 */

const chalk = require('chalk');
const db = require('./PlatformDatabase');
const authManager = require('./AuthorizationManager');

class EntitlementManager {
    constructor() {
        this.db = db;
        this.authManager = authManager;
        this.startExpiryWatcher();
    }

    /**
     * Parses duration string (7d, 30d, 90d, 1y, permanent) to milliseconds.
     * @param {string|number|null} durationStr
     * @returns {number|null} Milliseconds or null for permanent
     */
    parseDuration(durationStr) {
        if (!durationStr || durationStr === 'permanent' || durationStr === 'perm' || durationStr === 'forever') {
            return null;
        }

        const str = String(durationStr).toLowerCase().trim();
        const match = str.match(/^(\d+)\s*(d|day|days|w|week|weeks|m|month|months|y|year|years|h|hour|hours)?$/);
        if (!match) return null;

        const val = parseInt(match[1], 10);
        const unit = match[2] || 'd';

        switch (unit) {
            case 'h':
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
            case 'm':
            case 'month':
            case 'months':
                return val * 30 * 24 * 60 * 60 * 1000;
            case 'y':
            case 'year':
            case 'years':
                return val * 365 * 24 * 60 * 60 * 1000;
            default:
                return val * 24 * 60 * 60 * 1000;
        }
    }

    // =========================================================================
    // 1. SERVER PREMIUM (GUILD ENTITLEMENT)
    // =========================================================================

    /**
     * Checks if a guild currently has active Server Premium.
     * @param {string} guildId
     * @returns {boolean}
     */
    hasGuildPremium(guildId) {
        if (!guildId) return false;
        const gId = String(guildId);
        const record = this.db.data.entitlements.guilds[gId];
        if (record && record.active) {
            if (record.expiresAt && Date.now() > record.expiresAt) {
                this.handleGuildExpiry(gId, record);
            } else {
                return true;
            }
        }

        // Fall back to PremiumManager (database/premium.json)
        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager.isPremiumGuild(gId)) {
                return true;
            }
        } catch (_) {}

        return false;
    }

    /**
     * Gets Server Premium record for a guild.
     * @param {string} guildId
     * @returns {object|null}
     */
    getGuildPremium(guildId) {
        if (!guildId) return null;
        const gId = String(guildId);
        const record = this.db.data.entitlements.guilds[gId];
        if (record && record.active) {
            if (record.expiresAt && Date.now() > record.expiresAt) {
                this.handleGuildExpiry(gId, record);
            } else {
                return record;
            }
        }

        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager.isPremiumGuild(gId)) {
                const pmRec = PremiumManager.getGuildRecord(gId);
                if (pmRec && pmRec.premium) {
                    return {
                        guildId: gId,
                        active: true,
                        tier: pmRec.plan || 'server_premium',
                        plan: pmRec.plan || 'server_premium',
                        expiresAt: pmRec.expiresAt ?? null,
                        grantedBy: pmRec.grantedBy || null,
                        features: {
                            twentyFourSeven: true,
                            customBranding: true,
                            advancedQueue: true,
                            audioFilters: true
                        }
                    };
                }
            }
        } catch (_) {}

        return record || null;
    }

    /**
     * Grants Server Premium to a guild. Supports string duration or options object.
     * Auto-extends existing active duration (Spec 71).
     * @param {string} guildId
     * @param {string|object} [durationOrOptions]
     * @param {string} [grantedBy]
     * @param {string} [plan]
     * @returns {Promise<{ success: boolean, alreadyActive?: boolean, record: object }>}
     */
    async grantGuildPremium(guildId, durationOrOptions = null, grantedBy = 'System', plan = null) {
        if (!guildId) return { success: false, alreadyActive: false, error: 'Invalid guild ID' };
        const gId = String(guildId);
        const existing = this.db.data.entitlements.guilds[gId];

        let duration = null;
        let guildName = '';
        let finalGrantedBy = grantedBy;
        let finalPlan = plan;

        if (typeof durationOrOptions === 'object' && durationOrOptions !== null) {
            duration = durationOrOptions.duration || null;
            guildName = durationOrOptions.guildName || '';
            finalGrantedBy = durationOrOptions.grantedBy || grantedBy;
            finalPlan = durationOrOptions.plan || plan;
        } else {
            duration = durationOrOptions;
        }

        if (existing && existing.active && (!existing.expiresAt || existing.expiresAt > Date.now())) {
            if (!existing.expiresAt) {
                return { success: true, alreadyActive: true, record: existing };
            }
            if (duration) {
                return this.extendGuildPremium(gId, duration, finalGrantedBy);
            }
            return { success: true, alreadyActive: true, record: existing };
        }

        const durationMs = this.parseDuration(duration);
        const now = Date.now();
        const expiresAt = durationMs ? now + durationMs : null;
        const resolvedPlan = finalPlan || (durationMs ? `${duration}` : 'permanent');

        const record = {
            guildId: gId,
            guildName: guildName || existing?.guildName || 'Discord Server',
            active: true,
            plan: resolvedPlan,
            grantedAt: now,
            expiresAt,
            grantedBy: String(finalGrantedBy),
            features: {
                twentyFourSeven: true,
                customBranding: true,
                ownerNoPrefix: true,
                advancedQueue: true,
                audioFilters: true
            }
        };

        this.db.data.entitlements.guilds[gId] = record;
        this.db.save();

        this.authManager.logAudit('guild_premium_granted', gId, finalGrantedBy, { plan: resolvedPlan, expiresAt });
        console.log(chalk.green(`[Entitlement] Server Premium granted to guild ${gId} (${record.guildName}) by ${finalGrantedBy} [Plan: ${resolvedPlan}]`));
        return { success: true, alreadyActive: false, record };
    }

    /**
     * Revokes Server Premium from a guild.
     * @param {string} guildId
     * @param {string} revokedBy
     * @returns {{ success: boolean, record?: object, error?: string }}
     */
    revokeGuildPremium(guildId, revokedBy = 'System') {
        if (!guildId) return { success: false, error: 'Invalid guild ID' };
        const gId = String(guildId);
        const record = this.db.data.entitlements.guilds[gId];
        if (!record || !record.active) {
            return { success: false, error: 'Guild does not have active Server Premium' };
        }

        record.active = false;
        record.revokedAt = Date.now();
        record.revokedBy = String(revokedBy);

        // Turn off 24/7 if enabled
        if (this.db.data.guilds[gId]?.twentyFourSeven) {
            this.db.data.guilds[gId].twentyFourSeven.enabled = false;
        }

        this.db.save();
        this.authManager.logAudit('guild_premium_revoked', gId, revokedBy, {});
        console.log(chalk.yellow(`[Entitlement] Server Premium revoked for guild ${gId} by ${revokedBy}`));
        return { success: true, record };
    }

    /**
     * Extends Server Premium for a guild.
     * @param {string} guildId
     * @param {string|number} duration
     * @param {string} extendedBy
     * @returns {{ success: boolean, record?: object, error?: string }}
     */
    extendGuildPremium(guildId, duration, extendedBy = 'System') {
        if (!guildId || !duration) return { success: false, error: 'Invalid guild ID or duration' };
        const gId = String(guildId);
        const record = this.db.data.entitlements.guilds[gId];
        if (!record) {
            return this.grantGuildPremium(gId, { duration, grantedBy: extendedBy });
        }

        const addMs = this.parseDuration(duration);
        if (addMs === null) {
            // Extended to permanent
            record.active = true;
            record.expiresAt = null;
            record.plan = 'permanent';
        } else {
            const now = Date.now();
            const baseTs = (record.active && record.expiresAt && record.expiresAt > now)
                ? record.expiresAt
                : now;
            record.active = true;
            record.expiresAt = baseTs + addMs;
            record.plan = `extended_${duration}`;
        }

        this.db.save();
        this.authManager.logAudit('guild_premium_extended', gId, extendedBy, { duration, expiresAt: record.expiresAt });
        return { success: true, record };
    }

    getAllPremiumGuilds() {
        const active = [];
        for (const [id, r] of Object.entries(this.db.data.entitlements.guilds)) {
            if (this.hasGuildPremium(id)) {
                active.push(r);
            }
        }
        return active;
    }

    // =========================================================================
    // 2. INDIVIDUAL NO-PREFIX (USER ENTITLEMENT)
    // =========================================================================

    /**
     * Centralized Check: Does this user have active Global Individual No-Prefix?
     * Never requires guildId.
     * Evaluates persistent DB record, active/status flag, expiration timestamp, and Bot Owner bypass.
     * @param {string} userId
     * @returns {boolean}
     */
    isGlobalNoPrefixUser(userId) {
        if (!userId) return false;
        const uId = String(userId).trim();
        if (this.authManager && this.authManager.isBotOwner(uId)) return true;

        const record = this.db.data.entitlements.users[uId];
        if (record) {
            const isActive = record.active !== false && record.status !== 'expired' && record.status !== 'revoked' && record.status !== 'inactive';
            if (isActive) {
                if (record.expiresAt && Date.now() > record.expiresAt) {
                    this.handleUserExpiry(uId, record);
                } else {
                    return true;
                }
            }
        }

        // Check active 7-Day Free Trial (Section 51-56 & 67)
        if (this.db.data.noPrefixTrials && this.db.data.noPrefixTrials[uId]) {
            const trial = this.db.data.noPrefixTrials[uId];
            if (trial.status === 'active' && trial.expiresAt && Date.now() < trial.expiresAt) {
                return true;
            }
        }

        // Also check PremiumManager legacy globalNoPrefixUsers set if present
        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager && PremiumManager.globalNoPrefixUsers && PremiumManager.globalNoPrefixUsers.has(uId)) {
                return true;
            }
        } catch (_) {}

        return false;
    }

    /**
     * Canonical alias for isGlobalNoPrefixUser.
     * @param {string} userId
     * @returns {boolean}
     */
    hasGlobalNoPrefix(userId) {
        return this.isGlobalNoPrefixUser(userId);
    }

    /**
     * Alias for hasGlobalNoPrefix.
     * @param {string} userId
     * @returns {boolean}
     */
    hasUserNoPrefix(userId) {
        return this.isGlobalNoPrefixUser(userId);
    }

    /**
     * Gets Individual No-Prefix record for a user.
     * @param {string} userId
     * @returns {object|null}
     */
    getUserNoPrefix(userId) {
        if (!userId) return null;
        const uId = String(userId).trim();
        const record = this.db.data.entitlements.users[uId];
        if (record) {
            const isActive = record.active !== false && record.status !== 'expired' && record.status !== 'revoked' && record.status !== 'inactive';
            if (isActive && record.expiresAt && Date.now() > record.expiresAt) {
                this.handleUserExpiry(uId, record);
                return record;
            }
            if (isActive) return record;
        }

        // Return active trial info if present
        if (this.db.data.noPrefixTrials && this.db.data.noPrefixTrials[uId]) {
            const trial = this.db.data.noPrefixTrials[uId];
            if (trial.status === 'active' && trial.expiresAt && Date.now() < trial.expiresAt) {
                return {
                    userId: uId,
                    type: 'trial_no_prefix',
                    status: 'active',
                    active: true,
                    plan: '7-Day Free Trial',
                    grantedAt: trial.claimedAt,
                    expiresAt: trial.expiresAt,
                    grantedBy: 'Free Trial'
                };
            }
        }

        return record || null;
    }

    /**
     * Canonical alias for grantIndividualNoPrefix.
     */
    async grantGlobalNoPrefix(userId, durationOrOptions = null, grantedBy = 'System', plan = null) {
        return await this.grantIndividualNoPrefix(userId, durationOrOptions, grantedBy, plan);
    }

    /**
     * Grants Individual Global No-Prefix to a user. Supports duration string or options object.
     * Auto-extends existing active duration (Spec 71).
     * @param {string} userId
     * @param {string|object} [durationOrOptions]
     * @param {string} [grantedBy]
     * @param {string} [plan]
     * @returns {Promise<{ success: boolean, alreadyActive?: boolean, record: object }>}
     */
    async grantIndividualNoPrefix(userId, durationOrOptions = null, grantedBy = 'System', plan = null) {
        if (!userId) return { success: false, alreadyActive: false, error: 'Invalid user ID' };
        const uId = String(userId);
        const existing = this.db.data.entitlements.users[uId];

        let duration = null;
        let finalGrantedBy = grantedBy;
        let finalPlan = plan;

        if (typeof durationOrOptions === 'object' && durationOrOptions !== null) {
            duration = durationOrOptions.duration || null;
            finalGrantedBy = durationOrOptions.grantedBy || grantedBy;
            finalPlan = durationOrOptions.plan || plan;
        } else {
            duration = durationOrOptions;
        }

        if (existing && existing.active && (!existing.expiresAt || existing.expiresAt > Date.now())) {
            if (!existing.expiresAt) {
                return { success: true, alreadyActive: true, record: existing };
            }
            if (duration) {
                return this.extendIndividualNoPrefix(uId, duration, finalGrantedBy);
            }
            return { success: true, alreadyActive: true, record: existing };
        }

        const durationMs = this.parseDuration(duration);
        const now = Date.now();
        const expiresAt = durationMs ? now + durationMs : null;
        const resolvedPlan = finalPlan || (durationMs ? `${duration}` : 'permanent');

        const record = {
            userId: uId,
            type: 'global_no_prefix',
            status: 'active',
            active: true,
            plan: resolvedPlan,
            grantedAt: now,
            expiresAt,
            grantedBy: String(finalGrantedBy)
        };

        this.db.data.entitlements.users[uId] = record;
        this.db.save();

        // Sync in-memory to PremiumManager
        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager && PremiumManager.globalNoPrefixUsers) {
                PremiumManager.globalNoPrefixUsers.add(uId);
            }
        } catch (_) {}

        this.authManager.logAudit('individual_noprefix_granted', uId, finalGrantedBy, { plan: resolvedPlan, expiresAt });
        console.log(chalk.cyan(`[Entitlement] Individual No-Prefix granted to user ${uId} by ${finalGrantedBy} [Plan: ${resolvedPlan}]`));
        return { success: true, alreadyActive: false, record };
    }

    /**
     * Canonical alias for granting Individual No-Prefix (Spec 35 & 62).
     */
    async grantUserNoPrefix(userId, duration = null, grantedBy = 'System', plan = null) {
        return await this.grantIndividualNoPrefix(userId, duration, grantedBy, plan);
    }

    /**
     * Canonical alias for revoking Individual No-Prefix.
     */
    revokeUserNoPrefix(userId, revokedBy = 'System') {
        return this.revokeIndividualNoPrefix(userId, revokedBy);
    }

    /**
     * Revokes Individual Global No-Prefix from a user.
     * @param {string} userId
     * @param {string} revokedBy
     * @returns {{ success: boolean, record?: object, error?: string }}
     */
    revokeIndividualNoPrefix(userId, revokedBy = 'System') {
        if (!userId) return { success: false, error: 'Invalid user ID' };
        const uId = String(userId);
        const record = this.db.data.entitlements.users[uId];
        if (!record || !record.active) {
            return { success: false, error: 'User does not have active Individual No-Prefix' };
        }

        record.active = false;
        record.status = 'revoked';
        record.revokedAt = Date.now();
        record.revokedBy = String(revokedBy);

        // Sync in-memory to PremiumManager
        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager && PremiumManager.globalNoPrefixUsers) {
                PremiumManager.globalNoPrefixUsers.delete(uId);
            }
        } catch (_) {}

        this.db.save();
        this.authManager.logAudit('individual_noprefix_revoked', uId, revokedBy, {});
        console.log(chalk.yellow(`[Entitlement] Individual No-Prefix revoked for user ${uId} by ${revokedBy}`));
        return { success: true, record };
    }

    /**
     * Extends Individual No-Prefix for a user.
     * @param {string} userId
     * @param {string|number} duration
     * @param {string} extendedBy
     * @returns {{ success: boolean, record?: object, error?: string }}
     */
    extendIndividualNoPrefix(userId, duration, extendedBy = 'System') {
        if (!userId || !duration) return { success: false, error: 'Invalid user ID or duration' };
        const uId = String(userId);
        const record = this.db.data.entitlements.users[uId];
        if (!record) {
            return this.grantIndividualNoPrefix(uId, { duration, grantedBy: extendedBy });
        }

        const addMs = this.parseDuration(duration);
        if (addMs === null) {
            record.active = true;
            record.status = 'active';
            record.expiresAt = null;
            record.plan = 'permanent';
        } else {
            const now = Date.now();
            const baseTs = (record.active && record.expiresAt && record.expiresAt > now)
                ? record.expiresAt
                : now;
            record.active = true;
            record.status = 'active';
            record.expiresAt = baseTs + addMs;
            record.plan = `extended_${duration}`;
        }

        this.db.save();
        this.authManager.logAudit('individual_noprefix_extended', uId, extendedBy, { duration, expiresAt: record.expiresAt });
        return { success: true, record };
    }

    getAllGlobalNoPrefixUsers() {
        const users = new Set();
        for (const [id, r] of Object.entries(this.db.data.entitlements.users)) {
            if (this.isGlobalNoPrefixUser(id)) {
                users.add(id);
            }
        }
        if (this.db.data.noPrefixTrials) {
            for (const [id, t] of Object.entries(this.db.data.noPrefixTrials)) {
                if (this.isGlobalNoPrefixUser(id)) {
                    users.add(id);
                }
            }
        }
        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager && PremiumManager.globalNoPrefixUsers) {
                for (const uid of PremiumManager.globalNoPrefixUsers) {
                    if (this.isGlobalNoPrefixUser(uid)) {
                        users.add(uid);
                    }
                }
            }
        } catch (_) {}
        return Array.from(users);
    }

    // =========================================================================
    // 3. GUILD NO-PREFIX (SPEC 34: SERVER OWNER ONLY)
    // =========================================================================

    /**
     * Checks if a user has Guild-Level No-Prefix.
     * Per Spec 34: "Guild no-prefix is ONLY for the SERVER OWNER.
     * Server Premium + Guild Owner = Guild No-Prefix.
     * Do NOT give guild no-prefix to administrators or normal members."
     * @param {string} guildId
     * @param {string} userId
     * @param {string} [guildOwnerId]
     * @returns {boolean}
     */
    hasGuildNoPrefix(guildId, userId, guildOwnerId = null) {
        if (!guildId || !userId) return false;
        if (!this.hasGuildPremium(guildId)) return false;

        // If guildOwnerId is provided, enforce that ONLY the Server Owner gets guild no-prefix
        if (guildOwnerId) {
            return String(userId) === String(guildOwnerId);
        }

        return false;
    }

    /**
     * Master Check: Can this user execute a music command without prefix in this guild?
     * Authorized if:
     * 1. User has Individual Global No-Prefix, OR
     * 2. Guild has Server Premium AND user is the Server Owner (Spec 34).
     * @param {string} guildId
     * @param {string} userId
     * @param {string} [guildOwnerId]
     * @returns {boolean}
     */
    canUserUseNoPrefix(guildId, userId, guildOwnerId = null) {
        if (!userId) return false;
        // 0. Bot Owner unrestricted access
        if (this.authManager && this.authManager.isBotOwner(userId)) return true;

        // 1. Individual Global No-Prefix (Works across ALL guilds, NO guildId required)
        if (this.isGlobalNoPrefixUser(userId)) return true;

        // 2. Server Premium Guild No-Prefix (Strictly for Server Owner of Server Premium guild)
        if (guildId && this.hasGuildNoPrefix(guildId, userId, guildOwnerId)) return true;

        return false;
    }

    // =========================================================================
    // 4. FEATURE GATES
    // =========================================================================

    /**
     * Checks if a specific feature is enabled for a guild.
     * @param {string} guildId
     * @param {string} featureName '247' | 'custom_branding' | 'advanced_queue' | 'audio_filters'
     * @returns {boolean}
     */
    hasFeature(guildId, featureName) {
        if (!guildId) return false;
        if (!this.hasGuildPremium(guildId)) return false;

        const record = this.getGuildPremium(guildId);
        if (!record) return false;
        const features = record.features || {};

        switch (featureName) {
            case '247':
            case 'twentyFourSeven':
                return features.twentyFourSeven !== undefined ? Boolean(features.twentyFourSeven) : true;
            case 'custom_branding':
            case 'customBranding':
                return features.customBranding !== undefined ? Boolean(features.customBranding) : true;
            case 'advanced_queue':
            case 'advancedQueue':
                return features.advancedQueue !== undefined ? Boolean(features.advancedQueue) : true;
            case 'audio_filters':
            case 'audioFilters':
                return features.audioFilters !== undefined ? Boolean(features.audioFilters) : true;
            default:
                return false;
        }
    }

    // =========================================================================
    // 5. EXPIRATION LIFECYCLE
    // =========================================================================

    handleGuildExpiry(guildId, record) {
        record.active = false;
        record.expiredAt = Date.now();

        // Disable 24/7
        if (this.db.data.guilds[guildId]?.twentyFourSeven) {
            this.db.data.guilds[guildId].twentyFourSeven.enabled = false;
        }

        this.db.save();
        this.authManager.logAudit('guild_premium_expired', guildId, 'SystemExpiryWatcher', {});
        console.log(chalk.yellow(`[Entitlement] Server Premium for guild ${guildId} has expired.`));
    }

    handleUserExpiry(userId, record) {
        record.active = false;
        record.status = 'expired';
        record.expiredAt = Date.now();

        // Sync in-memory to PremiumManager
        try {
            const PremiumManager = require('./PremiumManager');
            if (PremiumManager && PremiumManager.globalNoPrefixUsers) {
                PremiumManager.globalNoPrefixUsers.delete(String(userId));
            }
        } catch (_) {}

        this.db.save();
        this.authManager.logAudit('individual_noprefix_expired', userId, 'SystemExpiryWatcher', {});
        console.log(chalk.yellow(`[Entitlement] Global No-Prefix for user ${userId} has expired.`));
    }

    startExpiryWatcher() {
        const timer = setInterval(() => {
            const now = Date.now();
            for (const [gid, r] of Object.entries(this.db.data.entitlements.guilds)) {
                if (r.active && r.expiresAt && r.expiresAt <= now) {
                    this.handleGuildExpiry(gid, r);
                }
            }
            for (const [uid, r] of Object.entries(this.db.data.entitlements.users)) {
                if (r.active && r.expiresAt && r.expiresAt <= now) {
                    this.handleUserExpiry(uid, r);
                }
            }
        }, 5 * 60 * 1000); // 5 minutes
        if (timer && typeof timer.unref === 'function') {
            timer.unref();
        }
    }
}

module.exports = new EntitlementManager();
