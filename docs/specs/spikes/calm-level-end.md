# Spike — Calm Level End & Full-Tray Nudge (`Status: Prototyping`)

- **Date**: 2026-12-04 · **Requested by**: Patrick (project review, vibe items 1 + 2)
- **Why**: the zero-timer, calm vibe broke at two moments. (1) The results card popped ~0.35 s after the last pearl landed, covering the finished embroidery (the actual reward) with a dense card: stars, star gap, 3 metric tiles, rank card with a rival ladder, name card, buttons. (2) A full tray stopped play with a blocking modal, while the tutorial called the tray "safe".

## Changes
1. **Admire beat**: once the board is solved and every pearl has landed, the finished hoop stays on screen for `COMPLETE_ADMIRE_MS = 1600` ms (`src/main.ts`) and flows straight into the card; tapping the board skips ahead. *(v4.3.3: the "Tap to continue" pill used to fade in at 650 ms and vanish at 1.6 s before it could be tapped; it now appears only if the card has not shown after 4 s, i.e. something stalled.)* Completion is recorded and submitted immediately, unchanged; only the card waits.
2. **Compact results card**: stars, title and a single hero **Score** tile up front; best streak and clean % move to one quiet line under it; the rank card keeps the rank line, the 3-row rival ladder (player above, you, player below) and "View Full Top 50". *(v4.3.2: Patrick wants the neighbors visible without a tap, so the collapsible ladder from v4.3.0 was removed.)*
3. **Full tray = inline nudge**: the `#overlay-tray-full` modal is gone. In `tray_full` a non-blocking pill ("Tray full · Undo a step (-150) or restart.") sits above the controls and the Undo/Restart buttons glow (Undo gently pulses unless reduced motion). The sim phase, penalties and scoring are unchanged.
4. **Tutorial copy**: "Other colors wait in the 5-slot tray. If all 5 fill up, just Undo a step." (EN + DE).

## Acceptance checks
- No sim, scoring, ABI or leaderboard changes; `pnpm verify` passes (E2E waits for the card through the admire beat).
- On iPhone: the completed embroidery is clearly visible before the card; the tap-skip works; the tray nudge never blocks the board or HUD; nothing clips at `393×852` safe areas.
- Promote to `Locked` after Patrick plays a few levels on device, or tune `COMPLETE_ADMIRE_MS`.
