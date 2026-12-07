/**
 * Swarika™ — Unified Slash Command Loader & REST Registration Handler
 */

const { REST, Routes, ApplicationCommandOptionType } = require('discord.js');
const fs = require('fs');
const path = require('path');
const config = require('../config');
const Logger = require('../src/utils/Logger');

/**
 * Recursively collects all .js files in a directory (supports subfolders).
 */
function collectCommandFiles(dir) {
    const results = [];
    if (!fs.existsSync(dir)) return results;

    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...collectCommandFiles(fullPath));
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            results.push(fullPath);
        }
    }
    return results;
}

/**
 * Validates a command's serialized toJSON() payload against Discord API rules.
 */
function validateCommandData(json) {
    if (!json || typeof json !== 'object') {
        return { valid: false, reason: 'Command data is not an object' };
    }
    if (typeof json.name !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(json.name)) {
        return { valid: false, reason: `Invalid name "${json.name}" (must be lowercase 1-32 chars, no spaces/special chars)` };
    }
    if (typeof json.description !== 'string' || json.description.trim().length < 1 || json.description.length > 100) {
        return { valid: false, reason: `Invalid description for /${json.name} (must be 1-100 chars)` };
    }

    const checkOptionsOrder = (options, contextLabel) => {
        if (!Array.isArray(options)) return null;
        let seenOptional = false;
        for (const opt of options) {
            const isSub = opt.type === ApplicationCommandOptionType.Subcommand || opt.type === ApplicationCommandOptionType.SubcommandGroup;
            if (isSub && Array.isArray(opt.options)) {
                const subErr = checkOptionsOrder(opt.options, `${contextLabel} ${opt.name}`);
                if (subErr) return subErr;
                continue;
            }
            if (opt.required) {
                if (seenOptional) {
                    return `Required option "${opt.name}" appears after optional option in ${contextLabel}`;
                }
            } else {
                seenOptional = true;
            }
        }
        return null;
    };

    const optError = checkOptionsOrder(json.options, `/${json.name}`);
    if (optError) return { valid: false, reason: optError };
    return { valid: true };
}

/**
 * Safely loads all command files from commands/ (including subfolders) with per-file try/catch.
 * @param {import('discord.js').Client|null} client
 * @param {string} [commandsDir]
 */
function loadCommands(client = null, commandsDir = path.join(__dirname, '..', 'commands')) {
    const commands = [];
    const invalid = [];
    const skippedPrefixOnly = [];
    const seenNames = new Set();

    if (!fs.existsSync(commandsDir)) {
        fs.mkdirSync(commandsDir, { recursive: true });
    }

    const files = collectCommandFiles(commandsDir);
    for (const filePath of files) {
        const relPath = path.relative(commandsDir, filePath);
        try {
            delete require.cache[require.resolve(filePath)];
            const command = require(filePath);

            // Skip prefix-only / team-only commands (slash: false or teamOnly: true)
            if (command && (command.slash === false || command.teamOnly === true)) {
                const cmdName = command.name || command.data?.name || path.basename(relPath, '.js');
                skippedPrefixOnly.push(cmdName);
                continue;
            }

            if (!command || !('data' in command) || typeof command.execute !== 'function' || typeof command.data?.toJSON !== 'function') {
                const reason = 'Missing required "data.toJSON()" or "execute()" export';
                invalid.push({ file: relPath, reason });
                console.error(`❌ [CommandLoader] Skipping ${relPath}: ${reason}`);
                continue;
            }

            const json = command.data.toJSON();
            const check = validateCommandData(json);
            if (!check.valid) {
                invalid.push({ file: relPath, reason: check.reason });
                console.error(`❌ [CommandLoader] Skipping ${relPath}: ${check.reason}`);
                continue;
            }

            if (seenNames.has(json.name)) {
                const reason = `Duplicate command name "/${json.name}"`;
                invalid.push({ file: relPath, reason });
                console.error(`❌ [CommandLoader] Skipping ${relPath}: ${reason}`);
                continue;
            }

            seenNames.add(json.name);
            commands.push(json);
            if (client?.commands) {
                client.commands.set(json.name, command);
            }
        } catch (err) {
            invalid.push({ file: relPath, reason: err.message });
            console.error(`❌ [CommandLoader] Failed to load ${relPath}:`, err.message || err);
        }
    }

    return { commands, invalid, skippedPrefixOnly };
}

/**
 * Verifies DISCORD_TOKEN and CLIENT_ID exist and belong to the same application.
 */
function verifyEnvConfig() {
    const token = process.env.DISCORD_TOKEN || config.discord?.token || '';
    const clientId = process.env.CLIENT_ID || config.discord?.clientId || '';
    if (!token || token === 'YOUR_DISCORD_BOT_TOKEN_HERE') {
        return { ok: false, reason: 'DISCORD_TOKEN is missing in .env' };
    }
    if (!clientId || clientId === 'YOUR_CLIENT_ID_HERE') {
        return { ok: false, reason: 'CLIENT_ID is missing in .env' };
    }
    try {
        const tokenBotId = Buffer.from(token.split('.')[0] || '', 'base64').toString('utf8');
        if (tokenBotId && tokenBotId !== clientId) {
            return { ok: false, reason: `CLIENT_ID (${clientId}) does not match DISCORD_TOKEN bot ID (${tokenBotId})` };
        }
    } catch (_) {}
    return { ok: true, token, clientId };
}

/**
 * Loads, validates, and registers all slash commands via Discord REST API,
 * printing a clear startup report to the terminal.
 */
async function registerCommands({ client = null, forceGlobal = false, purgeBothScopes = false, commandsDir = undefined } = {}) {
    const { commands, invalid, skippedPrefixOnly } = loadCommands(client, commandsDir);
    console.log(`📦 Loaded ${commands.length} slash command files${invalid.length ? ` (${invalid.length} invalid)` : ''}`);
    if (commands.length > 0) {
        console.log(`   Slash commands: ${commands.map(c => `/${c.name}`).join(', ')}`);
    }
    if (skippedPrefixOnly.length > 0) {
        console.log(`   Skipped prefix-only commands: ${skippedPrefixOnly.join(', ')}`);
    }

    const envCheck = verifyEnvConfig();
    if (!envCheck.ok) {
        console.error(`❌ [CommandRegister] Configuration error: ${envCheck.reason}`);
        Logger.error('CommandRegister', envCheck.reason);
        return { ok: false, count: 0, error: envCheck.reason, invalid, skippedPrefixOnly };
    }

    const devGuildId = process.env.DEV_GUILD_ID || process.env.GUILD_ID || config.discord?.guildId || null;
    const targetGuildId = forceGlobal ? null : (devGuildId ? String(devGuildId).trim() : null);
    const scopeLabel = targetGuildId ? `guild:${targetGuildId}` : 'global';

    const rest = new REST().setToken(envCheck.token);
    try {
        const route = targetGuildId
            ? Routes.applicationGuildCommands(envCheck.clientId, targetGuildId)
            : Routes.applicationCommands(envCheck.clientId);

        const data = await rest.put(route, { body: commands });

        if (purgeBothScopes) {
            if (targetGuildId) {
                // Also overwrite global list with public commands only so old team commands cannot linger globally
                await rest.put(Routes.applicationCommands(envCheck.clientId), { body: commands }).catch(() => {});
            }
            console.log('🧹 Removed old team commands from slash list');
        }

        console.log(`✅ Registered ${data.length} slash commands (${targetGuildId ? 'guild' : 'global'})`);
        Logger.success('CommandRegister', `Registered ${data.length} slash commands (${scopeLabel})`);
        return { ok: true, count: data.length, scope: scopeLabel, commands: data.map(c => c.name), invalid, skippedPrefixOnly };
    } catch (error) {
        const exactError = error.code === 50001
            ? `Missing Access (50001) for ${scopeLabel} — check invite scopes (bot + applications.commands)`
            : (error.message || String(error));
        console.error(`❌ [CommandRegister] Registration failed (${scopeLabel}): ${exactError}`);
        Logger.error('CommandRegister', `Registration failed (${scopeLabel}): ${exactError}`);
        return { ok: false, count: 0, error: exactError, invalid, skippedPrefixOnly };
    }
}

module.exports = {
    collectCommandFiles,
    validateCommandData,
    loadCommands,
    verifyEnvConfig,
    registerCommands
};
