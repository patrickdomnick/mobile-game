# Repo Map (read this before exploring)

One line per area: what owns what, and which files are too big to read whole. For **big** files, `grep -n` for the symbol you need and read only that range.

## Game simulation — `sim/` (Go → TinyGo WASM)
- `engine.go` — Engine struct, constants (ABI offsets, `SceneFloats`, `StateFloats = 77`, phases, penalties), buffer layout.
- `gameplay.go` — tap/stitch/tray/cascade rules, scoring, Heart bonus, star thresholds.
- `render_sync.go` — packs scene + state buffers each frame (animations, springs).
- `solver.go` (**big**, 49 KB) — bitboard solver, Hint, 3★ verification, board flow scoring. `three_star_solve.go` — tray-budgeted 3★ proof.
- `artworks.go`, `artworks_shapes.go`, `mandala.go`, `events.go` — curated art, seeded boards (Daily/Random/Custom), Advent levels.
- `ai_players.go` + `cmd/seed-ai-players` — AI leaderboard rows. `cmd/export-levels` — regenerates `public/levels.json`.
- Tests: `engine_test.go` (**big**), `ai_players_test.go`, `seed_bounds_parity_test.go`.

## Rendering — `src/renderer/`
- `raytrace.wgsl` (**big**, 71 KB) — the whole raytracer; `SceneData` struct must match `SceneFloats` (1,320).
- `webgpu.ts` — device lifecycle, upload, device-lost recovery.

## App shell — `src/`
- `main.ts` (**big**, 96 KB, 2.4k lines) — boot, screen state, HUD, input, completion/tray modals, sync wiring. Grep, don't read.
- `wasmBridge.ts` (**big**) — WASM loading + typed `SimSnapshot` reads. `testBridge.ts` — `window.__GAME_TEST__`.
- `gallery.ts` — local progress store (completions, dailies, star wallet, cosmetics ownership, migrations).
- `events.ts` — trusted Cloudflare clock, Advent door gating, edition keys.
- `leaderboard.ts` (types + mock provider), `leaderboardCloudflare.ts` (live client, outbox, sync).
- `cosmetics.ts` (catalog, must match Worker prices), `config.ts` (remote `config.json`), `levels.ts` (remote `levels.json`).
- `i18n.ts` (**big**, EN + DE strings; keep keys in parity), `pwa.ts` (SW + update banner), `errorReporter.ts`.
- `ui/` — `sheets.ts` (**big**, all bottom sheets + Start Menu copy), `cards.ts`, `coach.ts` (tutorial + special tips), `fx.ts` (callouts, shake), `boutiqueSheet.ts`, `avatar.ts`, `leaderboardSheet.ts`.
- `audio/soundscape.ts` — procedural audio + haptics.
- `index.html` (**big**, all overlays/sheets markup), `style.css` (**big**, 105 KB).

## Backend — `workers/leaderboard/`
- `src/index.ts` (**big**, 61 KB) — every API route, bounds checks, sync, cosmetics merge, telemetry.
- `migrations/000N_*.sql` — D1 schema. **Generated, never read whole:** `seed-bounds.sql`, `seed-ai-players.sql`, `seed-mock.sql` (376 KB).

## Data & build
- **Generated, never read whole:** `public/levels.json` (214 KB, one line; regenerate via `sim/cmd/export-levels`, then `pnpm lb:export-sql`), `public/game.wasm`.
- `public/config.json` — live tuning (jiggle, scoring penalties, leaderboard URL). `public/sw.js` — `CACHE_NAME` bump per release.
- `scripts/check-contracts.mjs` — fast guards (ABI parity, WGSL keywords, spoilers, catalog/price parity, version/tag parity).
- `.github/workflows/` — `ci.yml` (PR gate), `deploy-pages.yml`, `deploy-worker.yml`, `release.yml`, Dependabot automerge, feedback/crash issue sync.

## Tests
- `tests/unit/store-and-preview.test.mjs` (client store, providers, events), `worker-api.test.mjs` (Worker against real SQLite). Run one with `node --test --test-name-pattern "<name>" tests/unit/<file>`.
- `tests/e2e/playtest.spec.ts` (**big**, 3 long Playwright playtests; ~2–3 min).

## Docs
- `docs/specs/01-game-vision.md` — current game truth (short). History/rationale: `docs/specs/history/01-game-vision-deltas.md` (**big**, search only).
- `docs/specs/00`, `02`, `03-design-philosophy-and-polish.md` — platform, verification contract, feel principles. `03-campaign-200-plan.md` is superseded.
- `docs/release.md` — release, deploy, Dependabot and portability rules. `docs/cloudflare-leaderboard-setup.md` — Worker/D1 setup.
