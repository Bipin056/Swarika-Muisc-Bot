/**
 * Swarika™ — Optional Application Emoji Uploader
 * Reads emoji images from /assets/emojis (youtube.*, spotify.*, loading.*)
 * and uploads any missing ones to the Discord Application.
 *
 * Usage: node scripts/upload-emojis.js
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits } = require('discord.js');

const ASSETS_DIR = path.join(__dirname, '..', 'assets', 'emojis');
const ALLOWED_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);

async function main() {
    if (!fs.existsSync(ASSETS_DIR)) {
        console.log(`Directory not found: ${ASSETS_DIR}`);
        console.log('Create /assets/emojis with youtube.png, spotify.png, loading.gif (or .png) and re-run.');
        process.exit(0);
    }

    const files = fs.readdirSync(ASSETS_DIR).filter(f => ALLOWED_EXT.has(path.extname(f).toLowerCase()));
    if (files.length === 0) {
        console.log('No emoji image files found in /assets/emojis.');
        process.exit(0);
    }

    const client = new Client({ intents: [GatewayIntentBits.Guilds] });
    await client.login(process.env.DISCORD_TOKEN);
    await new Promise(resolve => (client.isReady() ? resolve() : client.once('clientReady', resolve)));

    const existing = await client.application.emojis.fetch();
    const existingNames = new Set(Array.from(existing.values()).map(e => e.name.toLowerCase()));

    for (const file of files) {
        const name = path.basename(file, path.extname(file)).toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 32);
        if (existingNames.has(name)) {
            console.log(`Skipping "${name}" (already exists on application)`);
            continue;
        }
        const attachment = path.join(ASSETS_DIR, file);
        const created = await client.application.emojis.create({ attachment, name });
        console.log(`Uploaded emoji "${created.name}" (${created.animated ? `<a:${created.name}:${created.id}>` : `<:${created.name}:${created.id}>`})`);
    }

    client.destroy();
    process.exit(0);
}

main().catch(err => {
    console.error('Emoji upload failed:', err);
    process.exit(1);
});
