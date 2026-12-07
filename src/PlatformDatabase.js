/**
 * Swarika Platform Database
 * High-performance, atomic, persistent storage for Commercial Discord SaaS Platform.
 * 
 * Manages:
 * - Users & Discord OAuth
 * - Guilds & Custom Branding
 * - Subscriptions & Entitlements (Server Premium & Individual No-Prefix)
 * - Products & Dynamic Pricing
 * - Orders & Payments
 * - Promo Codes
 * - Staff Accounts & Granular Permissions
 * - Audit Logs
 * - Support Tickets
 * - Status & Incidents
 */

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

const DB_DIR = path.join(__dirname, '..', 'database');
const PLATFORM_DB_FILE = path.join(DB_DIR, 'platformDatabase.json');
const LEGACY_PREMIUM_FILE = path.join(DB_DIR, 'premiumSettings.json');

class PlatformDatabase {
    constructor() {
        this.filePath = PLATFORM_DB_FILE;
        this.legacyFilePath = LEGACY_PREMIUM_FILE;
        this.data = this.getDefaultSchema();
        this.isSaving = false;
        this.pendingSave = false;

        this.init();
    }

    getDefaultSchema() {
        return {
            meta: {
                version: '2.0.0',
                createdAt: Date.now(),
                updatedAt: Date.now()
            },
            users: {},
            guilds: {},
            subscriptions: {},
            entitlements: {
                guilds: {},
                users: {} // userId -> { active: boolean, plan: string, expiresAt: number|null, grantedBy: string, type: 'individual_noprefix' }
            },
            products: this.getDefaultProducts(),
            orders: {},
            payments: {},
            promoCodes: this.getDefaultPromoCodes(),
            staff: {},
            auditLogs: [],
            tickets: {},
            ticketPanels: {},
            ticketConfig: {},
            noPrefixTrials: {},
            noPrefixTrialPanels: {},
            incidents: [],
            statusServices: {
                bot: { status: 'operational', name: 'Discord Bot' },
                music: { status: 'operational', name: 'Music Services' },
                voice: { status: 'operational', name: 'Voice Connectivity' },
                website: { status: 'operational', name: 'Web Dashboard' },
                database: { status: 'operational', name: 'Database Cluster' },
                payments: { status: 'operational', name: 'Payment Gateway' }
            }
        };
    }

    getDefaultProducts() {
        return {
            // Server Premium products
            'prod_server_1m': {
                id: 'prod_server_1m',
                name: 'Server Premium (1 Month)',
                type: 'SERVER_PREMIUM',
                duration: '30d',
                price: 4.99,
                currency: 'USD',
                description: 'Full Premium features for 1 Discord Server for 30 days.',
                features: ['24/7 Voice Mode', 'Custom Bot Branding', 'Server Owner No-Prefix', 'Advanced Queue', 'Audio Filters'],
                active: true,
                displayOrder: 1,
                promoPrice: null
            },
            'prod_server_3m': {
                id: 'prod_server_3m',
                name: 'Server Premium (3 Months)',
                type: 'SERVER_PREMIUM',
                duration: '90d',
                price: 12.99,
                currency: 'USD',
                description: 'Full Premium features for 1 Discord Server for 90 days (Save 15%).',
                features: ['24/7 Voice Mode', 'Custom Bot Branding', 'Server Owner No-Prefix', 'Advanced Queue', 'Audio Filters'],
                active: true,
                displayOrder: 2,
                promoPrice: null
            },
            'prod_server_1y': {
                id: 'prod_server_1y',
                name: 'Server Premium (1 Year)',
                type: 'SERVER_PREMIUM',
                duration: '1y',
                price: 44.99,
                currency: 'USD',
                description: 'Full Premium features for 1 Discord Server for 1 Year (Save 25%).',
                features: ['24/7 Voice Mode', 'Custom Bot Branding', 'Server Owner No-Prefix', 'Advanced Queue', 'Audio Filters'],
                active: true,
                displayOrder: 3,
                promoPrice: null
            },
            'prod_server_perm': {
                id: 'prod_server_perm',
                name: 'Server Premium Lifetime',
                type: 'SERVER_PREMIUM',
                duration: 'permanent',
                price: 79.99,
                currency: 'USD',
                description: 'Permanent lifetime access for 1 Discord Server.',
                features: ['24/7 Voice Mode', 'Custom Bot Branding', 'Server Owner No-Prefix', 'Advanced Queue', 'Audio Filters', 'Priority Support'],
                active: true,
                displayOrder: 4,
                promoPrice: null
            },

            // Individual No-Prefix products (User entitlement)
            'prod_user_noprefix_7d': {
                id: 'prod_user_noprefix_7d',
                name: 'Individual No-Prefix (7 Days)',
                type: 'INDIVIDUAL_NOPREFIX',
                duration: '7d',
                price: 0.99,
                currency: 'USD',
                description: 'Personal global no-prefix across all Discord servers for 7 days.',
                features: ['Global No-Prefix', 'Works across all guilds', 'Direct commands (p, play, skip, etc.)'],
                active: true,
                displayOrder: 5,
                promoPrice: null
            },
            'prod_user_noprefix_30d': {
                id: 'prod_user_noprefix_30d',
                name: 'Individual No-Prefix (30 Days)',
                type: 'INDIVIDUAL_NOPREFIX',
                duration: '30d',
                price: 2.49,
                currency: 'USD',
                description: 'Personal global no-prefix across all Discord servers for 30 days.',
                features: ['Global No-Prefix', 'Works across all guilds', 'Direct commands (p, play, skip, etc.)'],
                active: true,
                displayOrder: 6,
                promoPrice: null
            },
            'prod_user_noprefix_90d': {
                id: 'prod_user_noprefix_90d',
                name: 'Individual No-Prefix (90 Days)',
                type: 'INDIVIDUAL_NOPREFIX',
                duration: '90d',
                price: 5.99,
                currency: 'USD',
                description: 'Personal global no-prefix across all Discord servers for 90 days (Save 20%).',
                features: ['Global No-Prefix', 'Works across all guilds', 'Direct commands (p, play, skip, etc.)'],
                active: true,
                displayOrder: 7,
                promoPrice: null
            },
            'prod_user_noprefix_1y': {
                id: 'prod_user_noprefix_1y',
                name: 'Individual No-Prefix (1 Year)',
                type: 'INDIVIDUAL_NOPREFIX',
                duration: '1y',
                price: 19.99,
                currency: 'USD',
                description: 'Personal global no-prefix across all Discord servers for 1 Year (Save 33%).',
                features: ['Global No-Prefix', 'Works across all guilds', 'Direct commands (p, play, skip, etc.)'],
                active: true,
                displayOrder: 8,
                promoPrice: null
            },
            'prod_user_30d': {
                id: 'prod_user_30d',
                name: 'Individual No-Prefix (30 Days)',
                type: 'INDIVIDUAL_NOPREFIX',
                duration: '30d',
                price: 2.49,
                currency: 'USD',
                description: 'Personal global no-prefix across all Discord servers for 30 days.',
                features: ['Global No-Prefix', 'Works across all guilds', 'Direct commands (p, play, skip, etc.)'],
                active: true,
                displayOrder: 6,
                promoPrice: null
            }
        };
    }

    getDefaultPromoCodes() {
        return {
            'WELCOME10': {
                code: 'WELCOME10',
                discountType: 'percentage',
                discountValue: 10,
                maxUses: 1000,
                usedCount: 0,
                expiresAt: null,
                active: true,
                productRestrictions: [],
                userRestrictions: []
            },
            'SWARIKA20': {
                code: 'SWARIKA20',
                discountType: 'percentage',
                discountValue: 20,
                maxUses: 500,
                usedCount: 0,
                expiresAt: null,
                active: true,
                productRestrictions: [],
                userRestrictions: []
            }
        };
    }

    init() {
        try {
            if (!fs.existsSync(DB_DIR)) {
                fs.mkdirSync(DB_DIR, { recursive: true });
            }

            if (fs.existsSync(this.filePath)) {
                const raw = fs.readFileSync(this.filePath, 'utf8');
                const parsed = JSON.parse(raw);
                this.data = { ...this.getDefaultSchema(), ...parsed };
                if (!this.data.entitlements) this.data.entitlements = { guilds: {}, users: {} };
                if (!this.data.entitlements.guilds) this.data.entitlements.guilds = {};
                if (!this.data.entitlements.users) this.data.entitlements.users = {};
                this.data.products = { ...this.getDefaultProducts(), ...(this.data.products || {}) };
                this.data.promoCodes = { ...this.getDefaultPromoCodes(), ...(this.data.promoCodes || {}) };
                if (!this.data.staff) this.data.staff = {};
                if (!this.data.auditLogs) this.data.auditLogs = [];
                if (!this.data.tickets) this.data.tickets = {};
                if (!this.data.ticketPanels) this.data.ticketPanels = {};
                if (!this.data.ticketConfig) this.data.ticketConfig = {};
                if (!this.data.noPrefixTrials) this.data.noPrefixTrials = {};
                if (!this.data.noPrefixTrialPanels) this.data.noPrefixTrialPanels = {};
            } else {
                this.data = this.getDefaultSchema();
            }

            // Migrate legacy data safely from database/premiumSettings.json
            this.migrateLegacyData();

            // Save state
            this.saveSync();
        } catch (error) {
            console.error('❌ Failed to initialize PlatformDatabase:', error);
        }
    }

    /**
     * Safely migrates existing guilds and globalNoPrefixUsers from legacy file
     */
    migrateLegacyData() {
        try {
            if (!fs.existsSync(this.legacyFilePath)) return;
            const legacyRaw = fs.readFileSync(this.legacyFilePath, 'utf8');
            const legacyData = JSON.parse(legacyRaw);

            let changed = false;

            // 1. Migrate globalNoPrefixUsers (preserve existing 4 users!)
            if (Array.isArray(legacyData.globalNoPrefixUsers)) {
                for (const uid of legacyData.globalNoPrefixUsers) {
                    const userId = String(uid);
                    if (!this.data.entitlements.users[userId]) {
                        this.data.entitlements.users[userId] = {
                            userId,
                            active: true,
                            plan: 'permanent',
                            expiresAt: null,
                            grantedAt: Date.now(),
                            grantedBy: 'Legacy Migration',
                            type: 'individual_noprefix'
                        };
                        changed = true;
                    }
                }
            }

            // 2. Migrate legacy guilds
            if (legacyData.guilds && typeof legacyData.guilds === 'object') {
                for (const [gid, rec] of Object.entries(legacyData.guilds)) {
                    const guildId = String(gid);
                    if (!this.data.entitlements.guilds[guildId] && rec.premium) {
                        this.data.entitlements.guilds[guildId] = {
                            guildId,
                            guildName: rec.guildName || 'Unknown Server',
                            active: Boolean(rec.premium),
                            plan: rec.plan || (rec.expiresAt ? 'timed' : 'permanent'),
                            grantedAt: rec.grantedAt || Date.now(),
                            expiresAt: rec.expiresAt || null,
                            grantedBy: rec.grantedBy || 'Legacy Migration',
                            features: {
                                twentyFourSeven: rec.features?.twentyFourSeven !== false,
                                customBranding: true,
                                ownerNoPrefix: true,
                                advancedQueue: true
                            }
                        };

                        // Migrate 24/7 settings to guild record
                        if (rec.twentyFourSeven?.enabled) {
                            if (!this.data.guilds[guildId]) {
                                this.data.guilds[guildId] = { guildId };
                            }
                            this.data.guilds[guildId].twentyFourSeven = {
                                enabled: true,
                                voiceChannelId: rec.twentyFourSeven.voiceChannelId,
                                enabledAt: rec.twentyFourSeven.enabledAt
                            };
                        }

                        changed = true;
                    }
                }
            }

            if (changed) {
                this.saveSync();
                console.log(chalk.green('✅ Successfully migrated legacy Premium and No-Prefix records to PlatformDatabase'));
            }
        } catch (err) {
            console.error('⚠️ Non-fatal error during legacy database migration:', err.message);
        }
    }

    save() {
        if (this.isSaving) {
            this.pendingSave = true;
            return;
        }
        this.isSaving = true;
        this.data.meta.updatedAt = Date.now();

        setTimeout(() => {
            try {
                const tempPath = `${this.filePath}.tmp.${Date.now()}`;
                fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 4), 'utf8');
                fs.renameSync(tempPath, this.filePath);

                // Also sync back to legacy premiumSettings.json for total backward compatibility
                this.syncToLegacy();
            } catch (error) {
                console.error('❌ Failed to save PlatformDatabase:', error.message);
            } finally {
                this.isSaving = false;
                if (this.pendingSave) {
                    this.pendingSave = false;
                    this.save();
                }
            }
        }, 50);
    }

    saveSync() {
        try {
            this.data.meta.updatedAt = Date.now();
            const tempPath = `${this.filePath}.tmp.${Date.now()}`;
            fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 4), 'utf8');
            fs.renameSync(tempPath, this.filePath);
            this.syncToLegacy();
        } catch (error) {
            console.error('❌ Failed to synchronously save PlatformDatabase:', error.message);
        }
    }

    syncToLegacy() {
        try {
            const legacyData = {
                guilds: {},
                auditLogs: this.data.auditLogs.slice(-500),
                globalNoPrefixUsers: Object.keys(this.data.entitlements.users).filter(uid => {
                    const u = this.data.entitlements.users[uid];
                    return u.active && (!u.expiresAt || u.expiresAt > Date.now());
                })
            };

            for (const [gid, gEnt] of Object.entries(this.data.entitlements.guilds)) {
                const gData = this.data.guilds[gid] || {};
                legacyData.guilds[gid] = {
                    guildId: gid,
                    guildName: gEnt.guildName || 'Unknown Server',
                    premium: Boolean(gEnt.active && (!gEnt.expiresAt || gEnt.expiresAt > Date.now())),
                    plan: gEnt.plan,
                    grantedAt: gEnt.grantedAt,
                    expiresAt: gEnt.expiresAt,
                    grantedBy: gEnt.grantedBy,
                    features: {
                        noPrefix: true,
                        twentyFourSeven: true,
                        advancedQueue: true,
                        enhancedAutoplay: true,
                        premiumUI: true,
                        audioFilters: true
                    },
                    noPrefixUsers: [],
                    twentyFourSeven: {
                        enabled: Boolean(gData.twentyFourSeven?.enabled),
                        voiceChannelId: gData.twentyFourSeven?.voiceChannelId || null,
                        enabledAt: gData.twentyFourSeven?.enabledAt || null
                    }
                };
            }

            fs.writeFileSync(this.legacyFilePath, JSON.stringify(legacyData, null, 4), 'utf8');
        } catch (_) {}
    }

    /**
     * Adds an audit log entry.
     * @param {string} action
     * @param {string} actor
     * @param {string} target
     * @param {object} [details]
     */
    addAuditLog(action, actor, target, details = {}) {
        if (!this.data.auditLogs) this.data.auditLogs = [];
        const entry = {
            id: `audit_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            action: String(action).toUpperCase(),
            actor: String(actor || 'System'),
            target: String(target || 'Global'),
            details: details || {},
            timestamp: Date.now()
        };
        this.data.auditLogs.push(entry);
        if (this.data.auditLogs.length > 2000) {
            this.data.auditLogs = this.data.auditLogs.slice(-2000);
        }
        return entry;
    }
}

module.exports = new PlatformDatabase();
