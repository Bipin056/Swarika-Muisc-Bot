<!--
Sync Impact Report:
- Version change: template -> 1.0.0
- Modified principles:
  - [PRINCIPLE_1_NAME] -> I. Preserve Existing Architecture & Working Features
  - [PRINCIPLE_2_NAME] -> II. Playback Reliability & Error Recovery
  - [PRINCIPLE_3_NAME] -> III. Resource Efficiency & Non-Blocking Runtime
  - [PRINCIPLE_4_NAME] -> IV. Discord Components V2 UI & Permission Integrity
  - [PRINCIPLE_5_NAME] -> V. Verification & Observability
- Added sections:
  - Technical Constraints & Stack
  - Development Workflow & Quality Gates
- Removed sections: None
- Follow-up TODOs: None
-->

# Lilly-Music (Swarika™) Constitution

## Core Principles

### I. Preserve Existing Architecture & Working Features
All improvements MUST build upon the existing Lilly-Music / Swarika codebase without rewriting working subsystems from scratch or assuming a different architecture. The bot operates on a dual-backend audio engine (`Lavalink v4` via `shoukaku` primary with `@discordjs/voice`, `youtube-dl-exec`, and `ffmpeg-static` legacy fallback), a unified command registry (`handlers/commandRegistry.js`, `handlers/teamCommands.js`, `prefix/handler.js`, `commands/*.js`), and JSON-backed persistence (`database/`). Existing command interfaces, aliases, button `customId`s, database schemas, and user-facing features MUST be preserved unless explicitly deprecated.

### II. Playback Reliability & Error Recovery
Audio playback, track transitions, and voice-connection recovery MUST remain deterministic and resilient under network or upstream failures. Track resolution MUST support ordered multi-source fallbacks (`Lavalink` direct -> `yt-dlp` client fallback -> `oEmbed` / `SoundCloud` mirror) without leaving stuck state flags (`isTransitioning`, `_skipInFlight`, `skipRequested`). Any track extraction or stream exception MUST degrade gracefully or advance safely without crashing the guild player or Discord client.

### III. Resource Efficiency & Non-Blocking Runtime
Playlist processing and queue management MUST minimize CPU, RAM, disk I/O, and network usage for 24/7 VPS hosting. Playlists MUST use lightweight metadata extraction (`flatPlaylist` / `skipDownload`) and immediate first-track playback, followed by a bounded background preparation buffer (default 2 upcoming tracks, concurrency 1) guarded by queue-generation cancellation tokens (`queueGeneration`). Full playlists MUST never be downloaded to disk upfront. Completed track streams, resources, and temporary files MUST be cleaned up immediately on track end, and hot-path persistence MUST remain non-blocking (debounced async writes with synchronous flush on shutdown).

### IV. Discord Components V2 UI & Permission Integrity
All new or refactored Discord interfaces MUST use the shared Components V2 builders (`ui/components.js`, `ui/screens.js`, `ui/config.js`) and verified application emojis (`config/emojis.js`), staying within Discord's 40-component and 4000-character limits and acknowledging interactions within 3 seconds. Authorization checks across `utils/access.js`, `src/AuthorizationManager.js`, `src/PremiumManager.js`, `src/EntitlementManager.js`, and `src/DJManager.js` MUST stay synchronized, never bypass security boundaries, and never expose `owner_only` controls to non-owner roles.

### V. Verification & Observability
Every significant change MUST include reproducible automated tests (`scripts/test_*.js`) covering happy paths, edge cases, and failure/recovery scenarios, and MUST pass `npm test`, `node scripts/test_step8l_autodiscover.js`, and `npm run docs:check` before completion. Playback, queue, and permission subsystems MUST emit concise structured diagnostic logs for failures, cancellations, and state transitions without flooding logs on routine operations.

## Technical Constraints & Stack

- **Runtime & Core Libraries**: Node.js `>=22.12.0`, `discord.js` `^14.28.1`, `shoukaku` `4.3.0`, `@discordjs/voice` `^0.19.2`, `prism-media` `^1.3.5`, `ffmpeg-static` `^5.2.0`, `youtube-dl-exec` `^3.1.20`, `spotify-web-api-node` `^5.0.2`.
- **Storage**: Local JSON persistence in `database/` (`node-json-db` and atomic file managers) with shutdown flush hooks; no external database migration required.
- **Deployment Environments**: Must run reliably on both Windows development machines and Linux VPS production hosts.

## Development Workflow & Quality Gates

- **Specification Before Implementation**: Major features and architectural improvements follow Spec Kit stages (`/speckit-constitution` -> `/speckit-specify` -> `/speckit-plan` -> `/speckit-tasks` -> `/speckit-implement`).
- **Quality Gates**: Syntax validation (`node --check`), command registry & help audit (`scripts/test_step8l_autodiscover.js`), UI lint (`npm run lint:ui` clean on all modified/new files), command doc sync (`npm run docs:check`), and targeted feature test suites.
- **Change Hygiene**: Keep edits minimal and localized; never commit or push changes unless explicitly requested by the user.

## Governance

This constitution supersedes ad-hoc development practices for Lilly-Music (Swarika™). All feature specifications, implementation plans, and code changes MUST verify compliance with Core Principles I–V. Amendments require updating this file, incrementing the semantic version (`MAJOR` for incompatible principle changes, `MINOR` for new principles/sections, `PATCH` for clarifications), updating `Last Amended`, and recording a Sync Impact Report.

**Version**: 1.0.0 | **Ratified**: 2026-12-13 | **Last Amended**: 2026-12-13
