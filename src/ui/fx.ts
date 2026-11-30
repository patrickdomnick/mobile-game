import { projectWorldToScreen } from '../camera';
import type { SimSnapshot } from '../wasmBridge';

export type FxCalloutVariant =
  | 'score'
  | 'streak'
  | 'heart'
  | 'rainbow'
  | 'reveal'
  | 'unlock'
  | 'milestone'
  | 'blocked'
  | 'penalty'
  | 'rescue';

const MAX_VISIBLE_CALLOUTS = 2;

/**
 * Manages priority-gated floating HUD callouts over the embroidery board.
 * Caps visible callouts at MAX_VISIBLE_CALLOUTS so the hoop remains unobstructed.
 */
export class FxCalloutController {
  private prevStitchEvents = 0;
  private prevColorClearEvents = 0;
  private prevLayerClearEvents = 0;
  private prevHeartClearEvents = 0;
  private prevRainbowClearEvents = 0;
  private prevHiddenRevealEvents = 0;
  private prevLockBreakEvents = 0;
  private prevLockedTapEvents = 0;
  private prevBlockedEvents = 0;
  private prevHintEvents = 0;
  private prevUndoEvents = 0;

  constructor(private readonly fxLayer: HTMLElement | null) {}

  syncBaseline(snap: SimSnapshot): void {
    this.prevStitchEvents = snap.events.stitchEvents;
    this.prevColorClearEvents = snap.events.colorClearEvents;
    this.prevLayerClearEvents = snap.events.layerClearEvents;
    this.prevHeartClearEvents = snap.events.heartClearEvents;
    this.prevRainbowClearEvents = snap.events.rainbowClearEvents;
    this.prevHiddenRevealEvents = snap.events.hiddenRevealEvents;
    this.prevLockBreakEvents = snap.events.lockBreakEvents;
    this.prevLockedTapEvents = snap.events.lockedTapEvents;
    this.prevBlockedEvents = snap.events.blockedEvents;
    this.prevHintEvents = snap.events.hintEvents;
    this.prevUndoEvents = snap.events.undoEvents;
  }

  spawn(
    text: string,
    variant: FxCalloutVariant,
    screenX: number,
    screenY: number,
    isPlaying: boolean,
  ): void {
    if (!this.fxLayer || !isPlaying) return;
    while (this.fxLayer.childElementCount >= MAX_VISIBLE_CALLOUTS) {
      this.fxLayer.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.className = `fx-callout fx-callout-${variant}`;
    el.textContent = text;
    el.style.left = `${Math.max(14, Math.min(86, screenX * 100))}%`;
    el.style.top = `${Math.max(16, Math.min(84, screenY * 100))}%`;
    this.fxLayer.append(el);
    const ttl =
      variant === 'rescue' || variant === 'milestone' || variant === 'heart' || variant === 'rainbow' ? 1550 : 1020;
    window.setTimeout(() => el.remove(), ttl);
  }

  processEvents(snap: SimSnapshot, isPlaying: boolean, aspect: number): void {
    // Priority-gated floating callouts (suppress minor +100 text when major milestones fire!)
    let majorCalloutFired = false;
    if (snap.events.heartClearEvents > this.prevHeartClearEvents && snap.lastHeartBonus > 0) {
      this.spawn(`♥ HEART +${snap.lastHeartBonus}!`, 'heart', 0.5, 0.24, isPlaying);
      majorCalloutFired = true;
    }
    if (snap.events.rainbowClearEvents > this.prevRainbowClearEvents) {
      this.spawn(`🌈 WILD +250!`, 'rainbow', 0.5, 0.28, isPlaying);
      majorCalloutFired = true;
    }
    if (snap.events.layerClearEvents > this.prevLayerClearEvents) {
      this.spawn(`★ RING ${snap.layersComplete}/${snap.totalLayers} +750!`, 'milestone', 0.5, 0.31, isPlaying);
      majorCalloutFired = true;
    } else if (snap.events.colorClearEvents > this.prevColorClearEvents) {
      this.spawn(`✦ COLOR CLEAR +500!`, 'milestone', 0.5, 0.35, isPlaying);
      majorCalloutFired = true;
    }

    if (snap.events.hiddenRevealEvents > this.prevHiddenRevealEvents) {
      this.spawn(`✨ REVEALED!`, 'reveal', 0.5, 0.54, isPlaying);
    } else if (snap.events.lockBreakEvents > this.prevLockBreakEvents) {
      this.spawn(`🔓 UNLOCKED!`, 'unlock', 0.5, 0.58, isPlaying);
    } else if (!majorCalloutFired && snap.events.stitchEvents > this.prevStitchEvents && snap.lastScoreDelta > 0) {
      const proj = projectWorldToScreen(snap.lastEventWorldX, 0.2, snap.lastEventWorldZ, aspect);
      const multLabel = snap.multiplier > 1 ? ` ×${snap.multiplier}!` : '';
      this.spawn(
        `+${snap.lastScoreDelta}${multLabel}`,
        snap.multiplier >= 3 ? 'streak' : 'score',
        proj.screenX,
        proj.screenY - 0.04,
        isPlaying,
      );
    }

    if (snap.events.lockedTapEvents > this.prevLockedTapEvents) {
      this.spawn('🔒 Clear 4 adjacent!', 'blocked', 0.5, 0.64, isPlaying);
    } else if (snap.events.blockedEvents > this.prevBlockedEvents) {
      const proj =
        snap.lastBlockerIdx >= 0 && snap.tiles[snap.lastBlockerIdx]
          ? snap.tiles[snap.lastBlockerIdx]
          : { screenX: 0.5, screenY: 0.65 };
      this.spawn('Blocked!', 'blocked', proj.screenX, proj.screenY - 0.03, isPlaying);
    }

    if (snap.events.hintEvents > this.prevHintEvents) {
      if (snap.hintNeedsUndo) {
        this.spawn('Pinch! Tap Undo ↶ to backtrack', 'rescue', 0.5, 0.78, isPlaying);
      } else if (snap.lastPenaltyDelta > 0) {
        this.spawn(`-${snap.lastPenaltyDelta} Hint`, 'penalty', 0.5, 0.80, isPlaying);
      }
    }

    if (snap.events.undoEvents > this.prevUndoEvents) {
      this.spawn(`-${snap.lastPenaltyDelta || 150} Undo`, 'penalty', 0.26, 0.82, isPlaying);
    }

    this.syncBaseline(snap);
  }
}
