# Tasks: Swarika — Complete Product Redesign

**Input**: Design documents from `specs/001-swarika-product-redesign/`
**Prerequisites**: [plan.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/plan.md), [spec.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/spec.md), [research.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/research.md), [data-model.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/data-model.md), [api-contracts.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/contracts/api-contracts.md), [quickstart.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/quickstart.md)

**Organization**: Organized into the approved 7 implementation phases with `[P]` markers for safely parallelizable tasks, user-story traceability (`[US1]` Public Website, `[US2]` Customer Dashboard, `[US3]` Owner Operations & Staff Portals), exact file paths, `data-model.md` field citations, acceptance conditions, and verification tests.

---

## Phase 1 — Repository Audit, Clarification & Specification *(Complete)*

**Purpose**: Establish constitution, specification, clarifications, technical plan, contracts, and quality checklists before modifying any application source code.

- [x] T001 Audit existing Express routes, OAuth2, bot managers, and static views; record in `specs/001-swarika-product-redesign/spec.md` & `research.md`
- [x] T002 Resolve architectural clarifications (SSE, Manager-only playback authz, `/staff` separation, `GuildSettingsManager` extensions) in `specs/001-swarika-product-redesign/spec.md`
- [x] T003 Generate `plan.md`, `data-model.md`, `contracts/api-contracts.md`, `quickstart.md`, and `checklists/*.md` in `specs/001-swarika-product-redesign/`

---

## Phase 2 — Backend Hardening, Database Compatibility & SSE Infrastructure

**Purpose**: Harden Express `5.2.1` authorization, extend `GuildSettingsManager` backward-compatibly, add SSE playback streaming and owner telemetry endpoints, and write security/persistence tests **before** frontend implementation begins.

**⚠️ CRITICAL**: Blocks Phase 4, Phase 5, and Phase 6.

- [x] T004 [P] **[Backend / DB & Player Defaults]** Extend `GuildSettingsManager` (`src/GuildSettingsManager.js`) with read-time backward-compatible defaults and validated setters (`getAllowedChannels`/`setAllowedChannels`, `getRestrictedChannels`/`setRestrictedChannels`, `getDefaultAutoplay`/`setDefaultAutoplay`, `getDefaultLoop`/`setDefaultLoop`) for `GuildConfiguration.allowedChannels` (`<= 50` unique `/^\d{15,22}$/` IDs, disjoint from restricted), `GuildConfiguration.restrictedChannels` (`<= 50` unique IDs), `GuildConfiguration.defaultAutoplay` (`boolean`, default `false`), and `GuildConfiguration.defaultLoop` (`'off' | 'track' | 'queue'`, default `'off'`) per `data-model.md §2` — preserving `100ms` debounced async saves and existing `database/guildSettings.json` records. Update `MusicPlayer` constructor (`src/MusicPlayer.js:103-107`) to read `GuildSettingsManager.getDefaultAutoplay(guild?.id)` and `GuildSettingsManager.getDefaultLoop(guild?.id)` (mapping `'off'` -> `false`, `'track'` -> `'track'`, `'queue'` -> `'queue'`), preserving explicit runtime commands and `PlayerStateManager` state overrides.
- [x] T005 **[Security / Backend]** Implement `canManageGuild(reqUser, guildId, discordClient, authManager)` in `web/server.js` checking `authManager.isBotOwner()`, live guild member permissions (`PermissionFlagsBits.Administrator` `0x8n` / `ManageGuild` `0x20n` / `guild.ownerId`) with `guild.members.cache` + `30s` TTL lookup cache, and OAuth bitfield fallback per `contracts/api-contracts.md §1`. Apply to `GET /api/guilds/:guildId`, `POST /api/guilds/:guildId/settings`, `/247`, `/player`, `/branding`, `/branding/reset`.
- [x] T006 **[Backend / Validation]** Update `GET /api/me` (`web/server.js`) to include server-computed `GuildSummary.canManage` (`data-model.md §3`); update `GET /api/guilds/:guildId` to return `channels`, `roles`, and extended `settings` (`announceChannelId`, `allowedChannels`, `restrictedChannels`, `defaultAutoplay`, `defaultLoop`); and update `POST /api/guilds/:guildId/settings` to validate (`400` on invalid input) and persist `GuildConfiguration.prefix`, `GuildConfiguration.defaultVolume`, `GuildConfiguration.announceChannelId` (via `guildSettingsManager.setAnnounceChannelId()`), `djMode` (`djManager.setDJMode()`), `djRoleId` (via `djManager.setDJRole()` / `djManager.removeDJRole()`), `allowedChannels`, `restrictedChannels`, `defaultAutoplay`, `defaultLoop`, and `language` (depends on T004, T005).
- [x] T007 [P] **[Backend / SSE]** Implement `GET /api/guilds/:guildId/stream` in `web/server.js` gated by `authMiddleware` + `canManageGuild`, emitting initial `event: snapshot`, diffed updates (`<= 1/sec`), `25000ms` `: heartbeat\n\n`, max `3` concurrent streams per `userId` (`429` on excess), and full cleanup on `req.on('close')` (depends on T005).
- [x] T008 [P] **[Backend / Auth & Owner]** Add `POST /auth/logout` (JSON cookie clear) and `GET /api/owner/telemetry` (strictly `requireBotOwner`-gated returning real `discordClient`, `LavalinkManager.getStatus()`/`nodeLatencies`/`nodeHealth`, `process.uptime()`, `process.memoryUsage().rss`, and `botState` logs — zero secrets) in `web/server.js`. Tighten `GET /api/owner/analytics` (`web/server.js:740-743`) strictly to `requireBotOwner` (`authManager.isBotOwner(req.user.id)`), removing `authManager.isStaff()` access (Staff overview remains under `/api/staff/overview`), consistent with `FR-009`, `contracts/api-contracts.md §5`, and `constitution.md §IV`.
- [x] T009 **[Test / Security]** Create `scripts/test_web_security.js` verifying: (a) `401`/`403` on `/api/guilds/:guildId`, `/stream`, and `POST /api/guilds/:guildId/*` for logged-out & non-manager users; (b) `401`/`403` on `/api/staff/*` for non-team users and `403` on `/api/owner/analytics` & `/api/owner/telemetry` for Staff and regular users; (c) `GuildSettingsManager` backward compatibility with legacy JSON records, new-guild defaults (`defaultAutoplay: false`, `defaultLoop: 'off'`), `announceChannelId`/`djRoleId`/`allowedChannels`/`restrictedChannels` persistence, and `MusicPlayer` default initialization (`defaultLoop: 'off'` -> `false`, `'track'`/`'queue'` preserved, explicit overrides preserved); (d) SSE stream auth + `3`-connection cap cleanup (depends on T004–T008).

**Checkpoint**: Backend APIs, DB compatibility, and security gates pass `node scripts/test_web_security.js` and `npm test`.

---

## Phase 3 — Frontend Foundation, Design System & Express Rollback Wiring

**Purpose**: Scaffold `web/client/` (Vite + React + TypeScript + Tailwind CSS + owned `shadcn/ui` primitives), implement the **Studio Mastering Console** design tokens, and wire Express `5.2.1` to serve `web/dist/` with zero-downtime `USE_LEGACY_WEB=true` rollback.

- [ ] T010 **[Frontend Setup]** Initialize `web/client/package.json`, `web/client/tsconfig.json`, and `web/client/vite.config.ts` (dev proxy for `/api`, `/auth`, `/health`, `/invite`, `/img`, `/checkout`, `/payment`, `/billing` -> `http://localhost:3000`; build output `../dist`) and add `"web:build"` / `"web:dev"` scripts in root `package.json`.
- [ ] T011 [P] **[Design System]** Configure Tailwind CSS + CSS design tokens in `web/client/src/index.css` (`--bg-canvas: #0B0B0F`, `--bg-surface: #121218`, `--bg-elevated: #181820`, `--border-hairline: #242430`, `--accent-primary: #8B5CF6`, `--status-live: #10B981`, `Space Grotesk` / `Inter` / `JetBrains Mono` `tabular-nums`) and copy/adapt owned `shadcn/ui` primitives (`Button`, `Badge`, `Card`, `Tabs`, `Select`, `Switch`, `Dialog`, `Table`, `Sheet`, `Tooltip`, `Input`) into `web/client/src/components/ui/` (depends on T010).
- [ ] T012 [P] **[Frontend Core]** Implement `web/client/src/lib/utils.ts`, `web/client/src/lib/api.ts` (typed fetch wrapper handling `401`/`403`/`429` + SSE `EventSource` helper with 3-error REST polling fallback), and `web/client/src/context/AuthContext.tsx` (`GET /api/me`, `logout()` via `POST /auth/logout`) (depends on T010).
- [ ] T013 [P] **[Layout & Domain Primitives]** Build shared layout components (`PublicNavbar`, `MobileDrawer`, `Footer`, `DashboardShell`, `PortalGuard`) in `web/client/src/components/layout/` and reusable state components (`StateLoading`, `StateEmpty`, `StateError`, `StatusBadge`) in `web/client/src/components/domain/` with WCAG AA contrast, keyboard focus rings, and `>= 44x44px` mobile touch targets (depends on T011, T012).
- [ ] T014 **[Integration / Rollback]** Update `web/server.js` to serve `web/dist/` static assets when `web/dist/index.html` exists and `process.env.USE_LEGACY_WEB !== 'true'`, using Express 5 middleware fallback for SPA routes **after** `/api/*`, `/auth/*`, `/health`, `/invite`, `/img/*`, `/checkout`, `/payment`, and `/billing` (keeping `web/views/*.html` untouched for instant rollback) (depends on T010).

**Checkpoint**: `npm run web:build` succeeds; Express serves the SPA shell and falls back cleanly when `USE_LEGACY_WEB=true`.

---

## Phase 4 — Public Website Redesign (`[US1]`)

**Goal**: Deliver cohesive, editorial public pages with real API/command/product data, replacing blind `/premium` and `/support` redirects.

**Independent Test**: Load `/`, `/features`, `/premium`, `/docs`, `/support`, `/status`, `/commands`, `/login`, `/privacy`, `/terms` across `390px`, `768px`, `1280px+` viewports; verify HTTP 200, zero console errors, keyboard navigation, and live `/api/status`, `/api/commands`, `/api/products`, `/api/team` rendering.

- [ ] T015 [P] [US1] **[Frontend]** Build `HomePage` (`web/client/src/pages/public/HomePage.tsx`) with Studio Mastering Console hero, genuine product interface preview component, playback/audio capability sections, Premium summary, and `/invite` + `/auth/discord` CTAs (no generic AI blobs, fake stats, or fake testimonials) (depends on T013).
- [ ] T016 [P] [US1] **[Frontend]** Build `FeaturesPage` (`web/client/src/pages/public/FeaturesPage.tsx`) and `PremiumPage` (`web/client/src/pages/public/PremiumPage.tsx`, fetching real tiers from `GET /api/products` and routing upgrades to Official Support Server `https://discord.gg/HmF4ysfae4`) (depends on T013).
- [ ] T017 [P] [US1] **[Frontend]** Build `CommandsPage` (`web/client/src/pages/public/CommandsPage.tsx`) and `DocsPage` (`web/client/src/pages/public/DocsPage.tsx`) powered by live `GET /api/commands` (`COMMANDS`, `CATEGORIES`, `catalog`) with instant search, category filtering, and responsive tables/cards (depends on T013).
- [ ] T018 [P] [US1] **[Frontend]** Build `StatusPage` (`web/client/src/pages/public/StatusPage.tsx`, live `GET /api/status`), `SupportPage` (`web/client/src/pages/public/SupportPage.tsx`), `LoginPage` (`web/client/src/pages/public/LoginPage.tsx` with OAuth error banner handling), and `LegalPage` (`/privacy`, `/terms`, plus `/team` via `GET /api/team`) (depends on T013).
- [ ] T019 [US1] **[Integration]** Wire all public routes in `web/client/src/App.tsx` and update `web/server.js` so `/premium` and `/support` serve the SPA instead of redirecting to `/` or Discord invite, while `/checkout`, `/payment`, `/billing`, and `/invite` redirects stay intact (depends on T014–T018).

**Checkpoint**: Public Website (`US1`) complete and independently testable.

---

## Phase 5 — Authenticated Customer Dashboard & Bot Integration (`[US2]`)

**Goal**: Deliver the 7-section Customer Dashboard (`/dashboard`) with server-verified Discord guild permissions, live Music Configuration, and SSE-powered Playback controls.

**Independent Test**: Sign in via `/auth/discord` (or dev-only `/auth/dev/:userId`), inspect `Overview`, verify `My Servers` distinguishes manageable vs non-manageable vs bot-absent guilds, save `Music Configuration` changes (confirm persistence across reload), and test `Playback` SSE updates + action buttons.

- [ ] T020 [P] [US2] **[Frontend]** Build `OverviewTab` (`web/client/src/pages/dashboard/OverviewTab.tsx`) and `ServersTab` (`web/client/src/pages/dashboard/ServersTab.tsx`) showing Discord identity, No-Prefix/user stats from `GET /api/me`, manageable vs read-only badges (`canManage`), bot installation status, and guild-scoped `/invite` links (depends on T013, T006).
- [ ] T021 [P] [US2] **[Frontend]** Build `MusicConfigTab` (`web/client/src/pages/dashboard/MusicConfigTab.tsx`) wired to `GET /api/guilds/:guildId`, `POST /api/guilds/:guildId/settings`, and `POST /api/guilds/:guildId/247`, covering `prefix`, `defaultVolume`, `announceChannelId`, `djMode`, `djRoleId`, `twentyFourSeven`, `language`, `allowedChannels`, `restrictedChannels`, `defaultAutoplay`, and `defaultLoop` (`data-model.md §2`) with manager-only lock state when `!canManage` (depends on T006, T013).
- [ ] T022 [P] [US2] **[Frontend]** Build `PlaybackTab` (`web/client/src/pages/dashboard/PlaybackTab.tsx`) + `PlayerDeck` / `QueueList` domain components subscribing to `GET /api/guilds/:guildId/stream` (SSE with 3-error REST polling fallback) and dispatching `POST /api/guilds/:guildId/player` (`togglePause`, `skip`, `stop`, `volume`, `loop`, `shuffle`, `autoplay`) with loading, idle, and error states (depends on T007, T013).
- [ ] T023 [P] [US2] **[Frontend]** Build `PremiumTab` (`PremiumTab.tsx` — real guild/user entitlements + Support Server link), `ActivityTab` (`ActivityTab.tsx` — `GET /api/me/music-profile`, `GET /api/orders`, `GET /api/tickets` + ticket creation), and `SettingsTab` (`SettingsTab.tsx` — Discord connection, Autoplay 3.0 profile reset, `POST /auth/logout`) under `web/client/src/pages/dashboard/` (depends on T013).
- [ ] T024 [US2] **[Integration]** Lazy-load `/dashboard` shell and 7 sub-sections in `web/client/src/App.tsx` with `PortalGuard` (`loggedIn` check -> redirect `/login`) and guild selection state persistence (depends on T020–T023).

**Checkpoint**: Customer Dashboard (`US2`) complete and independently testable end-to-end.

---

## Phase 6 — Staff Portal & Owner Operations Portal (`[US3]`)

**Goal**: Separate team tools into `/staff` (`access.isTeam()`) and build the strict Bot Owner-only `/owner` portal across all 5 operational modules using real runtime telemetry.

**Independent Test**: Verify non-team users receive `403` on `/api/staff/*` and non-owners receive `403` on `/api/owner/*`; verify verified Bot Owner can inspect real Discord/Lavalink/process metrics, lookup guilds, manage entitlements/pricing/staff/promos, and see recorded audit entries.

- [ ] T025 [P] [US3] **[Frontend / Staff]** Build lazy-loaded `StaffPortalPage` (`web/client/src/pages/staff/StaffPortalPage.tsx`) gated by `isStaff || isOwner` and rendering permission-aware tabs for `/api/staff/*` (`No-Prefix`, `Blacklist`, `Users & Badges`, `Servers`, `Players`, `Bot Control`, `Logs`, `Announcements`) (depends on T013, T014).
- [ ] T026 [P] [US3] **[Frontend / Owner]** Build lazy-loaded `OwnerPortalPage` (`web/client/src/pages/owner/OwnerPortalPage.tsx`) strictly gated by `isOwner` with 5 modules wired to `GET /api/owner/telemetry`, `GET /api/owner/analytics`, and `/api/owner/*` mutations: `Bot Operations`, `Audio Infrastructure`, `Guild Management`, `Premium Management`, and `Monitoring` (depends on T008, T013).
- [ ] T027 [US3] **[Integration]** Register lazy-loaded `/staff` and `/owner` routes in `web/client/src/App.tsx` with explicit `PortalGuard` role checks (`requireStaff`, `requireOwner`) and clean `403 Forbidden` views (depends on T025, T026).

**Checkpoint**: Staff (`/staff`) and Owner (`/owner`) portals complete and strictly isolated.

---

## Phase 7 — Security, Accessibility, Regression Testing & VPS Verification

**Purpose**: Verify security isolation, responsive/keyboard accessibility, production bundle size, and full bot + web regression suites without breaking existing Discord functionality.

- [ ] T028 [P] **[Testing / Security]** Run `node scripts/test_web_security.js` and `npm run web:build`; verify zero secret env keys (`DISCORD_TOKEN`, `CLIENT_SECRET`, `SESSION_SECRET`) appear in `web/dist/` or API responses.
- [ ] T029 [P] **[Testing / Bot Regression]** Run `npm test`, `node scripts/test_step8l_autodiscover.js`, `npm run docs:check`, and `npm run lint:ui` to confirm zero regressions across Discord commands, Components V2 UI, and documentation.
- [ ] T030 **[Testing / Responsive & A11y QA]** Verify rendered pages (`/`, `/features`, `/premium`, `/docs`, `/dashboard`, `/staff`, `/owner`) at `390px`, `768px`, and `1280px+` widths for zero horizontal overflow, zero console errors, keyboard Tab traversal, visible focus states, and `USE_LEGACY_WEB=true` rollback behavior (depends on T028, T029).

---

## Dependencies & Execution Order

- **Phase 1 (Complete)** → **Phase 2 (Backend & Security)** → **Phase 3 (Frontend Foundation & Rollback)**
- Once **Phase 2 + Phase 3** complete, **Phase 4 (`US1`)**, **Phase 5 (`US2`)**, and **Phase 6 (`US3`)** can proceed in parallel or sequentially by priority (`P1` Public + Customer → `P2` Staff + Owner).
- **Phase 7 (Verification)** depends on Phases 4, 5, and 6.

### Parallel Opportunities
- **Phase 2**: `T004` (GuildSettingsManager) can run in parallel with `T005` (authz) and `T008` (logout/telemetry).
- **Phase 3**: `T011` (Tailwind/shadcn), `T012` (API/Auth), and `T013` (layouts) after `T010`.
- **Phase 4–6**: All page/tab modules marked `[P]` (`T015–T018`, `T020–T023`, `T025–T026`) operate on separate files and can be built in parallel.

---

## Implementation Strategy

1. **MVP First**: Complete Phase 2 (Security + SSE + DB compatibility) + Phase 3 (Build/Rollback) + Phase 4 (`US1` Public Site) + Phase 5 (`US2` Customer Dashboard) and validate before Phase 6 (`US3` Owner/Staff).
2. **Rollback Ready**: Keep `web/views/*.html` intact behind `USE_LEGACY_WEB=true` until Phase 7 passes completely.
