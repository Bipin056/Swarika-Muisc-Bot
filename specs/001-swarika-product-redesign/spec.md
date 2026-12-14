# Feature Specification: Swarika — Complete Product Redesign

**Feature Branch**: `001-swarika-product-redesign`  
**Created**: 2026-12-13  
**Status**: Draft  
**Input**: Complete product redesign for Swarika (repository `Lilly-Music`): Public Website Redesign, Authenticated Customer Dashboard, and Private Owner Operations Portal, sharing one coherent design identity while preserving existing Discord bot functionality, Lavalink/voice audio engines, and backend persistence.

---

## Clarifications

### Session 2026-12-13

1. **Frontend Migration Strategy**: Incremental migration preserving Express `5.2.1` (`web/server.js`), all `/api/*` endpoints, Discord OAuth2 (`/auth/discord`, `/auth/callback`), and bot runtime. A new React + TypeScript + Vite + Tailwind CSS + curated `shadcn/ui` frontend will live in `web/client/` and compile to `web/dist/` served by Express, with static fallback/rollback support to legacy `web/views/` if needed during rollout.
2. **Database Strategy**: Preserve existing local JSON persistence (`database/` via `PlatformDatabase`, `GuildSettingsManager`, `DJManager`, `EntitlementManager`, `PremiumManager`, `CustomBrandingManager`, `npGrants`, `botState`). No external database migration. `GuildSettingsManager` will be extended with backward-compatible optional fields (`allowedChannels: []`, `restrictedChannels: []`, `defaultAutoplay: false`, `defaultLoop: 'off'`).
3. **Premium & Billing Scope**: No payment SDK is installed; no checkout or billing forms will be invented. `/premium` and Dashboard `Premium` will use real `db.data.products`, `EntitlementManager`, `npGrants`, promo codes, and the Official Support Server workflow (`https://discord.gg/HmF4ysfae4`). Automated self-serve payment processing is explicitly out of scope (future scope).
4. **Playback State & Control Synchronization**: Customer Dashboard `Playback` will use a new authenticated Server-Sent Events (SSE) endpoint (`GET /api/guilds/:guildId/stream`) emitting live `discordClient.players.get(guildId)` snapshots on track/state changes, with automatic REST polling fallback (`GET /api/guilds/:guildId`) if SSE disconnects. Player mutations continue through `POST /api/guilds/:guildId/player`.
5. **Security & Guild/Portal Authorization**:
   - **Guild Read & Write Isolation**: Currently `web/server.js` checks guild membership (`req.user.guilds.find(...)`) without checking permission bits. Both `GET /api/guilds/:guildId`, `GET /api/guilds/:guildId/stream`, and all `POST /api/guilds/:guildId/*` routes MUST enforce server-side that the user is the guild owner, holds Discord `ADMINISTRATOR` (`0x8`) or `MANAGE_GUILD` (`0x20`), or is a verified Bot Owner.
   - **Playback Controls**: Restricted to Server Managers (`owner` / `ADMINISTRATOR` / `MANAGE_GUILD` / Bot Owner).
   - **Portal Separation**: `/dashboard` becomes the 7-section Customer Dashboard; existing `/api/staff/*` team tools move to a dedicated `/staff` route gated by `access.isTeam()`; `/owner` is strictly gated to verified Bot Owners (`AuthorizationManager.isBotOwner()` / `access.isOwner()`).
   - **Session & CSRF**: Preserve signed `httpOnly` `sameSite: 'lax'` cookies, `oauth_state` CSRF protection, Origin check on mutating `/api` requests, and `NODE_ENV=development` guard on `/auth/dev/:userId`; add `POST /auth/logout` for clean session termination.
6. **Owner Monitoring Metrics Scope**: `/owner` MUST display only real, verifiable runtime data from `discordClient` (`isReady()`, `ws.ping`, `guilds.cache.size`, `players.size`, shard health), `LavalinkManager` / `shoukaku` (`getState()`, `isNodeReady()`, node latencies/health, playing players), Node `process` (`uptime()`, `memoryUsage().rss`), and `botState` (`getAuditLogs()`, `getErrorLogs()`, maintenance/activity state). No fabricated metrics.
7. **Route Compatibility & Deployment**: Preserve `/auth/discord`, `/auth/callback`, `/auth/discord/callback`, `/auth/dev/:userId`, `/invite`, `/img/*`, `/api/*`, and `/checkout`/`/payment`/`/billing` Support Server redirects. Replace `/premium` and `/support` blind redirects with dedicated pages in the new SPA. Build via `npm run web:build` (`vite build` into `web/dist/`), with regression verification across `npm test`, `node scripts/test_step8l_autodiscover.js`, `npm run docs:check`, and route/auth integration tests.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 — Public Website Discovery & Discord Onboarding (Priority: P1)

A prospective Discord server owner or listener visits Swarika's public pages (`/`, `/features`, `/premium`, `/docs`, `/support`, `/status`, `/commands`, `/login`) to evaluate audio capabilities, inspect real product previews, review documentation and support channels, check bot status, and either invite Swarika to a Discord server or sign in via Discord OAuth2.

**Why this priority**: The public site is the primary acquisition and trust surface; currently `/premium` redirects to `/`, `/support` redirects straight to a Discord invite, and the static templates use generic dark-glass styling.

**Independent Test**: Load every public route on desktop (1440px), laptop (1280px), tablet (768px), and mobile (390px); verify zero broken links, accessible contrast, keyboard navigation, real `/api/products` and `/api/stats` (or status) rendering, and working `/invite` and `/auth/discord` flows.

**Acceptance Scenarios**:

1. **Given** an unauthenticated visitor on `/`, **When** they inspect the homepage, **Then** they see an editorial Swarika hero, genuine product interface previews (playback/queue/dashboard), clear audio & playback capability explanations, a Premium overview, support/community access, and working navigation to `/features`, `/premium`, `/docs`, `/support`, and `/auth/discord`.
2. **Given** a visitor navigates to `/premium`, **When** the page loads, **Then** a dedicated Premium page renders real tier and pricing data from `/api/products` and directs purchases/upgrades to the verified Support Server flow without fake checkout forms or fabricated testimonials.
3. **Given** a visitor navigates to `/docs` or `/support`, **When** they browse command/setup docs or support guidance, **Then** they see structured, searchable documentation derived from the existing command registry and real support channels.

---

### User Story 2 — Authenticated Customer Dashboard & Server Configuration (Priority: P1)

An authenticated Discord user logs in via `/auth/discord` (`/auth/callback`) and uses `/dashboard` across 7 structured sections (`Overview`, `My Servers`, `Music Configuration`, `Playback`, `Premium`, `Activity`, `Settings`) to view their Discord identity, manage only servers where they hold `ADMINISTRATOR` or `MANAGE_GUILD` permissions (or bot ownership), inspect bot installation status, configure server music settings, and view/control active playback where supported.

**Why this priority**: Currently `web/views/dashboard.html` is mislabeled as a "Staff Dashboard" and lacks clear customer separation, permission-validated server controls, and complete 7-section parity with `PlatformDatabase` / `GuildSettingsManager` / `DJManager` / `CustomBrandingManager`.

**Independent Test**: Authenticate via Discord OAuth2 (or gated dev auth in `NODE_ENV=development`), open `/dashboard`, switch between a guild where the user has `MANAGE_GUILD` and one without, update prefix/volume/DJ/24-7/autoplay settings, and confirm persistence across page reload and bot runtime.

**Acceptance Scenarios**:

1. **Given** an authenticated user opens `/dashboard`, **When** `/api/auth` resolves, **Then** `Overview` displays their real Discord profile, active No-Prefix/Premium entitlements, accessible guild count, bot availability, and recent user stats (`totalPlays`, `totalCompletions`, `totalSkips`, `likedCount`).
2. **Given** a user selects a server in `My Servers`, **When** the bot is not yet in that server, **Then** the UI clearly displays the server's installation status and a direct `/invite` link pre-scoped to that guild; when the bot IS present and the user holds `MANAGE_GUILD` or `ADMINISTRATOR`, `Music Configuration` loads live settings from `/api/guilds/:guildId` and persists updates via `/api/guilds/:guildId/settings` and `/api/guilds/:guildId/247`.
3. **Given** a user lacks `MANAGE_GUILD`/`ADMINISTRATOR` (and is not bot owner) for a guild, **When** they attempt to mutate that guild's settings via UI or `POST /api/guilds/:guildId/*`, **Then** the server returns `403 Forbidden` and the UI disables mutation controls with an explicit permission explanation.
4. **Given** an active player exists in the selected guild, **When** the user opens `Playback`, **Then** live track metadata, queue preview, loop/autoplay/volume state, and supported player controls (`POST /api/guilds/:guildId/player`) execute cleanly with loading, empty, and error states.
5. **Given** a user opens `Premium`, `Activity`, or `Settings`, **When** data loads, **Then** `Premium` shows real guild/user entitlements and support-server billing status (no fabricated Stripe UI), `Activity` shows real configuration/order/ticket/usage history, and `Settings` lets the user manage Discord session logout and account preferences.

---

### User Story 3 — Private Owner Operations Portal (Priority: P2)

The bot owner (verified strictly server-side against `OWNER_ID` / `OWNER_IDS` / `BOT_OWNER_ID` via `AuthorizationManager.isBotOwner`) accesses `/owner` across 5 operational modules (`Bot Operations`, `Audio Infrastructure`, `Guild Management`, `Premium Management`, `Monitoring`) to inspect bot connection, uptime, shard/guild counts, Lavalink node health, active players, guild diagnostics, premium entitlements/expiries, and application logs/metrics.

**Why this priority**: Owner operational visibility and entitlement management are mission-critical for 24/7 VPS operation, and must be strictly isolated from customer routes with zero client-side-only security.

**Independent Test**: Attempt to call `/owner` APIs as (a) unauthenticated user -> `401`, (b) authenticated non-owner/regular customer -> `403`, (c) verified bot owner -> `200` with live Lavalink node metrics, player states, guild diagnostics, and audited entitlement mutations.

**Acceptance Scenarios**:

1. **Given** a non-owner user (even an authenticated Discord guild admin) requests `/api/owner/*` or mutating `/api/staff/*` routes, **When** the request hits the server, **Then** Express rejects it with `401` or `403` before any data is returned or mutated.
2. **Given** the verified bot owner opens `/owner` -> `Bot Operations` and `Audio Infrastructure`, **When** telemetry loads, **Then** the portal displays real Discord client connection status, uptime, shard/guild metrics, Lavalink node availability (`shoukaku`), active player count, and audio failure counters.
3. **Given** the bot owner uses `Guild Management` or `Premium Management`, **When** they look up a guild or grant/revoke/inspect a premium entitlement, **Then** the change persists through `EntitlementManager`/`PremiumManager`/`PlatformDatabase`, records an audit log entry, and never exposes `DISCORD_TOKEN`, `CLIENT_SECRET`, or `SESSION_SECRET`.

---

### Edge Cases

- **Discord OAuth2 state mismatch or missing `CLIENT_SECRET`**: Callback rejects invalid `state` (`403`) or missing config with a clean user-facing error banner on `/login` or `/` rather than raw stack traces.
- **Lavalink node offline or `player` null**: `Audio Infrastructure` and `Playback` show an explicit degraded/idle empty state rather than crashing or rendering stale placeholder tracks.
- **User removed from guild or loses `MANAGE_GUILD` mid-session**: Re-validating permissions server-side on every `POST` prevents stale client state from mutating guild config.
- **Expired/revoked session cookie or CSRF Origin mismatch**: State-changing `/api/*` requests fail safely with `401`/`403` and clear recovery prompt to sign in again.
- **Very long guild names, track titles, or empty queues**: UI truncates cleanly with accessible tooltips/titles and never overflows mobile viewports (`320px`–`390px`).

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The application MUST preserve all existing Discord bot commands, prefix/slash handlers, audio engines (`Lavalink v4` + `@discordjs/voice` fallback), and `database/` JSON schemas without breaking changes.
- **FR-002**: The public website MUST provide dedicated, responsive routes for `/` (Home), `/features`, `/premium`, `/docs`, `/support`, `/status`, `/commands`, and `/login` (with `/auth/discord` OAuth2 flow), replacing current `/premium` and `/support` blind redirects with purposeful pages.
- **FR-003**: The design system MUST enforce Swarika's restrained dark-surface editorial visual identity (strictly avoiding generic AI SaaS templates, glowing blobs, excessive purple/blue gradients, excessive glassmorphism, fake testimonials, fake statistics, or decorative non-functional controls).
- **FR-004**: The Customer Dashboard (`/dashboard`) MUST require an authenticated Discord OAuth2 session and implement 7 functional sections: `Overview`, `My Servers`, `Music Configuration`, `Playback`, `Premium`, `Activity`, and `Settings` (including `POST /auth/logout` session termination). Existing `/api/staff/*` team tools MUST be served under a dedicated `/staff` route gated by `access.isTeam()`.
- **FR-005**: All guild read and write APIs (`GET /api/guilds/:guildId`, `GET /api/guilds/:guildId/stream`, and `POST /api/guilds/:guildId/*` including live player controls) MUST verify server-side that the authenticated user is the guild owner, holds Discord `ADMINISTRATOR` (`0x8`) or `MANAGE_GUILD` (`0x20`) permission on that guild, or is a verified Bot Owner, rejecting unauthorized requests with `403`.
- **FR-006**: `Music Configuration` MUST support persisted settings backed by `GuildSettingsManager` and `DJManager`: prefix, default volume, announcement channel, DJ mode, DJ role, 24/7 mode, language, plus backward-compatible extensions in `GuildSettingsManager` JSON for `allowedChannels`, `restrictedChannels`, `defaultAutoplay`, and `defaultLoop`.
- **FR-007**: `Playback` MUST synchronize live `discordClient.players.get(guildId)` state via Server-Sent Events (`GET /api/guilds/:guildId/stream`) with automatic REST polling fallback (`GET /api/guilds/:guildId`), exposing real track metadata, queue preview, loop mode, autoplay, volume, and manager-only player actions (`POST /api/guilds/:guildId/player`) with loading, idle/empty, and error states.
- **FR-008**: `Premium` and `Billing` sections MUST reflect real `EntitlementManager` / `PremiumManager` / `npGrants` / `PlatformDatabase` records and route upgrades to the Official Support Server (no fake payment SDK or mock checkout; automated payment gateway integration is explicitly future scope).
- **FR-009**: The Owner Operations Portal (`/owner`) MUST be strictly gated server-side to verified Bot Owners (`AuthorizationManager.isBotOwner` / `access.isOwner`) across 5 modules: `Bot Operations`, `Audio Infrastructure`, `Guild Management`, `Premium Management`, and `Monitoring`, surfacing only verifiable telemetry from `discordClient`, `LavalinkManager`/`shoukaku`, Node `process`, and `botState`.
- **FR-010**: Every administrative mutation in `/owner` MUST write an audit entry and MUST NEVER expose environment secrets, bot tokens, OAuth client secrets, or session secrets in API responses or client bundles.
- **FR-011**: Frontend architecture MUST use a unified component foundation (curated `shadcn/ui` primitives + Tailwind CSS design tokens built cleanly via Vite into `web/dist/` and served by Express `web/server.js`) with explicit loading, empty, and error states on every asynchronous view.
- **FR-012**: All pages and portals MUST meet WCAG AA color contrast, keyboard navigation, visible focus states, semantic HTML landmarks, ARIA labels, and responsive layouts across desktop, laptop, tablet, and mobile (`>= 360px`) with usable touch targets (`>= 44x44px` on mobile).

### Key Entities

- **UserSession**: Authenticated Discord user identity (`id`, `username`, `globalName`, `avatar`, `guilds[]` with `owner` and `permissions` bitfield) persisted via signed `httpOnly` cookie (`swarika_user_id`) and `PlatformDatabase` (`db.data.users`).
- **GuildConfiguration**: Per-guild settings managed across `GuildSettingsManager` (`prefix`, `defaultVolume`, `announceChannelId`), `DJManager` (`djMode`, `djRoleId`, `twentyFourSeven`), `LanguageManager`, and `CustomBrandingManager`.
- **PlayerSnapshot**: Ephemeral live audio state from `discordClient.players.get(guildId)` (`isPlaying`, `isPaused`, `volume`, `loopMode`, `autoplay`, `currentTrack`, `queue`).
- **EntitlementRecord**: Active guild or user Premium / No-Prefix entitlement in `EntitlementManager`, `PremiumManager`, and `npGrants` (`tier`, `expiresAt`, `grantedBy`, `createdAt`).
- **OperationalTelemetry**: Live runtime diagnostics from `discordClient` (uptime, shard/guild counts, WebSocket ping), `shoukaku` Lavalink nodes (connected, playingPlayers, cpu/memory load, error counts), and structured audit/error logs.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of public routes (`/`, `/features`, `/premium`, `/docs`, `/support`, `/status`, `/commands`, `/login`) render HTTP 200 with zero broken navigation links and zero console errors.
- **SC-002**: 100% of `/api/guilds/:guildId` read (`GET`, `/stream`) and write (`POST`) endpoints reject unauthenticated (`401`) and non-manager/non-owner (`403`) callers in automated authorization tests.
- **SC-003**: 100% of `/api/owner/*` endpoints reject unauthenticated (`401`) and non-owner (`403`) callers in automated security tests, and zero secret env keys appear in client assets or API payloads.
- **SC-004**: Dashboard configuration changes (prefix, default volume, DJ mode, 24/7 mode) persist to JSON storage and survive web/bot restart in automated integration tests.
- **SC-005**: Existing bot test suites (`npm test`, `node scripts/test_step8l_autodiscover.js`, `npm run docs:check`) continue to pass with zero regressions.
- **SC-006**: All redesigned public, customer, and owner views pass mobile (`390px`), tablet (`768px`), and desktop (`1280px+`) layout verification with zero horizontal overflow and verified keyboard focus traversal.

---

## Assumptions

- **Frontend Build Strategy**: The existing repository serves static HTML from `web/views/` via Express `web/server.js` with no React/Tailwind toolchain currently installed. To responsibly adopt `shadcn/ui` (MIT) and curated Tailwind design tokens without creating a separate backend, a clean Vite + React + TypeScript + Tailwind CSS frontend app will live inside `web/client/` and compile to `web/dist/` served by `web/server.js`, keeping all `/api/*` and `/auth/*` endpoints in Express.
- **No Fabricated Billing**: Because `package.json` contains no live Stripe/Razorpay SDK and `/api/checkout` intentionally directs users to the Official Support Server, the `Premium` section will surface real entitlements, tier breakdowns, and Support Server / promo-code redemption flows rather than mock credit-card checkout.
