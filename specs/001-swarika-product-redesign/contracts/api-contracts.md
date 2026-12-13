# API & SSE Contracts: Swarika — Complete Product Redesign

**Feature**: `001-swarika-product-redesign` | **Date**: 2026-12-13

All endpoints are hosted on the existing Express `5.2.1` server (`web/server.js`). Mutating `/api/*` endpoints inherit the existing CSRF `Origin` check and IP rate limiter.

---

## 1. Discord Authorization Helper (Server-Side)

Used on **every** `/api/guilds/:guildId*` read and write route:

```js
// Permissions bits (BigInt): ADMINISTRATOR = 0x8n, MANAGE_GUILD = 0x20n
async function canManageGuild(reqUser, guildId, discordClient, authManager)
```
1. If `!reqUser`: return `{ allowed: false, status: 401 }`.
2. If `authManager.isBotOwner(reqUser.id)`: return `{ allowed: true, reason: 'bot_owner' }`.
3. Find `userGuild = (reqUser.guilds || []).find(g => g.id === guildId)`.
   - If `discordClient?.guilds?.cache?.has(guildId)`, attempt live member permission check via `guild.members.fetch(reqUser.id)` (`PermissionFlagsBits.Administrator` or `PermissionFlagsBits.ManageGuild` or `guild.ownerId === reqUser.id`) so revoked Discord permissions take effect immediately.
   - Otherwise validate `userGuild && (userGuild.owner || (BigInt(userGuild.permissions || 0) & 0x28n) !== 0n)`.
4. If check fails: return `{ allowed: false, status: 403 }`.

---

## 2. Authentication & Public Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/auth/discord` | Public | Generates `oauth_state` cookie and redirects to Discord OAuth2 (`identify guilds`). |
| `GET` | `/auth/callback`, `/auth/discord/callback` | Public | Verifies `oauth_state`, exchanges code, upserts `db.data.users[id]`, sets signed `httpOnly` `swarika_user_id`, redirects `/dashboard`. |
| `GET` | `/auth/dev/:userId` | Dev-only | Strictly gated by `NODE_ENV === 'development' && ALLOW_DEV_AUTH === 'true'`; otherwise `404`. |
| `GET` | `/auth/logout` | Any | Clears session cookies and redirects `/`. |
| `POST` | `/auth/logout` | Any | *(New)* Clears session cookies (`swarika_user_id`, `bh_user_id`) and returns `200 { success: true }`. |
| `GET` | `/health` | Public | Returns bot, Lavalink, database, uptime, memory RSS health (`200` / `503`). |
| `GET` | `/api/status` | Public | Returns live bot, Lavalink, service breakdown, command count, language count. |
| `GET` | `/api/commands` | Public | Returns `{ success, commands, categories, catalog }`. |
| `GET` | `/api/team` | Public | Returns `{ success, team }` via `teamManager.getTeamMembers(discordClient)`. |
| `GET` | `/api/products` | Public | Returns `db.data.products`. |
| `GET` | `/api/me` | Optional Cookie | Returns `{ success, loggedIn, user, inSupportServer, individualNoPrefix, userStats, guilds, isOwner, isStaff }`. |

---

## 3. Customer Guild & Playback Endpoints

### `GET /api/guilds/:guildId`
- **Auth / Authz**: Authenticated + `canManageGuild` (`401` if logged out, `403` if not guild owner/`ADMINISTRATOR`/`MANAGE_GUILD`/Bot Owner).
- **Response `200`**:
  ```json
  {
    "guildId": "123...",
    "isPremium": false,
    "isBotInGuild": true,
    "branding": {},
    "channels": [{ "id": "456...", "name": "music-chat", "type": 0 }],
    "roles": [{ "id": "789...", "name": "DJ" }],
    "settings": {
      "prefix": ".",
      "defaultVolume": 100,
      "announceChannelId": null,
      "allowedChannels": [],
      "restrictedChannels": [],
      "defaultAutoplay": false,
      "defaultLoop": "off"
    },
    "dj": { "djMode": false, "twentyFourSeven": false, "djRoleId": null },
    "language": "en",
    "availableLanguages": ["en"],
    "player": { "...PlayerSnapshot or null..." }
  }
  ```

### `GET /api/guilds/:guildId/stream` *(New SSE Endpoint)*
- **Auth / Authz**: Authenticated + `canManageGuild` (`401` / `403`).
- **Headers**: `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`.
- **Lifecycle**:
  - Sends immediate `event: snapshot\ndata: <PlayerSnapshot JSON>\n\n`.
  - Emits `event: snapshot` whenever player state changes (throttled/diffed at <= 1 event/sec per guild).
  - Emits `: heartbeat\n\n` every `25000ms` to keep proxies/Cloudflare/Nginx alive.
  - Hard cap of `3` concurrent SSE streams per userId (`429` if exceeded) and automatic cleanup on `req.on('close')`.

### `POST /api/guilds/:guildId/settings`
- **Auth / Authz**: Authenticated + `canManageGuild` (`401` / `403`).
- **Request Body**:
  ```json
  {
    "prefix": ".",
    "defaultVolume": 80,
    "djMode": true,
    "djRoleId": "789...",
    "announceChannelId": "456...",
    "allowedChannels": ["456..."],
    "restrictedChannels": [],
    "defaultAutoplay": true,
    "defaultLoop": "queue",
    "language": "en"
  }
  ```
- **Validation**:
  - `prefix`: trimmed string `1..5` chars.
  - `defaultVolume`: integer `0..100`.
  - `defaultLoop`: `'off' | 'track' | 'queue'`.
  - Channel/role IDs: `/^\d{15,22}$/` or `null`; `allowedChannels` & `restrictedChannels` max 50 unique IDs each.
- **Response `200`**: Updated `{ success: true, settings, dj, language }` (`400` on invalid input).

### `POST /api/guilds/:guildId/247`
- **Auth / Authz**: Authenticated + `canManageGuild`. Toggles `djManager.set247Mode(guildId, next)`.

### `POST /api/guilds/:guildId/player`
- **Auth / Authz**: Authenticated + `canManageGuild` (`401` / `403`).
- **Request Body**: `{ action: 'togglePause' | 'skip' | 'stop' | 'volume' | 'loop' | 'shuffle' | 'autoplay', value?: number | string }`
- **Errors**: `404` if no active player; `400` on invalid action/value; `500` on player error.

### `POST /api/guilds/:guildId/branding` & `POST /api/guilds/:guildId/branding/reset`
- **Auth / Authz**: Preserves `brandingManager.canManageBranding(...)` + `canManageGuild`.

### Customer Profile, Orders & Tickets
- `GET /api/me/music-profile`, `POST /api/me/music-profile/reset`
- `GET /api/orders`
- `GET /api/tickets`, `POST /api/tickets`

---

## 4. Staff Portal (`/staff` -> `/api/staff/*`)

Strictly gated by `requireStaff` (`access.isTeam(req.user.id)`) + per-group `requireGroup(...)`:
- `GET /api/staff/session`, `GET /api/staff/overview`
- `GET /api/staff/noprefix`, `POST /api/staff/noprefix/add`, `POST /api/staff/noprefix/revoke` (`np_manage`)
- `GET /api/staff/blacklist`, `POST /api/staff/blacklist/add`, `POST /api/staff/blacklist/remove` (`blacklist_manage`)
- `GET /api/staff/users/:userId`, `POST /api/staff/users/:userId/badges`, `POST /api/staff/users/:userId/reset` (`user_tools`)
- `GET /api/staff/guilds`, `POST /api/staff/guilds/:guildId/leave` (`server_tools`)
- `GET /api/staff/players`, `POST /api/staff/players/:guildId/stop`, `POST /api/staff/players/stop-all` (`player_tools`)
- `GET /api/staff/bot`, `POST /api/staff/bot/maintenance`, `POST /api/staff/bot/status` (`bot_control`)
- `GET /api/staff/logs` (`logs_view`), `POST /api/staff/announce` (`announcements`)

---

## 5. Owner Operations Portal (`/owner` -> `/api/owner/*`)

Strictly gated by `authManager.isBotOwner(req.user.id)` (`401` logged out, `403` non-owner):
- `GET /api/owner/analytics`: Strictly `requireBotOwner`-gated (`authManager.isBotOwner(req.user.id)` — Staff receives `403`, using `/api/staff/overview` instead). Returns active guilds, active no-prefix users, products, staff, promo codes, and recent audit logs.
- `GET /api/owner/telemetry` *(New Owner-only endpoint)*: Live Discord client status/ping/uptime/shards/guilds, `LavalinkManager.getStatus()` + per-node `nodeLatencies`/`nodeHealth`/`stats`, active players summary, `process.memoryUsage().rss`, and `botState.getErrorLogs()` + `botState.getAuditLogs()`. Never exposes `.env` secrets.
- `POST /api/owner/pricing`: Update `db.data.products[productId].price` + audit log.
- `POST /api/owner/staff`, `DELETE /api/owner/staff/:userId`: Manage team members + audit log.
- `POST /api/owner/promo`, `POST /api/owner/grant`: Promo codes and manual guild/user entitlements + audit log.
