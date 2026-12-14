<div align="center">

# Swarika

**High-fidelity Discord Music Bot & Obsidian Mastering Stage Web Platform**

[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22.12.0-10B981?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![discord.js](https://img.shields.io/badge/discord.js-v14.28.1-5865F2?style=flat-square&logo=discord&logoColor=white)](https://discord.js.org/)
[![React](https://img.shields.io/badge/React-19.1-EC4899?style=flat-square&logo=react&logoColor=white)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/License-MIT-8B5CF6?style=flat-square)](LICENSE)

[Features](#feature-showcase) • [Screenshots](#screenshots) • [Architecture](#architecture) • [Installation](#installation-guide) • [Discord OAuth2](#discord-oauth2-setup) • [Deployment](#deployment) • [Commands](#command-reference)

</div>

---

## About Swarika

**Swarika** is a production-ready Discord music bot and synchronized web control platform built on **Node.js**, **discord.js v14**, **Lavalink v4 (Shoukaku)**, **Express 5**, and **React 19 + TypeScript + Vite**.

- **Lavalink v4 + Multi-Source Fallback**: Streams through Shoukaku Lavalink v4 nodes with automatic `@discordjs/voice` / `yt-dlp` fallback across YouTube, Spotify metadata, SoundCloud, and direct URLs.
- **Instant First-Track Playlist Engine**: Extracts flat playlist metadata, resolves track #1 immediately, and preloads up to 2 upcoming tracks in the background with generation-token cancellation.
- **Discord Components V2**: Interactive paginated `/queue` screen (5 tracks per page, stable track UIDs) and ephemeral per-track **Track Controls** (`Play Now`, `Move Up`, `Move Down`, `Move to Top`, `Remove`).
- **Live SSE Web Platform**: Authenticated Customer Dashboard with real-time Server-Sent Events (`/api/guilds/:guildId/stream`) and automatic 3-error REST polling fallback, plus isolated Staff and Owner Operations portals.

---

## Feature Showcase

### Music Engine
- **Instant Playback & Bounded Preload**: Track #1 starts immediately on playlist submission while background preparation stays bounded to 2 upcoming tracks (`concurrency = 1`).
- **Queue & Playback Controls**: Play, Pause, Resume, Skip, Stop, Seek, Shuffle, Remove, Clear, Loop (`off` / `track` / `queue`), and Autoplay 3.0 affinity.
- **DJ & 24/7 Persistence**: Guild-level DJ role enforcement, `24/7` voice channel persistence, default volume, and allowed/restricted channel rules.
- **23 Languages & Custom Branding**: Localized responses across 23 language files and Server Premium custom bot profile branding.

### Web Platform
- **Public Website**: Animated Obsidian Mastering Stage experience (`/` Home, `/features`, `/commands`, `/docs`, `/status`, `/support`, `/team`, `/login`, `/privacy`, `/terms`) built with **Motion for React** (`motion/react`) and `MotionConfig reducedMotion="user"`.
- **Team Directory (`/team`)**: Resolves live Discord avatars (including animated `a_` avatars) via `GET /api/team` with a 60-second server cache invalidated on `userUpdate` / `guildMemberUpdate`.
- **Customer Dashboard (`/dashboard`)**: Overview, My Servers, Music Configuration (prefix, volume, announce channel, DJ mode/role, 24/7, language, allowed/restricted channels, default autoplay/loop), Live Playback Deck, Premium entitlements, Activity/Tickets, and Profile Settings.
- **Staff Portal (`/staff`)**: Scoped `/api/staff/*` operations for No-Prefix grants, blacklists, user lookup, active player inspection, and team audit logs.
- **Owner Operations Portal (`/owner`)**: Bot Owner-only telemetry (`/api/owner/telemetry`, `/api/owner/analytics`), Lavalink node diagnostics, guild inspection, and entitlement management.

### Security
- **Discord OAuth2**: Explicit `DISCORD_REDIRECT_URI` validation (safe local dev fallback; never trusts arbitrary `Host` headers), OAuth `state` CSRF cookie checks, and signed HTTP-only session cookies (`POST /auth/logout` clears sessions).
- **Live Guild Authorization**: `canManageGuild()` validates Guild Owner, `ADMINISTRATOR`, or `MANAGE_GUILD` live against Discord and invalidates caches on `guildMemberUpdate`, `guildMemberRemove`, `guildUpdate`, `guildRoleCreate`, `guildRoleUpdate`, and `guildRoleDelete`.
- **Strict Role Separation**: Customer, Staff (`/api/staff/*`), and Bot Owner (`/api/owner/*`) boundaries are enforced server-side.
- **SSE Resource Limits**: Enforces 3 concurrent streams per user, 100 global active SSE connections, heartbeats, and idempotent cleanup on disconnect/shutdown.

---

## Screenshots

### Public Homepage
![Swarika Public Homepage](docs/screenshots/homepage.png)

### Commands Catalog
![Swarika Commands Page](docs/screenshots/commands.png)

### Team Directory
![Swarika Team Page](docs/screenshots/team.png)

### Customer Dashboard
![Swarika Customer Dashboard](docs/screenshots/dashboard.png)

### Live Playback Console (SSE)
![Swarika Live Playback Interface](docs/screenshots/playback.png)

### Staff Portal
![Swarika Staff Operations Portal](docs/screenshots/staff-portal.png)

### Owner Operations Portal
![Swarika Owner Operations Portal](docs/screenshots/owner-portal.png)

---

## Architecture

```mermaid
flowchart LR
    User["Discord User / Browser"]
    DiscordGW["Discord Gateway & REST"]
    Bot["Discord Bot Runtime\n(index.js • discord.js v14)"]
    Lavalink["Lavalink v4 Node\n(Shoukaku 4.3.0)"]
    VoiceFallback["Voice Fallback\n(@discordjs/voice + yt-dlp)"]
    Web["Express 5 Web Server\n(web/server.js • OAuth2 • SSE)"]
    Frontend["React 19 + Vite SPA\n(web/dist/)"]
    DB[("JSON Persistence Managers\nPlatformDatabase • GuildSettings\nAuthorization • Team • Premium")]

    User <--> DiscordGW
    DiscordGW <--> Bot
    Bot <--> Lavalink
    Bot -. fallback .-> VoiceFallback
    Bot <--> DB
    User <-->|"HTTPS / OAuth2 / SSE"| Web
    Web --> Frontend
    Web <--> DB
    Web <-->|"Live Player & Guild Cache"| Bot
    Frontend -->|"Public / Dashboard / Staff / Owner"| Web
```

---

## Technology Stack

| Layer | Technologies & Verified Versions |
|---|---|
| **Runtime** | Node.js `>=22.12.0`, CommonJS backend |
| **Discord & Audio** | `discord.js@^14.28.1`, `shoukaku@4.3.0`, `@discordjs/voice@^0.19.2`, `@snazzah/davey@^0.1.7`, `youtube-dl-exec@^3.1.20`, `ffmpeg-static@^5.2.0`, `prism-media@^1.3.5`, `spotify-web-api-node@^5.0.2`, `genius-lyrics@^4.4.7` |
| **Web Backend** | `express@^5.2.1`, `cookie-parser@^1.4.7`, `axios@^1.22.0`, `dotenv@^18.0.10`, `node-json-db@^2.6.2` |
| **Web Frontend** | `react@^19.1.0`, `react-dom@^19.1.0`, `react-router-dom@^7.6.0`, `typescript@^5.8.3`, `vite@^6.3.5`, `tailwindcss@^4.1.7`, `@tailwindcss/vite@^4.1.7`, `motion@^15.0.2`, `lucide-react@^0.511.0`, `@radix-ui/*` |

---

## Installation Guide

### 1. Prerequisites
- **Node.js** `>= 22.12.0`
- **Java 17+** (required to run a local Lavalink v4 node)
- **Git**

### 2. Clone Repository
```bash
git clone https://github.com/Bipin056/Swarika-Muisc-Bot.git
cd Swarika-Muisc-Bot
```

### 3. Install Backend & Frontend Dependencies
```bash
npm install
npm install --prefix web/client
```

### 4. Configure Environment Variables
```bash
# Linux / macOS
cp .env.example .env
```
```powershell
# Windows PowerShell
Copy-Item .env.example .env
```
Fill in your credentials in `.env` (never commit `.env`).

### 5. Configure Lavalink (Optional Local Node)
```bash
npm run lavalink
```
Start your Lavalink server according to `application.yml` before starting the bot when using `AUDIO_BACKEND=lavalink`.

### 6. Build Frontend & Deploy Slash Commands
```bash
npm run web:build
npm run deploy
```

### 7. Start the Application
```bash
npm start
```
For sharded production launches:
```bash
npm run shard
```

### 8. Verify Installation
```bash
npm test
node scripts/test_web_security.js
node scripts/test_step8l_autodiscover.js
npm run docs:check
```

---

## Environment Configuration

| Variable | Purpose | Status | Safe Example |
|---|---|---|---|
| `DISCORD_TOKEN` | Discord Bot token | Required | `your_discord_bot_token_here` |
| `CLIENT_ID` | Discord Application / Client ID | Required | `123456789012345678` |
| `CLIENT_SECRET` | Discord OAuth2 Client Secret (or `DISCORD_CLIENT_SECRET`) | Required for Web Login | `your_oauth2_client_secret` |
| `DISCORD_REDIRECT_URI` | Exact Discord OAuth2 callback URL | Required in Production | `https://yourdomain.com/auth/callback` |
| `SESSION_SECRET` | 32+ char hex secret for signing HTTP-only cookies | Required in Production | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `OWNER_ID` | Primary Bot Owner Discord User ID (`OWNER_IDS` / `BOT_OWNER_ID` supported) | Required | `123456789012345678` |
| `PORT` | Web server port (`WEB_PORT` also supported) | Optional (default `3000`) | `3000` |
| `NODE_ENV` | Runtime mode (`development` or `production`) | Recommended | `production` |
| `USE_LEGACY_WEB` | Rollback toggle to serve legacy `web/views/` HTML | Optional (`false`) | `false` |
| `LAVALINK_HOST` | Lavalink server hostname | Required for Lavalink | `127.0.0.1` |
| `LAVALINK_PORT` | Lavalink server port | Required for Lavalink | `2333` |
| `LAVALINK_PASSWORD` | Lavalink server password | Required for Lavalink | `changeme` |
| `LAVALINK_SECURE` | Use TLS (`wss`) for Lavalink | Optional (`false`) | `false` |
| `AUDIO_BACKEND` | Audio backend (`lavalink` or `legacy`) | Optional (`lavalink`) | `lavalink` |
| `SPOTIFY_CLIENT_ID` | Spotify API client ID for metadata lookup | Optional | `""` |
| `SPOTIFY_CLIENT_SECRET` | Spotify API client secret | Optional | `""` |
| `DEFAULT_PREFIX` | Default guild command prefix | Optional (`.`) | `.` |
| `SUPPORT_SERVER` | Official support Discord invite URL | Optional | `https://discord.gg/HmF4ysfae4` |

---

## Discord OAuth2 Setup

1. Open the [Discord Developer Portal](https://discord.com/developers/applications) and select your application.
2. Under **OAuth2 → General**, copy your **Client ID** (`CLIENT_ID`) and **Client Secret** (`CLIENT_SECRET`).
3. Under **OAuth2 → General → Redirects**, register the exact callback URI(s):
   - **Local Development**: `http://localhost:3000/auth/callback`
   - **Production / VPS**: `https://yourdomain.com/auth/callback` (or `http://YOUR_HOST:PORT/auth/callback`)
4. Set `DISCORD_REDIRECT_URI` in `.env` to match your registered production callback URL exactly.
5. Required OAuth2 scopes requested by Swarika: `identify` and `guilds`.

### Troubleshooting
- **`Invalid OAuth2 redirect_uri`**: Verify `DISCORD_REDIRECT_URI` in `.env` matches the Discord Developer Portal Redirect URI character-for-character (protocol, host, port, and `/auth/callback` path).
- **`oauth_not_configured`**: Ensure `CLIENT_SECRET` (or `DISCORD_CLIENT_SECRET`) is set, and in `NODE_ENV=production` ensure `DISCORD_REDIRECT_URI` is explicitly configured.

---

## Deployment

1. Set `NODE_ENV=production`, a strong `SESSION_SECRET`, `CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, and `PORT` in `.env`.
2. Build the React frontend (`npm run web:build`) so Express serves `web/dist/`.
3. If deploying behind **Nginx** with HTTPS, disable proxy buffering on `/api/guilds/` or globally so live SSE playback streams do not buffer:
   ```nginx
   proxy_buffering off;
   proxy_cache off;
   proxy_read_timeout 86400s;
   ```
4. **Instant Legacy Rollback**: Set `USE_LEGACY_WEB=true` in `.env` and restart the server to revert public routes to the legacy static HTML views in `web/views/` without altering bot runtime or APIs.

---

## Command Reference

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
