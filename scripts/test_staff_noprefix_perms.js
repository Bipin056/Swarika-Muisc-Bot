'use strict';

const assert = require('assert');
const handlePrefix = require('../prefix/handler');
const buttonHandler = require('../events/buttonHandler');
const access = require('../utils/access');
const AuthorizationManager = require('../src/AuthorizationManager');
const npGrants = require('../utils/npGrants');

const OWNER_ID = (process.env.BOT_OWNER_IDS || process.env.OWNER_ID || '').split(',')[0].trim() || '1243805173621456927';
const STAFF_ALL_ID = '999000000000000201';
const STAFF_HELPER_ID = '999000000000000202';
const REGULAR_ID = '999000000000000203';
const TARGET_USER_ID = '999000000000000204';

const mockGuild = {
    id: '888000000000000001',
    name: 'Test Guild',
    memberCount: 10,
    iconURL: () => null,
    members: { fetch: async (id) => ({ id, user: { id, username: `User_${id}` }, permissions: { has: () => false } }) }
};

const mockClient = {
    user: { id: '111111111111111111', username: 'Swarika', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' },
    users: {
        cache: new Map(),
        fetch: async (id) => ({ id, username: `User_${id}`, tag: `User_${id}#0001`, bot: false, displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' })
    },
    guilds: { cache: new Map([[mockGuild.id, mockGuild]]) },
    players: new Map()
};

async function runCmd(userId, content) {
    const replies = [];
    const msg = {
        content,
        author: { id: userId, bot: false, username: `User_${userId}`, tag: `User_${userId}#0001` },
        member: { id: userId, user: { id: userId, username: `User_${userId}` }, permissions: { has: () => userId === OWNER_ID } },
        guild: mockGuild,
        channel: { id: '222222222222222222', send: async (p) => { replies.push(p); return p; } },
        reply: async (p) => { replies.push(p); return p; }
    };
    await handlePrefix(msg, mockClient);
    return replies;
}

function cleanup() {
    try { npGrants.revoke(TARGET_USER_ID); } catch (_) {}
    try { access.removeStaff(STAFF_ALL_ID, OWNER_ID); } catch (_) {}
    try { access.removeStaff(STAFF_HELPER_ID, OWNER_ID); } catch (_) {}
    try { AuthorizationManager.removeStaff(STAFF_ALL_ID, OWNER_ID); } catch (_) {}
    try { AuthorizationManager.removeStaff(STAFF_HELPER_ID, OWNER_ID); } catch (_) {}
}

async function run() {
    cleanup();

    try {
        // 1. Owner granting & revoking No-Prefix
        {
            const rAdd = await runCmd(OWNER_ID, `.np add ${TARGET_USER_ID} 7d`);
            assert.ok(JSON.stringify(rAdd).includes('No-Prefix'), 'Owner must be able to grant No-Prefix');
            assert.ok(npGrants.getGrant(TARGET_USER_ID), 'No-Prefix grant must exist');

            await new Promise(r => setTimeout(r, 650));
            const rCheck = await runCmd(OWNER_ID, `.np check ${TARGET_USER_ID}`);
            assert.ok(JSON.stringify(rCheck).includes('Active'), 'Owner must be able to check No-Prefix');

            await new Promise(r => setTimeout(r, 650));
            const rRm = await runCmd(OWNER_ID, `.np remove ${TARGET_USER_ID}`);
            assert.ok(JSON.stringify(rRm).includes('Revoked'), 'Owner must be able to revoke No-Prefix');
            assert.strictEqual(npGrants.getGrant(TARGET_USER_ID), null);
            console.log('PASS 1: Owner .np add / check / remove');
        }

        // 2. Grant All Permissions button gives Staff No-Prefix + Premium + Blacklist + Customer, NOT Owner-Only
        {
            access.addStaff(STAFF_ALL_ID, OWNER_ID, 'helper');
            AuthorizationManager.addStaff(STAFF_ALL_ID, null, OWNER_ID);

            let btnRes = null;
            await buttonHandler.execute({
                isButton: () => true,
                customId: `staff_perm_all:${STAFF_ALL_ID}`,
                user: { id: OWNER_ID, username: 'Owner' },
                member: { id: OWNER_ID },
                guild: mockGuild,
                client: mockClient,
                update: async (p) => { btnRes = p; },
                reply: async (p) => { btnRes = p; }
            });
            assert.ok(JSON.stringify(btnRes).includes('12/12'), 'Grant All must grant all 12 permissions');

            // Verify persistence across reload
            access.load();
            assert.strictEqual(access.canUse(STAFF_ALL_ID, 'np'), true, 'Staff with Grant All must have np_manage after reload');
            assert.strictEqual(access.canUse(STAFF_ALL_ID, 'premium'), true, 'Staff with Grant All must have premium_manage');
            assert.strictEqual(access.canUse(STAFF_ALL_ID, 'blacklist'), true, 'Staff with Grant All must have blacklist_manage');
            assert.strictEqual(access.canUse(STAFF_ALL_ID, 'customer'), true, 'Staff with Grant All must have user_tools');
            assert.strictEqual(access.canUse(STAFF_ALL_ID, 'owner'), false, 'Staff must NEVER get owner_only');

            // Authorized staff runs .np add, .np check, .np list, .np remove
            await new Promise(r => setTimeout(r, 650));
            const rStaffNpAdd = await runCmd(STAFF_ALL_ID, `.np add ${TARGET_USER_ID} 7d`);
            assert.ok(JSON.stringify(rStaffNpAdd).includes('No-Prefix'), 'Authorized staff must grant No-Prefix');
            assert.ok(npGrants.getGrant(TARGET_USER_ID), 'Target user must have active grant');

            await new Promise(r => setTimeout(r, 650));
            const rStaffNpList = await runCmd(STAFF_ALL_ID, `.np list`);
            assert.ok(JSON.stringify(rStaffNpList).includes('Global No-Prefix Grants'), 'Authorized staff must view No-Prefix list');

            await new Promise(r => setTimeout(r, 650));
            const rStaffNpRm = await runCmd(STAFF_ALL_ID, `.np remove ${TARGET_USER_ID}`);
            assert.ok(JSON.stringify(rStaffNpRm).includes('Revoked'), 'Authorized staff must revoke No-Prefix');

            // Owner-only .np clear must still be denied to staff
            await new Promise(r => setTimeout(r, 650));
            const rStaffNpClear = await runCmd(STAFF_ALL_ID, `.np clear`);
            assert.ok(JSON.stringify(rStaffNpClear).includes('Only **Bot Owners**'), 'Staff must be denied .np clear');

            // Authorized staff can run .premium stats
            await new Promise(r => setTimeout(r, 650));
            const rStaffPrem = await runCmd(STAFF_ALL_ID, `.premium stats`);
            assert.ok(JSON.stringify(rStaffPrem).includes('Premium Statistics'), 'Authorized staff must run .premium stats');
            console.log('PASS 2: Grant All Permissions enables .np, .premium, persistence, and keeps owner-only locked');
        }

        // 3. Individual NOPREFIX_GRANT via AuthorizationManager syncs np_manage; revoking removes it
        {
            access.addStaff(STAFF_HELPER_ID, OWNER_ID, 'helper');
            AuthorizationManager.addStaff(STAFF_HELPER_ID, null, OWNER_ID);

            // Helper without NOPREFIX_GRANT is denied
            const rDenied = await runCmd(STAFF_HELPER_ID, `.np add ${TARGET_USER_ID} 7d`);
            assert.ok(JSON.stringify(rDenied).includes('Missing permission: `np_manage`'), 'Helper without np_manage must be denied');

            // Grant NOPREFIX_GRANT via AuthorizationManager
            AuthorizationManager.grantPermission(STAFF_HELPER_ID, 'NOPREFIX_GRANT', OWNER_ID);
            assert.strictEqual(access.canUse(STAFF_HELPER_ID, 'np'), true, 'NOPREFIX_GRANT must sync np_manage');

            await new Promise(r => setTimeout(r, 650));
            const rAllowed = await runCmd(STAFF_HELPER_ID, `.np add ${TARGET_USER_ID} 7d`);
            assert.ok(JSON.stringify(rAllowed).includes('No-Prefix'), 'Staff with NOPREFIX_GRANT must grant No-Prefix');
            npGrants.revoke(TARGET_USER_ID);

            // Revoke NOPREFIX_GRANT
            AuthorizationManager.revokePermission(STAFF_HELPER_ID, 'NOPREFIX_GRANT', OWNER_ID);
            assert.strictEqual(access.canUse(STAFF_HELPER_ID, 'np'), false, 'Revoking NOPREFIX_GRANT must revoke np_manage');
            console.log('PASS 3: Individual NOPREFIX_GRANT grant/revoke syncs access cleanly');
        }

        // 4. Ordinary user is denied .np add and .premium stats
        {
            const rRegNp = await runCmd(REGULAR_ID, `.np add ${TARGET_USER_ID} 7d`);
            assert.ok(JSON.stringify(rRegNp).includes('No Permission'), 'Regular user must be denied .np add');
            const rRegPrem = await runCmd(REGULAR_ID, `.premium stats`);
            assert.ok(JSON.stringify(rRegPrem).includes('No Permission'), 'Regular user must be denied .premium stats');
            console.log('PASS 4: Ordinary users denied');
        }

        console.log('\nALL STAFF & NO-PREFIX PERMISSION TESTS PASSED!');
    } finally {
        cleanup();
    }
    process.exit(0);
}

run().catch(err => {
    cleanup();
    console.error('TEST FAILED:', err);
    process.exit(1);
});
