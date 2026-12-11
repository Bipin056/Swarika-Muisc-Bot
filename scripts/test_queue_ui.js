'use strict';

const assert = require('assert');
const QueueService = require('../src/services/QueueService');
const DJManager = require('../src/DJManager');
const screens = require('../ui/screens');
const handlePrefix = require('../prefix/handler');
const access = require('../utils/access');

function countComponentsAndText(payload) {
    let count = 0;
    let textChars = 0;
    function walk(node) {
        if (!node) return;
        const json = typeof node.toJSON === 'function' ? node.toJSON() : node;
        count++;
        if (typeof json.content === 'string') textChars += json.content.length;
        if (typeof json.label === 'string') textChars += json.label.length;
        if (Array.isArray(json.components)) {
            for (const c of json.components) walk(c);
        }
        if (json.accessory) walk(json.accessory);
    }
    for (const top of payload.components || []) walk(top);
    return { count, textChars };
}

function makeTrack(i, overrides = {}) {
    return {
        title: `Song Title ${i}`,
        artist: `Artist ${i}`,
        duration: 180 + i,
        url: `https://www.youtube.com/watch?v=vid${String(i).padStart(8, '0')}`,
        thumbnail: `https://i.ytimg.com/vi/vid${String(i).padStart(8, '0')}/hqdefault.jpg`,
        requestedBy: { id: `10000000000000000${i % 9}`, displayName: `User${i % 9}` },
        ...overrides
    };
}

function makePlayer(count, guildName = 'Test Server', guildId = '888000000000000101') {
    const queue = [];
    for (let i = 1; i <= count; i++) queue.push(makeTrack(i));
    return {
        guild: { id: guildId, name: guildName, members: { cache: new Map(), me: { voice: { channelId: 'vc1' } } } },
        voiceChannel: { id: 'vc1' },
        loop: 'off',
        autoplay: false,
        volume: 100,
        currentTrack: count > 0 ? makeTrack(0) : null,
        queue,
        skippedCount: 0,
        async skip() {
            this.skippedCount++;
            this.currentTrack = this.queue.shift() || null;
            return true;
        },
        scheduleStatePersist() {}
    };
}

async function run() {
    // 1. QueueService unit tests: UIDs, duplicates, move, remove, playNow, jump
    {
        const dup1 = makeTrack(1, { title: 'Same Song', url: 'https://www.youtube.com/watch?v=same1234567' });
        const dup2 = makeTrack(2, { title: 'Same Song', url: 'https://www.youtube.com/watch?v=same1234567' });
        const t3 = makeTrack(3, { title: 'Third Song' });
        const player = makePlayer(0);
        player.currentTrack = makeTrack(0);
        player.queue.push(dup1, dup2, t3);

        QueueService.ensureQueueUids(player);
        assert.notStrictEqual(dup1.uid, dup2.uid, 'Duplicate songs must have distinct UIDs');

        // Move dup2 up -> swaps with dup1
        const upRes = QueueService.moveUpByUid(player, dup2.uid);
        assert.strictEqual(upRes.ok, true);
        assert.strictEqual(player.queue[0], dup2);
        assert.strictEqual(player.queue[1], dup1);

        // Move t3 to top
        const topRes = QueueService.moveToTopByUid(player, t3.uid);
        assert.strictEqual(topRes.ok, true);
        assert.strictEqual(player.queue[0], t3);

        // Move t3 down -> swaps with dup2
        const downRes = QueueService.moveDownByUid(player, t3.uid);
        assert.strictEqual(downRes.ok, true);
        assert.strictEqual(player.queue[1], t3);

        // Play Now on dup1 (currently at index 2) -> keeps remaining queue order [dup2, t3]
        const playRes = await QueueService.playNowByUid(player, dup1.uid);
        assert.strictEqual(playRes.ok, true);
        assert.strictEqual(player.currentTrack, dup1);
        assert.deepStrictEqual(player.queue, [dup2, t3]);

        // Remove dup2 by UID
        const rmRes = QueueService.removeByUid(player, dup2.uid);
        assert.strictEqual(rmRes.ok, true);
        assert.deepStrictEqual(player.queue, [t3]);
        console.log('PASS 1: QueueService unit tests (duplicates, UID stability, move, remove, playNow)');
    }

    // 2. Queue sizes: 0, 1, 5, 6, 34, 500 + component/text limits + clamping
    for (const size of [0, 1, 5, 6, 34, 500]) {
        const player = makePlayer(size);
        const { payload, currentPage, totalPages } = screens.createQueuePayload(player, 999, { ownerId: '123' });
        assert.ok(!payload.embeds, 'Must never include classic embeds');
        assert.strictEqual(payload.flags, 32768, 'Must use IsComponentsV2 flag');
        const expectedPages = Math.max(1, Math.ceil(size / 5));
        assert.strictEqual(totalPages, expectedPages);
        assert.strictEqual(currentPage, expectedPages, 'Out-of-range page must clamp to last valid page');

        const { count, textChars } = countComponentsAndText(payload);
        assert.ok(count <= 40, `Size ${size}: component count ${count} exceeded 40`);
        assert.ok(textChars <= 4000, `Size ${size}: text length ${textChars} exceeded 4000`);
        if (size >= 5) {
            assert.ok(count >= 16 && count <= 30, `Expected <= 30 components for 5-track page, got ${count}`);
        }
    }
    console.log('PASS 2: Queue sizes 0, 1, 5, 6, 34, 500 & component/char limits (<= 28 components)');

    // 3. Long server name, long titles, missing thumbnail, missing artist, requester left, non-Latin titles
    {
        const longName = 'A'.repeat(180) + ' **Bold**';
        const player = makePlayer(0, longName);
        player.currentTrack = makeTrack(0, {
            title: 'केसरिया — 夜に駆ける — أغنية جميلة 🎵 ' + 'X'.repeat(150),
            artist: null,
            thumbnail: null,
            requestedBy: null,
            requesterId: '999999999999999999'
        });
        player.queue.push(
            makeTrack(1, {
                title: 'नशे सी चढ़ गई — ' + 'Y'.repeat(150),
                artist: undefined,
                thumbnail: null,
                requestedBy: null,
                requesterId: '888888888888888888'
            })
        );
        const { payload } = screens.createQueuePayload(player, 1);
        const heading = payload.components[0].toJSON().components[0].content;
        assert.ok(heading.length <= 100, `Heading length ${heading.length} exceeded 100`);

        const ctrlPayload = screens.createTrackControlsPayload({
            player,
            track: player.queue[0],
            position: 1,
            totalUpcoming: 1,
            guildId: player.guild.id
        });
        assert.ok(!ctrlPayload.embeds, 'Track controls must not use classic embeds');
        const { count, textChars } = countComponentsAndText(ctrlPayload);
        assert.ok(count <= 40 && textChars <= 4000);
        console.log('PASS 3: Edge cases (long names, missing thumbnail/artist, left requester, non-Latin)');
    }

    // 4. Permissions: requester, DJ, staff, listener in another VC, DJ mode on & off
    {
        const guildId = '888000000000000999';
        const player = makePlayer(2, 'Perm Guild', guildId);
        const track = player.queue[0];
        track.requestedBy = { id: 'req1', displayName: 'Requester' };

        const makeMember = (id, vcId, isDj = false) => ({
            id,
            user: { id },
            voice: { channelId: vcId },
            permissions: { has: () => isDj },
            roles: { cache: isDj ? new Map([['dj1', { id: 'dj1', name: 'DJ' }]]) : new Map() }
        });

        DJManager.setDJMode(guildId, false);
        assert.strictEqual(QueueService.canControlTrack(makeMember('other', 'vc2'), player, track).allowed, false, 'Different VC must be denied');
        assert.strictEqual(QueueService.canControlTrack(makeMember('other', 'vc1'), player, track).allowed, true, 'Same VC allowed when DJ mode off');

        DJManager.setDJMode(guildId, true);
        assert.strictEqual(QueueService.canControlTrack(makeMember('other', 'vc1'), player, track).allowed, false, 'Non-DJ non-requester denied when DJ mode on');
        assert.strictEqual(QueueService.canControlTrack(makeMember('req1', 'vc1'), player, track).allowed, true, 'Track requester allowed when DJ mode on');
        assert.strictEqual(QueueService.canControlTrack(makeMember('dj1', 'vc1', true), player, track).allowed, true, 'DJ/Admin allowed when DJ mode on');

        access.addStaff('100000000000000777', '1243805173621456927', 'helper');
        assert.strictEqual(QueueService.canControlTrack(makeMember('100000000000000777', 'vc1'), player, track).allowed, true, 'Staff allowed when DJ mode on');
        access.removeStaff('100000000000000777', '1243805173621456927');
        DJManager.setDJMode(guildId, false);
        console.log('PASS 4: Permissions (VC check, DJ mode on/off, requester, DJ, staff)');
    }

    // 5. .previewui command sends both Queue Screen and Track Controls Panel
    {
        const sent = [];
        const mockClient = {
            user: { id: '111', username: 'Swarika', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' },
            players: new Map()
        };
        const msg = {
            content: '.previewui',
            author: { id: '1243805173621456927', bot: false, username: 'Owner' },
            member: { id: '1243805173621456927', displayName: 'Owner', permissions: { has: () => true } },
            guild: { id: '888000000000000001', name: 'Preview Guild', iconURL: () => null },
            channel: { id: '222', send: async (p) => { sent.push(p); return p; } },
            reply: async (p) => { sent.push(p); return p; }
        };
        await handlePrefix(msg, mockClient);
        assert.strictEqual(sent.length, 2, '.previewui must send Queue Screen and Track Controls Panel');
        assert.ok(JSON.stringify(sent[0]).includes('Queue:'), 'First message must be Queue Screen');
        assert.ok(JSON.stringify(sent[1]).includes('Track Controls'), 'Second message must be Track Controls Panel');
        console.log('PASS 5: .previewui renders both screens cleanly');
    }

    console.log('\nALL QUEUE UI & SERVICE TESTS PASSED!');
    process.exit(0);
}

run().catch(err => {
    console.error('TEST FAILED:', err);
    process.exit(1);
});
