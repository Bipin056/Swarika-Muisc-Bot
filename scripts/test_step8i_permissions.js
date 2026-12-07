/**
 * STEP 8I Verification Suite — Per-Staff Granular Permissions
 * Tests Owner, Helper, Manager, immediate revoke, owner-only lock,
 * Missing permission: {group} message, .shelp filtering, .staffpanel,
 * persistence across reload, and .diag permission checks.
 */

require('dotenv').config();
const assert = require('assert');
const { MessageFlags, Collection } = require('discord.js');

const access = require('../utils/access');
const prefixHandler = require('../prefix/handler');
const { TEAM_COMMANDS, handleTeamCommandInteraction } = require('../handlers/teamCommands');
const CommandDebouncer = require('../src/utils/CommandDebouncer');

const OWNER_ID = Array.from(access.getOwnerIds())[0] || '999000000000000001';
if (!access.isOwner(OWNER_ID)) process.env.OWNER_IDS = OWNER_ID;

const HELPER_ID = '999000000000000011';
const MANAGER_ID = '999000000000000012';
const REGULAR_ID = '999000000000000013';
const GUILD_ID = '888000000000000001';

const initialStaffSet = new Set(access.listStaff().map(s => s.userId));

function makeClient() {
    const guilds = new Collection();
    guilds.set(GUILD_ID, {
        id: GUILD_ID,
        name: 'Perms Test Guild',
        memberCount: 42,
        ownerId: OWNER_ID,
        iconURL: () => null,
        channels: { cache: new Collection() },
        leave: async () => true
    });
    const users = new Collection();
    for (const [id, tag] of [[OWNER_ID, 'Owner'], [HELPER_ID, 'Helper'], [MANAGER_ID, 'Manager'], [REGULAR_ID, 'Regular']]) {
        users.set(id, { id, username: tag, tag, bot: false, displayAvatarURL: () => null });
    }
    return {
        user: { id: '777000000000000001', tag: 'Swarika#0000', displayAvatarURL: () => null },
        ws: { ping: 20 },
        uptime: 60000,
        guilds: { cache: guilds, fetch: async (id) => guilds.get(id) || null },
        users: { cache: users, fetch: async (id) => users.get(id) || { id, username: id, tag: id, bot: false } },
        channels: { cache: new Collection(), fetch: async () => null },
        commands: new Collection(),
        players: new Map()
    };
}

async function runCmd(client, userId, content) {
    CommandDebouncer.timestamps.clear();
    const replies = [];
    const guild = client.guilds.cache.get(GUILD_ID);
    const user = client.users.cache.get(userId) || { id: userId, username: userId, bot: false };
    const msg = {
        id: String(Math.random()),
        content,
        author: { ...user, bot: false },
        member: { id: userId, user, guild, permissions: { has: () => false } },
        guild,
        client,
        channel: { permissionsFor: () => ({ has: () => true }) },
        reply: async (p) => { replies.push(p); return { edit: async () => {} }; }
    };
    await prefixHandler.handleMessage(msg, client);
    return replies;
}

const textOf = (payload) => JSON.stringify(payload.components.map(c => (typeof c.toJSON === 'function' ? c.toJSON() : c)));

(async () => {
    const client = makeClient();
    const results = [];
    const check = async (label, fn) => {
        try {
            await fn();
            results.push({ label, status: 'PASS', note: '' });
        } catch (err) {
            results.push({ label, status: 'FAIL', note: err.message });
        }
    };

    // Clean start if leftover
    if (access.isStaff(HELPER_ID)) access.removeStaff(HELPER_ID, OWNER_ID);
    if (access.isStaff(MANAGER_ID)) access.removeStaff(MANAGER_ID, OWNER_ID);

    // 1. Add Helper (default preset) & Manager (manager preset) via .staff add
    await check('Add Helper (.staff add default preset)', async () => {
        const r = await runCmd(client, OWNER_ID, `.staff add ${HELPER_ID}`);
        assert(textOf(r[0]).includes('preset `helper`'), 'Expected helper preset');
    });

    await check('Add Manager (.staff add manager)', async () => {
        const r = await runCmd(client, OWNER_ID, `.staff add ${MANAGER_ID} manager`);
        assert(textOf(r[0]).includes('preset `manager`'), 'Expected manager preset');
    });

    // 2. Owner can run everything including .perms list and .diag
    await check('Owner runs .perms list & .diag', async () => {
        const r1 = await runCmd(client, OWNER_ID, '.perms list');
        assert(textOf(r1[0]).includes('Team Command Permissions Registry'));
        const r2 = await runCmd(client, OWNER_ID, '.diag');
        const txt = textOf(r2[0]);
        assert(txt.includes('canUse engine') && txt.includes('PASS'));
    });

    // 3. Helper allowed: musicstatus, ytstatus, staff list (prefix & no-prefix); denied: blacklist, premium, leaveguild, owner, perms
    await check('Helper allowed: musicstatus & ytstatus (prefix + no-prefix)', async () => {
        const r1 = await runCmd(client, HELPER_ID, '.musicstatus');
        assert(!textOf(r1[0]).includes('Missing permission'));
        const r2 = await runCmd(client, HELPER_ID, 'ytstatus');
        assert(textOf(r2[0]).includes('YouTube Playback Status'));
        const r3 = await runCmd(client, HELPER_ID, '.staff list');
        assert(textOf(r3[0]).includes('Bot Staff Directory'));
    });

    await check('Helper denied: .blacklist list shows Missing permission: blacklist_manage', async () => {
        const r = await runCmd(client, HELPER_ID, '.blacklist list');
        assert(textOf(r[0]).includes('Missing permission: `blacklist_manage`'), `Got: ${textOf(r[0])}`);
    });

    await check('Helper denied: no-prefix premium list shows Missing permission: premium_manage', async () => {
        const r = await runCmd(client, HELPER_ID, 'premium list');
        assert(textOf(r[0]).includes('Missing permission: `premium_manage`'));
    });

    await check('Helper denied: .perms grant (cannot change own permissions)', async () => {
        const r = await runCmd(client, HELPER_ID, `.perms grant ${HELPER_ID} bot_control`);
        assert(textOf(r[0]).includes('Bot Owners'));
    });

    // 4. Manager allowed: premium list, guilds list, guild info, blacklist list, forcestop; denied: leaveguild (explicitly denied in manager preset)
    await check('Manager allowed: premium list, guilds list, guild info (prefix & no-prefix)', async () => {
        const r1 = await runCmd(client, MANAGER_ID, '.premium list');
        assert(textOf(r1[0]).includes('Active Premium'));
        const r2 = await runCmd(client, MANAGER_ID, 'guilds list');
        assert(textOf(r2[0]).includes('Connected Servers'));
        const r3 = await runCmd(client, MANAGER_ID, `.guild info ${GUILD_ID}`);
        assert(textOf(r3[0]).includes('Guild Info'));
    });

    await check('Manager denied: .leaveguild shows Missing permission: server_tools', async () => {
        const r = await runCmd(client, MANAGER_ID, `.leaveguild ${GUILD_ID}`);
        assert(textOf(r[0]).includes('Missing permission: `server_tools`'));
    });

    // 5. Granting owner_only command is blocked
    await check('Owner cannot grant owner_only commands to staff', async () => {
        const r = await runCmd(client, OWNER_ID, `.perms grant ${HELPER_ID} owner`);
        assert(textOf(r[0]).includes('Owner-Only'));
    });

    // 6. Immediate revoke takes effect right away
    await check('Immediate revoke: revoke ytstatus from Helper -> denied immediately', async () => {
        const rev = await runCmd(client, OWNER_ID, `.perms revoke ${HELPER_ID} ytstatus`);
        assert(textOf(rev[0]).includes('Permission Revoked'));
        const after = await runCmd(client, HELPER_ID, '.ytstatus');
        assert(textOf(after[0]).includes('Missing permission: `logs_view`'));
    });

    // 7. .shelp filters modules/commands per user
    await check('.shelp hides denied modules from Helper and shows all to Owner', async () => {
        const rHelper = await runCmd(client, HELPER_ID, '.shelp');
        const hTxt = textOf(rHelper[0]);
        assert(!hTxt.includes('Blacklist') && !hTxt.includes('Premium Manager') && !hTxt.includes('Owner Only'), 'Helper shelp should hide denied modules');
        const rOwner = await runCmd(client, OWNER_ID, '.shelp');
        const oTxt = textOf(rOwner[0]);
        assert(oTxt.includes('Owner Only') && oTxt.includes('Blacklist') && oTxt.includes('Premium Manager'));
    });

    // 8. .staffpanel select + Save + owner-lock
    await check('.staffpanel select + Save updates Helper groups', async () => {
        const rPanel = await runCmd(client, OWNER_ID, `.staffpanel ${HELPER_ID}`);
        assert(textOf(rPanel[0]).includes('Staff Permission Panel'));

        // Helper clicking Save must be rejected
        let denied = null;
        await handleTeamCommandInteraction({
            customId: `staffpanel:save:${OWNER_ID}:${HELPER_ID}`,
            user: { id: HELPER_ID },
            guild: client.guilds.cache.get(GUILD_ID),
            client,
            reply: async (p) => { denied = p; },
            update: async () => {}
        }, client);
        assert(denied && textOf(denied).includes('Bot Owners'));

        // Owner selects logs_view and saves
        await handleTeamCommandInteraction({
            customId: `staffpanel:select:${OWNER_ID}:${HELPER_ID}`,
            user: { id: OWNER_ID },
            values: ['staff_view', 'logs_view'],
            guild: client.guilds.cache.get(GUILD_ID),
            client,
            reply: async () => {},
            update: async () => {}
        }, client);
        let saved = null;
        await handleTeamCommandInteraction({
            customId: `staffpanel:save:${OWNER_ID}:${HELPER_ID}`,
            user: { id: OWNER_ID },
            guild: client.guilds.cache.get(GUILD_ID),
            client,
            reply: async () => {},
            update: async (p) => { saved = p; }
        }, client);
        assert(saved && textOf(saved).includes('Permissions Saved'));
        assert(access.canUse(HELPER_ID, 'ytstatus') === true, 'Helper should now have logs_view');
    });

    // 9. Persistence across reload (simulate restart via access.load())
    await check('Permissions persist after restart (access.load())', async () => {
        access.load();
        assert(access.canUse(HELPER_ID, 'ytstatus') === true, 'Expected persisted logs_view for Helper');
        assert(access.canUse(MANAGER_ID, 'premium') === true, 'Expected persisted manager preset');
        assert(access.canUse(MANAGER_ID, 'leaveguild') === false, 'Expected persisted leaveguild deny');
    });

    // 10. Removing staff deletes all grants; re-adding starts from preset
    await check('Removing staff clears grants; re-adding starts fresh from preset', async () => {
        await runCmd(client, OWNER_ID, `.staff remove ${HELPER_ID}`);
        assert(access.canUse(HELPER_ID, 'ytstatus') === false, 'Removed staff must lose all access');
        await runCmd(client, OWNER_ID, `.staff add ${HELPER_ID}`);
        const perms = access.getStaffPermissions(HELPER_ID);
        assert.strictEqual(perms.preset, 'helper');
    });

    // Cleanup test staff
    if (!initialStaffSet.has(HELPER_ID) && access.isStaff(HELPER_ID)) access.removeStaff(HELPER_ID, OWNER_ID);
    if (!initialStaffSet.has(MANAGER_ID) && access.isStaff(MANAGER_ID)) access.removeStaff(MANAGER_ID, OWNER_ID);

    console.log('\n=== STEP 8I Per-Staff Permissions Verification ===');
    let failed = 0;
    for (const r of results) {
        if (r.status === 'FAIL') failed++;
        console.log(`  ${r.status === 'PASS' ? '✅' : '❌'} ${r.label}${r.note ? ` — ${r.note}` : ''}`);
    }
    console.log(`\nTotal: ${results.length} | Passed: ${results.length - failed} | Failed: ${failed}`);
    process.exit(failed > 0 ? 1 : 0);
})();
