# Implementation Plan: Swarika — Complete Product Redesign

**Branch**: `001-swarika-product-redesign` | **Date**: 2026-12-13 | **Spec**: [spec.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/spec.md)
**Input**: Feature specification and Session `2026-12-13` clarification decisions from `specs/001-swarika-product-redesign/spec.md`.

---

## Summary

Incremental product redesign of **Swarika** (`Lilly-Music` repository) uniting three cohesive web surfaces—the **Public Website**, the 7-section **Customer Dashboard** (`/dashboard`), and the strict **Owner Operations Portal** (`/owner`) plus dedicated **Staff Portal** (`/staff`)—under the **"Studio Mastering Console"** design system. The existing Express `5.2.1` backend (`web/server.js`), Discord.js `v14` + `Lavalink v4` (`shoukaku`) audio runtime, OAuth2 session pipeline, and `database/` JSON persistence managers are preserved without breaking changes.

---

## Technical Context

**Backend Runtime**: Node.js `>=22.12.0` (CommonJS), Express `5.2.1` (`web/server.js`)
**Bot & Audio Stack**: `discord.js` `^14.28.1`, `shoukaku` `4.3.0` (`Lavalink v4`), `@discordjs/voice` `^0.19.2`, `youtube-dl-exec`, `ffmpeg-static`
**Frontend Stack (Planned in `web/client/`)**: React 18/19 + TypeScript + Vite + Tailwind CSS + owned `shadcn/ui` primitives (`@radix-ui/*`, `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`)
**Storage**: Local JSON persistence (`database/*.json` via `PlatformDatabase`, `GuildSettingsManager`, `DJManager`, `EntitlementManager`, `PremiumManager`, `CustomBrandingManager`, `npGrants`, `botState`, `utils/access.js`, `AuthorizationManager`)
**Testing & Verification**: `npm test`, `node scripts/test_step8l_autodiscover.js`, `npm run docs:check`, `npm run lint:ui`, `npm run web:build`, plus new `scripts/test_web_security.js`
**Target Platform**: Windows dev & Linux 24/7 VPS production

---

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked post-design.*

1. **Principle I (Preserve Existing Architecture & Working Features)**: PASS — Express `web/server.js`, all `/api/*` endpoints, Discord OAuth2, `database/` JSON managers, and Discord bot commands/audio pipelines remain intact. Legacy `web/views/` stays as a safe rollback fallback (`USE_LEGACY_WEB=true`).
2. **Principle II (Playback Reliability & Error Recovery)**: PASS — Dashboard playback actions invoke existing `player` methods via `POST /api/guilds/:guildId/player`; SSE stream reads state non-invasively with automatic REST polling fallback.
3. **Principle III (Resource Efficiency & Non-Blocking Runtime)**: PASS — SSE streams cap at 3 concurrent connections per user, diff/throttle snapshots (`<= 1/sec`), use 25s heartbeats, clean up listeners on `close`, and `GuildSettingsManager` preserves debounced async writes (`100ms`).
4. **Principle IV (UI & Permission Integrity)**: PASS — Server-side Discord guild permission checks (`owner` / `ADMINISTRATOR` `0x8` / `MANAGE_GUILD` `0x20` / Bot Owner) enforced on all read, SSE, and write guild routes; `/staff` gated by `access.isTeam()`; `/owner` strictly gated by `AuthorizationManager.isBotOwner()`.
5. **Principle V (Verification & Observability)**: PASS — Automated security/auth/settings test suite (`scripts/test_web_security.js`), audit logging on owner/staff mutations, and all existing CI checks preserved.

---

## 1. System Architecture

```text
+-------------------------------------------------------------------+
| Browser (Desktop / Laptop / Tablet / Mobile >= 360px)             |
|   Public (/, /features, /premium, /docs, /support, /status, ...)  |
|   Customer (/dashboard) | Staff (/staff) | Owner (/owner)         |
+--------------------------+----------------------------------------+
                           | HTTPS + Signed Cookies + SSE + REST
+--------------------------v----------------------------------------+
| Express 5.2.1 (web/server.js)                                     |
|  - Serves Vite bundle from web/dist/ (fallback: web/views/)       |
|  - Preserves /auth/*, /invite, /img/*, /checkout|/payment|/billing|
|  - Rate Limiter (120/min/IP) + CSRF Origin Check + authMiddleware |
|  - Strict RBAC: canManageGuild(), requireStaff(), requireBotOwner |
|  - SSE Stream: GET /api/guilds/:guildId/stream                    |
+--------------------------+----------------------------------------+
                           | In-Process References
+--------------------------v----------------------------------------+
| Discord.js Client + LavalinkManager (Shoukaku) + JSON Managers    |
|  - discordClient.guilds / players                                 |
|  - LavalinkManager.getStatus() / nodeLatencies / nodeHealth       |
|  - GuildSettingsManager, DJManager, EntitlementManager, botState  |
+-------------------------------------------------------------------+
```

---

## 2. Frontend Architecture (`web/client/`)

### Directory Structure
```text
web/client/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts               # Proxy /api, /auth, /health, /invite, /img -> :3000; outDir: ../dist
└── src/
    ├── main.tsx
    ├── App.tsx                  # React Router with lazy-loaded /dashboard, /staff, /owner
    ├── index.css                # Tailwind + Swarika Studio Mastering Console CSS tokens
    ├── lib/
    │   ├── utils.ts             # cn() helper
    │   └── api.ts               # Typed fetch wrapper, CSRF/401/403 handling, SSE helper
    ├── context/
    │   └── AuthContext.tsx      # Hydrates GET /api/me, exposes user, guilds, isStaff, isOwner, logout()
    ├── components/
    │   ├── ui/                  # Owned shadcn/ui primitives (Button, Badge, Card, Tabs, Select, Switch, Dialog, Table, Sheet, Tooltip)
    │   ├── layout/              # PublicNavbar, MobileDrawer, Footer, DashboardShell, PortalGuard
    │   └── domain/              # GuildSelector, PlayerDeck, QueueList, StatusBadge, StateEmpty/Error/Loading
    └── pages/
        ├── public/              # HomePage, FeaturesPage, PremiumPage, DocsPage, SupportPage, StatusPage, CommandsPage, LoginPage, LegalPage
        ├── dashboard/           # OverviewTab, ServersTab, MusicConfigTab, PlaybackTab, PremiumTab, ActivityTab, SettingsTab
        ├── staff/               # StaffPortalPage (No-Prefix, Blacklist, Users, Servers, Players, Bot Control, Logs, Announce)
        └── owner/               # OwnerPortalPage (Bot Ops, Audio Infra, Guild Mgmt, Premium Mgmt, Monitoring)
```

### State Management & API Client
- **Auth & Session**: Single `AuthContext` hydrated once from `GET /api/me`, refreshed on demand; route guards redirect unauthenticated users to `/login` and show clear `403` screens if unauthorized.
- **Data Fetching**: Lightweight custom `useApiQuery` / `useApiMutation` hooks with explicit `{ loading, error, data, refetch }` states—every async view renders dedicated loading skeletons, empty states, and actionable retry error banners.
- **Express Integration**: `web/server.js` serves `express.static(path.join(__dirname, 'dist'))` before `public/` when `web/dist/index.html` exists and `USE_LEGACY_WEB !== 'true'`, with an Express 5 middleware fallback serving `web/dist/index.html` for non-API/non-auth GET routes.

---

## 3. Backend, API Contracts & Discord Authorization

Full endpoint specifications are documented in [contracts/api-contracts.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/contracts/api-contracts.md). Key hardening changes in `web/server.js`:
1. **`canManageGuild` Guard**: Applied to `GET /api/guilds/:guildId`, `GET /api/guilds/:guildId/stream`, and all `POST /api/guilds/:guildId/*` routes. Validates live guild member permissions (`PermissionFlagsBits.Administrator` / `ManageGuild` / `ownerId`) via `discordClient` when bot is in guild, falling back to OAuth bitfield `(BigInt(permissions) & 0x28n) !== 0n || owner` or `authManager.isBotOwner()`. Never trusts frontend flags.
2. **Permission Freshness & Revocation**: Live `guild.members.fetch(req.user.id)` catches mid-session Discord role/permission revocations immediately when the bot is present.
3. **New Endpoints**:
   - `POST /auth/logout`: JSON logout for SPA.
   - `GET /api/guilds/:guildId/stream`: SSE live player & queue stream.
   - `GET /api/owner/telemetry`: Strictly `requireBotOwner`-gated live Discord, Lavalink node stats (`nodeLatencies`, `nodeHealth`, `stats`), process RSS/uptime, and `botState` logs.
4. **Input Validation**: Validate snowflakes (`/^\d{15,22}$/`), clamp `defaultVolume` (`0..100`), validate `defaultLoop` (`off | track | queue`), cap channel arrays at `50` unique IDs, and reject malformed payloads with `400`.

---

## 4. Playback & SSE Architecture

1. **Connection**: Authenticated client opens `new EventSource('/api/guilds/${guildId}/stream')`. Server runs `authMiddleware` + `canManageGuild`; returns `401`/`403` before upgrading to `text/event-stream`.
2. **Initial Snapshot**: Immediately emits `event: snapshot` containing `PlayerSnapshot` (or `null` if idle).
3. **Event-Driven Updates**: A lightweight `1000ms` change-detector loop (or player event hook) compares serialized player state digest (`isPlaying|isPaused|volume|loopMode|autoplay|trackUrl|queueLength`) and writes `event: snapshot` only on state changes.
4. **Heartbeat & Limits**: Writes `: heartbeat\n\n` every `25s`; enforces max `3` concurrent SSE connections per `userId` (`429` if exceeded); cleans up timers and connection Map entries on `req.on('close')`.
5. **Fallback**: If `EventSource` errors 3 consecutive times, frontend automatically switches to `5000ms` REST polling via `GET /api/guilds/:guildId` with a visible status indicator.

---

## 5. Data Model & Backward Compatibility

Documented in [data-model.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/data-model.md). `src/GuildSettingsManager.js` adds `allowedChannels: []`, `restrictedChannels: []`, `defaultAutoplay: false`, and `defaultLoop: 'off'` at read-time defaults in `getSettings(guildId)` plus typed getters/setters (`setAllowedChannels`, `setRestrictedChannels`, `setDefaultAutoplay`, `setDefaultLoop`), preserving all existing `database/guildSettings.json` records without migration. `src/MusicPlayer.js` reads `defaultAutoplay` and `defaultLoop` (`'off'` -> `false`) on guild player initialization while preserving explicit runtime and `PlayerStateManager` overrides.

---

## 6. Security Architecture

- **OAuth2 & Sessions**: `oauth_state` nonce cookie on `/auth/discord`; signed `httpOnly` `sameSite: 'lax'` cookies (`swarika_user_id`); `NODE_ENV === 'development' && ALLOW_DEV_AUTH === 'true'` gate on `/auth/dev/:userId`.
- **CSRF & Rate Limiting**: Existing `Origin`/`Host` check on mutating `/api/*` requests + 120 req/min/IP rate limiter (SSE `/stream` exempted after initial auth handshake so heartbeats/reconnects don't trip REST limits, while capped at 3 concurrent streams/user).
- **Portal Isolation**: `/dashboard` (authenticated Discord user + per-guild `canManageGuild`), `/staff` (`access.isTeam()` + per-group `requireGroup`), `/owner` (`AuthorizationManager.isBotOwner()` / `access.isOwner()`).
- **Audit & Secrets**: All owner/staff mutations emit `botState.recordAudit(...)` / `db.addAuditLog(...)`. Client bundle and APIs never read or return `DISCORD_TOKEN`, `CLIENT_SECRET`, `SESSION_SECRET`, or `.env` entries.

---

## 7. Design System ("Studio Mastering Console")

- **Foundation**: Owned `shadcn/ui` primitives (MIT) styled with Tailwind CSS; dashboard shell geometry inspired by `origin-space/ui-experiments`; selective marketing/docs section structure inspired by `markmead/hyperui`; restrained status transitions from `magicuidesign/magicui` / `DavidHDev/react-bits` only where meaningful; visual pacing checked against `jaequery/sqrap`. `aceternity/ui` skipped.
- **Tokens**: Matte obsidian canvas (`#0B0B0F`), surface (`#121218`), elevated (`#181820`), `1px` hairline borders (`#242430`), primary text (`#F4F4F6`), muted text (`#A1A1B3`), restrained Swarika Violet accent (`#8B5CF6`), live emerald (`#10B981`).
- **Typography**: `Space Grotesk` (display headings), `Inter` (UI/body), `JetBrains Mono` (`tabular-nums` for durations, ping, IDs, ports).
- **Breakpoints**: Mobile `360px+` (bottom/drawer nav, `44px` min touch targets), Tablet `768px+`, Laptop `1024px+`, Desktop `1280px+`.

---

## 8. 7-Phase Implementation Roadmap

| Phase | Scope & Key Files | Dependencies | Acceptance & Required Tests | Primary Risk |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | Repository Audit, Clarification & Specification (`specs/001-swarika-product-redesign/*`) | Constitution | Approved `spec.md`, `plan.md`, `contracts/` | Scope creep into source code |
| **Phase 2** | Backend Hardening, Database Compatibility & SSE Infrastructure (`src/GuildSettingsManager.js`, `src/MusicPlayer.js`, `web/server.js`) | Phase 1 | `canManageGuild` on read/SSE/write, `GET /stream`, `POST /auth/logout`, `GET /api/owner/telemetry`, strict `requireBotOwner` on `/api/owner/analytics`, `scripts/test_web_security.js` | Breaking existing legacy dashboard scripts |
| **Phase 3** | Frontend Foundation, Design System & Express Rollback Wiring (`web/client/`, root `package.json` `web:build`, `web/server.js` `dist/` serving) | Phase 2 | `npm run web:build` succeeds; legacy fallback works via `USE_LEGACY_WEB=true` | Express 5 SPA fallback route conflicts with `/api/*` |
| **Phase 4** | Public Website Redesign (`/`, `/features`, `/premium`, `/docs`, `/support`, `/status`, `/commands`, `/login`, `/privacy`, `/terms`) | Phase 3 | Real `/api/commands`, `/api/products`, `/api/status`, `/api/team`; zero broken links; mobile + AA contrast | Hardcoding static copy instead of live registry/products |
| **Phase 5** | Authenticated Customer Dashboard & Bot Integration (`/dashboard`: `Overview`, `My Servers`, `Music Config`, `Playback`, `Premium`, `Activity`, `Settings`) | Phase 2, 3 | All 7 tabs live; SSE + polling fallback works; `403` shown cleanly for non-manager guilds | Stale OAuth guild permissions |
| **Phase 6** | Staff Portal (`/staff`) & Owner Operations Portal (`/owner`) | Phase 2, 3 | Strict `isTeam` vs `isBotOwner` separation; real Lavalink/Discord/process metrics; audit logs | Exposing owner-only controls or secrets |
| **Phase 7** | Security, Accessibility, Regression Testing & VPS Verification | Phase 4, 5, 6 | `npm test`, `node scripts/test_step8l_autodiscover.js`, `npm run docs:check`, `npm run lint:ui`, `scripts/test_web_security.js`, responsive + keyboard QA | Mobile overflow or missed auth edge cases |

---

## 9. Unresolved Technical Risks

1. **Express 5 SPA Fallback**: Must use Express 5-compatible middleware fallback (`this.app.use(...)`) after `/api`, `/auth`, `/health`, `/invite`, `/checkout`, `/payment`, `/billing` rather than `app.get('*')` (which throws in `path-to-regexp` v8).
2. **Discord Rate Limits on Live Member Fetch**: `canManageGuild` calling `guild.members.fetch(userId)` on every SSE/REST call could hit Discord REST limits under bursty requests; mitigate with `guild.members.cache.get(userId)` first and a short 30-second in-memory TTL cache per `(guildId, userId)`.
3. **VPS Deployment**: Deploying `web/dist/` requires running `npm run web:build` during CI/VPS update (or committing built assets only if explicitly requested); `USE_LEGACY_WEB=true` provides instant rollback.

---

## Complexity Tracking

No Constitution violations requiring exceptions.
