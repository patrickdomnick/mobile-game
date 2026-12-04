# AGENTS.md — Agentic Workflow & Project Rules

Pearl Loom: a single-screen, WebGPU-raytraced mobile puzzle game for **iPhone 16 (Safari 26+ standalone PWA)**, powered by **TinyGo WebAssembly** and **WGSL**. Every agent in this repo follows these rules.

**Start here:** [`docs/REPO_MAP.md`](docs/REPO_MAP.md) says which file owns what and which files are too big to read whole (grep them instead).

---

## 1. Non-Negotiable Architecture & Platform Constraints

- **Target**: iPhone 16 (`393×852` CSS px, `3x` DPR, portrait, Dynamic Island + Home Indicator safe areas), iOS Safari 26+, installed as a standalone PWA.
- **No scrolling / no browser chrome bleed**: full-bleed `100dvh`, `viewport-fit=cover`, `touch-action: none`, `overscroll-behavior: none`, `user-select: none`; HUD respects `env(safe-area-inset-*)`.
- **Compute / render split**:
  - `sim/` (TinyGo → WASM, `-target=wasip1 -buildmode=c-shared`) owns all game rules, scoring and the flat `float32` scene buffer. Zero allocations in the per-frame `Step` path.
  - `src/renderer/` (WebGPU + WGSL) raytraces from that buffer.
  - `src/` (TypeScript + Vite) is a thin shell: WASM loading, GPU lifecycle, input, PWA, test bridge. Never duplicate game rules in TypeScript.
- **pnpm only** (never npm or yarn).

## 2. Spec-First Workflow

1. **Read only what the task needs**: `docs/specs/01-game-vision.md` (current game truth, short) plus, when relevant, `00-platform-and-tech.md` (locked constraints), `02-verification-and-playtest.md` (test bridge contract), `03-design-philosophy-and-polish.md` (feel principles), `docs/adr/`. The design history is in `docs/specs/history/01-game-vision-deltas.md`: search it, don't load it.
2. **Update the spec with the code**: change the relevant line in `01-game-vision.md`, and add a dated delta section + iteration-log row to the history file (or a spike note in `docs/specs/spikes/`). Mark experiments `Status: Prototyping` until validated by a playable build + E2E, then `Locked` or pruned. Major tradeoffs get a 1-page ADR in `docs/adr/`.
3. **Small vertical slices** over speculative rewrites. Project skills: `.agents/skills/spec-iterate`, `.agents/skills/verify-playtest`.

## 3. Dev Server & Verification Gate

- `pnpm dev` serves a hot-reloading build on **:5173** (Vite also rebuilds `sim/**/*.go` → `public/game.wasm`). E2E uses `pnpm preview` on **:4173**, so both can run at once.
- **Fast loop while editing**: `pnpm check:contracts` (< 100 ms: Go/TS/WGSL ABI parity, WGSL reserved words, `toLinear`, no tile spoiler flags, relative PWA paths, catalog/price and version parity). Run a single unit test with `node --test --test-name-pattern "<name>" tests/unit/<file>.test.mjs`.
- **`pnpm verify:fast`** = everything except the browser playtests: contracts → `test:go` → `test:unit` → `build:wasm` (size budget) → `typecheck` → `vite build`.
- **`pnpm verify`** = `verify:fast` + `pnpm test:e2e` (Playwright iPhone 16 emulation, WebGPU, pixel contrast/saturation audits, zero console/page/HTTP/WebGPU errors, full autonomous gameplay; ~2–3 min). This is the definition of done.
- **Cloud containers**: Go downloads from go.dev may be blocked (`scripts/setup-env.sh` falls back to the Go module proxy). Headless Chromium there has no GPU, so E2E only works with the Linux `--use-angle=vulkan` flag and a Playwright browser matching the pinned version. If E2E can't run, run `pnpm verify:fast` and **say plainly that E2E was not run**. Don't re-run a gate you know can't pass.
- Look at screenshots in `test-results/` only when the change is visual, and only the ones that cover it.

### Learned pitfalls (enforced)
- **Linear-space color**: convert palette colors with `toLinear` (`x * x`) before lighting, encode once with `sqrt`; no per-pixel `pow(c, 2.2)` in loops.
- **No WGSL reserved identifiers** (`meta`, `ref`, `self`, `type`, `using`, …).
- **DOM animations never wake the GPU loop**: HUD tickers update DOM only; `stepTicks` and `rAF` are serialized with `frameInFlight`.
- **No visual spoilers**: never encode solvability in resting tile GPU flags; causal feedback only on tap or explicit Hint.
- **Releases** bump `package.json` version **and** `CACHE_NAME` in `public/sw.js` together. Details: [`docs/release.md`](docs/release.md).

## 4. Autonomous Playtest Contract

Keep `window.__GAME_TEST__` (`src/testBridge.ts`) backward-compatible: extend, never break. It exposes a read-only state snapshot, deterministic stepping and synthetic input so agents and Playwright can play without timing flakiness (see spec 02).

## 5. Git & Releases (solo project)

- **Local sessions with Patrick**: commit each verified step straight to `main` with a small, focused message; push `main` when ready to release or to test on a real iPhone over HTTPS.
- **Cloud / remote agent sessions**: work on the branch you were given, open a PR, and let Patrick merge. Pushing to `main` deploys to production.
- Release, deploy (GitHub Pages + Cloudflare Worker/D1), Dependabot and portability rules: [`docs/release.md`](docs/release.md). Read it before releasing, touching `.github/workflows/`, or changing levels.
- Never commit `node_modules/`, `dist/`, `test-results/` or `public/game.wasm`. Preserve comments, ADRs and spec history; record why an experiment was kept or cut.
