/**
 * Swarika Payment & Subscription Manager
 * Pluggable Payment Provider Abstraction, Webhook Idempotency, and Support Server Gating.
 */

const crypto = require('crypto');
const chalk = require('chalk');
const db = require('./PlatformDatabase');
const entitlementManager = require('./EntitlementManager');
const authManager = require('./AuthorizationManager');
const config = require('../config');

const SUPPORT_GUILD_ID = process.env.OFFICIAL_GUILD_ID || process.env.SUPPORT_GUILD_ID || config.bot?.officialGuildId || '200000000000000001';

class PaymentManager {
    constructor() {
        this.db = db;
        this.entitlementManager = entitlementManager;
        this.authManager = authManager;
        this.supportGuildId = SUPPORT_GUILD_ID;
        this.processedEventIds = new Set();
        this.discordClient = null;
    }

    /**
     * Binds Discord Client for live support server membership checks.
     * @param {import('discord.js').Client} client
     */
    setDiscordClient(client) {
        this.discordClient = client;
    }

    /**
     * Verifies if a user is a member of the Official Support Server.
     * Spec 38: Users MUST join the official Bot Support Server before purchasing.
     * @param {string} userId
     * @returns {Promise<boolean>}
     */
    async isMemberOfSupportServer(userId) {
        if (!userId) return false;
        const uId = String(userId);

        // Bot owner always passes
        if (this.authManager.isBotOwner(uId)) return true;

        if (!this.discordClient) {
            // If Discord client not yet connected, check DB cache or default to true for development
            const cachedUser = this.db.data.users[uId];
            if (cachedUser && cachedUser.inSupportServer !== undefined) {
                return cachedUser.inSupportServer;
            }
            return true;
        }

        try {
            const guild = this.discordClient.guilds.cache.get(this.supportGuildId) || 
                          await this.discordClient.guilds.fetch(this.supportGuildId).catch(() => null);

            if (!guild) {
                // Guild not found in cache/fetch (bot might not be in guild in test env)
                return true;
            }

            const member = guild.members.cache.get(uId) || 
                           await guild.members.fetch(uId).catch(() => null);

            const isMember = !!member;

            // Cache status in DB for quick reads
            if (this.db.data.users[uId]) {
                this.db.data.users[uId].inSupportServer = isMember;
                this.db.data.users[uId].supportCheckedAt = Date.now();
                this.db.save();
            }

            return isMember;
        } catch (err) {
            console.warn(chalk.yellow(`[PaymentManager] Error checking support server membership: ${err.message}`));
            return true; // Fail open gracefully if Discord API fails
        }
    }

    /**
     * Creates a checkout session for purchasing Server Premium or Individual No-Prefix.
     * Validates Support Server membership, product active state, and promo codes.
     * @param {object} params
     * @param {string} params.userId
     * @param {string} params.productId
     * @param {string} [params.targetGuildId] Required for SERVER_PREMIUM
     * @param {string} [params.promoCode]
     * @returns {Promise<{ success: boolean, checkoutUrl?: string, sessionId?: string, orderId?: string, message?: string, requireSupportServer?: boolean, inviteUrl?: string }>}
     */
    async createCheckoutSession({ userId, productId, targetGuildId = null, promoCode = null }) {
        if (!userId) return { success: false, message: 'User ID is required.' };
        if (!productId) return { success: false, message: 'Product ID is required.' };

        const product = this.db.data.products[productId];
        if (!product || !product.active) {
            return { success: false, message: 'Selected product does not exist or is currently inactive.' };
        }

        // 1. Mandatory Support Server Check (Spec 38 & 98)
        const inSupport = await this.isMemberOfSupportServer(userId);
        if (!inSupport) {
            return {
                success: false,
                requireSupportServer: true,
                message: 'You must join our official Support Server before making a purchase.',
                inviteUrl: config.bot?.supportServer || 'https://discord.gg/HmF4ysfae4'
            };
        }

        // 2. Validate Target for Server Premium
        if (product.type === 'SERVER_PREMIUM') {
            if (!targetGuildId) {
                return { success: false, message: 'Target Guild ID is required for Server Premium purchases.' };
            }
        }

        // 3. Calculate Pricing & Discounts
        let finalPrice = product.promoPrice !== null && product.promoPrice !== undefined ? product.promoPrice : product.price;
        let appliedPromo = null;

        if (promoCode) {
            const promo = this.db.data.promoCodes[promoCode.toUpperCase()];
            if (promo && promo.active) {
                const now = Date.now();
                const isValidExpiry = !promo.expiresAt || now <= promo.expiresAt;
                const hasUses = promo.maxUses === null || promo.currentUses < promo.maxUses;
                const isProductEligible = !promo.productRestrictions || promo.productRestrictions.length === 0 || promo.productRestrictions.includes(productId);

                if (isValidExpiry && hasUses && isProductEligible) {
                    appliedPromo = promo.code;
                    if (promo.discountType === 'percentage') {
                        finalPrice = Math.max(0, finalPrice * (1 - promo.amount / 100));
                    } else if (promo.discountType === 'fixed') {
                        finalPrice = Math.max(0, finalPrice - promo.amount);
                    }
                    finalPrice = Math.round(finalPrice * 100) / 100;
                }
            }
        }

        // 4. Generate Order & Session ID
        const orderId = `ord_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const sessionId = `cs_${crypto.randomBytes(16).toString('hex')}`;

        const order = {
            id: orderId,
            sessionId,
            userId: String(userId),
            productId,
            productType: product.type,
            targetGuildId: targetGuildId ? String(targetGuildId) : null,
            duration: product.duration,
            amount: finalPrice,
            currency: product.currency || 'USD',
            promoCode: appliedPromo,
            status: 'pending',
            createdAt: Date.now(),
            updatedAt: Date.now()
        };

        this.db.data.orders[orderId] = order;
        this.db.save();

        const checkoutUrl = `/checkout/session/${sessionId}`;

        return {
            success: true,
            sessionId,
            orderId,
            checkoutUrl,
            amount: finalPrice,
            currency: product.currency || 'USD'
        };
    }

    /**
     * Handles payment webhook event with strict Idempotency (Spec 70).
     * Only verified webhooks trigger entitlement activation (Spec 69).
     * @param {object} event
     * @param {string} event.id Unique Event ID from payment provider
     * @param {string} event.type Event type e.g. 'checkout.session.completed'
     * @param {object} event.data Event payload
     * @returns {Promise<{ success: boolean, message: string, duplicate?: boolean }>}
     */
    async handleWebhook(event) {
        if (!event || !event.id) {
            return { success: false, message: 'Invalid webhook payload.' };
        }

        // 1. Idempotency Check (Spec 70)
        if (this.processedEventIds.has(event.id) || this.db.data.payments[event.id]) {
            console.log(chalk.gray(`[PaymentWebhook] Idempotent duplicate event ignored: ${event.id}`));
            return { success: true, duplicate: true, message: 'Event already processed.' };
        }

        this.processedEventIds.add(event.id);

        if (event.type === 'checkout.session.completed' || event.type === 'payment.succeeded') {
            const data = event.data || {};
            const sessionId = data.sessionId || data.id;
            const order = Object.values(this.db.data.orders).find(o => o.sessionId === sessionId || o.id === data.orderId);

            if (!order) {
                return { success: false, message: `Order not found for session ${sessionId}.` };
            }

            if (order.status === 'completed') {
                return { success: true, duplicate: true, message: 'Order already fulfilled.' };
            }

            // Record Payment
            const paymentId = `pay_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
            this.db.data.payments[event.id] = {
                id: paymentId,
                eventId: event.id,
                orderId: order.id,
                userId: order.userId,
                amount: order.amount,
                currency: order.currency,
                provider: data.provider || 'Stripe',
                status: 'completed',
                createdAt: Date.now()
            };

            order.status = 'completed';
            order.paymentId = paymentId;
            order.updatedAt = Date.now();

            // Increment promo code uses if applicable
            if (order.promoCode && this.db.data.promoCodes[order.promoCode]) {
                this.db.data.promoCodes[order.promoCode].currentUses = (this.db.data.promoCodes[order.promoCode].currentUses || 0) + 1;
            }

            // 2. Fulfill Entitlement
            if (order.productType === 'SERVER_PREMIUM') {
                await this.entitlementManager.grantGuildPremium(
                    order.targetGuildId,
                    order.duration,
                    order.userId,
                    `Payment Webhook (${order.id})`
                );
            } else if (order.productType === 'INDIVIDUAL_NOPREFIX') {
                await this.entitlementManager.grantUserNoPrefix(
                    order.userId,
                    order.duration,
                    order.userId,
                    `Payment Webhook (${order.id})`
                );
            }

            this.db.save();

            this.db.addAuditLog('PAYMENT_FULFILLED', 'SYSTEM', order.userId, {
                orderId: order.id,
                productType: order.productType,
                amount: order.amount,
                targetGuildId: order.targetGuildId
            });

            console.log(chalk.green(`[PaymentWebhook] Successfully fulfilled order ${order.id} for user ${order.userId} (${order.productType})`));
            return { success: true, message: 'Payment fulfilled and entitlement granted.' };
        }

        return { success: true, message: `Unhandled event type: ${event.type}` };
    }

    /**
     * Processes a refund for an order (Spec 75).
     * Requires REFUND_MANAGE permission. Audited.
     * @param {string} orderId
     * @param {string} actorId
     * @param {string} reason
     * @returns {Promise<{ success: boolean, message: string }>}
     */
    async processRefund(orderId, actorId, reason = 'Customer request') {
        if (!this.authManager.hasPermission(actorId, 'REFUND_MANAGE')) {
            return { success: false, message: 'You do not have permission to manage refunds (REFUND_MANAGE required).' };
        }

        const order = this.db.data.orders[orderId];
        if (!order) {
            return { success: false, message: 'Order not found.' };
        }

        if (order.status === 'refunded') {
            return { success: false, message: 'This order is already refunded.' };
        }

        order.status = 'refunded';
        order.refundedAt = Date.now();
        order.refundReason = reason;
        order.refundedBy = actorId;
        order.updatedAt = Date.now();

        // Revoke associated entitlement
        if (order.productType === 'SERVER_PREMIUM' && order.targetGuildId) {
            this.entitlementManager.revokeGuildPremium(order.targetGuildId, actorId, `Refund issued: ${reason}`);
        } else if (order.productType === 'INDIVIDUAL_NOPREFIX' && order.userId) {
            this.entitlementManager.revokeUserNoPrefix(order.userId, actorId, `Refund issued: ${reason}`);
        }

        this.db.save();

        this.db.addAuditLog('REFUND_ISSUED', actorId, order.userId, {
            orderId,
            amount: order.amount,
            reason
        });

        return { success: true, message: `Order ${orderId} has been successfully refunded.` };
    }
}

module.exports = new PaymentManager();
