# Complete Command Reference

> Auto-generated from [commandRegistry.js](../handlers/commandRegistry.js) via `npm run docs:commands`. Do not edit manually.
> **Totals:** `86` commands (`45` public, `41` team-only, `34` slash+prefix, `52` prefix-only).

## Public Commands

### 🎵 Music (13)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `filters` | `filter` | `/filters` | Apply or clear an audio filter preset | Voice Channel / DJ | Slash & Prefix |
| `join` | `connect` | `/join` | Make the bot join your current voice channel without starting music | Voice Channel | Slash & Prefix |
| `nowplaying` | `np` | `/nowplaying` | Shows information about currently playing song | Everyone | Slash & Prefix |
| `play` | `p` | `/play <song or url>` | Plays music - Supports Spotify, YouTube, SoundCloud or direct links | Voice Channel | Slash & Prefix |
| `previous` | `prev` | `/previous` | Plays the previous track in history | Voice Channel / DJ | Slash & Prefix |
| `search` | — | `/search <query>` | Search music on Spotify (primary) or YouTube (fallback) | Voice Channel | Slash & Prefix |
| `seek` | — | `/seek <time>` | Seek to a timestamp in the current track (e.g. 90 or 1:30) | Voice Channel / DJ | Slash & Prefix |
| `skip` | `s` | `/skip` | Skips the currently playing track | Voice Channel / DJ | Slash & Prefix |
| `pause` | `pa` | `.pause` | Pause the currently playing track | Voice Channel / DJ | Prefix-only |
| `resume` | `r` | `.resume` | Resume a paused track | Voice Channel / DJ | Prefix-only |
| `stop` | `st` | `.stop` | Stop playback and clear the queue | Voice Channel / DJ | Prefix-only |
| `replay` | `restart` | `.replay` | Restart the current track from the beginning | Voice Channel / DJ | Prefix-only |
| `disconnect` | `dc`, `leave` | `.disconnect` | Disconnect the bot from the voice channel | Voice Channel / DJ | Prefix-only |

### 📜 Queue (10)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `checkqueue` | `cq` | `/checkqueue` | Checks every queued song for a valid playable source asynchronously | Everyone | Slash & Prefix |
| `clearqueue` | `clear` | `/clearqueue` | Clear all upcoming tracks in the queue | Voice Channel / DJ | Slash & Prefix |
| `jump` | — | `/jump <position>` | Jump directly to a track in the queue | Voice Channel / DJ | Slash & Prefix |
| `loop` | `l` | `/loop` | Set the playback loop mode | Voice Channel / DJ | Slash & Prefix |
| `move` | — | `/move <from> <to>` | Move a queued track to a new position | Voice Channel / DJ | Slash & Prefix |
| `queue` | `q` | `/queue [page]` | Shows the current music queue | Everyone | Slash & Prefix |
| `remove` | `rm` | `/remove <position>` | Remove a track from the queue by position | Voice Channel / DJ | Slash & Prefix |
| `shuffle` | `sh` | `/shuffle` | Shuffles the current music queue | Voice Channel / DJ | Slash & Prefix |
| `history` | `recent` | `.history` | View recently played tracks in this server | Everyone | Prefix-only |
| `queueinfo` | `qi` | `.queueinfo` | Show the interactive queue screen | Everyone | Prefix-only |

### 💿 Playlists (2)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `playlist` | `pl` | `/playlist <create\|add\|play\|list\|delete>` | Plays a playlist by keyword/name or URL (YouTube, Spotify) | Everyone | Slash & Prefix |
| `profile` | — | `/profile <view\|reset>` | View or reset your saved music profile, playlists, and favorites | Everyone | Slash & Prefix |

### ♾️ Autoplay and 24/7 (2)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `247` | — | `/247` | Toggle 24/7 voice channel mode (Premium) | Premium / Manage Server | Slash & Prefix |
| `autoplay` | — | `/autoplay` | Toggle smart autoplay when the queue ends | Voice Channel / DJ | Slash & Prefix |

### 💎 Premium (3)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `premium` | `prem` | `/premium [status]` | View Swarika Premium status and perks for this server and your account | Everyone | Slash & Prefix |
| `redeem` | — | `.redeem <code>` | Redeem a premium activation code | Everyone | Prefix-only |
| `custom` | `branding` | `.custom <preview\|nickname\|avatar\|color\|reset>` | Customize bot nickname, avatar, and embed color for your server | Server Owner + Premium | Prefix-only |

### ⚙️ Settings (5)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `djmode` | — | `/djmode <on\|off>` | Toggle DJ Mode for music controls | Manage Server | Slash & Prefix |
| `djrole` | — | `/djrole <set\|remove\|show>` | Configure the DJ role for music controls | Manage Server | Slash & Prefix |
| `language` | — | `/language` | Changes server language | Manage Server | Slash & Prefix |
| `settings` | — | `/settings <show\|prefix\|volume\|announce>` | Configure per-server bot settings (prefix, default volume, announce channel) | Manage Server | Slash & Prefix |
| `volume` | `v` | `/volume <0-100>` | Set the playback volume (0-100) | Voice Channel / DJ | Slash & Prefix |

### ℹ️ Info (8)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `about` | — | `/about` | Learn about the bot, its architecture, and credits | Everyone | Slash & Prefix |
| `commands` | — | `/commands` | Shows all Swarika bot commands, documentation, and features | Everyone | Slash & Prefix |
| `help` | — | `/help [category\|command]` | Shows Swarika bot commands, documentation, and features | Everyone | Slash & Prefix |
| `ping` | `latency` | `/ping` | Checks Swarika bot latency and system status | Everyone | Slash & Prefix |
| `privacy` | — | `/privacy` | View our Privacy Policy and manage or delete your stored data | Everyone | Slash & Prefix |
| `stats` | — | `/stats` | Shows bot performance, Lavalink status, and system statistics | Everyone | Slash & Prefix |
| `support` | — | `/support` | Get the Support Server link, bot invite link, and documentation | Everyone | Slash & Prefix |
| `terms` | — | `/terms` | View the Terms of Service for using this bot | Everyone | Slash & Prefix |

### 🧩 Other (2)

| Command | Aliases | Usage | Description | Access | Type |
|---|---|---|---|---|---|
| `previewui` | — | `.previewui` | Preview sample Queue and Track Controls UI screens | Everyone | Prefix-only |
| `ticket` | `tickets` | `.ticket <info\|help\|setup\|config>` | View support ticket info or manage support tickets | Everyone / Staff | Prefix-only |

## Staff & Owner Commands (Prefix-Only + Team No-Prefix)

### 🛡️ Staff (3)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `staff` | — | `.staff <add\|remove\|list> [@user\|ID] [preset]` | Manage bot staff members (add/remove Owner only; list Staff+) | Staff (`staff_view`) | Prefix-only (Team No-Prefix) |
| `noprefix` | `np_toggle` | `.noprefix [on\|off]` | Toggle your personal team no-prefix mode on/off | Staff (`staff_view`) | Prefix-only (Team No-Prefix) |
| `shelp` | — | `.shelp [category\|keyword]` | Open the interactive Staff & Owner Help Panel or search staff commands | Staff (`staff_view`) | Prefix-only (Team No-Prefix) |

### ⚡ No-Prefix (1)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `np` | `npgrant`, `npgrants` | `.np <add\|remove\|list\|check\|clear\|server\|channel> ...` | Manage global no-prefix grants for any user, server, or channel | Staff (`np_manage`) | Prefix-only (Team No-Prefix) |

### 👤 User Tools (3)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `userinfo` | `uinfo` | `.userinfo <@user\|ID>` | View a detailed user profile summary | Staff (`user_tools`) | Prefix-only (Team No-Prefix) |
| `badge` | `badges` | `.badge <add\|remove\|list> [@user\|ID] [badge]` | Manage profile badges (Owner, Staff, Supporter, Premium) | Staff (`user_tools`) | Prefix-only (Team No-Prefix) |
| `customer` | — | `.customer <info\|subscriptions\|orders\|premium> <@user\|ID>` | View customer CRM profile, subscriptions, orders & entitlements | Staff (`user_tools`) | Prefix-only (Team No-Prefix) |

### 💎 Premium Manager (1)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `premium` | `prem` | `.premium <add\|remove\|status\|list> [server\|user] [id] [duration]` | Manage server & user premium subscriptions (add/remove/status/list) | Staff (`premium_manage`) | Prefix-only (Team No-Prefix) |

### ⛔ Blacklist (1)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `blacklist` | `bl` | `.blacklist <add\|remove\|list> <id> [reason]` | Blacklist or unblacklist users and servers | Staff (`blacklist_manage`) | Prefix-only (Team No-Prefix) |

### 🌐 Server Tools (4)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `guilds` | — | `.guilds list [page]` | List all connected servers (paginated) | Staff (`server_tools`) | Prefix-only (Team No-Prefix) |
| `guild` | — | `.guild info <guildId>` | Inspect detailed information about a guild | Staff (`server_tools`) | Prefix-only (Team No-Prefix) |
| `leaveguild` | — | `.leaveguild <guildId>` | Leave a guild (with confirmation, cleans up player & VC status) | Staff (`server_tools`) | Prefix-only (Team No-Prefix) |
| `guildplayers` | `gp` | `.guildplayers <guildId>` | Inspect a specific server's active player, queue, and listeners | Staff (`server_tools`) | Prefix-only (Team No-Prefix) |

### 🎵 Player Tools (5)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `musicstatus` | `botmusicstatus` | `.musicstatus [page]` | Paginated list of all active voice players | Staff (`player_tools`) | Prefix-only (Team No-Prefix) |
| `forcestop` | — | `.forcestop <guildId\|all>` | Force stop playback and clean up a guild player (or all with confirmation) | Staff (`player_tools`) | Prefix-only (Team No-Prefix) |
| `restartnode` | — | `.restartnode` | Trigger a Lavalink reconnect cycle and restore players | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |
| `nodes` | `lavalinknodes` | `.nodes` | List Lavalink nodes with status, latency, players, CPU, and memory | Staff (`player_tools`) | Prefix-only (Team No-Prefix) |
| `forcestopall` | — | `.forcestopall` | Stop every active player across all servers (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |

### ⚙️ Bot Control (4)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `reloadcommands` | — | `.reloadcommands` | Reload command files and re-register public slash commands via REST | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |
| `reloademojis` | — | `.reloademojis` | Re-verify application emojis and report fallbacks | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |
| `setstatus` | — | `.setstatus [playing\|listening\|watching\|competing] <text>` | Update and persist bot activity status (max 128 chars) | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |
| `maintenance` | — | `.maintenance <on\|off>` | Toggle maintenance mode on/off (restricts bot to team) | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |

### 🎛️ Command Control (3)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `prefix` | — | `.prefix <default <val> \| reset <guildId>>` | Change the default prefix or reset a server's custom prefix | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |
| `toggle` | — | `.toggle <command> <on\|off> [reason]` | Globally enable or disable a public command | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |
| `cooldown` | — | `.cooldown <command> <seconds>` | Adjust a command's cooldown in seconds without restarting | Staff (`bot_control`) | Prefix-only (Team No-Prefix) |

### 📊 Logs and Stats (8)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `ytstatus` | — | `.ytstatus` | Shows YouTube plugin, yt-dlp, OAuth/poToken, and fallback health status | Staff (`logs_view`) | Prefix-only (Team No-Prefix) |
| `cmdlogs` | — | `.cmdlogs [user\|guild\|command] [page]` | View paginated recent command usage logs | Staff (`logs_view`) | Prefix-only (Team No-Prefix) |
| `errors` | — | `.errors [count]` | View recent error IDs and stack summaries (Owner & Managers) | Staff (`logs_view`) | Prefix-only (Team No-Prefix) |
| `error` | — | `.error <errorId>` | Inspect the full log entry for an error ID | Staff (`logs_view`) | Prefix-only (Team No-Prefix) |
| `audit` | — | `.audit [@user\|ID] [page]` | View paginated staff audit log | Staff (`logs_view`) | Prefix-only (Team No-Prefix) |
| `dbstats` | — | `.dbstats` | View database size, record counts, and last backup time | Staff (`logs_view`) | Prefix-only (Team No-Prefix) |
| `stats` | — | `/stats` | Shows bot performance, Lavalink status, and system statistics | Staff (`public`) | Slash & Prefix |
| `ping` | `latency` | `/ping` | Checks Swarika bot latency and system status | Staff (`public`) | Slash & Prefix |

### 📢 Announcements (1)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `announce` | `broadcast` | `.announce <message>` | Broadcast an announcement container to every server's announce channel (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |

### 👑 Owner Only (9)

| Command | Aliases | Usage | Description | Access / Group | Type |
|---|---|---|---|---|---|
| `owner` | — | `.owner <shutdown\|restart\|backup>` | Owner-only lifecycle & backup tools (shutdown, restart, backup) | Bot Owner only | Prefix-only (Team No-Prefix) |
| `diag` | — | `.diag` | Dry-run diagnostic check of every team command and permission checks | Bot Owner only | Prefix-only (Team No-Prefix) |
| `perms` | `perm`, `permissions` | `.perms <list\|@user\|grant\|revoke\|preset> ...` | Inspect and manage per-staff granular permissions and presets (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |
| `staffpanel` | `sp` | `.staffpanel <@user\|ID>` | Open an interactive Components V2 permission panel for a staff member (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |
| `resetdata` | — | `.resetdata <@user\|ID>` | Clear a user's saved playlists and favorites (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |
| `setavatar` | — | `.setavatar <url>` | Update the bot avatar URL (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |
| `setname` | — | `.setname <username>` | Update the bot username (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |
| `setbanner` | — | `.setbanner <url>` | Update the bot banner URL (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |
| `cmdaudit` | — | `.cmdaudit` | Audit disk command files, registry, and help panels for mismatches (Owner only) | Bot Owner only | Prefix-only (Team No-Prefix) |
