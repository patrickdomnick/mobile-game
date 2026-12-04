# Spec 02 — Autonomous AI E2E Verification & Playtest Contract

- **Status**: `Locked`
- **Last Updated**: 2026-12-04

---

## 1. Browser Execution Profile

Playwright runs **Chromium** (`channel: "chromium"`) emulating **iPhone 16** (`393×852 @3x`, `hasTouch: true`, `isMobile: true`) on `http://localhost:4173` with SwiftShader Vulkan WebGPU flags (`--enable-unsafe-webgpu --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --enable-features=Vulkan --use-vulkan=swiftshader --ignore-gpu-blocklist`), so it needs no GPU and runs in GitHub CI (on every PR) and cloud containers. Which ANGLE backend can present a WebGPU canvas on SwiftShader depends on the Chromium build: Playwright's pinned Chromium needs `--use-angle=swiftshader`, while some older builds can't create the swap-chain image that way (the device dies on first submit with "A valid external Instance reference no longer exists") and need `--use-angle=vulkan`. On Linux `tests/e2e/webgpu-flags.ts` probes once per run and picks the one that works; `E2E_ANGLE_BACKEND=swiftshader|vulkan` forces it.

---

## 2. Required Test Bridge (`window.__GAME_TEST__`)

The typed contract lives in `src/testBridge.ts` (`GameTestBridge`); extend it, never break it. It exposes:
- `ready(): Promise<void>`
- `getState()` — read-only snapshot including `screen` (`'intro' | 'menu' | 'playing'`), `activeSheet`, `themeIndex` (`0..4`), `themeName`, solar time override, `score`, `streak`, `multiplier`, `stars`, `phase`, `tiles[]` (with projected `screenX`/`screenY`), `audio`, `gallery`, star wallet & loadout, levels catalog, seasonal event state, and `renderer` diagnostics.
- Deterministic stepping & input: `stepTicks(ticks)`, `tapTile(idx)`, `undo()`, `hint()`, `reset()`.
- Level loading: `loadLevel(idx)`, `loadEventLevel(eventId, day)`, `loadMandala(seed)`, `loadCustomSeed(raw)`, `loadCustomGenerated(opts)`, `loadDaily(dateKey?)`.
- Shell control: `setTheme(idx)`, `setTimeOfDayOverride(hours | null)`, `setCalendarDateOverride(isoDate | null)`, `enterGame()`, `openStartMenu()`, `startIntro()`, `skipIntro()`, `openSheet(name)`, `openLeaderboard(levelId?)`, `setPlayerName(name)`, `getLeaderboardStatus()`, `simulateUpdateAvailable()`.

---

## 3. Mandatory E2E Verification Gates

`tests/e2e/playtest.spec.ts` currently runs three end-to-end scenarios:

1. **Onboarding, Menus & Full Gameplay**:
   - First-load 3D unravel intro, tutorial tooltips & scoring guide, Start Menu, theme-synced Level Select (tier pills, star borders, hardcore tier), Daily Library, Random Studio, Custom Builder & archive, special pearl tooltips, leaderboard sheets, Sync settings, German locale, and the in-app update banner.
   - Gameplay: blocked tile taps produce causal blocker feedback without removing the tile, direct stitches build `streak`/`multiplier` and `score`, Undo & Hint work, line-clear trails render, and boards are solved autonomously via real pointer taps until `phase === 'complete'` with progress persisting across `page.reload()`.
   - Canvas luminance-contrast & chromatic-saturation pixel audits across the campaign worlds.
2. **Seasonal Winter Advent**: December 1–24 gating via `setCalendarDateOverride`, the Christmas WebGPU world, festive music, event leaderboard, and the off-season archive.
3. **Pearl Boutique**: Start Menu profile pill, star awards, try-on preview, star purchase, and the custom leaderboard avatar.

Across all scenarios: zero console errors, zero page errors, zero WebGPU validation errors, zero HTTP >= 400 responses, and zero layout overflow. Screenshots are written to `test-results/` for visual inspection.
