/**
 * Swarika™ — UI Lint Gate (npm run lint:ui)
 * Checks user-facing code (commands/, prefix/, events/, handlers/, ui/, utils/) for:
 * - new EmbedBuilder
 * - fromLegacyEmbed
 * - raw <a?:name:id> emoji strings outside config/emojis.js
 * - raw :word: shortcodes in string literals
 */

const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const SCAN_DIRS = ['commands', 'prefix', 'events', 'handlers', 'ui', 'utils'];
const ALLOWED_EXCEPTIONS = new Set([
    'ui/components.js', // defines fromLegacyEmbed
    'utils/access.js',  // webhook embed only
    'utils/outgoingGuard.js' // guard fallback converter & regexes
]);

function walkJs(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walkJs(full));
        else if (e.isFile() && e.name.endsWith('.js')) out.push(full);
    }
    return out;
}

const violations = [];

for (const sub of SCAN_DIRS) {
    for (const file of walkJs(path.join(ROOT, sub))) {
        const rel = path.relative(ROOT, file).replace(/\\/g, '/');
        if (ALLOWED_EXCEPTIONS.has(rel)) continue;
        const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);

        lines.forEach((line, idx) => {
            const ln = idx + 1;
            const trimmed = line.trim();
            if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;

            if (/\bnew\s+EmbedBuilder\b/.test(line)) {
                violations.push({ type: 'EmbedBuilder', loc: `${rel}:${ln}`, line: trimmed.slice(0, 100) });
            }
            if (/\bfromLegacyEmbed\b/.test(line)) {
                violations.push({ type: 'fromLegacyEmbed', loc: `${rel}:${ln}`, line: trimmed.slice(0, 100) });
            }
            if (/<a?:[A-Za-z0-9_]+:[0-9]{15,}>/.test(line)) {
                violations.push({ type: 'RawEmojiID', loc: `${rel}:${ln}`, line: trimmed.slice(0, 100) });
            }
            // Check :word: shortcodes inside quotes (excluding URLs, customIds, timestamps)
            const strLiterals = [...line.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].map(m => m[2]);
            for (const s of strLiterals) {
                const cleaned = s
                    .replace(/<(?:a)?:[A-Za-z0-9_]+:\d{15,}>/g, '')
                    .replace(/<t:\d+(?::[A-Za-z])?>/g, '')
                    .replace(/https?:\/\/\S+/g, '')
                    .replace(/\b(np_action|staffpanel|team_confirm|team_cancel|team_page|tkt_action|spotify|search|mirror|q):[a-z0-9_:${}]+/gi, '')
                    .replace(/\$\{[^}]+\}:playlist:\$\{[^}]+\}/gi, '');
                const m = /:([A-Za-z][A-Za-z0-9_]{2,}):/.exec(cleaned);
                if (m) {
                    violations.push({ type: 'Shortcode', loc: `${rel}:${ln}`, line: `${m[0]} in ${trimmed.slice(0, 80)}` });
                }
            }
        });
    }
}

console.log(`UI Lint checked ${SCAN_DIRS.join(', ')}: ${violations.length} violation(s) found.`);
for (const v of violations.slice(0, 40)) {
    console.log(`  ❌ [${v.type}] ${v.loc} — ${v.line}`);
}
if (violations.length > 40) {
    console.log(`  ... and ${violations.length - 40} more.`);
}
process.exit(violations.length > 0 ? 1 : 0);
