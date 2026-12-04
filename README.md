# Pearl Loom — Raytraced Pearl Embroidery & Untangle Puzzle

A relaxing, zero-timer, zero-stress single-screen mobile craft puzzle built for **iPhone 16 (Safari 26+ standalone PWA)**, powered by **TinyGo WebAssembly (`~165 KB` raw / `~80 KB` gzip)**, **WebGPU (WGSL) real-time raytracing**, and **zero-asset procedural Web Audio**.

## Live HTTPS PWA (GitHub Pages)

- **URL**: https://pearl-loom.neuenfeldt.dev
- Open in **Safari on iPhone 16** → tap **••• → Share → Add to Home Screen** to install as a full-screen standalone web app with atomic 1-tap in-app updates.
- Deployed automatically by `.github/workflows/deploy-pages.yml` on `push` to `main` (or manual `workflow_dispatch`).

## Highlights

- **Tactile Untangle + Pearl Embroidery**: Tap unblocked directional pearl tiles (`5×5` up to `8×8`) to glide & stitch glossy iridescent pearls onto a champagne-brass embroidery hoop, using a 5-slot recessed porcelain tray for calm, Sudoku-like planning.
- **220 Curated Campaign Levels (4 Worlds × 55 Levels)**:
  - **4 Distinct Raytraced Worlds**: *Jewel Atelier*, *Cyber Arcade*, *Pop Studio*, and *Cathedral Glass* (plus the seasonal *Winter Advent* world).
  - **11 Progressive Size & Mastery Tiers**: Guided `5×5` warmups → themed `.1` celebratory shape levels (`6×6`, `7×7`, `8×8`) → gentle special-pearl introductions → **Tier 11 `8×8 HARDCORE` (`L51–L55`)** crucible with dense multi-special logic challenges.
  - **4 Special Pearls**: 3D sculpted **♥ Heart** (early-placement score bonus), **🌈 Rainbow** (wild surplus pearl), obsidian **? Hidden** (reveals when stitchable), and frosted slate-steel **🔒 Locked** (glowing side locks freed by clearing 4 orthogonal neighbors).
- **Daily Stitch, Random Studio & Custom Mode**: Guaranteed 100% solvable with verified 3-star paths via a 64-bit bitboard flow solver, plus persistent 1-column completed archives and 120 FPS sprite-stamped Retina Level Select previews with star-tier borders (`3★` solid, `2★` dashed, `1★` corners).
- **Final-Color Victory Rush & Optimal Hints**: Automatic upbeat victory lap with zero-error tap-to-queue auto-resolve when 1 color remains; iterative-deepening minimum-tray-cost Hint solver; unlimited Undo.
- **Continuous 24-Hour Solar Lighting & Procedural Soundscape**: Smooth real-world solar drift + zero-asset generative pentatonic Web Audio & native iOS Taptic feedback.
- **Seasonal Events & Live Global Leaderboards**: Time-gated **Winter Advent** (24 daily levels) + global per-board rankings backed by a **Cloudflare Worker + D1** edge API (`level_bounds` anti-cheat validation, 5 calibrated AI rivals across 244 boards, and Safari-native `PL-XXXX-XX` single-use cross-device Sync Codes).
- **iPhone 16 Battery & Architecture Optimized**: True 0-FPS event-driven idle loop, WebGPU `device.lost` recovery, streaming WASM instantiation, and `1,256`-float zero-allocation linear-memory ABI verified by fail-fast contract guards.

## Architecture

| Component | Path | Responsibility |
| :--- | :--- | :--- |
| Simulation & Solver | `sim/` | Deterministic TinyGo → WASM (`-target=wasip1 -buildmode=c-shared`) physics, scoring, 64-bit flow solver, and scene buffer packing |
| Raytraced Renderer | `src/renderer/` | WebGPU + WGSL real-time raytracing/raymarching consuming the flat WASM `float32` scene buffer |
| PWA Shell & Sync | `src/` | Thin TypeScript/Vite shell for WASM loading, touch/pointer input, Service Worker updates, and leaderboard sync |
| Edge Leaderboard API | `workers/leaderboard/` | Cloudflare Worker + D1 SQLite backend with strict origin CORS, SHA-256 hashed tokens, and 244-board score bounds |

## Specs, Verification & Security

- Living specs & ADRs: [`docs/specs/`](docs/specs/) and [`docs/adr/`](docs/adr/)
- Security policy & private vulnerability reporting: [`SECURITY.md`](SECURITY.md)

## Quickstart

```bash
# 1. Install pinned Go (1.26.11), TinyGo (0.44.0), and pnpm dependencies
bash scripts/setup-env.sh

# 2. Run full verification (contract guards + Go tests + Node unit tests + TinyGo WASM + Vite build + headless WebGPU E2E)
pnpm verify
#    (or `pnpm verify:fast` for everything except the browser playtests)

# 3. Start hot-reloading local dev server (auto-rebuilds Go WASM + Vite HMR on port 5173)
pnpm dev
```
