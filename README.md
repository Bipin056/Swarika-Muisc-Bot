<div align="center">
  <img src="assets/banner.png" alt="Swarika Music Bot Banner" width="720" />
  <h1>Swarika™ Discord Music Bot</h1>
  <p><strong>A resilient Discord v14 music bot built on Lavalink v4 (Shoukaku), Discord Components V2 UI, multi-layer YouTube/Spotify/SoundCloud fallback, granular per-staff permissions, and global no-prefix grants.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/node-%3E%3D22.12.0-339933?logo=node.js&logoColor=white" alt="Node.js >= 22.12.0" />
    <img src="https://img.shields.io/badge/discord.js-v14.27-5865F2?logo=discord&logoColor=white" alt="discord.js v14" />
    <img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT" />
    <img src="https://img.shields.io/badge/Lavalink%20%2F%20NodeLink-v4%20Compatible-orange" alt="Lavalink / NodeLink Compatible" />
    <img src="https://img.shields.io/github/actions/workflow/status/Bipin056/Swarika-Muisc-Bot/ci.yml?label=CI" alt="CI Status" />
    <img src="https://img.shields.io/github/last-commit/Bipin056/Swarika-Muisc-Bot" alt="Last Commit" />
    <img src="https://img.shields.io/github/issues/Bipin056/Swarika-Muisc-Bot" alt="Issues" />
    <img src="https://img.shields.io/github/stars/Bipin056/Swarika-Muisc-Bot" alt="Stars" />
    <a href="https://discord.gg/HmF4ysfae4"><img src="https://img.shields.io/badge/Support-Discord-5865F2?logo=discord&logoColor=white" alt="Discord Support" /></a>
  </p>
</div>

---

## Table of Contents
1. [Overview & Highlights](#-overview--highlights)
2. [Feature Matrix](#-feature-matrix)
3. [Screenshots](#-screenshots)
4. [Complete Command Reference](#-complete-command-reference)
5. [Architecture & Folder Structure](#-architecture--folder-structure)
6. [Requirements & Quick Start](#-requirements--quick-start)
7. [Configuration Reference (.env)](#-configuration-reference-env)
8. [Discord Developer Portal Setup](#-discord-developer-portal-setup)
9. [Premium, No-Prefix & Staff Permissions](#-premium-no-prefix--staff-permissions)
10. [Troubleshooting](#-troubleshooting)
11. [FAQ, Roadmap, License & Credits](#-faq-roadmap-license--credits)

---

## ✨ Overview & Highlights

- **Multi-Layer Audio Pipeline:** Primary playback via **Lavalink v4 (Shoukaku v4.3.0)** with `youtube-plugin` + `LavaSrc`, automatic failover to `ytmsearch:` / `scsearch:`, and legacy `@discordjs/voice` + `yt-dlp` (`bestaudio/best`) fallback when no node is reachable.
- **Discord Components V2 UI:** Built with `ContainerBuilder`, `SectionBuilder`, `TextDisplayBuilder`, `SeparatorBuilder`, and interactive buttons/select menus via [ui/components.js](ui/components.js) and guarded by [utils/outgoingGuard.js](utils/outgoingGuard.js).
- **Granular Staff & Owner Tooling:** Prefix-only (and team no-prefix) staff commands with permission groups, editable presets (`Helper`, `Moderator`, `Manager`), interactive `.staffpanel`, confirmation buttons on high-risk actions, and `.cmdaudit` completeness checks.
- **23 Languages & Staff Web Dashboard:** Built-in i18n across 23 locales plus an Express OAuth2 website & login-gated Staff/Owner Operations Dashboard (`/dashboard`) in [web/server.js](web/server.js) with role-based permissions via [utils/access.js](utils/access.js).

---

## 🚀 Feature Matrix

| Category | Features |
|---|---|
| **Playback** | YouTube, YouTube Music, Spotify metadata mirror, SoundCloud, Bandcamp, Twitch, Vimeo, HTTP direct links, playlists, 24/7 mode, smart autoplay, audio filters (`bassboost`, `nightcore`, `8d`, `vaporwave`, `karaoke`, `tremolo`), seek, replay, VC status with source emoji |
| **Queue & Controls** | Paginated `/queue`, `/checkqueue` health check, `.queueinfo`, `.remove`, `.move`, `.jump`, `.clear`, `.history`, `/shuffle`, `/loop` (`off`/`track`/`queue`), interactive Now Playing buttons |
| **Playlists & Favorites** | Saved user playlists (`/playlist`), liked tracks (`❤️` button), `/profile view` & `/profile reset` |
| **Premium** | Server & user premium (`30m`–`lifetime`), 24/7 mode, custom branding (`.custom`), premium redeem codes (`.premium code` + `.redeem`), `.premium transfer`, `.premium stats` |
| **No-Prefix System** | Team no-prefix with `.noprefix on/off`, global no-prefix grants (`.np add/remove/list/check/clear`), per-server & per-channel overrides, one-time expiry notices |
| **Server Settings** | Custom prefix (`/settings prefix`), default volume, announce channel, DJ role (`/djrole`), DJ mode (`/djmode`), 23 languages (`/language`) |
| **Staff & Owner Tools** | 41 team commands: `.shelp`, `.staff`, `.perms`, `.staffpanel`, `.np`, `.userinfo`, `.badge`, `.customer`, `.blacklist`, `.guilds`, `.guild`, `.guildplayers`, `.leaveguild`, `.musicstatus`, `.nodes`, `.forcestop`, `.forcestopall`, `.restartnode`, `.ytstatus`, `.toggle`, `.cooldown`, `.cmdlogs`, `.errors`, `.error`, `.audit`, `.dbstats`, `.diag`, `.cmdaudit`, `.announce`, `.owner` |
| **Reliability** | Multi-node latency-based selection, 1-minute node health checks (DNS/TLS/502/auth), 30-minute `YouTubeHealth` degraded-mode switch to SoundCloud, 10-minute failed-video cache, `playerState.json` restore after restart |
| **UI System** | Components V2 containers, `config/emojis.js` application emoji verification + unicode fallback, `OutgoingGuard` runtime sanitizer, `npm run lint:ui` |
| **Languages (23)** | `ar`, `cs`, `da`, `de`, `en`, `es`, `fi`, `fr`, `hi`, `id`, `it`, `ja`, `ko`, `nl`, `no`, `pl`, `pt`, `ru`, `sv`, `th`, `tr`, `zh_CN`, `zh_TW` |
| **Web Platform *(beta)*** | Express OAuth2 login, status API, store/dashboard views, signed cookies, CSRF & rate limiting |

---

## 📸 Screenshots

> Place screenshots in `assets/screenshots/` before publishing:
> - `assets/screenshots/now-playing.png` — Now Playing Components V2 card
> - `assets/screenshots/help.png` — `/help` interactive module menu
> - `assets/screenshots/queue.png` — Paginated `/queue` screen
> - `assets/screenshots/premium.png` — `/premium` status card
> - `assets/screenshots/staff-panel.png` — `.staffpanel` permission selector

---

## 📖 Complete Command Reference

<!-- COMMANDS_TABLE_START -->
> Auto-generated from `handlers/commandRegistry.js` (`86` total: `45` public, `41` team-only, `34` slash, `52` prefix-only). Full details in [docs/COMMANDS.md](docs/COMMANDS.md).

<details open>
<summary><strong>Public Commands by Module</strong></summary>

#### 🎵 Music (13)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `filters` | `filter` | `/filters` | Apply or clear an audio filter preset | Voice Channel / DJ | Slash + Prefix |
| `join` | `connect` | `/join` | Make the bot join your current voice channel without starting music | Voice Channel | Slash + Prefix |
| `nowplaying` | `np` | `/nowplaying` | Shows information about currently playing song | Everyone | Slash + Prefix |
| `play` | `p` | `/play <song or url>` | Plays music - Supports Spotify, YouTube, SoundCloud or direct links | Voice Channel | Slash + Prefix |
| `previous` | `prev` | `/previous` | Plays the previous track in history | Voice Channel / DJ | Slash + Prefix |
| `search` | — | `/search <query>` | Search music on Spotify (primary) or YouTube (fallback) | Voice Channel | Slash + Prefix |
| `seek` | — | `/seek <time>` | Seek to a timestamp in the current track (e.g. 90 or 1:30) | Voice Channel / DJ | Slash + Prefix |
| `skip` | `s` | `/skip` | Skips the currently playing track | Voice Channel / DJ | Slash + Prefix |
| `pause` | `pa` | `.pause` | Pause the currently playing track | Voice Channel / DJ | Prefix-only |
| `resume` | `r` | `.resume` | Resume a paused track | Voice Channel / DJ | Prefix-only |
| `stop` | `st` | `.stop` | Stop playback and clear the queue | Voice Channel / DJ | Prefix-only |
| `replay` | `restart` | `.replay` | Restart the current track from the beginning | Voice Channel / DJ | Prefix-only |
| `disconnect` | `dc`, `leave` | `.disconnect` | Disconnect the bot from the voice channel | Voice Channel / DJ | Prefix-only |

#### 📜 Queue (10)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `checkqueue` | `cq` | `/checkqueue` | Checks every queued song for a valid playable source asynchronously | Everyone | Slash + Prefix |
| `clearqueue` | `clear` | `/clearqueue` | Clear all upcoming tracks in the queue | Voice Channel / DJ | Slash + Prefix |
| `jump` | — | `/jump <position>` | Jump directly to a track in the queue | Voice Channel / DJ | Slash + Prefix |
| `loop` | `l` | `/loop` | Set the playback loop mode | Voice Channel / DJ | Slash + Prefix |
| `move` | — | `/move <from> <to>` | Move a queued track to a new position | Voice Channel / DJ | Slash + Prefix |
| `queue` | `q` | `/queue [page]` | Shows the current music queue | Everyone | Slash + Prefix |
| `remove` | `rm` | `/remove <position>` | Remove a track from the queue by position | Voice Channel / DJ | Slash + Prefix |
| `shuffle` | `sh` | `/shuffle` | Shuffles the current music queue | Voice Channel / DJ | Slash + Prefix |
| `history` | `recent` | `.history` | View recently played tracks in this server | Everyone | Prefix-only |
| `queueinfo` | `qi` | `.queueinfo` | Show the interactive queue screen | Everyone | Prefix-only |

#### 💿 Playlists (2)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `playlist` | `pl` | `/playlist <create\|add\|play\|list\|delete>` | Plays a playlist by keyword/name or URL (YouTube, Spotify) | Everyone | Slash + Prefix |
| `profile` | — | `/profile <view\|reset>` | View or reset your saved music profile, playlists, and favorites | Everyone | Slash + Prefix |

#### ♾️ Autoplay and 24/7 (2)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `247` | — | `/247` | Toggle 24/7 voice channel mode (Premium) | Premium / Manage Server | Slash + Prefix |
| `autoplay` | — | `/autoplay` | Toggle smart autoplay when the queue ends | Voice Channel / DJ | Slash + Prefix |

#### 💎 Premium (3)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `premium` | `prem` | `/premium [status]` | View Swarika Premium status and perks for this server and your account | Everyone | Slash + Prefix |
| `redeem` | — | `.redeem <code>` | Redeem a premium activation code | Everyone | Prefix-only |
| `custom` | `branding` | `.custom <preview\|nickname\|avatar\|color\|reset>` | Customize bot nickname, avatar, and embed color for your server | Server Owner + Premium | Prefix-only |

#### ⚙️ Settings (5)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `djmode` | — | `/djmode <on\|off>` | Toggle DJ Mode for music controls | Manage Server | Slash + Prefix |
| `djrole` | — | `/djrole <set\|remove\|show>` | Configure the DJ role for music controls | Manage Server | Slash + Prefix |
| `language` | — | `/language` | Changes server language | Manage Server | Slash + Prefix |
| `settings` | — | `/settings <show\|prefix\|volume\|announce>` | Configure per-server bot settings (prefix, default volume, announce channel) | Manage Server | Slash + Prefix |
| `volume` | `v` | `/volume <0-100>` | Set the playback volume (0-100) | Voice Channel / DJ | Slash + Prefix |

#### ℹ️ Info (8)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `about` | — | `/about` | Learn about the bot, its architecture, and credits | Everyone | Slash + Prefix |
| `commands` | — | `/commands` | Shows all Swarika bot commands, documentation, and features | Everyone | Slash + Prefix |
| `help` | — | `/help [category\|command]` | Shows Swarika bot commands, documentation, and features | Everyone | Slash + Prefix |
| `ping` | `latency` | `/ping` | Checks Swarika bot latency and system status | Everyone | Slash + Prefix |
| `privacy` | — | `/privacy` | View our Privacy Policy and manage or delete your stored data | Everyone | Slash + Prefix |
| `stats` | — | `/stats` | Shows bot performance, Lavalink status, and system statistics | Everyone | Slash + Prefix |
| `support` | — | `/support` | Get the Support Server link, bot invite link, and documentation | Everyone | Slash + Prefix |
| `terms` | — | `/terms` | View the Terms of Service for using this bot | Everyone | Slash + Prefix |

#### 🧩 Other (2)
| Command | Aliases | Usage | Description | Who | Type |
|---|---|---|---|---|---|
| `previewui` | — | `.previewui` | Preview sample Queue and Track Controls UI screens | Everyone | Prefix-only |
| `ticket` | `tickets` | `.ticket <info\|help\|setup\|config>` | View support ticket info or manage support tickets | Everyone / Staff | Prefix-only |

</details>

<details>
<summary><strong>Staff & Owner Commands (Prefix-Only & Team No-Prefix)</strong></summary>

#### 🛡️ Staff (3)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `staff` | `.staff <add\|remove\|list> [@user\|ID] [preset]` | Manage bot staff members (add/remove Owner only; list Staff+) | `staff_view` |
| `noprefix` | `.noprefix [on\|off]` | Toggle your personal team no-prefix mode on/off | `staff_view` |
| `shelp` | `.shelp [category\|keyword]` | Open the interactive Staff & Owner Help Panel or search staff commands | `staff_view` |

#### ⚡ No-Prefix (1)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `np` | `.np <add\|remove\|list\|check\|clear\|server\|channel> ...` | Manage global no-prefix grants for any user, server, or channel | `np_manage` |

#### 👤 User Tools (3)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `userinfo` | `.userinfo <@user\|ID>` | View a detailed user profile summary | `user_tools` |
| `badge` | `.badge <add\|remove\|list> [@user\|ID] [badge]` | Manage profile badges (Owner, Staff, Supporter, Premium) | `user_tools` |
| `customer` | `.customer <info\|subscriptions\|orders\|premium> <@user\|ID>` | View customer CRM profile, subscriptions, orders & entitlements | `user_tools` |

#### 💎 Premium Manager (1)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `premium` | `.premium <add\|remove\|status\|list> [server\|user] [id] [duration]` | Manage server & user premium subscriptions (add/remove/status/list) | `premium_manage` |

#### ⛔ Blacklist (1)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `blacklist` | `.blacklist <add\|remove\|list> <id> [reason]` | Blacklist or unblacklist users and servers | `blacklist_manage` |

#### 🌐 Server Tools (4)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `guilds` | `.guilds list [page]` | List all connected servers (paginated) | `server_tools` |
| `guild` | `.guild info <guildId>` | Inspect detailed information about a guild | `server_tools` |
| `leaveguild` | `.leaveguild <guildId>` | Leave a guild (with confirmation, cleans up player & VC status) | `server_tools` |
| `guildplayers` | `.guildplayers <guildId>` | Inspect a specific server's active player, queue, and listeners | `server_tools` |

#### 🎵 Player Tools (5)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `musicstatus` | `.musicstatus [page]` | Paginated list of all active voice players | `player_tools` |
| `forcestop` | `.forcestop <guildId\|all>` | Force stop playback and clean up a guild player (or all with confirmation) | `player_tools` |
| `restartnode` | `.restartnode` | Trigger a Lavalink reconnect cycle and restore players | `bot_control` |
| `nodes` | `.nodes` | List Lavalink nodes with status, latency, players, CPU, and memory | `player_tools` |
| `forcestopall` | `.forcestopall` | Stop every active player across all servers (Owner only) | Owner-only |

#### ⚙️ Bot Control (4)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `reloadcommands` | `.reloadcommands` | Reload command files and re-register public slash commands via REST | `bot_control` |
| `reloademojis` | `.reloademojis` | Re-verify application emojis and report fallbacks | `bot_control` |
| `setstatus` | `.setstatus [playing\|listening\|watching\|competing] <text>` | Update and persist bot activity status (max 128 chars) | `bot_control` |
| `maintenance` | `.maintenance <on\|off>` | Toggle maintenance mode on/off (restricts bot to team) | `bot_control` |

#### 🎛️ Command Control (3)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `prefix` | `.prefix <default <val> \| reset <guildId>>` | Change the default prefix or reset a server's custom prefix | `bot_control` |
| `toggle` | `.toggle <command> <on\|off> [reason]` | Globally enable or disable a public command | `bot_control` |
| `cooldown` | `.cooldown <command> <seconds>` | Adjust a command's cooldown in seconds without restarting | `bot_control` |

#### 📊 Logs and Stats (8)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `ytstatus` | `.ytstatus` | Shows YouTube plugin, yt-dlp, OAuth/poToken, and fallback health status | `logs_view` |
| `cmdlogs` | `.cmdlogs [user\|guild\|command] [page]` | View paginated recent command usage logs | `logs_view` |
| `errors` | `.errors [count]` | View recent error IDs and stack summaries (Owner & Managers) | `logs_view` |
| `error` | `.error <errorId>` | Inspect the full log entry for an error ID | `logs_view` |
| `audit` | `.audit [@user\|ID] [page]` | View paginated staff audit log | `logs_view` |
| `dbstats` | `.dbstats` | View database size, record counts, and last backup time | `logs_view` |
| `stats` | `/stats` | Shows bot performance, Lavalink status, and system statistics | `public` |
| `ping` | `/ping` | Checks Swarika bot latency and system status | `public` |

#### 📢 Announcements (1)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `announce` | `.announce <message>` | Broadcast an announcement container to every server's announce channel (Owner only) | Owner-only |

#### 👑 Owner Only (9)
| Command | Usage | Description | Permission |
|---|---|---|---|
| `owner` | `.owner <shutdown\|restart\|backup>` | Owner-only lifecycle & backup tools (shutdown, restart, backup) | Owner-only |
| `diag` | `.diag` | Dry-run diagnostic check of every team command and permission checks | Owner-only |
| `perms` | `.perms <list\|@user\|grant\|revoke\|preset> ...` | Inspect and manage per-staff granular permissions and presets (Owner only) | Owner-only |
| `staffpanel` | `.staffpanel <@user\|ID>` | Open an interactive Components V2 permission panel for a staff member (Owner only) | Owner-only |
| `resetdata` | `.resetdata <@user\|ID>` | Clear a user's saved playlists and favorites (Owner only) | Owner-only |
| `setavatar` | `.setavatar <url>` | Update the bot avatar URL (Owner only) | Owner-only |
| `setname` | `.setname <username>` | Update the bot username (Owner only) | Owner-only |
| `setbanner` | `.setbanner <url>` | Update the bot banner URL (Owner only) | Owner-only |
| `cmdaudit` | `.cmdaudit` | Audit disk command files, registry, and help panels for mismatches (Owner only) | Owner-only |

</details>
<!-- COMMANDS_TABLE_END -->

---

## 🏗️ Architecture & Folder Structure

```mermaid
flowchart LR
    U[Discord User / Team] -->|Slash / Prefix / No-Prefix| R[Command Router & Registry]
    R -->|Public| P[MusicPlayer]
    R -->|Team-Only| T[Team Commands & Access Engine]
    P -->|Primary| L[Lavalink / NodeLink v4]
    L -->|ytsearch / ytmsearch / scsearch| S[YouTube / LavaSrc / SoundCloud]
    P -->|Fallback| Y[yt-dlp + FFmpeg / @discordjs/voice]
    R --> DB[(database/*.json)]
    W[Web Dashboard] --> DB
```

```text
├── assets/               # Banner, logo & screenshot placeholders
├── commands/             # 32 command files (30 public slash + shelp/staff markers)
├── config/               # emojis.js & permissions.js (central rebranding & RBAC)
├── database.example/     # Empty JSON database templates for fresh installs
├── docs/                 # Auto-generated COMMANDS.md
├── events/               # interactionCreate, buttonHandler, modalHandler, guildCreate
├── handlers/             # commandRegistry.js, registerCommands.js, teamCommands.js
├── languages/            # 23 JSON translation files
├── prefix/               # Prefix & no-prefix message dispatcher
├── scripts/              # Deploy, Lavalink setup, yt-dlp update, docs gen, lint & tests
├── src/                  # Core MusicPlayer, LavalinkManager, YouTube, Spotify, Managers
├── ui/                   # Components V2 builders (components.js, config.js, screens.js)
├── utils/                # access.js, botState.js, npGrants.js, outgoingGuard.js, vcStatus.js
└── web/                  # Express OAuth2 dashboard (beta)
```

---

## ⚡ Requirements & Quick Start

### Prerequisites
- **Node.js `>= 22.12.0`** (Node 24 LTS recommended)
- **Java 21+** (required for Lavalink v4.2+ with DAVE) or **NodeLink** / Docker
- **FFmpeg** (bundled via `ffmpeg-static`, or system `ffmpeg`)

### Local Setup
```bash
git clone https://github.com/Bipin056/Swarika-Muisc-Bot.git
cd swarika-music-bot
npm ci
cp .env.example .env
# Edit .env with your DISCORD_TOKEN, CLIENT_ID, OWNER_ID, LAVALINK_* values
npm run lavalink   # Checks Java 21, downloads Lavalink.jar, generates lavalink/application.yml, starts node
npm run deploy     # Registers slash commands
npm start          # Starts the bot
```

### Docker Compose
```bash
cp .env.example .env
cp application.example.yml application.yml
docker compose up -d --build
```

### Panel Hosting (Pterodactyl / VPS)
1. Set startup command to `npm start` (Node 22+ egg).
2. Upload `.env` (never commit it) or configure environment variables in the panel.
3. Point `LAVALINK_HOST`, `LAVALINK_PORT`, and `LAVALINK_PASSWORD` to your Lavalink/NodeLink container.

---

## ⚙️ Configuration Reference (`.env`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `DISCORD_TOKEN` | Yes | — | Discord Bot Token |
| `CLIENT_ID` | Yes | — | Discord Application Client ID |
| `GUILD_ID` | No | — | Guild ID for instant slash deployment (omit for global) |
| `OFFICIAL_GUILD_ID` | No | — | Official support server guild ID |
| `OWNER_ID` / `OWNER_IDS` | Yes | — | Bot Owner Discord user ID(s) |
| `LAVALINK_HOST` | Yes | `127.0.0.1` | Primary Lavalink/NodeLink host |
| `LAVALINK_PORT` | Yes | `2333` | Primary Lavalink port |
| `LAVALINK_PASSWORD` | Yes | `changeme` | Lavalink server password |
| `LAVALINK_SECURE` | No | `false` | Use `https`/`wss` (`true`/`false`) |
| `LAVALINK_NODES` | No | — | JSON array of nodes for multi-node failover |
| `AUDIO_BACKEND` | No | `lavalink` | `lavalink` or `legacy` |
| `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` | No | — | Spotify API credentials for metadata resolution |
| `YT_OAUTH_ENABLED` / `YT_OAUTH_REFRESH_TOKEN` | No | `false` | YouTube plugin OAuth (use a **throwaway** Google account) |
| `YT_PO_TOKEN` / `YT_VISITOR_DATA` | No | — | YouTube `poToken` & `visitorData` for SABR bypass |
| `YT_COOKIES_PATH` | No | — | Path to Netscape `cookies.txt` for `yt-dlp` fallback |
| `YTDLP_AUTO_UPDATE` | No | `true` | Auto-update bundled `yt-dlp` on startup |
| `DEFAULT_PREFIX` | No | `.` | Default command prefix for new servers |
| `STATUS` / `EMBED_COLOR` / `SUPPORT_SERVER` / `WEBSITE` | No | — | Bot presence, theme color, support & web links |
| `FREE_VC_IDLE_TIMEOUT` / `EMPTY_VC_GRACE_PERIOD` | No | `180000` / `7000` | Voice idle & empty-VC grace timers (ms) |
| `VC_STATUS_USE_CUSTOM_EMOJI` | No | `true` | Use application source emojis in VC status |
| `ERROR_WEBHOOK_URL` / `TEAM_LOG_WEBHOOK_URL` | No | — | Discord webhook URLs for error & staff audit logs |
| `SESSION_SECRET` | Prod | — | Required in `NODE_ENV=production` for signed web dashboard cookies |
| `CLIENT_SECRET` / `DISCORD_CLIENT_SECRET` | OAuth | — | Discord Application Client Secret for `/dashboard` OAuth2 login |
| `PORT` / `WEB_PORT` / `NODE_ENV` / `LOG_LEVEL` | No | `3000` / `development` / `info` | Web server port, environment, and logger level |

---

## 🛠️ Discord Developer Portal Setup

1. Create an application at the [Discord Developer Portal](https://discord.com/developers/applications) and add a Bot.
2. Enable **Privileged Gateway Intents**:
   - **Message Content Intent** (required for prefix commands and no-prefix mode)
   - **Server Members Intent** (optional; used for staff/member lookups)
   - Required standard intents: `Guilds`, `GuildVoiceStates`, `GuildMessages`.
3. **Staff & Owner Web Dashboard OAuth2 (`/dashboard`)**:
   - Under **OAuth2 → General**, copy your **Client ID** (`CLIENT_ID`) and **Client Secret** (`CLIENT_SECRET` or `DISCORD_CLIENT_SECRET`).
   - Under **OAuth2 → Redirects**, add `http://localhost:3000/auth/callback` (or your configured `PORT`, e.g. `http://localhost:19818/auth/callback`).
   - `/dashboard` stays hidden behind Discord login and enforces `utils/access.js` (`isTeam` + per-group `canUse`) on every `/api/staff/*` route.
4. **Invite URL** (`bot` + `applications.commands` scopes):
   ```text
   https://discord.com/oauth2/authorize?client_id=YOUR_CLIENT_ID&permissions=3148800&scope=bot%20applications.commands
   ```
4. **Application Emojis:** Upload `link`, `loading` (animated), `youtube`, and `spotify` emojis under *Application → Emojis* (or via `scripts/upload-emojis.js`), then update the IDs in [config/emojis.js](config/emojis.js).
5. **Spotify Credentials:** Create an app in the Spotify Developer Dashboard (note that Spotify's 2026 developer rules apply; Spotify tracks are metadata-matched to YouTube Music / SoundCloud).
6. **Legal URLs:** Set your **Privacy Policy URL** and **Terms of Service URL** in the Developer Portal to your hosted `PRIVACY.md` and `TERMS.md` pages.

---

## 🛡️ Premium, No-Prefix & Staff Permissions

- **Staff Presets** ([config/permissions.js](config/permissions.js)): `Helper` (`staff_view`, `logs_view`, `musicstatus`), `Moderator` (`+ blacklist_manage`, `forcestop`), `Manager` (`+ premium_manage`, `guilds`, `guild`).
- **Owner Controls:** `.staff add @user [preset]`, `.perms grant|revoke|preset`, and `.staffpanel @user` (interactive Components V2 group selector).
- **Global No-Prefix:** `.np add @user [duration]` grants public-command no-prefix across all servers; `.np remove` revokes instantly.
- **Premium:** `.premium add`, `.premium code create`, and public `.redeem <code>` (codes stored as SHA-256 hashes).

---

## 🔀 Sharding (`npm run shard`)

Swarika supports multi-shard scaling out of the box via [shard.js](shard.js) (`discord.js` `ShardingManager`):

- **When to use it:** Recommended once your bot reaches **~2,000+ guilds** (Discord requires sharding at 2,500 guilds) or when distributing voice/audio load across multiple processes.
- **How to start:**
  ```powershell
  npm run shard
  ```
- **Configuration (`.env`):**
  - `SHARD_COUNT=auto` — Automatically calculates optimal shard count from Discord, or set a specific integer (e.g. `2`, `4`).
  - `SHARD_MODE=process` — Spawn shards as isolated OS processes (`process`, recommended) or `worker` threads.
  - `SHARD_RESPAWN=true` — Automatically restarts crashed shards.
  - `SHARDS_PER_CLUSTER=2` & `SHARD_SPAWN_TIMEOUT=30000` — Controls cluster grouping and spawn timeout in milliseconds.
- **Full guide:** See [SHARDING.md](SHARDING.md) for architecture details and cluster tips.

---

## 🔧 Troubleshooting

| Issue | Cause & Fix |
|---|---|
| **Slash commands not showing** | Run `npm run deploy` and verify `CLIENT_ID` + `DISCORD_TOKEN` match. Set `GUILD_ID` for instant guild sync. |
| **YouTube `"Requested format is not available"` / login error** | Run `npm run postinstall` to update `yt-dlp`, ensure Node 22+ is available for JS runtime, or configure `YT_PO_TOKEN` / `YT_OAUTH_REFRESH_TOKEN` (throwaway account). |
| **Lavalink HTTP 502** | Remote node is down behind a reverse proxy. Run a local node with `npm run lavalink` or add healthy nodes in `LAVALINK_NODES`. |
| **Emojis showing as `:name:`** | Upload the 4 application emojis to your Discord Application and update their IDs in [config/emojis.js](config/emojis.js). |
| **Components V2 errors** | Run `npm run lint:ui` to catch `EmbedBuilder`, raw emoji IDs, or shortcodes before deploying. |
| **Voice / DAVE issues** | Ensure Lavalink v4.2+ on Java 21+ is used; legacy fallback uses `@discordjs/voice` + `@snazzah/davey`. |

---

## ❓ FAQ, Roadmap, License & Credits

### FAQ
- **Does the bot record voice or read chat?** No. Voice audio is never recorded, and message content is only checked to match commands.
- **Can I host this without Lavalink?** Yes—if Lavalink is offline, it automatically falls back to `yt-dlp` + FFmpeg, though Lavalink v4.2+ is strongly recommended for production.

### Roadmap
- [x] Lavalink v4 multi-node failover & 1-minute health monitoring
- [x] Discord Components V2 UI & `OutgoingGuard`
- [x] Granular per-staff permissions & global no-prefix grants
- [ ] Web dashboard full Components V2 parity *(beta)*
- [ ] Automated Lavalink metrics Prometheus exporter

### Community, Legal & License
- **License:** [MIT License](LICENSE)
- **Privacy & Terms:** [PRIVACY.md](PRIVACY.md) • [TERMS.md](TERMS.md)
- **Contributing & Support:** [CONTRIBUTING.md](CONTRIBUTING.md) • [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) • [SECURITY.md](SECURITY.md) • [SUPPORT.md](SUPPORT.md) • [CHANGELOG.md](CHANGELOG.md)
- **Credits:** Built with [discord.js](https://discord.js.org/), [Shoukaku](https://github.com/shipgirlproject/Shoukaku), [Lavalink](https://github.com/lavalink-devs/Lavalink), [youtube-source](https://github.com/lavalink-devs/youtube-source), [LavaSrc](https://github.com/topi314/LavaSrc), and [yt-dlp](https://github.com/yt-dlp/yt-dlp). See [NOTICE](NOTICE) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
