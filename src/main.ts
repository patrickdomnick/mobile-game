import './style.css';
import { ProceduralSoundscape } from './audio/soundscape';
import { unprojectScreenToPlane } from './camera';
import { loadGameConfig, type GameConfig } from './config';
import { getCheapestLockedPrice } from './cosmetics';
import { configureErrorReporter, installGlobalErrorHandlers, reportClientError } from './errorReporter';
import {
  getEventEditionYear,
  getSeasonalEventTierLabel,
  getTrustedNow,
  isEventDayUnlocked,
} from './events';
import { EmbroideryGalleryStore, formatDateKeyLabel, getTodayDateKey } from './gallery';
import {
  applyDomTranslations,
  formatNumber,
  getActiveLocale,
  setLanguagePref,
  t,
  type LanguagePref,
} from './i18n';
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
import { generateRandomPlayerName, isLegacyPlaceholderName } from './playerName';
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
import { BoutiqueSheetController } from './ui/boutiqueSheet';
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
import { computeNextStarGap } from './leaderboard';

const FIXED_DT = 1 / 60;
const SOLAR_SYNC_INTERVAL_MS = 15_000;
const SCENE_BUFFER_BYTES = 1320 * 4;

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
  if (h >= 5.5 && h < 8.5) return { icon: '🌅', name: t('settings.phaseDawn') };
  if (h >= 8.5 && h < 11.5) return { icon: '☀', name: t('settings.phaseMorning') };
  if (h >= 11.5 && h < 16.5) return { icon: '☀', name: t('settings.phaseNoon') };
  if (h >= 16.5 && h < 19.75) return { icon: '🌇', name: t('settings.phaseGolden') };
  if (h >= 19.75 && h < 21.5) return { icon: '🌆', name: t('settings.phaseTwilight') };
  return { icon: '☾', name: t('settings.phaseNight') };
}

async function bootstrap(): Promise<void> {
  // Error telemetry first, so even boot failures (WebGPU/WASM init) reach the Worker once config.json loads.
  installGlobalErrorHandlers(typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '');
  const configPromise = loadGameConfig('./config.json');
  void configPromise.then(({ config }) =>
    configureErrorReporter({
      apiBaseUrl: config.leaderboard.mode === 'cloudflare' ? config.leaderboard.apiBaseUrl : '',
      getScreen: () => document.getElementById('app')?.dataset.screen ?? 'boot',
    }),
  );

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
  const menuProfileBtn = document.getElementById('btn-menu-profile');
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
  const languageReadoutEl = document.getElementById('settings-language-readout');
  const langPrefBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-lang-pref]'));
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
  const trayFullNudge = document.getElementById('tray-full-nudge');
  const completeAdmireHint = document.getElementById('complete-admire-hint');

  const completeModal = document.getElementById('overlay-complete');
  const completeEyebrowEl = document.getElementById('complete-eyebrow');
  const completeStarsEl = document.getElementById('complete-stars');
  const completeStarsEarnedEl = document.getElementById('complete-stars-earned');
  const completeStarGapEl = document.getElementById('complete-star-gap');

/** Prefers the exact star thresholds of the board that was actually played (includes live tuning) on a board meta. */
function withSimStarTargets<T extends { star2Threshold?: number; star3Threshold?: number }>(
  meta: T,
  star2Threshold: number,
  star3Threshold: number,
): T {
  return star2Threshold > 0 && star3Threshold > star2Threshold ? { ...meta, star2Threshold, star3Threshold } : meta;
}
  const completeTitleEl = document.getElementById('complete-title');
  const completeScoreEl = document.getElementById('complete-score');
  const completeStreakEl = document.getElementById('complete-streak');
  const completeCleanEl = document.getElementById('complete-clean');
  const completeDeltaPillEl = document.getElementById('complete-delta-pill');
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
  const completeNameCard = document.getElementById('complete-name-card');
  const completeNameForm = document.getElementById('complete-name-form') as HTMLFormElement | null;
  const completeNameInput = document.getElementById('input-complete-player-name') as HTMLInputElement | null;
  const completeNameRerollBtn = document.getElementById('btn-complete-name-reroll') as HTMLButtonElement | null;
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
      configPromise,
    ]);
    const gameConfig = loadedConfig.config;
    const soundscape = new ProceduralSoundscape();
    const gallery = new EmbroideryGalleryStore();
    let settings = gallery.getSettings();
    setLanguagePref(settings.language);
    applyDomTranslations();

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

    // Assigned once the frame loop exists; restarts the parked rAF loop (see "Frame loop" below).
    let resumeFrameLoop: () => void = () => {};
    const wakeRenderer = (): void => {
      needsImmediateRender = true;
      renderer.setIdleThrottled(false);
      resumeFrameLoop();
    };
    renderer.setOnDeviceRecovered(wakeRenderer);

    let runStartedAt = performance.now();
    const COMPLETE_ADMIRE_MS = 1600;
    let completeAdmireStartedAt: number | null = null;
    let completeAdmireDone = false;
    let completeAdmireTimer = 0;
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
      lastCompleteOutcome = null;
      lastCompleteLiveSnapshot = null;
      lastCompleteSubmitGen++;
      lastRenderedCompleteRankKey = '';
      lastPopulatedNameKey = '';
      displayedScore = 0;
      lastPoppedScore = 0;
      syncSeasonalAudioMode();
    };

    const getAvatarProfile = () => {
      const loadout = gallery.getAvatarLoadout();
      return {
        avatarColor: gallery.getAvatarColor(),
        avatarSkin: loadout.skin,
        avatarFrame: loadout.frame,
        avatarEmblem: loadout.emblem,
        ownedCosmetics: gallery.getOwnedCosmetics(),
      };
    };
    const leaderboard = createLeaderboardProvider(
      gameConfig.leaderboard,
      () => gallery.getPlayerName(),
      getAvatarProfile,
    );
    let lastCompleteLeaderboardReq: { meta: LeaderboardBoardMeta; userRun: LeaderboardUserRun } | null = null;
    let lastCompleteOutcome: {
      runScore: number;
      previousBestScore: number | null;
      isNewBest: boolean;
      starsDelta: number;
    } | null = null;
    let lastCompleteLiveSnapshot: LeaderboardSnapshot | null = null;
    let lastCompleteSubmitGen = 0;
    let lastRenderedCompleteRankKey = '';
    let lastPopulatedNameKey = '';

    const refreshCompleteSpotlight = (opts?: { syncing?: boolean; offlinePending?: boolean; replayKeptBest?: number | null }): void => {
      if (!lastCompleteLeaderboardReq) {
        renderCompleteRankSpotlight(null, completeRankEls);
        return;
      }
      const keptBest =
        opts?.replayKeptBest !== undefined
          ? opts.replayKeptBest
          : lastCompleteOutcome && !lastCompleteOutcome.isNewBest
            ? lastCompleteOutcome.previousBestScore
            : null;
      if (leaderboard.getMode() === 'cloudflare') {
        const snap =
          lastCompleteLiveSnapshot ??
          leaderboard.getCachedBoardSnapshot({
            meta: lastCompleteLeaderboardReq.meta,
            playerName: gallery.getPlayerName(),
            userRun: lastCompleteLeaderboardReq.userRun,
          });
        renderCompleteRankSpotlight(snap, completeRankEls, { ...opts, replayKeptBest: keptBest });
        return;
      }
      const lbSnap = leaderboard.getBoardSnapshot({
        meta: lastCompleteLeaderboardReq.meta,
        playerName: gallery.getPlayerName(),
        userRun: lastCompleteLeaderboardReq.userRun,
      });
      renderCompleteRankSpotlight(lbSnap, completeRankEls, { replayKeptBest: keptBest });
    };

    const syncProfileToCloud = (): void => {
      const loadout = gallery.getAvatarLoadout();
      void leaderboard.syncProfile({
        displayName: gallery.getPlayerName(),
        avatarColor: gallery.getAvatarColor(),
        avatarSkin: loadout.skin,
        avatarFrame: loadout.frame,
        avatarEmblem: loadout.emblem,
        ownedCosmetics: gallery.getOwnedCosmetics(),
      });
    };

    const boutiqueSheet = new BoutiqueSheetController(gallery, soundscape, {
      getHapticsEnabled: () => settings.hapticsEnabled,
      onProfileChanged: () => {
        syncProfileToCloud();
        refreshCompleteSpotlight();
        leaderboardSheet.rerender();
        updateSyncUi();
        sheets.refreshAll();
      },
      onVisibilityChanged: () => {
        sheets.syncGalleryTopFab();
        syncSeasonalAudioMode();
        syncUpdateBanner();
        wakeRenderer();
      },
    });

    const leaderboardSheet = new LeaderboardSheetController(leaderboard, gallery, soundscape, {
      getHapticsEnabled: () => settings.hapticsEnabled,
      onPlayerNameChanged: () => {
        refreshCompleteSpotlight();
        boutiqueSheet.refresh();
        updateSyncUi();
        sheets.refreshAll();
      },
      onOpenBoutique: () => {
        boutiqueSheet.open();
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
      const trustedNow = getTrustedNow();
      // December-only: never start a door that isn't open yet, or any door outside the season.
      if (!isEventDayUnlocked(ev, lvl.id, trustedNow)) {
        openEventsSheet();
        return;
      }
      const editionYear = getEventEditionYear(trustedNow);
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
      if (solarReadoutEl) {
        solarReadoutEl.textContent =
          settings.timeMode === 'auto'
            ? t('settings.solarAutoReadout', { time: clock, phase: phase.name })
            : t('settings.solarManualReadout', { time: clock, phase: phase.name });
      }
      if (solarAutoBtn) {
        const isAuto = settings.timeMode === 'auto';
        solarAutoBtn.classList.toggle('is-on', isAuto);
        solarAutoBtn.setAttribute('aria-pressed', isAuto ? 'true' : 'false');
        solarAutoBtn.textContent = isAuto ? t('common.auto') : getActiveLocale() === 'de' ? 'Manuell' : 'Manual';
      }
      if (solarSlider && document.activeElement !== solarSlider) {
        solarSlider.value = String(Math.round(hours * 4) / 4);
      }
    };

    const updateLanguageUi = (): void => {
      const pref = settings.language;
      const active = getActiveLocale();
      const detectedLabel = active === 'de' ? t('settings.languageDe') : t('settings.languageEn');
      if (languageReadoutEl) {
        languageReadoutEl.textContent =
          pref === 'auto' ? t('settings.languageAutoReadout', { detected: detectedLabel }) : detectedLabel;
      }
      for (const btn of langPrefBtns) {
        const isAct = btn.dataset.langPref === pref;
        btn.classList.toggle('is-active', isAct);
        btn.setAttribute('aria-checked', isAct ? 'true' : 'false');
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
        settingsSoundBtn.textContent = muted ? t('common.off') : t('common.on');
      }
      if (settingsHapticsBtn) {
        settingsHapticsBtn.classList.toggle('is-on', settings.hapticsEnabled);
        settingsHapticsBtn.setAttribute('aria-pressed', settings.hapticsEnabled ? 'true' : 'false');
        settingsHapticsBtn.textContent = settings.hapticsEnabled ? t('common.on') : t('common.off');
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
    // The Worker refuses score writes from builds older than its minimum (426). Those runs stay queued,
    // so look for the newer build right away and offer the 1-tap Update banner.
    leaderboard.setUpgradeRequiredHandler?.(() => {
      void updateMgr.checkForUpdate(true);
    });

    const updateInstallUi = (): void => {
      const standalone = isStandalonePwa();
      if (settingsInstallStatus) {
        settingsInstallStatus.textContent = standalone
          ? t('settings.installInstalled')
          : installCtrl.canTriggerNativeInstall()
            ? t('settings.installNative')
            : isIosDevice()
              ? t('settings.installIos')
              : isMacSafari()
                ? t('settings.installMac')
                : t('settings.installGeneric');
      }
      if (settingsInstallBtn) {
        if (standalone) {
          settingsInstallBtn.textContent = t('settings.installBtnInstalled');
          settingsInstallBtn.disabled = true;
          settingsInstallBtn.classList.add('is-on');
        } else {
          settingsInstallBtn.disabled = false;
          settingsInstallBtn.textContent = installCtrl.canTriggerNativeInstall()
            ? t('settings.installBtnInstall')
            : t('settings.installBtnHow');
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
          settingsSyncPill.textContent = t('settings.syncPillMock');
          settingsSyncPill.classList.add('is-mock');
        } else if (conn.status === 'online') {
          settingsSyncPill.textContent =
            conn.linkedDevices > 1 ? `${t('settings.syncPillLive')} (${conn.linkedDevices})` : t('settings.syncPillLive');
          settingsSyncPill.classList.add('is-online');
        } else {
          settingsSyncPill.textContent =
            conn.pendingOutbox > 0
              ? `${t('settings.syncPillOffline')} (${conn.pendingOutbox})`
              : t('settings.syncPillOffline');
          settingsSyncPill.classList.add('is-offline');
        }
      }
      if (settingsSyncStatus) {
        const pending = conn.pendingOutbox > 0 ? t('settings.syncPending', { count: conn.pendingOutbox }) : '';
        if (conn.mode === 'mock') {
          settingsSyncStatus.textContent = t('settings.syncStatusMock', { name: playerName });
        } else if (conn.status === 'online') {
          const plural = conn.linkedDevices === 1 ? '' : getActiveLocale() === 'de' ? 'en' : 's';
          settingsSyncStatus.textContent = t('settings.syncStatusOnline', {
            name: playerName,
            devices: conn.linkedDevices,
            plural,
          });
        } else if (conn.status === 'degraded') {
          settingsSyncStatus.textContent = t('settings.syncStatusDegraded', { name: playerName, pending });
        } else {
          settingsSyncStatus.textContent = t('settings.syncStatusOffline', { name: playerName, pending });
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
        trayFullNudge?.classList.add('hidden');
        completeModal?.classList.add('hidden');
        resetCompleteAdmire();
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
        introCaptionEl.textContent = t('intro.caption');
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
      updateLanguageUi();
      updateSolarUi(getEffectiveHours());
      updateAudioUi();
      updateInstallUi();
      updateSyncUi();
      setSyncFeedback(null);
      setFeedbackStatus(null);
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

    function resetCompleteAdmire(): void {
      if (completeAdmireTimer) window.clearTimeout(completeAdmireTimer);
      completeAdmireTimer = 0;
      completeAdmireStartedAt = null;
      completeAdmireDone = false;
      completeAdmireHint?.classList.add('hidden');
      completeRankEls.card?.classList.remove('is-expanded');
      document.getElementById('complete-rank-head')?.setAttribute('aria-expanded', 'false');
    }
    function finishCompleteAdmire(): void {
      if (completeAdmireStartedAt === null || completeAdmireDone) return;
      if (completeAdmireTimer) window.clearTimeout(completeAdmireTimer);
      completeAdmireTimer = 0;
      completeAdmireDone = true;
      updateHud(sim.readState(getAspect()));
    }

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
                : { previousBestScore: null, isNewBest: false, starsDelta: 0 }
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
                  star2Threshold: snap.star2Threshold,
                  star3Threshold: snap.star3Threshold,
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
              meta: withSimStarTargets(
                buildCuratedBoardMeta(lvl, ch.name, posInCamp, getLevelTierLabel(lvl)),
                snap.star2Threshold,
                snap.star3Threshold,
              ),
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
                meta: withSimStarTargets(
                  buildEventBoardMeta(ev, activeEventContext.editionYear, lvl, getSeasonalEventTierLabel(lvl.id, lvl)),
                  snap.star2Threshold,
                  snap.star3Threshold,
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
                snap.star2Threshold,
                snap.star3Threshold,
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
          lastCompleteOutcome = {
            runScore: snap.score,
            previousBestScore: completionRes.previousBestScore,
            isNewBest: completionRes.isNewBest,
            starsDelta: completionRes.starsDelta,
          };
          lastCompleteLiveSnapshot = null;
          lastRenderedCompleteRankKey = '';

          if (lastCompleteLeaderboardReq && leaderboard.getMode() === 'cloudflare') {
            const submitGen = ++lastCompleteSubmitGen;
            const durationMs = Math.max(3000, Math.round(performance.now() - runStartedAt));
            const submitReq = lastCompleteLeaderboardReq;
            const shouldSubmit = completionRes.isNewBest;
            const lbPromise = shouldSubmit
              ? leaderboard.submitRun(
                  {
                    meta: submitReq.meta,
                    playerName: gallery.getPlayerName(),
                    userRun: submitReq.userRun,
                  },
                  durationMs,
                )
              : leaderboard.fetchBoardSnapshot({
                  meta: submitReq.meta,
                  playerName: gallery.getPlayerName(),
                  userRun: submitReq.userRun,
                });
            void lbPromise.then((liveSnap) => {
              if (submitGen !== lastCompleteSubmitGen) return;
              if (liveSnap && liveSnap.source !== 'offline') {
                lastCompleteLiveSnapshot = liveSnap;
                refreshCompleteSpotlight({
                  replayKeptBest: shouldSubmit ? null : completionRes.previousBestScore,
                });
              } else {
                const conn = leaderboard.getConnectionState();
                refreshCompleteSpotlight({
                  offlinePending: shouldSubmit && (conn.status !== 'online' || conn.pendingOutbox > 0),
                  replayKeptBest: shouldSubmit ? null : completionRes.previousBestScore,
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
      if (scoreEl) scoreEl.textContent = formatNumber(displayedScore);
      if (multEl) {
        multEl.textContent = `×${snap.multiplier}`;
        multEl.classList.toggle('is-hot', snap.multiplier >= 2);
      }

      const pal = getThemePalette(snap.themeIndex);
      const isDone = snap.activeColors.length === 0 && snap.phase === 'complete';
      const swatchKey = isDone
        ? `DONE:${snap.themeIndex}:${getActiveLocale()}`
        : `${snap.themeIndex}|${getActiveLocale()}|R:${isRush ? 1 : 0}|${snap.activeColors.map((c, i) => `${c}:${snap.activeRemain[i]}`).join('|')}|N:${snap.nextQueuedColor}`;

      if (swatchListEl && swatchKey !== lastSwatchKey) {
        lastSwatchKey = swatchKey;
        swatchListEl.innerHTML = '';
        if (swatchCaptionEl) {
          swatchCaptionEl.textContent = isDone ? t('hud.done') : isRush ? t('hud.finish') : t('hud.stitch');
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

      // Full tray: a calm inline nudge (Undo/Restart glow in the HUD) instead of a blocking modal.
      const trayFull = screenMode === 'playing' && snap.phase === 'tray_full';
      trayFullNudge?.classList.toggle('hidden', !trayFull);
      undoBtn?.classList.toggle('is-nudge', trayFull);
      resetBtn?.classList.toggle('is-nudge', trayFull);
      if (completeModal) {
        const solved = screenMode === 'playing' && snap.phase === 'complete' && snap.flyingCount === 0;
        // Let the finished embroidery breathe before the results card covers it (tap anywhere to skip).
        if (solved && completeAdmireStartedAt === null) {
          completeAdmireStartedAt = performance.now();
          completeAdmireTimer = window.setTimeout(finishCompleteAdmire, COMPLETE_ADMIRE_MS);
        } else if (!solved && completeAdmireStartedAt !== null) {
          resetCompleteAdmire();
        }
        completeAdmireHint?.classList.toggle('hidden', !solved || completeAdmireDone);
        const showComplete = solved && completeAdmireDone;
        completeModal.classList.toggle('hidden', !showComplete);
        if (showComplete) {
          displayedScore = snap.score;
          if (scoreEl) scoreEl.textContent = formatNumber(displayedScore);
          const starsCount = Math.max(1, Math.min(3, snap.stars));
          if (completeStarsEl) {
            completeStarsEl.textContent = '★'.repeat(starsCount) + '☆'.repeat(3 - starsCount);
          }
          if (completeStarsEarnedEl) {
            const delta = lastCompleteOutcome?.starsDelta ?? 0;
            if (delta > 0) {
              const wallet = gallery.getStarWallet();
              const cheapest = getCheapestLockedPrice(gallery.getOwnedCosmetics(), getTrustedNow());
              const canBuySomething = cheapest !== null && wallet.available >= cheapest;
              completeStarsEarnedEl.textContent = canBuySomething
                ? t('complete.starsEarnedBoutique', { count: delta })
                : t('complete.starsEarned', { count: delta });
              completeStarsEarnedEl.classList.remove('hidden');
            } else {
              completeStarsEarnedEl.classList.add('hidden');
            }
          }
          if (completeStarGapEl) {
            // v4.0.0: stars are purely score-based, so the pill shows the exact points missing to the next star.
            const starGap =
              starsCount < 3
                ? computeNextStarGap(snap.score, { star2Threshold: snap.star2Threshold, star3Threshold: snap.star3Threshold })
                : null;
            if (starGap) {
              completeStarGapEl.textContent = t('complete.starGapPoints', {
                current: '★'.repeat(starGap.nextStars - 1),
                points: formatNumber(starGap.points),
                next: starGap.nextStars === 3 ? '★★★' : '★★',
              });
              completeStarGapEl.classList.remove('hidden');
            } else {
              completeStarGapEl.classList.add('hidden');
            }
          }
          if (completeTitleEl) completeTitleEl.textContent = snap.levelName;
          if (completeScoreEl) completeScoreEl.textContent = formatNumber(snap.score);
          if (completeStreakEl) completeStreakEl.textContent = `${snap.maxStreak}×`;
          const directPct =
            snap.totalPearls > 0 ? Math.min(100, Math.round((snap.directCount / snap.totalPearls) * 100)) : 100;
          if (completeCleanEl) completeCleanEl.textContent = `${directPct}%`;

          if (completeDeltaPillEl) {
            const prevBest = lastCompleteOutcome?.previousBestScore ?? null;
            if (prevBest !== null && prevBest > 0) {
              const diff = snap.score - prevBest;
              completeDeltaPillEl.classList.remove('hidden', 'is-better', 'is-worse', 'is-tied');
              if (diff > 0) {
                completeDeltaPillEl.textContent = t('complete.deltaBetter', {
                  diff: formatNumber(diff),
                  prev: formatNumber(prevBest),
                });
                completeDeltaPillEl.classList.add('is-better');
              } else if (diff < 0) {
                completeDeltaPillEl.textContent = t('complete.deltaWorse', {
                  diff: formatNumber(Math.abs(diff)),
                  prev: formatNumber(prevBest),
                });
                completeDeltaPillEl.classList.add('is-worse');
              } else {
                completeDeltaPillEl.textContent = t('complete.deltaTied', {
                  prev: formatNumber(prevBest),
                });
                completeDeltaPillEl.classList.add('is-tied');
              }
            } else {
              completeDeltaPillEl.classList.add('hidden');
            }
          }

          const needsNameConfirm = !gallery.isNameConfirmed();
          if (completeNameCard) {
            completeNameCard.classList.toggle('hidden', !needsNameConfirm);
            if (needsNameConfirm && completeNameInput && lastPopulatedNameKey !== recordedCompleteKey) {
              lastPopulatedNameKey = recordedCompleteKey;
              completeNameInput.value = gallery.getPlayerName();
            }
          }

          const isTutorialComplete = coach.isTutorialActive() && snap.mode === 'curated' && snap.levelIndex === 0;
          completeTutorialGuide?.classList.toggle('hidden', !isTutorialComplete);
          completeMenuBtn?.classList.remove('hidden');

          const rankRenderKey = `${recordedCompleteKey}:${isTutorialComplete ? 'tut' : 'std'}:${gallery.getPlayerName()}:${getActiveLocale()}`;
          if (rankRenderKey !== lastRenderedCompleteRankKey) {
            lastRenderedCompleteRankKey = rankRenderKey;
            if (isTutorialComplete || !lastCompleteLeaderboardReq) {
              renderCompleteRankSpotlight(null, completeRankEls);
            } else {
              const shouldSubmit = Boolean(lastCompleteOutcome?.isNewBest);
              const awaitingLive = leaderboard.getMode() === 'cloudflare' && !lastCompleteLiveSnapshot;
              refreshCompleteSpotlight({
                syncing: awaitingLive,
                replayKeptBest: shouldSubmit ? null : lastCompleteOutcome?.previousBestScore ?? null,
              });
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
              ? t('complete.eyebrowFirst')
              : activeEv && activeEventContext
                ? t('complete.eyebrowEvent', { name: activeEv.name.toUpperCase(), day: activeEventContext.day })
                : finishedCampaign
                  ? t('complete.eyebrowMastered', { name: curCh?.name.toUpperCase() ?? 'CAMPAIGN' })
                  : snap.mode === 'curated' && posInCamp >= 0
                    ? t('complete.eyebrowLevel', {
                        name: curCh?.shortName.toUpperCase() ?? 'CAMPAIGN',
                        num: posInCamp + 1,
                      })
                    : snap.mode === 'custom'
                      ? t('complete.eyebrowCustom')
                      : t('complete.eyebrowDefault');
          }
          if (nextLevelBtn) {
            nextLevelBtn.textContent = isTutorialComplete
              ? t('complete.nextContinueL2')
              : activeEv && activeEventContext
                ? nextEvDay
                  ? t('complete.nextDay', { day: nextEvDay })
                  : t('complete.adventCalendar')
                : nextInCampLvl
                  ? t('complete.nextGrid', { grid: nextInCampLvl.grid })
                  : nextCamp
                    ? t('complete.exploreWorld', { name: nextCamp.shortName })
                    : snap.mode === 'custom'
                      ? t('complete.newCustom')
                      : t('complete.newPattern');
          }
          if (completeBonusLine) {
            const badges: string[] = [];
            if (activeEv && activeEventContext) {
              badges.push(t('complete.dayOfTotal', { day: activeEventContext.day, total: activeEv.levels.length }));
            } else if (snap.mode !== 'curated' && snap.seed > 0) {
              badges.push(`Seed #${snap.seed}`);
            }
            if (nextInCampLvl && !isTutorialComplete) {
              badges.push(t('complete.unlockedNext', { num: posInCamp + 2, name: nextInCampLvl.name }));
            }
            if (snap.trayUses === 0) badges.push(t('complete.noTrayBonus'));
            if (snap.undoUsed === 0 && snap.hintsUsed === 0) badges.push(t('complete.noHintsBonus'));
            completeBonusLine.textContent = badges.length > 0 ? badges.join(' · ') : t('complete.savedDefault');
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
      if (completeAdmireStartedAt !== null && !completeAdmireDone) {
        finishCompleteAdmire();
        return;
      }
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
          todayRec?.star2Threshold ?? 0,
          todayRec?.star3Threshold ?? 0,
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

    // Rank head toggles the rival ladder; the results card opens compact (stars + score first).
    const completeRankHead = document.getElementById('complete-rank-head');
    const toggleCompleteRankLadder = (): void => {
      const card = completeRankEls.card;
      if (!card) return;
      const expanded = card.classList.toggle('is-expanded');
      completeRankHead?.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      soundscape.playUiTap(settings.hapticsEnabled);
    };
    completeRankHead?.addEventListener('click', toggleCompleteRankLadder);
    completeRankHead?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleCompleteRankLadder();
      }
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

    menuProfileBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      boutiqueSheet.open();
    });
    completeStarsEarnedEl?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      boutiqueSheet.open();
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
    const resetSafariViewportScroll = (): void => {
      window.scrollTo(0, 0);
    };

    const confirmPendingCompleteName = (): void => {
      if (gallery.isNameConfirmed()) return;
      const candidate = completeNameInput?.value ?? gallery.getPlayerName();
      const confirmed = gallery.confirmPlayerName(candidate);
      completeNameCard?.classList.add('hidden');
      void leaderboard.syncDisplayName(confirmed);
      updateSyncUi();
      boutiqueSheet.refresh();
      leaderboardSheet.rerender();
      refreshCompleteSpotlight();
      sheets.refreshAll();
    };

    completeNameInput?.addEventListener('blur', resetSafariViewportScroll);
    completeNameRerollBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      if (completeNameInput) {
        completeNameInput.value = generateRandomPlayerName();
      }
    });
    completeNameForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      confirmPendingCompleteName();
    });

    completeMenuBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      confirmPendingCompleteName();
      coach.setTutorialActive(false);
      sheets.closeAll();
      setScreen('menu');
    });

    // Settings Language switcher (Auto / English / Deutsch)
    for (const btn of langPrefBtns) {
      btn.addEventListener('click', () => {
        soundscape.unlock();
        soundscape.playUiTap(settings.hapticsEnabled);
        const raw = btn.dataset.langPref;
        const pref: LanguagePref = raw === 'de' || raw === 'en' ? raw : 'auto';
        gallery.setLanguage(pref);
        settings = gallery.getSettings();
        setLanguagePref(pref);
        applyDomTranslations();
        updateLanguageUi();
        updateSolarUi(getEffectiveHours());
        updateAudioUi();
        updateInstallUi();
        updateSyncUi();
        sheets.refreshAll();
        boutiqueSheet.refresh();
        leaderboardSheet.rerender();
        refreshCompleteSpotlight();
        updateHud(sim.readState(getAspect()));
      });
    }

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
      if (sim.readState(getAspect()).phase === 'complete') {
        confirmPendingCompleteName();
      }
      lastUserTapAt = performance.now();
      recordedCompleteKey = '';
      lastCompleteOutcome = null;
      lastPopulatedNameKey = '';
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
      confirmPendingCompleteName();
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

    resetBtn?.addEventListener('click', handleReset);

    replayLevelBtn?.addEventListener('click', handleReset);
    hintBtn?.addEventListener('click', handleHint);
    nextLevelBtn?.addEventListener('click', handleNextPattern);

    // Settings: Player Name & Cross-Device Sync Code (Safari-native, zero email redirect!)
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
      boutiqueSheet.refresh();
      leaderboardSheet.rerender();
      refreshCompleteSpotlight();
      sheets.refreshAll();
      setSyncFeedback(t('settings.syncNameSaved', { name: clean }), false);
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

      if (res.displayName && !isLegacyPlaceholderName(res.displayName) && !gallery.isNameConfirmed()) {
        gallery.confirmPlayerName(res.displayName);
      }
      const merged = gallery.mergeCloudScores(res.remoteScores);
      gallery.mergeCloudCosmetics({
        ownedCosmetics: res.ownedCosmetics,
        avatarSkin: res.avatarSkin,
        avatarFrame: res.avatarFrame,
        avatarEmblem: res.avatarEmblem,
      });
      boutiqueSheet.refresh();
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
      setSyncFeedback(t('settings.syncingMsg'), false);
      leaderboard.resetCircuitBreaker();
      const res = await syncLeaderboardBackground(true);
      if (syncNowBtn) syncNowBtn.disabled = false;
      if (res.ok) {
        const parts: string[] = [];
        if (res.added > 0) parts.push(t('settings.syncAdded', { count: res.added }));
        if (res.upgraded > 0) {
          parts.push(
            res.upgraded === 1
              ? t('settings.syncUpgradedOne')
              : t('settings.syncUpgradedMany', { count: res.upgraded }),
          );
        }
        const suffix = parts.length > 0 ? ` (${parts.join(', ')})` : '';
        setSyncFeedback(
          res.totalCloud === 1
            ? t('settings.syncSuccessOne', { suffix })
            : t('settings.syncSuccessMany', { count: res.totalCloud, suffix }),
          false,
        );
      } else {
        setSyncFeedback(t('settings.syncOfflineError'), true);
      }
      updateSyncUi();
    });

    syncGenCodeBtn?.addEventListener('click', async () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      if (syncGenCodeBtn) syncGenCodeBtn.disabled = true;
      setSyncFeedback(t('settings.syncGenerating'), false);
      leaderboard.resetCircuitBreaker();
      // Ensure this device's full progress is uploaded before the other device links!
      await syncLeaderboardBackground(true);
      const res = await leaderboard.generateSyncCode();
      if (syncGenCodeBtn) syncGenCodeBtn.disabled = false;
      if (res && syncCodeBox && syncCodeValue) {
        syncCodeValue.textContent = res.code;
        syncCodeBox.classList.remove('hidden');
        setSyncFeedback(t('settings.syncGenerated'), false);
      } else {
        setSyncFeedback(t('settings.syncNeedInternet'), true);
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
        setSyncFeedback(t('settings.syncCopied', { code }), false);
      } catch {
        setSyncFeedback(t('settings.syncCopyManual', { code }), false);
      }
    });

    syncLinkForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      const rawCode = syncCodeInput?.value.trim() ?? '';
      if (!rawCode) {
        setSyncFeedback(t('settings.syncEnterCode'), true);
        return;
      }
      setSyncFeedback(t('settings.syncLinking'), false);
      const localScores: LocalScoreMergeItem[] = gallery.exportSyncableScores();
      const res = await leaderboard.linkWithSyncCode(rawCode, localScores);
      if (res.ok) {
        if (res.displayName) {
          gallery.confirmPlayerName(res.displayName);
        }
        const merged = gallery.mergeCloudScores(res.remoteScores ?? []);
        gallery.mergeCloudCosmetics(
          {
            ownedCosmetics: res.ownedCosmetics,
            avatarSkin: res.avatarSkin,
            avatarFrame: res.avatarFrame,
            avatarEmblem: res.avatarEmblem,
          },
          { preferRemoteAvatar: true },
        );
        boutiqueSheet.refresh();
        if (syncCodeInput) syncCodeInput.value = '';
        syncCodeBox?.classList.add('hidden');
        const added = merged.addedCurated + merged.addedDaily + merged.addedEvent;
        const upgraded = merged.upgradedCurated + merged.upgradedDaily + merged.upgradedEvent;
        const extras: string[] = [];
        if (added > 0) extras.push(t('settings.syncLinkedAdded', { count: added }));
        if (upgraded > 0) extras.push(t('settings.syncLinkedUpgraded', { count: upgraded }));
        const detail = extras.length > 0 ? ` (${extras.join(', ')})` : '';
        setSyncFeedback(
          t('settings.syncLinked', {
            name: res.displayName ?? gallery.getPlayerName(),
            devices: res.linkedDevices ?? 2,
            detail,
          }),
          false,
        );
        sheets.refreshAll();
        refreshCompleteSpotlight();
      } else {
        setSyncFeedback(res.error ?? t('settings.syncLinkError'), true);
      }
      updateSyncUi();
    });

    syncUnlinkBtn?.addEventListener('click', () => {
      soundscape.unlock();
      soundscape.playUiTap(settings.hapticsEnabled);
      leaderboard.unlinkDevice();
      syncCodeBox?.classList.add('hidden');
      setSyncFeedback(t('settings.syncUnlinked'), false);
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
        setFeedbackStatus(t('settings.feedbackTooShort'), true);
        return;
      }
      if (leaderboard.getMode() !== 'cloudflare') {
        setFeedbackStatus(t('settings.feedbackPreviewOnly'), true);
        return;
      }

      if (feedbackSubmitBtn) feedbackSubmitBtn.disabled = true;
      setFeedbackStatus(t('settings.feedbackSending'), false);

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
        setFeedbackStatus(t('settings.feedbackSent'), false);
      } else if (res.error === 'rate_limited') {
        setFeedbackStatus(t('settings.feedbackCooldown'), true);
      } else if (res.error === 'daily_limit_reached') {
        setFeedbackStatus(t('settings.feedbackDailyCap'), true);
      } else if (res.error === 'offline') {
        setFeedbackStatus(t('settings.feedbackOffline'), true);
      } else {
        setFeedbackStatus(t('settings.feedbackFailed'), true);
      }
    });

    // Cross-platform Desktop / iPad keyboard shortcut: Escape closes the topmost open sheet cleanly!
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (boutiqueSheet.isOpen()) {
        boutiqueSheet.close();
        return;
      }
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
        if (needs) resumeFrameLoop();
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
      openBoutique: () => boutiqueSheet.open(),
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
        boutiqueSheet.refresh();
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

    // Frame loop: runs rAF only while something moves. When idle (or hidden / behind a sheet) it parks
    // and polls a few times per second instead of waking 60x/s, and wakeRenderer() restarts it at once.
    const IDLE_POLL_MS = 250;
    let lastTs = performance.now();
    let accumulator = 0;
    let loopRunning = false;
    let idlePollTimer = 0;

    const syncSolarIfDue = (now: number): void => {
      if (now - lastSolarSyncAt >= SOLAR_SYNC_INTERVAL_MS) {
        syncClock();
        if (settings.timeMode === 'auto') {
          needsImmediateRender = true;
        }
      }
    };

    const needsFrames = (): boolean =>
      needsImmediateRender || sim.isAnimating() || displayedScore !== sim.score();

    const startFrameLoop = (): void => {
      if (loopRunning) return;
      if (idlePollTimer) {
        window.clearTimeout(idlePollTimer);
        idlePollTimer = 0;
      }
      loopRunning = true;
      lastTs = performance.now() - FIXED_DT * 1000;
      accumulator = 0;
      requestAnimationFrame(frame);
    };

    const idlePoll = (): void => {
      idlePollTimer = 0;
      if (document.visibilityState !== 'hidden' && !sheets.isAnySheetOpen()) {
        syncSolarIfDue(performance.now());
        if (needsFrames()) {
          startFrameLoop();
          return;
        }
      }
      idlePollTimer = window.setTimeout(idlePoll, IDLE_POLL_MS);
    };

    const parkFrameLoop = (): void => {
      loopRunning = false;
      renderer.setIdleThrottled(true);
      if (!idlePollTimer) idlePollTimer = window.setTimeout(idlePoll, IDLE_POLL_MS);
    };

    const frame = (now: number): void => {
      if (document.visibilityState === 'hidden' || sheets.isAnySheetOpen()) {
        parkFrameLoop();
        return;
      }

      const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      syncSolarIfDue(now);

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
      }

      if (activeMotion || displayedScore !== liveScore) {
        requestAnimationFrame(frame);
      } else {
        parkFrameLoop();
      }
    };
    resumeFrameLoop = startFrameLoop;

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

    startFrameLoop();
  } catch (err) {
    console.error('[boot] failed:', err);
    reportClientError('boot', err);
    if (fallbackBanner) fallbackBanner.classList.remove('hidden');
    if (fallbackMessage) {
      fallbackMessage.textContent =
        err instanceof Error ? err.message : 'Unable to initialize WebGPU raytracer.';
    }
    rejectReady(err);
  }
}

void bootstrap();
