/**
 * STEP 8J Verification Suite — Global No-Prefix Grants & Extra Team Commands
 */

require('dotenv').config();
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { MessageFlags, Collection } = require('discord.js');

const access = require('../utils/access');
const botState = require('../utils/botState');
const npGrants = require('../utils/npGrants');
const PremiumManager = require('../src/PremiumManager');
const prefixHandler = require('../prefix/handler');
const { TEAM_COMMANDS, TEAM_COMMAND_MAP, handleTeamCommandInteraction } = require('../handlers/teamCommands');
const CommandDebouncer = require('../src/utils/CommandDebouncer');

const OWNER_ID = Array.from(access.getOwnerIds())[0] || '999000000000000001';
if (!access.isOwner(OWNER_ID)) process.env.OWNER_IDS = OWNER_ID;

const ALLOWED_STAFF_ID = '999000000000000021';
const DENIED_STAFF_ID = '999000000000000022';
const REGULAR_ID = '999000000000000023';
const GUILD_1 = '888000000000000001';
const GUILD_2 = '888000000000000002';

const initialStaffSet = new Set(access.listStaff().map(s => s.userId));

function makeClient() {
    const guilds = new Collection();
    for (const [gid, name] of [[GUILD_1, 'Guild One'], [GUILD_2, 'Guild Two']]) {
        guilds.set(gid, {
            id: gid,
            name,
            memberCount: 25,
            ownerId: OWNER_ID,
            iconURL: () => null,
            channels: { cache: new Collection() },
            members: { cache: new Collection() },
            leave: async () => true
        });
    }
    const users = new Collection();
    for (const [id, tag] of [[OWNER_ID, 'Owner'], [ALLOWED_STAFF_ID, 'AllowedStaff'], [DENIED_STAFF_ID, 'DeniedStaff'], [REGULAR_ID, 'RegularUser']]) {
        users.set(id, { id, username: tag, tag, bot: false, createdTimestamp: 1700000000000, displayAvatarURL: () => null });
    }
    return {
        user: {
            id: '777000000000000001',
            tag: 'Swarika#0000',
            displayAvatarURL: () => null,
            setAvatar: async () => true,
            setUsername: async () => true,
            setBanner: async () => true
        },
        ws: { ping: 18 },
        uptime: 90000,
        guilds: { cache: guilds, fetch: async (id) => guilds.get(id) || null },
        users: { cache: users, fetch: async (id) => users.get(id) || { id, username: id, tag: id, bot: false } },
        channels: { cache: new Collection(), fetch: async () => null },
        commands: new Collection(),
        players: new Map()
    };
}

async function runCmd(client, userId, content, guildId = GUILD_1) {
    CommandDebouncer.timestamps.clear();
    const replies = [];
    const notices = [];
    const guild = client.guilds.cache.get(guildId);
    const user = client.users.cache.get(userId) || { id: userId, username: userId, bot: false };
    const msg = {
        id: String(Math.random()),
        content,
        author: { ...user, bot: false },
        member: { id: userId, user, guild, permissions: { has: () => false } },
        guild,
        client,
        channel: {
            id: '666000000000000001',
            permissionsFor: () => ({ has: () => true }),
            send: async (p) => { notices.push(p); return { edit: async () => {} }; }
        },
        reply: async (p) => { replies.push(p); return { edit: async () => {} }; }
    };
    await prefixHandler.handleMessage(msg, client);
    return { replies, notices };
}

const textOf = (payload) => JSON.stringify(payload.components.map(c => (typeof c.toJSON === 'function' ? c.toJSON() : c)));

(async () => {
    const client = makeClient();
    const results = [];
    const check = async (cmd, role, mode, fn) => {
        try {
            await fn();
            results.push({ cmd, role, mode, status: 'PASS', note: '' });
        } catch (err) {
            results.push({ cmd, role, mode, status: 'FAIL', note: err.message });
        }
    };

    // Setup Allowed Staff (manager + np_manage + user_tools + bot_control) and Denied Staff (helper)
    if (access.isStaff(ALLOWED_STAFF_ID)) access.removeStaff(ALLOWED_STAFF_ID, OWNER_ID);
    if (access.isStaff(DENIED_STAFF_ID)) access.removeStaff(DENIED_STAFF_ID, OWNER_ID);
    access.addStaff(ALLOWED_STAFF_ID, OWNER_ID, 'manager');
    access.grantPermission(ALLOWED_STAFF_ID, 'np_manage', OWNER_ID, TEAM_COMMAND_MAP);
    access.grantPermission(ALLOWED_STAFF_ID, 'user_tools', OWNER_ID, TEAM_COMMAND_MAP);
    access.grantPermission(ALLOWED_STAFF_ID, 'bot_control', OWNER_ID, TEAM_COMMAND_MAP);
    access.grantPermission(ALLOWED_STAFF_ID, 'server_tools', OWNER_ID, TEAM_COMMAND_MAP);
    access.grantPermission(ALLOWED_STAFF_ID, 'player_tools', OWNER_ID, TEAM_COMMAND_MAP);
    access.addStaff(DENIED_STAFF_ID, OWNER_ID, 'helper');

    // 1. Global No-Prefix Grant across 2 servers
    await check('np', 'Owner', 'Grant 7d (.np add)', async () => {
        const { replies } = await runCmd(client, OWNER_ID, `.np add ${REGULAR_ID} 7d`);
        assert(textOf(replies[0]).includes('No-Prefix Granted'));
    });

    await check('np-grant', 'Regular', 'No-prefix public in Guild 1 & Guild 2', async () => {
        const g1 = await runCmd(client, REGULAR_ID, 'stats', GUILD_1);
        assert(g1.replies.length > 0 && textOf(g1.replies[0]).includes('System Statistics'));
        const g2 = await runCmd(client, REGULAR_ID, 'stats', GUILD_2);
        assert(g2.replies.length > 0 && textOf(g2.replies[0]).includes('System Statistics'));
    });

    await check('np-grant', 'Regular', 'No-prefix blocked for team commands', async () => {
        const t1 = await runCmd(client, REGULAR_ID, 'diag', GUILD_1);
        assert.strictEqual(t1.replies.length, 0);
        const t2 = await runCmd(client, REGULAR_ID, 'shelp', GUILD_2);
        assert.strictEqual(t2.replies.length, 0);
    });

    await check('np-grant', 'Regular', 'Self toggle (.noprefix off/on)', async () => {
        await runCmd(client, REGULAR_ID, '.noprefix off', GUILD_1);
        const blocked = await runCmd(client, REGULAR_ID, 'stats', GUILD_1);
        assert.strictEqual(blocked.replies.length, 0);
        await runCmd(client, REGULAR_ID, '.noprefix on', GUILD_1);
        const restored = await runCmd(client, REGULAR_ID, 'stats', GUILD_1);
        assert(restored.replies.length > 0);
    });

    await check('np-grant', 'Regular', 'Expiry & one-time notice', async () => {
        const rec = npGrants.grants.get(REGULAR_ID);
        rec.expiresAt = Date.now() - 1000;
        const blocked = await runCmd(client, REGULAR_ID, 'stats', GUILD_1);
        assert.strictEqual(blocked.replies.length, 0);
        const prefixed = await runCmd(client, REGULAR_ID, '.stats', GUILD_1);
        assert(prefixed.notices.some(n => textOf(n).includes('No-Prefix Expired')), 'Expected one-time expiry notice');
    });

    await check('np', 'Owner', 'Immediate revoke (.np remove)', async () => {
        await runCmd(client, OWNER_ID, `.np add ${REGULAR_ID} 7d`);
        const rem = await runCmd(client, OWNER_ID, `.np remove ${REGULAR_ID}`);
        assert(textOf(rem.replies[0]).includes('No-Prefix Revoked'));
        const after = await runCmd(client, REGULAR_ID, 'stats', GUILD_1);
        assert.strictEqual(after.replies.length, 0);
    });

    // 2. Test all STEP 8J commands across roles + bad input
    const cases = [
        ['userinfo', `.userinfo ${REGULAR_ID}`, 'User Info', 'user_tools'],
        ['badge', `.badge add ${REGULAR_ID} Supporter`, 'Badge Added', 'user_tools'],
        ['badge', `.badge list`, 'Profile Badges', 'user_tools'],
        ['resetdata', `.resetdata ${REGULAR_ID}`, 'Confirm User Data Reset', 'owner_only'],
        ['premium', `.premium stats`, 'Premium Statistics', 'premium_manage'],
        ['premium', `.premium code create 30d 2`, 'Redeem Code Created', 'premium_manage'],
        ['guild', `.guild premium ${GUILD_1} on`, 'Guild Premium Enabled', 'server_tools'],
        ['guildplayers', `.guildplayers ${GUILD_1}`, 'No Active Player', 'server_tools'],
        ['announce', `.announce Hello servers!`, 'Announcement Preview', 'owner_only'],
        ['nodes', `.nodes`, 'Lavalink Nodes', 'player_tools'],
        ['forcestopall', `.forcestopall`, 'Confirm Force-Stop All', 'owner_only'],
        ['setavatar', `.setavatar https://example.com/a.png`, 'Avatar Updated', 'owner_only'],
        ['setname', `.setname SwarikaTest`, 'Username Updated', 'owner_only'],
        ['setbanner', `.setbanner https://example.com/b.png`, 'Banner Updated', 'owner_only'],
        ['prefix', `.prefix default .`, 'Default Prefix Updated', 'bot_control'],
        ['toggle', `.toggle ping off Maintenance`, 'Command Disabled', 'bot_control'],
        ['cooldown', `.cooldown play 2`, 'Cooldown Updated', 'bot_control'],
        ['cmdlogs', `.cmdlogs`, 'Recent Command Logs', 'logs_view'],
        ['errors', `.errors 5`, 'Recent Errors', 'logs_view'],
        ['audit', `.audit`, 'Staff Audit Log', 'logs_view'],
        ['dbstats', `.dbstats`, 'Database Statistics', 'logs_view']
    ];

    for (const [cmd, input, expected, group] of cases) {
        await check(cmd, 'Owner', `Prefix (${input})`, async () => {
            const { replies } = await runCmd(client, OWNER_ID, input);
            assert(replies.length > 0 && textOf(replies[0]).includes(expected), `Expected "${expected}"`);
        });

        await check(cmd, 'Owner', `No-Prefix (${input.slice(1)})`, async () => {
            const { replies } = await runCmd(client, OWNER_ID, input.slice(1), GUILD_2);
            assert(replies.length > 0 && textOf(replies[0]).includes(expected), `Expected "${expected}"`);
        });

        if (group !== 'owner_only') {
            await check(cmd, 'AllowedStaff', `Prefix (${input})`, async () => {
                const { replies } = await runCmd(client, ALLOWED_STAFF_ID, input);
                assert(replies.length > 0 && !textOf(replies[0]).includes('Missing permission'));
            });
        }

        if (group !== 'logs_view') {
            await check(cmd, 'DeniedStaff', `Denied (${input})`, async () => {
                const { replies } = await runCmd(client, DENIED_STAFF_ID, input);
                assert(replies.length > 0 && (textOf(replies[0]).includes('Missing permission') || textOf(replies[0]).includes('Bot Owners') || textOf(replies[0]).includes('Owner only')));
            });
        }

        await check(cmd, 'Regular', `Denied (${input})`, async () => {
            const { replies } = await runCmd(client, REGULAR_ID, input);
            assert(replies.length > 0 && textOf(replies[0]).includes('No Permission'));
        });
    }

    // Verify .toggle disabled .ping for users, then re-enable
    await check('toggle-enforce', 'Regular', 'Disabled .ping returns temporarily disabled', async () => {
        const { replies } = await runCmd(client, REGULAR_ID, '.ping');
        assert(textOf(replies[0]).includes('Temporarily Disabled'));
        await runCmd(client, OWNER_ID, '.toggle ping on');
    });

    // Verify .error <id>
    await check('error', 'Owner', 'Lookup recorded error ID', async () => {
        const errId = botState.recordError('TestSuite', new Error('Simulated error'));
        const { replies } = await runCmd(client, OWNER_ID, `.error ${errId}`);
        assert(textOf(replies[0]).includes(errId));
    });

    // Verify .redeem <code>
    await check('redeem', 'Regular', 'Redeem valid code', async () => {
        const created = PremiumManager.createCode('30d', 1, OWNER_ID);
        const { replies } = await runCmd(client, REGULAR_ID, `.redeem ${created.code}`);
        assert(textOf(replies[0]).includes('Premium Code Redeemed'));
    });

    // Bad input checks
    for (const [cmd, bad] of [
        ['np', '.np add bad_id'],
        ['userinfo', '.userinfo bad_id'],
        ['badge', '.badge add'],
        ['guildplayers', '.guildplayers 123'],
        ['toggle', '.toggle'],
        ['cooldown', '.cooldown play -5'],
        ['error', '.error unknownid']
    ]) {
        await check(cmd, 'Owner', `Bad Input (${bad})`, async () => {
            const { replies } = await runCmd(client, OWNER_ID, bad);
            assert(replies.length > 0);
        });
    }

    // Persistence & security checks
    await check('security-no-eval', 'System', '.eval does not exist', async () => {
        assert(!TEAM_COMMAND_MAP.has('eval'), '.eval must not exist');
    });

    await check('slash-isolation', 'System', 'New team commands not in commands/', async () => {
        const files = fs.readdirSync(path.join(__dirname, '..', 'commands')).map(f => f.replace('.js', ''));
        for (const cmd of ['np', 'userinfo', 'badge', 'resetdata', 'announce', 'nodes', 'toggle', 'cmdlogs', 'errors', 'audit', 'dbstats', 'perms', 'staffpanel']) {
            assert(!files.includes(cmd), `${cmd} must not be a slash command`);
        }
    });

    await check('persistence', 'System', 'npGrants & botState persist across load()', async () => {
        npGrants.grant(REGULAR_ID, '7d', OWNER_ID);
        npGrants.load();
        assert(npGrants.getGrant(REGULAR_ID) !== null, 'Expected npGrant persisted');
        npGrants.revoke(REGULAR_ID);
        botState.load();
    });

    // Cleanup
    botState.removeBadge(REGULAR_ID, 'Supporter');
    PremiumManager.removePremium(GUILD_1, OWNER_ID);
    if (!initialStaffSet.has(ALLOWED_STAFF_ID)) access.removeStaff(ALLOWED_STAFF_ID, OWNER_ID);
    if (!initialStaffSet.has(DENIED_STAFF_ID)) access.removeStaff(DENIED_STAFF_ID, OWNER_ID);

    console.log('\n| Command | Role | Mode | Status | Note |');
    console.log('|---|---|---|---|---|');
    let failed = 0;
    for (const r of results) {
        if (r.status === 'FAIL') failed++;
        console.log(`| ${r.cmd} | ${r.role} | ${r.mode} | ${r.status} | ${r.note} |`);
    }
    console.log(`\nTotal: ${results.length} | Passed: ${results.length - failed} | Failed: ${failed}`);
    process.exit(failed > 0 ? 1 : 0);
})();
