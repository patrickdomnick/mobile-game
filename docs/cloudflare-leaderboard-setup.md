# Pearl Loom — Cloudflare Workers + D1 Backend Operations & Setup Guide

Run, deploy, update, and monitor a **\$0/month cross-platform global leaderboard** (iPhone, iPad, Android & Desktop PWAs) on **Cloudflare Workers + D1 (Edge SQLite)** — fully integrated with our `main`-branch GitHub Actions workflow.

---

## 1. Local Full-Stack Development (Mock Scores + Real SQLite D1)

Run the live Worker locally on `http://localhost:8787` alongside `pnpm dev` (`http://localhost:5173`):

```bash
# Install Worker deps once
pnpm --dir workers/leaderboard install

# Apply numbered D1 migrations + 220 campaign & 24 seasonal level bounds + 5 AI rivals, then start the Worker
pnpm lb:dev

# Optional: load the realistic local mock players & scores (seed-mock.sql)
pnpm --dir workers/leaderboard run db:local:mock
```

To point your local PWA at your local Worker, temporarily set `public/config.json`:
```json
"leaderboard": {
  "mode": "cloudflare",
  "apiBaseUrl": "http://localhost:8787",
  "requestTimeoutMs": 3500
}
```
> **Dead-server test**: Stop `pnpm lb:dev` (`Ctrl+C`) while playing! Pearl Loom keeps working with zero errors, queues scores in your local Offline Outbox, and auto-flushes the moment the Worker comes back online.

---

## 2. One-Time Production Setup (3 Minutes, \$0/Month)

### Step A — Provision Cloudflare D1 Database
```bash
cd workers/leaderboard
npx wrangler login
npx wrangler d1 create pearl-loom-lb
```
Copy the returned `database_id` into `workers/leaderboard/wrangler.toml`, commit it to `main`, and run your first deploy:
```bash
pnpm lb:deploy
```
Wrangler prints your live edge URL, e.g. `https://pearl-loom-leaderboard.<your-subdomain>.workers.dev`.

### Step B — Enable Automatic GitHub Actions Deploys & 6-Hour Monitoring
In GitHub → **Repository Settings → Secrets and variables → Actions**:
1. Create a scoped Cloudflare API Token (`Account → D1: Edit` + `Account → Workers Scripts: Edit`).
2. Add **Repository Secrets**:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
3. Add **Repository Variable**:
   - `LEADERBOARD_API_URL` = `https://pearl-loom-leaderboard.<your-subdomain>.workers.dev`

### Step C — Activate Live Mode on Your PWA
Update `public/config.json` and push to `main`:
```json
"leaderboard": {
  "mode": "cloudflare",
  "apiBaseUrl": "https://pearl-loom-leaderboard.<your-subdomain>.workers.dev",
  "requestTimeoutMs": 3500
}
```
*(Until those secrets are set, `.github/workflows/deploy-worker.yml` and `.github/workflows/monitor-worker.yml` skip remote steps cleanly so CI stays 100% green!)*

---

## 3. Day-to-Day Backend Updates (Matches Our Solo `main` Workflow)

- **Adding / Editing Levels**:
  1. Re-export `public/levels.json` and run `pnpm lb:export-sql` + `pnpm lb:gen-ai` to regenerate `seed-bounds.sql`, `seed-mock.sql`, and `seed-ai-players.sql` (the 5 AI leaderboard players simulated across all 220 campaign + 24 seasonal boards).
  2. Run `pnpm verify` — **Check #7** in `scripts/check-contracts.mjs` blocks commits if `seed-bounds.sql`, `seed-ai-players.sql`, or API routes ever drift out of sync!
  3. Commit & push to `main` → `.github/workflows/deploy-worker.yml` automatically runs Worker tests, syncs bounds + `seed-ai-players.sql`, deploys the Worker (`~25s`), and smoke-tests `/api/health` before GitHub Pages finishes building (`~60s`).
  4. To seed local or remote D1 manually on demand: `pnpm lb:seed-ai:local` / `pnpm lb:seed-ai:remote` (idempotent `INSERT OR REPLACE` strictly on `ai-player-01..05`, plus a `DELETE` of the retired v3.x `ai-player-06..10` rows, never touching human scores).
- **Schema Changes (Zero-Downtime Expand-and-Contract)**:
  1. Never edit an already-applied migration (`migrations/0001_initial.sql`).
  2. Add a new numbered migration (e.g. `workers/leaderboard/migrations/0002_add_field.sql`) using additive columns with `DEFAULT` values so installed iPhone PWAs on older bundles keep working seamlessly.
  3. Push to `main` → `wrangler d1 migrations apply pearl-loom-lb --remote` applies only pending migrations idempotently!

---

## 4. Monitoring, Live Logs & Emergency Recovery

- **Live Production Log Tail**:
  ```bash
  pnpm lb:tail
  ```
  Structured PII-free JSON telemetry (`score_rejected`, `rate_limited`, `health_db_error`, `internal_error` — zero bearer tokens logged) is also searchable in **Cloudflare Dashboard → Workers & Pages → Logs** (`[observability] enabled = true`).
- **Crash Telemetry → GitHub Issues**: The PWA reports JS exceptions, unhandled rejections, WebGPU validation/device-lost, boot and WASM failures to `POST /api/client-error` (max 5 per session, silent on localhost). The Worker deduplicates them by fingerprint in D1 `client_errors` (and records its own 500s there as `kind = worker`); the daily `sync-feedback-issues.yml` job opens one `crash` Issue per new fingerprint and comments when a known one doubles. Preview with `workflow_dispatch` → `dry_run`. See `docs/specs/spikes/client-error-telemetry.md`.
- **Automated Uptime Alerts**: `.github/workflows/monitor-worker.yml` probes `GET /api/health` every 6 hours verifying `ok === true && db === "ok" && boundsCount >= 220` and emails you automatically via GitHub if unhealthy.
- **5-Second Worker Rollback**:
  ```bash
  pnpm --dir workers/leaderboard run rollback
  ```
- **7-Day Free Point-in-Time DB Recovery (D1 Time Travel)**:
  ```bash
  npx wrangler d1 time-travel restore pearl-loom-lb --timestamp=2026-12-01T10:00:00Z
  ```
- **Instant App Kill-Switch**: Flip `"mode": "mock"` in `public/config.json` (fetched dynamically with `no-cache`) to immediately switch all PWAs off the live backend without rebuilding WASM.
- **Read-Only Production Inspection CLI (`pnpm lb:inspect`)**:
  - Copy `.env.example` → `.env.local` (gitignored) with a scoped **read-only** Cloudflare token (`Account > D1 > Read` + optional `Account > Workers Observability > Read`).
  - Run `pnpm lb:inspect --health` (no token required), `pnpm lb:inspect --db`, `pnpm lb:inspect --board curated:70`, or `pnpm lb:inspect --logs --since 6h --json`.
  - Enforces a strict `SELECT`-only SQL guard (`assertReadOnlySql`) so local inspection can never mutate production D1 rows.

