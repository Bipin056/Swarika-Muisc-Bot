# Privacy Policy

**Effective Date:** `2026-12-07`  
**Contact Email:** `bipin29072008@gmail.com`  
**Support Server:** `https://discord.gg/HmF4ysfae4`

> **Notice:** This document is a template adapted to this codebase and does not constitute legal advice. The operator of each hosted instance is responsible for their own deployment and compliance.

---

## 1. Data We Collect and Store

Based on the actual database schemas in `database/*.json`, the bot stores only the operational data required to provide music playback, moderation, and server configuration:

| Data Category | Exact Fields Stored | Storage File | Purpose |
|---|---|---|---|
| **Discord Identifiers** | User IDs, Guild (Server) IDs, Channel IDs, Role IDs | `guildSettings.json`, `djSettings.json`, `teamStaff.json` | Identify servers, voice/announce channels, DJ roles, and staff |
| **Display Metadata** | Usernames, tags, avatars (rendered transiently in Discord UI cards; not archived long-term except in ticket transcripts) | Transient / `music_profiles.json` | Render Now Playing, Queue, and User Info cards |
| **Playback & Queue State** | Current track metadata, queue items, playback position, 24/7 flag | `playerState.json` | Restore queues after restarts and support 24/7 mode |
| **Playlists, Favorites & Stats** | Saved playlists, liked tracks, listening history/profile counts | `music_profiles.json` | User `/playlist`, `❤️` favorites, and `/profile` |
| **Premium & No-Prefix** | Active/expired server & user premium records, SHA-256 hashed redeem codes, global no-prefix grants & self-toggles | `premiumSettings.json`, `premiumCodes.json`, `npGrants.json` | Entitlement verification and no-prefix access |
| **Moderation & Safety** | Blacklisted user/server IDs & reasons, maintenance state, command toggles/cooldowns | `botControl.json` | Prevent abuse and enforce bans |
| **Logs & Audits** | Recent command usage (`userId`, `guildId`, `command`, timestamp; max 200), recent error stacks (max 100), staff audit logs (max 200) | `botControl.json`, `logs/` | Debugging (`.errors`, `.error`), command logs (`.cmdlogs`), and accountability (`.audit`) |
| **Support Tickets** | Ticket metadata and text transcripts of ticket channels | `platformDatabase.json`, `database/transcripts/` | Support ticket resolution |

---

## 2. Message Content & Voice Audio

- **No Voice Recording:** The bot **never** records, stores, or transmits voice channel audio from users.
- **Message Content Intent:** The bot uses Discord's `MessageContent` intent **solely** to detect prefix commands (e.g., `.play`) and no-prefix commands for authorized/granted users. Regular chat messages that do not match a command are ignored immediately and never stored.

---

## 3. Data Retention & Access

- **Retention:** Active settings, playlists, and premium/staff records persist until deleted or revoked. Ring-buffered logs (`cmdLogs`: 200, `errorLogs`: 100, `auditLogs`: 200) automatically overwrite oldest entries. Expired no-prefix grants and premium subscriptions are marked inactive/pruned automatically.
- **Who Can Access It:** Only the Bot Owner(s) configured in `.env` and authorized Staff members (`.audit`, `.userinfo`, `.cmdlogs`, `.errors`) on the hosting instance.

---

## 4. Third-Party Services

When you play or search for music, track queries/URLs (never your private messages) may be sent to:
- **Discord** (API, Gateway, Voice)
- **Audio Node Provider** (self-hosted or configured Lavalink/NodeLink server)
- **YouTube / Google**, **Spotify**, **SoundCloud**, and **Genius** (lyrics) depending on the requested track/command
- **Hosting Provider** where the bot instance runs

---

## 5. Data Deletion & Opt-Out

You can delete your personal saved data at any time:
- Run **`/profile reset`** (or **`/privacy`** → **Delete My Data** button) in Discord to permanently erase your saved playlists, liked favorites, and listening history.
- Run **`.noprefix off`** to opt out of no-prefix command matching.
- For complete deletion of ticket transcripts or server records, contact `bipin29072008@gmail.com` or open a request in `https://discord.gg/HmF4ysfae4`.

---

## 6. Children's Privacy & Security

- This bot is not intended for users under Discord's minimum age requirement (13+, or higher where required by local law).
- Secrets, tokens, and redeem codes are never committed to source control; redeem codes are stored as SHA-256 hashes, and web sessions use signed `httpOnly` cookies.

---

## 7. Changes & Contact

We may update this Privacy Policy as features evolve. Questions or deletion requests can be sent to **`bipin29072008@gmail.com`** or via **`https://discord.gg/HmF4ysfae4`**.
