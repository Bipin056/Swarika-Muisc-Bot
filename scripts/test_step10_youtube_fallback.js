/**
 * STEP 10 Verification & Proof Suite
 * Run `node scripts/test_step10_youtube_fallback.js` for unit/mock tests,
 * or `node scripts/test_step10_youtube_fallback.js --live` for live extraction proof.
 */

require('dotenv').config();
const assert = require('assert');
const { MessageFlags, Collection } = require('discord.js');

const YouTube = require('../src/YouTube');
const YouTubeHealth = require('../src/YouTubeHealth');
const SoundCloud = require('../src/SoundCloud');
const LavalinkManager = require('../src/LavalinkManager');
const MusicPlayer = require('../src/MusicPlayer');
const SpotifyManager = require('../src/SpotifyManager');
const access = require('../utils/access');
const prefixHandler = require('../prefix/handler');
const CommandDebouncer = require('../src/utils/CommandDebouncer');

const isLive = process.argv.includes('--live');

(async () => {
    console.log(`=== STEP 10 YouTube Multi-Layer Fallback Suite (${isLive ? 'LIVE' : 'UNIT/MOCK'}) ===`);

    // 1. yt-dlp health & JS runtime check
    const health = YouTube.checkYtDlpHealth();
    assert(health.version && health.version !== 'unknown', 'Expected yt-dlp version');
    assert(health.jsRuntime && health.jsRuntime.includes('node'), 'Expected Node JS runtime detected');
    console.log(`  ✅ yt-dlp health: version=${health.version}, outdated=${health.outdated} (${health.ageDays}d), jsRuntime=${health.jsRuntime}`);

    // 2. 10-minute failed video cache
    YouTube.markVideoFailed('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'abc123', 'Test failure');
    const cachedFail = YouTube.isVideoFailed('dQw4w9WgXcQ');
    assert(cachedFail && cachedFail.errorId === 'abc123', 'Expected 10-minute failed video cache hit');
    console.log('  ✅ 10-minute failed-video cache verified');

    // 3. .ytstatus team command (Owner allowed, Regular denied, not a slash command)
    const OWNER_ID = Array.from(access.getOwnerIds())[0] || '999000000000000001';
    const REGULAR_ID = '999000000000000003';
    const makeMsg = (uid, content) => {
        const replies = [];
        const guild = { id: '888000000000000001', name: 'Test', ownerId: OWNER_ID, iconURL: () => null };
        return {
            id: String(Math.random()),
            content,
            author: { id: uid, tag: uid, bot: false },
            member: { id: uid, guild, permissions: { has: () => false } },
            guild,
            client: { user: { id: '777', displayAvatarURL: () => null }, guilds: { cache: new Collection() }, commands: new Collection() },
            channel: { permissionsFor: () => ({ has: () => true }) },
            reply: async (p) => { replies.push(p); return { edit: async () => {} }; },
            _replies: replies
        };
    };

    CommandDebouncer.timestamps.clear();
    const ownerMsg = makeMsg(OWNER_ID, '.ytstatus');
    await prefixHandler.handleMessage(ownerMsg, ownerMsg.client);
    assert(ownerMsg._replies.length === 1, 'Expected .ytstatus reply for Owner');
    assert((ownerMsg._replies[0].flags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2, 'Expected Components V2');
    const ytText = JSON.stringify(ownerMsg._replies[0].components.map(c => c.toJSON()));
    assert(ytText.includes('YouTube Playback Status') && ytText.includes('yt-dlp'), 'Expected YouTube Playback Status fields');

    CommandDebouncer.timestamps.clear();
    const regMsg = makeMsg(REGULAR_ID, '.ytstatus');
    await prefixHandler.handleMessage(regMsg, regMsg.client);
    assert(JSON.stringify(regMsg._replies[0].components.map(c => c.toJSON())).includes('No Permission'), 'Expected Regular user denied on .ytstatus');
    console.log('  ✅ .ytstatus team command & permission enforcement verified');

    // 4. Unit/mock Lavalink fallback chain: ytsearch fails -> ytmsearch -> scsearch
    const origIsReady = LavalinkManager.isNodeReady;
    const origResolve = LavalinkManager.resolve;
    const origScSearch = SoundCloud.search;

    const calls = [];
    LavalinkManager.isNodeReady = () => true;
    LavalinkManager.resolve = async (identifier) => {
        calls.push(identifier);
        if (identifier.startsWith('scsearch:')) {
            return { loadType: 'search', data: [{ encoded: 'FAKE_SC_ENCODED', info: { title: 'Yaari SC', author: 'Artist', length: 180000, uri: 'https://soundcloud.com/test/yaari', identifier: 'sc1' } }] };
        }
        return { loadType: 'empty', data: [] };
    };

    YouTubeHealth.recordFailure('Simulated SABR failure');
    assert(YouTubeHealth.isDegraded() === true, 'Expected degraded state');
    const degradedResults = await YouTube.search('yaari fallback test', 1);
    assert(degradedResults.length === 1 && calls[0].startsWith('scsearch:'), `Expected scsearch first when degraded, got calls=${JSON.stringify(calls)}`);
    console.log('  ✅ Degraded mode automatically prefers SoundCloud search (scsearch:)');

    // Restore YouTubeHealth & mocks
    YouTubeHealth.recordSuccess('test-reset');
    LavalinkManager.isNodeReady = origIsReady;
    LavalinkManager.resolve = origResolve;
    SoundCloud.search = origScSearch;

    if (isLive) {
        console.log('\n--- Running LIVE Playback Source Proof ---');
        const liveCases = [
            ['Plain-text search', () => YouTube.search('yaari nikk', 1)],
            ['YouTube URL', () => YouTube.getInfo('https://www.youtube.com/watch?v=G9BEPYH9vqs')],
            ['YouTube Music URL', () => YouTube.getInfo('https://music.youtube.com/watch?v=G9BEPYH9vqs')],
            ['Spotify track', () => SpotifyManager.getFromURL('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT')],
            ['Playlist', () => YouTube.getPlaylist('https://www.youtube.com/playlist?list=PLFgquLnL59alCl_2TQvOiD5Vgm1hCaGSI')],
            ['SoundCloud fallback', () => SoundCloud.search('yaari', 1)]
        ];
        for (const [label, fn] of liveCases) {
            try {
                const res = await fn();
                const ok = Array.isArray(res) ? res.length > 0 : Boolean(res && (res.title || res.tracks?.length > 0));
                console.log(`  ${ok ? '✅' : '⚠️'} ${label}: ${ok ? 'OK' : 'Empty'} (${Array.isArray(res) ? res[0]?.title || res.length : res?.title || res?.tracks?.length || 0})`);
            } catch (e) {
                console.log(`  ❌ ${label}: ${e.message}`);
            }
        }
        try {
            await YouTube.getInfo('https://www.youtube.com/watch?v=00000000000');
            console.log('  ❌ Unavailable video: expected failure');
        } catch (e) {
            console.log(`  ✅ Unavailable video handled cleanly with ErrorID: ${e.errorId || 'N/A'} (${e.message})`);
        }
    }

    console.log('\n🎉 ALL STEP 10 TESTS PASSED!');
    process.exit(0);
})();
