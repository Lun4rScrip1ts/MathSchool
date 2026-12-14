# Lunar Proxy

Lunar Proxy is a Node.js web application with a web proxy, app and game libraries, accounts, community chat, friends, projects, soundboard, and AI chat.

## Requirements

- Node.js 20 or newer
- pnpm 10 (version pinned in `package.json`)

## Local setup

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
# Add values for the integrations you enable.
pnpm build
pnpm start
```

The server listens on `0.0.0.0` using `PORT` (default `16723`). Persistent account/community data is stored under `LUNAR_DATA_DIR` (default `./data`). Mount a persistent volume at that path in production.

## Important environment variables

- `PORT`, `NODE_ENV`: server port and runtime mode.
- `LUNAR_DATA_DIR`: persistent data directory.
- `GEMINI_API_KEY`, `GEMINI_MODEL`: optional AI configuration.
- `DISCORD_BOT_TOKEN`, `DISCORD_CHANNEL_ID`, `DISCORD_WEBHOOK_URL`: optional Discord console.
- `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`: all four are required for scheduled external backups.
- `LUNAR_ROLE_MANAGERS`: comma-separated privileged usernames (defaults are in config).
- `CHALLENGE`: set to `false` to disable the optional HTTP Basic Auth challenge; configure users in `config.js`.

## Security and operations

- Never commit `.env`, API keys, Discord tokens, or production credentials.
- Wisp loopback/private IP access is disabled by default to reduce SSRF risk.
- Put production traffic behind HTTPS. Session cookies are HTTP-only and use secure attributes on HTTPS requests.
- Use persistent storage and backups. The current JSON community store is intended for a single app instance; it is not a horizontally scalable database.
- The production image builds the frontend bundle during its build stage and runs as a non-root user.
