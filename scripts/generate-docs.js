/**
 * Swarika™ — Command Documentation Generator
 * Generates docs/COMMANDS.md and updates the command reference section in README.md
 * directly from handlers/commandRegistry.js.
 *
 * Usage:
 *   node scripts/generate-docs.js         (writes docs/COMMANDS.md & updates README.md)
 *   node scripts/generate-docs.js --check (exits 1 if docs are out of date)
 */

const fs = require('fs');
const path = require('path');
const registry = require('../handlers/commandRegistry');

const ROOT = path.join(__dirname, '..');
const DOCS_PATH = path.join(ROOT, 'docs', 'COMMANDS.md');
const README_PATH = path.join(ROOT, 'README.md');
const START_MARKER = '<!-- COMMANDS_TABLE_START -->';
const END_MARKER = '<!-- COMMANDS_TABLE_END -->';

function esc(s) {
    return String(s || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function buildCommandsMarkdown() {
    registry.build(true);
    const counts = registry.getCounts();
    const pubModules = registry.getPublicModules();
    const staffModules = registry.getStaffModules({ isOwner: true });

    const lines = [
        '# Complete Command Reference',
        '',
        `> Auto-generated from [commandRegistry.js](../handlers/commandRegistry.js) via \`npm run docs:commands\`. Do not edit manually.`,
        `> **Totals:** \`${counts.total}\` commands (\`${counts.publicCount}\` public, \`${counts.teamCount}\` team-only, \`${counts.slashCount}\` slash+prefix, \`${counts.prefixOnlyCount}\` prefix-only).`,
        '',
        '## Public Commands',
        ''
    ];

    for (const mod of pubModules) {
        lines.push(`### ${mod.emoji} ${mod.label} (${mod.commands.length})`);
        lines.push('');
        lines.push('| Command | Aliases | Usage | Description | Access | Type |');
        lines.push('|---|---|---|---|---|---|');
        for (const c of mod.commands) {
            const aliases = c.aliases?.length ? c.aliases.map(a => `\`${a}\``).join(', ') : '—';
            const type = c.slash ? 'Slash & Prefix' : 'Prefix-only';
            lines.push(`| \`${c.name}\` | ${aliases} | \`${esc(c.usage)}\` | ${esc(c.desc)} | ${esc(c.perms || 'Everyone')} | ${type} |`);
        }
        lines.push('');
    }

    lines.push('## Staff & Owner Commands (Prefix-Only + Team No-Prefix)');
    lines.push('');
    for (const mod of staffModules) {
        lines.push(`### ${mod.emoji} ${mod.label} (${mod.commands.length})`);
        lines.push('');
        lines.push('| Command | Aliases | Usage | Description | Access / Group | Type |');
        lines.push('|---|---|---|---|---|---|');
        for (const c of mod.commands) {
            const aliases = c.aliases?.length ? c.aliases.map(a => `\`${a}\``).join(', ') : '—';
            const who = c.ownerOnly ? 'Bot Owner only' : `Staff (\`${c.group || 'public'}\`)`;
            const type = c.group === 'public' ? 'Slash & Prefix' : 'Prefix-only (Team No-Prefix)';
            lines.push(`| \`${c.name}\` | ${aliases} | \`${esc(c.usage)}\` | ${esc(c.desc)} | ${who} | ${type} |`);
        }
        lines.push('');
    }

    return lines.join('\n');
}

function buildReadmeSection() {
    registry.build(true);
    const counts = registry.getCounts();
    const pubModules = registry.getPublicModules();
    const staffModules = registry.getStaffModules({ isOwner: true });

    const lines = [
        START_MARKER,
        `> Auto-generated from \`handlers/commandRegistry.js\` (\`${counts.total}\` total: \`${counts.publicCount}\` public, \`${counts.teamCount}\` team-only, \`${counts.slashCount}\` slash, \`${counts.prefixOnlyCount}\` prefix-only). Full details in [docs/COMMANDS.md](docs/COMMANDS.md).`,
        ''
    ];

    lines.push('<details open>');
    lines.push('<summary><strong>Public Commands by Module</strong></summary>\n');
    for (const mod of pubModules) {
        lines.push(`#### ${mod.emoji} ${mod.label} (${mod.commands.length})`);
        lines.push('| Command | Aliases | Usage | Description | Who | Type |');
        lines.push('|---|---|---|---|---|---|');
        for (const c of mod.commands) {
            const aliases = c.aliases?.length ? c.aliases.map(a => `\`${a}\``).join(', ') : '—';
            lines.push(`| \`${c.name}\` | ${aliases} | \`${esc(c.usage)}\` | ${esc(c.desc)} | ${esc(c.perms || 'Everyone')} | ${c.slash ? 'Slash + Prefix' : 'Prefix-only'} |`);
        }
        lines.push('');
    }
    lines.push('</details>\n');

    lines.push('<details>');
    lines.push('<summary><strong>Staff & Owner Commands (Prefix-Only & Team No-Prefix)</strong></summary>\n');
    for (const mod of staffModules) {
        lines.push(`#### ${mod.emoji} ${mod.label} (${mod.commands.length})`);
        lines.push('| Command | Usage | Description | Permission |');
        lines.push('|---|---|---|---|');
        for (const c of mod.commands) {
            const who = c.ownerOnly ? 'Owner-only' : `\`${c.group || 'public'}\``;
            lines.push(`| \`${c.name}\` | \`${esc(c.usage)}\` | ${esc(c.desc)} | ${who} |`);
        }
        lines.push('');
    }
    lines.push('</details>');
    lines.push(END_MARKER);
    return lines.join('\n');
}

const isCheck = process.argv.includes('--check');
const docsContent = buildCommandsMarkdown();
const readmeSection = buildReadmeSection();

if (isCheck) {
    const curDocs = fs.existsSync(DOCS_PATH) ? fs.readFileSync(DOCS_PATH, 'utf8') : '';
    const curReadme = fs.existsSync(README_PATH) ? fs.readFileSync(README_PATH, 'utf8') : '';
    const startIdx = curReadme.indexOf(START_MARKER);
    const endIdx = curReadme.indexOf(END_MARKER);
    const curSection = (startIdx !== -1 && endIdx !== -1) ? curReadme.slice(startIdx, endIdx + END_MARKER.length) : '';

    if (curDocs.trim() !== docsContent.trim() || curSection.trim() !== readmeSection.trim()) {
        console.error('❌ Command docs are out of date! Run "npm run docs:commands" to regenerate.');
        process.exit(1);
    }
    console.log('✅ Command docs (docs/COMMANDS.md & README.md) are up to date.');
    process.exit(0);
}

const docsDir = path.dirname(DOCS_PATH);
if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
fs.writeFileSync(DOCS_PATH, docsContent, 'utf8');

if (fs.existsSync(README_PATH)) {
    let readme = fs.readFileSync(README_PATH, 'utf8');
    const s = readme.indexOf(START_MARKER);
    const e = readme.indexOf(END_MARKER);
    if (s !== -1 && e !== -1) {
        readme = readme.slice(0, s) + readmeSection + readme.slice(e + END_MARKER.length);
        fs.writeFileSync(README_PATH, readme, 'utf8');
    }
}
console.log('✅ Regenerated docs/COMMANDS.md and updated README.md.');
