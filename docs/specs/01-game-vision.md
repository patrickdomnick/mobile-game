# Spec 01 — Game Vision & Mechanics (Current Truth)

- **Status**: `Living` · current as of **v4.3.0** (2026-12-04)
- **Rule**: this file describes the game *as it is now*. Keep it short (target < 10 KB). When a change lands, edit the relevant line here and add a dated design delta + iteration-log row to [`history/01-game-vision-deltas.md`](./history/01-game-vision-deltas.md), which holds every past delta (v2.0 → v4.x) and the reasons behind decisions. Search that file instead of reading it whole.

> **Pearl Loom** is a calm, zero-timer tactile puzzle for iPhone 16 (Safari standalone PWA): untangle arrow-tiled pearls off a board and stitch them, color by color, into a raytraced embroidery hoop. Honest deduction (Arrow-Jam / Sudoku), a juicy escalating reward stack (Balatro / Vampire Survivors), real-time WebGPU art. Feel principles: [`03-design-philosophy-and-polish.md`](./03-design-philosophy-and-polish.md).

---

## 1. Core Loop (`Locked`)

- **Board**: `5×5` → `8×8` (up to 64 tiles, `MaxGridTiles = 64`), each tile a pearl with a permanent sharp arrow (`▲ ► ▼ ◄`). Tapping a pearl slides it along its arrow; it leaves only if the lane is clear.
- **Hoop queue**: 3–6 colors, revealed in order (active colors glow top-left). A freed pearl of an active color flies straight to the hoop (**direct stitch**); any other color lands in the **5-slot silk tray**. When a color becomes active, matching tray pearls cascade out.
- **Tray full**: `PhaseTrayFull` when 5 slots are taken and no direct stitch exists → a non-blocking "Tray full" pill above the controls and glowing **Undo** / **Restart** (no modal, v4.3.0).
- **3 embroidery layers** (Core, Mid Ring, Outer Crown) fill in as colors complete.
- **Zero spoilers (`Locked`)**: free tiles are never marked. A blocked tap recoils and beams to its exact blocker. No GPU flag may encode solvability (`check:contracts` guards `flags |= 2`).
- **Final-color rush**: on the last color, music speeds up, wiggles stop, and taps auto-resolve the domino cascade.
- **Active-pearl wiggle**: periodic calm wiggle of unblocked active-color pearls (`config.json` `jiggle.intervalMs = 1250`). Patrick chose to keep this cadence.

## 2. Special Pearls (`Locked`)

- **♥ Heart** (max 3/level): bonus decays linearly from **+2,000** (early) to **+200** (last pearl), independent of the multiplier.
- **🌈 Rainbow**: wild, stitches into any active color (+250).
- **? Hidden**: obsidian until its color is stitchable, then reveals instantly.
- **🔒 Locked**: can't move while all 4 neighbors are occupied (gold side clasps).
- First encounter of each shows a one-time coach tooltip (`seenSpecials`); Settings lists all four.

## 3. Scoring & Stars (`Locked`, v4.0.0)

- Direct stitch `100 × multiplier`, tray cascade `125 × multiplier`; multiplier `×(1 + streak)` capped at `×12`; a tray drop resets the streak.
- `+500` per color clear, `+750` per ring/layer, completion bonuses; Hint `−250`, Undo `−150` (`public/config.json` `scoring`).
- **Stars are score thresholds** per board vs `DirectPerfectScore`: `2★ ≥ 40%`, `3★ ≥ 60%` (rounded to 50). Exported in `State[74..76]` (`StateFloats = 77`) and stored per board in D1 `level_bounds`. Every board has a solver-verified 3★ path.
- **Level end** (v4.3.0): the finished hoop stays on screen for 1.6 s ("Tap to continue", tap skips), then a compact card: stars, `+N pts to ★★★`, hero score, one line with peak streak + clean %, rank line with the rivals directly above and below (always shown) and earned `+N ★`.

## 4. Modes & Content (`Locked`)

- **Journey**: 4 campaigns (Jewel, Neon, Pop, Prism) × 55 = **220 curated levels** in `public/levels.json`, 11 sawtooth tiers (`5×5`→`8×8`, `.1` breather shapes, gentle special debuts, Tier 11 `8×8 HARDCORE` L51–55). Sequential unlock per campaign.
- **Daily Stitch**: one seeded board per local date (read from the Cloudflare-synced trusted clock, like Advent) (themes rotate across the 4 core worlds) + **Daily Library** of past dailies (UI keeps 90).
- **Random Studio** (seed + style + difficulty `Easy 5×5`→`Extreme 8×8`) and **Custom** builder (size, colors, specials, style). Both grant `0★`.
- **Winter Advent** (`sim/events.go`, theme 4): **December-only**. 24 doors, Day N opens Dec N by the Cloudflare-synced trusted clock (`src/events.ts`); outside December it is hidden and every door is closed. Yearly edition keys `event:christmas-<YYYY>:<day>`; the Worker refuses daily/event boards that haven't opened in any timezone yet.
- **Onboarding**: first launch plays the 3D unravel intro into tutorial Level 1 (3 coach tooltips) and a scoring debrief; replayable from Settings.

## 5. Worlds, Light & Sound (`Locked`)

- 5 WebGPU raytraced themes: **0 Jewel Atelier**, **1 Cyber Neon**, **2 Pop Studio**, **3 Cathedral Glass (Prism)**, **4 Winter Advent** (events only). `NumCoreThemes = 4`.
- Real-world 24h solar cycle (Auto by default, manual hour slider in Settings) drives sun angle, warmth and night candlelight.
- Procedural Web Audio (`src/audio/soundscape.ts`): rising pitch per streak, cascade arpeggios, row/column clear swish, Advent music box waltz. Haptics: Vibration API where available; on iPhone a hidden `<input switch>` label gives one Taptic tick per direct tap (not magnitude-scaled).
- Linear-space lighting (`toLinear` in, `sqrt` out); 0-FPS idle when nothing animates.

## 6. Meta: Stars, Boutique & Leaderboards (`Locked`)

- **Star wallet** (`src/gallery.ts`): earned from Journey (max 660★), Advent (72★ per edition) and Daily (3★/day); `available = earned − spent`.
- **Pearl Boutique** (`src/cosmetics.ts`, `src/ui/boutiqueSheet.ts`): 3-slot avatar (Skin, Frame, Emblem), 39 unlockables totaling **692★**. 3 seasonal items (`24★` each, one Advent edition's `72★` for the set) are buyable only in December and kept all year (`Prototyping`, history §22).
- **Leaderboards**: Cloudflare Worker + D1 (`workers/leaderboard/`), anonymous device tokens + 8-char Sync Code linking, server bounds per board, Highest-Score-Wins CRDT sync of every board (dailies kept losslessly in `dailyBestByDate`, up to 2,000 per sync) so server star totals match the device for cosmetics checks, offline outbox (runs stay queued on `426`), 5 calibrated AI players (Linnea M. 3★ … Pippin 1★) on every campaign and Advent board. Clients below `4.0.0` get `426` on writes.
- **Telemetry**: client crashes → `POST /api/client-error` → deduped D1 rows → daily GitHub `crash` issues ([spike](./spikes/client-error-telemetry.md)).

## 7. Tech Contracts (pointers)

- Platform & locked constraints: [`00-platform-and-tech.md`](./00-platform-and-tech.md). Verification & `window.__GAME_TEST__`: [`02-verification-and-playtest.md`](./02-verification-and-playtest.md). ADRs: [`../adr/`](../adr/).
- Scene buffer ABI: **1,320 floats** (`sim/engine.go` `SceneFloats` = `src/main.ts` `SCENE_BUFFER_BYTES / 4` = WGSL `SceneData`), enforced by `pnpm check:contracts`.

## 8. Open / Prototyping

- Calm level end + inline full-tray nudge ([spike](./spikes/calm-level-end.md)) — tune `COMPLETE_ADMIRE_MS` after on-device play.
- December-only seasonal cosmetics (history §22) — awaiting real December play.
- Crash telemetry spike — `Prototyping` until a month of issues shows it's useful.
