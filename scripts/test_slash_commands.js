/**
 * Swarika™ — Complete Slash Command Validation & Execution Test Suite
 * Validates toJSON() schema and executes every command in commands/*.js.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const { loadCommandDefinitions, validateCommandData, verifyTokenAndClientId } = require('../src/commandLoader');
const { loadCommands } = require('../handlers/registerCommands');
const os = require('os');

async function run() {
    console.log('=== Slash Command Validation & Execution Suite ===\n');

    // 1. Verify .env token/clientId alignment
    const cfg = verifyTokenAndClientId();
    assert.strictEqual(cfg.ok, true, cfg.reason || 'Token/ClientID mismatch');
    console.log('  ✅ .env DISCORD_TOKEN and CLIENT_ID match');

    // 2. Validate public slash commands and confirm team-only commands are skipped
    const { commands, invalid, skippedPrefixOnly } = loadCommands(null);
    assert.strictEqual(invalid.length, 0, `Invalid commands found: ${JSON.stringify(invalid)}`);
    assert(skippedPrefixOnly.includes('shelp') && skippedPrefixOnly.includes('staff'), 'shelp and staff must be skipped from slash registration');
    assert(!commands.some(c => c.name === 'shelp' || c.name === 'staff'), 'shelp and staff must NEVER be in slash list');
    assert.strictEqual(commands.length, 25, `Expected 25 public slash commands, got ${commands.length}`);
    console.log(`  ✅ All ${commands.length} public slash commands validated; skipped prefix-only: ${skippedPrefixOnly.join(', ')}`);

    // 3. Execute every slash command with a mocked V2-aware interaction
    const commandsDir = path.join(__dirname, '..', 'commands');
    const files = fs.readdirSync(commandsDir).filter(f => f.endsWith('.js')).sort().filter(f => {
        const mod = require(path.join(commandsDir, f));
        return mod.slash !== false && mod.teamOnly !== true;
    });

    const mockPlayer = {
        guild: { id: 'g_1', name: 'Test Guild' },
        voiceChannel: { id: 'vc_1', name: 'General' },
        textChannel: { id: 'tc_1', send: async () => null },
        currentTrack: {
            title: 'Test Song',
            artist: 'Test Artist',
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            duration: 213,
            thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
        },
        queue: [{ title: 'Queued 1', duration: 180 }, { title: 'Queued 2', duration: 190 }],
        previousTracks: [{ title: 'Prev 1', duration: 170 }],
        volume: 80,
        loop: false,
        shuffle: false,
        autoplay: false,
        currentFilter: null,
        is247: false,
        skip: async () => true,
        playPrevious: async () => true,
        seek: async () => true,
        setLoop: (m) => { mockPlayer.loop = m; },
        shuffleQueue: () => true,
        setVolume: (v) => { mockPlayer.volume = v; return v; },
        setFilter: async (f) => ({ success: true, filter: f === 'off' ? null : f }),
        connect: async () => true
    };

    const mockClient = {
        user: { id: '300000000000000001', tag: 'Swarika#6938', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' },
        ws: { ping: 42 },
        uptime: 120000,
        guilds: { cache: new Map([['g_1', { id: 'g_1', name: 'Test Guild' }]]) },
        players: new Map([['g_1', mockPlayer]]),
        commands: new Map()
    };

    const results = [];
    for (const file of files) {
        const cmd = require(path.join(commandsDir, file));
        const name = cmd.data.name;
        const responses = [];

        const mockInteraction = {
            commandName: name,
            client: mockClient,
            user: { id: '100000000000000001', tag: 'Tester#0001' },
            guild: {
                id: 'g_1',
                name: 'Test Guild',
                ownerId: '100000000000000001',
                iconURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png',
                members: {
                    me: {
                        id: '300000000000000001',
                        voice: { channel: { id: 'vc_1', name: 'General' }, channelId: 'vc_1' }
                    }
                }
            },
            channel: { id: 'tc_1', send: async () => null },
            member: {
                id: '100000000000000001',
                user: { id: '100000000000000001' },
                permissions: { has: () => true },
                roles: { cache: new Map() },
                voice: {
                    channel: {
                        id: 'vc_1',
                        name: 'General',
                        permissionsFor: () => ({ has: (perm) => true })
                    }
                }
            },
            deferred: false,
            replied: false,
            options: {
                getString: (k) => {
                    if (k === 'query') return 'never gonna give you up';
                    if (k === 'position') return '1:00';
                    if (k === 'mode') return 'track';
                    if (k === 'preset') return 'bassboost';
                    if (k === 'status') return 'on';
                    if (k === 'value') return '!';
                    if (k === 'category') return 'music';
                    return 'test';
                },
                getInteger: (k) => (k === 'level' ? 75 : 1),
                getRole: () => ({ id: 'role_1', name: 'DJ' }),
                getChannel: () => ({ id: 'tc_1', name: 'music' }),
                getSubcommand: () => 'show',
                getFocused: () => 'blinding'
            },
            deferReply: async () => { mockInteraction.deferred = true; },
            reply: async (payload) => { mockInteraction.replied = true; responses.push(payload); return payload; },
            editReply: async (payload) => { responses.push(payload); return payload; },
            followUp: async (payload) => { responses.push(payload); return payload; }
        };

        try {
            await cmd.execute(mockInteraction, mockClient);
            assert(responses.length > 0, `/${name} produced no response`);
            const last = responses[responses.length - 1];
            assert((last.flags & MessageFlags.IsComponentsV2) === MessageFlags.IsComponentsV2, `/${name} missing IsComponentsV2 flag`);
            assert.strictEqual(last.content, undefined, `/${name} must not send content with IsComponentsV2`);
            assert.strictEqual(last.embeds, undefined, `/${name} must not send embeds with IsComponentsV2`);
            results.push({ name, status: 'PASS' });
        } catch (err) {
            results.push({ name, status: 'FAIL', error: err.message });
        }
    }

    for (const r of results) {
        console.log(`  ${r.status === 'PASS' ? '✅' : '❌'} /${r.name}: ${r.status}${r.error ? ' — ' + r.error : ''}`);
    }

    const failed = results.filter(r => r.status !== 'PASS');
    if (failed.length > 0) {
        throw new Error(`${failed.length} slash command(s) failed`);
    }

    // 4. Broken command file & invalid option order isolation check
    const djsPath = path.join(process.cwd(), 'node_modules', 'discord.js').replace(/\\/g, '/');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarika-cmd-test-'));
    fs.writeFileSync(path.join(tmpDir, 'valid.js'), `const { SlashCommandBuilder } = require('${djsPath}'); module.exports = { data: new SlashCommandBuilder().setName('validtest').setDescription('Valid test'), execute: async () => {} };`);
    fs.writeFileSync(path.join(tmpDir, 'broken.js'), 'this is invalid syntax ((( ;');
    fs.writeFileSync(path.join(tmpDir, 'badorder.js'), `const { SlashCommandBuilder } = require('${djsPath}'); module.exports = { data: new SlashCommandBuilder().setName('badorder').setDescription('Bad').addStringOption(o => o.setName('opt').setDescription('o').setRequired(false)).addStringOption(o => o.setName('req').setDescription('r').setRequired(true)), execute: async () => {} };`);
    const iso = loadCommands(null, tmpDir);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.strictEqual(iso.commands.length, 1, 'Valid command must still load when sibling fails');
    assert.strictEqual(iso.invalid.length, 2, 'Broken and invalid-order files must be skipped');
    console.log('  ✅ Broken-file & invalid-option isolation check: PASS');

    console.log(`\n🎉 ALL ${results.length} SLASH COMMANDS PASSED!`);
}

run().catch(err => {
    console.error('❌ Slash command suite failed:', err);
    process.exit(1);
});
