# Contributing to Swarika

Thank you for contributing!

## Local Setup
1. Fork the repository and clone your fork.
2. Run `npm ci` (requires Node.js `>= 22.12.0`).
3. Copy `.env.example` to `.env` for local testing (never commit `.env`).

## Branch & Commit Style
- Create feature/fix branches from `main` (e.g. `feat/queue-filter`, `fix/vc-status`).
- Use clear commit messages (`feat: ...`, `fix: ...`, `docs: ...`, `chore: ...`).

## Adding a Command
1. Add your command to `commands/` (public slash) or `handlers/teamCommands.js` (prefix-only team command).
2. Include all required registry metadata (`description`, `usage`, `example`, `module`, `group`, `risk`, `keywords`, `slash`, `teamOnly`) in [handlers/commandRegistry.js](handlers/commandRegistry.js) or `TEAM_COMMANDS`.
3. Use Discord **Components V2** via [ui/components.js](ui/components.js) — never raw `EmbedBuilder` or `:word:` shortcodes, and import custom emojis only from [config/emojis.js](config/emojis.js).
4. Regenerate docs: `npm run docs:commands`.

## Pull Request Checklist
- [ ] `npm test` passes
- [ ] `npm run lint:ui` passes (no new `EmbedBuilder` or raw emoji IDs)
- [ ] `npm run docs:check` passes
- [ ] No secrets, tokens, or `database/*.json` files included
