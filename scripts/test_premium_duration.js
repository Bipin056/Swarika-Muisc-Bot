'use strict';

const assert = require('assert');
const PremiumManager = require('../src/PremiumManager');
const handlePrefix = require('../prefix/handler');
const { handleTeamCommandInteraction } = require('../handlers/teamCommands');

const OWNER_ID = (process.env.BOT_OWNER_IDS || process.env.OWNER_ID || '').split(',')[0].trim() || '1243805173621456927';
const G_30D = '991000000000000001';
const G_7D = '991000000000000002';
const G_LIFE = '991000000000000003';
const G_INACCESSIBLE = '991000000000000004';

const mockGuilds = new Map([
    [G_30D, { id: G_30D, name: 'Thirty Day Guild', iconURL: () => null }],
    [G_7D, { id: G_7D, name: 'Seven Day Guild', iconURL: () => null }]
]);

const mockClient = {
    user: { id: '111', username: 'Swarika', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' },
    guilds: {
        cache: mockGuilds,
        fetch: async (id) => (id === G_LIFE ? { id: G_LIFE, name: 'Fetched Lifetime Guild' } : null)
    },
    users: { cache: new Map(), fetch: async () => null },
    players: new Map()
};

function cleanup() {
    for (const id of [G_30D, G_7D, G_LIFE, G_INACCESSIBLE]) {
        try { PremiumManager.removePremium(id, OWNER_ID); } catch (_) {}
        PremiumManager.guilds.delete(id);
    }
    PremiumManager.saveDatabase();
}

async function runPrefixConfirm(cmdText) {
    const replies = [];
    await handlePrefix({
        content: cmdText,
        author: { id: OWNER_ID, bot: false, username: 'Owner' },
        member: { id: OWNER_ID, user: { id: OWNER_ID, username: 'Owner' }, permissions: { has: () => true } },
        guild: mockGuilds.get(G_30D),
        channel: { id: '222', send: async (p) => replies.push(p) },
        reply: async (p) => { replies.push(p); return p; }
    }, mockClient);
    assert.ok(replies.length > 0, `Expected confirmation for ${cmdText}`);
    const confirmId = JSON.stringify(replies[0]).match(/team_confirm:[^"]+/)?.[0];
    assert.ok(confirmId, `Expected team_confirm button for ${cmdText}`);

    let updated = null;
    await handleTeamCommandInteraction({
        isButton: () => true,
        customId: confirmId,
        user: { id: OWNER_ID, username: 'Owner' },
        guild: mockGuilds.get(G_30D),
        update: async (p) => { updated = p; },
        reply: async (p) => { updated = p; }
    }, mockClient);
    return updated;
}

async function run() {
    cleanup();
    try {
        // 1. Duration parsing checks
        const DAY = 24 * 60 * 60 * 1000;
        const HOUR = 60 * 60 * 1000;
        assert.strictEqual(PremiumManager.parseDuration('12h'), 12 * HOUR);
        assert.strictEqual(PremiumManager.parseDuration('1d'), 1 * DAY);
        assert.strictEqual(PremiumManager.parseDuration('7d'), 7 * DAY);
        assert.strictEqual(PremiumManager.parseDuration('14d'), 14 * DAY);
        assert.strictEqual(PremiumManager.parseDuration('30d'), 30 * DAY);
        assert.strictEqual(PremiumManager.parseDuration('90d'), 90 * DAY);
        assert.strictEqual(PremiumManager.parseDuration('365d'), 365 * DAY);
        assert.strictEqual(PremiumManager.parseDuration('lifetime'), null);
        console.log('PASS 1: Duration parsing (12h, 1d, 7d, 14d, 30d, 90d, 365d, lifetime)');

        // 2. Granting 30d via `.premium add G_30D 30d`
        const before30 = Date.now();
        const grant30 = await runPrefixConfirm(`.premium add ${G_30D} 30d`);
        const rec30 = PremiumManager.getGuildRecord(G_30D);
        assert.ok(rec30 && rec30.premium === true, '30d guild must be active');
        assert.ok(typeof rec30.expiresAt === 'number' && rec30.expiresAt >= before30 + 29 * DAY, '30d grant must store ~30d expiry timestamp, NOT Lifetime');
        assert.ok(!JSON.stringify(grant30).includes('Lifetime'), '30d confirmation must NOT say Lifetime');
        console.log('PASS 2: .premium add SERVER_ID 30d stores 30d expiry (not Lifetime)');

        // 3. Granting 7d & renewing with +30d
        await new Promise(r => setTimeout(r, 650));
        await runPrefixConfirm(`.premium add ${G_7D} 7d`);
        const rec7Before = PremiumManager.getGuildRecord(G_7D).expiresAt;
        await new Promise(r => setTimeout(r, 650));
        await runPrefixConfirm(`.premium add ${G_7D} 30d`);
        const rec7After = PremiumManager.getGuildRecord(G_7D).expiresAt;
        assert.ok(rec7After >= rec7Before + 29 * DAY, 'Renewing 7d with 30d must extend expiry by 30d');
        console.log('PASS 3: Granting 7d and renewing with 30d');

        // 4. Granting Lifetime & ensuring extending does NOT downgrade Lifetime
        await new Promise(r => setTimeout(r, 650));
        const grantLife = await runPrefixConfirm(`.premium add server ${G_LIFE} lifetime`);
        assert.strictEqual(PremiumManager.getGuildRecord(G_LIFE).expiresAt, null, 'Lifetime must store expiresAt: null');
        assert.ok(JSON.stringify(grantLife).includes('Lifetime'), 'Lifetime confirmation must show Lifetime');
        PremiumManager.extendPremium(G_LIFE, '30d', OWNER_ID);
        assert.strictEqual(PremiumManager.getGuildRecord(G_LIFE).expiresAt, null, 'Extending Lifetime must preserve Lifetime');
        console.log('PASS 4: Lifetime grant & preservation on extend');

        // 5. Persistence across database reload
        PremiumManager.loadDatabase();
        const reloaded30 = PremiumManager.getGuildRecord(G_30D);
        assert.ok(reloaded30 && reloaded30.expiresAt >= before30 + 29 * DAY, '30d expiry must persist across DB reload');
        assert.strictEqual(PremiumManager.getGuildRecord(G_LIFE).expiresAt, null, 'Lifetime must persist across DB reload');
        console.log('PASS 5: Persistence across restart/reload');

        // 6. Automatic expiration after timestamp passes
        PremiumManager.guilds.get(G_7D).expiresAt = Date.now() - 1000;
        assert.strictEqual(PremiumManager.isPremiumGuild(G_7D), false, 'Expired guild must automatically become inactive');
        console.log('PASS 6: Automatic expiration after expiry timestamp');

        // 7. Inaccessible server shows Server Not Accessible in status
        PremiumManager.addPremium(G_INACCESSIBLE, { duration: '30d', grantedBy: OWNER_ID });
        const statusReplies = [];
        await new Promise(r => setTimeout(r, 650));
        await handlePrefix({
            content: `.premium status server ${G_INACCESSIBLE}`,
            author: { id: OWNER_ID, bot: false, username: 'Owner' },
            member: { id: OWNER_ID, user: { id: OWNER_ID, username: 'Owner' }, permissions: { has: () => true } },
            guild: mockGuilds.get(G_30D),
            channel: { id: '222', send: async (p) => statusReplies.push(p) },
            reply: async (p) => { statusReplies.push(p); return p; }
        }, mockClient);
        assert.ok(JSON.stringify(statusReplies[0] || {}).includes('Server Not Accessible'), 'Status must show Server Not Accessible -> got: ' + JSON.stringify(statusReplies));
        console.log('PASS 7: Inaccessible server status & expiry display');

        console.log('\nALL PREMIUM DURATION & EXPIRY TESTS PASSED!');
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
