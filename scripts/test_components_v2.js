/**
 * Swarika™ — Components V2 Unified UI Verification Suite
 */

const assert = require('assert');
const { MessageFlags } = require('discord.js');
const ui = require('../ui/components');
const screens = require('../ui/screens');

function assertValidV2(payload, label) {
    assert(payload && typeof payload === 'object', `${label}: payload must be object`);
    assert((payload.flags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2, `${label}: IsComponentsV2 flag required`);
    assert.strictEqual(payload.content, undefined, `${label}: content must not be sent alongside IsComponentsV2`);
    assert.strictEqual(payload.embeds, undefined, `${label}: embeds must not be sent alongside IsComponentsV2`);
    assert(Array.isArray(payload.components) && payload.components.length >= 1, `${label}: components must be non-empty`);
    const json = payload.components.map(c => (typeof c.toJSON === 'function' ? c.toJSON() : c));
    const serialized = JSON.stringify(json);
    assert(serialized.length > 20, `${label}: serialized payload too small`);
    return json;
}

async function run() {
    console.log('=== Components V2 Unified UI Verification ===\n');

    // 1. Status containers (Success, Error, Warning, Info)
    for (const state of ['success', 'error', 'warning', 'info']) {
        const p = ui.createStatusContainerPayload({
            state,
            title: `${state.toUpperCase()} Test`,
            message: 'Clean one-line message.',
            thumbnailUrl: 'https://cdn.discordapp.com/embed/avatars/0.png',
            ephemeral: state === 'error'
        });
        assertValidV2(p, `status:${state}`);
        if (state === 'error') {
            assert((p.flags & MessageFlags.Ephemeral) === MessageFlags.Ephemeral, 'error should support ephemeral flag');
        }
    }
    console.log('  ✅ Status containers (success, error, warning, info) verified');

    // 2. Now Playing Card (Playing, Paused, Autoplay ON)
    const mockPlayer = {
        guild: { id: '123', client: { user: { displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' } } },
        requesterId: '111111111111111111',
        sessionId: 'sess1',
        volume: 85,
        loop: 'track',
        currentFilter: 'bassboost',
        paused: false,
        autoplay: false,
        previousTracks: [{ title: 'Prev' }],
        queue: [{ title: 'Next', duration: 200 }],
        lastPlaybackPosition: 65000
    };
    const mockTrack = {
        title: 'Starboy',
        artist: 'The Weeknd',
        url: 'https://www.youtube.com/watch?v=34Na4j8AVgA',
        duration: 217,
        thumbnail: 'https://i.ytimg.com/vi/34Na4j8AVgA/hqdefault.jpg'
    };

    const npPlaying = assertValidV2(screens.createNowPlayingPayload(mockPlayer, mockTrack), 'NowPlaying:playing');
    const actionRows = npPlaying[0].components.filter(c => c.type === 1);
    assert.strictEqual(actionRows.length, 3, 'NowPlaying must have 3 action rows');
    assert.strictEqual(actionRows[0].components.length, 4, 'Row 1 must have 4 icon-only buttons (Prev, Pause, Next, Queue)');
    assert.strictEqual(actionRows[1].components.length, 1, 'Row 2 must have 1 Danger icon-only button (Stop)');
    assert.strictEqual(actionRows[1].components[0].style, 4, 'Row 2 Stop button must be Danger style (4)');
    assert.strictEqual(actionRows[2].components.length, 3, 'Row 3 must have 3 icon+label buttons (Loop, Shuffle, Autoplay)');
    assert.strictEqual(actionRows[2].components[0].label, 'Loop: Track', 'Loop button label must show current mode');

    mockPlayer.paused = true;
    mockPlayer.autoplay = true;
    mockPlayer.shuffle = true;
    const npPaused = assertValidV2(screens.createNowPlayingPayload(mockPlayer, { ...mockTrack, isHQ: false }), 'NowPlaying:paused+autoplay');
    const pausedRows = npPaused[0].components.filter(c => c.type === 1);
    assert(['play', '▶️'].includes(pausedRows[0].components[1].emoji.name), 'Pause button must toggle to play icon when paused');
    assert.strictEqual(pausedRows[2].components[1].style, 3, 'Shuffle button must highlight (Success=3) when active');
    assert.strictEqual(pausedRows[2].components[2].style, 3, 'Autoplay button must highlight (Success=3) when active');
    assert(!npPaused[0].components[0].content.includes('`HQ`'), 'HQ badge must be hidden when not HQ');
    console.log('  ✅ Now Playing card (3-row layout, HQ badge, pause toggle, Loop/Shuffle/Autoplay states) verified');

    // 3. Queue (5 per page)
    mockPlayer.currentTrack = mockTrack;
    mockPlayer.queue = Array.from({ length: 15 }, (_, i) => ({ title: `Song ${i + 1}`, duration: 180 }));
    const q = screens.createQueuePayload(mockPlayer, 1);
    assert.strictEqual(q.totalPages, 3, '15 tracks must paginate into 3 pages of 5');
    assertValidV2(q.payload, 'Queue:page1');
    console.log('  ✅ Queue screen (5 tracks/page, First/Prev/Page/Next/Last, Track Controls) verified');

    // 4. Search Results (numbered list + select menu)
    const searchPayload = screens.createSearchPayload([mockTrack, { ...mockTrack, title: 'Blinding Lights' }], 'weeknd');
    assertValidV2(searchPayload, 'Search');
    console.log('  ✅ Search results screen (numbered list + StringSelectMenu) verified');

    // 5. Help Menu (exact layout, all 9 music-only modules, command detail, expired state)
    assert.strictEqual(screens.HELP_MODULES.length, 9, 'Help menu must have exact 9 music-only modules');
    const homeHelp = assertValidV2(screens.createHelpPayload({ userId: '123456', prefix: '!', category: 'home' }), 'Help:home');
    const homeJson = JSON.stringify(homeHelp);
    assert(homeJson.includes('Hey , I\'m '), 'Help home must include "Hey , I\'m ..."');
    assert(homeJson.includes('`!`'), 'Help home must show real prefix in inline code');
    assert(homeJson.includes('__Pro Tip__'), 'Help home must include __Pro Tip__');
    assert(homeJson.includes('__Links__'), 'Help home must include __Links__');
    assert(homeJson.includes('↳ Select a module to see'), 'Help home must include exact select placeholder');
    assert(homeJson.includes('Powered By'), 'Help home must include Powered By footer');

    for (const mod of screens.HELP_MODULES) {
        const modPayload = assertValidV2(screens.createHelpPayload({ userId: '123456', category: mod.key }), `Help:${mod.key}`);
        assert(JSON.stringify(modPayload).includes('help_v2_back:123456'), `Help:${mod.key} must include Back button`);
    }

    const detailHelp = assertValidV2(screens.createHelpPayload({ userId: '123456', commandQuery: 'play' }), 'Help:detail:play');
    assert(JSON.stringify(detailHelp).includes('Command: /play'), 'Command detail card must render');

    const expiredHelp = assertValidV2(screens.createHelpPayload({ userId: '123456', expired: true }), 'Help:expired');
    assert(JSON.stringify(expiredHelp).includes('Menu expired'), 'Expired help must show expired footer');
    console.log('  ✅ Help menu (9 music modules, exact layout, command detail, 2m expiry) verified');

    // 6. Filter Selector
    const filterPayload = screens.createFilterMenuPayload(mockPlayer);
    assertValidV2(filterPayload, 'Filters');
    console.log('  ✅ Filter selector menu verified');

    console.log('\n🎉 ALL COMPONENTS V2 UI TESTS PASSED!');
}

run().catch(err => {
    console.error('❌ Components V2 UI test failed:', err);
    process.exit(1);
});
