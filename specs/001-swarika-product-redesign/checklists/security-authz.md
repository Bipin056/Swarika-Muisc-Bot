# Quality Checklist: Security, Authorization, Access Isolation & API Validation

**Purpose**: Reviewer-owned security and API-contract requirements gate validating OAuth2, session/CSRF controls, Discord guild authorization, staff/owner isolation, and input validation.  
**Created**: 2026-12-13  
**Feature**: [spec.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/spec.md) | [api-contracts.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/contracts/api-contracts.md)

---

## 1. Discord OAuth2 & Session Security *(Security-Critical)*

- [x] **CHK017** **[Security-Critical]** Does the specification require `oauth_state` CSRF cookie verification on `/auth/callback` and `/auth/discord/callback`, rejecting missing or mismatched state with `403` and user-safe error feedback? *[Completeness, Spec §Edge Cases, Contracts §2 — Verified in `web/server.js`, `LoginPage.tsx`, & `scripts/test_web_security.js` (`403` state mismatch + `/login?error=missing_code|oauth_not_configured|oauth_failed`)]*
- [x] **CHK018** **[Security-Critical]** Are session cookies (`swarika_user_id`, `bh_user_id`) required to remain `signed`, `httpOnly`, and `sameSite: 'lax'`, with `POST /auth/logout` and `GET /auth/logout` both clearing session cookies cleanly? *[Completeness, Clarifications §5, Contracts §2 — Verified in `web/server.js` & `scripts/test_web_security.js`]*
- [x] **CHK019** **[Security-Critical]** Is `/auth/dev/:userId` explicitly constrained to return `404` unless both `NODE_ENV === 'development'` and `ALLOW_DEV_AUTH === 'true'`? *[Security, Plan §6, Contracts §2 — Verified in `web/server.js:243-246`]*
- [x] **CHK020** **[Security-Critical]** Are CSRF `Origin`/`Host` checks on all state-changing `/api/*` requests (`POST`, `PUT`, `PATCH`, `DELETE`) and secret redaction rules (`DISCORD_TOKEN`, `CLIENT_SECRET`, `DISCORD_CLIENT_SECRET`, `SESSION_SECRET` never in API payloads or client bundles) explicitly mandated? *[Security, Spec §FR-010, Spec §SC-003 — Verified in `web/server.js:58-80, 96-103`]*

## 2. Guild-Level Authorization *(Security-Critical)*

- [x] **CHK021** **[Security-Critical]** Do both **read** (`GET /api/guilds/:guildId`, `GET /api/guilds/:guildId/stream`) and **write** (`POST /api/guilds/:guildId/settings`, `/247`, `/player`, `/branding`, `/branding/reset`) contracts require server-side verification via `canManageGuild()` rather than trusting frontend flags or mere guild membership? *[Completeness, Spec §FR-005, Contracts §1 & §3 — Verified in `web/server.js` & `scripts/test_web_security.js`]*
- [x] **CHK022** **[Security-Critical]** Is `canManageGuild()` explicitly specified to allow access ONLY if the authenticated user is the guild owner, holds Discord `ADMINISTRATOR` (`0x8n`) or `MANAGE_GUILD` (`0x20n`), or is a verified Bot Owner, returning `401` when unauthenticated and `403` when unauthorized? *[Acceptance Condition, Contracts §1, Spec §SC-002 — Verified in `web/server.js` & `scripts/test_web_security.js`]*
- [x] **CHK023** **[Security-Critical]** Is permission freshness/revocation handling specified so `canManageGuild()` checks live guild member permissions via `discordClient` (with cache + short TTL mitigation against Discord rate limits) when the bot is present in the guild, falling back to OAuth `req.user.guilds` bitfield otherwise? *[Edge Cases, Plan §3 & §9, Contracts §1 — Verified in `web/server.js` (`forceFresh: true` on mutations + Discord event invalidation) & `scripts/test_web_security.js`]*
- [x] **CHK024** **[Security-Critical]** Are live dashboard playback controls (`POST /api/guilds/:guildId/player`) explicitly restricted to Server Managers (`owner` / `ADMINISTRATOR` / `MANAGE_GUILD` / Bot Owner) with no unauthorized bypass for non-manager members? *[Clarity, Clarifications §5, Contracts §3 — Verified in `web/server.js` & `scripts/test_web_security.js`]*

## 3. Owner & Staff Access Isolation *(Security-Critical)*

- [x] **CHK025** **[Security-Critical]** Are Customer (`/dashboard`), Staff (`/staff`), and Owner (`/owner`) portals cleanly separated on both frontend routes and backend APIs (`/api/staff/*` gated by `access.isTeam()` + per-group `requireGroup()`, `/api/owner/*` gated strictly by `AuthorizationManager.isBotOwner()` / `access.isOwner()`)? *[Completeness, Spec §FR-004 & FR-009, Contracts §4 & §5 — Verified in `App.tsx`, `StaffPortalPage.tsx`, `OwnerPortalPage.tsx`, `web/server.js`, & `scripts/test_web_security.js`]*
- [x] **CHK026** **[Security-Critical]** Are all Owner Operations Portal modules (`Bot Operations`, `Audio Infrastructure`, `Guild Management`, `Premium Management`, `Monitoring`) constrained to display only real, verifiable runtime metrics (`discordClient`, `LavalinkManager`/`shoukaku`, `process`, `botState`) with zero fabricated telemetry? *[Accuracy, Clarifications §6, Contracts §5 — Backend `/api/owner/telemetry` verified in `web/server.js` & `scripts/test_web_security.js`]*
- [x] **CHK027** **[Security-Critical]** Are all sensitive administrative mutations in `/staff` and `/owner` (pricing, staff add/remove, promo creation, manual grants, blacklist, maintenance/status, guild leave, force stop) required to record audit entries via `botState.recordAudit` / `db.addAuditLog`? *[Auditability, Spec §FR-010, Plan §6 — Verified across `web/server.js:783-1152`]*

## 4. API Validation & Error Handling

- [x] **CHK028** Are explicit request validation rules and `400 Bad Request` error responses defined for every mutable field: Discord snowflakes (`/^\d{15,22}$/`), `prefix` (`1..5` trimmed chars), `defaultVolume` (`0..100` integer), `defaultLoop` (`off | track | queue`), `allowedChannels`/`restrictedChannels` (`<= 50` unique IDs, disjoint), and player `action` enums? *[Clarity, Data Model §2, Contracts §3 — Verified in `web/server.js`, `src/GuildSettingsManager.js`, & `scripts/test_web_security.js`]*
- [x] **CHK029** Are consistent HTTP error codes (`400` validation, `401` unauthenticated, `403` forbidden/CSRF, `404` missing player/guild/product, `429` rate limit or SSE connection cap, `500`/`503` degraded backend) documented across all endpoints? *[Consistency, Contracts §2–5 — Verified in `web/server.js` & `scripts/test_web_security.js`]*
