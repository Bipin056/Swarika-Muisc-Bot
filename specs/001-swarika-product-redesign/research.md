# Phase 0 Research: Swarika — Complete Product Redesign

**Feature**: `001-swarika-product-redesign` | **Date**: 2026-12-13

## 1. Existing Codebase Baseline (Verified)

- **HTTP Server (`web/server.js`)**: Express `5.2.1` mounted from `index.js`, listening on `PORT || WEB_PORT || 3000`. Configured with `cookie-parser` (signed `httpOnly` `sameSite: 'lax'` cookies `swarika_user_id` / `bh_user_id`), CSRF `Origin` validation on state-changing `/api` requests, and an in-memory `120 req/min` per-IP rate limiter.
- **Current Views**: Static HTML/CSS/JS in `web/views/{index,features,commands,team,docs,status,dashboard,owner,privacy,terms}.html` and `web/public/{css/style.css,js/app.js,img/*}`. `/premium` redirects to `/`; `/support`, `/checkout`, `/payment`, `/billing` redirect to the Support Server Discord invite (`https://discord.gg/HmF4ysfae4`).
- **Session & Auth**:
  - `GET /auth/discord` sets `oauth_state` cookie and requests `identify guilds` scopes.
  - `GET /auth/callback` & `GET /auth/discord/callback` exchange the OAuth2 code, fetch `/users/@me` and `/users/@me/guilds`, persist to `db.data.users[id]`, and set signed cookies.
  - `GET /auth/dev/:userId` is gated by `NODE_ENV === 'development' && ALLOW_DEV_AUTH === 'true'`.
  - `GET /auth/logout` clears cookies and redirects to `/`.
  - `GET /api/me` returns `{ loggedIn, user, inSupportServer, individualNoPrefix, userStats, guilds, isOwner, isStaff }`.
- **Audio & Telemetry**:
  - `src/LavalinkManager.js` wraps `shoukaku` `4.3.0` and exposes `getState()`, `isNodeReady()`, `getStatus()` (including `nodeCount`, `nodeName`, `nodeState`, `stats`), `nodeLatencies`, and `nodeHealth`.
  - `discordClient.players` holds active guild players with `isPlaying`, `isPaused`, `volume`, `loopMode`, `autoplay`, `currentTrack`, `queue`.

## 2. Frontend Toolchain & Dependency Assessment

- **Decision**: Introduce a self-contained Vite + React 18/19 + TypeScript + Tailwind CSS build inside `web/client/`, outputting production bundles to `web/dist/` served by Express `web/server.js`.
- **Rationale**:
  - Preserves Express `5.2.1` as the single process, port, OAuth2 handler, and API host (no separate Next.js server process on VPS).
  - Enables owned `shadcn/ui` primitives (MIT), type-safe API DTOs, code-split routes (`/dashboard`, `/staff`, `/owner` lazy-loaded), and clean Tailwind design tokens.
- **Planned Dev/Client Dependencies (in `web/client/package.json` or root `devDependencies`, NOT installed during planning)**:
  - Core UI: `react`, `react-dom`, `react-router-dom`, `lucide-react`
  - Styling & Primitives: `tailwindcss`, `@tailwindcss/vite` (or `postcss`/`autoprefixer`), `clsx`, `tailwind-merge`, `class-variance-authority`, `@radix-ui/react-dialog`, `@radix-ui/react-select`, `@radix-ui/react-tabs`, `@radix-ui/react-switch`, `@radix-ui/react-tooltip`, `@radix-ui/react-slot`
  - Tooling: `vite`, `@vitejs/plugin-react`, `typescript`, `@types/react`, `@types/react-dom`
- **No Unnecessary Dependencies**: No Redux/MobX (lightweight React Context + fetch hooks), no Socket.io (native `EventSource` SSE + Express `res.write`), no Stripe SDK (per Scope Decision 3).

## 3. Design Repository Evaluation

| Source | License | Compatibility | Usage Decision |
| :--- | :--- | :--- | :--- |
| `shadcn-ui/ui` | MIT | React + Tailwind + Radix | Copy only needed primitives into `web/client/src/components/ui/`. |
| `origin-space/ui-experiments` | Free personal/commercial (no resale) | React + Tailwind + shadcn | Reference dashboard sidebar, dense metric strips, and hairline tables. |
| `markmead/hyperui` | MIT | Tailwind CSS HTML | Adapt clean header/footer/FAQ/docs structures without SaaS bloat. |
| `magicuidesign/magicui` | MIT (free tier) | React + Tailwind | Use sparingly (at most subtle status/transition accents). |
| `DavidHDev/react-bits` | MIT + Commons Clause (no UI kit resale) | React + Tailwind | Optional restrained list/row micro-interactions only. |
| `jaequery/sqrap` | Open-source reference | Design taxonomy | Visual pacing & editorial typography reference only. |
| `aceternity/ui` | Pro/Free license | Framer Motion + Tailwind | **Skip** (heavy glow/spotlight/3D effects conflict with Swarika aesthetic). |

## 4. SSE vs Polling Decision

- **Decision**: Native Server-Sent Events (`GET /api/guilds/:guildId/stream`) with automatic REST polling fallback (`GET /api/guilds/:guildId` every 5s when SSE errors/closes).
- **Rationale**: Zero extra npm packages, reuses existing `authMiddleware` + signed cookies, pushes track transitions/pause/volume changes immediately, and isolates SSE from the 120 req/min API rate-limit exhaustion caused by aggressive polling.

## 5. Unresolved Technical Risks

1. **Stale OAuth2 Guild List**: `req.user.guilds` is cached in `db.data.users[id]` at OAuth login time; if a user's Discord server permissions change mid-session, `this.discordClient?.guilds?.cache?.get(guildId)?.members?.fetch(req.user.id)` should be used as an authoritative live check when the bot is in the guild, falling back to `req.user.guilds` bitfield when offline/absent.
2. **Express 5 Wildcard Syntax**: Express 5 (`path-to-regexp` v8) requires named wildcard syntax (`/{*splat}` or middleware fallback) instead of bare `*` for SPA fallback routing.
3. **Windows/Linux VPS Path & Build Parity**: `web/dist/` must either be built during VPS deploy (`npm run web:build`) or fall back cleanly to `web/views/` if `web/dist/index.html` is absent.
