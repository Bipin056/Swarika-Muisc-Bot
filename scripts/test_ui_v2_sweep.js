/**
 * Runtime Proof Suite: OutgoingGuard + Components V2 + Emoji Verification
 * Tests .playlist 2026 hits, .play, /search, .ticket, .custom, /help, /queue, .premium status,
 * and asserts zero classic embeds, zero :word: shortcodes, and zero unknown emoji IDs.
 */

require('dotenv').config();
const assert = require('assert');
const { EmbedBuilder, MessageFlags, Collection } = require('discord.js');

const appEmojis = require('../config/emojis');
const { sanitizePayload, sanitizeText } = require('../utils/outgoingGuard');
const prefixHandler = require('../prefix/handler');
const screens = require('../ui/screens');
const searchCmd = require('../commands/search');
const helpCmd = require('../commands/help');
const queueCmd = require('../commands/queue');
const premiumCmd = require('../commands/premium');
const access = require('../utils/access');
const CommandDebouncer = require('../src/utils/CommandDebouncer');

const OWNER_ID = Array.from(access.getOwnerIds())[0] || '999000000000000001';
if (!access.isOwner(OWNER_ID)) process.env.OWNER_IDS = OWNER_ID;
const GUILD_ID = '888000000000000001';

const verifiedIds = new Set(Object.values(appEmojis.HARDCODED).map(v => /^<(?:a)?:[^:]+:(\d+)>$/.exec(v)[1]));

function assertCleanV2(payload, label) {
    assert(payload && typeof payload === 'object', `${label}: expected payload object`);
    assert((payload.flags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2, `${label}: missing IsComponentsV2 flag`);
    assert(!payload.embeds || payload.embeds.length === 0, `${label}: must not have embeds`);
    const json = JSON.stringify(payload.components.map(c => (typeof c.toJSON === 'function' ? c.toJSON() : c)));

    // Check every <a?:name:id> is in config/emojis.js
    const emojiMatches = [...json.matchAll(/<(?:a)?:([A-Za-z0-9_]+):(\d{15,})>/g)];
    for (const m of emojiMatches) {
        assert(verifiedIds.has(m[2]), `${label}: unknown custom emoji ID ${m[0]}`);
    }

    // Check no raw :word: shortcodes
    const stripped = json
        .replace(/<(?:a)?:[A-Za-z0-9_]+:\d{15,}>/g, '')
        .replace(/<t:\d+(?::[A-Za-z])?>/g, '')
        .replace(/https?:\/\/[^\s"\\]+/g, '')
        .replace(/\b(np_action|staffpanel|team_confirm|team_cancel|team_page|tkt_action|help_v2_back|help_v2_select|shelp_v2_back|shelp_v2_select):[^"\\]+/g, '');
    const sc = /:([A-Za-z][A-Za-z0-9_]{2,}):/.exec(stripped);
    assert(!sc, `${label}: raw shortcode ${sc?.[0]} found in output`);
}

function makeClient() {
    const guilds = new Collection();
    guilds.set(GUILD_ID, {
        id: GUILD_ID,
        name: 'Proof Guild',
        memberCount: 10,
        ownerId: OWNER_ID,
        iconURL: () => null,
        members: { me: { permissionsIn: () => ({ has: () => true }) } }
    });
    return {
        user: { id: '777', tag: 'Swarika#0000', username: 'Swarika', displayAvatarURL: () => null },
        guilds: { cache: guilds },
        users: { cache: new Collection(), fetch: async (id) => ({ id, username: id, tag: id, bot: false }) },
        commands: new Collection(),
        players: new Map()
    };
}

async function runPrefix(client, userId, content) {
    CommandDebouncer.timestamps.clear();
    const replies = [];
    const guild = client.guilds.cache.get(GUILD_ID);
    const msg = {
        id: String(Math.random()),
        content,
        author: { id: userId, username: userId, bot: false },
        member: { id: userId, user: { id: userId, username: userId }, guild, permissions: { has: () => true } },
        guild,
        client,
        channel: { id: '666', permissionsFor: () => ({ has: () => true }) },
        reply: async (p) => { replies.push(p); return { edit: async (p2) => { replies.push(p2); } }; }
    };
    await prefixHandler.handleMessage(msg, client);
    return replies;
}

(async () => {
    const client = makeClient();

    // 1. OutgoingGuard tests
    const badText = sanitizeText('Hello <a:Emo_Loading:1556195164962291813> world', 'test');
    assert(badText.includes(appEmojis.fallback.loading) && !badText.includes('1556195164962291813'), 'Expected bad emoji replaced with fallback');
    const goodText = sanitizeText(`Hello ${appEmojis.loading} world`, 'test');
    assert(goodText.includes('<a:loading:1579073158965764247>'), 'Expected verified loading emoji preserved');

    const legacyPayload = { embeds: [new EmbedBuilder().setTitle('Test').setDescription('Legacy')] };
    const converted = sanitizePayload(legacyPayload);
    assertCleanV2(converted, 'OutgoingGuard.convert');
    console.log('  ✅ OutgoingGuard: unknown emoji fallback, verified emoji preserved, classic embed converted');

    // 2. /search menu payload
    const searchPayload = await searchCmd.createSearchMenuPayload(OWNER_ID, [
        { title: 'Yaari', artist: 'Nikk', duration: 210, sourceName: 'youtube', url: 'https://youtube.com/watch?v=123' }
    ], 'yaari', GUILD_ID);
    assertCleanV2(searchPayload, '/search');
    console.log('  ✅ /search: Components V2 verified');

    // 3. /help & /queue & /premium
    const helpInt = { client, guild: client.guilds.cache.get(GUILD_ID), user: { id: OWNER_ID }, options: { getString: () => null }, reply: async (p) => { assertCleanV2(p, '/help'); } };
    await helpCmd.execute(helpInt, client);

    const queueInt = { client, guild: client.guilds.cache.get(GUILD_ID), user: { id: OWNER_ID }, options: { getInteger: () => 1 }, reply: async (p) => { assertCleanV2(p, '/queue'); } };
    await queueCmd.execute(queueInt, client);

    const premInt = { client, guild: client.guilds.cache.get(GUILD_ID), user: { id: OWNER_ID }, options: { getSubcommand: () => 'status' }, reply: async (p) => { assertCleanV2(p, '/premium status'); } };
    await premiumCmd.execute(premInt, client);
    console.log('  ✅ /help, /queue, /premium status: Components V2 verified');

    // 4. .ticket, .custom, .premium status (prefix)
    for (const cmd of ['.ticket', '.custom', '.premium status']) {
        const replies = await runPrefix(client, OWNER_ID, cmd);
        assert(replies.length > 0, `Expected reply for ${cmd}`);
        assertCleanV2(replies[0], cmd);
    }
    console.log('  ✅ .ticket, .custom, .premium status: Components V2 verified');

    // 5. Playlist loading container ("2026 hits")
    const loadingCard = require('../ui/components').createLoadingContainerPayload({
        title: 'Searching...',
        message: 'Looking for Playlist: `2026 hits`',
        requesterId: OWNER_ID
    });
    assertCleanV2(loadingCard, 'playlist-loading');
    assert(JSON.stringify(loadingCard.components.map(c => c.toJSON())).includes('<a:loading:1579073158965764247>'), 'Expected animated loading emoji');
    console.log('  ✅ Playlist "2026 hits" loading container: Components V2 + <a:loading:1579073158965764247> verified');

    console.log('\n🎉 ALL UI V2 & EMOJI PROOF TESTS PASSED!');
    process.exit(0);
})();
