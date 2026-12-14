/**
 * Swarika SaaS Platform Web Server
 * High-performance Express API & Webhook Service
 * 
 * Features:
 * - Discord OAuth2 Authentication & Session Management
 * - Support Server Purchase Gating (Spec 38 & 98)
 * - Dynamic Pricing & Product Store (Spec 44)
 * - Customer & Server Owner Dashboard (Spec 46, 47, 48)
 * - Per-Guild Custom Branding API (Spec 49, 50, 51, 86)
 * - Owner Operations Center & Staff RBAC (Spec 58, 60, 64, 77)
 * - Support Ticket System (Spec 40)
 * - Service Health & Status Page (Spec 87)
 */

const express = require('express');
const cookieParser = require('cookie-parser');
const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const axios = require('axios');
const crypto = require('crypto');
const config = require('../config');
const db = require('../src/PlatformDatabase');
const authManager = require('../src/AuthorizationManager');
const entitlementManager = require('../src/EntitlementManager');
const brandingManager = require('../src/CustomBrandingManager');
const paymentManager = require('../src/PaymentManager');
const ticketManager = require('../src/TicketManager');
const teamManager = require('../src/TeamManager');
const guildSettingsManager = require('../src/GuildSettingsManager');
const djManager = require('../src/DJManager');
const languageManager = require('../src/LanguageManager');
const userProfileManager = require('../src/UserProfileManager');
const npGrants = require('../utils/npGrants');
const access = require('../utils/access');
const botState = require('../utils/botState');
const LavalinkManager = require('../src/LavalinkManager');
const commandCatalog = require('../src/CommandCatalog');
const { COMMANDS, CATEGORIES } = commandCatalog;

const { PermissionsBitField } = require('discord.js');
const GuildSettingsManagerClass = guildSettingsManager.constructor;

class WebServer {
    constructor() {
        this.app = express();
        this.port = process.env.PORT || process.env.WEB_PORT || 3000;
        this.discordClient = null;
        this.server = null;
        this.isShuttingDown = false;
        this.maxSsePerUser = 3;
        this.maxSseConnections = 100;
        this.sseConnections = new Set(); // Set<{ res, userId, guildId, cleanup }>
        this.sseConnectionsByUser = new Map(); // userId -> Set<connRecord>
        this.liveMemberCache = new Map(); // `${guildId}:${userId}` -> { canManage, fetchedAt }

        this.setupMiddleware();
        this.setupRoutes();
    }

    setDiscordClient(client) {
        this.discordClient = client;
        paymentManager.setDiscordClient(client);
        // Immediately invalidate cached guild permission checks on role/member/guild updates
        if (client && typeof client.on === 'function' && this._boundClient !== client) {
            this._boundClient = client;
            const invalidate = (guildId, userId) => {
                if (guildId && userId) this.liveMemberCache.delete(`${guildId}:${userId}`);
                else if (guildId) {
                    for (const key of this.liveMemberCache.keys()) {
                        if (key.startsWith(`${guildId}:`)) this.liveMemberCache.delete(key);
                    }
                }
            };
            client.on('guildMemberUpdate', (_oldM, newM) => {
                invalidate(newM?.guild?.id, newM?.id);
                teamManager.invalidateCache(newM?.id);
            });
            client.on('userUpdate', (_oldU, newU) => teamManager.invalidateCache(newU?.id));
            client.on('guildMemberRemove', (m) => invalidate(m?.guild?.id, m?.id));
            client.on('guildUpdate', (_oldG, newG) => invalidate(newG?.id));
            client.on('guildRoleCreate', (role) => invalidate(role?.guild?.id));
            client.on('guildRoleUpdate', (oldRole, newRole) => invalidate(newRole?.guild?.id || oldRole?.guild?.id));
            client.on('guildRoleDelete', (role) => invalidate(role?.guild?.id));
        }
    }

    static hasOAuthManagePerms(userGuild) {
        if (!userGuild) return false;
        if (userGuild.owner) return true;
        try {
            const perms = BigInt(userGuild.permissions || 0);
            return (perms & 0x28n) !== 0n; // ADMINISTRATOR (0x8) | MANAGE_GUILD (0x20)
        } catch (_) {
            return false;
        }
    }

    /**
     * Server-side guild manager verification with live Discord revalidation.
     * Mutating requests pass forceFresh=true to bypass any short-lived cache.
     */
    async canManageGuild(reqUser, guildId, { forceFresh = false } = {}) {
        if (!reqUser) return { allowed: false, status: 401, reason: 'Unauthorized' };
        if (!/^\d{15,22}$/.test(String(guildId || ''))) {
            return { allowed: false, status: 400, reason: 'Invalid guild ID.' };
        }
        if (authManager.isBotOwner(reqUser.id)) {
            return { allowed: true, status: 200, reason: 'bot_owner' };
        }

        const guild = this.discordClient?.guilds?.cache?.get(guildId);
        if (guild) {
            if (guild.ownerId === reqUser.id) {
                return { allowed: true, status: 200, reason: 'guild_owner' };
            }
            const cacheKey = `${guildId}:${reqUser.id}`;
            const cached = !forceFresh ? this.liveMemberCache.get(cacheKey) : null;
            if (cached && Date.now() - cached.fetchedAt < 5000) {
                return cached.canManage
                    ? { allowed: true, status: 200, reason: 'live_member_cached' }
                    : { allowed: false, status: 403, reason: 'Insufficient Discord server permissions (Manage Server or Administrator required).' };
            }
            try {
                let member = !forceFresh ? guild.members?.cache?.get(reqUser.id) : null;
                if (!member && typeof guild.members?.fetch === 'function') {
                    member = await guild.members.fetch({ user: reqUser.id, force: forceFresh });
                }
                if (!member) {
                    this.liveMemberCache.delete(cacheKey);
                    return { allowed: false, status: 403, reason: 'You are not a member of this server.' };
                }
                const perms = member.permissions;
                const canManage = Boolean(
                    perms?.has?.(PermissionsBitField.Flags.Administrator) ||
                    perms?.has?.(PermissionsBitField.Flags.ManageGuild)
                );
                this.liveMemberCache.set(cacheKey, { canManage, fetchedAt: Date.now() });
                return canManage
                    ? { allowed: true, status: 200, reason: 'live_member' }
                    : { allowed: false, status: 403, reason: 'Insufficient Discord server permissions (Manage Server or Administrator required).' };
            } catch (_) {
                this.liveMemberCache.delete(cacheKey);
                return { allowed: false, status: 403, reason: 'You do not have permission to manage this server.' };
            }
        }

        // Bot is not in guild: check OAuth2 guild bitfield
        const userGuild = (reqUser.guilds || []).find(g => g.id === guildId);
        if (!WebServer.hasOAuthManagePerms(userGuild)) {
            return { allowed: false, status: 403, reason: 'Insufficient Discord server permissions (Manage Server or Administrator required).' };
        }
        return { allowed: true, status: 200, reason: 'oauth_guild' };
    }

    static normalizeLoopMode(player) {
        if (!player) return 'off';
        if (player.loopMode && ['off', 'track', 'queue'].includes(player.loopMode)) return player.loopMode;
        if (player.loop === 'track' || player.loop === 'queue') return player.loop;
        return 'off';
    }

    static buildPlayerSnapshot(player, settings) {
        if (!player) return null;
        return {
            isPlaying: Boolean(player.isPlaying),
            isPaused: Boolean(player.isPaused),
            volume: player.volume ?? settings?.defaultVolume ?? 100,
            loopMode: WebServer.normalizeLoopMode(player),
            autoplay: Boolean(player.autoplay),
            currentTrack: player.currentTrack ? {
                title: player.currentTrack.title,
                author: player.currentTrack.author || player.currentTrack.uploader || 'Unknown Artist',
                duration: player.currentTrack.duration || 0,
                thumbnail: player.currentTrack.thumbnail || null,
                url: player.currentTrack.url || null
            } : null,
            queueCount: Array.isArray(player.queue) ? player.queue.length : 0,
            queuePreview: Array.isArray(player.queue)
                ? player.queue.slice(0, 8).map(t => ({
                    title: t.title,
                    author: t.author || t.uploader || 'Unknown Artist',
                    duration: t.duration || 0
                }))
                : []
        };
    }

    shouldServeSpa() {
        if (process.env.USE_LEGACY_WEB === 'true') return false;
        return fs.existsSync(path.join(__dirname, 'dist', 'index.html'));
    }

    setupMiddleware() {
        const isProd = process.env.NODE_ENV === 'production';
        if (isProd && !process.env.SESSION_SECRET) {
            throw new Error('[WebServer] SESSION_SECRET is required in production. Set a strong random secret in .env.');
        }

        // Respect X-Forwarded-For / X-Forwarded-Proto behind Railway, Render, Heroku, or Nginx
        this.app.set('trust proxy', 1);

        this.app.use(express.json({ limit: '256kb' }));
        this.app.use(express.urlencoded({ extended: true, limit: '256kb' }));
        const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
        if (!process.env.SESSION_SECRET) {
            console.warn(chalk.yellow('[WebServer] SESSION_SECRET not set in .env; generated ephemeral session secret for this run.'));
        }
        this.app.use(cookieParser(sessionSecret));

        // Security headers
        this.app.use((req, res, next) => {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('X-Frame-Options', 'SAMEORIGIN');
            res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
            next();
        });

        // Basic in-memory API rate limiter (120 req/min per IP)
        const ipBuckets = new Map();
        this.app.use('/api', (req, res, next) => {
            const ip = req.ip || req.socket?.remoteAddress || 'unknown';
            const now = Date.now();
            const rec = ipBuckets.get(ip);
            if (!rec || now > rec.resetAt) {
                ipBuckets.set(ip, { count: 1, resetAt: now + 60000 });
            } else {
                rec.count += 1;
                if (rec.count > 120) {
                    return res.status(429).json({ error: 'Too many requests. Please slow down.' });
                }
            }
            // CSRF Origin/Referer check on state-changing requests
            if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
                const origin = req.headers.origin;
                const host = req.headers.host;
                if (origin && host && !origin.includes(host)) {
                    return res.status(403).json({ error: 'CSRF origin check failed.' });
                }
            }
            next();
        });

        // Serve Vite SPA assets when built and USE_LEGACY_WEB is not enabled
        const spaStatic = express.static(path.join(__dirname, 'dist'), { index: false });
        this.app.use((req, res, next) => (this.shouldServeSpa() ? spaStatic(req, res, next) : next()));

        // Serve Static Files (preserves /img/* and legacy assets)
        this.app.use(express.static(path.join(__dirname, 'public')));
    }

    /**
     * Session Authentication Middleware
     */
    async authMiddleware(req, res, next) {
        const userId = req.signedCookies?.swarika_user_id || req.signedCookies?.bh_user_id;
        if (!userId) {
            req.user = null;
            return next();
        }

        const user = db.data.users[String(userId)];
        req.user = user || null;
        next();
    }

    setupRoutes() {
        const viewsDir = path.join(__dirname, 'views');
        const distIndex = path.join(__dirname, 'dist', 'index.html');
        const servePage = (legacyFile) => (req, res) => {
            if (this.shouldServeSpa()) {
                return res.sendFile(distIndex);
            }
            return res.sendFile(path.join(viewsDir, legacyFile));
        };

        // =====================================================================
        // HTML Pages (SPA when web/dist exists; instant fallback via USE_LEGACY_WEB=true)
        // =====================================================================
        this.app.get('/', servePage('index.html'));
        this.app.get('/features', servePage('features.html'));
        this.app.get('/commands', servePage('commands.html'));
        this.app.get('/team', servePage('team.html'));
        this.app.get('/premium', (req, res) => res.redirect('/'));
        this.app.get('/docs', servePage('docs.html'));
        this.app.get('/status', servePage('status.html'));
        this.app.get('/dashboard', servePage('dashboard.html'));
        this.app.get('/staff', servePage('dashboard.html'));
        this.app.get('/owner', servePage('owner.html'));
        this.app.get('/login', (req, res) => (this.shouldServeSpa() ? res.sendFile(distIndex) : res.redirect('/auth/discord')));
        this.app.get('/privacy', servePage('privacy.html'));
        this.app.get('/terms', servePage('terms.html'));

        // Short redirect routes
        this.app.get('/support', (req, res) => (
            this.shouldServeSpa() ? res.sendFile(distIndex) : res.redirect('https://discord.gg/HmF4ysfae4')
        ));
        this.app.get('/invite', (req, res) => {
            const clientId = process.env.CLIENT_ID || config.discord?.clientId || 'YOUR_CLIENT_ID';
            res.redirect(`https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=8&scope=bot%20applications.commands`);
        });

        // Spec 41: Website sales model - No checkout on website, redirect to Support Server
        this.app.get('/checkout', (req, res) => res.redirect('https://discord.gg/HmF4ysfae4'));
        this.app.get('/payment', (req, res) => res.redirect('https://discord.gg/HmF4ysfae4'));
        this.app.get('/billing', (req, res) => res.redirect('https://discord.gg/HmF4ysfae4'));

        // =====================================================================
        // Discord OAuth2 Authentication (Spec 33 & 34)
        // =====================================================================
        this.app.get('/auth/discord', (req, res) => {
            const clientId = process.env.CLIENT_ID || config.discord?.clientId || 'YOUR_CLIENT_ID';
            const redirectUriRaw = this.getOAuthRedirectUri();
            if (!redirectUriRaw) {
                console.error(chalk.red('[OAuth] DISCORD_REDIRECT_URI is required in production.'));
                return res.redirect(this.shouldServeSpa() ? '/login?error=oauth_not_configured' : '/?error=oauth_not_configured');
            }
            const state = crypto.randomBytes(16).toString('hex');
            res.cookie('oauth_state', state, { maxAge: 10 * 60 * 1000, httpOnly: true, sameSite: 'lax' });

            const redirectUri = encodeURIComponent(redirectUriRaw);
            const oauthUrl = `https://discord.com/oauth2/authorize?client_id=${clientId}&response_type=code&redirect_uri=${redirectUri}&scope=identify%20guilds&state=${state}`;
            res.redirect(oauthUrl);
        });

        this.app.get(['/auth/callback', '/auth/discord/callback'], async (req, res) => {
            const { code, state } = req.query;
            const expectedState = req.cookies?.oauth_state;
            res.clearCookie('oauth_state');

            const oauthErrorRedirect = (errCode) => (this.shouldServeSpa() ? `/login?error=${errCode}` : `/?error=${errCode}`);
            if (!code) return res.redirect(oauthErrorRedirect('missing_code'));
            if (!expectedState || !state || expectedState !== state) {
                console.warn(chalk.yellow('[OAuth] State mismatch during authentication callback.'));
                return res.status(403).send('Invalid OAuth State');
            }

            try {
                const clientId = process.env.CLIENT_ID || config.discord?.clientId || 'YOUR_CLIENT_ID';
                const clientSecret = process.env.CLIENT_SECRET || process.env.DISCORD_CLIENT_SECRET;
                const redirectUri = this.getOAuthRedirectUri();

                // Require configured Discord OAuth2 client secret and redirect URI
                if (!clientSecret || !redirectUri) {
                    if (!clientSecret) console.error(chalk.red('[OAuth] CLIENT_SECRET / DISCORD_CLIENT_SECRET is not configured.'));
                    if (!redirectUri) console.error(chalk.red('[OAuth] DISCORD_REDIRECT_URI is required in production.'));
                    return res.redirect(oauthErrorRedirect('oauth_not_configured'));
                }

                const tokenRes = await axios.post('https://discord.com/api/v10/oauth2/token', new URLSearchParams({
                    client_id: clientId,
                    client_secret: clientSecret,
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: redirectUri
                }).toString(), {
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
                });

                const accessToken = tokenRes.data.access_token;
                const userRes = await axios.get('https://discord.com/api/v10/users/@me', {
                    headers: { Authorization: `Bearer ${accessToken}` }
                });

                const guildsRes = await axios.get('https://discord.com/api/v10/users/@me/guilds', {
                    headers: { Authorization: `Bearer ${accessToken}` }
                });

                const discordUser = userRes.data;
                const guilds = guildsRes.data || [];

                // Upsert in PlatformDatabase
                db.data.users[discordUser.id] = {
                    id: discordUser.id,
                    username: discordUser.username,
                    globalName: discordUser.global_name || discordUser.username,
                    discriminator: discordUser.discriminator,
                    avatar: discordUser.avatar,
                    guilds: guilds.map(g => ({
                        id: g.id,
                        name: g.name,
                        icon: g.icon,
                        owner: g.owner,
                        permissions: g.permissions
                    })),
                    updatedAt: Date.now()
                };
                db.save();

                res.cookie('swarika_user_id', discordUser.id, { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', signed: true });
                res.cookie('bh_user_id', discordUser.id, { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', signed: true });
                res.redirect('/dashboard');
            } catch (err) {
                console.error(chalk.red('[OAuth] Callback error:'), err.response?.data || err.message);
                res.redirect(oauthErrorRedirect('oauth_failed'));
            }
        });

        // Fast Development / Test Mock Login Route (strictly disabled in production)
        this.app.get('/auth/dev/:userId', (req, res) => {
            if (process.env.NODE_ENV !== 'development' || process.env.ALLOW_DEV_AUTH !== 'true') {
                return res.status(404).send('Not Found');
            }
            const { userId } = req.params;
            if (!/^\d{15,22}$/.test(userId)) {
                return res.status(400).send('Invalid userId');
            }
            if (!db.data.users[userId]) {
                db.data.users[userId] = {
                    id: userId,
                    username: `DevUser_${userId.slice(-4)}`,
                    globalName: `Developer User`,
                    avatar: null,
                    guilds: [
                        { id: 'YOUR_OFFICIAL_GUILD_ID', name: 'Official Support Server', owner: true, permissions: '8' }
                    ],
                    updatedAt: Date.now()
                };
                db.save();
            }
            res.cookie('swarika_user_id', userId, { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', signed: true });
            res.cookie('bh_user_id', userId, { maxAge: 30 * 24 * 60 * 60 * 1000, httpOnly: true, sameSite: 'lax', signed: true });
            res.redirect('/dashboard');
        });

        this.app.get('/auth/logout', (req, res) => {
            res.clearCookie('swarika_user_id');
            res.clearCookie('bh_user_id');
            res.redirect('/');
        });

        this.app.post('/auth/logout', (req, res) => {
            res.clearCookie('swarika_user_id');
            res.clearCookie('bh_user_id');
            res.json({ success: true });
        });

        // =====================================================================
        // REST API Endpoints
        // =====================================================================

        // Health Check Endpoint (Bot, Lavalink, Database)
        this.app.get('/health', (req, res) => {
            const LavalinkManager = require('../src/LavalinkManager');
            const botReady = Boolean(this.discordClient?.isReady?.());
            const lavalinkState = LavalinkManager.getState();
            const dbLoaded = Boolean(db && db.data && typeof db.data === 'object');
            const status = botReady && dbLoaded ? 'ok' : 'degraded';
            res.status(botReady ? 200 : 503).json({
                status,
                bot: {
                    ready: botReady,
                    guilds: this.discordClient?.guilds?.cache?.size || 0,
                    players: this.discordClient?.players?.size || 0,
                    wsPingMs: Math.round(this.discordClient?.ws?.ping ?? -1)
                },
                lavalink: {
                    state: lavalinkState,
                    ready: LavalinkManager.isNodeReady()
                },
                database: { ok: dbLoaded },
                uptimeSec: Math.round(process.uptime()),
                memoryRssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1))
            });
        });

        // Team Directory (Spec 26-32)
        this.app.get('/api/team', async (req, res) => {
            try {
                const members = await teamManager.getTeamMembers(this.discordClient);
                res.json({ success: true, team: members });
            } catch (err) {
                res.status(500).json({ success: false, error: err.message });
            }
        });

        // Command Catalog (Spec 17 & 48)
        this.app.get('/api/commands', (req, res) => {
            res.json({
                success: true,
                commands: COMMANDS,
                categories: CATEGORIES,
                catalog: commandCatalog.getPublicCatalog()
            });
        });

        // System Health & Live Telemetry Status
        this.app.get('/api/status', (req, res) => {
            const LavalinkManager = require('../src/LavalinkManager');
            const isBotReady = Boolean(this.discordClient?.isReady?.());
            const guildCount = this.discordClient?.guilds?.cache?.size || 0;
            const userCount = this.discordClient?.guilds?.cache
                ? Array.from(this.discordClient.guilds.cache.values()).reduce((sum, g) => sum + (g.memberCount || 0), 0)
                : (this.discordClient?.users?.cache?.size || 0);
            const activePlayers = this.discordClient?.players?.size || 0;
            const pingMs = Math.round(this.discordClient?.ws?.ping ?? -1);
            const lavalinkState = LavalinkManager.getState();
            const lavalinkReady = LavalinkManager.isNodeReady();

            let totalTracksPlayed = 0;
            if (userProfileManager?.profiles) {
                for (const p of userProfileManager.profiles.values()) {
                    totalTracksPlayed += Number(p?.totalPlays || 0);
                }
            }

            const allCmds = typeof commandCatalog.getAllCommands === 'function'
                ? commandCatalog.getAllCommands()
                : COMMANDS;

            res.json({
                success: true,
                bot: {
                    status: isBotReady ? 'operational' : 'offline',
                    ready: isBotReady,
                    tag: this.discordClient?.user?.tag || 'Swarika',
                    avatar: this.discordClient?.user?.displayAvatarURL?.({ size: 256 }) || null,
                    ping: pingMs >= 0 ? `${pingMs}ms` : 'N/A',
                    pingMs,
                    guilds: guildCount,
                    users: userCount,
                    activePlayers,
                    totalTracksPlayed,
                    commandCount: Array.isArray(allCmds) ? allCmds.length : 85,
                    languageCount: languageManager?.loadedLanguages?.size || 23,
                    uptimeSec: Math.round(process.uptime()),
                    memoryRssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1))
                },
                lavalink: {
                    state: lavalinkState,
                    ready: lavalinkReady
                },
                status: {
                    bot: isBotReady ? 'Operational' : 'Offline',
                    music: lavalinkReady ? 'Operational' : 'Standby / Fallback',
                    lavalink: lavalinkReady ? 'Operational' : lavalinkState,
                    voice: isBotReady ? 'Operational' : 'Standby',
                    website: 'Operational',
                    database: db?.data ? 'Operational' : 'Degraded'
                },
                services: [
                    { name: 'Discord Bot Gateway', status: isBotReady ? 'operational' : 'degraded', desc: isBotReady ? `Connected across ${guildCount} servers (${pingMs}ms ping)` : 'Gateway offline or starting up' },
                    { name: 'Lavalink Audio Engine', status: lavalinkReady ? 'operational' : 'degraded', desc: `Node state: ${lavalinkState}` },
                    { name: 'Autoplay 3.0 & Search', status: 'operational', desc: `${totalTracksPlayed.toLocaleString()} tracks indexed across user profiles` },
                    { name: 'Voice Connectivity', status: isBotReady ? 'operational' : 'degraded', desc: `${activePlayers} active voice players streaming now` },
                    { name: 'Web Dashboard & API', status: 'operational', desc: 'Real-time controls, OAuth2 & telemetry' },
                    { name: 'Platform Database', status: db?.data ? 'operational' : 'degraded', desc: 'Persistent JSON state & guild settings' }
                ],
                updatedAt: Date.now()
            });
        });

        // Current Session Profile
        this.app.get('/api/me', this.authMiddleware, async (req, res) => {
            if (!req.user) {
                return res.json({ success: true, loggedIn: false, user: null });
            }

            const inSupport = await paymentManager.isMemberOfSupportServer(req.user.id);
            const npGrant = npGrants.getGrant(req.user.id);
            const globalNoPrefix = entitlementManager.hasGlobalNoPrefix(req.user.id) || Boolean(npGrant);
            const userEntitlement = db.data.entitlements.users[req.user.id] || null;
            const profile = userProfileManager.getProfile(req.user.id);
            const userOrders = Object.values(db.data.orders || {}).filter(o => o.userId === req.user.id);

            // Decorate user's guilds with Server Premium, manage permissions & live bot status
            const isBotOwner = authManager.isBotOwner(req.user.id);
            const decoratedGuilds = (req.user.guilds || []).map(g => {
                const liveGuild = this.discordClient?.guilds?.cache?.get(g.id);
                const isBotInGuild = Boolean(liveGuild);
                const player = this.discordClient?.players?.get(g.id);
                const gSettings = guildSettingsManager.getSettings(g.id);
                let canManage = isBotOwner || WebServer.hasOAuthManagePerms(g);
                if (liveGuild) {
                    const liveMember = liveGuild.members?.cache?.get(req.user.id);
                    if (liveGuild.ownerId === req.user.id) canManage = true;
                    else if (liveMember) {
                        canManage = isBotOwner || Boolean(
                            liveMember.permissions?.has?.(PermissionsBitField.Flags.Administrator) ||
                            liveMember.permissions?.has?.(PermissionsBitField.Flags.ManageGuild)
                        );
                    }
                }
                return {
                    ...g,
                    canManage,
                    hasPremium: entitlementManager.hasGuildPremium(g.id),
                    isOwner: g.owner || false,
                    isBotInGuild,
                    isPlaying: Boolean(player?.isPlaying),
                    prefix: gSettings?.prefix || '.',
                    twentyFourSeven: djManager.is247Enabled(g.id)
                };
            });

            res.json({
                success: true,
                loggedIn: true,
                user: req.user,
                inSupportServer: inSupport,
                individualNoPrefix: {
                    active: globalNoPrefix,
                    expiresAt: userEntitlement?.expiresAt || npGrant?.expiresAt || null,
                    type: userEntitlement?.type || (npGrant ? 'Global Grant' : null),
                    selfEnabled: npGrants.isSelfEnabled(req.user.id)
                },
                userStats: {
                    totalPlays: profile?.totalPlays || 0,
                    totalCompletions: profile?.totalCompletions || 0,
                    totalSkips: profile?.totalSkips || 0,
                    likedCount: Object.keys(profile?.likedTracks || {}).length,
                    ordersCount: userOrders.length
                },
                guilds: decoratedGuilds,
                isOwner: authManager.isBotOwner(req.user.id),
                isStaff: authManager.isStaff(req.user.id)
            });
        });

        // Products & Dynamic Pricing
        this.app.get('/api/products', (req, res) => {
            res.json(db.data.products);
        });

        // Checkout Session (Section 20: Premium is sold exclusively via Support Server)
        this.app.post('/api/checkout', (req, res) => {
            return res.status(400).json({
                success: false,
                message: 'Premium is available exclusively through our Official Support Server: https://discord.gg/HmF4ysfae4',
                supportServerUrl: 'https://discord.gg/HmF4ysfae4'
            });
        });

        // Payment Webhook (Idempotent, Server-side verification only)
        this.app.post('/api/webhooks/payment', async (req, res) => {
            const webhookResult = await paymentManager.handleWebhook(req.body);
            res.json(webhookResult);
        });

        // Checkout Session Redirect (Section 20: Direct to Support Server)
        // Checkout Session Redirect (Section 20: Direct to Support Server)
        this.app.get('/checkout/session/:sessionId', (req, res) => {
            res.redirect('https://discord.gg/HmF4ysfae4');
        });

        // Guild Info, Settings, Live Player & Branding
        this.app.get('/api/guilds/:guildId', this.authMiddleware, async (req, res) => {
            const { guildId } = req.params;
            const authz = await this.canManageGuild(req.user, guildId, { forceFresh: false });
            if (!authz.allowed) {
                return res.status(authz.status).json({ error: authz.reason });
            }

            const branding = brandingManager.getBranding(guildId);
            const isPremium = entitlementManager.hasGuildPremium(guildId);
            const settings = guildSettingsManager.getSettings(guildId);
            const dj = djManager.getSettings(guildId);
            const language = await languageManager.getServerLanguage(guildId);
            const availableLanguages = Array.from(languageManager.loadedLanguages.keys());
            const liveGuild = this.discordClient?.guilds?.cache?.get(guildId);
            const isBotInGuild = Boolean(liveGuild);
            const channels = liveGuild?.channels?.cache
                ? Array.from(liveGuild.channels.cache.values())
                    .filter(c => c && (c.isTextBased?.() || c.isVoiceBased?.()))
                    .map(c => ({ id: c.id, name: c.name, type: c.type }))
                : [];
            const roles = liveGuild?.roles?.cache
                ? Array.from(liveGuild.roles.cache.values())
                    .filter(r => r && r.id !== liveGuild.id)
                    .map(r => ({ id: r.id, name: r.name }))
                : [];

            const player = this.discordClient?.players?.get(guildId);
            const playerSnapshot = WebServer.buildPlayerSnapshot(player, settings);

            res.json({
                guildId,
                isPremium,
                isBotInGuild,
                branding,
                channels,
                roles,
                settings: {
                    prefix: settings.prefix || '.',
                    defaultVolume: guildSettingsManager.getDefaultVolume(guildId),
                    announceChannelId: settings.announceChannelId || null,
                    allowedChannels: settings.allowedChannels || [],
                    restrictedChannels: settings.restrictedChannels || [],
                    defaultAutoplay: Boolean(settings.defaultAutoplay),
                    defaultLoop: settings.defaultLoop || 'off'
                },
                dj: {
                    djMode: Boolean(dj.djMode),
                    twentyFourSeven: djManager.is247Enabled(guildId),
                    djRoleId: dj.djRoleId || null
                },
                language,
                availableLanguages,
                player: playerSnapshot
            });
        });

        // Live Playback SSE Stream (Server-Sent Events)
        this.app.get('/api/guilds/:guildId/stream', this.authMiddleware, async (req, res) => {
            if (this.isShuttingDown) {
                return res.status(503).json({ error: 'Server is shutting down.' });
            }
            const { guildId } = req.params;
            const authz = await this.canManageGuild(req.user, guildId, { forceFresh: true });
            if (!authz.allowed) {
                return res.status(authz.status).json({ error: authz.reason });
            }

            const userId = String(req.user.id);
            let userStreams = this.sseConnectionsByUser.get(userId);
            if (userStreams && userStreams.size >= this.maxSsePerUser) {
                return res.status(429).json({ error: `Too many active playback streams (max ${this.maxSsePerUser} per user).` });
            }
            if (this.sseConnections.size >= this.maxSseConnections) {
                return res.status(429).json({ error: 'Server SSE stream capacity reached. Please retry shortly.' });
            }

            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            if (typeof res.flushHeaders === 'function') res.flushHeaders();

            if (!userStreams) {
                userStreams = new Set();
                this.sseConnectionsByUser.set(userId, userStreams);
            }

            const readSnapshot = () => {
                const settings = guildSettingsManager.getSettings(guildId);
                const player = this.discordClient?.players?.get(guildId);
                return WebServer.buildPlayerSnapshot(player, settings);
            };

            let lastPayload = JSON.stringify(readSnapshot());
            res.write(`event: snapshot\ndata: ${lastPayload}\n\n`);

            const diffTimer = setInterval(() => {
                if (res.writableEnded) return;
                const nextPayload = JSON.stringify(readSnapshot());
                if (nextPayload !== lastPayload) {
                    lastPayload = nextPayload;
                    res.write(`event: snapshot\ndata: ${nextPayload}\n\n`);
                }
            }, 1000);
            if (diffTimer.unref) diffTimer.unref();

            const heartbeatTimer = setInterval(() => {
                if (!res.writableEnded) {
                    res.write(': heartbeat\n\n');
                }
            }, 25000);
            if (heartbeatTimer.unref) heartbeatTimer.unref();

            let cleaned = false;
            const connRecord = { res, userId, guildId, diffTimer, heartbeatTimer, cleanup: null };
            const cleanup = (endResponse = false) => {
                if (cleaned) return;
                cleaned = true;
                clearInterval(diffTimer);
                clearInterval(heartbeatTimer);
                this.sseConnections.delete(connRecord);
                const streams = this.sseConnectionsByUser.get(userId);
                if (streams) {
                    streams.delete(connRecord);
                    if (streams.size === 0) {
                        this.sseConnectionsByUser.delete(userId);
                    }
                }
                if (endResponse && !res.writableEnded) {
                    try { res.end(); } catch (_) {}
                }
            };
            connRecord.cleanup = cleanup;

            this.sseConnections.add(connRecord);
            userStreams.add(connRecord);

            req.on('aborted', () => cleanup(true));
            req.on('close', () => {
                // Only tear down on incomplete request closure; normal GET completion must keep SSE open
                if (!req.complete) cleanup(true);
            });
            res.on('close', () => cleanup(false));
            res.on('error', () => cleanup(false));
        });

        // Update Guild Music Settings
        this.app.post('/api/guilds/:guildId/settings', this.authMiddleware, async (req, res) => {
            const { guildId } = req.params;
            const authz = await this.canManageGuild(req.user, guildId, { forceFresh: true });
            if (!authz.allowed) {
                return res.status(authz.status).json({ success: false, message: authz.reason });
            }

            const {
                prefix,
                defaultVolume,
                djMode,
                djRoleId,
                announceChannelId,
                allowedChannels,
                restrictedChannels,
                defaultAutoplay,
                defaultLoop,
                language
            } = req.body || {};

            // Validate inputs before mutating state
            if (prefix !== undefined) {
                if (typeof prefix !== 'string' || !prefix.trim() || prefix.trim().length > 5) {
                    return res.status(400).json({ success: false, message: 'Prefix must be a non-empty string up to 5 characters.' });
                }
            }
            if (defaultVolume !== undefined) {
                const num = Number(defaultVolume);
                if (!Number.isFinite(num) || num < 0 || num > 100) {
                    return res.status(400).json({ success: false, message: 'defaultVolume must be a number between 0 and 100.' });
                }
            }
            if (announceChannelId !== undefined && announceChannelId !== null && announceChannelId !== '') {
                if (!/^\d{15,22}$/.test(String(announceChannelId).trim())) {
                    return res.status(400).json({ success: false, message: 'Invalid announceChannelId.' });
                }
            }
            if (djRoleId !== undefined && djRoleId !== null && djRoleId !== '') {
                if (!/^\d{15,22}$/.test(String(djRoleId).trim())) {
                    return res.status(400).json({ success: false, message: 'Invalid djRoleId.' });
                }
            }
            if (defaultLoop !== undefined && !['off', 'track', 'queue'].includes(defaultLoop)) {
                return res.status(400).json({ success: false, message: 'defaultLoop must be off, track, or queue.' });
            }
            let normalizedAllowed = null;
            let normalizedRestricted = null;
            if (allowedChannels !== undefined) {
                normalizedAllowed = GuildSettingsManagerClass.normalizeChannelIds(allowedChannels);
                if (!normalizedAllowed) {
                    return res.status(400).json({ success: false, message: 'allowedChannels must contain up to 50 valid Discord channel IDs.' });
                }
            }
            if (restrictedChannels !== undefined) {
                normalizedRestricted = GuildSettingsManagerClass.normalizeChannelIds(restrictedChannels);
                if (!normalizedRestricted) {
                    return res.status(400).json({ success: false, message: 'restrictedChannels must contain up to 50 valid Discord channel IDs.' });
                }
            }
            if (normalizedAllowed && normalizedRestricted) {
                const allowedSet = new Set(normalizedAllowed);
                if (normalizedRestricted.some(id => allowedSet.has(id))) {
                    return res.status(400).json({ success: false, message: 'allowedChannels and restrictedChannels cannot overlap.' });
                }
            }
            if (language !== undefined && (typeof language !== 'string' || !languageManager.loadedLanguages.has(language))) {
                return res.status(400).json({ success: false, message: 'Unsupported language.' });
            }

            if (prefix !== undefined) guildSettingsManager.setPrefix(guildId, prefix);
            if (defaultVolume !== undefined) guildSettingsManager.setDefaultVolume(guildId, Number(defaultVolume));
            if (announceChannelId !== undefined) {
                guildSettingsManager.setAnnounceChannelId(guildId, announceChannelId ? String(announceChannelId).trim() : null);
            }
            if (normalizedAllowed !== null) guildSettingsManager.setAllowedChannels(guildId, normalizedAllowed);
            if (normalizedRestricted !== null) guildSettingsManager.setRestrictedChannels(guildId, normalizedRestricted);
            if (typeof defaultAutoplay === 'boolean') guildSettingsManager.setDefaultAutoplay(guildId, defaultAutoplay);
            if (defaultLoop !== undefined) guildSettingsManager.setDefaultLoop(guildId, defaultLoop);
            if (typeof djMode === 'boolean') djManager.setDJMode(guildId, djMode);
            if (djRoleId !== undefined) {
                if (djRoleId) djManager.setDJRole(guildId, String(djRoleId).trim());
                else djManager.removeDJRole(guildId);
            }
            if (language !== undefined) {
                await languageManager.setServerLanguage(guildId, language);
            }

            const updatedSettings = guildSettingsManager.getSettings(guildId);
            const updatedDj = djManager.getSettings(guildId);
            res.json({
                success: true,
                message: 'Server settings saved successfully.',
                settings: updatedSettings,
                djMode: Boolean(updatedDj.djMode),
                dj: {
                    djMode: Boolean(updatedDj.djMode),
                    twentyFourSeven: djManager.is247Enabled(guildId),
                    djRoleId: updatedDj.djRoleId || null
                },
                language: await languageManager.getServerLanguage(guildId)
            });
        });

        // Toggle 24/7 Mode for Guild
        this.app.post('/api/guilds/:guildId/247', this.authMiddleware, async (req, res) => {
            const { guildId } = req.params;
            const authz = await this.canManageGuild(req.user, guildId, { forceFresh: true });
            if (!authz.allowed) {
                return res.status(authz.status).json({ success: false, message: authz.reason });
            }

            const next = !djManager.is247Enabled(guildId);
            djManager.set247Mode(guildId, next);
            res.json({
                success: true,
                enabled: next,
                message: `24/7 mode is now ${next ? 'ENABLED' : 'DISABLED'} for this server.`
            });
        });

        // Live Music Player Remote Control
        this.app.post('/api/guilds/:guildId/player', this.authMiddleware, async (req, res) => {
            const { guildId } = req.params;
            const authz = await this.canManageGuild(req.user, guildId, { forceFresh: true });
            if (!authz.allowed) {
                return res.status(authz.status).json({ success: false, message: authz.reason });
            }

            const player = this.discordClient?.players?.get(guildId);
            if (!player) {
                return res.status(404).json({ success: false, message: 'No active music player in this server right now.' });
            }

            const { action, value } = req.body || {};
            try {
                if (action === 'togglePause') {
                    if (player.isPaused) player.resume('dashboard');
                    else player.pause('dashboard');
                } else if (action === 'skip') {
                    await player.skip(req.user.id);
                } else if (action === 'stop') {
                    player.stop();
                } else if (action === 'volume') {
                    const vol = Math.max(0, Math.min(100, Math.round(Number(value))));
                    if (!Number.isFinite(vol)) return res.status(400).json({ success: false, message: 'Invalid volume.' });
                    player.setVolume(vol);
                } else if (action === 'loop') {
                    const nextMode = ['off', 'track', 'queue'].includes(value) ? value : 'off';
                    player.setLoop(nextMode);
                } else if (action === 'shuffle') {
                    if (Array.isArray(player.queue) && player.queue.length > 1) {
                        for (let i = player.queue.length - 1; i > 0; i--) {
                            const j = Math.floor(Math.random() * (i + 1));
                            [player.queue[i], player.queue[j]] = [player.queue[j], player.queue[i]];
                        }
                    }
                } else if (action === 'autoplay') {
                    player.autoplay = !player.autoplay;
                } else {
                    return res.status(400).json({ success: false, message: 'Unknown player action.' });
                }

                return res.json({
                    success: true,
                    isPlaying: Boolean(player.isPlaying),
                    isPaused: Boolean(player.isPaused),
                    volume: player.volume,
                    loopMode: WebServer.normalizeLoopMode(player),
                    autoplay: Boolean(player.autoplay)
                });
            } catch (err) {
                return res.status(500).json({ success: false, message: err.message || 'Player control failed.' });
            }
        });

        // Personal Music Taste & Listening History API (Autoplay 3.0)
        this.app.get('/api/me/music-profile', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            const profile = userProfileManager.getProfile(req.user.id);
            const sortTop = (obj, limit = 8) => Object.entries(obj || {})
                .sort((a, b) => Number(b[1]) - Number(a[1]))
                .slice(0, limit)
                .map(([name, score]) => ({ name, score: Number(Number(score).toFixed(2)) }));

            res.json({
                success: true,
                stats: {
                    totalPlays: profile.totalPlays || 0,
                    totalCompletions: profile.totalCompletions || 0,
                    totalSkips: profile.totalSkips || 0,
                    likedCount: Object.keys(profile.likedTracks || {}).length,
                    lastActive: profile.lastActive || null
                },
                topArtists: sortTop(profile.artists, 8),
                topGenres: sortTop(profile.genres, 8),
                topLanguages: sortTop(profile.languages, 5),
                recentHistory: Array.isArray(profile.history) ? profile.history.slice(-15).reverse() : []
            });
        });

        this.app.post('/api/me/music-profile/reset', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            userProfileManager.resetProfile(req.user.id);
            res.json({ success: true, message: 'Your Autoplay 3.0 music profile has been reset.' });
        });

        // User Order History API
        this.app.get('/api/orders', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            const orders = Object.values(db.data.orders || {})
                .filter(o => o.userId === req.user.id)
                .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            res.json(orders);
        });

        // Update Custom Branding
        this.app.post('/api/guilds/:guildId/branding', this.authMiddleware, async (req, res) => {
            const { guildId } = req.params;
            const authz = await this.canManageGuild(req.user, guildId, { forceFresh: true });
            if (!authz.allowed) {
                return res.status(authz.status).json({ success: false, message: authz.reason });
            }

            const userGuild = (req.user.guilds || []).find(g => g.id === guildId);
            const isOwner = authManager.isBotOwner(req.user.id);
            const isGuildOwner = userGuild?.owner || isOwner;

            if (!brandingManager.canManageBranding(guildId, req.user.id, isGuildOwner ? req.user.id : null)) {
                return res.status(403).json({ success: false, message: 'You do not have permission to manage branding for this server.' });
            }

            const targetGuild = this.discordClient?.guilds.cache.get(guildId) || null;
            const result = await brandingManager.setBranding(guildId, req.body, req.user.id, targetGuild);
            res.json(result);
        });

        // Reset Custom Branding
        this.app.post('/api/guilds/:guildId/branding/reset', this.authMiddleware, async (req, res) => {
            const { guildId } = req.params;
            const authz = await this.canManageGuild(req.user, guildId, { forceFresh: true });
            if (!authz.allowed) {
                return res.status(authz.status).json({ success: false, message: authz.reason });
            }

            const userGuild = (req.user.guilds || []).find(g => g.id === guildId);
            const isOwner = authManager.isBotOwner(req.user.id);
            const isGuildOwner = userGuild?.owner || isOwner;

            if (!brandingManager.canManageBranding(guildId, req.user.id, isGuildOwner ? req.user.id : null)) {
                return res.status(403).json({ success: false, message: 'You do not have permission to manage branding.' });
            }

            const targetGuild = this.discordClient?.guilds.cache.get(guildId) || null;
            const result = await brandingManager.resetBranding(guildId, 'all', req.user.id, targetGuild);
            res.json(result);
        });

        // Support Tickets API
        this.app.get('/api/tickets', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            const tickets = ticketManager.getUserTickets(req.user.id);
            res.json(tickets);
        });

        this.app.post('/api/tickets', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            const { type, subject, message, guildId } = req.body;
            try {
                const ticket = ticketManager.createTicket({
                    userId: req.user.id,
                    username: req.user.username,
                    type,
                    subject,
                    message,
                    guildId
                });
                res.json(ticket);
            } catch (err) {
                res.status(400).json({ error: err.message });
            }
        });

        // Owner Portal Analytics API (Strictly Bot Owner only)
        this.app.get('/api/owner/analytics', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            if (!authManager.isBotOwner(req.user.id)) {
                return res.status(403).json({ error: 'Forbidden: Bot Owner authorization required.' });
            }

            const activeGuilds = Object.values(db.data.entitlements.guilds).filter(g => g.active).length;
            const activeUsers = Object.values(db.data.entitlements.users).filter(u => u.active).length;
            const orders = Object.values(db.data.orders);
            const completedOrders = orders.filter(o => o.status === 'completed');
            const totalRevenue = completedOrders.reduce((sum, o) => sum + (o.amount || 0), 0);

            res.json({
                activeGuilds,
                activeNoPrefixUsers: activeUsers,
                totalOrders: completedOrders.length,
                totalRevenue,
                products: db.data.products,
                staff: db.data.staff,
                promoCodes: db.data.promoCodes,
                auditLogs: db.data.auditLogs.slice(-100).reverse()
            });
        });

        // Owner Live Telemetry API (Strictly Bot Owner only — verifiable runtime metrics only)
        this.app.get('/api/owner/telemetry', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
            if (!authManager.isBotOwner(req.user.id)) {
                return res.status(403).json({ error: 'Forbidden: Bot Owner authorization required.' });
            }

            const c = this.discordClient;
            const lavalinkStatus = LavalinkManager.getStatus();
            const nodesMap = LavalinkManager.getNodes();
            const nodes = [];
            if (nodesMap && typeof nodesMap.entries === 'function') {
                for (const [name, node] of nodesMap.entries()) {
                    nodes.push({
                        name,
                        state: node?.state ?? null,
                        latencyMs: LavalinkManager.nodeLatencies?.get(name) ?? null,
                        health: LavalinkManager.nodeHealth?.get(name) || null,
                        stats: node?.stats || null
                    });
                }
            }

            res.json({
                ok: true,
                bot: {
                    ready: Boolean(c?.isReady?.()),
                    tag: c?.user?.tag || null,
                    pingMs: Math.round(c?.ws?.ping ?? -1),
                    guildsCount: c?.guilds?.cache?.size || 0,
                    usersCount: c?.guilds?.cache ? Array.from(c.guilds.cache.values()).reduce((s, g) => s + (g.memberCount || 0), 0) : 0,
                    activePlayersCount: c?.players?.size || 0,
                    shardCount: c?.shard?.count || 1,
                    uptimeSec: Math.round(process.uptime()),
                    memoryRssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1))
                },
                lavalink: {
                    ...lavalinkStatus,
                    nodes
                },
                logs: {
                    auditLogs: botState.getAuditLogs().slice(0, 50),
                    errorLogs: botState.getErrorLogs(30)
                },
                updatedAt: Date.now()
            });
        });

        // Owner Dynamic Pricing Update (Bot Owner only - Spec 64)
        this.app.post('/api/owner/pricing', this.authMiddleware, (req, res) => {
            if (!req.user || !authManager.isBotOwner(req.user.id)) {
                return res.status(403).json({ success: false, message: 'Pricing changes are strictly restricted to the Primary Bot Owner.' });
            }

            const { productId, price } = req.body;
            if (!productId || price === undefined || isNaN(price)) {
                return res.status(400).json({ success: false, message: 'Invalid product or price.' });
            }

            const product = db.data.products[productId];
            if (!product) {
                return res.status(404).json({ success: false, message: 'Product not found.' });
            }

            product.price = parseFloat(price);
            product.updatedAt = Date.now();
            db.save();

            db.addAuditLog('PRICING_UPDATE', req.user.id, productId, { newPrice: product.price });
            res.json({ success: true, message: `Price for ${productId} updated to $${product.price.toFixed(2)}.` });
        });

        // Owner Add Staff Account (Bot Owner only)
        this.app.post('/api/owner/staff', this.authMiddleware, (req, res) => {
            if (!req.user || !authManager.isBotOwner(req.user.id)) {
                return res.status(403).json({ success: false, message: 'Staff management is restricted to Primary Bot Owner.' });
            }

            const { userId, duration } = req.body;
            const result = authManager.addStaff(userId, ['PREMIUM_GRANT', 'NOPREFIX_GRANT', 'TICKET_MANAGE', '247_MANAGE', 'CUSTOMER_VIEW'], req.user.id, duration);
            res.json(result);
        });

        // Owner Remove Staff Account (Bot Owner only)
        this.app.delete('/api/owner/staff/:userId', this.authMiddleware, (req, res) => {
            if (!req.user || !authManager.isBotOwner(req.user.id)) {
                return res.status(403).json({ success: false, message: 'Staff management is restricted to Primary Bot Owner.' });
            }

            const result = authManager.removeStaff(req.params.userId, req.user.id);
            res.json(result);
        });

        // Owner Create Promo Code
        this.app.post('/api/owner/promo', this.authMiddleware, (req, res) => {
            if (!req.user || !authManager.hasPermission(req.user.id, 'PROMO_MANAGE')) {
                return res.status(403).json({ success: false, message: 'PROMO_MANAGE permission required.' });
            }

            const { code, discountType, amount, maxUses } = req.body;
            const upperCode = String(code).toUpperCase().trim();
            db.data.promoCodes[upperCode] = {
                code: upperCode,
                discountType: discountType || 'percentage',
                amount: parseFloat(amount) || 10,
                maxUses: maxUses || null,
                currentUses: 0,
                expiresAt: null,
                active: true,
                createdAt: Date.now()
            };
            db.save();
            db.addAuditLog('PROMO_CREATED', req.user.id, upperCode, { discountType, amount });
            res.json({ success: true, message: `Promo code ${upperCode} created.` });
        });

        // Owner / Staff Manual Entitlement Grant
        this.app.post('/api/owner/grant', this.authMiddleware, async (req, res) => {
            if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

            const { targetId, type, duration } = req.body;
            if (type === 'guild') {
                if (!authManager.canGrantPremium(req.user.id)) {
                    return res.status(403).json({ success: false, message: 'PREMIUM_GRANT permission required.' });
                }
                const result = await entitlementManager.grantGuildPremium(targetId, duration, req.user.id, 'Owner Web Portal');
                return res.json(result);
            } else if (type === 'user') {
                if (!authManager.canGrantNoPrefix(req.user.id)) {
                    return res.status(403).json({ success: false, message: 'NOPREFIX_GRANT permission required.' });
                }
                const result = await entitlementManager.grantUserNoPrefix(targetId, duration, req.user.id, 'Owner Web Portal');
                return res.json(result);
            }

            res.status(400).json({ success: false, message: 'Invalid entitlement type.' });
        });

        // =====================================================================
        // Staff & Owner Dashboard API (/api/staff/*)
        // Strict server-side utils/access.js enforcement on every route
        // =====================================================================
        const requireStaff = (req, res, next) => {
            if (!req.user) return res.status(401).json({ ok: false, error: 'Login required.' });
            if (!access.isTeam(req.user.id)) return res.status(403).json({ ok: false, error: 'Forbidden: Staff or Owner access required.' });
            next();
        };
        const canUseGroup = (userId, group) => access.checkAccess(userId, group, { name: group, group }).allowed;
        const requireGroup = (group) => (req, res, next) => {
            if (!canUseGroup(req.user.id, group)) {
                return res.status(403).json({ ok: false, error: `Forbidden: ${group} permission required.` });
            }
            next();
        };
        const requireBotOwner = (req, res, next) => {
            if (!access.isOwner(req.user.id)) {
                return res.status(403).json({ ok: false, error: 'Forbidden: Bot Owner only.' });
            }
            next();
        };

        // Staff Session Info
        this.app.get('/api/staff/session', this.authMiddleware, (req, res) => {
            if (!req.user) return res.status(401).json({ ok: false, loggedIn: false });
            if (!access.isTeam(req.user.id)) {
                return res.status(403).json({
                    ok: false,
                    loggedIn: true,
                    isTeam: false,
                    user: { id: req.user.id, username: req.user.username, globalName: req.user.globalName, avatar: req.user.avatar }
                });
            }
            const isOwner = access.isOwner(req.user.id);
            const perms = access.getStaffPermissions(req.user.id);
            res.json({
                ok: true,
                loggedIn: true,
                isTeam: true,
                isOwner,
                preset: isOwner ? 'owner' : (perms?.preset || 'custom'),
                groups: isOwner ? [] : (perms?.groups || []),
                user: { id: req.user.id, username: req.user.username, globalName: req.user.globalName, avatar: req.user.avatar }
            });
        });

        // 1. Overview
        this.app.get('/api/staff/overview', this.authMiddleware, requireStaff, (req, res) => {
            const c = this.discordClient;
            res.json({
                ok: true,
                health: {
                    ready: Boolean(c?.isReady?.()),
                    pingMs: Math.round(c?.ws?.ping ?? -1),
                    uptimeSec: Math.round(process.uptime()),
                    memoryRssMb: Number((process.memoryUsage().rss / 1024 / 1024).toFixed(1)),
                    lavalinkState: LavalinkManager.getState(),
                    lavalinkReady: LavalinkManager.isNodeReady()
                },
                counts: {
                    servers: c?.guilds?.cache?.size || 0,
                    users: c?.guilds?.cache ? Array.from(c.guilds.cache.values()).reduce((s, g) => s + (g.memberCount || 0), 0) : 0,
                    activePlayers: c?.players?.size || 0,
                    noprefixUsers: npGrants.grants.size,
                    blacklistedUsers: botState.blacklistedUsers.size,
                    blacklistedServers: botState.blacklistedServers.size
                },
                recentErrors: botState.getErrorLogs(10),
                auditLogs: botState.getAuditLogs().slice(0, 25)
            });
        });

        // 2. No-Prefix Grants
        this.app.get('/api/staff/noprefix', this.authMiddleware, requireStaff, requireGroup('np_manage'), (req, res) => {
            const q = String(req.query.search || '').trim().toLowerCase();
            const items = Array.from(npGrants.grants.values()).filter(g => !q || g.userId.includes(q) || String(g.grantedBy || '').includes(q));
            res.json({ ok: true, items });
        });

        this.app.post('/api/staff/noprefix/add', this.authMiddleware, requireStaff, requireGroup('np_manage'), (req, res) => {
            const { userId, duration = 'lifetime' } = req.body || {};
            if (!/^\d{15,22}$/.test(String(userId || '').trim())) return res.status(400).json({ ok: false, error: 'Invalid Discord User ID.' });
            const r = npGrants.grant(String(userId).trim(), String(duration || 'lifetime'), req.user.id);
            if (r?.error) return res.status(400).json({ ok: false, error: r.error });
            botState.recordAudit('NP_GRANT', req.user.id, `Granted ${duration} to ${userId}`);
            res.json({ ok: true, grant: r.grant || npGrants.getGrant(String(userId).trim()) });
        });

        this.app.post('/api/staff/noprefix/revoke', this.authMiddleware, requireStaff, requireGroup('np_manage'), (req, res) => {
            const { userId } = req.body || {};
            const removed = npGrants.revoke(String(userId || '').trim());
            if (!removed) return res.status(404).json({ ok: false, error: 'Grant not found.' });
            botState.recordAudit('NP_REVOKE', req.user.id, `Revoked ${userId}`);
            res.json({ ok: true });
        });

        // 3. Blacklist
        this.app.get('/api/staff/blacklist', this.authMiddleware, requireStaff, requireGroup('blacklist_manage'), (req, res) => {
            res.json({
                ok: true,
                users: Array.from(botState.blacklistedUsers.entries()).map(([id, rec]) => ({ id, ...rec })),
                servers: Array.from(botState.blacklistedServers.entries()).map(([id, rec]) => ({ id, ...rec }))
            });
        });

        this.app.post('/api/staff/blacklist/add', this.authMiddleware, requireStaff, requireGroup('blacklist_manage'), async (req, res) => {
            const { type, targetId, reason = 'No reason provided' } = req.body || {};
            const id = String(targetId || '').trim();
            if (!['user', 'server'].includes(type) || !/^\d{15,22}$/.test(id)) return res.status(400).json({ ok: false, error: 'Invalid type or ID.' });
            if (type === 'user') {
                if (access.isOwner(id)) return res.status(403).json({ ok: false, error: 'Cannot blacklist a Bot Owner.' });
                botState.blacklistUser(id, reason, req.user.id);
            } else {
                botState.blacklistServer(id, reason, req.user.id);
                if (this.discordClient?.guilds?.cache?.has(id)) {
                    await this.discordClient.guilds.cache.get(id).leave().catch(() => {});
                }
            }
            botState.recordAudit(`BLACKLIST_${type.toUpperCase()}_ADD`, req.user.id, `${id}: ${reason}`);
            res.json({ ok: true });
        });

        this.app.post('/api/staff/blacklist/remove', this.authMiddleware, requireStaff, requireGroup('blacklist_manage'), (req, res) => {
            const { type, targetId } = req.body || {};
            const id = String(targetId || '').trim();
            const ok = type === 'user' ? botState.unblacklistUser(id) : botState.unblacklistServer(id);
            if (!ok) return res.status(404).json({ ok: false, error: 'Not found in blacklist.' });
            botState.recordAudit(`BLACKLIST_${type.toUpperCase()}_REMOVE`, req.user.id, id);
            res.json({ ok: true });
        });

        // 4. User Lookup & Badges
        this.app.get('/api/staff/users/:userId', this.authMiddleware, requireStaff, requireGroup('user_tools'), async (req, res) => {
            const uid = String(req.params.userId || '').trim();
            if (!/^\d{15,22}$/.test(uid)) return res.status(400).json({ ok: false, error: 'Invalid Discord User ID.' });
            let discordUser = null;
            if (this.discordClient?.users?.fetch) {
                try {
                    const u = await this.discordClient.users.fetch(uid);
                    discordUser = { id: u.id, username: u.username, globalName: u.globalName, avatar: u.displayAvatarURL?.({ size: 128 }) };
                } catch (_) {}
            }
            const profile = userProfileManager.getProfile(uid);
            res.json({
                ok: true,
                user: discordUser || { id: uid, username: uid, globalName: uid, avatar: null },
                noPrefix: Boolean(npGrants.getGrant(uid)),
                blacklisted: botState.blacklistedUsers.get(uid) || null,
                staffLevel: access.isOwner(uid) ? 'owner' : (access.isStaff(uid) ? (access.getStaffPermissions(uid)?.preset || 'staff') : 'user'),
                badges: botState.getBadges(uid),
                totalPlays: profile?.totalPlays || 0
            });
        });

        this.app.post('/api/staff/users/:userId/badges', this.authMiddleware, requireStaff, requireGroup('user_tools'), (req, res) => {
            const uid = String(req.params.userId || '').trim();
            const badge = String(req.body?.badge || '').trim();
            if (!badge) return res.status(400).json({ ok: false, error: 'Badge required.' });
            const badges = req.body?.action === 'remove' ? botState.removeBadge(uid, badge) : botState.addBadge(uid, badge);
            botState.recordAudit('BADGE_UPDATE', req.user.id, `${uid}: ${badge}`);
            res.json({ ok: true, badges });
        });

        this.app.post('/api/staff/users/:userId/reset', this.authMiddleware, requireStaff, requireGroup('user_tools'), (req, res) => {
            userProfileManager.resetProfile(String(req.params.userId || '').trim());
            botState.recordAudit('USER_RESET', req.user.id, req.params.userId);
            res.json({ ok: true });
        });

        // 5. Servers
        this.app.get('/api/staff/guilds', this.authMiddleware, requireStaff, requireGroup('server_tools'), (req, res) => {
            const q = String(req.query.search || '').trim().toLowerCase();
            const guilds = this.discordClient?.guilds?.cache ? Array.from(this.discordClient.guilds.cache.values()) : [];
            const items = guilds
                .map(g => ({
                    id: g.id,
                    name: g.name,
                    memberCount: g.memberCount || 0,
                    isPlaying: Boolean(this.discordClient?.players?.get(g.id)?.isPlaying),
                    blacklisted: botState.blacklistedServers.has(g.id)
                }))
                .filter(g => !q || g.name.toLowerCase().includes(q) || g.id.includes(q))
                .sort((a, b) => b.memberCount - a.memberCount);
            res.json({ ok: true, items, total: items.length });
        });

        this.app.post('/api/staff/guilds/:guildId/leave', this.authMiddleware, requireStaff, requireGroup('server_tools'), async (req, res) => {
            const g = this.discordClient?.guilds?.cache?.get(req.params.guildId);
            if (!g) return res.status(404).json({ ok: false, error: 'Guild not found.' });
            const name = g.name;
            await g.leave();
            botState.recordAudit('GUILD_LEAVE', req.user.id, `${g.id} (${name})`);
            res.json({ ok: true, name });
        });

        // 6. Players & Nodes
        this.app.get('/api/staff/players', this.authMiddleware, requireStaff, requireGroup('player_tools'), (req, res) => {
            const players = [];
            if (this.discordClient?.players) {
                for (const [guildId, p] of this.discordClient.players.entries()) {
                    const g = this.discordClient.guilds.cache.get(guildId);
                    players.push({
                        guildId,
                        guildName: g?.name || guildId,
                        track: p.currentTrack?.title || 'Idle',
                        queueCount: Array.isArray(p.queue) ? p.queue.length : 0
                    });
                }
            }
            res.json({ ok: true, players, lavalinkState: LavalinkManager.getState(), lavalinkReady: LavalinkManager.isNodeReady() });
        });

        this.app.post('/api/staff/players/:guildId/stop', this.authMiddleware, requireStaff, requireGroup('player_tools'), (req, res) => {
            const p = this.discordClient?.players?.get(req.params.guildId);
            if (!p) return res.status(404).json({ ok: false, error: 'Player not found.' });
            p.stop();
            botState.recordAudit('PLAYER_FORCE_STOP', req.user.id, req.params.guildId);
            res.json({ ok: true });
        });

        this.app.post('/api/staff/players/stop-all', this.authMiddleware, requireStaff, requireGroup('player_tools'), (req, res) => {
            let count = 0;
            if (this.discordClient?.players) {
                for (const p of this.discordClient.players.values()) { try { p.stop(); count++; } catch (_) {} }
            }
            botState.recordAudit('PLAYER_FORCE_STOP_ALL', req.user.id, `${count} players`);
            res.json({ ok: true, stopped: count });
        });

        // 7. Bot Control
        this.app.get('/api/staff/bot', this.authMiddleware, requireStaff, requireGroup('bot_control'), (req, res) => {
            res.json({
                ok: true,
                maintenance: botState.maintenance,
                activity: botState.activity,
                disabledCommands: Object.fromEntries(botState.disabledCommands.entries())
            });
        });

        this.app.post('/api/staff/bot/maintenance', this.authMiddleware, requireStaff, requireGroup('bot_control'), (req, res) => {
            const m = botState.setMaintenance(Boolean(req.body?.enabled), req.user.id);
            botState.recordAudit('BOT_MAINTENANCE', req.user.id, String(m.enabled));
            res.json({ ok: true, maintenance: m });
        });

        this.app.post('/api/staff/bot/status', this.authMiddleware, requireStaff, requireGroup('bot_control'), (req, res) => {
            const name = String(req.body?.name || '').trim().slice(0, 128);
            if (!name) return res.status(400).json({ ok: false, error: 'Status text required.' });
            const act = botState.setActivity(name, req.body?.type || 'LISTENING');
            if (this.discordClient?.user) this.discordClient.user.setActivity(act.name);
            botState.recordAudit('BOT_STATUS', req.user.id, act.name);
            res.json({ ok: true, activity: act });
        });

        // 8. Staff Management (OWNER ONLY)
        this.app.get('/api/staff/team', this.authMiddleware, requireStaff, requireBotOwner, (req, res) => {
            const list = access.listStaff().map(s => ({ ...s, ...access.getStaffPermissions(s.userId) }));
            res.json({ ok: true, staff: list, owners: Array.from(access.getOwnerIds()) });
        });

        this.app.post('/api/staff/team/add', this.authMiddleware, requireStaff, requireBotOwner, (req, res) => {
            const { userId, preset = 'helper' } = req.body || {};
            if (!/^\d{15,22}$/.test(String(userId || '').trim())) return res.status(400).json({ ok: false, error: 'Invalid Discord User ID.' });
            const rec = access.addStaff(String(userId).trim(), req.user.id, preset);
            botState.recordAudit('STAFF_ADD', req.user.id, `${userId} (${preset})`);
            res.json({ ok: true, staff: rec });
        });

        this.app.post('/api/staff/team/remove', this.authMiddleware, requireStaff, requireBotOwner, (req, res) => {
            const uid = String(req.body?.userId || '').trim();
            if (access.isOwner(uid)) return res.status(403).json({ ok: false, error: 'Cannot remove Bot Owner.' });
            const ok = access.removeStaff(uid);
            if (!ok) return res.status(404).json({ ok: false, error: 'Staff member not found.' });
            botState.recordAudit('STAFF_REMOVE', req.user.id, uid);
            res.json({ ok: true });
        });

        // 9. Logs
        this.app.get('/api/staff/logs', this.authMiddleware, requireStaff, requireGroup('logs_view'), (req, res) => {
            res.json({
                ok: true,
                auditLogs: botState.getAuditLogs().slice(0, 100),
                errorLogs: botState.getErrorLogs(30)
            });
        });

        // 10. Announcements
        this.app.post('/api/staff/announce', this.authMiddleware, requireStaff, requireGroup('announcements'), async (req, res) => {
            const message = String(req.body?.message || '').trim().slice(0, 1800);
            if (!message) return res.status(400).json({ ok: false, error: 'Announcement message required.' });
            const guilds = this.discordClient?.guilds?.cache ? Array.from(this.discordClient.guilds.cache.values()) : [];
            let sent = 0;
            for (const g of guilds.slice(0, 100)) {
                try {
                    const ch = g.systemChannel || g.channels.cache.find(c => c.isTextBased?.() && c.permissionsFor?.(g.members.me)?.has('SendMessages'));
                    if (ch) { await ch.send({ content: `📢 **Swarika Announcement**\n${message}` }); sent++; }
                } catch (_) {}
            }
            botState.recordAudit('ANNOUNCE', req.user.id, `Sent to ${sent}/${guilds.length} servers`);
            res.json({ ok: true, sent, total: guilds.length });
        });

        // Express 5 SPA fallback (after all /api, /auth, /health, /invite, /checkout routes)
        this.app.use((req, res, next) => {
            if (req.method !== 'GET' || !this.shouldServeSpa()) return next();
            const blockedPrefixes = ['/api/', '/auth/', '/health', '/invite', '/checkout', '/payment', '/billing', '/img/'];
            if (req.path === '/api' || req.path === '/auth' || blockedPrefixes.some(p => req.path.startsWith(p))) {
                return next();
            }
            return res.sendFile(distIndex);
        });
    }

    getOAuthRedirectUri() {
        const explicit = String(process.env.DISCORD_REDIRECT_URI || '').trim();
        if (explicit) {
            try {
                const parsed = new URL(explicit);
                if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                    return parsed.toString();
                }
            } catch {
                return null;
            }
            return null;
        }
        if (process.env.NODE_ENV === 'production') {
            return null;
        }
        const addr = this.server && typeof this.server.address === 'function' ? this.server.address() : null;
        const boundPort = addr && typeof addr === 'object' && addr.port ? addr.port : null;
        const localPort = boundPort || Number(process.env.PORT || process.env.WEB_PORT || this.port) || 3000;
        return `http://localhost:${localPort}/auth/callback`;
    }

    start(customPort = null) {
        if (customPort !== null) this.port = customPort;
        this.isShuttingDown = false;
        return new Promise((resolve, reject) => {
            this.server = this.app.listen(this.port, () => {
                console.log(chalk.bold.magenta(`[WebServer] Swarika Platform listening on http://localhost:${this.port}`));
                resolve(this.server);
            });
            this.server.on('error', (err) => {
                reject(err);
            });
        });
    }

    stop() {
        this.isShuttingDown = true;
        for (const conn of Array.from(this.sseConnections)) {
            conn.cleanup(true);
        }
        this.sseConnections.clear();
        this.sseConnectionsByUser.clear();

        const srv = this.server;
        this.server = null;
        if (!srv) return Promise.resolve();

        return new Promise((resolve) => {
            srv.close(() => resolve());
            if (typeof srv.closeAllConnections === 'function') {
                srv.closeAllConnections();
            }
        });
    }
}

module.exports = new WebServer();
