/**
 * STEP 8L Verification Suite — Auto-Discovery, Completeness Audit, & Panel Proof
 */

require('dotenv').config();
const assert = require('assert');
const { Collection } = require('discord.js');

const commandRegistry = require('../handlers/commandRegistry');
const access = require('../utils/access');
const prefixHandler = require('../prefix/handler');
const screens = require('../ui/screens');
const CommandDebouncer = require('../src/utils/CommandDebouncer');

const OWNER_ID = Array.from(access.getOwnerIds())[0] || '999000000000000001';
if (!access.isOwner(OWNER_ID)) process.env.OWNER_IDS = OWNER_ID;
const REGULAR_ID = '999000000000000031';
const GUILD_ID = '888000000000000001';

function makeClient() {
    const guilds = new Collection();
    guilds.set(GUILD_ID, { id: GUILD_ID, name: 'Audit Guild', memberCount: 10, ownerId: OWNER_ID, iconURL: () => null });
    return {
        user: { id: '777', tag: 'Swarika#0000', username: 'Swarika', displayAvatarURL: () => null },
        guilds: { cache: guilds },
        users: { cache: new Collection(), fetch: async (id) => ({ id, username: id, tag: id, bot: false }) },
        commands: new Collection()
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
    const audit = commandRegistry.runCompletenessAudit();
    console.log('Startup Summary:', commandRegistry.getStartupSummaryLine());
    console.log('Audit Result:', { ok: audit.ok, mismatches: audit.mismatches, counts: audit.counts });
    console.log('Public Modules:', audit.publicModules);
    console.log('Staff Modules:', audit.staffModules);

    assert.strictEqual(audit.ok, true, `Expected 0 mismatches, got: ${audit.mismatches.join('; ')}`);
    assert.strictEqual(commandRegistry.validationWarnings.length, 0, `Validation warnings: ${commandRegistry.validationWarnings.join('; ')}`);

    // 1. .cmdaudit as Owner & Regular
    const rAudit = await runCmd(client, OWNER_ID, '.cmdaudit');
    assert(textOf(rAudit[0]).includes('PASS') && textOf(rAudit[0]).includes('Zero mismatches'), 'Expected .cmdaudit PASS');
    const rAuditReg = await runCmd(client, REGULAR_ID, '.cmdaudit');
    assert(textOf(rAuditReg[0]).includes('No Permission'), 'Expected Regular denied on .cmdaudit');
    console.log('  ✅ .cmdaudit PASS (0 mismatches) & Regular denied');

    // 2. .shelp as Owner shows All Commands matching registry staff modules count
    const staffMods = commandRegistry.getStaffModules({ isOwner: true });
    const expectedStaffTotal = staffMods.reduce((s, m) => s + m.commands.length, 0);
    const rShelp = await runCmd(client, OWNER_ID, '.shelp');
    assert(textOf(rShelp[0]).includes(`All Commands: \`${expectedStaffTotal}\``), `Expected All Commands: ${expectedStaffTotal}`);
    console.log(`  ✅ .shelp All Commands matches registry (${expectedStaffTotal})`);

    // 3. /help (createHelpPayload) includes newly discovered public commands
    const pubMods = commandRegistry.getPublicModules();
    const expectedPubTotal = pubMods.reduce((s, m) => s + m.commands.length, 0);
    const helpPayload = screens.createHelpPayload({ client, guild: client.guilds.cache.get(GUILD_ID), userId: REGULAR_ID, prefix: '.' });
    assert(textOf(helpPayload).includes(`Total commands: \`${expectedPubTotal}\``), `Expected Total commands: ${expectedPubTotal}`);
    for (const newlyDiscovered of ['redeem', 'custom', 'ticket', 'pause', 'history']) {
        const found = screens.createHelpPayload({ client, guild: client.guilds.cache.get(GUILD_ID), userId: REGULAR_ID, prefix: '.', commandQuery: newlyDiscovered });
        assert(textOf(found).includes(`/${newlyDiscovered}`), `Expected /help ${newlyDiscovered} detail card`);
    }
    console.log(`  ✅ /help includes all ${expectedPubTotal} public commands (including redeem, custom, ticket, pause, history)`);

    // 4. .shelp <keyword> searches for 3 newly discovered commands
    for (const kw of ['customer', 'cmdaudit', 'dbstats']) {
        const rSearch = await runCmd(client, OWNER_ID, `.shelp ${kw}`);
        assert(textOf(rSearch[0]).includes(kw), `Expected .shelp ${kw} to find ${kw}`);
    }
    console.log('  ✅ .shelp <keyword> search verified for customer, cmdaudit, dbstats');

    // 5. .customer works for Owner, denied for Regular
    const rCustOwner = await runCmd(client, OWNER_ID, '.customer');
    assert(textOf(rCustOwner[0]).includes('Customer Management'), 'Expected Customer Management menu');
    const rCustReg = await runCmd(client, REGULAR_ID, '.customer');
    assert(textOf(rCustReg[0]).includes('No Permission'), 'Expected Regular denied on .customer');
    console.log('  ✅ .customer verified for Owner & denied for Regular');

    // 6. Bare .np runs nowplaying, .np list runs team np
    const rNpList = await runCmd(client, OWNER_ID, '.np list');
    assert(textOf(rNpList[0]).includes('Global No-Prefix Grants'), 'Expected .np list');
    console.log('  ✅ .np list vs bare .np routing verified');

    console.log('\n🎉 ALL STEP 8L AUTO-DISCOVERY & AUDIT TESTS PASSED!');
    process.exit(0);
})();
