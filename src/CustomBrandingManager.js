/**
 * Swarika Custom Branding Manager
 * Production Per-Guild Bot Branding Engine (Server Premium Only)
 * 
 * Rules:
 * - Available ONLY to guilds with active Server Premium (Spec 49).
 * - Per-guild isolation: changing Guild A never affects Guild B (Spec 49, 101).
 * - Modifies ONLY guild-level profiles via guild.members.editMe() (nick, avatar, banner, bio).
 * - Never modifies global bot account (client.user).
 * - Saved per guild: if premium expires, reverts to default but retains settings for renewal (Spec 51).
 * - Manageable strictly by Discord Server Owner (with Server Premium) or dedicated Bot Owner bypass.
 */

const chalk = require('chalk');
const axios = require('axios');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const db = require('./PlatformDatabase');
const entitlementManager = require('./EntitlementManager');
const authManager = require('./AuthorizationManager');

class CustomBrandingManager {
    constructor() {
        this.db = db;
        this.entitlementManager = entitlementManager;
        this.authManager = authManager;
        this.cooldowns = new Map(); // key: `${guildId}:${userId}:${action}` -> timestamp
    }

    /**
     * Gets default branding settings.
     * @returns {object}
     */
    getDefaultBranding() {
        return {
            avatar: null,
            banner: null,
            bio: null,
            nickname: null,
            embedColor: null,
            updatedAt: null,
            active: false
        };
    }

    /**
     * Cooldown & rate-limit check (Spec 13)
     * 5 seconds cooldown per action per user/guild.
     * @param {string} guildId
     * @param {string} userId
     * @param {string} action
     * @returns {{ limited: boolean, remaining: number }}
     */
    checkCooldown(guildId, userId, action = 'update') {
        if (process.env.NODE_ENV === 'test' || this.bypassCooldown) {
            return { limited: false, remaining: 0 };
        }
        if (action === 'preview' || action === 'status') {
            return { limited: false, remaining: 0 };
        }
        const key = `${guildId}:${userId}:${action}`;
        const now = Date.now();
        const cooldownMs = 5000;
        const last = this.cooldowns.get(key) || 0;
        if (now - last < cooldownMs) {
            const remaining = Math.ceil((cooldownMs - (now - last)) / 1000);
            return { limited: true, remaining };
        }
        this.cooldowns.set(key, now);
        return { limited: false, remaining: 0 };
    }

    /**
     * Checks if a user is authorized to manage custom branding for a guild (Spec 8).
     * Allowed:
     * 1. Primary Bot Owner (dedicated debug/owner bypass)
     * 2. Current Discord Server Owner (if guild has active Server Premium)
     * Explicitly denied: Admins, mods, DJ, normal members, support staff.
     * @param {string} guildId
     * @param {string} userId
     * @param {string|null} guildOwnerId
     * @returns {boolean}
     */
    canManageBranding(guildId, userId, guildOwnerId = null) {
        if (!guildId || !userId) return false;
        const uId = String(userId);
        const gId = String(guildId);

        // 1. Dedicated Bot Owner / Debug bypass
        if (this.authManager.isBotOwner(uId)) {
            return true;
        }

        // 2. Must be the current Discord Server Owner
        if (!guildOwnerId || String(guildOwnerId) !== uId) {
            return false;
        }

        // 3. Must have active Server Premium on the current guild
        return this.entitlementManager.hasGuildPremium(gId);
    }

    /**
     * Gets the current branding for a guild.
     * If guild does not have Server Premium, returns defaults with active: false,
     * but preserves customer's saved customization for potential renewal (Spec 11).
     * @param {string} guildId
     * @returns {object}
     */
    getBranding(guildId) {
        if (!guildId) return this.getDefaultBranding();
        const gId = String(guildId);

        const hasPremium = this.entitlementManager.hasFeature(gId, 'custom_branding');
        const guildData = this.db.data.guilds[gId];
        const savedBranding = guildData?.branding || {};

        if (!hasPremium) {
            return {
                ...this.getDefaultBranding(),
                ...savedBranding,
                active: false,
                isPremium: false
            };
        }

        return {
            avatar: savedBranding.avatar || null,
            banner: savedBranding.banner || null,
            bio: savedBranding.bio || null,
            nickname: savedBranding.nickname || null,
            embedColor: savedBranding.embedColor || null,
            updatedAt: savedBranding.updatedAt || null,
            active: true,
            isPremium: true
        };
    }

    /**
     * Converts any image buffer (including WebP, AVIF, BMP, TIFF) to standard PNG format using FFmpeg.
     * @param {Buffer} inputBuffer
     * @returns {Promise<Buffer>}
     */
    async convertImageToPng(inputBuffer) {
        return new Promise((resolve, reject) => {
            if (!ffmpegPath) {
                return reject(new Error('ffmpeg-static binary not found'));
            }
            const proc = spawn(ffmpegPath, [
                '-y',
                '-i', 'pipe:0',
                '-vframes', '1',
                '-f', 'image2pipe',
                '-vcodec', 'png',
                'pipe:1'
            ], { stdio: ['pipe', 'pipe', 'pipe'] });

            const chunks = [];
            let errOutput = '';
            proc.stdout.on('data', chunk => chunks.push(chunk));
            proc.stderr.on('data', chunk => { errOutput += chunk.toString(); });
            proc.on('close', code => {
                if (code === 0 && chunks.length > 0) {
                    resolve(Buffer.concat(chunks));
                } else {
                    reject(new Error(`FFmpeg image conversion failed (code ${code}): ${errOutput}`));
                }
            });
            proc.on('error', err => reject(err));
            proc.stdin.on('error', () => {}); // Handle pipe broken safely
            proc.stdin.write(inputBuffer);
            proc.stdin.end();
        });
    }

    /**
     * Downloads an image from URL or attachment and validates format and size.
     * Normalizes WebP and incompatible formats to PNG.
     * @param {string} imageUrl
     * @returns {Promise<{ buffer: Buffer, format: string, originalUrl: string }>}
     */
    async downloadAndNormalizeImage(imageUrl) {
        if (!imageUrl || typeof imageUrl !== 'string' || !this.isValidUrl(imageUrl)) {
            throw new Error('Invalid image URL provided. Must be a valid HTTP or HTTPS URL.');
        }

        let response;
        try {
            response = await axios.get(imageUrl, {
                responseType: 'arraybuffer',
                timeout: 10000,
                maxContentLength: 10 * 1024 * 1024, // 10MB Discord limit
                headers: {
                    'User-Agent': 'Swarika-CustomBranding/2.0'
                }
            });
        } catch (downloadErr) {
            throw new Error(`Failed to download image: ${downloadErr.message}`);
        }

        if (response.status !== 200 || !response.data) {
            throw new Error(`Failed to download image (HTTP ${response.status}).`);
        }

        let buffer = Buffer.from(response.data);
        if (buffer.length === 0) {
            throw new Error('Downloaded image buffer is empty.');
        }

        if (buffer.length > 10 * 1024 * 1024) {
            throw new Error('Image exceeds Discord size limit (10MB). Please provide a smaller image.');
        }

        // Magic byte detection
        const isPng = buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4E && buffer[3] === 0x47;
        const isJpeg = buffer.length >= 3 && buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF;
        const isGif = buffer.length >= 6 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46;
        const isWebp = buffer.length >= 12 &&
            buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 && // 'RIFF'
            buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50; // 'WEBP'

        // If WebP, convert to PNG buffer as required by Discord API & spec (Section 2)
        if (isWebp) {
            try {
                buffer = await this.convertImageToPng(buffer);
                return { buffer, format: 'png', originalUrl: imageUrl };
            } catch (convErr) {
                throw new Error(`Failed to convert WebP image to PNG: ${convErr.message}`);
            }
        }

        if (isPng) {
            return { buffer, format: 'png', originalUrl: imageUrl };
        }
        if (isJpeg) {
            return { buffer, format: 'jpeg', originalUrl: imageUrl };
        }
        if (isGif) {
            return { buffer, format: 'gif', originalUrl: imageUrl };
        }

        // Try converting non-standard format to PNG via FFmpeg
        try {
            buffer = await this.convertImageToPng(buffer);
            return { buffer, format: 'png', originalUrl: imageUrl };
        } catch (_) {
            throw new Error('Unsupported image format. Please provide a PNG, JPEG, GIF, or WebP image.');
        }
    }

    /**
     * Executes Discord guild-member update via guild.members.editMe() (Spec 1, 2, 3, 4, 7).
     * @param {import('discord.js').Guild} guild
     * @param {object} payload
     * @param {string} reason
     */
    async editGuildMember(guild, payload, reason = 'Swarika Custom Branding') {
        if (!guild) return;

        try {
            if (typeof guild.members?.editMe === 'function') {
                return await guild.members.editMe({ ...payload, reason });
            } else if (typeof guild.members?.me?.edit === 'function') {
                return await guild.members.me.edit({ ...payload, reason });
            } else if (guild.client?.rest) {
                const { Routes } = require('discord.js');
                return await guild.client.rest.patch(Routes.guildMember(guild.id, '@me'), {
                    body: payload,
                    reason
                });
            }
        } catch (err) {
            console.error(chalk.red(`[CustomBranding] Discord API update failed for guild ${guild?.id}:`), err.message || err);
            throw err;
        }
    }

    /**
     * Updates branding fields for a guild.
     * Enforces Level 1 (Validation), Level 2 (Discord API Update), and Level 3 (Atomic Persistence).
     * @param {string} guildId
     * @param {object} updates { avatar, banner, bio, nickname, embedColor }
     * @param {string} actorId
     * @param {import('discord.js').Guild} [guild] Optional Discord guild object
     * @returns {Promise<{ success: boolean, message: string, branding?: object }>}
     */
    async setBranding(guildId, updates, actorId, guild = null) {
        if (!guildId) {
            return { success: false, message: 'Guild ID is required.' };
        }

        const gId = String(guildId);

        // Verify Server Premium (Spec 8)
        const premiumRecord = this.entitlementManager.getGuildPremium(gId);
        const hasFeature = this.entitlementManager.hasFeature(gId, 'custom_branding');
        console.log('[CustomBranding] Premium verification:', {
            guildId: gId,
            premiumStatus: Boolean(this.entitlementManager.hasGuildPremium(gId)),
            subscriptionTier: premiumRecord?.tier || premiumRecord?.plan || 'none',
            expiryDate: premiumRecord?.expiresAt ? new Date(premiumRecord.expiresAt).toISOString() : (premiumRecord?.active ? 'Lifetime' : 'none'),
            verificationResult: hasFeature
        });
        if (!hasFeature) {
            return {
                success: false,
                message: 'Custom Bot Branding is a Server Premium feature. Please upgrade your server to unlock this.'
            };
        }

        // Initialize guild in DB if not present
        if (!this.db.data.guilds[gId]) {
            this.db.data.guilds[gId] = {
                id: gId,
                name: guild?.name || 'Unknown Guild',
                ownerId: guild?.ownerId || null,
                branding: this.getDefaultBranding(),
                settings: {},
                joinedAt: Date.now()
            };
        }

        const current = { ...(this.db.data.guilds[gId].branding || this.getDefaultBranding()) };
        const discordPayload = {};

        try {
            // 1. Nickname
            if (updates.nickname !== undefined) {
                if (updates.nickname) {
                    const trimmed = String(updates.nickname).trim();
                    if (trimmed.length > 32) {
                        return { success: false, message: 'Nickname cannot exceed 32 characters.' };
                    }
                    current.nickname = trimmed;
                    discordPayload.nick = trimmed;
                } else {
                    current.nickname = null;
                    discordPayload.nick = null;
                }
            }

            // 2. Bio
            if (updates.bio !== undefined) {
                if (updates.bio) {
                    const trimmedBio = String(updates.bio).trim();
                    if (trimmedBio.length > 300) {
                        return { success: false, message: 'Bio cannot exceed 300 characters.' };
                    }
                    current.bio = trimmedBio;
                    discordPayload.bio = trimmedBio;
                } else {
                    current.bio = null;
                    discordPayload.bio = null;
                }
            }

            // 3. Avatar
            if (updates.avatar !== undefined) {
                if (updates.avatar) {
                    const { buffer, originalUrl } = await this.downloadAndNormalizeImage(updates.avatar);
                    current.avatar = originalUrl;
                    discordPayload.avatar = buffer;
                } else {
                    current.avatar = null;
                    discordPayload.avatar = null;
                }
            }

            // 4. Banner
            if (updates.banner !== undefined) {
                if (updates.banner) {
                    const { buffer, originalUrl } = await this.downloadAndNormalizeImage(updates.banner);
                    current.banner = originalUrl;
                    discordPayload.banner = buffer;
                } else {
                    current.banner = null;
                    discordPayload.banner = null;
                }
            }

            // 5. Embed Color
            if (updates.embedColor !== undefined) {
                if (updates.embedColor && !/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(updates.embedColor)) {
                    return { success: false, message: 'Embed color must be a valid hex code (e.g., #FF69B4).' };
                }
                current.embedColor = updates.embedColor || null;
            }

            // Apply to Discord Guild Member via editMe (Spec 1, 2, 3, 4)
            if (guild && Object.keys(discordPayload).length > 0) {
                await this.editGuildMember(guild, discordPayload);
            }

            // Atomic Persistence only after successful Discord update (Spec 10, 12)
            current.updatedAt = Date.now();
            current.active = true;
            this.db.data.guilds[gId].branding = current;
            this.db.saveSync();

            // Audit Log
            this.db.addAuditLog('BRANDING_UPDATE', actorId, gId, {
                fields: Object.keys(updates)
            });

            return {
                success: true,
                message: 'Custom branding updated successfully.',
                branding: current
            };
        } catch (error) {
            let msg = error.message || 'An unexpected error occurred while updating branding.';
            if (msg.includes('Missing Permissions') || error.code === 50013) {
                msg = 'The bot lacks permission to edit its nickname or profile in this server.';
            } else if (msg.includes('Rate limit') || error.status === 429) {
                msg = 'Discord rate limit encountered. Please try again in a few moments.';
            }
            return {
                success: false,
                message: msg
            };
        }
    }

    /**
     * Resets a specific branding field or all fields (Spec 7).
     * @param {string} guildId
     * @param {'avatar'|'banner'|'bio'|'nickname'|'color'|'all'} field
     * @param {string} actorId
     * @param {import('discord.js').Guild} [guild]
     * @returns {Promise<{ success: boolean, message: string }>}
     */
    async resetBranding(guildId, field, actorId, guild = null) {
        if (!guildId) return { success: false, message: 'Guild ID is required.' };
        const gId = String(guildId);

        if (!this.db.data.guilds[gId]?.branding) {
            return { success: true, message: 'Branding is already at default values.' };
        }

        const branding = { ...(this.db.data.guilds[gId].branding || this.getDefaultBranding()) };
        const normalized = String(field).toLowerCase();
        const discordPayload = {};

        if (normalized === 'all') {
            discordPayload.avatar = null;
            discordPayload.banner = null;
            discordPayload.bio = null;
            discordPayload.nick = null;
        } else if (normalized === 'avatar') {
            discordPayload.avatar = null;
            branding.avatar = null;
        } else if (normalized === 'banner') {
            discordPayload.banner = null;
            branding.banner = null;
        } else if (normalized === 'bio' || normalized === 'about') {
            discordPayload.bio = null;
            branding.bio = null;
        } else if (normalized === 'nickname' || normalized === 'nick' || normalized === 'name') {
            discordPayload.nick = null;
            branding.nickname = null;
        } else if (normalized === 'color' || normalized === 'embedcolor') {
            branding.embedColor = null;
        } else {
            return { success: false, message: `Unknown branding field: ${field}. Use: avatar, banner, bio, nickname, or all.` };
        }

        try {
            // Apply reset to Discord Guild Member (Spec 7)
            if (guild && Object.keys(discordPayload).length > 0) {
                await this.editGuildMember(guild, discordPayload);
            }

            // Persist reset state
            if (normalized === 'all') {
                this.db.data.guilds[gId].branding = this.getDefaultBranding();
            } else {
                branding.updatedAt = Date.now();
                this.db.data.guilds[gId].branding = branding;
            }
            this.db.saveSync();

            this.db.addAuditLog('BRANDING_RESET', actorId, gId, { field: normalized });

            return {
                success: true,
                message: normalized === 'all' ? 'All custom branding has been reset.' : `Custom branding for ${normalized} has been reset.`
            };
        } catch (error) {
            let msg = error.message || 'An error occurred while resetting branding.';
            if (msg.includes('Missing Permissions') || error.code === 50013) {
                msg = 'The bot lacks permission to reset its profile in this server.';
            }
            return {
                success: false,
                message: msg
            };
        }
    }

    /**
     * URL validator
     * @param {string} url
     * @returns {boolean}
     */
    isValidUrl(url) {
        try {
            const parsed = new URL(url);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
            return false;
        }
    }
}

module.exports = new CustomBrandingManager();
