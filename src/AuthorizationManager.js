/**
 * Swarika Authorization Manager
 * Centralized Security, Staff, and Owner Authorization System
 * 
 * Rules:
 * - Primary Bot Owner has full, unrestricted access.
 * - Authorized staff accounts have granular permissions.
 * - Server administrators / normal members cannot grant themselves permissions.
 * - Product/pricing configuration is restricted to Bot Owner only.
 */

const config = require('../config');
const db = require('./PlatformDatabase');

const ALL_PERMISSIONS = [
    'PREMIUM_GRANT',
    'PREMIUM_REVOKE',
    'PREMIUM_EXTEND',
    'PREMIUM_VIEW',
    'NOPREFIX_GRANT',
    'NOPREFIX_REVOKE',
    'NOPREFIX_VIEW',
    '247_MANAGE',
    'CUSTOMER_VIEW',
    'TICKET_MANAGE',
    'REFUND_MANAGE',
    'PROMO_MANAGE'
];

const PERM_TO_ACCESS_GROUP = Object.freeze({
    PREMIUM_GRANT: 'premium_manage',
    PREMIUM_REVOKE: 'premium_manage',
    PREMIUM_EXTEND: 'premium_manage',
    PREMIUM_VIEW: 'premium_manage',
    NOPREFIX_GRANT: 'np_manage',
    NOPREFIX_REVOKE: 'np_manage',
    NOPREFIX_VIEW: 'np_manage',
    CUSTOMER_VIEW: 'user_tools'
});

class AuthorizationManager {
    constructor() {
        this.db = db;
        this.permissionsList = ALL_PERMISSIONS;
    }

    /**
     * Checks if a user is the primary Bot Owner.
     * Evaluates OWNER_ID, BOT_OWNER_ID, config.bot.ownerId, and fallback owner.
     * @param {string} userId
     * @param {import('discord.js').Client} [client]
     * @returns {boolean}
     */
    isBotOwner(userId, client = null) {
        if (!userId) return false;
        const access = require('../utils/access');
        if (access.isOwner(userId)) return true;

        const targetId = String(userId).trim();
        if (client && client.application?.owner) {
            const appOwner = client.application.owner;
            if (appOwner.id === targetId) return true;
            if (appOwner.members && typeof appOwner.members.has === 'function' && appOwner.members.has(targetId)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Checks if a user is an active staff member.
     * @param {string} userId
     * @returns {boolean}
     */
    isStaff(userId) {
        if (!userId) return false;
        const access = require('../utils/access');
        if (access.isTeam(userId)) return true;

        const targetId = String(userId);
        const staffRecord = this.db.data.staff[targetId];
        if (!staffRecord || !staffRecord.active) return false;

        if (staffRecord.expiresAt && Date.now() > staffRecord.expiresAt) {
            staffRecord.active = false;
            this.db.save();
            return false;
        }

        return true;
    }

    /**
     * Checks if user has a specific permission.
     * Bot Owner automatically has all permissions.
     * @param {string} userId
     * @param {string} permission
     * @returns {boolean}
     */
    hasPermission(userId, permission) {
        if (!userId) return false;
        const targetId = String(userId);
        if (this.isBotOwner(targetId)) return true;

        const staffRecord = this.db.data.staff[targetId];
        if (!staffRecord || !staffRecord.active) return false;

        if (staffRecord.expiresAt && Date.now() > staffRecord.expiresAt) {
            staffRecord.active = false;
            this.db.save();
            return false;
        }

        return Array.isArray(staffRecord.permissions) && staffRecord.permissions.includes(permission);
    }

    /**
     * Returns effective permissions list for a user.
     * @param {string} userId
     * @returns {string[]}
     */
    getEffectivePermissions(userId) {
        if (!userId) return [];
        const targetId = String(userId);
        if (this.isBotOwner(targetId)) {
            return [...ALL_PERMISSIONS];
        }
        if (this.isStaff(targetId)) {
            const record = this.db.data.staff[targetId];
            return record && Array.isArray(record.permissions) ? [...record.permissions] : [];
        }
        return [];
    }

    // --- Granular Capability Checkers ---

    canGrantPremium(userId) {
        return this.hasPermission(userId, 'PREMIUM_GRANT');
    }

    canRevokePremium(userId) {
        return this.hasPermission(userId, 'PREMIUM_REVOKE');
    }

    canExtendPremium(userId) {
        return this.hasPermission(userId, 'PREMIUM_EXTEND');
    }

    canViewPremium(userId) {
        return this.hasPermission(userId, 'PREMIUM_VIEW') || this.canGrantPremium(userId);
    }

    canGrantNoPrefix(userId) {
        return this.hasPermission(userId, 'NOPREFIX_GRANT');
    }

    canRevokeNoPrefix(userId) {
        return this.hasPermission(userId, 'NOPREFIX_REVOKE');
    }

    canViewNoPrefix(userId) {
        return this.hasPermission(userId, 'NOPREFIX_VIEW') || this.canGrantNoPrefix(userId);
    }

    canManage247(userId) {
        return this.hasPermission(userId, '247_MANAGE') || this.canGrantPremium(userId);
    }

    canViewCustomer(userId) {
        return this.hasPermission(userId, 'CUSTOMER_VIEW');
    }

    canManageRefunds(userId) {
        return this.hasPermission(userId, 'REFUND_MANAGE');
    }

    canManageTickets(userId) {
        return this.hasPermission(userId, 'TICKET_MANAGE') || this.isStaff(userId);
    }

    canManagePromotions(userId) {
        return this.hasPermission(userId, 'PROMO_MANAGE');
    }

    canManageProducts(userId) {
        return this.isBotOwner(userId);
    }

    // --- Staff Management (Owner-Only Actions) ---

    /**
     * Adds or updates a staff member.
     * @param {string} userId
     * @param {string[]} permissions
     * @param {string} addedBy
     * @param {number|null} [durationMs=null]
     * @returns {{ success: boolean, record?: object, error?: string }}
     */
    addStaff(userId, permissions = null, addedBy = 'Owner', durationMs = null) {
        if (!userId) return { success: false, error: 'Invalid user ID' };
        const targetId = String(userId);

        const existingRecord = this.db.data.staff[targetId];
        const previousPermissions = existingRecord && Array.isArray(existingRecord.permissions)
            ? [...existingRecord.permissions]
            : [];

        let finalPermissions;
        if (Array.isArray(permissions)) {
            finalPermissions = permissions.filter(p => ALL_PERMISSIONS.includes(p));
        } else if (existingRecord && Array.isArray(existingRecord.permissions)) {
            finalPermissions = [...existingRecord.permissions];
        } else {
            finalPermissions = [];
        }

        let durationMsFinal = null;
        if (typeof durationMs === 'number') {
            durationMsFinal = durationMs;
        } else if (typeof durationMs === 'string') {
            try {
                const entitlementManager = require('./EntitlementManager');
                durationMsFinal = entitlementManager.parseDuration(durationMs);
            } catch (_) {}
        }

        const now = Date.now();
        const expiresAt = durationMsFinal ? now + durationMsFinal : null;

        const record = {
            userId: targetId,
            permissions: finalPermissions,
            addedBy: String(addedBy),
            addedAt: now,
            expiresAt,
            active: true
        };

        this.db.data.staff[targetId] = record;
        this.db.save();

        this.logAudit('STAFF_ADD', targetId, addedBy, {
            previousPermissions,
            newPermissions: record.permissions,
            expiresAt
        });
        return { success: true, record, previousPermissions };
    }

    removeStaff(userId, removedBy = 'Owner') {
        if (!userId) return { success: false, error: 'Invalid user ID' };
        const targetId = String(userId);

        const previousRecord = this.db.data.staff[targetId];
        if (!previousRecord || !previousRecord.active) {
            return { success: false, error: 'Staff member not found' };
        }

        const previousPermissions = Array.isArray(previousRecord.permissions)
            ? [...previousRecord.permissions]
            : [];

        delete this.db.data.staff[targetId];
        this.db.save();

        this.logAudit('STAFF_REMOVE', targetId, removedBy, {
            previousPermissions,
            newPermissions: []
        });
        return { success: true, previousPermissions, message: 'Staff member removed successfully.' };
    }

    addStaffPermission(userId, permission, updatedBy = 'Owner') {
        const targetId = String(userId);
        if (!ALL_PERMISSIONS.includes(permission)) {
            return { success: false, error: `Invalid permission: ${permission}. Valid: ${ALL_PERMISSIONS.join(', ')}` };
        }

        let staff = this.db.data.staff[targetId];
        if (!staff) {
            const access = require('../utils/access');
            if (access.isTeam(targetId)) {
                this.addStaff(targetId, null, updatedBy);
                staff = this.db.data.staff[targetId];
            } else {
                return { success: false, error: 'User is not a staff member. Add them first with `.staff add @user` or `.owner staff add @user`.' };
            }
        }

        if (!staff.permissions.includes(permission)) {
            staff.permissions.push(permission);
            this.db.save();
            this.logAudit('staff_permission_added', targetId, updatedBy, { permission });
        }

        const mappedGroup = PERM_TO_ACCESS_GROUP[permission];
        if (mappedGroup) {
            try {
                const access = require('../utils/access');
                if (access.isStaff(targetId)) {
                    access.grantPermission(targetId, mappedGroup, updatedBy);
                }
            } catch (_) {}
        }

        return { success: true, permissions: staff.permissions };
    }

    removeStaffPermission(userId, permission, updatedBy = 'Owner') {
        const targetId = String(userId);
        let staff = this.db.data.staff[targetId];
        if (!staff) {
            const access = require('../utils/access');
            if (access.isTeam(targetId)) {
                this.addStaff(targetId, null, updatedBy);
                staff = this.db.data.staff[targetId];
            } else {
                return { success: false, error: 'User is not a staff member. Add them first with `.staff add @user` or `.owner staff add @user`.' };
            }
        }

        const idx = staff.permissions.indexOf(permission);
        if (idx !== -1) {
            staff.permissions.splice(idx, 1);
            this.db.save();
            this.logAudit('staff_permission_removed', targetId, updatedBy, { permission });
        }

        const mappedGroup = PERM_TO_ACCESS_GROUP[permission];
        if (mappedGroup) {
            const stillHasGroupPerm = staff.permissions.some(p => PERM_TO_ACCESS_GROUP[p] === mappedGroup);
            if (!stillHasGroupPerm) {
                try {
                    const access = require('../utils/access');
                    if (access.isStaff(targetId)) {
                        access.revokePermission(targetId, mappedGroup, updatedBy);
                    }
                } catch (_) {}
            }
        }

        return { success: true, permissions: staff.permissions };
    }

    grantPermission(userId, permission, updatedBy = 'Owner') {
        return this.addStaffPermission(userId, permission, updatedBy);
    }

    revokePermission(userId, permission, updatedBy = 'Owner') {
        return this.removeStaffPermission(userId, permission, updatedBy);
    }

    getStaffList() {
        const list = [];
        const now = Date.now();
        for (const [id, s] of Object.entries(this.db.data.staff)) {
            if (s.active && (!s.expiresAt || s.expiresAt > now)) {
                list.push(s);
            }
        }
        return list;
    }

    getStaffInfo(userId) {
        return this.db.data.staff[String(userId)] || null;
    }

    logAudit(action, targetId, actorId, details = {}) {
        this.db.data.auditLogs.push({
            action,
            targetId: String(targetId),
            actorId: String(actorId),
            timestamp: Date.now(),
            previousPermissions: details.previousPermissions || [],
            newPermissions: details.newPermissions || [],
            details
        });
        if (this.db.data.auditLogs.length > 2000) {
            this.db.data.auditLogs = this.db.data.auditLogs.slice(-2000);
        }
        this.db.save();
    }
}

module.exports = new AuthorizationManager();
