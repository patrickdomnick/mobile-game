---
name: spec-iterate
description: Spec-first iteration for Pearl Loom mechanics, visuals or architecture — update the current-truth spec and history, build a small vertical slice, verify, and record findings.
---
# Spec-Driven Iteration Workflow

Use this when proposing, prototyping or refining mechanics, visuals or architecture.

1. **Orient cheaply**: read `docs/REPO_MAP.md` and `docs/specs/01-game-vision.md` (short, current truth). Open `00-platform-and-tech.md`, `02-verification-and-playtest.md`, `03-design-philosophy-and-polish.md` or an ADR only if the change touches them. For *why* something is the way it is, `grep -n` `docs/specs/history/01-game-vision-deltas.md`; never read it whole. Check the change doesn't break a locked constraint or a pitfall in `AGENTS.md`.
2. **Spec delta first**: update the relevant line(s) of `01-game-vision.md`; add a dated `## N. vX.Y Design Delta (Status: Prototyping)` section with **Acceptance Checks** (sim invariants, zero-spoiler, contrast, playfeel) to the history file. Structural tech choice → short ADR in `docs/adr/NNNN-<slug>.md`.
3. **Minimal vertical slice**: game rules in `sim/` (deterministic, zero-GC hot loop) with tests in `sim/*_test.go`. If you touch the scene buffer or shader, keep `sim/engine.go`, `src/main.ts` (`SCENE_BUFFER_BYTES`) and `raytrace.wgsl` (`SceneData`) in sync and run `pnpm check:contracts` right away. Extend `window.__GAME_TEST__`, never break it.
4. **Verify**: `pnpm verify` (or `pnpm verify:fast` plus a note that E2E didn't run, in cloud containers without working WebGPU). Inspect only the screenshots that cover a visual change.
5. **Close the loop**: add an iteration-log row (and any metrics) to the history file, promote the status when validated, and commit (straight to `main` locally; branch + PR in cloud sessions). Releases follow `docs/release.md`.
