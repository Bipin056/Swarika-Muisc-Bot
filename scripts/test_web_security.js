/**
 * Phase 2 Security, Authorization, Backward Compatibility & SSE Regression Tests
 * Covers T004-T009 + R1, R2, R3 for Swarika Product Redesign.
 */

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const { EventEmitter } = require('events');
const { PermissionsBitField } = require('discord.js');

// Configure isolated test environment BEFORE requiring server/managers
process.env.NODE_ENV = 'development';
process.env.ALLOW_DEV_AUTH = 'true';
process.env.SESSION_SECRET = 'swarika_test_session_secret_987654321';
process.env.OWNER_ID = '100000000000000001';

const db = require('../src/PlatformDatabase');
const guildSettingsManager = require('../src/GuildSettingsManager');
const djManager = require('../src/DJManager');
const access = require('../utils/access');
const MusicPlayer = require('../src/MusicPlayer');
const webServer = require('../web/server');

const TEST_GUILD_ID = '900000000000000001';
const OWNER_ID = '100000000000000001';
const REGULAR_USER_ID = '200000000000000002';
const MANAGER_USER_ID = '300000000000000003';
const STAFF_USER_ID = '400000000000000004';
const LEGACY_GUILD_ID = '900000000000000002';

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function requestJson(baseUrl, path, { method = 'GET', cookie = '', body = null } = {}) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, baseUrl);
        const payload = body ? JSON.stringify(body) : null;
        const req = http.request(url, {
            method,
            headers: {
                ...(cookie ? { Cookie: cookie } : {}),
                ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {})
            }
        }, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                let json = null;
                try { json = JSON.parse(data); } catch (_) {}
                resolve({ status: res.statusCode, headers: res.headers, body: data, json });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

function openSse(baseUrl, path, cookie) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, baseUrl);
        const req = http.request(url, {
            method: 'GET',
            headers: cookie ? { Cookie: cookie } : {}
        }, (res) => {
            if (res.statusCode !== 200) {
                let body = '';
                res.on('data', c => { body += c; });
                res.on('end', () => resolve({ status: res.statusCode, body, req, res }));
                return;
            }
            let buffer = '';
            let ended = false;
            res.on('end', () => { ended = true; });
            const onData = (chunk) => {
                buffer += chunk.toString();
                if (buffer.includes('event: snapshot\n')) {
                    res.off('data', onData);
                    resolve({ status: res.statusCode, initialChunk: buffer, req, res, isEnded: () => ended });
                }
            };
            res.on('data', onData);
        });
        req.on('error', reject);
        req.end();
    });
}

async function run() {
    console.log('Running Phase 2 Web Security, DB Compatibility & SSE Tests...');

    // Snapshot on-disk files and in-memory state for clean restoration
    const settingsDiskBefore = fs.existsSync(guildSettingsManager.filePath)
        ? fs.readFileSync(guildSettingsManager.filePath, 'utf8')
        : null;
    const djDiskBefore = fs.existsSync(djManager.filePath)
        ? fs.readFileSync(djManager.filePath, 'utf8')
        : null;
    const hadTestGuildSettings = guildSettingsManager.cache.has(TEST_GUILD_ID);
    const prevTestGuildSettings = guildSettingsManager.cache.get(TEST_GUILD_ID);

    let liveMemberPerms = new PermissionsBitField(PermissionsBitField.Flags.ManageGuild);
    const clientEmitter = new EventEmitter();
    const origMaxSse = webServer.maxSseConnections;

    try {
        // ---------------------------------------------------------------------
        // 1. GuildSettingsManager Backward Compatibility & Validation (T004)
        // ---------------------------------------------------------------------
        guildSettingsManager.cache.set(LEGACY_GUILD_ID, {
            prefix: '!',
            defaultVolume: 75,
            announceChannelId: null
        });
        const legacy = guildSettingsManager.getSettings(LEGACY_GUILD_ID);
        assert.strictEqual(legacy.prefix, '!');
        assert.strictEqual(legacy.defaultVolume, 75);
        assert.deepStrictEqual(legacy.allowedChannels, []);
        assert.deepStrictEqual(legacy.restrictedChannels, []);
        assert.strictEqual(legacy.defaultAutoplay, false);
        assert.strictEqual(legacy.defaultLoop, 'off');

        // New guild defaults
        guildSettingsManager.cache.delete(TEST_GUILD_ID);
        const fresh = guildSettingsManager.getSettings(TEST_GUILD_ID);
        assert.strictEqual(fresh.defaultAutoplay, false);
        assert.strictEqual(fresh.defaultLoop, 'off');
        assert.deepStrictEqual(fresh.allowedChannels, []);
        assert.deepStrictEqual(fresh.restrictedChannels, []);

        // Validation rejections
        assert.strictEqual(guildSettingsManager.setDefaultLoop(TEST_GUILD_ID, 'invalid'), null);
        assert.strictEqual(guildSettingsManager.setAllowedChannels(TEST_GUILD_ID, ['not-a-snowflake']), null);
        assert.strictEqual(
            guildSettingsManager.setAllowedChannels(
                TEST_GUILD_ID,
                Array.from({ length: 51 }, (_, i) => `1000000000000000${String(i).padStart(2, '0')}`)
            ),
            null
        );

        // ---------------------------------------------------------------------
        // 2. MusicPlayer Default Initialization (T004)
        // ---------------------------------------------------------------------
        const playerOff = new MusicPlayer({ id: TEST_GUILD_ID }, null, null);
        assert.strictEqual(playerOff.loop, false);
        assert.strictEqual(playerOff.autoplay, false);

        guildSettingsManager.setDefaultAutoplay(TEST_GUILD_ID, true);
        guildSettingsManager.setDefaultLoop(TEST_GUILD_ID, 'queue');
        const playerCustom = new MusicPlayer({ id: TEST_GUILD_ID }, null, null);
        assert.strictEqual(playerCustom.loop, 'queue');
        assert.strictEqual(playerCustom.autoplay, true);

        // Explicit runtime override preserved
        playerCustom.loop = 'track';
        playerCustom.autoplay = false;
        assert.strictEqual(playerCustom.loop, 'track');
        assert.strictEqual(playerCustom.autoplay, false);
        guildSettingsManager.setDefaultAutoplay(TEST_GUILD_ID, false);
        guildSettingsManager.setDefaultLoop(TEST_GUILD_ID, 'off');

        // ---------------------------------------------------------------------
        // 3. Express Server Auth, Guild Authz, Owner Isolation & SSE (T005-T008)
        // ---------------------------------------------------------------------
        const mockGuild = {
            id: TEST_GUILD_ID,
            name: 'Swarika Test Guild',
            ownerId: OWNER_ID,
            memberCount: 42,
            channels: { cache: new Map([['555555555555555555', { id: '555555555555555555', name: 'music', type: 0, isTextBased: () => true }]]) },
            roles: { cache: new Map([['666666666666666666', { id: '666666666666666666', name: 'DJ' }]]) },
            members: {
                cache: new Map(),
                fetch: async ({ user }) => {
                    if (user === MANAGER_USER_ID) {
                        return { id: MANAGER_USER_ID, permissions: liveMemberPerms };
                    }
                    if (user === REGULAR_USER_ID) {
                        return { id: REGULAR_USER_ID, permissions: new PermissionsBitField(0n) };
                    }
                    throw new Error('Unknown Member');
                }
            }
        };

        let ownerAvatarHash = 'avatar_hash_v1';
        const mockUsersMap = new Map([
            ['1029788826106859572', { id: '1029788826106859572', username: 'soloxking_77', globalName: 'SoloXKing', avatar: 'solo_hash_1' }],
            ['1531120866577092668', { id: '1531120866577092668', username: 'waxxyy_01', globalName: 'Waxxyy', avatar: 'wax_hash_1' }]
        ]);

        const mockClient = {
            isReady: () => true,
            ws: { ping: 24 },
            user: { tag: 'Swarika#0001' },
            shard: { count: 1 },
            guilds: { cache: new Map([[TEST_GUILD_ID, mockGuild]]) },
            users: {
                cache: new Map(),
                fetch: async (uid) => {
                    if (uid === OWNER_ID) {
                        const h = ownerAvatarHash;
                        return {
                            id: OWNER_ID,
                            username: '29.xo',
                            globalName: '29.xo',
                            avatar: h,
                            displayAvatarURL: ({ forceStatic, size } = {}) =>
                                `https://cdn.discordapp.com/avatars/${OWNER_ID}/${h}.${!forceStatic && h.startsWith('a_') ? 'gif' : 'png'}?size=${size || 256}`
                        };
                    }
                    const u = mockUsersMap.get(uid);
                    if (!u) throw new Error('Unknown User');
                    return {
                        ...u,
                        displayAvatarURL: ({ forceStatic, size } = {}) =>
                            `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.${!forceStatic && u.avatar.startsWith('a_') ? 'gif' : 'png'}?size=${size || 256}`
                    };
                }
            },
            players: new Map([[TEST_GUILD_ID, playerCustom]]),
            on: clientEmitter.on.bind(clientEmitter),
            emit: clientEmitter.emit.bind(clientEmitter)
        };
        webServer.setDiscordClient(mockClient);

        // Seed test users in PlatformDatabase & temporary staff grant
        db.data.users[OWNER_ID] = { id: OWNER_ID, username: 'Owner', globalName: 'Owner', guilds: [{ id: TEST_GUILD_ID, name: 'Test', owner: true, permissions: '8' }] };
        db.data.users[REGULAR_USER_ID] = { id: REGULAR_USER_ID, username: 'Member', globalName: 'Member', guilds: [{ id: TEST_GUILD_ID, name: 'Test', owner: false, permissions: '0' }] };
        db.data.users[MANAGER_USER_ID] = { id: MANAGER_USER_ID, username: 'Manager', globalName: 'Manager', guilds: [{ id: TEST_GUILD_ID, name: 'Test', owner: false, permissions: '32' }] };
        db.data.users[STAFF_USER_ID] = { id: STAFF_USER_ID, username: 'Staff', globalName: 'Staff', guilds: [] };
        access.addStaff(STAFF_USER_ID, OWNER_ID, 'helper');

        const srv = await webServer.start(0);
        const { port } = srv.address();
        const baseUrl = `http://127.0.0.1:${port}`;

        const loginAs = async (uid) => {
            const res = await requestJson(baseUrl, `/auth/dev/${uid}`);
            const setCookies = res.headers['set-cookie'] || [];
            return setCookies.map(c => c.split(';')[0]).join('; ');
        };

        const ownerCookie = await loginAs(OWNER_ID);
        const memberCookie = await loginAs(REGULAR_USER_ID);
        const managerCookie = await loginAs(MANAGER_USER_ID);
        const staffCookie = await loginAs(STAFF_USER_ID);

        // Unauthenticated checks -> 401
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`)).status, 401);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`)).status, 401);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/settings`, { method: 'POST', body: { prefix: '?' } })).status, 401);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/analytics')).status, 401);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/telemetry')).status, 401);

        // Regular guild member WITHOUT ManageGuild/Administrator -> 403 on read, SSE, and write
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`, { cookie: memberCookie })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, { cookie: memberCookie })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/settings`, { method: 'POST', cookie: memberCookie, body: { prefix: '?' } })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/247`, { method: 'POST', cookie: memberCookie })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/player`, { method: 'POST', cookie: memberCookie, body: { action: 'skip' } })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, '/api/staff/overview', { cookie: memberCookie })).status, 403);

        // Manager WITH ManageGuild -> 200 on read & validated settings persistence
        const getGuildRes = await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`, { cookie: managerCookie });
        assert.strictEqual(getGuildRes.status, 200);
        assert.strictEqual(Array.isArray(getGuildRes.json.channels), true);
        assert.strictEqual(Array.isArray(getGuildRes.json.roles), true);

        // Invalid settings -> 400
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/settings`, {
            method: 'POST', cookie: managerCookie, body: { defaultVolume: 200 }
        })).status, 400);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/settings`, {
            method: 'POST', cookie: managerCookie, body: { defaultLoop: 'forever' }
        })).status, 400);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/settings`, {
            method: 'POST', cookie: managerCookie, body: {
                allowedChannels: ['555555555555555555'],
                restrictedChannels: ['555555555555555555']
            }
        })).status, 400);

        // Valid full settings save -> 200 + verify debounced disk persistence (R3)
        const saveRes = await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/settings`, {
            method: 'POST',
            cookie: managerCookie,
            body: {
                prefix: '!',
                defaultVolume: 65,
                announceChannelId: '555555555555555555',
                djRoleId: '666666666666666666',
                djMode: true,
                allowedChannels: ['555555555555555555'],
                restrictedChannels: [],
                defaultAutoplay: true,
                defaultLoop: 'track'
            }
        });
        assert.strictEqual(saveRes.status, 200);
        assert.strictEqual(saveRes.json.settings.announceChannelId, '555555555555555555');
        assert.strictEqual(saveRes.json.dj.djRoleId, '666666666666666666');
        assert.strictEqual(saveRes.json.settings.defaultAutoplay, true);
        assert.strictEqual(saveRes.json.settings.defaultLoop, 'track');

        // Await debounced async write (>100ms) and verify disk contents
        await delay(250);
        const persistedJson = JSON.parse(fs.readFileSync(guildSettingsManager.filePath, 'utf8'));
        const diskGuild = persistedJson.guilds[TEST_GUILD_ID];
        assert.ok(diskGuild, 'Expected guild settings to be flushed to disk');
        assert.strictEqual(diskGuild.prefix, '!');
        assert.strictEqual(diskGuild.defaultVolume, 65);
        assert.strictEqual(diskGuild.announceChannelId, '555555555555555555');
        assert.deepStrictEqual(diskGuild.allowedChannels, ['555555555555555555']);
        assert.strictEqual(diskGuild.defaultAutoplay, true);
        assert.strictEqual(diskGuild.defaultLoop, 'track');

        // ---------------------------------------------------------------------
        // 4. R1: Role Event Cache Invalidation (guildRoleUpdate, guildRoleDelete, guildRoleCreate)
        // ---------------------------------------------------------------------
        // Warm liveMemberCache via GET
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`, { cookie: managerCookie })).status, 200);
        assert.strictEqual(webServer.liveMemberCache.has(`${TEST_GUILD_ID}:${MANAGER_USER_ID}`), true);

        // Revoke perms on live member & emit guildRoleUpdate -> cache must invalidate immediately (no stale 5s 200!)
        liveMemberPerms = new PermissionsBitField(0n);
        mockClient.emit('guildRoleUpdate', { guild: { id: TEST_GUILD_ID } }, { guild: { id: TEST_GUILD_ID } });
        assert.strictEqual(webServer.liveMemberCache.has(`${TEST_GUILD_ID}:${MANAGER_USER_ID}`), false);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`, { cookie: managerCookie })).status, 403);

        // Restore perms & emit guildRoleCreate -> cache invalidates -> 200 again
        liveMemberPerms = new PermissionsBitField(PermissionsBitField.Flags.ManageGuild);
        mockClient.emit('guildRoleCreate', { guild: { id: TEST_GUILD_ID } });
        assert.strictEqual(webServer.liveMemberCache.has(`${TEST_GUILD_ID}:${MANAGER_USER_ID}`), false);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`, { cookie: managerCookie })).status, 200);

        // Revoke perms & emit guildRoleDelete -> cache invalidates -> 403 immediately
        liveMemberPerms = new PermissionsBitField(0n);
        mockClient.emit('guildRoleDelete', { guild: { id: TEST_GUILD_ID } });
        assert.strictEqual(webServer.liveMemberCache.has(`${TEST_GUILD_ID}:${MANAGER_USER_ID}`), false);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`, { cookie: managerCookie })).status, 403);

        // Restore manager permissions for SSE tests
        liveMemberPerms = new PermissionsBitField(PermissionsBitField.Flags.ManageGuild);
        mockClient.emit('guildRoleUpdate', { guild: { id: TEST_GUILD_ID } }, { guild: { id: TEST_GUILD_ID } });

        // R1 (US2): Player loopMode consistency across POST /player, GET /guilds/:guildId, and SSE snapshot
        playerCustom.setLoop = (mode) => {
            playerCustom.loop = mode === 'off' ? false : mode;
        };
        for (const mode of ['track', 'queue', 'off']) {
            const actRes = await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/player`, {
                method: 'POST',
                cookie: managerCookie,
                body: { action: 'loop', value: mode }
            });
            assert.strictEqual(actRes.status, 200);
            assert.strictEqual(actRes.json.loopMode, mode);

            const snapRes = await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`, { cookie: managerCookie });
            assert.strictEqual(snapRes.status, 200);
            assert.strictEqual(snapRes.json.player.loopMode, mode);

            const sseCheck = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
            assert.strictEqual(sseCheck.status, 200);
            assert.strictEqual(sseCheck.initialChunk.includes(`"loopMode":"${mode}"`), true);
            sseCheck.req.destroy();
            await delay(40);
        }

        // ---------------------------------------------------------------------
        // 5. R2: SSE Lifecycle, Per-User Cap, Global Cap, Disconnect & Abort Cleanup
        // ---------------------------------------------------------------------
        const s1 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        const s2 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        const s3 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        assert.strictEqual(s1.status, 200);
        assert.strictEqual(s1.initialChunk.includes('event: snapshot'), true);
        assert.strictEqual(webServer.sseConnections.size, 3);
        assert.strictEqual(webServer.sseConnectionsByUser.get(MANAGER_USER_ID).size, 3);

        // Per-user cap (4th returns 429)
        const s4 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        assert.strictEqual(s4.status, 429);

        // Client disconnect releases counters & clears timers
        s1.req.destroy();
        s2.req.destroy();
        s3.req.destroy();
        await delay(80);
        assert.strictEqual(webServer.sseConnections.size, 0);
        assert.strictEqual(webServer.sseConnectionsByUser.has(MANAGER_USER_ID), false);

        // Aborted/incomplete request cleanup
        const sAbort = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        assert.strictEqual(webServer.sseConnections.size, 1);
        sAbort.res.destroy();
        await delay(80);
        assert.strictEqual(webServer.sseConnections.size, 0);

        // Global SSE connection cap (temporarily set maxSseConnections = 2)
        webServer.maxSseConnections = 2;
        const g1 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        const g2 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, ownerCookie);
        assert.strictEqual(g1.status, 200);
        assert.strictEqual(g2.status, 200);
        assert.strictEqual(webServer.sseConnections.size, 2);
        const gOver = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, ownerCookie);
        assert.strictEqual(gOver.status, 429);
        g1.req.destroy();
        g2.req.destroy();
        await delay(80);
        assert.strictEqual(webServer.sseConnections.size, 0);
        webServer.maxSseConnections = origMaxSse;

        // Staff vs Owner Isolation (A1 & Phase 6)
        assert.strictEqual((await requestJson(baseUrl, '/api/staff/overview', { cookie: staffCookie })).status, 200);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/analytics', { cookie: staffCookie })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/telemetry', { cookie: staffCookie })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/pricing', { method: 'POST', cookie: staffCookie, body: { productId: 'prod_server_1m', price: 1 } })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/staff', { method: 'POST', cookie: staffCookie, body: { userId: REGULAR_USER_ID } })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/pricing', { method: 'POST', cookie: memberCookie, body: { productId: 'prod_server_1m', price: 1 } })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/pricing', { method: 'POST', body: { productId: 'prod_server_1m', price: 1 } })).status, 403);
        for (const portalPath of ['/dashboard', '/staff', '/owner']) {
            const portalRes = await requestJson(baseUrl, portalPath);
            assert.strictEqual(portalRes.status, 200);
            assert.strictEqual(portalRes.body.includes('<div id="root"></div>'), true);
        }

        // Bot Owner access -> 200 & zero leaked secrets
        const ownerAnalytics = await requestJson(baseUrl, '/api/owner/analytics', { cookie: ownerCookie });
        const ownerTelemetry = await requestJson(baseUrl, '/api/owner/telemetry', { cookie: ownerCookie });
        assert.strictEqual(ownerAnalytics.status, 200);
        assert.strictEqual(ownerTelemetry.status, 200);
        assert.strictEqual(ownerTelemetry.json.bot.guildsCount, 1);
        assert.strictEqual(ownerTelemetry.body.includes(process.env.SESSION_SECRET), false);

        // R4 (US2): POST /auth/logout clears session and invalidates subsequent /api/me & guild calls
        const logoutRes = await requestJson(baseUrl, '/auth/logout', { method: 'POST', cookie: ownerCookie });
        assert.strictEqual(logoutRes.status, 200);
        assert.strictEqual(logoutRes.json.success, true);
        const clearedCookies = (logoutRes.headers['set-cookie'] || []).join('; ');
        assert.strictEqual(clearedCookies.includes('swarika_user_id=;'), true);
        const meAfterLogout = await requestJson(baseUrl, '/api/me');
        assert.strictEqual(meAfterLogout.status, 200);
        assert.strictEqual(meAfterLogout.json.loggedIn, false);
        assert.strictEqual(meAfterLogout.json.user, null);
        assert.strictEqual((await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}`)).status, 401);

        // ---------------------------------------------------------------------
        // 6. T014: Express SPA Serving & USE_LEGACY_WEB=true Rollback Verification
        // ---------------------------------------------------------------------
        const prevLegacyEnv = process.env.USE_LEGACY_WEB;
        try {
            process.env.USE_LEGACY_WEB = 'false';
            for (const routePath of ['/', '/features', '/docs', '/support', '/status', '/commands', '/login', '/team', '/privacy', '/terms']) {
                const spaRes = await requestJson(baseUrl, routePath);
                assert.strictEqual(spaRes.status, 200, `Expected 200 on ${routePath}`);
                assert.strictEqual(spaRes.body.includes('<div id="root"></div>'), true, `Expected SPA shell on ${routePath}`);
            }

            const premiumRedirect = await requestJson(baseUrl, '/premium');
            assert.strictEqual(premiumRedirect.status, 302);
            assert.strictEqual(premiumRedirect.headers.location, '/');

            const productsRes = await requestJson(baseUrl, '/api/products');
            assert.strictEqual(productsRes.status, 200);
            assert.strictEqual(typeof productsRes.json, 'object');

            const cmdsRes = await requestJson(baseUrl, '/api/commands');
            assert.strictEqual(cmdsRes.status, 200);
            assert.strictEqual(Array.isArray(cmdsRes.json.commands), true);

            // Real Discord Team Profile Cards (/api/team + userUpdate cache invalidation + fallback)
            const teamRes1 = await requestJson(baseUrl, '/api/team');
            assert.strictEqual(teamRes1.status, 200);
            assert.strictEqual(teamRes1.json.success, true);
            assert.strictEqual(Array.isArray(teamRes1.json.team), true);
            assert.ok(teamRes1.json.team.length >= 3, 'Expected at least 3 configured team members');
            const ownerMember1 = teamRes1.json.team.find((m) => m.discordId === OWNER_ID);
            assert.ok(ownerMember1, 'Expected owner member in /api/team');
            assert.strictEqual(ownerMember1.needsConfig, false);
            assert.ok(ownerMember1.avatarUrl && ownerMember1.avatarUrl.includes('avatar_hash_v1.png?size=256'));
            if (process.env.DISCORD_TOKEN) {
                assert.strictEqual(teamRes1.body.includes(process.env.DISCORD_TOKEN), false);
            }

            // Simulate Discord avatar change + userUpdate event -> cache invalidated immediately
            ownerAvatarHash = 'a_updated_anim';
            clientEmitter.emit('userUpdate', { id: OWNER_ID }, { id: OWNER_ID });
            const teamRes2 = await requestJson(baseUrl, '/api/team');
            assert.strictEqual(teamRes2.status, 200);
            const ownerMember2 = teamRes2.json.team.find((m) => m.discordId === OWNER_ID);
            assert.ok(ownerMember2.avatarUrl && ownerMember2.avatarUrl.includes('a_updated_anim.gif?size=256'), 'Expected userUpdate to invalidate TeamManager cache');

            // Verify fallback when Discord fetch throws (no crash, avatarUrl null) and missing Discord ID marks needsConfig
            const teamManager = require('../src/TeamManager');
            const origUsersFetch = mockClient.users.fetch;
            mockClient.users.fetch = async () => { throw new Error('Simulated Discord API failure'); };
            teamManager.invalidateCache();
            const teamResFallback = await requestJson(baseUrl, '/api/team');
            assert.strictEqual(teamResFallback.status, 200);
            assert.strictEqual(teamResFallback.json.team[0].avatarUrl, null);
            assert.strictEqual(teamResFallback.json.team[0].needsConfig, false);
            mockClient.users.fetch = origUsersFetch;
            teamManager.invalidateCache();

            const savedOwnerEnv = process.env.OWNER_ID;
            const savedBotOwnerEnv = process.env.BOT_OWNER_ID;
            delete process.env.OWNER_ID;
            delete process.env.BOT_OWNER_ID;
            try {
                const unconfiguredTm = new teamManager.constructor();
                const unconfiguredMembers = await unconfiguredTm.getTeamMembers(null);
                const missingOwner = unconfiguredMembers.find((m) => m.category === 'founder');
                assert.strictEqual(missingOwner.needsConfig, true);
                assert.strictEqual(missingOwner.discordId, null);
                assert.strictEqual(missingOwner.avatarUrl, null);
            } finally {
                if (savedOwnerEnv !== undefined) process.env.OWNER_ID = savedOwnerEnv;
                if (savedBotOwnerEnv !== undefined) process.env.BOT_OWNER_ID = savedBotOwnerEnv;
            }

            // Rollback to legacy static HTML views
            process.env.USE_LEGACY_WEB = 'true';
            const legacyRoot = await requestJson(baseUrl, '/');
            assert.strictEqual(legacyRoot.status, 200);
            assert.strictEqual(legacyRoot.body.includes('/css/style.css'), true);

            const legacyPremium = await requestJson(baseUrl, '/premium');
            assert.strictEqual(legacyPremium.status, 302);
            assert.strictEqual(legacyPremium.headers.location, '/');

            // Existing redirects & public APIs preserved
            const inviteRes = await requestJson(baseUrl, '/invite');
            assert.strictEqual(inviteRes.status, 302);
            assert.strictEqual(inviteRes.headers.location.includes('discord.com/oauth2/authorize'), true);

            const checkoutRes = await requestJson(baseUrl, '/checkout');
            assert.strictEqual(checkoutRes.status, 302);
            assert.strictEqual(checkoutRes.headers.location.includes('discord.gg/'), true);

            const statusRes = await requestJson(baseUrl, '/api/status');
            assert.strictEqual(statusRes.status, 200);
            assert.strictEqual(statusRes.json.success, true);

            // OAuth error redirect paths -> /login?error=... in SPA mode
            process.env.USE_LEGACY_WEB = 'false';
            const missingCodeRes = await requestJson(baseUrl, '/auth/callback');
            assert.strictEqual(missingCodeRes.status, 302);
            assert.strictEqual(missingCodeRes.headers.location, '/login?error=missing_code');

            const oauthStart = await requestJson(baseUrl, '/auth/discord');
            const oauthStateCookie = (oauthStart.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ');
            const stateMatch = oauthStateCookie.match(/oauth_state=([^;]+)/);
            assert.ok(stateMatch, 'Expected oauth_state cookie on /auth/discord');
            const stateVal = stateMatch[1];

            // State mismatch -> 403
            const badStateRes = await requestJson(baseUrl, `/auth/callback?code=abc&state=wrong`, { cookie: oauthStateCookie });
            assert.strictEqual(badStateRes.status, 403);

            // Missing client secret -> /login?error=oauth_not_configured
            const prevSecret = process.env.CLIENT_SECRET;
            const prevDiscordSecret = process.env.DISCORD_CLIENT_SECRET;
            delete process.env.CLIENT_SECRET;
            delete process.env.DISCORD_CLIENT_SECRET;
            try {
                const noSecretRes = await requestJson(baseUrl, `/auth/callback?code=abc&state=${stateVal}`, { cookie: oauthStateCookie });
                assert.strictEqual(noSecretRes.status, 302);
                assert.strictEqual(noSecretRes.headers.location, '/login?error=oauth_not_configured');
            } finally {
                if (prevSecret !== undefined) process.env.CLIENT_SECRET = prevSecret;
                if (prevDiscordSecret !== undefined) process.env.DISCORD_CLIENT_SECRET = prevDiscordSecret;
            }

            // Token exchange error -> /login?error=oauth_failed
            const axios = require('axios');
            const origPost = axios.post;
            process.env.CLIENT_SECRET = 'dummy_test_secret';
            axios.post = async () => { throw new Error('simulated_oauth_failure'); };
            try {
                const failedRes = await requestJson(baseUrl, `/auth/callback?code=abc&state=${stateVal}`, { cookie: oauthStateCookie });
                assert.strictEqual(failedRes.status, 302);
                assert.strictEqual(failedRes.headers.location, '/login?error=oauth_failed');
            } finally {
                axios.post = origPost;
                if (prevSecret === undefined) delete process.env.CLIENT_SECRET;
                else process.env.CLIENT_SECRET = prevSecret;
            }

            // OAuth2 redirect_uri consistency & DISCORD_REDIRECT_URI tests
            const prevRedirectUriEnv = process.env.DISCORD_REDIRECT_URI;
            const prevNodeEnvOauth = process.env.NODE_ENV;
            try {
                // 1) Explicit DISCORD_REDIRECT_URI is used identically in /auth/discord and /auth/callback, ignoring arbitrary Host
                process.env.DISCORD_REDIRECT_URI = 'https://swarika.example.com/auth/callback';
                process.env.CLIENT_SECRET = 'dummy_test_secret';
                const explicitStart = await requestJson(baseUrl, '/auth/discord', { headers: { host: 'evil.attacker.test' } });
                assert.strictEqual(explicitStart.status, 302);
                const authUrlObj = new URL(explicitStart.headers.location);
                assert.strictEqual(authUrlObj.searchParams.get('redirect_uri'), 'https://swarika.example.com/auth/callback');

                const explicitCookie = (explicitStart.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ');
                const explicitState = explicitCookie.match(/oauth_state=([^;]+)/)[1];

                let capturedTokenRedirectUri = null;
                const origGet = axios.get;
                axios.post = async (_url, body) => {
                    capturedTokenRedirectUri = new URLSearchParams(body).get('redirect_uri');
                    return { data: { access_token: 'mock_token' } };
                };
                axios.get = async (url) => {
                    if (url.endsWith('/users/@me')) return { data: { id: REGULAR_USER_ID, username: 'Member', global_name: 'Member' } };
                    return { data: [] };
                };
                try {
                    const cbRes = await requestJson(baseUrl, `/auth/callback?code=ok&state=${explicitState}`, {
                        cookie: explicitCookie,
                        headers: { host: 'evil.attacker.test' }
                    });
                    assert.strictEqual(cbRes.status, 302);
                    assert.strictEqual(cbRes.headers.location, '/dashboard');
                    assert.strictEqual(capturedTokenRedirectUri, 'https://swarika.example.com/auth/callback');
                    assert.strictEqual(capturedTokenRedirectUri, authUrlObj.searchParams.get('redirect_uri'));
                } finally {
                    axios.post = origPost;
                    axios.get = origGet;
                }

                // 2) Local dev fallback uses localhost:<port>/auth/callback and ignores arbitrary Host header
                delete process.env.DISCORD_REDIRECT_URI;
                process.env.NODE_ENV = 'development';
                const devStart = await requestJson(baseUrl, '/auth/discord', { headers: { host: 'evil.attacker.test' } });
                assert.strictEqual(devStart.status, 302);
                const devAuthUrl = new URL(devStart.headers.location);
                assert.strictEqual(devAuthUrl.searchParams.get('redirect_uri'), `http://localhost:${port}/auth/callback`);

                // 3) Production without DISCORD_REDIRECT_URI fails safely to /login?error=oauth_not_configured
                process.env.NODE_ENV = 'production';
                const prodStart = await requestJson(baseUrl, '/auth/discord');
                assert.strictEqual(prodStart.status, 302);
                assert.strictEqual(prodStart.headers.location, '/login?error=oauth_not_configured');
            } finally {
                if (prevRedirectUriEnv === undefined) delete process.env.DISCORD_REDIRECT_URI;
                else process.env.DISCORD_REDIRECT_URI = prevRedirectUriEnv;
                if (prevNodeEnvOauth === undefined) delete process.env.NODE_ENV;
                else process.env.NODE_ENV = prevNodeEnvOauth;
                if (prevSecret === undefined) delete process.env.CLIENT_SECRET;
                else process.env.CLIENT_SECRET = prevSecret;
            }
        } finally {
            if (prevLegacyEnv === undefined) delete process.env.USE_LEGACY_WEB;
            else process.env.USE_LEGACY_WEB = prevLegacyEnv;
        }

        // WebServer.stop() closes active SSE streams, resets counters, and is idempotent
        const sStop = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        assert.strictEqual(webServer.sseConnections.size, 1);
        await webServer.stop();
        await delay(50);
        assert.strictEqual(webServer.sseConnections.size, 0);
        assert.strictEqual(webServer.sseConnectionsByUser.size, 0);
        assert.strictEqual(sStop.isEnded(), true);
        await webServer.stop(); // Safe to call twice

        console.log('✅ All Phase 2 Security, Role Invalidation, DB Compatibility & SSE Lifecycle Tests Passed!');
    } finally {
        webServer.maxSseConnections = origMaxSse;
        await webServer.stop();
        // Cancel any pending debounced timers and restore disk files cleanly
        if (guildSettingsManager._saveTimer) {
            clearTimeout(guildSettingsManager._saveTimer);
            guildSettingsManager._saveTimer = null;
        }
        if (djManager._saveTimer) {
            clearTimeout(djManager._saveTimer);
            djManager._saveTimer = null;
        }
        if (hadTestGuildSettings) guildSettingsManager.cache.set(TEST_GUILD_ID, prevTestGuildSettings);
        else guildSettingsManager.cache.delete(TEST_GUILD_ID);
        guildSettingsManager.cache.delete(LEGACY_GUILD_ID);
        djManager.cache.delete(TEST_GUILD_ID);

        if (settingsDiskBefore !== null) fs.writeFileSync(guildSettingsManager.filePath, settingsDiskBefore, 'utf8');
        if (djDiskBefore !== null) fs.writeFileSync(djManager.filePath, djDiskBefore, 'utf8');

        delete db.data.users[OWNER_ID];
        delete db.data.users[REGULAR_USER_ID];
        delete db.data.users[MANAGER_USER_ID];
        delete db.data.users[STAFF_USER_ID];
        access.removeStaff(STAFF_USER_ID);
    }
}

run().then(() => {
    process.exit(0);
}).catch(err => {
    console.error('❌ Test failed:', err);
    process.exit(1);
});
