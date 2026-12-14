# Quickstart, Build, Deployment & Rollback Guide

**Feature**: `001-swarika-product-redesign` | **Date**: 2026-12-13

## 1. Local Development Workflow

1. **Bot + Express API Server** (terminal 1):
   - Runs on `http://localhost:3000` (or `PORT` / `WEB_PORT`).
   - Command: `npm start`
2. **Vite Frontend Dev Server** (terminal 2, during Phase 2+ implementation):
   - Runs inside `web/client/` on `http://localhost:5173`.
   - `vite.config.ts` proxies `/api/*`, `/auth/*`, `/health`, `/invite`, `/img/*`, `/checkout`, `/payment`, `/billing` to `http://localhost:3000`.
3. **Production Build**:
   - `npm run web:build` runs `vite build` inside `web/client/` and outputs compiled static assets into `web/dist/`.
   - Express (`web/server.js`) serves `web/dist/` when `web/dist/index.html` exists, with fallback to legacy `web/views/*.html` if `web/dist/` is not built.

## 2. Rollback Strategy

- Because `web/server.js` retains `web/views/*.html` and `web/public/` untouched during rollout, setting `USE_LEGACY_WEB=true` (or removing `web/dist/`) immediately restores the legacy static HTML pages without touching the Discord bot, OAuth2, or JSON databases.

## 3. Regression & Quality Gates (Every Phase)

1. `npm test` (`node --check index.js` + syntax checks on modified backend files)
2. `node scripts/test_step8l_autodiscover.js` (command registry & help integrity)
3. `npm run docs:check` (command documentation sync)
4. `npm run lint:ui` (Discord Components V2 linter)
5. `npm run web:build` (TypeScript typecheck + Vite production bundle)
6. Automated API authorization & SSE integration test (`scripts/test_web_security.js`):
   - Verifies `401` / `403` on `/api/guilds/:guildId`, `/api/guilds/:guildId/stream`, `/api/guilds/:guildId/*`, `/api/staff/*`, and `/api/owner/*`.
   - Verifies `GuildSettingsManager` backward compatibility and persistence.
