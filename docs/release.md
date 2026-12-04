# Release, Deploy & Dependency Rules

Read this only when releasing, deploying, touching CI, or changing levels. Day-to-day rules live in `AGENTS.md`.

## Releasing
- Bump `package.json` `"version"` to `X.Y.Z` **and** `CACHE_NAME` in `public/sw.js` (`pearl-loom-vN`, +1) in the same change, so installed PWAs flush stale WASM/bundles.
- `pnpm check:contracts` Check #8 fails if `package.json` lags behind a `v*.*.*` git tag or mismatches a tagged `HEAD`.
- Pushing a `v*.*.*` tag runs `.github/workflows/release.yml`, which verifies tag ↔ `package.json` parity and publishes the GitHub Release. Cloud sandboxes can't push tags; Patrick tags releases.

## Deploys (automatic on push to `main`)
- `.github/workflows/deploy-pages.yml` publishes the PWA to GitHub Pages at **https://pearl-loom.neuenfeldt.dev** (custom domain via `public/CNAME`).
- `.github/workflows/deploy-worker.yml` runs when `workers/leaderboard/**` or `public/levels.json` changes: Worker SQLite tests → numbered D1 migrations → seeds `seed-bounds.sql` / `seed-ai-players.sql` only when those files change (or when forced via `workflow_dispatch`, to protect the D1 free-tier 100k writes/day) → deploy → `/api/health` smoke test.
- When curated levels change, run `pnpm lb:export-sql` so `seed-bounds.sql` matches `public/levels.json` (Check #7).

## Dependencies
- `.github/dependabot.yml`: weekly grouped PRs (7-day cooldown) for root pnpm, Worker pnpm and GitHub Actions.
- `.github/workflows/ci.yml` verifies every PR with zero secrets; its job name is a required status check on `main`, so don't rename it.
- `.github/workflows/dependabot-auto-merge.yml` squash-merges verified minor/patch/security PRs (`workflow_run` + `--match-head-commit`) and holds majors for review.

## Portability invariant
- Keep `vite.config.ts` at `base: './'` and every runtime asset/PWA URL relative (`./game.wasm`, `./manifest.webmanifest`, `./sw.js`, `./apple-touch-icon.png`), so the same build works on `localhost:4173`, the custom domain and `/pearl-loom/` on Pages. `check:contracts` guards this.

## Hygiene
- Never commit `node_modules/`, `dist/`, `test-results/` or the generated `public/game.wasm`.
