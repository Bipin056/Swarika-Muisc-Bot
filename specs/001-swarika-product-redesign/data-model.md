# Data Model: Swarika — Complete Product Redesign

**Feature**: `001-swarika-product-redesign` | **Date**: 2026-12-13

## 1. Existing JSON Persistence Preserved (No Migration Required)

All existing managers in `src/` and `database/` remain canonical sources of truth:

- `PlatformDatabase` (`database/platform.json` via `src/PlatformDatabase.js`): `users`, `orders`, `tickets`, `products`, `staff`, `promoCodes`, `entitlements` (`guilds`, `users`), `auditLogs`.
- `DJManager` (`database/djSettings.json` via `src/DJManager.js`): per-guild `{ djRoleId, djMode, allowNormalUsersPlay, twentyFourSeven }`.
- `CustomBrandingManager` (`src/CustomBrandingManager.js`): per-guild `{ botName, avatarUrl, bannerUrl, accentColor, updatedBy, updatedAt }`.
- `EntitlementManager` / `PremiumManager` / `npGrants` / `LanguageManager` / `UserProfileManager` / `botState` / `utils/access.js`.

## 2. Backward-Compatible Extension: `GuildSettingsManager`

File: `src/GuildSettingsManager.js` (`database/guildSettings.json`)

### Existing Schema per Guild
```json
{
  "prefix": ".",
  "defaultVolume": 100,
  "announceChannelId": null
}
```

### Extended Schema per Guild (Backward-Compatible Defaults)
```json
{
  "prefix": ".",
  "defaultVolume": 100,
  "announceChannelId": null,
  "allowedChannels": [],
  "restrictedChannels": [],
  "defaultAutoplay": false,
  "defaultLoop": "off"
}
```

### Field Rules & Validation

| Field | Type | Default | Validation Rule |
| :--- | :--- | :--- | :--- |
| `prefix` | `string` | `process.env.DEFAULT_PREFIX \|\| '.'` | Trimmed non-empty string, max length `5`. |
| `defaultVolume` | `number` | `Number(config.bot?.defaultVolume) \|\| 100` | Finite integer clamped `0..100`. |
| `announceChannelId` | `string \| null` | `null` | Discord snowflake (`/^\d{15,22}$/`) or `null`. |
| `allowedChannels` | `string[]` | `[]` | Array of unique Discord channel snowflakes (`/^\d{15,22}$/`), max `50` entries. Empty `[]` = all voice/text channels allowed. |
| `restrictedChannels` | `string[]` | `[]` | Array of unique Discord channel snowflakes (`/^\d{15,22}$/`), max `50` entries. Disjoint from `allowedChannels` (API rejects or deduplicates overlap). |
| `defaultAutoplay` | `boolean` | `false` | Boolean (`Boolean(val)`). Applied when initializing a new guild player if not overridden. |
| `defaultLoop` | `'off' \| 'track' \| 'queue'` | `'off'` | Enum strictly in `['off', 'track', 'queue']`. |

### Backward Compatibility Guarantee
`getSettings(guildId)` merges missing keys with defaults at read time (`allowedChannels: Array.isArray(s.allowedChannels) ? s.allowedChannels : []`, etc.) without mutating or resetting existing `database/guildSettings.json` records until saved.

## 3. Ephemeral & Runtime Entities (Read-Only Projections)

### `PlayerSnapshot` (from `discordClient.players.get(guildId)`)
```ts
export interface PlayerSnapshot {
  isPlaying: boolean;
  isPaused: boolean;
  volume: number;
  loopMode: 'off' | 'track' | 'queue';
  autoplay: boolean;
  positionMs?: number;
  currentTrack: {
    title: string;
    author: string;
    duration: number;
    thumbnail: string | null;
    url: string | null;
  } | null;
  queueCount: number;
  queuePreview: Array<{
    title: string;
    author: string;
    duration: number;
  }>;
}
```

### `GuildSummary` (returned in `GET /api/me`)
Decorates each Discord OAuth guild with server-computed fields:
- `id`, `name`, `icon`, `owner`, `permissions` (raw Discord bitfield string)
- `canManage: boolean` (server-computed: `owner || (BigInt(permissions) & 0x8n) !== 0n || (BigInt(permissions) & 0x20n) !== 0n || isBotOwner`)
- `hasPremium: boolean`
- `isBotInGuild: boolean`
- `isPlaying: boolean`
- `prefix: string`
- `twentyFourSeven: boolean`

### `OwnerTelemetrySnapshot` (for `/owner`, sourced strictly from live runtime)
- `bot`: `{ ready, tag, pingMs, guildsCount, usersCount, activePlayersCount, uptimeSec, memoryRssMb, shardCount }`
- `lavalink`: `{ state, ready, nodeCount, nodes: Array<{ name, state, latencyMs, health, stats }> }`
- `entitlements`: `{ activeGuilds, activeNoPrefixUsers, products, promoCodes }`
- `logs`: `{ auditLogs, errorLogs }`
