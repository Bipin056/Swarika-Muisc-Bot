/**
 * Swarika — 7-Day No-Prefix Free Trial Manager
 * Completely isolated from TicketManager and MusicPlayer.
 * 
 * Rules:
 * - 7 Days exact duration
 * - ONE TIME EVER per Discord User ID (permanent, survives restarts, leave/rejoin, name changes)
 * - Support server role: 1556480724528271502
 * - Paid No-Prefix Protection: Trial expiry NEVER revokes active paid No-Prefix
 * - Automatic background expiration engine
 * - Owner-only trial reset
 */

const db = require('../PlatformDatabase');
const authManager = require('../AuthorizationManager');
const trialEmbedBuilder = require('./NoPrefixTrialEmbedBuilder');

const OFFICIAL_SUPPORT_GUILD_ID = '200000000000000001';
const SUPPORT_SERVER_NOPREFIX_ROLE_ID = '1556480724528271502';
const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // Exactly 7 Days

class NoPrefixTrialManager {
    constructor() {
        this.db = db;
        this.authManager = authManager;
        this.embedBuilder = trialEmbedBuilder;

        // Start expiration watcher
        this.expiryInterval = setInterval(() => this.scanExpirations(), 5 * 60 * 1000);
        if (this.expiryInterval?.unref) this.expiryInterval.unref();
        // Startup check
        const startupTimeout = setTimeout(() => this.scanExpirations(), 5000);
        if (startupTimeout?.unref) startupTimeout.unref();
    }

    /**
     * Checks if a user has ever claimed the 7-day free trial.
     * Permanent: Never resets on restart or leave/rejoin.
     * @param {string} userId
     * @returns {boolean}
     */
    hasEverClaimed(userId) {
        if (!userId) return false;
        const uId = String(userId).trim();
        const trial = this.db.data.noPrefixTrials?.[uId];
        return Boolean(trial && trial.claimed);
    }

    /**
     * Checks if a user currently has an active, unexpired 7-day trial.
     * @param {string} userId
     * @returns {boolean}
     */
    hasActiveTrial(userId) {
        if (!userId) return false;
        const uId = String(userId).trim();
        const trial = this.db.data.noPrefixTrials?.[uId];
        if (!trial || !trial.claimed) return false;

        if (trial.status === 'active' && trial.expiresAt && Date.now() < trial.expiresAt) {
            return true;
        }

        return false;
    }

    /**
     * Gets trial record for a user.
     * @param {string} userId
     * @returns {object|null}
     */
    getTrial(userId) {
        if (!userId) return null;
        return this.db.data.noPrefixTrials?.[String(userId).trim()] || null;
    }

    /**
     * Claims the 7-day No-Prefix Free Trial for a user.
     * One time ever per Discord User ID.
     * @param {string} userId
     * @param {import('discord.js').GuildMember} [member]
     * @returns {Promise<{ success: boolean, alreadyClaimed?: boolean, alreadyActive?: boolean, expiresAt?: number, error?: string }>}
     */
    async claimTrial(userId, member = null) {
        if (!userId) return { success: false, error: 'User ID is required.' };
        const uId = String(userId).trim();

        if (!this.db.data.noPrefixTrials) this.db.data.noPrefixTrials = {};

        const existing = this.db.data.noPrefixTrials[uId];

        // 1. If currently active: return alreadyActive
        if (existing && existing.status === 'active' && existing.expiresAt && Date.now() < existing.expiresAt) {
            return {
                success: false,
                alreadyActive: true,
                expiresAt: existing.expiresAt
            };
        }

        // 2. If ever claimed: strictly reject!
        if (existing && existing.claimed) {
            return {
                success: false,
                alreadyClaimed: true
            };
        }

        // 3. Activate 7-day trial
        const now = Date.now();
        const expiresAt = now + TRIAL_DURATION_MS;

        const record = {
            userId: uId,
            claimed: true,
            claimedAt: now,
            expiresAt,
            status: 'active',
            roleAssigned: false
        };

        this.db.data.noPrefixTrials[uId] = record;
        this.db.save();

        // 4. Assign Support Server Role if user is in official guild
        try {
            if (member && member.guild?.id === OFFICIAL_SUPPORT_GUILD_ID) {
                const role = member.guild.roles.cache.get(SUPPORT_SERVER_NOPREFIX_ROLE_ID);
                if (role && !member.roles.cache.has(role.id)) {
                    await member.roles.add(role).catch(() => {});
                    record.roleAssigned = true;
                    this.db.save();
                }
            }
        } catch (err) {
            console.error('[TrialManager] Failed adding trial role to member:', err.message);
        }

        // Log audit
        this.db.addAuditLog('NOPREFIX_TRIAL_ACTIVATED', uId, uId, {
            expiresAt,
            duration: '7d'
        });

        console.log(`[TrialManager] User ${uId} claimed 7-day free trial. Expires: ${new Date(expiresAt).toISOString()}`);

        return {
            success: true,
            expiresAt
        };
    }

    /**
     * Handles the button click from the public trial panel.
     * Custom ID: noprefix_trial:claim
     * @param {import('discord.js').ButtonInteraction} interaction
     */
    async handleButtonInteraction(interaction) {
        if (!interaction.isButton()) return;
        if (interaction.customId !== 'noprefix_trial:claim') return;

        const userId = interaction.user.id;
        const member = interaction.member;

        const res = await this.claimTrial(userId, member);

        if (res.alreadyActive) {
            const embed = this.embedBuilder.buildActiveTrialEmbed(res.expiresAt);
            return await interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (res.alreadyClaimed) {
            const embed = this.embedBuilder.buildAlreadyClaimedEmbed();
            return await interaction.reply({ embeds: [embed], ephemeral: true });
        }

        if (res.success) {
            const embed = this.embedBuilder.buildActivatedEmbed(res.expiresAt);
            return await interaction.reply({ embeds: [embed], ephemeral: true });
        }

        return await interaction.reply({
            content: `⚠️ Unable to activate your trial right now: ${res.error || 'Please contact Swarika Support.'}`,
            ephemeral: true
        });
    }

    /**
     * Deploys or updates the persistent 7-Day No-Prefix Trial Panel.
     * @param {import('discord.js').Guild} guild
     * @param {string} channelId
     * @param {object} [panelConfig]
     * @returns {Promise<{ success: boolean, messageId?: string, error?: string }>}
     */
    async deployTrialPanel(guild, channelId, panelConfig = {}) {
        if (!guild || !channelId) return { success: false, error: 'Guild and Channel ID are required.' };

        const channel = await guild.channels.fetch(channelId).catch(() => null);
        if (!channel || !channel.isTextBased()) {
            return { success: false, error: 'Target channel was not found or is not a text channel.' };
        }

        const embed = this.embedBuilder.buildTrialPanelEmbed(panelConfig, guild.client);
        const row = this.embedBuilder.buildTrialButtonRow(panelConfig);

        let sentMessage = null;
        if (!this.db.data.noPrefixTrialPanels) this.db.data.noPrefixTrialPanels = {};
        const existingRecord = this.db.data.noPrefixTrialPanels[guild.id];

        if (existingRecord && existingRecord.messageId && existingRecord.channelId === channelId) {
            try {
                const msg = await channel.messages.fetch(existingRecord.messageId).catch(() => null);
                if (msg) {
                    sentMessage = await msg.edit({ embeds: [embed], components: [row] });
                }
            } catch (_) {}
        }

        if (!sentMessage) {
            sentMessage = await channel.send({ embeds: [embed], components: [row] });
        }

        this.db.data.noPrefixTrialPanels[guild.id] = {
            panelId: `trial_panel_${guild.id}`,
            guildId: guild.id,
            channelId,
            messageId: sentMessage.id,
            configuration: panelConfig,
            deployedAt: Date.now(),
            updatedAt: Date.now()
        };
        this.db.save();

        return { success: true, messageId: sentMessage.id };
    }

    /**
     * Automatic background expiration engine.
     * Evaluates all trial records, expires timed-out trials, and re-checks paid entitlements.
     * PAID NO-PREFIX PROTECTION (Section 56 & 67):
     * Never revokes paid No-Prefix and never removes role if user still has paid No-Prefix.
     */
    async scanExpirations() {
        if (!this.db.data.noPrefixTrials) return;
        const now = Date.now();

        const EntitlementManager = require('../EntitlementManager');

        for (const [userId, trial] of Object.entries(this.db.data.noPrefixTrials)) {
            if (trial.status === 'active' && trial.expiresAt && now >= trial.expiresAt) {
                console.log(`[TrialManager] Trial expired for user ${userId}. Recalculating entitlements...`);
                trial.status = 'expired';
                this.db.save();

                // Check if user STILL has active Paid Global No-Prefix
                const paidRecord = this.db.data.entitlements?.users?.[userId];
                const hasPaidActive = paidRecord && paidRecord.active !== false &&
                    paidRecord.status !== 'expired' && paidRecord.status !== 'revoked' &&
                    (!paidRecord.expiresAt || paidRecord.expiresAt > now);

                if (hasPaidActive) {
                    console.log(`[TrialManager] User ${userId} has active Paid No-Prefix. Preserving role and paid access!`);
                    continue; // Preserve paid access and role!
                }

                // If no paid access remains, remove role in official support guild if client available
                try {
                    const client = global.client || this.client;
                    if (client) {
                        const guild = client.guilds.cache.get(OFFICIAL_SUPPORT_GUILD_ID);
                        if (guild) {
                            const member = await guild.members.fetch(userId).catch(() => null);
                            if (member && member.roles.cache.has(SUPPORT_SERVER_NOPREFIX_ROLE_ID)) {
                                await member.roles.remove(SUPPORT_SERVER_NOPREFIX_ROLE_ID).catch(() => {});
                                console.log(`[TrialManager] Removed support trial role from user ${userId}.`);
                            }
                        }
                    }
                } catch (err) {
                    console.error(`[TrialManager] Error removing role on trial expiry for user ${userId}:`, err.message);
                }

                this.db.addAuditLog('NOPREFIX_TRIAL_EXPIRED', 'System', userId, {});
            }
        }
    }

    /**
     * Resets trial eligibility for a user.
     * STRICTLY BOT OWNER ONLY (Section 59 & 60).
     * @param {string} targetUserId
     * @param {string} actorId
     * @returns {{ success: boolean, message: string }}
     */
    resetTrialEligibility(targetUserId, actorId) {
        if (!this.authManager.isBotOwner(actorId)) {
            return { success: false, message: '⛔ Unauthorized: Only the Primary Bot Owner can reset trial eligibility.' };
        }

        const uId = String(targetUserId).replace(/[<@!>]/g, '').trim();
        if (!uId || !/^\d{17,20}$/.test(uId)) {
            return { success: false, message: '❌ Invalid User ID specified.' };
        }

        if (!this.db.data.noPrefixTrials || !this.db.data.noPrefixTrials[uId]) {
            return { success: false, message: `User <@${uId}> has never claimed a trial.` };
        }

        const prev = { ...this.db.data.noPrefixTrials[uId] };
        delete this.db.data.noPrefixTrials[uId];
        this.db.save();

        this.db.addAuditLog('NOPREFIX_TRIAL_RESET', actorId, uId, { previousState: prev });
        console.log(`[TrialManager] Bot Owner ${actorId} reset trial eligibility for user ${uId}`);

        return {
            success: true,
            message: `✅ Trial eligibility has been successfully reset for <@${uId}> (\`${uId}\`). They can now claim another 7-day trial.`
        };
    }

    /**
     * Gets system-wide statistics for the 7-day trial program.
     */
    getStats() {
        const trials = Object.values(this.db.data.noPrefixTrials || {});
        const totalClaimed = trials.length;
        const now = Date.now();
        const active = trials.filter(t => t.status === 'active' && t.expiresAt > now).length;
        const expired = trials.filter(t => t.status === 'expired' || (t.expiresAt && t.expiresAt <= now)).length;

        return {
            totalClaimed,
            active,
            expired
        };
    }
}

module.exports = new NoPrefixTrialManager();
