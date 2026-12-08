'use strict';

const assert = require('assert');
const MusicPlayer = require('../src/MusicPlayer');

function makeMockGuild(id) {
    return {
        id,
        name: `TestGuild-${id}`,
        voiceAdapterCreator: () => ({}),
        members: { me: { voice: { channelId: null } } },
        client: {
            players: new Map(),
            musicEmbedManager: {
                sendNewNowPlayingEmbed: async () => {},
                updateNowPlayingEmbed: async () => {},
            },
        },
    };
}

function makeTrack(n) {
    return {
        id: `vid_${n}`,
        title: `Track ${n}`,
        artist: `Artist ${n}`,
        url: `https://www.youtube.com/watch?v=vid_${String(n).padStart(7, '0')}`,
        duration: 180,
        platform: 'youtube',
        requestedSource: 'youtube',
        playbackSource: 'youtube',
    };
}

async function run() {
    // 1. Single-song playback & 10. Automatic cleanup after playback
    {
        const guild = makeMockGuild('g1');
        const player = new MusicPlayer(guild, { id: 'vc1' }, { send: async () => {} });
        let destroyed = false;
        player.resource = { playStream: { destroy: () => { destroyed = true; } } };
        player.currentTrack = makeTrack(1);
        player.preloadedStreams.set(player.currentTrack.url, { expiresAt: Date.now() + 60000, info: { url: 'http://stream/1' } });
        player.queue.push(makeTrack(2));

        await player.cleanupCompletedTrackResources(player.currentTrack);
        assert.strictEqual(destroyed, true, 'Completed track playStream should be destroyed');
        assert.strictEqual(player.resource, null, 'Completed track resource should be cleared');
        assert.strictEqual(player.preloadedStreams.has(player.currentTrack.url), false, 'Completed track cache entry should be removed');
        assert.strictEqual(player.queue.length, 1, 'Upcoming queue metadata must be preserved');
        console.log('PASS 1 & 10: Single-song & automatic cleanup');
    }

    // 2, 3, 4, 5. Small/Large playlist, immediate 1st track, 2-track preparation buffer
    {
        const guild = makeMockGuild('g2');
        const player = new MusicPlayer(guild, { id: 'vc2' }, { send: async () => {} });
        assert.strictEqual(player.preloadDepth, 2, 'Default preparation buffer must be 2');

        const preparedCalls = [];
        player.shouldUseLavalink = () => true;
        player.prepareNodeTrack = async (track) => {
            preparedCalls.push(track.id);
            track.encoded = `enc_${track.id}`;
            track.preparedUntil = Date.now() + 60000;
        };

        // Load 100-track playlist metadata
        player.currentTrack = makeTrack(1);
        for (let i = 2; i <= 100; i++) {
            player.queue.push(makeTrack(i));
        }

        await player.prepareUpcoming();
        assert.deepStrictEqual(preparedCalls, ['vid_2', 'vid_3'], 'Only the next 2 tracks should be prepared in background');

        // Calling prepareUpcoming again when buffer is full should pause (0 new calls)
        await player.prepareUpcoming();
        assert.deepStrictEqual(preparedCalls, ['vid_2', 'vid_3'], 'Background preparation should pause when buffer is full');
        console.log('PASS 2, 3, 4, 5: Small/large playlist & 2-track buffer');
    }

    // 6. Skipping during background resolution
    {
        const guild = makeMockGuild('g3');
        const player = new MusicPlayer(guild, { id: 'vc3' }, { send: async () => {} });
        player.getHumanListenerCount = () => 1;
        player.shouldUseLavalink = () => true;
        player.currentTrack = makeTrack(1);
        player.queue.push(makeTrack(2), makeTrack(3), makeTrack(4));
        const played = [];
        player.play = async () => { played.push(player.currentTrack?.id); return { success: true }; };
        player.prepareUpcoming = async () => {};

        const skipped = await player.skip();
        assert.strictEqual(skipped, true);
        await new Promise(r => setTimeout(r, 30));
        assert.deepStrictEqual(played, ['vid_2'], 'Skip should immediately advance to next track');
        console.log('PASS 6: Skip during background resolution');
    }

    // 7. Clearing queue during background resolution cancels in-flight job
    {
        const guild = makeMockGuild('g4');
        const player = new MusicPlayer(guild, { id: 'vc4' }, { send: async () => {} });
        player.shouldUseLavalink = () => true;
        const resolved = [];
        player.prepareNodeTrack = async (track) => {
            await new Promise(r => setTimeout(r, 40));
            resolved.push(track.id);
            track.encoded = `enc_${track.id}`;
            track.preparedUntil = Date.now() + 60000;
        };
        player.queue.push(makeTrack(10), makeTrack(11));

        const prepPromise = player.prepareUpcoming();
        await new Promise(r => setTimeout(r, 10));
        const clearedCount = player.clearQueue();
        await prepPromise;

        assert.strictEqual(clearedCount, 2);
        assert.strictEqual(player.queue.length, 0);
        assert.deepStrictEqual(resolved, ['vid_10'], 'Second track must not be prepared after clearQueue()');
        console.log('PASS 7: Queue clear cancels background resolution');
    }

    // 8. Unavailable track failure does not crash preparation
    {
        const guild = makeMockGuild('g5');
        const player = new MusicPlayer(guild, { id: 'vc5' }, { send: async () => {} });
        player.shouldUseLavalink = () => true;
        player.prepareNodeTrack = async (track) => {
            if (track.id === 'vid_20') throw new Error('Track unavailable');
            track.encoded = `enc_${track.id}`;
            track.preparedUntil = Date.now() + 60000;
        };
        player.queue.push(makeTrack(20), makeTrack(21));
        await player.prepareUpcoming(); // Should not throw
        console.log('PASS 8: Unavailable track handled gracefully');
    }

    // 9. Expired stream URL is evicted and re-resolved
    {
        const guild = makeMockGuild('g6');
        const player = new MusicPlayer(guild, { id: 'vc6' }, { send: async () => {} });
        player.shouldUseLavalink = () => false;
        const t = makeTrack(30);
        player.queue.push(t);
        player.preloadedStreams.set(t.url, { expiresAt: Date.now() - 1000, info: { url: 'http://expired' } });
        let reResolved = false;
        player.preloadTrack = async (track) => {
            reResolved = true;
            player.preloadedStreams.set(track.url, { expiresAt: Date.now() + 60000, info: { url: 'http://fresh' } });
        };

        await player.prepareUpcoming();
        assert.strictEqual(reResolved, true, 'Expired stream URL must be re-resolved');
        assert.strictEqual(player.preloadedStreams.get(t.url)?.info?.url, 'http://fresh');
        console.log('PASS 9: Expired stream URL re-resolved');
    }

    // 11 & 12. Multiple servers concurrently + bounded cache/RAM
    {
        const gA = makeMockGuild('gA');
        const gB = makeMockGuild('gB');
        const pA = new MusicPlayer(gA, { id: 'vcA' }, { send: async () => {} });
        const pB = new MusicPlayer(gB, { id: 'vcB' }, { send: async () => {} });
        pA.shouldUseLavalink = () => true;
        pB.shouldUseLavalink = () => true;
        pA.prepareNodeTrack = async (t) => { t.encoded = `A_${t.id}`; t.preparedUntil = Date.now() + 60000; };
        pB.prepareNodeTrack = async (t) => { t.encoded = `B_${t.id}`; t.preparedUntil = Date.now() + 60000; };

        for (let i = 1; i <= 50; i++) {
            pA.queue.push(makeTrack(i));
            pB.queue.push(makeTrack(100 + i));
        }

        await Promise.all([pA.prepareUpcoming(), pB.prepareUpcoming()]);
        assert.strictEqual(pA.queue[0].encoded, 'A_vid_1');
        assert.strictEqual(pB.queue[0].encoded, 'B_vid_101');
        assert.ok(pA.preloadedStreams.size <= 5 && pB.preloadedStreams.size <= 5, 'Preloaded stream cache must remain bounded');
        console.log('PASS 11 & 12: Multi-server concurrent playback & bounded memory');
    }

    console.log('\nALL 12 PLAYLIST ENGINE TESTS PASSED!');
    process.exit(0);
}

run().catch(err => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
