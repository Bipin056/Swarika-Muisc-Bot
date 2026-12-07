/**
 * Phase 2 Routing & Collision Verification Suite
 * Tests: ".np revoke @Lily", "np revoke @Lily", ".np", ".np add @x 7d", ".np list", ".np grant"
 * across Owner, Staff without np_manage, Granted User, and Regular User.
 */

require('dotenv').config();
const assert = require('assert');
const { Collection } = require('discord.js');

const access = require('../utils/access');
const npGrants = require('../utils/npGrants');
const prefixHandler = require('../prefix/handler');
const commandRegistry = require('../handlers/commandRegistry');
const CommandDebouncer = require('../src/utils/CommandDebouncer');

const OWNER_ID = Array.from(access.getOwnerIds())[0] || '999000000000000001';
if (!access.isOwner(OWNER_ID)) process.env.OWNER_IDS = OWNER_ID;

const STAFF_NO_NP = '999000000000000041';
const GRANTED_USER = '999000000000000042';
const REGULAR_USER = '999000000000000043';
const TARGET_LILY = '1576968598113755316';
const GUILD_ID = '888000000000000001';

const initialStaffSet = new Set(access.listStaff().map(s => s.userId));

function makeClient() {
    const guilds = new Collection();
    guilds.set(GUILD_ID, { id: GUILD_ID, name: 'Routing Guild', memberCount: 10, ownerId: OWNER_ID, iconURL: () => null });
    return {
        user: { id: '777', tag: 'Swarika#0000', username: 'Swarika', displayAvatarURL: () => null },
        guilds: { cache: guilds },
        users: { cache: new Collection(), fetch: async (id) => ({ id, username: `User_${id}`, tag: `User_${id}`, bot: false }) },
        commands: new Collection(),
        players: new Map()
    };
}

async function runCmd(client, userId, content) {
    CommandDebouncer.timestamps.clear();
    const replies = [];
    const guild = client.guilds.cache.get(GUILD_ID);
    const msg = {
        id: String(Math.random()),
        content,
        author: { id: userId, username: userId, bot: false },
        member: { id: userId, user: { id: userId, username: userId }, guild, permissions: { has: () => false } },
        guild,
        client,
        channel: { permissionsFor: () => ({ has: () => true }) },
        reply: async (p) => { replies.push(p); return { edit: async () => {} }; }
    };
    await prefixHandler.handleMessage(msg, client);
    return replies;
}

const textOf = (p) => JSON.stringify(p.components.map(c => (typeof c.toJSON === 'function' ? c.toJSON() : c)));

(async () => {
    const client = makeClient();
    if (access.isStaff(STAFF_NO_NP)) access.removeStaff(STAFF_NO_NP, OWNER_ID);
    access.addStaff(STAFF_NO_NP, OWNER_ID, 'helper'); // helper lacks np_manage
    npGrants.grant(GRANTED_USER, '7d', OWNER_ID);
    npGrants.grant(TARGET_LILY, '7d', OWNER_ID);

    // 1. Owner
    const oRevoke = await runCmd(client, OWNER_ID, `.np revoke <@${TARGET_LILY}>`);
    assert(textOf(oRevoke[0]).includes('No-Prefix Revoked'), `Owner .np revoke failed: ${textOf(oRevoke[0])}`);

    npGrants.grant(TARGET_LILY, '7d', OWNER_ID);
    const oNoPfxRevoke = await runCmd(client, OWNER_ID, `np revoke <@${TARGET_LILY}>`);
    assert(textOf(oNoPfxRevoke[0]).includes('No-Prefix Revoked'), 'Owner no-prefix np revoke failed');

    const oBareNp = await runCmd(client, OWNER_ID, '.np');
    assert(!textOf(oBareNp[0]).includes('Global No-Prefix Usage'), 'Bare .np should run Now Playing, not np grants');

    const oAdd = await runCmd(client, OWNER_ID, `.np add <@${TARGET_LILY}> 7d`);
    assert(textOf(oAdd[0]).includes('No-Prefix Granted') || textOf(oAdd[0]).includes('No-Prefix Extended'));

    const oList = await runCmd(client, OWNER_ID, '.np list');
    assert(textOf(oList[0]).includes('Global No-Prefix Grants'));

    const oGrant = await runCmd(client, OWNER_ID, '.np grant');
    assert(textOf(oGrant[0]).includes('Invalid User'), '.np grant with missing target should route to np add usage/invalid user');

    const oNpGrantAlias = await runCmd(client, OWNER_ID, '.npgrant list');
    assert(textOf(oNpGrantAlias[0]).includes('Global No-Prefix Grants'));

    // 2. Staff without np_manage
    for (const cmd of [`.np revoke <@${TARGET_LILY}>`, `np revoke <@${TARGET_LILY}>`, `.np add <@${TARGET_LILY}> 7d`, `.np list`, `.np grant`]) {
        const r = await runCmd(client, STAFF_NO_NP, cmd);
        assert(textOf(r[0]).includes('Missing permission: `np_manage`'), `Staff without np_manage on "${cmd}" got: ${textOf(r[0])}`);
    }
    const sBareNp = await runCmd(client, STAFF_NO_NP, '.np');
    assert(!textOf(sBareNp[0]).includes('Missing permission'), 'Staff bare .np should run Now Playing');

    // 3. Granted user (no-prefix public works, team commands blocked)
    const gBareNp = await runCmd(client, GRANTED_USER, 'np');
    assert(gBareNp.length > 0 && !textOf(gBareNp[0]).includes('Global No-Prefix'), 'Granted user bare "np" runs Now Playing');
    const gRevokeNoPfx = await runCmd(client, GRANTED_USER, `np revoke <@${TARGET_LILY}>`);
    assert.strictEqual(gRevokeNoPfx.length, 0, 'Granted user no-prefix "np revoke" must be ignored');
    const gRevokePfx = await runCmd(client, GRANTED_USER, `.np revoke <@${TARGET_LILY}>`);
    assert(textOf(gRevokePfx[0]).includes('No Permission'), 'Granted user .np revoke must be denied');

    // 4. Regular user
    const rBareNp = await runCmd(client, REGULAR_USER, '.np');
    assert(!textOf(rBareNp[0]).includes('No Permission'), 'Regular user bare .np runs Now Playing');
    const rRevoke = await runCmd(client, REGULAR_USER, `.np revoke <@${TARGET_LILY}>`);
    assert(textOf(rRevoke[0]).includes('No Permission'), 'Regular user .np revoke must be denied');
    const rNoPfx = await runCmd(client, REGULAR_USER, `np revoke <@${TARGET_LILY}>`);
    assert.strictEqual(rNoPfx.length, 0, 'Regular user no-prefix must be ignored');

    // 5. Completeness & duplicate audit
    const audit = commandRegistry.runCompletenessAudit();
    assert.strictEqual(audit.ok, true, `Audit failed: ${audit.mismatches.join('; ')}`);

    // Cleanup
    npGrants.revoke(GRANTED_USER);
    npGrants.revoke(TARGET_LILY);
    if (!initialStaffSet.has(STAFF_NO_NP)) access.removeStaff(STAFF_NO_NP, OWNER_ID);

    console.log('🎉 ALL PHASE 2 ROUTING & COLLISION TESTS PASSED!');
    process.exit(0);
})();
