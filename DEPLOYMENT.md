# Swarika 24/7 Production Deployment Guide

## 1. Required Environment Variables
Set these in your hosting provider's secret manager (or `.env` on VPS/Docker):

- `DISCORD_TOKEN` — Bot token from Discord Developer Portal
- `CLIENT_ID` — Application Client ID
- `OWNER_IDS` — Comma-separated Discord Owner user IDs
- `NODE_ENV=production`
- `SESSION_SECRET` — Strong random 32+ character hex string (`openssl rand -hex 32`)
- `CLIENT_SECRET` (or `DISCORD_CLIENT_SECRET`) — Required for `/dashboard` staff OAuth2 login
- `PORT` — HTTP port for `/health` and web dashboard (auto-injected by Railway/Render/Heroku, default `3000`)
- `LAVALINK_HOST`, `LAVALINK_PORT`, `LAVALINK_PASSWORD`, `LAVALINK_SECURE` — Lavalink v4 node details

> **Discord OAuth2 Redirect:** Add `https://your-domain.com/auth/callback` in Discord Developer Portal → OAuth2 → Redirects.

---

## 2. Option A: Docker Compose (Recommended for VPS)
```bash
cp .env.example .env
# Edit .env with your tokens and SESSION_SECRET
docker compose up -d --build
```
- Persistent data is mounted at `./database` and `./logs`.
- View logs: `docker compose logs -f bot`
- Update: `git pull && docker compose up -d --build`
- Roll back: `git checkout <previous-commit> && docker compose up -d --build`

---

## 3. Option B: Railway / Render / Heroku
1. Connect your GitHub repository (`Bipin056/Swarika-Muisc-Bot`).
2. `Procfile` (`web: node index.js`) is detected automatically.
3. Add a persistent volume mounted at `/app/database` so `teamStaff.json`, `npGrants.json`, `botControl.json`, and `guildSettings.json` survive redeploys.
4. Set healthcheck path to `/health` (returns `200` when bot + DB are ready, `503` while booting/degraded).

---

## 4. Option C: Ubuntu VPS + PM2
```bash
npm ci --omit=dev
npm run deploy          # Register slash commands
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup             # Auto-start on server reboot
```
- View logs: `pm2 logs swarika-bot`
- Monitor RAM/CPU: `pm2 monit`
- Update: `git pull && npm ci --omit=dev && pm2 reload ecosystem.config.cjs`
- Roll back: `git checkout <previous-commit> && npm ci --omit=dev && pm2 reload ecosystem.config.cjs`
