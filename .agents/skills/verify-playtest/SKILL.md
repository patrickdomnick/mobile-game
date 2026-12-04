---
name: verify-playtest
description: Verifies a Pearl Loom change end to end — fast contract guard, Go and Node tests, WASM and Vite builds, Playwright WebGPU playtests, and targeted screenshot checks — and reports evidence.
---
# Build & Playtest Verification

Use after code, sim or shader changes, before reporting completion.

1. **While editing**: `pnpm check:contracts` (< 100 ms) and only the tests you touched, e.g. `node --test --test-name-pattern "<name>" tests/unit/<file>.test.mjs` or `cd sim && go test -run <TestName> ./...`.
2. **Before reporting**: `pnpm verify` = `pnpm verify:fast` (contracts → `test:go` → `test:unit` → `build:wasm` → `typecheck` → `vite build`) + `pnpm test:e2e` (3 Playwright iPhone 16 WebGPU playtests, ~2–3 min). Ports: preview :4173, dev :5173.
   - **No working WebGPU** (cloud containers): E2E needs the Linux `--use-angle=vulkan` flag and a Playwright browser matching the pinned version. If it can't run, run `pnpm verify:fast` and state that E2E was not run. Don't loop on a gate that can't pass.
   - If a step fails, re-run only that step while fixing.
3. **Screenshots** (`test-results/`): only for visual changes, and only the frames that show the change (e.g. `start-menu.png`, `level-select-*.png`, `hardcore-l55-jewel.png`, `line-clear-trail.png`, `leaderboard-complete.png`, `christmas-gameplay.png`, `boutique-sheet.png`). Check contrast/pop (no grey double-gamma wash), identical sharp arrows on blocked and free tiles (no spoilers), and nothing clipped at `393×852` safe areas.
4. **Budgets**: zero console/page/HTTP ≥ 400/WebGPU validation errors (E2E asserts these); `public/game.wasm` < 100 KB target, < 250 KB hard (`build:wasm` checks).
5. **Report**: which commands passed or failed (and which were skipped), WASM/bundle size if relevant, and what you saw in any screenshots you inspected.
