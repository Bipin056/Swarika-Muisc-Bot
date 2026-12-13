/**
 * Phase 2 Security, Authorization, Backward Compatibility & SSE Regression Tests
 * Covers T004-T009 for Swarika Product Redesign.
 */

const assert = require('assert');
const http = require('http');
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
            const onData = (chunk) => {
                buffer += chunk.toString();
                if (buffer.includes('event: snapshot\n')) {
                    res.off('data', onData);
                    resolve({ status: res.statusCode, initialChunk: buffer, req, res });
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

    // Snapshot test keys for clean teardown
    const hadTestGuildSettings = guildSettingsManager.cache.has(TEST_GUILD_ID);
    const prevTestGuildSettings = guildSettingsManager.cache.get(TEST_GUILD_ID);

    let liveMemberPerms = new PermissionsBitField(PermissionsBitField.Flags.ManageGuild);
    let serverInstance = null;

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

        const mockClient = {
            isReady: () => true,
            ws: { ping: 24 },
            user: { tag: 'Swarika#0001' },
            shard: { count: 1 },
            guilds: { cache: new Map([[TEST_GUILD_ID, mockGuild]]) },
            players: new Map([[TEST_GUILD_ID, playerCustom]]),
            on: () => {}
        };
        webServer.setDiscordClient(mockClient);

        // Seed test users in PlatformDatabase & temporary staff grant
        db.data.users[OWNER_ID] = { id: OWNER_ID, username: 'Owner', globalName: 'Owner', guilds: [{ id: TEST_GUILD_ID, name: 'Test', owner: true, permissions: '8' }] };
        db.data.users[REGULAR_USER_ID] = { id: REGULAR_USER_ID, username: 'Member', globalName: 'Member', guilds: [{ id: TEST_GUILD_ID, name: 'Test', owner: false, permissions: '0' }] };
        db.data.users[MANAGER_USER_ID] = { id: MANAGER_USER_ID, username: 'Manager', globalName: 'Manager', guilds: [{ id: TEST_GUILD_ID, name: 'Test', owner: false, permissions: '32' }] };
        db.data.users[STAFF_USER_ID] = { id: STAFF_USER_ID, username: 'Staff', globalName: 'Staff', guilds: [] };
        access.addStaff(STAFF_USER_ID, OWNER_ID, 'helper');

        serverInstance = await webServer.start(0);
        const { port } = serverInstance.address();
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

        // Valid full settings save -> 200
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

        // SSE stream -> initial snapshot + 3-connection cap (4th returns 429)
        const s1 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        const s2 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        const s3 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        assert.strictEqual(s1.status, 200);
        assert.strictEqual(s1.initialChunk.includes('event: snapshot'), true);
        const s4 = await openSse(baseUrl, `/api/guilds/${TEST_GUILD_ID}/stream`, managerCookie);
        assert.strictEqual(s4.status, 429);
        s1.req.destroy();
        s2.req.destroy();
        s3.req.destroy();

        // Live permission revocation (stale OAuth bitfield still says 32, live Discord says 0) -> 403 immediately
        liveMemberPerms = new PermissionsBitField(0n);
        const revokedRes = await requestJson(baseUrl, `/api/guilds/${TEST_GUILD_ID}/settings`, {
            method: 'POST', cookie: managerCookie, body: { prefix: '$' }
        });
        assert.strictEqual(revokedRes.status, 403);

        // Staff vs Owner Isolation (A1)
        assert.strictEqual((await requestJson(baseUrl, '/api/staff/overview', { cookie: staffCookie })).status, 200);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/analytics', { cookie: staffCookie })).status, 403);
        assert.strictEqual((await requestJson(baseUrl, '/api/owner/telemetry', { cookie: staffCookie })).status, 403);

        // Bot Owner access -> 200 & zero leaked secrets
        const ownerAnalytics = await requestJson(baseUrl, '/api/owner/analytics', { cookie: ownerCookie });
        const ownerTelemetry = await requestJson(baseUrl, '/api/owner/telemetry', { cookie: ownerCookie });
        assert.strictEqual(ownerAnalytics.status, 200);
        assert.strictEqual(ownerTelemetry.status, 200);
        assert.strictEqual(ownerTelemetry.json.bot.guildsCount, 1);
        assert.strictEqual(ownerTelemetry.body.includes(process.env.SESSION_SECRET), false);

        // POST /auth/logout clears session
        const logoutRes = await requestJson(baseUrl, '/auth/logout', { method: 'POST', cookie: ownerCookie });
        assert.strictEqual(logoutRes.status, 200);
        assert.strictEqual(logoutRes.json.success, true);

        console.log('✅ All Phase 2 Security, DB Compatibility & SSE Tests Passed!');
    } finally {
        if (serverInstance) {
            await new Promise(resolve => serverInstance.close(resolve));
        }
        // Clean up in-memory test artifacts
        if (hadTestGuildSettings) guildSettingsManager.cache.set(TEST_GUILD_ID, prevTestGuildSettings);
        else guildSettingsManager.cache.delete(TEST_GUILD_ID);
        guildSettingsManager.cache.delete(LEGACY_GUILD_ID);
        djManager.cache.delete(TEST_GUILD_ID);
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
