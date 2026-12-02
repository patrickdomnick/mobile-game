import { projectWorldToScreen } from '../camera';
import { formatNumber, t } from '../i18n';
import { VISUAL_THEMES, type SimSnapshot } from '../wasmBridge';

export type FxCalloutVariant =
  | 'score'
  | 'streak'
  | 'heart'
  | 'rainbow'
  | 'reveal'
  | 'unlock'
  | 'milestone'
  | 'lineclear'
  | 'blocked'
  | 'penalty'
  | 'rescue';

const MAX_VISIBLE_CALLOUTS = 2;

function computeReadableInkHex(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 0.60 ? '#130f1a' : '#ffffff';
}

interface SpawnCalloutOpts {
  vars?: Record<string, string>;
  extraClass?: string;
}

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
  private prevLineClearEvents = 0;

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
    this.prevLineClearEvents = snap.events.lineClearEvents;
  }

  spawn(
    text: string,
    variant: FxCalloutVariant,
    screenX: number,
    screenY: number,
    isPlaying: boolean,
    opts?: SpawnCalloutOpts,
  ): void {
    if (!this.fxLayer || !isPlaying) return;
    while (this.fxLayer.childElementCount >= MAX_VISIBLE_CALLOUTS) {
      this.fxLayer.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.className = opts?.extraClass
      ? `fx-callout fx-callout-${variant} ${opts.extraClass}`
      : `fx-callout fx-callout-${variant}`;
    el.textContent = text;
    if (opts?.vars) {
      for (const [k, v] of Object.entries(opts.vars)) {
        el.style.setProperty(k, v);
      }
    }
    const minX = variant === 'lineclear' ? 24 : 14;
    const maxX = variant === 'lineclear' ? 76 : 86;
    el.style.left = `${Math.max(minX, Math.min(maxX, screenX * 100))}%`;
    el.style.top = `${Math.max(16, Math.min(84, screenY * 100))}%`;
    this.fxLayer.append(el);
    const ttl =
      variant === 'lineclear'
        ? 1650
        : variant === 'rescue' || variant === 'milestone' || variant === 'heart' || variant === 'rainbow'
          ? 1550
          : 1020;
    window.setTimeout(() => el.remove(), ttl);
  }

  processEvents(snap: SimSnapshot, isPlaying: boolean, aspect: number): void {
    // Priority-gated floating callouts (suppress minor +100 text when major milestones fire!)
    let majorCalloutFired = false;
    if (snap.events.heartClearEvents > this.prevHeartClearEvents && snap.lastHeartBonus > 0) {
      this.spawn(t('fx.heart', { pts: formatNumber(snap.lastHeartBonus) }), 'heart', 0.5, 0.24, isPlaying);
      majorCalloutFired = true;
    }
    if (snap.events.rainbowClearEvents > this.prevRainbowClearEvents) {
      this.spawn(t('fx.wild'), 'rainbow', 0.5, 0.28, isPlaying);
      majorCalloutFired = true;
    }
    if (snap.events.layerClearEvents > this.prevLayerClearEvents) {
      this.spawn(t('fx.ring', { done: snap.layersComplete, total: snap.totalLayers }), 'milestone', 0.5, 0.31, isPlaying);
      majorCalloutFired = true;
    } else if (snap.events.colorClearEvents > this.prevColorClearEvents) {
      this.spawn(t('fx.colorClear'), 'milestone', 0.5, 0.35, isPlaying);
      majorCalloutFired = true;
    }

    // Directional Row / Column Clear color-matched floating badge (final victory pearl yields cleanly to Level Complete!)
    if (snap.events.lineClearEvents > this.prevLineClearEvents && snap.phase !== 'complete') {
      const dir = snap.events.lastLineClearDir;
      const colorIdx = snap.events.lastLineClearColor;
      let label = t('fx.rowClear');
      let slideX = '0px';
      let slideY = '-20px';
      if (dir === 3) {
        label = t('fx.rowClearLeft');
        slideX = '-24px';
        slideY = '-14px';
      } else if (dir === 1) {
        label = t('fx.rowClearRight');
        slideX = '24px';
        slideY = '-14px';
      } else if (dir === 0) {
        label = t('fx.colClearUp');
        slideX = '0px';
        slideY = '-30px';
      } else if (dir === 2) {
        label = t('fx.colClearDown');
        slideX = '0px';
        slideY = '18px';
      }

      const proj = projectWorldToScreen(snap.lastLineClearWorldX, 0.22, snap.lastLineClearWorldZ, aspect);
      const isRainbow = colorIdx >= 6;
      const themeColors = (VISUAL_THEMES[snap.themeIndex] ?? VISUAL_THEMES[0]).colors;
      const pearlCol = themeColors[Math.max(0, Math.min(themeColors.length - 1, colorIdx))] ?? themeColors[0];
      const inkHex = isRainbow ? '#130f1a' : computeReadableInkHex(pearlCol.hex);

      this.spawn(label, 'lineclear', proj.screenX, proj.screenY - 0.03, isPlaying, {
        extraClass: isRainbow ? 'is-rainbow' : undefined,
        vars: {
          '--fx-accent-hi': pearlCol.hiHex,
          '--fx-accent': pearlCol.hex,
          '--fx-accent-lo': pearlCol.loHex,
          '--fx-ink': inkHex,
          '--fx-slide-x': slideX,
          '--fx-slide-y': slideY,
        },
      });
      majorCalloutFired = true;
    }

    if (snap.events.hiddenRevealEvents > this.prevHiddenRevealEvents) {
      this.spawn(t('fx.revealed'), 'reveal', 0.5, 0.54, isPlaying);
    } else if (snap.events.lockBreakEvents > this.prevLockBreakEvents) {
      this.spawn(t('fx.unlocked'), 'unlock', 0.5, 0.58, isPlaying);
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
      this.spawn(t('fx.lockedTap'), 'blocked', 0.5, 0.64, isPlaying);
    } else if (snap.events.blockedEvents > this.prevBlockedEvents) {
      const proj =
        snap.lastBlockerIdx >= 0 && snap.tiles[snap.lastBlockerIdx]
          ? snap.tiles[snap.lastBlockerIdx]
          : { screenX: 0.5, screenY: 0.65 };
      this.spawn(t('fx.blocked'), 'blocked', proj.screenX, proj.screenY - 0.03, isPlaying);
    }

    if (snap.events.hintEvents > this.prevHintEvents) {
      if (snap.hintNeedsUndo) {
        this.spawn(t('fx.pinchUndo'), 'rescue', 0.5, 0.78, isPlaying);
      } else if (snap.lastPenaltyDelta > 0) {
        this.spawn(t('fx.hintPenalty', { pts: snap.lastPenaltyDelta }), 'penalty', 0.5, 0.80, isPlaying);
      }
    }

    if (snap.events.undoEvents > this.prevUndoEvents) {
      this.spawn(t('fx.undoPenalty', { pts: snap.lastPenaltyDelta || 150 }), 'penalty', 0.26, 0.82, isPlaying);
    }

    this.syncBaseline(snap);
  }
}
