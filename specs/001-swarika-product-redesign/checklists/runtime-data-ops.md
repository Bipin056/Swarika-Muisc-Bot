# Quality Checklist: SSE Playback, JSON Compatibility, Performance & Rollback

**Purpose**: Reviewer-owned operational and data-integrity gate validating live SSE playback architecture, JSON persistence backward compatibility, resource limits, and regression/rollback readiness.  
**Created**: 2026-12-13  
**Feature**: [plan.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/plan.md) | [data-model.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/data-model.md) | [quickstart.md](file:///c:/Users/lenovo/Lilly-Music/specs/001-swarika-product-redesign/quickstart.md)

---

## 1. SSE Playback Reliability & Resource Management

- [x] **CHK030** Does the SSE contract (`GET /api/guilds/:guildId/stream`) specify initial `event: snapshot` emission, change-diffed updates (`<= 1 event/sec` per guild), and `25000ms` `: heartbeat\n\n` comments to keep reverse proxies alive? *[Completeness, Plan §4, Contracts §3 — Verified in `web/server.js` & `scripts/test_web_security.js`]*
- [x] **CHK031** Are SSE resource limits and cleanup requirements explicitly defined—specifically a hard cap of `3` concurrent SSE streams per `userId` (`429` on excess), exemption from the `120 req/min` REST limiter only after auth handshake, and guaranteed timer/listener cleanup on `req.on('close')`? *[Resource Safety, Plan §4 & §6, Contracts §3 — Verified in `web/server.js` & `scripts/test_web_security.js`]*
- [x] **CHK032** Is the automatic REST polling fallback (`GET /api/guilds/:guildId` every `5000ms` after 3 consecutive `EventSource` errors) and visible UI connection indicator specified for resilience? *[Resilience, Plan §4, Spec §FR-007 — Verified in `api.ts` & `PlayerDeck.tsx`]*
- [x] **CHK033** Are `POST /api/guilds/:guildId/player` actions (`togglePause`, `skip`, `stop`, `volume`, `loop`, `shuffle`, `autoplay`) mapped strictly to existing `discordClient.players.get(guildId)` methods with `404` handling when no player is active? *[Preservation, Contracts §3 — Verified in `web/server.js:590-634`]*

## 2. JSON Database Backward Compatibility

- [x] **CHK034** Are all existing JSON persistence managers (`PlatformDatabase`, `DJManager`, `EntitlementManager`, `PremiumManager`, `CustomBrandingManager`, `npGrants`, `LanguageManager`, `UserProfileManager`, `botState`, `utils/access.js`) preserved with zero external database migration? *[Preservation, Data Model §1, Constitution §I — Verified in `package.json`, `src/`, `utils/`]*
- [x] **CHK035** Are the `GuildSettingsManager` schema extensions (`allowedChannels: []`, `restrictedChannels: []`, `defaultAutoplay: false`, `defaultLoop: 'off'`) specified with read-time default merging so existing `database/guildSettings.json` records remain valid without rewriting on startup? *[Backward Compatibility, Data Model §2 — Verified in `src/GuildSettingsManager.js` & `scripts/test_web_security.js`]*
- [x] **CHK036** Is non-blocking persistence (`100ms` debounced async `fs.promises.writeFile` in `GuildSettingsManager`) preserved so dashboard configuration saves do not block the Discord gateway or audio event loop? *[Performance, Constitution §III, Plan §1 — Verified in `src/GuildSettingsManager.js:46-58`]*

## 3. Performance & Memory Efficiency

- [x] **CHK037** Are frontend bundle-splitting boundaries (`/dashboard`, `/staff`, `/owner` lazy-loaded) defined so public visitors do not download admin/dashboard code? *[Performance, Plan §2 — Verified via `npm run web:build` (`DashboardPage`, `StaffPortalPage`, `OwnerPortalPage` separate chunks)]*
- [x] **CHK038** Does the SSE change-detector avoid polling Discord REST APIs or mutating player objects, reading only in-memory `discordClient.players` references? *[Efficiency, Plan §4 & §9 — Verified in `web/server.js`]*
- [x] **CHK039** Is the `canManageGuild` live-member lookup bounded by `guild.members.cache.get(userId)` first and a `30s` TTL cache to prevent Discord API rate-limit exhaustion or memory growth? *[Scalability, Plan §9 — Verified in `web/server.js` (`5s` TTL + event invalidation + `forceFresh: true` on mutations)]*

## 4. Regression Testing & Deployment Rollback

- [x] **CHK040** Are all mandatory repository regression checks (`npm test`, `node scripts/test_step8l_autodiscover.js`, `npm run docs:check`, `npm run lint:ui`, `npm run web:build`) plus the new `scripts/test_web_security.js` suite explicitly required before marking implementation complete? *[Verification, Quickstart §3, Constitution §V — Verified `npm run web:build`, `test_web_security.js`, `npm test`, `test_step8l_autodiscover.js`, `docs:check` PASS; `lint:ui` has 0 new violations beyond pre-existing legacy `[fromLegacyEmbed]` baseline]*
- [x] **CHK041** Are automated test requirements defined for `401`/`403` guild read/SSE/write rejection, `/staff` vs `/owner` isolation, `GuildSettingsManager` backward compatibility, and persistence across restart? *[Acceptance Condition, Spec §SC-002..004, Quickstart §3 — Verified in `scripts/test_web_security.js`]*
- [x] **CHK042** Is a zero-downtime, zero-DB-migration rollback path (`USE_LEGACY_WEB=true` or removing `web/dist/` to revert immediately to `web/views/*.html`) explicitly documented for VPS deployment? *[Rollback, Plan §8, Quickstart §2 — Verified in `web/server.js` & `scripts/test_web_security.js`]*
