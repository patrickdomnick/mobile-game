# Pearl Loom — Cloudflare Workers + D1 Live Leaderboard Setup

Run a real, cross-platform global leaderboard (iPhone, iPad, Android & Desktop PWAs) on **Cloudflare Free Tier (\$0/month, never auto-pauses)**.

---

## 1. Test Locally With Realistic Mock Scores (2 Minutes)

```bash
# Generate fresh level physics bounds + local mock scores from public/levels.json
node scripts/export-leaderboard-sql.mjs

# Install Wrangler & initialize local SQLite D1 database with mock players
cd workers/leaderboard
pnpm install
pnpm run db:local:init
pnpm run db:local:mock

# Start the local Worker API at http://localhost:8787
pnpm run dev
```

Point `public/config.json` to your local Worker to test live sync, offline outbox, and dead-server resilience:
```json
"leaderboard": {
  "mode": "cloudflare",
  "apiBaseUrl": "http://localhost:8787",
  "requestTimeoutMs": 3500
}
```
> **Dead-server test**: Stop `pnpm run dev` (`Ctrl+C`) while playing! Pearl Loom will continue smoothly with zero errors, save scores to your local Offline Outbox, and sync automatically the moment you start the Worker again.

---

## 2. Deploy Live to Cloudflare (\$0/month Forever)

```bash
cd workers/leaderboard

# 1. Authenticate with your Cloudflare account
npx wrangler login

# 2. Create the production D1 database
npx wrangler d1 create pearl-loom-lb
```

Copy the returned `database_id` into `workers/leaderboard/wrangler.toml`, then initialize production tables (clean — no mock bots!) and deploy:

```bash
# 3. Apply schema + exact 220-level anti-cheat score bounds to production D1
pnpm run db:remote:init

# 4. Deploy the Worker globally to Cloudflare Edge
pnpm run deploy
```

Wrangler outputs your live URL (e.g. `https://pearl-loom-leaderboard.<your-subdomain>.workers.dev`).

Finally, update `public/config.json` in the repo root and push to `main`:
```json
"leaderboard": {
  "mode": "cloudflare",
  "apiBaseUrl": "https://pearl-loom-leaderboard.<your-subdomain>.workers.dev",
  "requestTimeoutMs": 3500
}
```

*(Note: Keep `"mode": "mock"` locally if you want deterministic offline preview rankings without running a Worker.)*

---

## 3. Cross-Device Sync (iPhone + iPad + Android + PC)

1. Play immediately on any device — an anonymous cryptographic profile is created automatically (zero login wall).
2. To link a second device (e.g. link your PC or Android tablet to your iPhone standalone PWA):
   - **Device A**: Open **Settings → Player & Cross-Device Sync** → tap **Generate Sync Code** (valid 15 minutes, single-use).
   - **Device B**: Open **Settings → Player & Cross-Device Sync** → enter the code (e.g. `PL-7K4M-9X`) → tap **Link**.
   - Both devices now share one leaderboard identity, and any higher local scores merge automatically!
