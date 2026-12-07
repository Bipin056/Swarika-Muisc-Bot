/**
 * STEP 8H Verification Suite
 * Tests every Staff/Owner command (prefix, no-prefix, Owner, Staff, Regular, Bad Input),
 * Components V2 compliance, 30s confirmation buttons, pagination, maintenance & blacklist.
 */

require('dotenv').config();
const assert = require('assert');
const { MessageFlags, Collection } = require('discord.js');

const access = require('../utils/access');
const botState = require('../utils/botState');
const prefixHandler = require('../prefix/handler');
const { TEAM_COMMANDS, TEAM_COMMAND_MAP, handleTeamCommandInteraction } = require('../handlers/teamCommands');
const PremiumManager = require('../src/PremiumManager');
const LavalinkManager = require('../src/LavalinkManager');
const CommandDebouncer = require('../src/utils/CommandDebouncer');

// Ensure at least one owner ID for test environment
const OWNER_ID = Array.from(access.getOwnerIds())[0] || '999000000000000001';
if (!access.isOwner(OWNER_ID)) {
    process.env.OWNER_IDS = OWNER_ID;
}
const STAFF_ID = '999000000000000002';
const REGULAR_ID = '999000000000000003';
const TARGET_USER_ID = '999000000000000004';
const GUILD_ID = '888000000000000001';

// Save initial state to restore after tests
const initialMaint = botState.isMaintenanceMode();
const initialActivity = botState.getActivity();
const initialStaffSet = new Set(access.listStaff().map(s => s.userId));

function makeMockClient() {
    const guilds = new Collection();
    for (let i = 1; i <= 12; i++) {
        const gid = i === 1 ? GUILD_ID : `8880000000000000${String(i).padStart(2, '0')}`;
        guilds.set(gid, {
            id: gid,
            name: `Test Guild ${i}`,
            memberCount: 50 + i,
            ownerId: OWNER_ID,
            iconURL: () => null,
            channels: { cache: new Collection() },
            members: { me: { permissionsIn: () => ({ has: () => true }) } },
            leave: async () => true
        });
    }

    const users = new Collection();
    const makeUser = (id, tag, bot = false) => ({
        id,
        username: tag,
        tag,
        bot,
        displayAvatarURL: () => null,
        toString: () => `<@${id}>`
    });
    users.set(OWNER_ID, makeUser(OWNER_ID, 'OwnerUser#0001'));
    users.set(STAFF_ID, makeUser(STAFF_ID, 'StaffUser#0002'));
    users.set(REGULAR_ID, makeUser(REGULAR_ID, 'RegularUser#0003'));
    users.set(TARGET_USER_ID, makeUser(TARGET_USER_ID, 'TargetUser#0004'));

    const commands = new Collection();
    commands.set('ping', { data: { name: 'ping' } });
    commands.set('stats', { data: { name: 'stats' } });
    commands.set('play', { data: { name: 'play' } });

    return {
        user: {
            id: '777000000000000001',
            tag: 'Swarika#0000',
            displayAvatarURL: () => null,
            setActivity: () => {}
        },
        ws: { ping: 24 },
        uptime: 123456,
        guilds: {
            cache: guilds,
            fetch: async (id) => guilds.get(id) || null
        },
        users: {
            cache: users,
            fetch: async (id) => users.get(id) || makeUser(id, `Fetched_${id}`)
        },
        channels: {
            cache: new Collection(),
            fetch: async () => null
        },
        application: {
            emojis: {
                fetch: async () => new Collection()
            }
        },
        commands,
        players: new Map(),
        destroy: () => {}
    };
}

function makeMessage(client, userId, content, guildId = GUILD_ID) {
    const replies = [];
    const guild = client.guilds.cache.get(guildId);
    const user = client.users.cache.get(userId) || { id: userId, tag: `User_${userId}`, bot: false };
    const member = {
        id: userId,
        user,
        guild,
        permissions: { has: () => false }
    };
    return {
        id: String(Date.now() + Math.random()),
        content,
        author: { ...user, bot: false },
        member,
        guild,
        client,
        channel: {
            id: '666000000000000001',
            permissionsFor: () => ({ has: () => true }),
            send: async (payload) => { replies.push(payload); return { id: 'msg1', edit: async () => {} }; }
        },
        reply: async (payload) => {
            replies.push(payload);
            return { id: 'reply1', edit: async () => {} };
        },
        _replies: replies
    };
}

function assertValidV2(payload, label) {
    assert(payload && typeof payload === 'object', `${label}: expected reply payload object`);
    const hasV2Flag = (payload.flags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2;
    assert(hasV2Flag, `${label}: missing MessageFlags.IsComponentsV2`);
    assert(Array.isArray(payload.components) && payload.components.length > 0, `${label}: missing components`);
    assert(!payload.embeds || payload.embeds.length === 0, `${label}: must not include embeds with IsComponentsV2`);
    assert(payload.content === undefined, `${label}: must not include content with IsComponentsV2`);
}

function extractText(payload) {
    return JSON.stringify(payload.components.map(c => (typeof c.toJSON === 'function' ? c.toJSON() : c)));
}

async function runCmd(client, userId, content, guildId = GUILD_ID) {
    // Clear debouncer between test invocations so rapid tests aren't throttled
    CommandDebouncer.timestamps.clear();
    const msg = makeMessage(client, userId, content, guildId);
    await prefixHandler.handleMessage(msg, client);
    return msg._replies;
}

(async () => {
    const client = makeMockClient();

    // Stub LavalinkManager.restartNode to avoid real network sockets in unit test
    const origRestartNode = LavalinkManager.restartNode;
    LavalinkManager.restartNode = async () => ({ ok: true, state: 'CONNECTED' });

    // Ensure STAFF_ID is staff
    if (!access.isStaff(STAFF_ID)) {
        access.addStaff(STAFF_ID, OWNER_ID);
    }

    const results = [];
    async function check(name, role, mode, fn) {
        try {
            await fn();
            results.push({ name, role, mode, status: 'PASS', note: '' });
        } catch (err) {
            results.push({ name, role, mode, status: 'FAIL', note: err.message });
        }
    }

    // 1. Verify TEAM_COMMANDS count & slash:false invariant
    console.log(`Testing ${TEAM_COMMANDS.length} team commands + shelp/stats/ping...`);
    assert(TEAM_COMMANDS.length >= 16, 'Expected at least 16 team commands');

    // Test every team command
    const ownerCases = [
        ['staff', `.staff add ${TARGET_USER_ID}`, 'Added'],
        ['staff', `.staff list`, 'Staff'],
        ['staff', `.staff remove ${TARGET_USER_ID}`, 'Removed'],
        ['noprefix', `.noprefix`, 'No-Prefix'],
        ['noprefix', `.noprefix off`, 'Disabled'],
        ['noprefix', `.noprefix on`, 'Enabled'],
        ['premium', `.premium add ${GUILD_ID} 30d`, 'Confirm'],
        ['premium', `.premium status ${GUILD_ID}`, 'Premium'],
        ['premium', `.premium list`, 'Active Premium'],
        ['premium', `.premium remove ${GUILD_ID}`, 'Revoked'],
        ['blacklist', `.blacklist add ${TARGET_USER_ID} spam`, 'Confirm'],
        ['blacklist', `.blacklist list`, 'Blacklist'],
        ['blacklist', `.blacklist remove ${TARGET_USER_ID}`, 'Blacklisted'],
        ['guilds', `.guilds list`, 'Servers'],
        ['guild', `.guild info ${GUILD_ID}`, 'Guild Info'],
        ['leaveguild', `.leaveguild ${GUILD_ID}`, 'Confirm'],
        ['musicstatus', `.musicstatus`, 'Music'],
        ['forcestop', `.forcestop all`, 'Confirm'],
        ['restartnode', `.restartnode`, 'Reconnecting'],
        ['reloadcommands', `.reloadcommands`, 'Reload'],
        ['reloademojis', `.reloademojis`, 'Emoji'],
        ['setstatus', `.setstatus listening Testing`, 'Status Updated'],
        ['maintenance', `.maintenance on`, 'Maintenance'],
        ['maintenance', `.maintenance off`, 'Maintenance'],
        ['owner', `.owner backup`, 'Backup'],
        ['diag', `.diag`, 'Diagnostics'],
        ['shelp', `.shelp`, 'Staff'],
        ['stats', `.stats`, 'System Statistics'],
        ['ping', `.ping`, 'Pong']
    ];

    for (const [cmd, input, expectedSub] of ownerCases) {
        await check(cmd, 'Owner', `Prefix (${input})`, async () => {
            const replies = await runCmd(client, OWNER_ID, input);
            assert(replies.length > 0, `No reply for ${input}`);
            assertValidV2(replies[0], input);
            const txt = extractText(replies[0]);
            assert(txt.toLowerCase().includes(expectedSub.toLowerCase()), `Expected "${expectedSub}" in ${txt.slice(0, 200)}`);
        });
    }

    // No-Prefix for Owner & Staff (use guild 2 so ping 3s per-guild cooldown doesn't throttle)
    const GUILD_ID_2 = '888000000000000002';
    for (const cmd of ['guilds list', 'musicstatus', 'diag', 'shelp', 'stats', 'ping']) {
        await check(cmd.split(' ')[0], 'Owner', `No-Prefix (${cmd})`, async () => {
            const replies = await runCmd(client, OWNER_ID, cmd, GUILD_ID_2);
            assert(replies.length > 0, `No reply for no-prefix "${cmd}"`);
            assertValidV2(replies[0], `noprefix:${cmd}`);
        });
        await check(cmd.split(' ')[0], 'Staff', `No-Prefix (${cmd})`, async () => {
            const replies = await runCmd(client, STAFF_ID, cmd, GUILD_ID_2);
            assert(replies.length > 0, `No reply for staff no-prefix "${cmd}"`);
            assertValidV2(replies[0], `staff-noprefix:${cmd}`);
        });
    }

    // Staff permission boundaries: allowed staff cmds vs owner-only denied
    await check('staff', 'Staff', 'Owner-only denied (.staff add)', async () => {
        const replies = await runCmd(client, STAFF_ID, `.staff add ${TARGET_USER_ID}`);
        assert(replies.length > 0, 'Expected No Permission reply');
        assertValidV2(replies[0], 'staff add by staff');
        assert(extractText(replies[0]).toLowerCase().includes('no permission'), 'Expected No Permission');
    });

    await check('owner', 'Staff', 'Owner-only denied (.owner backup)', async () => {
        const replies = await runCmd(client, STAFF_ID, `.owner backup`);
        assert(replies.length > 0, 'Expected No Permission reply');
        assertValidV2(replies[0], 'owner backup by staff');
        assert(extractText(replies[0]).toLowerCase().includes('no permission'), 'Expected No Permission');
    });

    // Regular user denied on all team commands + no-prefix ignored
    for (const cmd of TEAM_COMMANDS) {
        const invokeStr = cmd.name === 'np' ? '.np list' : `.${cmd.name}`;
        await check(cmd.name, 'Regular', `Denied (${invokeStr})`, async () => {
            const replies = await runCmd(client, REGULAR_ID, invokeStr);
            assert(replies.length > 0, `Expected No Permission reply for ${invokeStr}`);
            assertValidV2(replies[0], `regular:${invokeStr}`);
            assert(extractText(replies[0]).toLowerCase().includes('no permission'), `Expected No Permission for ${invokeStr}`);
        });
    }
    await check('shelp', 'Regular', 'Denied (.shelp)', async () => {
        const replies = await runCmd(client, REGULAR_ID, `.shelp`);
        assert(replies.length > 0, 'Expected No Permission reply for .shelp');
        assertValidV2(replies[0], 'regular:.shelp');
        assert(extractText(replies[0]).toLowerCase().includes('no permission'), 'Expected No Permission for .shelp');
    });
    await check('diag', 'Regular', 'No-Prefix ignored (diag)', async () => {
        const replies = await runCmd(client, REGULAR_ID, `diag`);
        assert.strictEqual(replies.length, 0, 'Regular user no-prefix must be ignored');
    });
    await check('ping', 'Regular', 'Allowed (.ping)', async () => {
        const replies = await runCmd(client, REGULAR_ID, `.ping`);
        assert(replies.length > 0, 'Regular user .ping should work');
        assertValidV2(replies[0], 'regular:.ping');
    });

    // Bad input handling (must return usage/error V2 container without crashing)
    const badInputs = [
        ['staff', `.staff add notanid`],
        ['premium', `.premium add`],
        ['premium', `.premium add ${GUILD_ID} bad_dur`],
        ['blacklist', `.blacklist add bad_id`],
        ['guild', `.guild info 123`],
        ['leaveguild', `.leaveguild 123456789012345678`],
        ['forcestop', `.forcestop`],
        ['setstatus', `.setstatus`],
        ['maintenance', `.maintenance maybe`],
        ['owner', `.owner invalidaction`]
    ];
    for (const [cmd, input] of badInputs) {
        await check(cmd, 'Owner', `Bad Input (${input})`, async () => {
            const replies = await runCmd(client, OWNER_ID, input);
            assert(replies.length > 0, `Expected usage/error reply for "${input}"`);
            assertValidV2(replies[0], `bad:${input}`);
        });
    }

    // Confirmation button & Pagination button tests
    await check('confirm-button', 'Owner', 'Requester-lock & Confirm', async () => {
        const replies = await runCmd(client, OWNER_ID, `.leaveguild ${GUILD_ID}`);
        const json = extractText(replies[0]);
        const match = json.match(/team_confirm:[^"]+/);
        assert(match, 'Expected team_confirm:<token> button customId');
        const customId = match[0];

        // Another user clicking must be denied (ephemeral)
        let otherResp = null;
        await handleTeamCommandInteraction({
            customId,
            user: { id: STAFF_ID },
            guild: client.guilds.cache.get(GUILD_ID),
            client,
            reply: async (p) => { otherResp = p; },
            update: async () => {}
        }, client);
        assert(otherResp && extractText(otherResp).toLowerCase().includes('cannot confirm'), 'Expected requester lock');

        // Requester clicking must succeed
        let ownerResp = null;
        await handleTeamCommandInteraction({
            customId,
            user: { id: OWNER_ID },
            guild: client.guilds.cache.get(GUILD_ID),
            client,
            reply: async () => {},
            update: async (p) => { ownerResp = p; }
        }, client);
        assert(ownerResp, 'Expected update payload on confirm');
        assertValidV2(ownerResp, 'confirm-update');
    });

    await check('pagination', 'Owner', 'Page 2 (team_page:guilds:2)', async () => {
        let pageResp = null;
        await handleTeamCommandInteraction({
            customId: `team_page:guilds:2:${OWNER_ID}`,
            user: { id: OWNER_ID },
            guild: client.guilds.cache.get(GUILD_ID),
            client,
            reply: async () => {},
            update: async (p) => { pageResp = p; }
        }, client);
        assert(pageResp, 'Expected page 2 update');
        assertValidV2(pageResp, 'page-2');
        const pageTxt = extractText(pageResp);
        assert(pageTxt.includes('2/2'), `Expected 2/2 in ${pageTxt.slice(0, 200)}`);
    });

    // Maintenance & Blacklist enforcement
    await check('maintenance-gate', 'Regular', 'Blocked when maintenance ON', async () => {
        botState.setMaintenanceMode(true, OWNER_ID);
        const replies = await runCmd(client, REGULAR_ID, `.ping`);
        assert(replies.length > 0, 'Expected maintenance notice');
        assert(extractText(replies[0]).toLowerCase().includes('maintenance'), 'Expected maintenance message');
        botState.setMaintenanceMode(false, OWNER_ID);
    });

    await check('blacklist-gate', 'Regular', 'Ignored when blacklisted', async () => {
        botState.addBlacklist('user', REGULAR_ID, 'test', OWNER_ID);
        const replies = await runCmd(client, REGULAR_ID, `.ping`);
        assert.strictEqual(replies.length, 0, 'Blacklisted user must be ignored');
        botState.removeBlacklist(REGULAR_ID);
    });

    // Restore state
    LavalinkManager.restartNode = origRestartNode;
    botState.setMaintenanceMode(initialMaint, OWNER_ID);
    if (initialActivity) botState.setActivity(initialActivity.name, initialActivity.type);
    if (!initialStaffSet.has(STAFF_ID) && access.isStaff(STAFF_ID)) {
        access.removeStaff(STAFF_ID, OWNER_ID);
    }

    // Print report table
    console.log('\n| Command | Role | Mode | Status | Note |');
    console.log('|---|---|---|---|---|');
    let failed = 0;
    for (const r of results) {
        if (r.status === 'FAIL') failed++;
        console.log(`| ${r.name} | ${r.role} | ${r.mode} | ${r.status} | ${r.note} |`);
    }
    console.log(`\nTotal: ${results.length} | Passed: ${results.length - failed} | Failed: ${failed}`);
    process.exit(failed > 0 ? 1 : 0);
})();
