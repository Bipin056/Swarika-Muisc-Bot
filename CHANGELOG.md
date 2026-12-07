# Changelog

All notable changes to this project are documented in this file following [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] - 2026-12-07
### Added
- Public open-source release under the MIT License.
- Lavalink v4 (`shoukaku`) multi-node failover, 1-minute node health monitoring, and `npm run lavalink` setup launcher.
- Multi-layer playback fallback: Lavalink YouTube plugin → `ytmsearch` → `scsearch` → `yt-dlp` (`bestaudio/best`), with 10-minute failed-video cache and 30-minute `YouTubeHealth` monitoring.
- Discord Components V2 UI (`ui/components.js`, `ui/screens.js`), verified application emoji registry (`config/emojis.js`), and `OutgoingGuard` runtime sanitizer.
- Auto-discovered command registry (`handlers/commandRegistry.js`), `.cmdaudit`, `npm run lint:ui`, and `npm run docs:commands`.
- Granular per-staff permission groups & presets (`.perms`, `.staffpanel`), global no-prefix grants (`.np`), and self-service `/privacy`, `/terms`, `/about`, `/support`, and `/profile` commands.
