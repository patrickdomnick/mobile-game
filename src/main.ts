import './style.css';
import { ProceduralSoundscape } from './audio/soundscape';
import { unprojectScreenToPlane } from './camera';
import { loadGameConfig, type GameConfig } from './config';
import {
  getEventEditionYear,
  getSeasonalEventTierLabel,
  getTrustedNow,
  isEventDayUnlocked,
} from './events';
import { EmbroideryGalleryStore, formatDateKeyLabel, getTodayDateKey } from './gallery';
import {
  buildCuratedBoardMeta,
  buildDailyBoardMeta,
  buildEventBoardMeta,
  type FeedbackCategory,
  type LeaderboardBoardMeta,
  type LeaderboardSnapshot,
  type LeaderboardUserRun,
  type LocalScoreMergeItem,
} from './leaderboard';
import { createLeaderboardProvider } from './leaderboardCloudflare';
import { getLevelTierLabel, loadLevelsCatalog, type RemoteLevelDef } from './levels';
import {
  isIosDevice,
  isMacSafari,
  isStandalonePwa,
  isTouchDevice,
  setupInstallPrompt,
  setupPwaUpdateManager,
  setupSafariPwaShell,
} from './pwa';
import { WebGPURaytracer } from './renderer/webgpu';
import { installGameTestBridge, type GameTestBridge, type GameTestState, type ScreenMode } from './testBridge';
import { CoachTooltipController } from './ui/coach';
import { FxCalloutController } from './ui/fx';
import { LeaderboardSheetController, renderCompleteRankSpotlight } from './ui/leaderboardSheet';
import { MenuSheetsController, customPrefsToMask, type SheetName } from './ui/sheets';
import {
  TUNING_PARAM,
  VISUAL_THEMES,
  WasmSimulation,
  generateRandomSeed,
  getDailyThemeForDateKey,
  getThemePalette,
  parseSeedInput,
  type SimSnapshot,
} from './wasmBridge';

export type { GameTestBridge, GameTestState, ScreenMode, SheetName };

declare const __APP_VERSION__: string | undefined;

const FIXED_DT = 1 / 60;
const SOLAR_SYNC_INTERVAL_MS = 15_000;
const SCENE_BUFFER_BYTES = 1256 * 4;

function getRealTimeOfDayHours(): number {
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
}

function formatHourClock(hours: number): string {
  const norm = ((hours % 24) + 24) % 24;
  const h = Math.floor(norm);
  const m = Math.floor((norm - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function describeSolarPhase(hours: number): { icon: string; name: string } {
  const h = ((hours % 24) + 24) % 24;
  if (h >= 5.5 && h < 8.5) return { icon: '🌅', name: 'Dawn' };
  if (h >= 8.5 && h < 11.5) return { icon: '☀', name: 'Morning' };
  if (h >= 11.5 && h < 16.5) return { icon: '☀', name: 'Noon' };
  if (h >= 16.5 && h < 19.75) return { icon: '🌇', name: 'Golden Hour' };
  if (h >= 19.75 && h < 21.5) return { icon: '🌆', name: 'Twilight' };
  return { icon: '☾', name: 'Night' };
}

async function bootstrap(): Promise<void> {
  setupSafariPwaShell();
  if (isStandalonePwa()) {
    document.documentElement.classList.add('is-standalone');
  }

  const canvas = document.getElementById('gpu-canvas') as HTMLCanvasElement | null;
  const canvasHapticLayer = document.getElementById('canvas-haptic-layer');
  const appEl = document.getElementById('app');
  const fxLayer = document.getElementById('fx-callout-layer');

  const introOverlay = document.getElementById('overlay-intro');
  const introSkipBtn = document.getElementById('btn-intro-skip');
  const introCaptionEl = document.getElementById('intro-caption');
  const tooltipDismissBtn = document.getElementById('btn-tooltip-dismiss');
  const updateBannerEl = document.getElementById('update-banner');
  const applyUpdateBtn = document.getElementById('btn-apply-update') as HTMLButtonElement | null;
  const dismissUpdateBtn = document.getElementById('btn-dismiss-update');

  const startMenuEl = document.getElementById('overlay-start-menu');
  const menuSettingsIconBtn = document.getElementById('btn-menu-settings');
  const menuGalleryBtn = document.getElementById('btn-menu-gallery');
  const modeSeasonalBtn = document.getElementById('btn-mode-seasonal');
  const modeJourneyBtn = document.getElementById('btn-mode-journey');
  const modeDailyBtn = document.getElementById('btn-mode-daily');
  const modeDailyLibraryBtn = document.getElementById('btn-mode-daily-library');
  const modeRandomBtn = document.getElementById('btn-mode-random');
  const modeCustomBtn = document.getElementById('btn-mode-custom');

  // Gameplay HUD elements
  const hudTopEl = document.getElementById('hud-top');
  const hudBottomEl = document.getElementById('hud-bottom');
  const homeBtn = document.getElementById('btn-home');
  const patternBtn = document.getElementById('btn-pattern');
  const patternNameEl = document.getElementById('hud-pattern-name');
  const progressEl = document.getElementById('hud-progress');
  const scoreEl = document.getElementById('hud-score');
  const multEl = document.getElementById('hud-mult');
  const layersEl = document.getElementById('hud-layers');
  const swatchCaptionEl = document.getElementById('swatch-caption');
  const swatchListEl = document.getElementById('swatch-list');
  const swatchNextWrap = document.getElementById('swatch-next-wrap');
  const swatchNextDot = document.getElementById('swatch-next-dot');
  const settingsBtn = document.getElementById('btn-settings');
  const audioBtn = document.getElementById('btn-audio') as HTMLButtonElement | null;
  const audioIconEl = document.getElementById('audio-icon');
  const undoBtn = document.getElementById('btn-undo') as HTMLButtonElement | null;
  const hintBtn = document.getElementById('btn-hint') as HTMLButtonElement | null;
  const resetBtn = document.getElementById('btn-reset') as HTMLButtonElement | null;

  // Settings & sheet controls
  const closeSettingsBtn = document.getElementById('btn-close-settings');
  const solarReadoutEl = document.getElementById('settings-solar-readout');
  const solarAutoBtn = document.getElementById('btn-solar-auto');
  const solarSlider = document.getElementById('input-solar-hour') as HTMLInputElement | null;
  const settingsSoundBtn = document.getElementById('btn-settings-sound');
  const settingsHapticsBtn = document.getElementById('btn-settings-haptics');
  const settingsInstallStatus = document.getElementById('settings-install-status');
  const settingsInstallBtn = document.getElementById('btn-settings-install') as HTMLButtonElement | null;
  const settingsEventsBtn = document.getElementById('btn-settings-events');
  const replayTutorialBtn = document.getElementById('btn-replay-tutorial');

  const settingsSyncStatus = document.getElementById('settings-sync-status');
  const settingsSyncPill = document.getElementById('settings-sync-pill');
  const settingsNameForm = document.getElementById('settings-name-form') as HTMLFormElement | null;
  const settingsNameInput = document.getElementById('input-settings-player-name') as HTMLInputElement | null;
  const settingsSyncLiveControls = document.getElementById('settings-sync-live-controls');
  const syncNowBtn = document.getElementById('btn-sync-now') as HTMLButtonElement | null;
  const syncGenCodeBtn = document.getElementById('btn-sync-gen-code') as HTMLButtonElement | null;
  const syncUnlinkBtn = document.getElementById('btn-sync-unlink') as HTMLButtonElement | null;
  const syncCodeBox = document.getElementById('sync-code-box');
  const syncCodeValue = document.getElementById('sync-code-value');
  const syncCopyCodeBtn = document.getElementById('btn-sync-copy-code') as HTMLButtonElement | null;
  const syncLinkForm = document.getElementById('sync-link-form') as HTMLFormElement | null;
  const syncCodeInput = document.getElementById('input-sync-code') as HTMLInputElement | null;
  const syncFeedbackMsg = document.getElementById('sync-feedback-msg');

  const feedbackForm = document.getElementById('settings-feedback-form') as HTMLFormElement | null;
  const feedbackMessageInput = document.getElementById('input-feedback-message') as HTMLTextAreaElement | null;
  const feedbackDiagCheckbox = document.getElementById('input-feedback-diag') as HTMLInputElement | null;
  const feedbackCharCountEl = document.getElementById('feedback-char-count');
  const feedbackSubmitBtn = document.getElementById('btn-feedback-submit') as HTMLButtonElement | null;
  const feedbackStatusMsg = document.getElementById('feedback-status-msg');
  const feedbackCatBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-feedback-category]'));

  const closeGalleryBtn = document.getElementById('btn-close-gallery');
  const closeEventsBtn = document.getElementById('btn-close-events');
  const closeDailyLibraryBtn = document.getElementById('btn-close-daily-library');
  const dailyLibRanksBtn = document.getElementById('btn-daily-lib-ranks');
  const dailyLibPlayTodayBtn = document.getElementById('btn-daily-lib-play-today');
  const closeRandomBtn = document.getElementById('btn-close-random');
  const seedForm = document.getElementById('seed-form') as HTMLFormElement | null;
  const customSeedInput = document.getElementById('input-custom-seed') as HTMLInputElement | null;
  const startRandomBtn = document.getElementById('btn-start-random');
  const closeCustomBtn = document.getElementById('btn-close-custom');
  const startCustomBtn = document.getElementById('btn-start-custom');

  // Modals
  const trayFullModal = document.getElementById('overlay-tray-full');
  const trayUndoBtn = document.getElementById('btn-tray-undo');
  const trayRestartBtn = document.getElementById('btn-tray-restart');

  const completeModal = document.getElementById('overlay-complete');
  const completeEyebrowEl = document.getElementById('complete-eyebrow');
  const completeStarsEl = document.getElementById('complete-stars');
  const completeTitleEl = document.getElementById('complete-title');
  const completeScoreEl = document.getElementById('complete-score');
  const completeStreakEl = document.getElementById('complete-streak');
  const completeCleanEl = document.getElementById('complete-clean');
  const completeRankEls = {
    card: document.getElementById('complete-rank-card'),
    rankBadge: document.getElementById('complete-rank-badge'),
    pctBadge: document.getElementById('complete-rank-pct'),
    deltaBadge: document.getElementById('complete-rank-delta'),
    statusLine: document.getElementById('complete-rank-status'),
    ladder: document.getElementById('complete-rank-ladder'),
    expandBtn: document.getElementById('btn-complete-leaderboard') as HTMLButtonElement | null,
  };
  const completeTutorialGuide = document.getElementById('complete-tutorial-guide');
  const completeBonusLine = document.getElementById('complete-bonus-line');
  const nextLevelBtn = document.getElementById('btn-next-level');
  const replayLevelBtn = document.getElementById('btn-replay-level');
  const completeMenuBtn = document.getElementById('btn-complete-menu');
  const closeInstallBtn = document.getElementById('btn-close-install');

  const fallbackBanner = document.getElementById('fallback-banner');
  const fallbackMessage = document.getElementById('fallback-message');

  if (!canvas) {
    throw new Error('Missing #gpu-canvas element');
  }

  let resolveReady!: () => void;
  let rejectReady!: (err: unknown) => void;
  const readyPromise = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  try {
    const [sim, renderer, levelsCatalog, loadedConfig] = await Promise.all([
      WasmSimulation.load('./game.wasm'),
      WebGPURaytracer.create(canvas, SCENE_BUFFER_BYTES),
      loadLevelsCatalog('./levels.json'),
      loadGameConfig('./config.json'),
    ]);
    const gameConfig = loadedConfig.config;
    const soundscape = new ProceduralSoundscape();
    const gallery = new EmbroideryGalleryStore();
    let settings = gallery.getSettings();

    const applyTuningConfig = (cfg: GameConfig): void => {
      sim.setTuning(TUNING_PARAM.LOAD_DELAY, cfg.jiggle.loadDelaySec);
      sim.setTuning(TUNING_PARAM.UNLOCK_DELAY, cfg.jiggle.unlockDelaySec);
      sim.setTuning(TUNING_PARAM.JIGGLE_INTENSITY, cfg.jiggle.intensity);
      sim.setTuning(TUNING_PARAM.TOP_LIGHT, cfg.lighting.topLightIntensity);
      sim.setTuning(TUNING_PARAM.GLOW_INTENSITY, cfg.lighting.glowIntensity);
      sim.setTuning(TUNING_PARAM.SHAKE_INTENSITY, cfg.feedback.shakeIntensity);
      sim.setTuning(TUNING_PARAM.HEART_BONUS_MAX, cfg.scoring.heartBonusMax);
      sim.setTuning(TUNING_PARAM.HEART_BONUS_MIN, cfg.scoring.heartBonusMin);
      sim.setTuning(TUNING_PARAM.HINT_PENALTY, cfg.scoring.hintPenalty);
      sim.setTuning(TUNING_PARAM.UNDO_PENALTY, cfg.scoring.undoPenalty);
      soundscape.setRumbleIntensity(cfg.feedback.rumbleIntensity);
    };
    applyTuningConfig(gameConfig);

    let isReady = false;
    let screenMode: ScreenMode = 'menu';
    let lastSwatchKey = '';
    let lastLightingTheme = '';
    let lastDomTheme = '';
    let lastSolarSyncAt = 0;
    let lastUserTapAt = performance.now();
    let lastBoardTapTs = 0;
    let needsImmediateRender = true;
    let frameInFlight = false;
    let recordedCompleteKey = '';

    let displayedScore = 0;
    let lastPoppedScore = 0;

    const fx = new FxCalloutController(fxLayer);
    const coach = new CoachTooltipController(
      {
        root: document.getElementById('tutorial-tooltip'),
        icon: document.getElementById('tooltip-icon'),
        title: document.getElementById('tooltip-title'),
        text: document.getElementById('tooltip-text'),
      },
      gallery,
    );

    const getAspect = (): number => {
      const rect = canvas.getBoundingClientRect();
      return Math.max(0.2, rect.width / Math.max(1, rect.height));
    };

    const wakeRenderer = (): void => {
      needsImmediateRender = true;
      renderer.setIdleThrottled(false);
    };
    renderer.setOnDeviceRecovered(wakeRenderer);

    let runStartedAt = performance.now();
    let activeEventContext: { eventId: string; editionYear: number; day: number } | null = null;
    const syncSeasonalAudioMode = (): void => {
      const activeSheet = sheets?.getActiveSheet?.() ?? 'none';
      const inChristmasSheet =
        activeSheet === 'events' ||
        (activeSheet === 'leaderboard' && sheets?.leaderboardSheet?.dataset.viewTheme === '4');
      const inChristmasPlay = screenMode === 'playing' && activeEventContext?.eventId === 'christmas';
      soundscape.setSeasonalMode(inChristmasSheet || inChristmasPlay ? 'christmas' : 'none');
    };
    const prepareRunStart = (
      isTutorial = false,
      eventCtx: { eventId: string; editionYear: number; day: number } | null = null,
    ): void => {
      activeEventContext = eventCtx;
      coach.setTutorialActive(isTutorial);
      lastUserTapAt = performance.now();
      runStartedAt = lastUserTapAt;
      recordedCompleteKey = '';
      lastCompleteLeaderboardReq = null;
      lastCompleteLiveSnapshot = null;
      lastCompleteSubmitGen++;
      lastRenderedCompleteRankKey = '';
      displayedScore = 0;
      lastPoppedScore = 0;
      syncSeasonalAudioMode();
    };

    const leaderboard = createLeaderboardProvider(gameConfig.leaderboard, () => gallery.getPlayerName());
    let lastCompleteLeaderboardReq: { meta: LeaderboardBoardMeta; userRun: LeaderboardUserRun } | null = null;
    let lastCompleteLiveSnapshot: LeaderboardSnapshot | null = null;
    let lastCompleteSubmitGen = 0;
    let lastRenderedCompleteRankKey = '';

    const refreshCompleteSpotlight = (opts?: { syncing?: boolean; offlinePending?: boolean }): void => {
      if (!lastCompleteLeaderboardReq) {
        renderCompleteRankSpotlight(null, completeRankEls);
        return;
      }
      if (leaderboard.getMode() === 'cloudflare') {
        const snap =
          lastCompleteLiveSnapshot ??
          leaderboard.getCachedBoardSnapshot({
            meta: lastCompleteLeaderboardReq.meta,
            playerName: gallery.getPlayerName(),
            userRun: lastCompleteLeaderboardReq.userRun,
          });
        renderCompleteRankSpotlight(snap, completeRankEls, opts);
        return;
      }
      const lbSnap = leaderboard.getBoardSnapshot({
        meta: lastCompleteLeaderboardReq.meta,
        playerName: gallery.getPlayerName(),
        userRun: lastCompleteLeaderboardReq.userRun,
      });
      renderCompleteRankSpotlight(lbSnap, completeRankEls);
    };

    const leaderboardSheet = new LeaderboardSheetController(leaderboard, gallery, soundscape, {
      getHapticsEnabled: () => settings.hapticsEnabled,
      onPlayerNameChanged: () => {
        refreshCompleteSpotlight();
        updateSyncUi();
        sheets.refreshAll();
      },
      onVisibilityChanged: () => {
        sheets.syncGalleryTopFab();
        syncSeasonalAudioMode();
        syncUpdateBanner();
        wakeRenderer();
      },
      onConnectionStateChanged: () => {
        updateSyncUi();
        sheets.refreshAll();
      },
    });

    const sheets = new MenuSheetsController(gallery, levelsCatalog, soundscape, leaderboard, {
      getHapticsEnabled: () => settings.hapticsEnabled,
      onSelectCampaignTheme: (themeId) => {
        sim.setTheme(themeId);
        if (appEl) {
          appEl.dataset.theme = String(themeId);
          lastDomTheme = String(themeId);
        }
        wakeRenderer();
      },
      onLaunchCurated: (levelId) => {
        prepareRunStart(false);
        loadCatalogLevelById(levelId);
        sheets.closeAll();
        setScreen('playing');
        updateHud(sim.readState(getAspect()));
        wakeRenderer();
      },
      onLaunchEventLevel: (eventId, day) => {
        launchEventLevel(eventId, day);
      },
      onLaunchDaily: (dateKey) => {
        prepareRunStart(false);
        sim.loadDaily(dateKey);
        sheets.closeAll();
        setScreen('playing');
        updateHud(sim.readState(getAspect()));
        wakeRenderer();
      },
      onLaunchRandom: (seed, diff, theme) => {
        prepareRunStart(false);
        sim.loadMandala(seed, diff, theme);
        sheets.closeAll();
        setScreen('playing');
        updateHud(sim.readState(getAspect()));
        wakeRenderer();
      },
      onLaunchCustom: (opts) => {
        prepareRunStart(false);
        sim.loadCustomGenerated(opts);
        sheets.closeAll();
        setScreen('playing');
        updateHud(sim.readState(getAspect()));
        wakeRenderer();
      },
      onOpenLeaderboard: (req) => {
        leaderboardSheet.open(req);
      },
    });

    const loadCatalogLevelById = (levelId: number): RemoteLevelDef => {
      const def = sheets.findCatalogLevel(levelId);
      if (def && def.stitches && def.stitches.length > 0) {
        sim.loadCustomLevel(def);
      } else {
        sim.loadLevel(def ? def.id : levelId);
      }
      if (def) {
        sheets.setActiveGalleryChapter(def.chapter);
        gallery.setSelectedCampaign(def.chapter);
      }
      return def;
    };

    const launchEventLevel = (eventId: string, day: number): void => {
      const ev = sheets.findSeasonalEvent(eventId);
      if (!ev) return;
      const lvl = ev.levels.find((l) => l.id === day) ?? ev.levels[Math.max(0, Math.min(ev.levels.length - 1, day - 1))];
      if (!lvl) return;
      const editionYear = getEventEditionYear(getTrustedNow());
      prepareRunStart(false, { eventId: ev.id, editionYear, day: lvl.id });
      if (lvl.stitches && lvl.stitches.length > 0) {
        sim.loadCustomLevel({ ...lvl, isEvent: true });
      } else {
        sim.loadEventLevel(0, Math.max(0, lvl.id - 1));
      }
      sheets.closeAll();
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };

    const openEventsSheet = (): void => {
      sheets.closeAll();
      sheets.eventsSheet?.classList.remove('hidden');
      sheets.renderEventsUi();
      sheets.scrollEventsToLatestOpen();
      syncSeasonalAudioMode();
      syncUpdateBanner();
      wakeRenderer();
    };

    const getEffectiveHours = (): number => {
      return settings.timeMode === 'manual' ? settings.manualHour : getRealTimeOfDayHours();
    };

    const updateSolarUi = (hours: number): void => {
      const clock = formatHourClock(hours);
      const phase = describeSolarPhase(hours);
      const modeTag = settings.timeMode === 'auto' ? 'Auto' : 'Manual';
      if (solarReadoutEl) solarReadoutEl.textContent = `${modeTag} · ${clock} (${phase.name})`;
      if (solarAutoBtn) {
        const isAuto = settings.timeMode === 'auto';
        solarAutoBtn.classList.toggle('is-on', isAuto);
        solarAutoBtn.setAttribute('aria-pressed', isAuto ? 'true' : 'false');
        solarAutoBtn.textContent = isAuto ? 'Auto' : 'Manual';
      }
      if (solarSlider && document.activeElement !== solarSlider) {
        solarSlider.value = String(Math.round(hours * 4) / 4);
      }
    };

    const syncClock = (): void => {
      const hours = getEffectiveHours();
      sim.setTimeOfDayHours(hours);
      soundscape.applySolarAtmosphere(hours);
      updateSolarUi(hours);
      lastSolarSyncAt = performance.now();
    };

    const updateAudioUi = (): void => {
      const muted = soundscape.isMuted();
      if (appEl) {
        appEl.dataset.haptics = settings.hapticsEnabled ? 'on' : 'off';
      }
      if (audioBtn) {
        audioBtn.classList.toggle('is-muted', muted);
        audioBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
        audioBtn.setAttribute('aria-label', muted ? 'Unmute Sound' : 'Mute Sound');
      }
      if (audioIconEl) audioIconEl.textContent = muted ? '✕' : '♪';
      if (settingsSoundBtn) {
        settingsSoundBtn.classList.toggle('is-on', !muted);
        settingsSoundBtn.setAttribute('aria-pressed', muted ? 'false' : 'true');
        settingsSoundBtn.textContent = muted ? 'Off' : 'On';
      }
      if (settingsHapticsBtn) {
        settingsHapticsBtn.classList.toggle('is-on', settings.hapticsEnabled);
        settingsHapticsBtn.setAttribute('aria-pressed', settings.hapticsEnabled ? 'true' : 'false');
        settingsHapticsBtn.textContent = settings.hapticsEnabled ? 'On' : 'Off';
      }
    };

    const installCtrl = setupInstallPrompt(() => updateInstallUi());
    let updateBannerDismissed = false;
    let lastKnownPhase: SimSnapshot['phase'] = 'playing';

    const syncUpdateBanner = (): void => {
      if (!updateBannerEl) return;
      const safeContext =
        (screenMode === 'menu' || (screenMode === 'playing' && lastKnownPhase === 'complete')) &&
        !sheets.isAnySheetOpen();
      const shouldShow = updateMgr.hasUpdate() && !updateBannerDismissed && safeContext;
      updateBannerEl.classList.toggle('hidden', !shouldShow);
    };

    const updateMgr = setupPwaUpdateManager(() => {
      updateBannerDismissed = false;
      syncUpdateBanner();
    });

    const updateInstallUi = (): void => {
      const standalone = isStandalonePwa();
      if (settingsInstallStatus) {
        settingsInstallStatus.textContent = standalone
          ? 'Running as installed full-screen app ✦'
          : installCtrl.canTriggerNativeInstall()
            ? 'Install Pearl Loom as a full-screen app on this device'
            : isIosDevice()
              ? 'In Safari: tap ••• → Share → Add to Home Screen'
              : isMacSafari()
                ? 'In Safari: click File → Add to Dock'
                : 'Install full-screen from your browser menu';
      }
      if (settingsInstallBtn) {
        if (standalone) {
          settingsInstallBtn.textContent = 'Installed';
          settingsInstallBtn.disabled = true;
          settingsInstallBtn.classList.add('is-on');
        } else {
          settingsInstallBtn.disabled = false;
          settingsInstallBtn.textContent = installCtrl.canTriggerNativeInstall() ? 'Install' : 'How';
          settingsInstallBtn.classList.add('is-on');
        }
      }
    };

    const setSyncFeedback = (msg: string | null, isError = false): void => {
      if (!syncFeedbackMsg) return;
      if (!msg) {
        syncFeedbackMsg.classList.add('hidden');
        syncFeedbackMsg.textContent = '';
        return;
      }
      syncFeedbackMsg.textContent = msg;
      syncFeedbackMsg.classList.remove('hidden');
      syncFeedbackMsg.classList.toggle('is-error', isError);
    };

    const updateSyncUi = (): void => {
      const playerName = gallery.getPlayerName();
      const conn = leaderboard.getConnectionState();
      if (settingsNameInput && document.activeElement !== settingsNameInput) {
        settingsNameInput.value = playerName;
      }
      if (settingsSyncLiveControls) {
        settingsSyncLiveControls.classList.toggle('hidden', conn.mode !== 'cloudflare');
      }
      if (syncUnlinkBtn) {
        syncUnlinkBtn.classList.toggle('hidden', !conn.hasDeviceToken || conn.linkedDevices <= 1);
      }
      if (settingsSyncPill) {
        settingsSyncPill.classList.remove('is-mock', 'is-online', 'is-offline');
        if (conn.mode === 'mock') {
          settingsSyncPill.textContent = 'Preview';
          settingsSyncPill.classList.add('is-mock');
        } else if (conn.status === 'online') {
          settingsSyncPill.textContent = conn.linkedDevices > 1 ? `Synced (${conn.linkedDevices})` : 'Live';
          settingsSyncPill.classList.add('is-online');
        } else {
          settingsSyncPill.textContent = conn.pendingOutbox > 0 ? `Offline (${conn.pendingOutbox})` : 'Offline';
          settingsSyncPill.classList.add('is-offline');
        }
      }
      if (settingsSyncStatus) {
        if (conn.mode === 'mock') {
          settingsSyncStatus.textContent = `Playing as ${playerName} · Local Preview Mode`;
        } else if (conn.status === 'online') {
          settingsSyncStatus.textContent =
            conn.linkedDevices > 1
              ? `${playerName} · Linked across ${conn.linkedDevices} devices`
              : `${playerName} · Anonymous Cloud Profile (tap Generate Code to link another device)`;
        } else {
          settingsSyncStatus.textContent =
            conn.pendingOutbox > 0
              ? `${playerName} · Offline (${conn.pendingOutbox} score queued to sync)`
              : `${playerName} · Offline (plays locally, syncs automatically)`;
        }
      }
    };

    const openInstallGuide = async (): Promise<void> => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      if (installCtrl.canTriggerNativeInstall()) {
        await installCtrl.triggerNativeInstall();
        return;
      }
      sheets.closeAll();
      sheets.installModal?.classList.remove('hidden');
      syncUpdateBanner();
    };

    const setScreen = (next: ScreenMode): void => {
      screenMode = next;
      if (appEl) appEl.dataset.screen = next;
      introOverlay?.classList.toggle('hidden', next !== 'intro');
      startMenuEl?.classList.toggle('hidden', next !== 'menu');
      hudTopEl?.classList.toggle('hidden', next !== 'playing');
      hudBottomEl?.classList.toggle('hidden', next !== 'playing');
      if (next !== 'playing') {
        coach.hide();
        soundscape.setFinalRushMode(false);
        if (appEl) appEl.dataset.rush = 'off';
        trayFullModal?.classList.add('hidden');
        completeModal?.classList.add('hidden');
      }
      if (next === 'menu') {
        updateBannerDismissed = false;
        sheets.refreshStartMenuCopy();
        void updateMgr.checkForUpdate();
      }
      syncSeasonalAudioMode();
      syncUpdateBanner();
      wakeRenderer();
    };

    const startFirstLoadIntro = (): void => {
      sheets.closeAll();
      prepareRunStart(true);
      loadCatalogLevelById(0);
      sim.startIntroUnravel();
      if (introCaptionEl) {
        introCaptionEl.textContent = 'Watch the embroidery unravel into your first puzzle…';
      }
      setScreen('intro');
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };

    const finishIntroIntoTutorial = (immediateSkip = false): void => {
      if (immediateSkip) {
        sim.skipIntroUnravel();
      }
      if (screenMode === 'intro') {
        setScreen('playing');
      }
      lastUserTapAt = performance.now();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };

    const openSettings = (): void => {
      soundscape.unlock();
      updateSolarUi(getEffectiveHours());
      updateAudioUi();
      updateInstallUi();
      updateSyncUi();
      setSyncFeedback(null);
      sheets.closeAll();
      sheets.settingsSheet?.classList.remove('hidden');
      syncUpdateBanner();
    };

    const launchCustomFromPrefs = (): void => {
      const prefs = gallery.getCustomPrefs();
      prepareRunStart(false);
      sim.loadCustomGenerated({
        seed: generateRandomSeed(),
        theme: prefs.theme,
        cols: prefs.cols,
        rows: prefs.rows,
        colorCount: prefs.colorCount,
        specialMask: customPrefsToMask(prefs),
      });
      sheets.closeAll();
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };

    const triggerScorePop = (): void => {
      if (!scoreEl) return;
      scoreEl.classList.remove('is-pop');
      void scoreEl.offsetWidth;
      scoreEl.classList.add('is-pop');
    };

    const updateHud = (snap: SimSnapshot): void => {
      if (screenMode === 'intro' && !snap.introActive) {
        finishIntroIntoTutorial(false);
        return;
      }

      const isRush = screenMode === 'playing' && snap.finalColorMode;
      soundscape.setFinalRushMode(isRush);
      if (appEl) {
        appEl.dataset.rush = isRush ? 'on' : 'off';
      }

      soundscape.syncEvents(snap.events, {
        streak: snap.streak,
        trayTension: snap.trayTension,
        hapticsEnabled: settings.hapticsEnabled,
      });

      const domTheme = String(snap.themeIndex);
      if (appEl && domTheme !== lastDomTheme) {
        appEl.dataset.theme = domTheme;
        lastDomTheme = domTheme;
        lastSwatchKey = '';
      }

      fx.processEvents(snap, screenMode === 'playing', getAspect());

      lastKnownPhase = snap.phase;

      // Persist completion + miniature embroidery preview snapshot once per solve
      if (snap.phase === 'complete') {
        const key = `${snap.mode}:${snap.levelIndex}:${snap.seed}:${snap.events.completeEvents}`;
        if (key !== recordedCompleteKey) {
          recordedCompleteKey = key;
          updateBannerDismissed = false;
          void updateMgr.checkForUpdate();
          const stitches = sim.readHoopPreviewStitches();
          const completionRes =
            snap.mode === 'event'
              ? activeEventContext
                ? gallery.recordEventCompletion(
                    activeEventContext.eventId,
                    activeEventContext.editionYear,
                    activeEventContext.day,
                    snap.score,
                    snap.stars,
                    snap.maxStreak,
                  )
                : { previousBestScore: null }
              : gallery.recordCompletion(snap.mode, snap.levelIndex, snap.score, snap.stars, snap.maxStreak, {
                  seed: snap.seed,
                  theme: snap.themeIndex,
                  difficulty: snap.seedDifficulty,
                  cols: snap.gridCols,
                  rows: snap.gridRows,
                  colorCount: snap.customColorCount,
                  specialMask: snap.customSpecialMask,
                  grid: `${snap.gridCols}×${snap.gridRows}`,
                  pearls: snap.totalPearls,
                  stitches,
                });
          const directPct =
            snap.totalPearls > 0 ? Math.min(100, Math.round((snap.directCount / snap.totalPearls) * 100)) : 100;
          const rankedScore =
            completionRes.previousBestScore !== null
              ? Math.max(snap.score, completionRes.previousBestScore)
              : snap.score;

          if (snap.mode === 'curated') {
            const lvl = sheets.findCatalogLevel(snap.levelIndex);
            const ch = sheets.getCampaignById(lvl.chapter);
            const posInCamp = Math.max(0, ch.levelIds.indexOf(lvl.id));
            lastCompleteLeaderboardReq = {
              meta: buildCuratedBoardMeta(lvl, ch.name, posInCamp, getLevelTierLabel(lvl)),
              userRun: {
                score: rankedScore,
                stars: snap.stars,
                maxStreak: snap.maxStreak,
                cleanPct: directPct,
                previousBestScore: completionRes.previousBestScore,
              },
            };
          } else if (snap.mode === 'event' && activeEventContext) {
            const ev = sheets.findSeasonalEvent(activeEventContext.eventId);
            const lvl = ev?.levels.find((l) => l.id === activeEventContext?.day) ?? null;
            if (ev && lvl) {
              lastCompleteLeaderboardReq = {
                meta: buildEventBoardMeta(ev, activeEventContext.editionYear, lvl, getSeasonalEventTierLabel(lvl.id, lvl)),
                userRun: {
                  score: rankedScore,
                  stars: snap.stars,
                  maxStreak: snap.maxStreak,
                  cleanPct: directPct,
                  previousBestScore: completionRes.previousBestScore,
                },
              };
            } else {
              lastCompleteLeaderboardReq = null;
            }
          } else if (snap.mode === 'daily') {
            const today = getTodayDateKey();
            const dateKey = snap.seed > 10000000 ? snap.seed : today.keyNum;
            const dateLabel = formatDateKeyLabel(dateKey);
            const theme = VISUAL_THEMES[snap.themeIndex] ?? getDailyThemeForDateKey(dateKey);
            lastCompleteLeaderboardReq = {
              meta: buildDailyBoardMeta(
                dateKey,
                dateLabel,
                theme.id,
                theme.name,
                snap.totalPearls,
                `${snap.gridCols}×${snap.gridRows}`,
              ),
              userRun: {
                score: rankedScore,
                stars: snap.stars,
                maxStreak: snap.maxStreak,
                cleanPct: directPct,
                previousBestScore: completionRes.previousBestScore,
              },
            };
          } else {
            lastCompleteLeaderboardReq = null;
          }
          lastCompleteLiveSnapshot = null;
          lastRenderedCompleteRankKey = '';

          if (lastCompleteLeaderboardReq && leaderboard.getMode() === 'cloudflare') {
            const submitGen = ++lastCompleteSubmitGen;
            const durationMs = Math.max(3000, Math.round(performance.now() - runStartedAt));
            const submitReq = lastCompleteLeaderboardReq;
            void leaderboard
              .submitRun(
                {
                  meta: submitReq.meta,
                  playerName: gallery.getPlayerName(),
                  userRun: submitReq.userRun,
                },
                durationMs,
              )
              .then((liveSnap) => {
                if (submitGen !== lastCompleteSubmitGen) return;
                if (liveSnap) {
                  lastCompleteLiveSnapshot = liveSnap;
                  refreshCompleteSpotlight();
                } else {
                  const conn = leaderboard.getConnectionState();
                  refreshCompleteSpotlight({
                    offlinePending: conn.status !== 'online' || conn.pendingOutbox > 0,
                  });
                }
                updateSyncUi();
                sheets.refreshAll();
              });
          }

          if (coach.isTutorialActive() && snap.mode === 'curated' && snap.levelIndex === 0) {
            gallery.markOnboardingCompleted();
          }
          sheets.refreshAll();
        }
      }
      syncUpdateBanner();

      const nextLighting = snap.daylightFactor < 0.45 ? 'night' : 'day';
      if (appEl && nextLighting !== lastLightingTheme) {
        appEl.dataset.lighting = nextLighting;
        lastLightingTheme = nextLighting;
      }

      if (patternNameEl) patternNameEl.textContent = snap.levelName;
      if (progressEl) progressEl.textContent = `${snap.stitchedCount}/${snap.totalPearls}`;
      if (layersEl) layersEl.textContent = `${snap.layersComplete}/${snap.totalLayers}`;
      if (undoBtn) {
        undoBtn.disabled = snap.undoDepth === 0;
        undoBtn.classList.toggle('is-rescue', snap.hintNeedsUndo && snap.undoDepth > 0);
      }

      if (snap.score > lastPoppedScore && screenMode === 'playing') {
        lastPoppedScore = snap.score;
        triggerScorePop();
      } else if (snap.score < lastPoppedScore) {
        lastPoppedScore = snap.score;
      }

      if (displayedScore !== snap.score) {
        const diff = snap.score - displayedScore;
        const snapThresh = isRush ? 75 : 35;
        const stepRatio = isRush ? 0.65 : 0.35;
        displayedScore =
          Math.abs(diff) <= snapThresh || snap.score < displayedScore
            ? snap.score
            : displayedScore + Math.ceil(diff * stepRatio);
      }
      if (scoreEl) scoreEl.textContent = displayedScore.toLocaleString();
      if (multEl) {
        multEl.textContent = `×${snap.multiplier}`;
        multEl.classList.toggle('is-hot', snap.multiplier >= 2);
      }

      const pal = getThemePalette(snap.themeIndex);
      const isDone = snap.activeColors.length === 0 && snap.phase === 'complete';
      const swatchKey = isDone
        ? `DONE:${snap.themeIndex}`
        : `${snap.themeIndex}|R:${isRush ? 1 : 0}|${snap.activeColors.map((c, i) => `${c}:${snap.activeRemain[i]}`).join('|')}|N:${snap.nextQueuedColor}`;

      if (swatchListEl && swatchKey !== lastSwatchKey) {
        lastSwatchKey = swatchKey;
        swatchListEl.innerHTML = '';
        if (swatchCaptionEl) {
          swatchCaptionEl.textContent = isDone ? '✦ DONE' : isRush ? 'FINISH' : 'STITCH';
        }
        if (!isDone) {
          for (let i = 0; i < snap.activeColors.length; i++) {
            const colorIdx = snap.activeColors[i];
            const remain = snap.activeRemain[i];
            const info = pal[colorIdx] ?? pal[0];
            const item = document.createElement('span');
            item.className = 'swatch-item';
            item.title = `${info.name} (${remain} left)`;

            const dot = document.createElement('span');
            dot.className = 'swatch-dot swatch-dot-active';
            dot.style.backgroundColor = info.hex;
            dot.style.setProperty('--sw-hi', info.hiHex);
            dot.style.setProperty('--sw-mid', info.hex);
            dot.style.setProperty('--sw-lo', info.loHex);

            const count = document.createElement('span');
            count.className = 'swatch-count';
            count.textContent = String(remain);

            item.append(dot, count);
            swatchListEl.append(item);
          }
        }
        if (swatchNextWrap && swatchNextDot) {
          if (!isDone && snap.nextQueuedColor >= 0 && snap.nextQueuedColor < pal.length) {
            const nextInfo = pal[snap.nextQueuedColor];
            swatchNextWrap.classList.remove('hidden');
            swatchNextDot.style.backgroundColor = nextInfo.hex;
            swatchNextDot.style.setProperty('--sw-hi', nextInfo.hiHex);
            swatchNextDot.style.setProperty('--sw-mid', nextInfo.hex);
            swatchNextDot.style.setProperty('--sw-lo', nextInfo.loHex);
          } else {
            swatchNextWrap.classList.add('hidden');
          }
        }
      }

      coach.evaluate(snap, screenMode === 'playing', sheets.isAnySheetOpen());

      if (trayFullModal) {
        trayFullModal.classList.toggle('hidden', screenMode !== 'playing' || snap.phase !== 'tray_full');
      }
      if (completeModal) {
        const showComplete = screenMode === 'playing' && snap.phase === 'complete' && snap.flyingCount === 0;
        completeModal.classList.toggle('hidden', !showComplete);
        if (showComplete) {
          displayedScore = snap.score;
          if (scoreEl) scoreEl.textContent = displayedScore.toLocaleString();
          const starsCount = Math.max(1, Math.min(3, snap.stars));
          if (completeStarsEl) {
            completeStarsEl.textContent = '★'.repeat(starsCount) + '☆'.repeat(3 - starsCount);
          }
          if (completeTitleEl) completeTitleEl.textContent = snap.levelName;
          if (completeScoreEl) completeScoreEl.textContent = snap.score.toLocaleString();
          if (completeStreakEl) completeStreakEl.textContent = `${snap.maxStreak}×`;
          const directPct =
            snap.totalPearls > 0 ? Math.min(100, Math.round((snap.directCount / snap.totalPearls) * 100)) : 100;
          if (completeCleanEl) completeCleanEl.textContent = `${directPct}%`;

          const isTutorialComplete = coach.isTutorialActive() && snap.mode === 'curated' && snap.levelIndex === 0;
          completeTutorialGuide?.classList.toggle('hidden', !isTutorialComplete);
          completeMenuBtn?.classList.remove('hidden');

          const rankRenderKey = `${recordedCompleteKey}:${isTutorialComplete ? 'tut' : 'std'}:${gallery.getPlayerName()}`;
          if (rankRenderKey !== lastRenderedCompleteRankKey) {
            lastRenderedCompleteRankKey = rankRenderKey;
            if (isTutorialComplete || !lastCompleteLeaderboardReq) {
              renderCompleteRankSpotlight(null, completeRankEls);
            } else {
              const awaitingLive = leaderboard.getMode() === 'cloudflare' && !lastCompleteLiveSnapshot;
              refreshCompleteSpotlight(awaitingLive ? { syncing: true } : undefined);
            }
          }

          const curCh = sheets.getCampaignById(snap.chapterIndex);
          const posInCamp = curCh ? curCh.levelIds.indexOf(snap.levelIndex) : -1;
          const nextInCampId =
            snap.mode === 'curated' && curCh && posInCamp >= 0 && posInCamp + 1 < curCh.levelIds.length
              ? curCh.levelIds[posInCamp + 1]
              : -1;
          const nextInCampLvl = nextInCampId >= 0 ? sheets.findCatalogLevel(nextInCampId) : null;
          const finishedCampaign = snap.mode === 'curated' && curCh && posInCamp === curCh.levelIds.length - 1;
          const nextCamp =
            finishedCampaign && levelsCatalog.chapters.length > 1
              ? levelsCatalog.chapters[(curCh.id + 1) % levelsCatalog.chapters.length]
              : null;

          const activeEv = snap.mode === 'event' && activeEventContext ? sheets.findSeasonalEvent(activeEventContext.eventId) : null;
          const nextEvDay =
            activeEv && activeEventContext && activeEventContext.day < activeEv.levels.length && isEventDayUnlocked(activeEv, activeEventContext.day + 1)
              ? activeEventContext.day + 1
              : null;

          if (completeEyebrowEl) {
            completeEyebrowEl.textContent = isTutorialComplete
              ? 'FIRST EMBROIDERY COMPLETE!'
              : activeEv && activeEventContext
                ? `${activeEv.name.toUpperCase()} · DAY ${activeEventContext.day} COMPLETE`
                : finishedCampaign
                  ? `${curCh?.name.toUpperCase() ?? 'CAMPAIGN'} MASTERED!`
                  : snap.mode === 'curated' && posInCamp >= 0
                    ? `${curCh?.shortName.toUpperCase() ?? 'CAMPAIGN'} · LEVEL ${posInCamp + 1} COMPLETE`
                    : snap.mode === 'custom'
                      ? 'CUSTOM PATTERN COMPLETE'
                      : 'PATTERN COMPLETE';
          }
          if (nextLevelBtn) {
            nextLevelBtn.textContent = isTutorialComplete
              ? 'Continue to Level 2'
              : activeEv && activeEventContext
                ? nextEvDay
                  ? `Next · Day ${nextEvDay}`
                  : 'Advent Calendar'
                : nextInCampLvl
                  ? `Next · ${nextInCampLvl.grid}`
                  : nextCamp
                    ? `Explore ${nextCamp.shortName} →`
                    : snap.mode === 'custom'
                      ? 'New Custom'
                      : 'New Pattern';
          }
          if (completeBonusLine) {
            const badges: string[] = [];
            if (activeEv && activeEventContext) {
              badges.push(`Day ${activeEventContext.day} of ${activeEv.levels.length}`);
            } else if (snap.mode !== 'curated' && snap.seed > 0) {
              badges.push(`Seed #${snap.seed}`);
            }
            if (nextInCampLvl && !isTutorialComplete) badges.push(`Unlocked #${posInCamp + 2} ${nextInCampLvl.name}`);
            if (snap.trayUses === 0) badges.push('No Tray +1,500');
            if (snap.undoUsed === 0 && snap.hintsUsed === 0) badges.push('No Hints +750');
            completeBonusLine.textContent = badges.length > 0 ? badges.join(' · ') : 'Saved to your collection.';
          }
        }
      }
    };

    const renderNow = (): SimSnapshot => {
      const snap = sim.readState(getAspect());
      renderer.render(sim.sceneView(), snap.elapsedSec);
      updateHud(snap);
      return snap;
    };

    const renderNonBlocking = (): void => {
      if (frameInFlight) return;
      frameInFlight = true;
      renderNow();
      renderer.flush().finally(() => {
        frameInFlight = false;
      });
    };

    // Attach transparent native <label for="ios-haptic-switch"> overlays onto primary buttons on touch/iOS
    if (isTouchDevice()) {
      const hapticButtons = [
        modeSeasonalBtn,
        modeJourneyBtn,
        modeDailyBtn,
        modeDailyLibraryBtn,
        modeRandomBtn,
        modeCustomBtn,
        menuGalleryBtn,
        startRandomBtn,
        startCustomBtn,
        undoBtn,
        hintBtn,
        resetBtn,
        nextLevelBtn,
        replayLevelBtn,
        trayUndoBtn,
        trayRestartBtn,
      ];
      for (const btn of hapticButtons) {
        if (!btn) continue;
        btn.classList.add('has-haptic-overlay');
        const overlay = document.createElement('label');
        overlay.className = 'btn-haptic-overlay';
        overlay.htmlFor = 'ios-haptic-switch';
        overlay.setAttribute('aria-hidden', 'true');
        btn.append(overlay);
      }
    }

    // Boot into First-Load 3D Unravel Intro for brand-new players, or Start Menu for returning players!
    if (!gallery.isOnboardingCompleted()) {
      startFirstLoadIntro();
    } else {
      const initialCampaign = sheets.getCampaignById(sheets.getActiveGalleryChapter());
      const initialFrontierId = gallery.getCampaignFrontierLevel(initialCampaign.levelIds);
      loadCatalogLevelById(initialFrontierId);
      setScreen('menu');
    }

    sheets.refreshAll();
    updateAudioUi();
    updateInstallUi();
    updateSolarUi(getEffectiveHours());

    // Direct-tap board handler
    const handleBoardPointerDown = (e: PointerEvent): void => {
      if (screenMode !== 'playing' || sheets.isAnySheetOpen()) return;
      const now = performance.now();
      if (now - lastBoardTapTs < 35) return;
      lastBoardTapTs = now;
      lastUserTapAt = now;
      soundscape.unlock();
      if (coach.hasActiveSpecialTip()) {
        coach.dismiss();
      }
      const rect = canvas.getBoundingClientRect();
      const u = (e.clientX - rect.left) / Math.max(1, rect.width);
      const v = (e.clientY - rect.top) / Math.max(1, rect.height);
      const hit = unprojectScreenToPlane(u, v, getAspect(), 0.14);
      if (hit) {
        sim.tapWorld(hit.wx, hit.wz);
        updateHud(sim.readState(getAspect()));
        wakeRenderer();
      }
    };
    canvasHapticLayer?.addEventListener('pointerdown', handleBoardPointerDown);
    canvas.addEventListener('pointerdown', handleBoardPointerDown);

    // Intro, Tooltip, Update Banner, Settings & Menu wiring
    applyUpdateBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      if (applyUpdateBtn) {
        applyUpdateBtn.disabled = true;
        applyUpdateBtn.textContent = 'Updating…';
      }
      void updateMgr.applyUpdate();
    });
    dismissUpdateBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      updateBannerDismissed = true;
      syncUpdateBanner();
    });
    introSkipBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      finishIntroIntoTutorial(true);
    });
    tooltipDismissBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      coach.dismiss();
    });
    settingsInstallBtn?.addEventListener('click', () => void openInstallGuide());
    closeInstallBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      sheets.closeAll();
      syncUpdateBanner();
      wakeRenderer();
    });
    replayTutorialBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      gallery.resetOnboardingForReplay();
      startFirstLoadIntro();
    });

    modeSeasonalBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      openEventsSheet();
    });
    settingsEventsBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      openEventsSheet();
    });
    modeJourneyBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      prepareRunStart(false);
      const selCh = sheets.getCampaignById(gallery.getSelectedCampaign());
      loadCatalogLevelById(gallery.getCampaignFrontierLevel(selCh.levelIds));
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
    });
    modeDailyBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      prepareRunStart(false);
      sim.loadDaily(getTodayDateKey().keyNum);
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
    });
    modeDailyLibraryBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      sheets.renderDailyLibraryUi();
      sheets.closeAll();
      sheets.dailyLibrarySheet?.classList.remove('hidden');
      syncUpdateBanner();
    });
    modeRandomBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      sheets.renderRandomStudioUi();
      sheets.closeAll();
      sheets.randomSheet?.classList.remove('hidden');
      syncUpdateBanner();
    });
    modeCustomBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      sheets.renderCustomBuilderUi();
      sheets.closeAll();
      sheets.customSheet?.classList.remove('hidden');
      syncUpdateBanner();
    });
    menuGalleryBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      sheets.closeAll();
      sheets.gallerySheet?.classList.remove('hidden');
      sheets.renderGalleryUi();
      sheets.scrollGalleryToFrontier();
      syncUpdateBanner();
    });

    for (const btn of [
      closeGalleryBtn,
      closeEventsBtn,
      closeDailyLibraryBtn,
      closeRandomBtn,
      closeCustomBtn,
      closeSettingsBtn,
    ]) {
      btn?.addEventListener('click', () => {
        sheets.closeAll();
        syncSeasonalAudioMode();
        syncUpdateBanner();
        wakeRenderer();
      });
    }

    dailyLibRanksBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const today = getTodayDateKey();
      const dailyTheme = getDailyThemeForDateKey(today.keyNum);
      const todayRec = gallery.getDailyHistory().find((d) => d.dateKey === today.keyNum) ?? null;
      leaderboardSheet.open({
        meta: buildDailyBoardMeta(
          today.keyNum,
          today.label,
          dailyTheme.id,
          dailyTheme.name,
          todayRec?.pearls ?? 32,
          todayRec?.grid ?? '6×6',
        ),
        userRun: todayRec
          ? { score: todayRec.bestScore, stars: todayRec.bestStars, maxStreak: todayRec.bestMaxStreak }
          : null,
        onPlayLevel: () => {
          prepareRunStart(false);
          sim.loadDaily(today.keyNum);
          sheets.closeAll();
          setScreen('playing');
          updateHud(sim.readState(getAspect()));
          wakeRenderer();
        },
      });
    });

    completeRankEls.expandBtn?.addEventListener('click', () => {
      if (!lastCompleteLeaderboardReq) return;
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      leaderboardSheet.open({
        meta: lastCompleteLeaderboardReq.meta,
        userRun: lastCompleteLeaderboardReq.userRun,
      });
    });

    dailyLibPlayTodayBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      prepareRunStart(false);
      sim.loadDaily(getTodayDateKey().keyNum);
      sheets.closeAll();
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    });

    seedForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const parsedSeed = parseSeedInput(customSeedInput?.value ?? '');
      if (customSeedInput) customSeedInput.value = String(parsedSeed);
      prepareRunStart(false);
      sim.loadMandala(parsedSeed, gallery.getSeedDifficulty(), gallery.getRandomStylePref());
      sheets.closeAll();
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    });

    startRandomBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      prepareRunStart(false);
      sim.loadMandala(gallery.nextMandalaSeed(), gallery.getSeedDifficulty(), gallery.getRandomStylePref());
      sheets.closeAll();
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    });

    startCustomBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      launchCustomFromPrefs();
    });

    menuSettingsIconBtn?.addEventListener('click', openSettings);
    settingsBtn?.addEventListener('click', openSettings);

    homeBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      coach.setTutorialActive(false);
      sheets.closeAll();
      sheets.renderGalleryUi();
      setScreen('menu');
    });
    completeMenuBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      coach.setTutorialActive(false);
      sheets.closeAll();
      setScreen('menu');
    });

    // Settings Lighting & Audio controls
    solarAutoBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const nextMode = settings.timeMode === 'auto' ? 'manual' : 'auto';
      settings = gallery.updateSettings({ timeMode: nextMode, manualHour: getEffectiveHours() });
      syncClock();
      wakeRenderer();
    });
    solarSlider?.addEventListener('input', () => {
      const h = parseFloat(solarSlider.value);
      if (!Number.isFinite(h)) return;
      settings = gallery.updateSettings({ timeMode: 'manual', manualHour: h });
      syncClock();
      wakeRenderer();
    });
    document.querySelectorAll<HTMLButtonElement>('[data-solar-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        soundscape.unlock();
        soundscape.playUiTap(settings.hapticsEnabled);
        const h = parseFloat(btn.dataset.solarPreset ?? '12.5');
        settings = gallery.updateSettings({ timeMode: 'manual', manualHour: h });
        syncClock();
        wakeRenderer();
      });
    });
    settingsSoundBtn?.addEventListener('click', () => {
      soundscape.toggleMute();
      updateAudioUi();
    });
    settingsHapticsBtn?.addEventListener('click', () => {
      soundscape.unlock();
      settings = gallery.updateSettings({ hapticsEnabled: !settings.hapticsEnabled });
      soundscape.playUiTap(settings.hapticsEnabled);
      updateAudioUi();
    });

    // Gameplay controls
    const handleUndo = () => {
      soundscape.unlock();
      lastUserTapAt = performance.now();
      sim.undo();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };
    const handleReset = () => {
      soundscape.unlock();
      lastUserTapAt = performance.now();
      recordedCompleteKey = '';
      displayedScore = 0;
      lastPoppedScore = 0;
      sim.reset();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };
    const handleHint = () => {
      soundscape.unlock();
      lastUserTapAt = performance.now();
      soundscape.playUiTap(settings.hapticsEnabled);
      sim.hint();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };
    const handleNextPattern = () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const snap = sim.readState(getAspect());
      if (snap.mode === 'event' && activeEventContext) {
        const ev = sheets.findSeasonalEvent(activeEventContext.eventId);
        if (ev && activeEventContext.day < ev.levels.length && isEventDayUnlocked(ev, activeEventContext.day + 1)) {
          launchEventLevel(activeEventContext.eventId, activeEventContext.day + 1);
          return;
        }
        completeModal?.classList.add('hidden');
        openEventsSheet();
        return;
      }
      prepareRunStart(false);
      if (snap.mode === 'curated') {
        const curCh = sheets.getCampaignById(snap.chapterIndex);
        const pos = curCh.levelIds.indexOf(snap.levelIndex);
        if (pos >= 0 && pos + 1 < curCh.levelIds.length) {
          loadCatalogLevelById(curCh.levelIds[pos + 1]);
        } else {
          const nextCh = levelsCatalog.chapters[(curCh.id + 1) % levelsCatalog.chapters.length] ?? curCh;
          loadCatalogLevelById(gallery.getCampaignFrontierLevel(nextCh.levelIds));
        }
      } else if (snap.mode === 'custom') {
        launchCustomFromPrefs();
        return;
      } else {
        sim.loadMandala(gallery.nextMandalaSeed(), gallery.getSeedDifficulty(), gallery.getRandomStylePref());
      }
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    };

    patternBtn?.addEventListener('click', () => {
      soundscape.unlock();
      const cur = sim.readState(getAspect());
      if (cur.mode === 'event') {
        const isEvOpen = sheets.eventsSheet && !sheets.eventsSheet.classList.contains('hidden');
        sheets.closeAll();
        if (!isEvOpen) {
          openEventsSheet();
        } else {
          syncSeasonalAudioMode();
        }
        return;
      }
      if (cur.mode === 'curated') sheets.setActiveGalleryChapter(cur.chapterIndex);
      const isOpen = sheets.gallerySheet && !sheets.gallerySheet.classList.contains('hidden');
      sheets.closeAll();
      if (!isOpen) {
        sheets.gallerySheet?.classList.remove('hidden');
        sheets.renderGalleryUi();
        sheets.scrollGalleryToFrontier();
      }
      syncSeasonalAudioMode();
    });

    audioBtn?.addEventListener('click', () => {
      soundscape.toggleMute();
      updateAudioUi();
    });
    undoBtn?.addEventListener('click', handleUndo);
    trayUndoBtn?.addEventListener('click', handleUndo);
    resetBtn?.addEventListener('click', handleReset);
    trayRestartBtn?.addEventListener('click', handleReset);
    replayLevelBtn?.addEventListener('click', handleReset);
    hintBtn?.addEventListener('click', handleHint);
    nextLevelBtn?.addEventListener('click', handleNextPattern);

    // Settings: Player Name & Cross-Device Sync Code (Safari-native, zero email redirect!)
    const resetSafariViewportScroll = (): void => {
      window.scrollTo(0, 0);
    };
    settingsNameInput?.addEventListener('blur', resetSafariViewportScroll);
    syncCodeInput?.addEventListener('blur', resetSafariViewportScroll);
    customSeedInput?.addEventListener('blur', resetSafariViewportScroll);

    settingsNameForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const clean = gallery.setPlayerName(settingsNameInput?.value ?? '');
      void leaderboard.syncDisplayName(clean);
      updateSyncUi();
      leaderboardSheet.rerender();
      refreshCompleteSpotlight();
      sheets.refreshAll();
      setSyncFeedback(`Saved name as "${clean}".`, false);
    });

    let lastFullSyncAt = 0;
    const syncServerClockAndRefresh = async (): Promise<void> => {
      const ts = await leaderboard.syncServerClock();
      if (ts !== null) {
        sheets.refreshAll();
      }
    };
    const syncLeaderboardBackground = async (force = false): Promise<{
      ok: boolean;
      added: number;
      upgraded: number;
      totalCloud: number;
    }> => {
      if (leaderboard.getMode() !== 'cloudflare') {
        return { ok: false, added: 0, upgraded: 0, totalCloud: 0 };
      }
      const now = Date.now();
      if (!force && now - lastFullSyncAt < 20_000) {
        return { ok: true, added: 0, upgraded: 0, totalCloud: 0 };
      }
      lastFullSyncAt = now;

      const localScores: LocalScoreMergeItem[] = gallery.exportSyncableScores();
      const res = await leaderboard.syncAllScores(localScores, {
        bypassCircuit: force,
        displayName: gallery.getPlayerName(),
      });
      if (!res.ok) {
        updateSyncUi();
        return { ok: false, added: 0, upgraded: 0, totalCloud: 0 };
      }

      if (res.displayName && res.displayName !== 'You' && gallery.getPlayerName() === 'You') {
        gallery.setPlayerName(res.displayName);
      }
      const merged = gallery.mergeCloudScores(res.remoteScores);
      sheets.refreshAll();
      refreshCompleteSpotlight();
      updateSyncUi();
      return {
        ok: true,
        added: merged.addedCurated + merged.addedDaily + merged.addedEvent,
        upgraded: merged.upgradedCurated + merged.upgradedDaily + merged.upgradedEvent,
        totalCloud: res.remoteScores.length,
      };
    };

    syncNowBtn?.addEventListener('click', async () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      if (syncNowBtn) syncNowBtn.disabled = true;
      setSyncFeedback('Syncing scores across devices…', false);
      leaderboard.resetCircuitBreaker();
      const res = await syncLeaderboardBackground(true);
      if (syncNowBtn) syncNowBtn.disabled = false;
      if (res.ok) {
        const parts: string[] = [];
        if (res.added > 0) parts.push(`${res.added} added from cloud`);
        if (res.upgraded > 0) parts.push(`${res.upgraded} higher score${res.upgraded === 1 ? '' : 's'} merged`);
        const suffix = parts.length > 0 ? ` (${parts.join(', ')})` : '';
        setSyncFeedback(
          `Synced! ${res.totalCloud} level${res.totalCloud === 1 ? '' : 's'} up to date${suffix}.`,
          false,
        );
      } else {
        setSyncFeedback('Offline or server unreachable — scores stay saved on this device.', true);
      }
      updateSyncUi();
    });

    syncGenCodeBtn?.addEventListener('click', async () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      if (syncGenCodeBtn) syncGenCodeBtn.disabled = true;
      setSyncFeedback('Syncing your scores & generating 15-minute code…', false);
      leaderboard.resetCircuitBreaker();
      // Ensure this device's full progress is uploaded before the other device links!
      await syncLeaderboardBackground(true);
      const res = await leaderboard.generateSyncCode();
      if (syncGenCodeBtn) syncGenCodeBtn.disabled = false;
      if (res && syncCodeBox && syncCodeValue) {
        syncCodeValue.textContent = res.code;
        syncCodeBox.classList.remove('hidden');
        setSyncFeedback('Enter this code on your other device within 15 minutes.', false);
      } else {
        setSyncFeedback('Offline or server unreachable — try again when connected.', true);
      }
      updateSyncUi();
    });

    syncCopyCodeBtn?.addEventListener('click', async () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const code = syncCodeValue?.textContent?.trim() ?? '';
      if (!code) return;
      try {
        await navigator.clipboard?.writeText(code);
        setSyncFeedback(`Copied ${code} to clipboard!`, false);
      } catch {
        setSyncFeedback(`Code: ${code} (copy manually).`, false);
      }
    });

    syncLinkForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const rawCode = syncCodeInput?.value.trim() ?? '';
      if (!rawCode) {
        setSyncFeedback('Enter a sync code from your other device.', true);
        return;
      }
      setSyncFeedback('Linking device & merging highest scores + levels…', false);
      const localScores: LocalScoreMergeItem[] = gallery.exportSyncableScores();
      const res = await leaderboard.linkWithSyncCode(rawCode, localScores);
      if (res.ok) {
        if (res.displayName) {
          gallery.setPlayerName(res.displayName);
        }
        const merged = gallery.mergeCloudScores(res.remoteScores ?? []);
        if (syncCodeInput) syncCodeInput.value = '';
        syncCodeBox?.classList.add('hidden');
        const added = merged.addedCurated + merged.addedDaily + merged.addedEvent;
        const upgraded = merged.upgradedCurated + merged.upgradedDaily + merged.upgradedEvent;
        const extras: string[] = [];
        if (added > 0) extras.push(`+${added} level${added === 1 ? '' : 's'} added`);
        if (upgraded > 0) extras.push(`${upgraded} higher score${upgraded === 1 ? '' : 's'}`);
        const detail = extras.length > 0 ? ` (${extras.join(', ')})` : '';
        setSyncFeedback(
          `Linked! Playing as ${res.displayName ?? gallery.getPlayerName()} across ${res.linkedDevices ?? 2} devices${detail}.`,
          false,
        );
        sheets.refreshAll();
        refreshCompleteSpotlight();
      } else {
        setSyncFeedback(res.error ?? 'Could not link device.', true);
      }
      updateSyncUi();
    });

    syncUnlinkBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      leaderboard.unlinkDevice();
      syncCodeBox?.classList.add('hidden');
      setSyncFeedback('Device unlinked. Future scores will use a fresh profile.', false);
      updateSyncUi();
      sheets.refreshAll();
    });

    // Settings: In-Game Bug Report & Feedback (D1 -> Daily GitHub Issues Sync)
    let activeFeedbackCategory: FeedbackCategory = 'bug';
    const setFeedbackStatus = (msg: string | null, isError = false): void => {
      if (!feedbackStatusMsg) return;
      if (!msg) {
        feedbackStatusMsg.classList.add('hidden');
        feedbackStatusMsg.textContent = '';
        return;
      }
      feedbackStatusMsg.textContent = msg;
      feedbackStatusMsg.classList.remove('hidden');
      feedbackStatusMsg.classList.toggle('is-error', isError);
    };
    const updateFeedbackCharCount = (): void => {
      if (!feedbackCharCountEl || !feedbackMessageInput) return;
      feedbackCharCountEl.textContent = `${feedbackMessageInput.value.length} / 1000`;
    };
    for (const btn of feedbackCatBtns) {
      btn.addEventListener('click', () => {
        soundscape.unlock();
        soundscape.playUiTap(settings.hapticsEnabled);
        const raw = btn.dataset.feedbackCategory;
        activeFeedbackCategory = raw === 'idea' || raw === 'feedback' ? raw : 'bug';
        for (const b of feedbackCatBtns) {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
      });
    }
    feedbackMessageInput?.addEventListener('input', updateFeedbackCharCount);
    feedbackMessageInput?.addEventListener('blur', resetSafariViewportScroll);
    feedbackForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const message = (feedbackMessageInput?.value ?? '').trim();
      if (message.length < 5) {
        setFeedbackStatus('Please write at least 5 characters before sending.', true);
        return;
      }
      if (leaderboard.getMode() !== 'cloudflare') {
        setFeedbackStatus('Feedback requires live server mode (unavailable in local preview).', true);
        return;
      }

      if (feedbackSubmitBtn) feedbackSubmitBtn.disabled = true;
      setFeedbackStatus('Sending report…', false);

      const snapNow = sim.readState(getAspect());
      const includeDiag = Boolean(feedbackDiagCheckbox?.checked ?? true);
      const appVer = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';
      const levelKey =
        snapNow.mode === 'curated'
          ? `curated:${snapNow.levelIndex}`
          : snapNow.mode === 'daily'
            ? `daily:${snapNow.seed}`
            : snapNow.mode === 'event'
              ? `event:${activeEventContext?.eventId ?? 'christmas'}-${activeEventContext?.editionYear ?? getEventEditionYear()}:${activeEventContext?.day ?? 1}`
              : snapNow.mode;

      const res = await leaderboard.submitFeedback({
        category: activeFeedbackCategory,
        message,
        displayName: gallery.getPlayerName(),
        appVersion: appVer,
        screen: screenMode,
        levelKey,
        diagnostics: includeDiag
          ? {
              appVersion: appVer,
              standalone: isStandalonePwa(),
              mode: snapNow.mode,
              levelName: snapNow.levelName,
              theme: snapNow.themeIndex,
              viewport: `${window.innerWidth}x${window.innerHeight}`,
              dpr: Number((window.devicePixelRatio || 1).toFixed(2)),
              online: typeof navigator !== 'undefined' ? navigator.onLine : true,
            }
          : {},
      });

      if (feedbackSubmitBtn) feedbackSubmitBtn.disabled = false;

      if (res.ok) {
        if (feedbackMessageInput) feedbackMessageInput.value = '';
        updateFeedbackCharCount();
        setFeedbackStatus('Thanks! Your report was saved and will sync to our issue tracker.', false);
      } else if (res.error === 'rate_limited') {
        setFeedbackStatus('Please wait 60 seconds before sending another report.', true);
      } else if (res.error === 'daily_limit_reached') {
        setFeedbackStatus('Daily report limit reached — please try again tomorrow.', true);
      } else if (res.error === 'offline') {
        setFeedbackStatus('Offline or server unreachable — please try again when connected.', true);
      } else {
        setFeedbackStatus('Could not send report right now. Please try again later.', true);
      }
    });

    // Cross-platform Desktop / iPad keyboard shortcut: Escape closes the topmost open sheet cleanly!
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (leaderboardSheet.isOpen()) {
        leaderboardSheet.close();
        return;
      }
      if (sheets.isAnySheetOpen()) {
        sheets.closeAll();
        syncSeasonalAudioMode();
        syncUpdateBanner();
        wakeRenderer();
      }
    });

    window.addEventListener('online', () => {
      leaderboard.resetCircuitBreaker();
      void syncServerClockAndRefresh();
      void syncLeaderboardBackground(true);
      updateSyncUi();
    });
    window.addEventListener('offline', () => {
      updateSyncUi();
    });

    // Global capture-phase gesture unlock for iOS Safari Web Audio
    const handleGlobalAudioUnlock = (): void => {
      soundscape.unlock();
    };
    window.addEventListener('pointerdown', handleGlobalAudioUnlock, { capture: true, passive: true });
    window.addEventListener('touchend', handleGlobalAudioUnlock, { capture: true, passive: true });

    const handleViewportResize = (): void => {
      renderer.resize();
      wakeRenderer();
      renderNonBlocking();
    };

    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      soundscape.setVisibilityHidden(hidden);
      if (!hidden) {
        handleViewportResize();
        void syncServerClockAndRefresh();
        void syncLeaderboardBackground(false);
        if (screenMode === 'menu' || lastKnownPhase === 'complete') {
          void updateMgr.checkForUpdate();
        }
      }
    });
    window.addEventListener('pageshow', () => {
      soundscape.handleForegroundResume();
      handleViewportResize();
      void syncServerClockAndRefresh();
      void syncLeaderboardBackground(false);
      if (screenMode === 'menu' || lastKnownPhase === 'complete') {
        void updateMgr.checkForUpdate();
      }
    });
    window.addEventListener('focus', () => soundscape.handleForegroundResume());
    window.addEventListener('resize', handleViewportResize);
    window.addEventListener('orientationchange', handleViewportResize);
    window.visualViewport?.addEventListener('resize', handleViewportResize);
    // Guard against iOS standalone PWA viewport settling 100-250ms after cold start or reload!
    window.setTimeout(handleViewportResize, 220);

    // Deterministic AI Playtest & E2E Bridge (Spec 02)
    installGameTestBridge({
      readyPromise,
      fixedDt: FIXED_DT,
      sim,
      renderer,
      soundscape,
      gallery,
      sheets,
      coach,
      updateMgr,
      loadedConfig,
      levelsCatalog,
      getIsReady: () => isReady,
      getScreenMode: () => screenMode,
      getSettings: () => settings,
      setSettings: (next) => {
        settings = next;
      },
      getAspect,
      getFrameInFlight: () => frameInFlight,
      setFrameInFlight: (inFlight) => {
        frameInFlight = inFlight;
      },
      setNeedsImmediateRender: (needs) => {
        needsImmediateRender = needs;
      },
      setDisplayedScore: (score) => {
        displayedScore = score;
      },
      markUserInteraction: () => {
        lastUserTapAt = performance.now();
      },
      clearRunTracking: () => {
        recordedCompleteKey = '';
        lastCompleteLeaderboardReq = null;
        lastCompleteLiveSnapshot = null;
        lastRenderedCompleteRankKey = '';
        displayedScore = 0;
        lastPoppedScore = 0;
      },
      prepareRunStart,
      loadCatalogLevelById,
      launchEventLevel,
      getActiveEventContext: () => activeEventContext,
      openEventsSheet,
      refreshAfterCalendarOverride: () => {
        sheets.refreshAll();
        syncSeasonalAudioMode();
      },
      syncClock,
      updateHud,
      wakeRenderer,
      setScreen,
      startFirstLoadIntro,
      finishIntroIntoTutorial,
      openSettings,
      openLevelLeaderboard: (levelId?: number) => {
        if (typeof levelId === 'number') {
          const lvl = sheets.findCatalogLevel(levelId);
          const ch = sheets.getCampaignById(lvl.chapter);
          const posInCamp = Math.max(0, ch.levelIds.indexOf(lvl.id));
          const done = gallery.getSnapshot().completedCurated[lvl.id];
          leaderboardSheet.open({
            meta: buildCuratedBoardMeta(lvl, ch.name, posInCamp, getLevelTierLabel(lvl)),
            userRun: done
              ? { score: done.bestScore, stars: done.bestStars, maxStreak: done.bestMaxStreak }
              : null,
            onPlayLevel: () => {
              prepareRunStart(false);
              loadCatalogLevelById(lvl.id);
              sheets.closeAll();
              setScreen('playing');
              updateHud(sim.readState(getAspect()));
              wakeRenderer();
            },
          });
          return;
        }
        if (lastCompleteLeaderboardReq) {
          leaderboardSheet.open({
            meta: lastCompleteLeaderboardReq.meta,
            userRun: lastCompleteLeaderboardReq.userRun,
          });
          return;
        }
        const snap = sim.readState(getAspect());
        const lvl = sheets.findCatalogLevel(snap.levelIndex);
        const ch = sheets.getCampaignById(lvl.chapter);
        const posInCamp = Math.max(0, ch.levelIds.indexOf(lvl.id));
        const done = gallery.getSnapshot().completedCurated[lvl.id];
        leaderboardSheet.open({
          meta: buildCuratedBoardMeta(lvl, ch.name, posInCamp, getLevelTierLabel(lvl)),
          userRun: done
            ? { score: done.bestScore, stars: done.bestStars, maxStreak: done.bestMaxStreak }
            : null,
        });
      },
      setPlayerName: (name: string) => {
        const clean = gallery.setPlayerName(name);
        void leaderboard.syncDisplayName(clean);
        updateSyncUi();
        leaderboardSheet.rerender();
        refreshCompleteSpotlight();
        sheets.refreshAll();
        return clean;
      },
      getLeaderboardStatus: () => leaderboard.getConnectionState(),
      syncUpdateBanner,
    });

    // Initial solar sync + first raytraced frame
    syncClock();
    sim.step(FIXED_DT);
    const firstSnap = renderNow();
    fx.syncBaseline(firstSnap);
    needsImmediateRender = false;
    await renderer.flush();
    isReady = true;
    resolveReady();
    // Kick off non-blocking Cloudflare clock + bi-directional score sync on boot
    void syncServerClockAndRefresh();
    void syncLeaderboardBackground(true);

    // True 0-FPS Event-Driven Battery-Saving Frame Loop
    let lastTs = performance.now();
    let accumulator = 0;
    const frame = (now: number) => {
      if (document.visibilityState === 'hidden' || sheets.isAnySheetOpen()) {
        lastTs = now;
        renderer.setIdleThrottled(true);
        requestAnimationFrame(frame);
        return;
      }

      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      if (now - lastSolarSyncAt >= SOLAR_SYNC_INTERVAL_MS) {
        syncClock();
        if (settings.timeMode === 'auto') {
          needsImmediateRender = true;
        }
      }

      const liveScore = sim.score();
      if (displayedScore !== liveScore) {
        const rushNow = sim.isFinalColorMode();
        const diff = liveScore - displayedScore;
        displayedScore =
          Math.abs(diff) <= (rushNow ? 75 : 35) || liveScore < displayedScore
            ? liveScore
            : displayedScore + Math.ceil(diff * (rushNow ? 0.65 : 0.35));
        if (scoreEl) scoreEl.textContent = displayedScore.toLocaleString();
      }

      const activeMotion = sim.isAnimating() || needsImmediateRender;
      if (activeMotion) {
        renderer.setIdleThrottled(false);
        accumulator += dt;
        while (accumulator >= FIXED_DT) {
          sim.step(FIXED_DT);
          accumulator -= FIXED_DT;
        }
        if (!frameInFlight) {
          renderNonBlocking();
          needsImmediateRender = false;
        }
      } else {
        accumulator = 0;
        renderer.setIdleThrottled(true);
      }

      requestAnimationFrame(frame);
    };

    // Live-configurable periodic zero-spoiler active-color pearl wiggle (never wiggles Rainbow or Hidden!)
    window.setInterval(() => {
      if (!isReady || screenMode !== 'playing' || document.visibilityState !== 'visible') return;
      if (sim.isFinalColorMode() || sim.isIntroActive()) return;
      if (performance.now() - lastUserTapAt < gameConfig.jiggle.quietHandMs) return;
      if (sheets.isAnySheetOpen() || sim.phase() !== 0 || sim.isAnimating()) return;
      if (sim.triggerActiveWiggle() >= 0) {
        wakeRenderer();
      }
    }, gameConfig.jiggle.intervalMs);

    requestAnimationFrame(frame);
  } catch (err) {
    console.error('[boot] failed:', err);
    if (fallbackBanner) fallbackBanner.classList.remove('hidden');
    if (fallbackMessage) {
      fallbackMessage.textContent =
        err instanceof Error ? err.message : 'Unable to initialize WebGPU raytracer.';
    }
    rejectReady(err);
  }
}

void bootstrap();
