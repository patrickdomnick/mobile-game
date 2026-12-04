# Spec 01 (History) — Game Vision Design Deltas v2.0–v4.x & Iteration Log

> **Archive, not current truth.** This is the full design-delta history (v2.0 pillars → v4.x) and the iteration log, moved here on 2026-12-04 so agents don't load ~20k tokens by default. Numbers in older sections are often superseded (e.g. 7×7 / 49 tiles / 1,248 floats). The current game is described in [`../01-game-vision.md`](../01-game-vision.md). Open this file only to learn *why* something was decided, and search it (`grep -n`) instead of reading it whole.

- **Title**: **Pearl Loom**
- **Status**: `Locked` (v2.0 Rework)
- **Last Updated**: 2026-11-24

> **Pearl Loom** is a vibrant, deeply satisfying, zero-timer tactile puzzle craft game for iPhone 16 — fusing the honest spatial deduction of *Arrow Jam* & *Sudoku*, the juicy escalating reward stack of *Balatro* & *Vampire Survivors*, and real-time **WebGPU raytraced** jewelry/embroidery art across 5 distinct visual themes and a continuous 24-hour real-world solar cycle.

---

## 1. Core Design Pillars (`Status: Locked`)

1. **Honest Deduction — Zero Visual Spoilers**:
   - Every tile on the untangle board renders with identical crispness and a permanent, sharp directional chevron arrow (`▲ ► ▼ ◄`). Free tiles are NEVER given away visually.
   - Tapping a blocked tile clearly shows *why* via a physical recoil lunge + brief highlight pulse on the exact blocking neighbor.
2. **Rich, Substantive Multi-Layer Puzzles (`5×5` → `7×7`, `21–45` Pearls)**:
   - Upgraded 64-bit simulation (`MaxGridTiles = 49`, `MaxHoopPearls = 49`) supporting larger, deeper, genuinely engaging puzzles organized into **3 Embroidery Layers** (*Core*, *Mid Ring*, *Outer Crown*).
3. **Balatro × Vampire Survivors Reward & Tension System**:
   - **Direct-Stitch Clean Streak & Multiplier (`×1 → ×12`)**: Stitching directly without touching the 5-slot tray builds your multiplier, scales micro-screenshake & haptics, climbs harmonic audio pitch, and pops floating callouts (`+300 ×3!`).
   - **Color Clear & Tray Cascade**: Completing an active color launches a luminous hoop shockwave, pulses the background lighting with that jewel's color, awards `+500`, and triggers a staggered Balatro-style cascade draining waiting tray pearls!
   - **Layer / Ring Complete Bonus**: Completing a full embroidery ring triggers a golden wave across the desk, harp fanfare, and `+750 RING BONUS`.
   - **Subtle Tray Tension**: Filling slots `3/5` → `4/5` → `5/5` escalates a rhythmic warm/crimson tension glow on the tray rim and subtle low harmonic pulse.
   - **Meaningful Mastery (No Move Counter)**: Awards **Luster Score**, **Peak Streak**, **Clean %**, and **1–3 Stars (`★–★★★`)** saved in the Gallery.
4. **High-Pop Jewel Graphics & 5 Distinct Visual Themes**:
   - **0 — Jewel Atelier (Default)**: Rich warm espresso-walnut desk, luminous ivory hoop cloth, vivid jewel-enamel pearls (Ruby, Cobalt, Emerald, Solar Gold, Amethyst, Turquoise) with crisp specular highlights & shadows.
   - **1 — Cyber Neon**: Deep midnight cyber-grid desk, glowing neon cyan/magenta tubes, chrome reflections, radiant emissive neon pearls.
   - **2 — Noir Monochrome (B&W)**: High-contrast Art-Deco black & white with 6 distinct geometric pearl inlays (Solid White, Solid Black, Ring, Double Band, Split Half, Diamond) for 100% monochrome readability.
   - **3 — Pop Art**: Vibrant comic halftone yellow/blue backdrop, bold ink-black borders, punchy Warhol primary colors.
   - **4 — Stained Glass**: Cathedral midnight-teal desk with jewel-like glowing colored light pools.
5. **Real-World 24-Hour Solar Day/Night Cycle (Default Auto + User Override)**:
   - Syncs continuously to the local clock by default (`Auto`) across all themes, transforming sun/moon angle, light warmth, twilight dusk, starlight/candlelight, and procedural audio.
   - Users can override or scrub any hour (`00:00 – 23:59`) live in **Settings** (or return to `Auto` real-time sync with one tap).
6. **Living Start Menu, Mode Selector & Settings**:
   - Vibrant tactile Start Menu floating over the live raytraced 3D scene with Mode Selector (**Journey**, **Daily Stitch**, **Endless Mandala**), instant **Visual Theme Switcher**, and **Settings** (24h Solar Override slider, Theme, Sound, Haptics/Screenshake).

---

## 2. Pearl Loom v2.1 Design Delta (`Status: Locked`)

Informed by real-device playtesting of v2.0:

1. **Smart Pinch-Rescue Hint & Fair Score Deduction (Limitless Hint & Undo)**:
   - Upgrade solver with priority-ordered search (preferring tray moves that directly unblock active colors or match the next queued color) and larger visited table (`8192`) so complex mid-game boards solve reliably.
   - **Never-Silent Hint / Dead-End Rescue**: If the player works themselves into a genuine unsolvable dead-end pinch (requiring backtracking), `ComputeHint()` detects the dead end, returns `-2` (`HintNeedsUndo`), highlights the **Undo ↶** button with a golden rescue pulse, and displays `"Pinch! Tap Undo ↶"`. If solvable (or still open), Hint always highlights the optimal next tile.
   - **Risk/Reward Mastery**: Both **Hint** (`-250` Luster Score) and **Undo** (`-150` Luster Score, resets streak) remain 100% limitless in use while deducting points (clamped at 0) so players can never get permanently stuck yet pure mastery is rewarded.
2. **Active-Color Visual Clarity (Zero Spoilers)**:
   - **On the Board**: All alive pearls matching an **active target color** (both blocked and unblocked — preserving 100% zero-spoiler deduction!) receive a non-spoiler `flags |= 16` active-target flag, rendering a luminous breathing halo ring + heightened rim glow so your eyes lock onto target pearls without glancing at the top-left HUD.
   - **On the Embroidery Hoop**: Active-color unstitched pinholes display bright pulsing concentric target beacons, while inactive future pinholes stay calm and muted.
   - **On the HUD**: Active stitch swatches pulse gently to connect the hoop, board, and swatches as one unified visual language.
3. **Native In-Built Thematic Chapters ("Ateliers") — Not a Manual Setting**:
   - Themes are removed from manual Settings/Start Menu toggles and promoted into **5 Curated Chapters × 8 Theme-Matched Patterns = 40 Handcrafted Levels**:
     - **Chapter I — Jewel Atelier** (`0..7`, Theme 0): Gemstone & nature brooches (`5×5` → `7×7`, 21–42 pearls).
     - **Chapter II — Noir Salon** (`8..15`, Theme 2): **Intentionally calmer/easier** monochrome Art-Deco silhouettes (`4×4` → `5×5`, 16–25 pearls, strictly 3–4 geometric B&W pearl types — never cluttered 6-color rainbows).
     - **Chapter III — Cyber Arcade** (`16..23`, Theme 1): Synthwave & neon cyber motifs (`5×5` → `7×6`, 24–38 pearls).
     - **Chapter IV — Pop Studio** (`24..31`, Theme 3): Bold Warhol/comic motifs (`5×5` → `7×6`, 24–38 pearls).
     - **Chapter V — Cathedral Glass** (`32..39`, Theme 4): Grand stained-glass rose windows & prisms (`6×5` → `7×7`, 28–45 pearls).
   - **Daily Stitch & Endless Mandala**: Automatically pick a theme per date/seed (deterministic by calendar date for Daily Stitch, varied per seed for Endless Mandala), adapting pearl count & color count automatically when Noir B&W is rolled!
4. **Graphics & Streamlining Polish**:
   - Crisp 3D tile edge bevel shading + soft contact ambient occlusion beneath every pearl on tiles and hoop.
   - Streamlined Start Menu (Hero + Active Chapter progress + Mode Selector with Daily Theme badge + Chapter Gallery + Clean Settings for 24h Solar Cycle, Sound, Haptics).

---

## 3. Pearl Loom v2.2 Design Delta (`Status: Locked`)

Informed by real-device playtesting of v2.1:

1. **Remove Noir Monochrome Mode (4 Vivid Native Chapters × 8 = 32 Designs)**:
   - Cut Noir B&W completely across Curated Chapters, Daily Stitch, and Endless Mandala.
   - Keep **4 rich, vibrant native Chapters**: **I · Jewel Atelier** (`0..7`), **II · Cyber Arcade** (`8..15`), **III · Pop Studio** (`16..23`), and **IV · Cathedral Glass** (`24..31`).
2. **Temporary Interior-Only Pearl Glow (Keep Stitchboard Glow)**:
   - Active-color pearls on the board do **not** glow permanently and do **not** emit a cheap outer ring onto the tile.
   - Instead, active pearls softly illuminate **from the inside** (subsurface jewel core radiance) for `~2.2s` ONLY when a puzzle starts or when a new color unlocks, then settle cleanly.
   - The top embroidery hoop stitchboard continues showing clean, anti-aliased active stitch targets throughout the puzzle.
3. **Solo Finale Endgame Unlock Rule**:
   - In a `K`-color puzzle (`K >= 3`), the first 2 colors start unlocked, and each completion unlocks the next color **except** the very last color (`queuePos == K - 1`).
   - The final color is held back until the penultimate color is 100% cleared — making the last two colors unlock **separately** (1 active color at a time) for a genuinely engaging endgame!
4. **Analytic 1-SPP Retina Anti-Aliasing & True 0-FPS Battery Idle**:
   - **Analytic Sphere Edge Coverage + Screen-Space SDF Anti-Aliasing** (`raytrace.wgsl`): Every pearl silhouette blends smoothly against the tile/hoop behind it using analytic ray-sphere closest-approach coverage (`smoothstep` over pixel footprint), making every pearl optically **perfectly round with silky-smooth edges** — alongside screen-space AA on the hoop ring, tray, board frame, tiles, and arrows at `2.0x` hardware DPR with zero MSAA overhead.
   - **True 0-FPS Event-Driven Idle**: Stop syncing WASM buffers 60×/sec when idle (sync real-world solar clock every `15s`), and pause WebGPU rendering completely (**0 FPS**) once animations & the `2.2s` interior unlock glow settle!

---

## 4. Pearl Loom v2.3 Design Delta (`Status: Locked`)

Informed by real-device playtesting of v2.2:

1. **4.0-Second Spotlight + Inactive-Pearl Antipattern Dimming**:
   - Increase initial & new-color-unlock interior highlight duration from `2.2s` to **`4.0s`** (`ColorGlowT` decay `dt * 0.25`, holding crisp peak radiance for `~2.6s` before smoothly easing out).
   - **Antipattern Contrast**: While `ColorGlowT` is active for newly unlocked/starting colors, **non-highlighted board pearls and tile cards darken cleanly into rich shadow** (preserving vivid hue with zero gray washout), creating an unmistakable theatrical spotlight on the target pearls without outer tile halos or visual spoilers — while calming overall resting Jewel & Prism intensity so resting pearls look like natural polished gemstones rather than lightbulbs.
2. **Cyber Arcade & Pop Studio Pearl Material Polish**:
   - **Cyber Arcade (`theme == 1`)**: Replace blown-out rim-lit neon discs with sleek, physically rounded 3D obsidian-glass cyber orbs (true directional spherical volume, subtle controlled neon Fresnel edge, dark grazing falloff for silky anti-aliased silhouettes, and calmer tile border hairlines).
   - **Pop Studio (`theme == 2`)**: Remove the centered white specular dot completely; use clean angled comic-book cel shading (warm top-left crescent, punchy flat primary midtone, darker shadow crescent, and crisp anti-aliased dark ink contour).
3. **Mathematically Proven 3-Star Achievability on 100% of Puzzles**:
   - Upgrade `sim/solver.go` with tray-budgeted search (`solveWithTrayBudget`) so `generateSolvableBoard` guarantees EVERY puzzle (all 32 curated Chapter levels, every Daily date seed, and every Endless/custom user seed) has a verified **3-star winning path** (`UndoUsed == 0 && HintsUsed == 0 && TrayUses <= n/6`).
   - Enforced by automated unit tests in `sim/engine_test.go`.
4. **True Procedural Seed Engine & Custom Seed Input (Daily & Endless)**:
   - Both **Daily Stitch** (`YYYYMMDD` date seed) and **Endless Mode** (fresh random 6-digit seed or any user-entered custom seed) are 100% procedurally generated in `sim/mandala.go` across **5 distinct geometric pattern archetypes** (*Petal Blossom*, *Starburst Crown*, *Golden Spiral*, *Crystal Lattice*, *Orbital Constellation*), varying board sizes (`5×5`–`7×6`), pearl counts (`22–38`), and vibrant themes (`0–3`).
   - Players can view the active seed and **enter any custom seed** (numeric or text) from the Chapters & Seeds drawer to replay or share identical verified 3-star procedural puzzles.

---

## 5. Pearl Loom v2.4 Design Delta (`Status: Locked`)

Informed by real-device playtesting of v2.3:

1. **Pure Additive 3.5s Double-Heartbeat Interior Glow (Default = Zero Glow, Zero Dimming)**:
   - Remove all antipattern darkening/dimming on non-target pearls and tile cards (which previously caused active non-new colors and locked tiles to feel oddly altered).
   - **Calm Non-Glowing Default**: At rest, ALL pearls sit in clean physical diffuse + subtle directional gloss with **zero** artificial self-glow or dimming.
   - **Targeted Interior Pulse Only**: ONLY the 2 starting active colors (at puzzle start) and ONLY a newly unlocked color (on color unlock) illuminate vividly **from inside the sphere** with **2 smooth breathing heartbeats over `3.5s`** (`ColorGlowT` decay `dt * 0.285`), then fade cleanly back to the calm non-glowing default and **0 FPS** idle.
2. **Instant Level Completion Screen (`~0.35s` instead of `~2.2s`)**:
   - Gate `#overlay-complete` on `phase === 'complete' && flyingCount === 0` (the exact moment the final pearl lands on the embroidery hoop!) instead of waiting for `CelebrateT` and all shimmer bursts to decay (`!isAnimating`). The celebratory hoop shimmer continues live behind the completion card.
3. **Real iPhone 16 Safari Taptic Engine Haptics**:
   - Supplement `navigator.vibrate()` (unsupported in WebKit/iOS Safari) with the iOS 17.4+/18+/26+ Safari `<input type="checkbox" switch>` label-click bridge inside [`src/audio/soundscape.ts`](../../src/audio/soundscape.ts), firing real native Taptic Engine clicks synchronously on tile taps and button presses in standalone Safari PWA mode.

---

## 6. Pearl Loom v2.5 Design Delta (`Status: Locked`)

Informed by real-device playtesting of v2.4:

1. **Playful Active-Color Pearl Wiggles (Zero-Spoiler & Battery-Smart)**:
   - **On Level Load & On New Color Unlock**: All alive board pearls matching the newly active color(s) perform a joyful, bouncy 3D wiggle + tiny hop right on their tile (the tile card stays still while only the pearl sphere itself shimmies!). Never wiggles non-active colors.
   - **Periodic Ambient Active-Color Wiggle (~every 1.25s during play)**: Randomly chooses **1 alive pearl** of any currently active stitch color (completely independent of whether it is blocked or optimal — 100% zero-spoiler!) and gives it a charming ~0.48s wiggle + hop. Between wiggles (and on Start Menu / drawers / completion), the GPU still sleeps at **true 0 FPS** to protect iPhone 16 battery life.
2. **1-to-1 Color-Matched 3D HUD Swatches & Distinct Palette Separation**:
   - Sharpen hue separation across all 4 vibrant theme palettes (`sim/artworks.go`) — e.g. true Scarlet Ruby vs Amethyst in Jewel Atelier, vivid Flame Red vs Magenta/Amber in Cyber Arcade, crisp Green vs Cyan/Blue across all themes — so every color is unmistakable at a glance.
   - Replace muddy dark-inset flat HUD dots with **ACES-matched miniature 3D radial-gradient pearl swatches** (`hiHex` / `hex` / `loHex` + theme-matched rims such as ink-black borders in Pop Studio) so every swatch in the top-left `STITCH` pill looks like an exact miniature copy of the raytraced 3D pearl on the board below.

---

## 7. Pearl Loom v2.6 Design Delta (`Status: Locked`)

Informed by real-device iPhone 16 Safari playtesting of v2.5:

1. **iOS 26.5+ Direct-Tap Native Taptic Engine Haptics**:
   - Apple WebKit in iOS 26.5 patched programmatic `label.click()` calls on hidden `<input type="checkbox" switch>` elements.
   - Render a viewport-resident transparent `<input id="ios-haptic-switch" type="checkbox" switch>` (`opacity: 0.001`, native appearance intact) paired with a transparent `<label id="canvas-haptic-layer" for="ios-haptic-switch">` over the gameplay canvas and clipped transparent `<label>` overlays on primary interactive buttons, plus a 1-tap **Test Haptic** label in Settings — so real trusted finger taps directly toggle the native iOS switch and fire a crisp Taptic Engine click. Keep `navigator.vibrate()` for Android Chrome/Edge.
2. **Bulletproof iOS Safari Web Audio (`audioSession: 'playback'` + Self-Healing Watchdog)**:
   - Configure `navigator.audioSession.type = 'playback'` so in-game chimes play reliably even when the iPhone hardware Silent switch / Action Button is enabled (controlled cleanly by the in-game `♪` mute toggle).
   - Handle BOTH `'suspended'` and WebKit's `'interrupted'` states across gestures, app switching, `visibilitychange`, `pageshow`, and `focus`.
   - Add a frozen-`currentTime` watchdog (WebKit Bug #263627) + silent 1-sample `AudioBufferSourceNode` & silent WAV `<audio>` kick on unlock so audio self-heals automatically on tap without ever requiring page reloads or hardware volume presses.
3. **Calm, Delayed Pearl Wiggle Choreography**:
   - Delay active-color pearl wiggles by **`+0.70s`** on level load and **`+0.85s`** on mid-game color unlock (`Tile.JiggleDelay`) so the fresh board, flying pearls, and Color Clear celebrations breathe first before gently drawing the eye to the active/newly unlocked pearls.
   - Soften wiggle motion to 2 smooth playful bounces (`~0.54s`) and relax the periodic ambient single-pearl wiggle to every **`3.0s`** with a **`2.5s` quiet-hand cooldown** after any player tap (100% zero-spoiler, 0 FPS between wiggles).
4. **In-App iOS 26 Safari PWA Install Guide**:
   - Detect standalone mode (`display-mode: standalone` / `navigator.standalone`); when running in a browser, display a sleek **"Install on Home Screen"** card in Settings and compact Start Menu pill opening a 3-step visual guide for **iOS 26 Safari (`•••` → Share → Add to Home Screen → Open as Web App)** (plus native `beforeinstallprompt` on Android/Desktop Chromium). Auto-hides once installed.

---

## 8. Pearl Loom v2.7 Design Delta (`Status: Locked`)

Informed by real-device standalone PWA playtesting of v2.6:

1. **True Edge-to-Edge Standalone iOS PWA Full-Screen Fix**:
   - Fix the iOS standalone PWA bottom black chin caused by `100dvh` + `height: 100%` shrinking short of the Home Indicator safe area under `viewport-fit=cover` + `black-translucent`.
   - Use `@media (display-mode: standalone)` + `.is-standalone` rules (`height: 100vh; min-height: 100lvh; min-height: calc(100dvh + env(safe-area-inset-bottom, 0px))`), dynamic `visualViewport` resize hooks, and `Math.max(rect.height, window.innerHeight)` in `WebGPURaytracer.resize()`.
2. **Cleaner, Warmer, Less-Technical UI**:
   - Remove the Start Menu `+ Install` pill (keeping **Install on Home Screen** cleanly inside Settings; iOS Safari does not allow web apps to automate Add to Home Screen).
   - Remove the redundant Start Menu Time button (`#btn-menu-solar` & `#btn-menu-open-settings`) so Settings lives in one unmistakable spot (`⚙`).
   - Replace technical labels (`Raytraced`, `Procedural · Seed`, `Luster Score`, `Direct Craft`) with warm, cozy craft language.
3. **Bonus Heart Pearls (Up to 3 per Level)**:
   - Spawn 1–3 special **Heart Pearls** per level (`Tile.IsHeart`, encoded on GPU via bit 5 `flags |= 32` with zero ABI change).
   - Rendered with a crisp contrast-adaptive analytic ♥ emblem directly on the pearl sphere (preserving underlying color readability on every light & dark pearl!) and periodically wiggling to invite early placement.
   - **Early-Placement Bonus**: Placing a Heart Pearl early awards up to **`+600` bonus points** (scaling linearly down to `+150` based on remaining pearls when placed), paired with a floating `♥ HEART +N!` callout and a brand-new warm crystalline **Heart Chime** sound effect (`HeartClearEvents`).
4. **Remote-Fetchable & Offline-Cached Curated Levels JSON (`public/levels.json`)**:
   - Represent all curated levels in `public/levels.json` (fetched network-first on startup, cached in Service Worker + `localStorage` for offline play, with compiled fallback).
   - Load JSON levels dynamically into WASM via a zero-alloc flat staging buffer (`sim_custom_level_ptr` / `sim_load_custom_level`) so new or updated levels can be pushed to the server without rebuilding or updating the app binary.
   - Gallery UI, Chapter counts, and Journey progression react dynamically to the loaded catalog.
5. **200-Level 4-Campaign Architecture Plan (Plan Only — Not Yet Built)**:
   - Captured in [`docs/specs/03-campaign-200-plan.md`](../03-campaign-200-plan.md) for review before authoring all 200 levels.

---

## 9. Pearl Loom v2.8 Design Delta — Campaign Testrun (`Status: Locked`)

Validating the core **4-Campaign Progressive Philosophy** before generating the full 200-level catalog (see [`docs/specs/03-campaign-200-plan.md`](../03-campaign-200-plan.md)):

1. **4 Independent Campaigns × 13 Levels = 52 Curated Levels (Testrun)**:
   - All 4 themed campaigns (**Jewel Atelier**, **Cyber Arcade**, **Pop Studio**, **Cathedral Glass**) are unlocked from Day 1 with independent progress.
   - Instead of 5 levels per size tier (200 total), this testrun ships **1 level per tier step + 2 zero-blocker warm-ups = 13 levels per campaign**:
     - `L1–L2`: `5×5` Warm-Ups (**`NoBlockers: true`**, 100% direct outward placement, `14` & `16` pearls)
     - `L3`: `5×5` First Weave (`Difficulty 1`) → `L4`: `6×5` (`2`) → `L5`: `6×6` (`3`) → `L6`: `7×6` (`4`) → `L7`: `7×7` (`5`) → `L8`: `8×6` (`6`) → `L9`: `8×7` (`7`) → `L10–L13`: `8×8` Artisan / Virtuoso / Expert / Masterpiece (`8 → 11`, up to **64 pearls**).
   - **Monotonic Difficulty**: Difficulty strictly escalates from Level 3 → Level 13 (higher inward-arrow ratio, deeper interlocking chains, wider color-order scramble, more colors `3 → 6`, larger grids) without ever resetting when grid dimensions increase. Every single level is mathematically verified **100% 3-star achievable**.
2. **Full `8×8` (64-Tile) Engine & WebGPU Raytracer Upgrade**:
   - Raise `MaxGridTiles` & `MaxHoopPearls` from `49 → 64`, expanding `SceneFloats` cleanly from `1008 → 1248` (`4,992` bytes) across Go, TypeScript, and WGSL (guarded by `pnpm check:contracts`).
   - Move `solverVisited` (with O(1) generation-stamped reset + dedicated `trayUses` byte tag) and per-depth DFS scratch arrays to static BSS memory so 64-pearl `8×8` solves run in <5 KB of TinyGo WASM stack with zero collisions and zero heap allocations.
   - Scale hoop pearl radius cleanly for 51–64 pearl embroidery hoops (`0.090`) so dense `8×8` masterpieces never overlap.
3. **Sequential Level Locking & Campaign-First UI**:
   - Level 1 of every campaign is playable on Day 1; Level `k` (`k >= 2`) stays locked (`🔒`) until Level `k - 1` in that same campaign is completed.
   - **Start Menu**: Features a tactile 4-Campaign world switcher right on the home screen (switching the live 3D background board immediately), a focused Campaign Hero CTA showing level progress + grid/tier badge, a `View Levels` button, and a clean compact `Daily Stitch` / `Endless` row below.
   - **Campaigns Drawer**: Elevates the 4 Campaign tabs, per-campaign progress bar + star count, and numbered `01–13` progression cards (Completed / Current Play / Locked) front-and-center, with Daily, Endless & Pattern Code cleanly tucked beneath.

---

## 10. Pearl Loom v2.9 Design Delta — Special Pearls, Live `config.json` & Seeded Difficulties (`Status: Locked`)

Finalizing the full gameplay feature suite before mass-producing the 200-level campaign (`8×8` locked as absolute maximum board size for iPhone 16 touch comfort):

1. **Remote-Fetchable & Offline-Cached Live Tuning (`public/config.json`)**:
   - Network-first fetch with Service Worker + `localStorage` offline cache and compiled defaults.
   - Exposes live tuning knobs without rebuilding the app: `jiggle` (`intervalMs`, `quietHandMs`, `rainbowIntervalMs`, `loadDelaySec`, `unlockDelaySec`, `intensity`), `lighting` (`topLightIntensity`, `glowIntensity`), `feedback` (`shakeIntensity`, `rumbleIntensity`), and `scoring` (`heartBonusMax`, `heartBonusMin`, `hintPenalty`, `undoPenalty`).
2. **True 3D Sculpted Heart-Shaped Pearl**:
   - Heart Pearls are raymarched as real plump 3D sculpted heart gemstones (`sdHeartPearl3D` + 4-tap normals + subpixel silhouette AA inside a fast bounding-sphere reject), lit with full theme PBR shading — not a flat icon pasted on a sphere.
3. **Full Special Pearl Suite (Gradual Campaign Rollout + Individual Audio)**:
   - **Campaign Rollout (zero overwhelm)**: L1–L2 no specials → L3–L4 Hearts (`♥`) → L5–L6 + Rainbow (`🌈`) → L7–L8 + Hidden (`?`) → L9–L13 + Locked (`🔒`).
   - **Rainbow Wild Pearl (`🌈`)**: Matches any currently active hoop color (direct stitch, never takes a tray slot); spawns as an extra board tile so 1 surplus pearl of that color either stays on the field or lands in the tray; level completes as soon as all hoop stitches are filled; has its own independent jiggle timer (`rainbowIntervalMs`) and prismatic arpeggio sound effect.
   - **Hidden Pearl (`?`)**: Concealed as a glossy obsidian-black pearl until it can be stitched (`unblocked && activeColor`), then permanently flips to its true color with a glassy reveal chime.
   - **Locked Pearl (`🔒`)**: Cannot be used while any of its 4 orthogonal adjacent tiles (`N/E/S/W`) holds an alive pearl; displays a crisp 4-side directional clasp overlay showing only the remaining active neighbor links that snap off one-by-one until all 4 are clear, triggering a metallic latch-release chime.
4. **4 Seeded / Endless Difficulty Tiers (100% Solvable & 3-Star Guaranteed On the Fly)**:
   - **Easy**: `5×5` — Hearts only
   - **Medium**: `6×6` — Hearts + Rainbows
   - **Hard**: `7×7` — Hearts + Rainbows + Hidden
   - **Extreme**: `8×8` — All pearl types (Hearts + Rainbows + Hidden + Locked)

---

## 11. Pearl Loom v2.10 Design Delta — Final-Color Victory Rush & Optimal Solver Hints (`Status: Locked`)

Elevating end-of-puzzle momentum and making Hints genuinely trustworthy on hard boards:

1. **Final-Color Victory Rush Mode (`finalColorMode`)**:
   - Automatically engages when strictly **1 hoop color remains** (`remainingColors == 1 && Phase == Playing`) — the win is effectively in hand, so the game shifts into a snappy, effortless victory lap:
   - **Upbeat Rush Music**: Shifts [`ProceduralSoundscape`](../../src/audio/soundscape.ts) from calm atelier droplets into a bright, rhythmic Lydian victory-stretch arpeggio groove (auto-reverting on completion, reset, undo back to 2+ colors, or Start Menu).
   - **Zero Jiggles & Zero Gem Highlights**: Immediately clears and suppresses all `ColorGlowT` gem highlights, load/unlock wiggles, and periodic active/rainbow wiggles — only 1 color is left, so the board stays calm and crystal-clear.
   - **Snappier Motion & UI**: Nearly 2× faster pearl flight (`0.16s`), tighter tray cascade stagger (`0.03s`), faster hoop bloom (`9.5/s`), faster rolling score ticker, snappier floating callouts, and `FINISH` HUD caption.
   - **Zero-Error Auto-Resolve Tap Queue**: Tapping any blocked or locked gem in Final-Color Mode produces **zero error** (no red blocker flash, no error buzz, no error shake) and instead **queues** the gem (`AutoQueue`, confirmed with a crisp queue tick chime & subtle queued tile border). The moment its path/locks clear, queued gems automatically cascade into the hoop in rapid domino rhythm (`~55ms` beat).
2. **Mathematically Optimal, Never-Sabotaging Hints (`solveOptimalHint`)**:
   - Replaces first-found unrestricted DFS + unverified heuristic fallback with **Iterative-Deepening Minimum-Tray-Cost Search** (`extraTrayUses = 0, 1, 2, ..., 6` + unrestricted fallback).
   - Evaluates all playable root moves at the **minimum winning tray-cost tier** and picks the strictly best path to victory (lowest resulting tray fill, maximum newly unlocked direct stitches, earliest queued color, never dropping a dead/finished surplus color unless forced, early Heart & Locked-neighbor priority).
   - Never falls back to an unverified move that can sabotage the player into a Tray Full dead-end; if no winning path exists from the current board, cleanly prompts `Undo` (`HintNeedsUndo = -2`).

---

## 12. Pearl Loom v3.0 Design Delta — Out-of-Game Experience, Animated Unravel Onboarding & Custom Mode (`Status: Locked`)

Polishing first impressions, menu hierarchy, visual browseability, and sandbox play:

1. **First-Load 3D Unravel Intro & Guided Level 1 Tutorial**:
   - Fresh players (no prior campaign progress and `onboardingCompleted !== true`) launch straight into an **in-game 3D intro animation**: the **Pearl Loom** title appears while Jewel Atelier Level 1 (`Sunbeam Brooch`) starts **fully embroidered on the hoop**, then smoothly unravels its 14 pearls off the hoop and down onto the board tiles (`StartIntroUnravel()`).
   - Inside Tutorial Level 1, concise, non-blocking floating coach tooltips (`#tutorial-tooltip`) teach:
     - Active colors at top-left & tapping matching pearls on the board.
     - Arrow slide direction & the 5-slot holding tray.
     - Undo, Hint, and Restart controls.
   - Upon finishing Tutorial Level 1, the completion modal includes a clear **How Scoring & Stars Work** debrief (streak multiplier, clean stitch / 3-star rating, early Heart bonuses) with **Continue** (to Level 2) or **Start Menu** buttons.
   - Returning players skip straight to the Start Menu and can replay the intro/tutorial anytime from Settings.
2. **First-Encounter Special Pearl Tooltips & Spacious Settings Guide**:
   - The first time a player encounters each special pearl (`♥ Heart`, `🌈 Rainbow`, `? Hidden`, `🔒 Locked`) on a live board (`seenSpecials` persisted in `localStorage`), a compact, non-intrusive floating tooltip explains only the essential rule and dismisses cleanly on tap or `Got it`.
   - In the Settings drawer, each of the 4 special pearls gets its own spacious individual card/row with icon badge, title, and concise copy instead of one crammed paragraph.
3. **Redesigned 4-Row Start Menu**:
   - Removes the 4-campaign switcher strip from the Start Menu.
   - **Row 1 (Full-Width Primary CTA)**: Next Campaign Level hero button.
   - **Row 2 (2 Columns — Daily)**: Left = Today's **Daily Stitch**; Right = **Daily Library** (completed dailies archive with miniature embroidery previews & 1-tap replay).
   - **Row 3 (2 Columns — Random & Custom)**: Left = **Random** (dedicated studio screen — no instant-start); Right = **Custom** (new full puzzle builder).
   - **Row 4 (Bottom / Last Button)**: **Level Select** (opens Campaigns & Level Select).
4. **Theme-Synced 1-Column Square Level Select (`#overlay-gallery`)**:
   - Switching campaign tabs (`Jewel / Neon / Pop / Prism`) styles both the sheet (`data-view-theme`) and live 3D WebGPU background to match that world.
   - Displays **1-column square cards** featuring a crisp Retina **miniature SVG preview of the finished embroidery** (`src/preview.ts`), grid dimensions, level name, difficulty tier, colors, special badges, stars/best score, and frosted lock treatment for locked levels.
   - Removes Endless and Seed controls completely from Level Select.
5. **Dedicated Daily Library (`#overlay-daily-library`) & Random Studio (`#overlay-random`)**:
   - **Daily Library**: 1-column square archive of all completed Daily Stitches (miniature embroidery preview, date, style, stars, score, 1-tap Replay).
   - **Random Studio**: Top controls with **Seed input at the very top**, **Style selector** (`Random` or explicit `Jewel / Neon / Pop / Prism`), **Difficulty selector** (`Easy 5×5` → `Extreme 8×8`), and **Start** button; scrollable 1-column archive of all completed Random levels below.
6. **New Custom Mode Builder & Completed Archive (`#overlay-custom`)**:
   - Configure **Board Size** (`5×5` to `8×8`, independent cols & rows), **Color Count** (`3`–`6`), **Special Pearl Toggles** (`♥`, `🌈`, `?`, `🔒`), and **Style** (`Jewel / Neon / Pop / Prism`).
   - Generated on the fly in TinyGo WASM (`GenerateCustomArtwork` / `LoadCustomGenerated`) with guaranteed solvability and verified 3-star paths.
   - Scrollable **Completed Custom Patterns** 1-column square archive below the builder saving miniature embroidery previews, board rules, stars, best score, and 1-tap Replay.

---

## 13. Pearl Loom v3.1 Design Delta — Craft Polish, Bitboard Flow Solver & Clean Architecture (`Status: Locked`)

A zero-bloat craft polish, performance, and maintainability pass (zero new modes or features):

1. **Tactile Game Feel & Anti-Clutter Polish**:
   - **Directional Arrow Slide-Off Launch (`sim/gameplay.go`)**: Freed board pearls launch cleanly along their arrow vector `(dc, dr)` via quadratic Bezier tangent before arcing smoothly into the embroidery hoop or tray.
   - **Physical Spring Overshoot (`sim/render_sync.go`)**: Hoop pearls land with a subtle elastic bead-snap (`easeOutBack`, ~1.07× peak) and tray pearls settle with a gentle cushioned drop pulse.
   - **Musical Cascade Audio (`src/audio/soundscape.ts`)**: Multi-pearl tray-to-hoop cascades arpeggiate gently upward in pitch; blocked taps use a softer, rounder wooden knock.
   - **Balanced 2-Row Gameplay HUD (`index.html`, `src/style.css`)**: Row 1 pairs Menu + wide Pattern Title + unified `[♪ | ⚙]` utility capsule (keeping 1-tap mute front-and-center while removing pill scatter); Row 2 unites Active Swatches + `[Score ×Mult | RING]` telemetry capsule with a crisp 140ms `#hud-score` pop.
   - **Native iOS Sheet/Modal Motion & Anti-Clutter Callout Gate**: Smooth 220ms `sheetSlideUp` / `modalPopIn` transitions (`prefers-reduced-motion` aware); floating `.fx-callout` popups capped at max 2 simultaneously with milestone priority gating.
2. **64-Bit Bitboard Solver & Flow-Quality Board Selection (`sim/solver.go`)**:
   - Precomputed 64-bit `rayMask`, `revRay`, `adjMask`, and peeling `cellDirMasks` deliver a **13× wall-clock speedup** (`go test` drops from ~54s → ~4s; 8×8 Custom generation & optimal Hints run in <15ms).
   - Evaluates up to **5 verified 3-star candidates** across **all modes** (Campaigns, Daily, Random, Custom) via `scoreBoardFlow` (2–4 inviting opening moves, domino unlock density, balanced 4-way arrows, non-clumped spatial colors).
3. **WebGPU Fragment ALU Optimization & Device-Lost Recovery (`src/renderer/raytrace.wgsl`, `src/renderer/webgpu.ts`)**:
   - Conditional rainbow `atan2`/`sin` ALU (only on Rainbow tiles), opaque early-out `break`s on non-overlapping board tiles, board pearls, and desk shadows, plus O(1) nearest tray dimple lookup — zero change to the `1,248`-float ABI.
   - Automatic `device.lost` recovery hook in `WebGPURaytracer` so iOS Safari PWA backgrounding never leaves a black canvas.
4. **Maintainability, DRY & Modern Toolchain**:
   - Modularized `sim/engine.go` → `sim/engine.go`, `sim/gameplay.go`, `sim/render_sync.go`; modularized `src/main.ts` (2,482 → ~740 lines) with DRY `src/ui/cards.ts`, `src/ui/coach.ts`, `src/ui/sheets.ts`; purged 28 legacy dead CSS classes (~450 lines) with an automated regression guard in `scripts/check-contracts.mjs`.
   - Upgraded to **Vite 8.3.8** (Rust Rolldown bundler) + **TypeScript 7.0.2** (Go-native `tsc`) + zero-dep `node:test` unit suite (`tests/unit/store-and-preview.test.mjs`) + `pnpm check:contracts` & `pnpm test:unit` in GitHub Actions CI (`pearl-loom-v17`).

---

## 14. Pearl Loom v3.2–v3.3 Design Delta — 220-Level Sawtooth Campaigns, 120 FPS Level Select & Hardcore Crucible (`Status: Locked`)

Scaling content depth, browse smoothness, visual clarity, and endgame challenge across all 4 campaigns:

1. **Sawtooth 11-Tier Campaign Progression (4 Campaigns × 55 Levels = 220 Total)**:
   - Each size step (`5×5` → `5×6` → `6×6` → `6×7` → `7×7` → `7×8` → `8×8`) follows a 5-level sawtooth cadence that resets color count, strips specials, and eases logic pressure on size-ups before ramping back to mastery.
   - **Celebratory `.1` Square Breather Levels** (`6×6`, `7×7`, `8×8`): 3-color iconic shapes/letters/symbols (`L21`, `L31`, `L41` per campaign) offering joyful palette-cleanser motifs.
   - **Gentle Special Introductions**: Every time a new special pearl enters a campaign track, its debut level runs at relaxed difficulty so its mechanic is unmistakable.
   - **Tier 11 · `8×8 HARDCORE` (`L51–L55` per campaign)**: 20 AI-playtest-calibrated endgame puzzles (`generateHardcoreBoard`, 12k solver budget, `8..12` deep-interlock scramble window) featuring dense specials (`4–6 🔒`, `5–9 ?`, `0 🌈` on `L54–L55`) and lossless `v4 → v5` save migration.
2. **Special Pearl Clarity & Visual Polish**:
   - **Zero Special Wiggle**: Removed all periodic special-pearl wiggles; only unblocked/active matching-color standard pearls wiggle (never Rainbow or Hidden).
   - **Instant Hidden Reveal**: Hidden (`?`) pearls reveal immediately whenever their color becomes stitchable on the active hoop queue (`reconcileHiddenReveals` on load, undo, and stitch).
   - **Glowing Slate-Steel Locked Vaults (`src/renderer/raytrace.wgsl`)**: Redesigned adjacent-locked tiles into frosted slate-steel vaults with warm gold/amber pulsing glowing side locks (`clamp01`) that stay crisp across all 4 themes without obscuring board readability.
3. **120 FPS Level Select, Frontier Auto-Scroll, Jump-to-Top & Star-Tier Borders**:
   - **Sprite-Stamped Cached Retina Bitmaps (`src/preview.ts`)**: Replaced heavy inline DOM `<svg>` strings with cached 2D-canvas sprite-stamped Retina bitmaps (`120 FPS` smooth scrolling with lazy off-screen hydration).
   - **Always-Start at Frontier + Visual Tier Dividers + Floating `↑ Top` Pill**: Opening Level Select scrolls smoothly to the active frontier level, separates size tiers with bold visual headers, and floats `#btn-gallery-top` outside `.sheet-panel` for instant 1-tap return to top.
   - **Unified Star-Tier Card Borders**: `3★` solid full border, `2★` 8-segment dashed border, `1★` 4 curved corner brackets, and muted locked framing.
4. **Architecture & Infrastructure Hardening (v3.3.1)**:
   - Wired `renderer.setOnDeviceRecovered(wakeRenderer)` so iOS Safari WebGPU recovery immediately repaints out of the 0-FPS idle loop.
   - Added Check #6 (Catalog Parity Guard) to `scripts/check-contracts.mjs`, unified Go solver helpers in `sim/solver.go`, extracted `src/ui/fx.ts` and `src/testBridge.ts` from `src/main.ts`, and cached CI toolchains in `.github/workflows/deploy-pages.yml`.

---

## 15. Pearl Loom v3.4 Design Delta — Level & Daily Leaderboards (`Status: Locked`)

Introducing visual, world-themed competitive rankings across all 220 Campaign Levels and Daily Stitch:

1. **Backend-Ready `LeaderboardProvider` + Physics-Calibrated Mock Data (`src/leaderboard.ts`)**:
   - Clean provider contract (`getBoardSnapshot`, `getUserRankSummary`) backed by `MockLeaderboardProvider` so swapping to a live HTTP backend requires zero UI changes.
   - Deterministically generates 140–260 realistic mock players per level seeded by `curated:<levelId>` or `daily:<dateKey>`, calibrated to Pearl Loom's exact triangular streak multiplier physics (`sim/gameplay.go`, max 12×, plus color/layer clears, No-Tray/No-Hint bonuses, Hearts & Rainbows).
   - Live-merges the player's actual WASM score and persisted editable **Player Name** (`EmbroideryGalleryStore.playerName`, 1–16 chars) with real-time rank, percentile, neighbor rivals, and rank-climb delta (`▲ +N`).
2. **Level Complete Compact Rank Spotlight + Neighbor Rivals (`#overlay-complete`)**:
   - Displays glowing `#Rank · Top X%`, climb delta (`▲ +N`, `★ NEW RANK`, or `👑 #1 LEADER`), a compact 3-row neighbor ladder (rival directly above with exact point gap, gilded player row, rival below), and a 1-tap **`View Full Top 50 →`** button (hidden on Tutorial Level 1 & sandbox modes).
3. **Level Select & Daily Library Rank Pills (`src/ui/cards.ts`, `src/ui/sheets.ts`)**:
   - Unlocked campaign cards and Daily Library cards surface crisp non-nested **`👑 #1` / `🏆 #N`** (completed) or **`🏆 Ranks`** (unlocked) pill buttons that open the full Leaderboard Sheet directly without launching the level, hide the floating `↑ Top` FAB while open, and preserve exact scroll position on close.
4. **Full Theme-Synced Leaderboard Sheet (`#overlay-leaderboard`, `src/ui/leaderboardSheet.ts`)**:
   - Syncs `data-view-theme` to the level's world (`Jewel`, `Neon`, `Pop Art`, `Prism`) with a 3-pedestal **Top-3 Podium** (`👑 #1 Gold` center, `🥈 #2 Silver` left, `🥉 #3 Bronze` right), 3D-lit pearl monogram avatars, sticky personal standing bar (or unranked Play CTA), scrollable Top-50 list (plus out-of-top-50 user anchor), and inline Player Name editor.

---

## 16. Pearl Loom v3.5 Design Delta — Cross-Platform Cloudflare Workers + D1 Leaderboard, Offline Resilience & Safari/PC/Tablet Polish (`Status: Locked`)

Extending Pearl Loom's leaderboard into a real, \$0/month cross-platform edge backend (iPhone, iPad, Android, PC PWAs) with zero-error offline resilience:

1. **Cloudflare Workers + D1 Edge Backend (`workers/leaderboard/`)**:
   - Single zero-dependency TypeScript Worker backed by Cloudflare D1 (Edge SQLite, never auto-pauses, \$0/mo free tier).
   - Indexed `users`, `device_tokens` (SHA-256 hashed), `link_codes` (15-min single-use), `level_bounds` (all 220 physics ceilings), and `scores` tables.
   - Tier 1 Pragmatic Security: Bearer token auth, server-side `level_bounds` exact max-score ceiling, star/streak/clean/duration plausibility checks, `2.5s` per-user rate limiting, monotonic PB-only upserts, and CORS allowlist.
   - Deterministic SQL seed exporter (`scripts/export-leaderboard-sql.mjs`) generating both production `seed-bounds.sql` and local dev `seed-mock.sql`.
2. **Bulletproof Offline & Dead-Server Client (`src/leaderboardCloudflare.ts`)**:
   - Strict `AbortController` timeouts (`3.5s` read / `4.5s` write) wrapped in total catch boundaries — zero unhandled rejections, zero console errors, zero UI lockups when offline or server unreachable.
   - Exponential circuit breaker (`15s → 30s → 60s`), persistent Offline Score Outbox (`pearl-loom-lb-outbox-v1`) with auto-flush on `online` / foreground resume, and Local Rank Cache (`pearl-loom-lb-cache-v1`) keeping Level Select at 120 FPS with a single batch `GET /api/me/ranks`.
   - Dual-mode toggle in `public/config.json` (`"mode": "mock" | "cloudflare"`).
3. **Safari-Native Cross-Device Identity (8-Char Sync Code)**:
   - Zero-login anonymous device registration on Day 1 + 1-tap **Generate Sync Code** (`PL-XXXX-XX`, 15-min single-use) & **Link Existing Device** inside Settings — works 100% natively inside iOS Safari Standalone PWAs without email redirect storage isolation.
4. **Cross-Platform UI & Safari Optimizations**:
   - `16px` input typography + `blur` scroll reset preventing iOS Safari standalone PWA auto-zoom & keyboard viewport drift.
   - Centered `min(460px, calc(100vw - 32px))` sheet framing at `@media (min-width: 560px)` for tablets & desktop PCs, `Escape` key sheet dismissal, `@media (hover: hover)` desktop hover polish, platform-aware Install App copy, and `Open Spot` podium slots for empty/early live boards.

---

## 17. Pearl Loom v3.6 Design Delta — Directional Row & Column Clear Feedback (`Status: Locked`)

Rewarding spatial board-clearing moments with immediate, cohesive color-matched visual, textual, auditory, and tactile feedback whenever the **last pearl of a row or column** exits along its lane:

1. **Axis-Matched Trigger Rule (`sim/gameplay.go`, `sim/engine.go`)**:
   - **Row Clear**: Triggers when the last alive pearl of a row (`RowInitialCount[row] >= 2`, preventing spam on 1-pearl sculpted corners) exits **Left** or **Right** (whether heading directly to the hoop or into the holding tray).
   - **Column Clear**: Triggers when the last alive pearl of a column (`ColInitialCount[col] >= 2`) exits **Up** or **Down**.
   - **Pure Feel (Score Parity)**: Keeps scoring unchanged for now to preserve 100% fairness with live Cloudflare leaderboard scores and 220-level bounds *(optional small score bonus kept in mind for a future leaderboard season)*.
   - **Final Victory Pearl**: Renders the full colored WebGPU trail across the cleared lane while letting the Level Complete fanfare & modal own the celebratory text/audio cleanly.
   - **GPU ABI (`1,248 → 1,256` floats)**: Adds 2 header `vec4<f32>` fields (`lineClearGeom` & `lineClearFX`, bumping `SceneHeaderFloats` `64 → 72`), packs `LineClear` as bit `16` in `flyingPearls[i].props.w`, and extends `StateBuf` (`68 → 74` floats) with `LineClearEvents`, `Kind`, `Dir`, `Color`, and anchor `WorldXZ`. Keeps `IsAnimating()` active during the `~0.85s` glow sweep and resets cleanly on `Undo()`.
2. **WebGPU Raytraced Color-Matched Glow Trail (`src/renderer/raytrace.wgsl`)**:
   - **Sweeping Comet Ribbon**: A linear-space PBR luminous ribbon in the exact exiting pearl color (or prismatic rainbow for Rainbow Wild pearls) sweeps from the pearl's cell across the emptied lane toward the exit rim, with a hot pearlescent core + wide gemstone bloom + exit bevel glint.
   - **Full-Lane Afterglow & Flying Halo**: Soft lingering lane afterglow fading smoothly with `lineClearT²`, paired with a boosted flying-pearl glow aura and soft colored light pool cast beneath the exiting pearl across all 4 visual worlds (*Jewel Atelier*, *Cyber Arcade*, *Pop Studio*, *Cathedral Glass*).
3. **Color-Matched Directional Floating Callout (`src/ui/fx.ts`, `src/style.css`)**:
   - Spawns a crisp directional pill tinted in the exact active theme's pearl color (`← ROW CLEAR!`, `ROW CLEAR! →`, `↑ COLUMN CLEAR!`, `↓ COLUMN CLEAR!`) with contrast-adaptive typography and subtle directional glide animation.
4. **Directional Stereo Swish, Color-Harmonized Chime & Tactile Haptics (`src/audio/soundscape.ts`)**:
   - Synthesizes a bandpass-filtered air/silk directional sweep (stereo-panned Left/Right, pitch-contoured Up/Down) layered with a color-harmonized 3-note sparkle triad and warm tactile sub-bass thump.
   - Triggers an escalated rolling vibration cadence (`[12, 18, 22, 16, 28]`) on Android/Vibration API alongside camera micro-shake (`addShake(0.32)`) and iOS Safari native Taptic tap feedback.

---

## 18. Pearl Loom v3.7 Design Delta — Seasonal Events & Winter Advent (Christmas 1–24) (`Status: Locked`)

Introducing an extensible **Seasonal Events** framework starting with **Winter Advent (Christmas, Days 1–24)**, designed to scale cleanly to future yearly editions and additional holiday events:

1. **Advent Calendar Gating & Cloudflare Edge Time Sync (`src/events.ts`, `workers/leaderboard/`)**:
   - **Cloudflare Authoritative Clock**: Every Worker response exposes `X-Server-Time` (`Access-Control-Expose-Headers`) and `/api/health` returns `serverTimeMs`, syncing a persisted `clockOffsetMs` so Advent door unlocks follow true Cloudflare time rather than mutable local clocks (with graceful offline fallback).
   - **December (In-Season)**: Directly accessible from a festive **Winter Advent** button on the Start Menu. Each Advent day unlocks one door without requiring prior days to be beaten (`Dec 1` → Day 1; `Dec 2` → Days 1–2; ... `Dec 24–31` → all 24 days).
   - **Outside December (Jan–Nov Off-Season)**: ~~Hidden from the Start Menu but replayable from Settings → Advanced~~ *(changed in v4.2.1, §23)*: the event is **December-only**. Off-season it is hidden from the Start Menu and Settings, every door is closed (`getUnlockedEventDayCount = 0`), and `launchEventLevel` refuses to start a door. Earned Advent stars and records stay.
2. **Dedicated WebGPU Christmas World (`Theme 4 — Winter Advent`, `src/renderer/raytrace.wgsl`)**:
   - Deep evergreen pine & winter-night velvet desk with softly drifting golden fairy-light & snow sparkles, candy-cane & antique gold embroidery hoop rim over warm cream winter linen, holly-velvet tray & board frame, frost-kissed ivory tiles, warm candlelight locked clasps, and glossy Christmas bauble pearls in a 6-color holiday jewel palette (*Holly Crimson*, *Evergreen Pine*, *Tinsel Gold*, *Glacier Ice*, *Sugarplum Berry*, *Snowflake Ivory*).
   - Core worlds (`0..3`) remain unchanged for Daily Stitch and Random Studio (`NumCoreThemes = 4`).
3. **Festive Procedural Holiday Music (`src/audio/soundscape.ts`)**:
   - Switches smoothly into a warm 3/4 **Winter Music Box & Celesta** waltz with gentle sleigh-bell shimmer and holiday carillon completion fanfare while browsing or playing Christmas Advent levels.
4. **24 Progressive, 3-Star Verified Advent Levels (`sim/events.go`, `sim/artworks_shapes.go`)**:
   - Mirrors the core campaign's difficulty curve & gradual Special Pearl rollout (`Day 1` warm-up → `Day 2 ♥` → `Day 9 🌈` → `Day 13 ?` → `Day 17 🔒` → `Day 24` Grand `8×8` Christmas Eve finale), accented by 6 sculpted Christmas pixel-art board shapes (*Christmas Tree*, *Gift Box*, *Snowflake*, *Bell*, *Advent Wreath*, *Bethlehem Star*).
5. **Future-Proof Yearly Leaderboards & Multi-Device Cloud Sync**:
   - Year-scoped keys (`event:christmas-<YYYY>:1..24`) validated by the Worker against template physics bounds (`event:christmas:1..24` in `seed-bounds.sql`) so future December editions work automatically with zero manual SQL re-seeding, full Rank Pills, Level Complete Rank Spotlight, Top-3 Podium, and bi-directional **Highest Score Wins** sync across devices.

---

## 19. Pearl Loom v3.7.1 / v3.7.2 — 10 Simulated AI Leaderboard Players (`Status: Locked`)

Populating all **220 Campaign levels** (`curated:0..219`) and **24 Winter Advent seasonal levels** (`event:christmas-2026:1..24`, excluding Daily Stitch) in Cloudflare D1 (`pearl-loom-lb`) with **10 distinct AI players** simulated natively through `sim.Engine`:

1. **Authentic `sim.Engine` Playthroughs (`sim/ai_players.go`, `//go:build !tinygo`)**:
   - Every AI executes real legal `TapTile()`, `Undo()`, and `ComputeHint()` moves until `PhaseComplete` (never fabricated or post-clamped scores), adding `0` bytes to `public/game.wasm`.
   - Benchmarked against each board's exact `ComputeDirectPerfectScore(art)` direct-play ceiling (`100*sum(mult) + colors*500 + layers*750 + 2250 + hearts*450 + rainbows*250`), eliminating under-budgeted solver drift across large 8×8 boards.
   - **10 Distinct Personalities & Calibrated Bands**:
     - `Clara V.` (`#e8245a`, *Methodical Weaver*): average-to-decent `3★` (`~74%–87%` of `DirectPerfectScore`), clustering natural `1..starLimit` tray detours rather than breaking streaks artificially every 4 moves, forfeiting `+1,500` No-Tray so top human `3★` runs comfortably beat `#1`.
     - `Oskar L.` (`#1fd1eb`, *Steady Artisan*): lower `3★` (`68%–80%`) on `Difficulty <= 5` and upper `2★` (`56%–68%`) on harder boards.
     - `Maren` (`#ffd026`, *Edge Sweeper*), `Kenji_P` (`#2ad474`, *Heart Hunter*), `Sora.K` (`#0aebff`, *Cascade Chaser*), `Tessa B.` (`#a855f7`, *Second-Thought*), `Dario F.` (`#ff7b29`, *Top-Down Scanner*), and `Nadia R.` (`#ff1a94`, *Cautious Nudge*): strict `2★` pack (`~40%–68%` of `DirectPerfectScore`) with full-board tray pacing to prevent accidental late-game streaks above `3★` AIs.
     - `Bramwell` (`#39ff7e`, *Chaotic Dabbler*): high-tray-churn `1★` / low-`2★` (`~28%–46%`).
     - `MiloStitch` (`#f5c233`, *Hint Crutch*): solves stitches via `ComputeHint()` while actively pacing non-active pearl drops past `HoopCount/3` (`1★` on nearly all 4+ color boards) and guaranteed strictly `#10` (rock bottom) on `244/244` boards (`~8%–36%`).
2. **Calibration, Strict Star-Tier Monotonicity & Idempotent D1 Seeding (`sim/cmd/seed-ai-players`, `workers/leaderboard/seed-ai-players.sql`)**:
   - Enforces `TrayUses >= 1 || UndoUsed >= 1` (zero theoretical maxes), `Score <= 0.88 * DirectPerfectScore`, strict per-board **Star-Tier Score Monotonicity** (`min(3★ AI) > max(2★ AI) > max(1★ AI)` with 0 inversions across `244` boards), natural handles (no AI tag), Worker `level_bounds` compliance, and `INSERT OR REPLACE` strictly on `ai-player-01..10` (never touching real human records), auto-applied by `.github/workflows/deploy-worker.yml`.

---

## 20. Pearl Loom v3.10 Design Delta — Pearl Boutique & Star Meta Progression (`Status: Locked`)

Resolving [Issue #11](https://github.com/patrickdomnick/pearl-loom/issues/11) by replacing world-overwritten leaderboard pearl colors with a persistent, player-owned, composable **Pearl Avatar** purchased using stars earned across ranked play:

1. **Spendable Star Wallet (`src/gallery.ts`)**:
   - **Wallet Balance**: `availableStars = totalEarnedStars - spentStars` (clamped at `>= 0`).
   - **Ranked Earning Sources**: Campaign levels (`660★`), Seasonal Events (`72★` per edition), and Daily Stitch (`3★/day`, tracked losslessly in `dailyStarsByDate` so stars never disappear past the 90-entry `dailyHistory` UI cap). Random Studio and Custom Sandbox modes grant `0★` so stars remain fair and D1-verifiable.
   - **100% Retroactive & Upgrade-Safe**: Existing completions grant all previously earned stars on load; upgrading a `2★` clear to `3★` awards `+1★`.
2. **Composable 3-Slot Pearl Avatar & Pure Star Shop (`src/cosmetics.ts`, `src/ui/avatar.ts`)**:
   - **Slot 1 — Pearl Skin** (*material/finish*): 6 free classic jewel starters (deterministic hash of player name replaces random world color) + 14 unlockable finishes (`5★–55★`, totaling `315★`).
   - **Slot 2 — Decoration Frame** (*vector ring/halo/wreath/crest*): `frame-none` free + 12 unlockable SVG frames (`4★–45★`, totaling `205★`).
   - **Slot 3 — Center Emblem** (*optional initials override*): `emblem-initials` free + 10 unlockable crisp vector emblems (`3★–25★`, totaling `100★`).
   - **Catalog Balance**: 36 unlockables totaling **`620★`** (affordable from Level 1 at `3★` up to completionist mastery across the 4 Campaigns' `660★`), with reduced-motion-safe CSS shimmer/orbit animations on prestige tiers and **zero WebGPU shader / WASM ABI changes** (0-FPS battery idle preserved).
3. **Profile Pill, Pearl Boutique Hub & Level Complete Feedback (`src/ui/boutiqueSheet.ts`)**:
   - **Start Menu Top-Left Profile Pill**: Shows live mini Pearl Avatar + player name + `★` available balance (plus a subtle golden pip when an affordable locked cosmetic is available) opposite `⚙`.
   - **Pearl Boutique (`#overlay-boutique`)**: Live Studio preview + mini Leaderboard Row preview, inline Player Name editor (`🎲` reroll + Save), Try-On preview for locked items before explicit **`Buy for N ★`** confirmation, and full **English + German** localization (`src/i18n.ts`).
   - **Leaderboard & Completion**: Leaderboard header shows live user avatar + **`Customize`** button; Level Complete displays a compact **`+N ★`** earned pill whenever new stars are awarded.
4. **Cloudflare Workers + D1 Sync & AI Player Contrast (`workers/leaderboard/`)**:
   - Migration `0003_cosmetics.sql` adds `avatar_skin`, `avatar_frame`, `avatar_emblem`, and `owned_cosmetics` to `users`.
   - `POST /api/scores` preserves the player's equipped avatar rather than overwriting `avatar_color` with the world swatch; `PATCH /api/me/profile`, `POST /api/me/sync`, and `POST /api/auth/link` validate & CRDT union-merge `owned_cosmetics` against synced `earnedStars`.
   - All AI players (`ai-player-01..05` since v4.0.0, previously `01..10`) remain on classic plain colored pearls so human unlocks stand out naturally.
5. **Acceptance Checks**:
   - Zero Go/TS/WGSL ABI changes; `pnpm check:contracts` verifies 1-to-1 cosmetic catalog ID/price parity between `src/cosmetics.ts` and `workers/leaderboard/src/index.ts`.
   - `pnpm --dir workers/leaderboard run typecheck` and `pnpm verify` (Go tests, Node unit + Worker SQLite integration tests, TinyGo WASM, TypeScript, Vite build, Playwright iPhone 16 WebGPU E2E + screenshot inspection) pass cleanly.

---

## 21. Pearl Loom v4.0.0 Design Delta — Breaking Scoring, Score-Based Stars, 5 Renamed AIs & Full Progression Reset (`Status: Locked`)

Coordinated breaking release resolving [Issue #14](https://github.com/patrickdomnick/pearl-loom/issues/14) (bundling [#10](https://github.com/patrickdomnick/pearl-loom/issues/10), [#12](https://github.com/patrickdomnick/pearl-loom/issues/12), and [#13](https://github.com/patrickdomnick/pearl-loom/issues/13)) in one clean global & local reset:

1. **High Decaying Heart Pearl Bonus (`#12`, `sim/gameplay.go`, `public/config.json`)**:
   - Heart Pearls award a strong early-placement bonus decaying linearly from **`+2,000`** (`HeartBonusMax`) early in the board down to **`+200`** (`HeartBonusMin`) on the final pearl, strictly independent of the streak multiplier (`×1..×12`).
   - This creates a genuine risk/reward trap: rushing a Heart Pearl early nets up to `+2,000` points even if it costs a tray drop or breaks a combo, whereas leaving it late forfeits up to `1,800` points.
2. **Per-Level Score-Based Star Thresholds & Missing Points (`#10`, `sim/gameplay.go`, `sim/render_sync.go`)**:
   - `1★` / `2★` / `3★` ratings are now strictly deterministic score thresholds calibrated against each board's `DirectPerfectScore`:
     - **`2★` Threshold (`Star2Threshold`)**: `40%` of `DirectPerfectScore` (rounded to nearest `50` pts).
     - **`3★` Threshold (`Star3Threshold`)**: `60%` of `DirectPerfectScore` (rounded to nearest `50` pts, minimum `Star2Threshold + 50`).
   - Exported in `State[74..76]` (`StateFloats = 77`, zero WebGPU `SceneFloats` ABI change) and stored per level in D1 `level_bounds` (`star2_threshold`, `star3_threshold`).
   - Level Complete (`#complete-star-gap`) and the Leaderboard Sheet (`#lb-star-targets` + sticky `#lb-you-banner` pill) display exact points missing to the next star (`+N pts to ★★` / `+N pts to ★★★` and German equivalents).
3. **5 Calibrated, Renamed AI Leaderboard Players (`#13`, `sim/ai_players.go`)**:
   - Reduced from 10 to **5** distinct AI competitors (`ai-player-01`..`ai-player-05`, `1,220` total D1 rows across 220 Campaign + 24 Seasonal boards):
     - **`#1` `Linnea M.`** (`#e8245a`, *Ruby Silk Weaver*): mid `3★` (`~61%–88%` of `DirectPerfectScore`, avg `~77%`, strictly `>= Star3Threshold` & `<= 89%`, never a 0-tray max; falls back to the verified escalating 3★ solver so she holds `3★` on all 244 boards).
     - **`#2` `Henrik_K`** (`#1fd1eb`, *Steady Stitcher*), **`#3` `Yumi.S`** (`#ffd026`, *Rim Sweeper*), **`#4` `Mateo_R`** (`#2ad474`, *Heart Chaser*): cleanly tiered `2★` progression (`[Star2Threshold .. Star3Threshold - 1]`).
     - **`#5` `Pippin`** (`#f5c233`, *Hint Learner*): Hint-reliant benchmark calibrated just short of `2★` (`1★` on 241/244 boards, strictly `#5` everywhere). **Accepted deviation:** on the 14-pearl Level-1 layout (`curated:0`, `curated:110`, Advent Day 1) the fixed completion cascade (~6,300 pts) alone nearly reaches `Star2Threshold`, so his real run lands at 7,000 vs 6,900 (`2★`); tolerated up to `+500` pts above the threshold, never `3★` (`PippinTwoStarTolerance`, enforced by `pnpm check:contracts`).
     - **Ceilings are the hard invariant:** every AI score stays beatable by a non-perfect run (`<= 89%` of `DirectPerfectScore`, with at least one tray drop or undo). Rows are always completed, authentic `sim.Engine` playthroughs: over-strong runs are replayed with board-neutral Hint / Undo fumbles instead of being edited.
4. **Full Global & Local Progression Reset (`v4.0.0`)**:
   - **Cloudflare D1 (`0004_v4_scoring_reset.sql`)**: Adds `star2_threshold` / `star3_threshold` columns to `level_bounds` and nukes all pre-`v4.0.0` rows from `scores`, `link_codes`, `device_tokens`, and `users` (preserving `feedback_reports`), then seeds fresh `seed-bounds.sql` and 5-AI `seed-ai-players.sql`.
   - **API Version Gate (`workers/leaderboard/src/index.ts`)**: Bumps `API_VERSION = 2` and enforces `X-Client-Version >= 4.0.0` on score/sync writes (`426 client_upgrade_required`) so stale `v3.x` PWAs cannot re-upload wiped scores.
   - **Client Local Nuke (`src/gallery.ts`, `src/leaderboardCloudflare.ts`)**: Bumps `CURRENT_CATALOG_VERSION = 6`, `levels.ts` cache `v7`, `config.ts` cache `v2`, `leaderboardCloudflare.ts` keys `-v2`, and `public/sw.js` `pearl-loom-v36`, wiping local saves cleanly into the Day-1 New Player Experience.

---

## 22. Pearl Loom v4.1 Design Delta — December-Only Seasonal Cosmetics (`Status: Prototyping`)

Adds a small, limited-time Boutique drop so the Winter Advent's `72★` per edition has a festive star sink:

1. **3 Seasonal Items, One Per Slot, `8★` Each (`src/cosmetics.ts`)**:
   - **Pearl Skin — Peppermint** (`skin-peppermint`): candy-cane red & white spiral finish.
   - **Decoration Frame — Fairy Lights** (`frame-fairy-lights`): dark wire ring strung with 8 warm multicolor bulbs (gentle reduced-motion-safe twinkle).
   - **Center Emblem — Christmas Tree** (`emblem-fir-tree`): tiered fir with a gold star topper.
   - `8★` per item sits mid-catalog (the same price as Obsidian, Sparkles and Moon), so the drop adds exactly `24★` to the catalog (`39` unlockables totaling **`644★`**), well below one Advent edition's `72★`.
2. **December-Only Purchase Window (`seasonMonth: 12`)**:
   - Items are buyable only while the trusted clock (`getTrustedNow()`, Cloudflare-synced like the Advent doors) is in December. Outside December, unowned seasonal items stay visible but locked with a **`Back in December`** badge, the buy button is disabled, `purchaseCosmetic` returns `out_of_season`, and they never light the Profile Pill's affordable pip.
   - **Owned items stay equippable all year.** The Worker does not gate by date (purchases stay CRDT-merged against `earnedStars` only), so cross-device sync and January loads never strip a paid item.
   - In December, seasonal cards show a **`❄ ★ 8`** price badge, a red-to-green `tier-seasonal` card tint, and item copy that says *December only, yours to keep*.
3. **Acceptance Checks**: EN + DE copy, catalog ID/price parity with `workers/leaderboard/src/index.ts` (Check #6), unit tests for in-season purchase, off-season refusal and year-round ownership, and zero WebGPU / WASM ABI changes.
4. **Amended in v4.2.2 (2026-12-04, #23)**: price raised from `8★` to **`24★` per item** at Patrick's request, so the set costs exactly one Advent edition's `72★` (`24` doors × `3★` ÷ `3` items). Catalog total `644★` → **`692★`**; the December card badge reads `❄ ★ 24`. Players who bought at `8★` keep the item (the Worker never removes already-owned items), but their wallet now counts it at `24★`, so the spendable balance can drop (clamped at 0).

---

## 23. Pearl Loom v4.2.1 — December-Only Advent, Lossless Sync & Trusted Daily Clock (`Status: Locked`)

Bug-fix release from the 2026-12-04 project review:

1. **Advent is December-only**: off-season replays used the current calendar year as the edition, so January play re-earned `72★`, filled next year's leaderboard early and pre-completed next December's doors. Now no door opens outside December (§18 amended); the Settings shortcut only shows in December.
2. **Lossless Daily sync (cosmetics fix)**: the Worker validates owned cosmetics against `SUM(stars)` of the player's synced rows, but the client only synced the 90 dailies kept for the Daily Library and capped the payload at 320 boards, so a long-time player's server star count fell behind and cosmetics bought with the difference vanished on other devices. `dailyBestByDate` (`YYYYMMDD -> [score, stars, maxStreak]`) now keeps every Daily, sync exports all of them (newest first), and both caps are `2000` (client `MAX_SYNC_PAYLOAD_ITEMS`, Worker `MAX_SYNC_SCORES`).
3. **Queued runs survive an outdated build**: a `426 client_upgrade_required` answer keeps the run in the outbox and triggers an immediate update check (1-tap Update banner). Sync puts queued runs first and only clears outbox keys that were actually sent.
4. **Trusted Daily clock**: `getTodayDateKey()` reads `getTrustedNow()` (Cloudflare-synced, like Advent doors) instead of the device clock. The Worker also rejects `daily:` and `event:` boards that haven't opened in any timezone yet (`board_not_open_yet`, UTC+14 plus 1h slack).

---

## 24. Iteration Log

| Date | Milestone | Outcome | Notes |
| :--- | :--- | :--- | :--- |
| 2026-11-24 | Slices 0–4 (v1.0) | **Shipped & Playtested** | Real-device playtest revealed: pastel washout, unblocked tile spoilers, boards too small/easy (`3×3`/`4×4`), meaningless move counter, low reward juice, invisible day/night override, and missing Start Menu. |
| 2026-11-24 | **Pearl Loom v2.0 Overhaul** | **Shipped & Playtested** | Full redesign: `uint64` 5×5–7×7 boards, zero-spoiler tiles + blocker pulse, Balatro/VS juice, linear-space PBR across 5 themes, 24h solar override, Start Menu + Settings, plus automated fail-fast ABI/contrast guards & port `5173` WASM hot-reload. |
| 2026-11-24 | **Pearl Loom v2.1 — Chapters, Smart Hints & Active-Target Glow** | **Shipped & Playtested** | 40 patterns across 5 native Chapters, Daily/Endless theme rotation, pinch-rescue Hint (`-2` Undo beacon) + Hint/Undo score deductions, active-target glow. Playtest revealed: Noir mode was unenjoyable, permanent outer pearl glow looked cheap & hurt battery, binary ray-sphere/SDF edges looked jagged, and the final two colors were too easy when unlocked together. |
| 2026-11-25 | **Pearl Loom v2.2 — Retina AA, Solo Finale, Interior Glow & 0-FPS Idle** | **Shipped & Playtested** | Cut Noir (4 vivid Chapters × 8 = 32 designs); interior-only temporary pearl glow; solo finale unlock; analytic 1-spp AA at 2.0x DPR; true 0-FPS idle. Playtest revealed: initial glow too short/subtle vs always-bright pearls, Neon pearls still looked flat/out-of-place, Pop Art pearls had white center dots, some puzzles lacked verified 3-star paths, and Endless/Daily needed richer procedural seed variety + custom seed input. |
| 2026-11-25 | **Pearl Loom v2.3 — Spotlight Antipattern, Material Polish, Guaranteed 3-Star & Seed Input** | **Shipped & Playtested** | Sleek 3D Neon orbs & dot-free Pop Art cel pearls; tray-budgeted solver proving 3-star achievability on 100% of puzzles; 5-archetype procedural seed generator + custom seed input. Playtest revealed: darkening non-target pearls felt reversed/off, completion result screen lagged ~2s waiting for `CelebrateT`, and `navigator.vibrate` is ignored on iOS Safari. |
| 2026-11-25 | **Pearl Loom v2.4 — Pure Additive Interior Pulse, Instant Completion & iOS Safari Taptics** | **Shipped & Playtested** | Default zero glow / zero dimming; pure 3.5s double-beat chromatic interior glow strictly on starting & newly unlocked colors; instant `~0.35s` completion modal as final pearl lands; native iOS Safari `<input switch>` Taptic Engine clicks. Playtest requested: playful pearl-only wiggles on load/unlock + periodic ~1.2s random active-color pearl wiggle, plus closer 1-to-1 color matching between top-left HUD swatches and 3D board pearls. |
| 2026-11-25 | **Pearl Loom v2.5 — Playful Active-Pearl Wiggles & 1-to-1 Color-Matched Swatches** | **Shipped & Playtested** | Pearl-only 3D wiggle + hop on level load & color unlock + periodic random active-color wiggle (~1.25s, zero-spoiler, 0-FPS between wiggles); sharper 6-color hue separation across all 4 themes + ACES-matched miniature 3D HUD pearl swatches (`pearl-loom-v9`). Playtest revealed: iOS 26.5 blocked programmatic switch `.click()` haptics, Safari audio needed `audioSession='playback'` + `'interrupted'`/frozen-clock self-healing, wiggles fired too immediately/frequently, and iOS 26 Safari hides *Add to Home Screen* behind `•••` → Share. |
| 2026-11-25 | **Pearl Loom v2.6 — iOS 26.5 Direct-Tap Haptics, Bulletproof Audio, Delayed Wiggles & Install Guide** | **Shipped & Playtested** | Direct-tap transparent switch/label overlay haptics + Settings Test Haptic; `audioSession='playback'` + interrupted/frozen-clock self-healing audio; `+0.70s`/`+0.85s` delayed calm wiggles + `3.0s` quiet-hand ambient cadence; in-app iOS 26 Safari PWA Install Guide (`pearl-loom-v10`). Playtest revealed: standalone PWA had a bottom black chin (`100dvh` WebKit quirk), Start Menu had duplicate Time & unnecessary Install buttons, UI copy felt too technical; requested Heart Pearls (max 3/level with early-placement bonus & chime), remote-cached `levels.json`, and a 200-level 4-campaign roadmap plan. |
| 2026-11-25 | **Pearl Loom v2.7 — Full-Screen Standalone Fix, Cozy UI, Heart Pearls & Remote Cached `levels.json`** | **Shipped & Playtested** | Edge-to-edge standalone PWA height fix (confirmed working on iPhone!); clean non-technical UI without redundant Time/Install buttons; 1–3 Bonus Heart Pearls with contrast-adaptive ♥ inlay, early-placement score scaling, periodic wiggle & crystalline chime; remote-fetched + offline-cached `public/levels.json` loaded dynamically into WASM (`pearl-loom-v11`). |
| 2026-11-25 | **Pearl Loom v2.8 — 4-Campaign Testrun (52 Levels, `8×8` Support, Monotonic Difficulty & Level Locking)** | **Shipped & Playtested** | Upgraded engine & WebGPU shader to 64 tiles (`8×8`, `1248` floats, static BSS solver buffers); 4 Day-1 campaigns × 13 levels (`5×5` zero-blocker warmups → `8×8` 64-pearl masterpieces) with monotonic difficulty; sequential per-campaign level locking; cleaned Campaign-first Start Menu & Campaigns Map (`pearl-loom-v12`). Confirmed `8×8` is ideal upper bound on iPhone 16 and ramp feels great! |
| 2026-11-25 | **Pearl Loom v2.9 — Special Pearls Suite (3D Heart, Rainbow, Hidden, Locked), Live `config.json` & Seeded Difficulties** | **Shipped & Verified** | True 3D raymarched heart pearl; Rainbow wild pearls (surplus pearl + independent jiggle + shimmer arp); Obsidian Hidden pearls (reveal when stitchable + chime); 4-neighbor Locked pearls (directional clasp overlay + latch-release audio); remote-cached `public/config.json`; 4 seeded difficulty tiers (`Easy 5×5` → `Extreme 8×8`) (`pearl-loom-v13`). |
| 2026-11-25 | **Pearl Loom v2.10 — Final-Color Victory Rush, Auto-Resolve Queue & Optimal Solver Hints** | **Shipped & Verified** | Final-color rush mode: upbeat victory music, snappier flight/UI, zero jiggles & zero gem highlights, zero-error click-to-queue auto-resolve domino cascade; iterative-deepening minimum-tray-cost optimal Hint solver that always picks the best winning path (`pearl-loom-v14`). |
| 2026-11-25 | **Pearl Loom v3.0 / v3.0.1 — Animated Unravel Onboarding, Refined Menus, Miniature Previews & Custom Mode** | **Shipped & Verified** | Live 3D hoop-to-board unravel intro (~5.2s calm pace) + guided Level 1 tooltips & post-level scoring debrief; first-encounter Special Pearl tooltips + spacious per-pearl Settings guide; 4-row Start Menu; theme-synced 1-column square Level Select with Retina SVG embroidery previews; Daily Library, Random Studio, and Custom Mode builder + completed Custom archive (`pearl-loom-v16`). |
| 2026-11-26 | **Pearl Loom v3.1 — Craft Polish, 13× Faster Bitboard Flow Solver, WebGPU ALU Pass & Clean Modularity** | **Shipped & Verified** | Directional arrow slide-off Bezier flights, spring overshoot bead bloom, musical cascade pitch-stepping, balanced 2-row gameplay HUD (`[♪\|⚙]` + `[Score ×Mult \| RING]`), smooth iOS sheet/modal motion, max-2 callout gate, 64-bit bitboard solver + `scoreBoardFlow` across all modes (`go test` 54s → ~4s), WGSL early-out/O(1) tray optimization + `device.lost` recovery, DRY `src/ui/` + 3-file Go split + dead-CSS purge, Vite 8.3.8 + TypeScript 7.0.2 + Node unit tests (`pearl-loom-v17`). |
| 2026-11-26 | **Pearl Loom v3.1.1 — Atomic 1-Tap In-App PWA Updates** | **Shipped & Verified** | Fixed iOS standalone PWA 2× restart & half-loaded layout glitch: atomic `sw.js` precaching of matched HTML + hashed JS/CSS + WASM (`cache: 'no-cache'`), controlled `SKIP_WAITING` activation, `updateViaCache: 'none'` + build-stamped `version.json` dual detection on Start Menu / Level Complete / foreground resume, sleek in-app `#update-banner` with 1-tap **Update** button, and post-reload iOS viewport settle (`pearl-loom-v18`). |
| 2026-11-29 | **Pearl Loom v3.2 / v3.2.1 — 200-Level Sawtooth Campaigns & Special Pearl Tuning** | **Shipped & Playtested** | Expanded to 4 campaigns × 50 levels (10 sawtooth tiers, celebratory `.1` shape breathers, gentle special-pearl introductions); removed special-pearl wiggles, fixed instant Hidden reveal on stitchable colors, and redesigned adjacent-locked tiles (`pearl-loom-v20`). |
| 2026-11-29 | **Pearl Loom v3.2.2 — 120 FPS Bitmap Level Select, Tier Dividers, Jump-to-Top & Star Borders** | **Shipped & Playtested** | Sprite-stamped Retina bitmap Level Select cards (120 FPS scroll), frontier auto-scroll, visual tier dividers, floating bottom-right `↑ Top` pill, and unified `3★` solid / `2★` dashed / `1★` corner borders (`pearl-loom-v21`). |
| 2026-11-30 | **Pearl Loom v3.3 — Glowing Locked Vaults & Tier 11 `8×8 HARDCORE` (220 Levels)** | **Shipped & Playtested** | Radiant pulsing gold/amber side locks on frosted slate-steel vaults in WGSL; AI-playtest-calibrated Tier 11 Hardcore (`L51–L55` × 4 = 220 total levels) with dense specials & lossless `v4 → v5` migration (`pearl-loom-v22`). |
| 2026-11-30 | **Pearl Loom v3.3.1 — Architecture, Solver DRY & CI Clean Sweep** | **Shipped & Verified** | Wired WebGPU `device.lost` recovery wake, added Check #6 Catalog Parity Guard, DRY'd `sim/solver.go`, removed dead config/struct fields, extracted `src/ui/fx.ts` & `src/testBridge.ts`, cached CI toolchains, and synced v3.3 docs (`pearl-loom-v23`). |
| 2026-11-30 | **Pearl Loom v3.4 — Level & Daily Leaderboards (Visual Showcase + Mock Data)** | **Shipped & Verified** | Backend-ready `LeaderboardProvider` + physics-calibrated deterministic `MockLeaderboardProvider` across all 220 Campaign levels & Daily Stitch; Level Complete Compact Rank Spotlight + Neighbor Rivals (`#Rank · Top X%`, `▲ +N` climbs); Level Select & Daily Library non-nested `👑 #1 / 🏆 #N / 🏆 Ranks` pills with scroll preservation; full theme-synced Top-3 Podium + Top-50 sheet with 3D pearl avatars & inline editable Player Name (`pearl-loom-v24`). |
| 2026-11-30 | **Pearl Loom v3.5 — Cross-Platform Cloudflare Workers + D1 Backend, Offline Resilience & Safari/PC/Tablet Polish** | **Shipped & Verified** | Self-contained \$0/mo Cloudflare Worker + D1 edge backend (`workers/leaderboard/`) with Tier 1 physics ceiling & rate-limit guards, 220-level bounds + 2,048-score local D1 mock SQL seeds; zero-throw `CloudflareLeaderboardProvider` with `3.5s` timeouts, exponential circuit breaker, local rank/board cache, and auto-flushing offline outbox; Safari-native 8-char Sync Code cross-device linking; 16px Safari anti-zoom inputs, centered `460px` desktop/tablet sheets, `Escape` key dismissal & `Open Spot` podium slots (`pearl-loom-v25`). |
| 2026-12-01 | **Pearl Loom v3.6 — Directional Row & Column Clear Glow Trail, Text, Sound & Haptics** | **Shipped & Verified** | Axis-matched Row (Left/Right) & Column (Up/Down) Clear detection (`1,256`-float ABI, `74`-float telemetry, bit `16` flying aura, clean Undo reset); linear-space WebGPU sweeping color-matched comet ribbon + soft lane afterglow + exit rim glint + flying-pearl desk glow pool across all 4 themes; color-matched directional floating badges (`← ROW CLEAR!`, `ROW CLEAR! →`, `↑ COLUMN CLEAR!`, `↓ COLUMN CLEAR!`) with contrast-adaptive ink; stereo-panned bandpass swish + tactile sub-bass thump + color-harmonized 3-note chime + rolling haptics (`pearl-loom-v29`). |
| 2026-12-01 | **Pearl Loom v3.7 — Seasonal Events & Winter Advent (Christmas 1–24)** | **Shipped & Verified** | Extensible Seasonal Events framework starting with 24-day **Winter Advent** (100% 3-star solver-verified progression + 6 sculpted Christmas shapes); dedicated WebGPU `Theme 4` Christmas world (candy-cane spiral hoop, tartan velvet desk with golden fairy-light & snow bokeh, holly tray, frost tiles, glossy bauble pearls) + festive 3/4 Winter Music Box & Celesta procedural music; authoritative Cloudflare Edge clock sync (`X-Server-Time` + `/api/health`); December Start Menu banner with date-gated Advent doors (no prior-clear requirement) + Off-Season **Settings → Advanced → Seasonal Events** archive (all 24 open); future-proof yearly leaderboard keys (`event:christmas-<YYYY>:1..24`) backed by template bounds (`event:christmas:1..24`, 244 total D1 rows) + full Highest-Score-Wins multi-device sync (`pearl-loom-v30`). |
| 2026-12-02 | **Pearl Loom v3.7.1–v3.7.3 — 10 Calibrated AI Leaderboard Players & Security Hardening** | **Shipped & Verified** | 10 distinct AI players (`Clara V.` through `MiloStitch`, 2,440 `sim.Engine` runs across all 220 Campaign + 24 Winter Advent boards) calibrated against exact `DirectPerfectScore` with strict per-board star-tier score monotonicity (`0` inversions), seeded into live Cloudflare D1 (`pearl-loom-lb`) & CI; Worker upgraded to TypeScript 7.0.2 + `@cloudflare/workers-types` v5; all GitHub Actions upgraded to Node 24 & pinned to commit SHAs, CodeQL (`Go` + `JS/TS`) + solo-friendly `main` ruleset (`pearl-loom-v31`). |
| 2026-12-02 | **Pearl Loom v3.8.0 — In-Game Feedback (D1 → Daily GitHub Issues) & Seasonal `HH:MM` Countdown** | **Shipped & Verified** | Replaced technical `"Cloudflare Time"` seasonal badge copy with a friendly `Next stage in HH:MM` countdown until the next Advent door opens; added in-game **Settings → Feedback & Bug Report** (`Bug` / `Feedback` / `Idea` + optional version/viewport diagnostics) backed by `POST /api/feedback` in Cloudflare D1 (`0002_feedback.sql`) with hashed IP/user rate limiting and automated daily sync to GitHub Issues via `.github/workflows/sync-feedback-issues.yml` (`pearl-loom-v33`). |
| 2026-12-02 | **Pearl Loom v3.9.0 — Random 2-Word Names, Post-Level-1 Confirmation, Replay Score Delta, 3-Star Gap & German (`de`) i18n** | **Shipped & Verified** | Replaced anonymous `"You"` with a generated 2-word PascalCase name (`AmberLoom`, `VelvetPearl`, etc.) and added a one-time post-Level-1 inline name card (edit / `🎲` reroll / Apply); replays now display a concise score delta pill vs previous best and only submit scores when beating your best; added a compact 3-star gap pill under `<3★` results (Option A tray/Undo/Hint reasons; per-level score thresholds tracked in Issue #10); added auto-detected German (`de`) + English (`en`) UI localization with a live `Auto · English · Deutsch` Settings override (`pearl-loom-v34`). |
| 2026-12-02 | **Pearl Loom v3.10.0 — Pearl Boutique & Star Meta Progression (Issue #11)** | **Shipped & Verified** | Replaced world-overwritten leaderboard pearl colors with a persistent, composable 3-slot **Pearl Avatar** (Pearl Skin + SVG Decoration Frame + Optional Center Emblem) purchased in the **Pearl Boutique** (`#overlay-boutique`) using spendable stars from Campaign, Seasonal Events, and Daily Stitch (`dailyStarsByDate`), with 36 unlockables totaling `620★` + 8 free starters, Start Menu top-left Profile Pill, Level Complete `+N★` badge, full EN+DE localization, and Cloudflare D1 `0003_cosmetics.sql` CRDT cloud sync while keeping AI players on classic plain pearls (`pearl-loom-v35`). |
| 2026-12-03 | **Pearl Loom v4.0.0 — Breaking Scoring Overhaul, Score-Based Stars, 5 Renamed AIs & Full Progression Reset (#10, #12, #13, #14)** | **Shipped & Verified** | Replaced tray-based star ratings with deterministic `40%`/`60%` `DirectPerfectScore` thresholds (`State[74..76]`); raised Heart Pearl early bonus to decaying `+2,000 → +200` independent of multiplier; replaced 10 AIs with 5 renamed calibrated players (`Linnea M.` mid `3★`, `Henrik_K`/`Yumi.S`/`Mateo_R` `2★`, `Pippin` just short of `2★` / always `1★`); added Leaderboard `#lb-star-targets` & sticky missing-points pills; executed full D1 + local Day-1 reset (`0004_v4_scoring_reset.sql`, `API_VERSION = 2`, `X-Client-Version >= 4.0.0`, `pearl-loom-v36`). |

| 2026-12-04 | **Pearl Loom v4.1.0 — December-Only Seasonal Cosmetics** | **Shipped & Verified** | 3 seasonal Boutique items (Peppermint skin, Fairy Lights frame, Christmas Tree emblem) at `8★` each (`+24★`, catalog `644★`), buyable only in December by the trusted clock and kept all year once owned. Awaiting real-device playtest before §22 is Locked. |
| 2026-12-04 | **Pearl Loom v4.2.1 — December-Only Advent, Lossless Sync & Trusted Daily Clock** | **Shipped & Verified** | Advent doors closed outside December (no off-season star farming or early next-edition records); every Daily synced via lossless `dailyBestByDate` and sync caps raised to `2000` so server star totals match the device and bought cosmetics stay on other devices; `426` keeps runs queued and prompts the update; Daily date and Worker future-board guard follow the Cloudflare clock (`pearl-loom-v41`). |
| 2026-12-04 | **Pearl Loom v4.2.2 - December Cosmetics at 24★** | **Shipped & Verified** | Peppermint, Fairy Lights and Christmas Tree raised from `8★` to `24★` each (catalog `692★`) so the set costs one Advent edition's `72★`; client and Worker prices changed together (`pearl-loom-v42`). |
