import type { ProceduralSoundscape, SeasonalMusicMode } from './audio/soundscape';
import type { GameConfig, LoadedGameConfig } from './config';
import {
  getEventEditionYear,
  getServerClockInfo,
  getTrustedNow,
  getUnlockedEventDayCount,
  isSeasonalEventInSeason,
  setCalendarDateOverride,
  type ServerClockInfo,
} from './events';
import { EmbroideryGalleryStore, getTodayDateKey, type SeenSpecialKind, type UserSettings } from './gallery';
import type { LeaderboardConnectionState } from './leaderboard';
import type { LevelsCatalog, RemoteLevelDef } from './levels';
import type { PwaUpdateController } from './pwa';
import type { RendererDiagnostics, WebGPURaytracer } from './renderer/webgpu';
import type { CoachTooltipController } from './ui/coach';
import type { MenuSheetsController, SheetName } from './ui/sheets';
import {
  generateRandomSeed,
  parseSeedInput,
  type SeedDifficultyTier,
  type SimSnapshot,
  type WasmSimulation,
} from './wasmBridge';

export type ScreenMode = 'intro' | 'menu' | 'playing';
export type { SheetName };

export interface GameTestState extends SimSnapshot {
  ready: boolean;
  screen: ScreenMode;
  activeSheet: SheetName;
  updateAvailable: boolean;
  tutorialActive: boolean;
  tutorialStep: number;
  activeTooltipTitle: string | null;
  onboardingCompleted: boolean;
  seenSpecials: SeenSpecialKind[];
  playerName: string;
  starWallet: {
    earned: number;
    spent: number;
    available: number;
  };
  avatar: {
    skin: string;
    frame: string;
    emblem: string;
    ownedCount: number;
  };
  leaderboardStatus: LeaderboardConnectionState;
  timeMode: 'auto' | 'manual';
  hapticsEnabled: boolean;
  configSource: 'network' | 'cache' | 'defaults';
  config: GameConfig;
  levelsCatalog: {
    source: 'network' | 'cache' | 'builtin';
    version: number;
    count: number;
    chapters: number;
    events: number;
  };
  seasonal: {
    inSeason: boolean;
    unlockedDays: number;
    editionYear: number;
    activeEventId: string | null;
    activeEventDay: number | null;
    serverClock: ServerClockInfo;
  };
  audio: {
    initialized: boolean;
    muted: boolean;
    notesScheduled: number;
    state?: string;
    finalRushMode: boolean;
    seasonalMode: SeasonalMusicMode;
  };
  gallery: {
    completedCuratedIds: number[];
    completedEventKeys: string[];
    mandalasCompleted: number;
    dailyCompletedToday: boolean;
    dailyHistoryCount: number;
    randomHistoryCount: number;
    customHistoryCount: number;
    seedDifficulty: SeedDifficultyTier;
  };
  renderer: RendererDiagnostics;
}

export interface GameTestBridge {
  ready(): Promise<void>;
  getState(): GameTestState;
  stepTicks(ticks: number, skipRender?: boolean): Promise<void>;
  tapTile(tileIndex: number): boolean;
  undo(): boolean;
  hint(): number;
  triggerActiveWiggle(): number;
  triggerRainbowWiggle(): number;
  setTuning(paramId: number, value: number): void;
  reset(): void;
  loadLevel(levelIndex: number): void;
  loadEventLevel(eventId: string, day: number): void;
  loadMandala(seed: number, diffTier?: SeedDifficultyTier, theme?: number): void;
  loadCustomSeed(raw: string, diffTier?: SeedDifficultyTier, theme?: number): number;
  loadCustomGenerated(opts: {
    seed?: number;
    theme: number;
    cols: number;
    rows: number;
    colorCount: number;
    specialMask: number;
  }): void;
  loadDaily(dateKey?: number): void;
  setTimeOfDayOverride(hours: number | null): void;
  setCalendarDateOverride(isoDate: string | null): void;
  setTheme(themeIndex: number): void;
  enterGame(): void;
  openStartMenu(): void;
  startIntro(): void;
  skipIntro(): void;
  openSheet(name: SheetName): void;
  openLeaderboard(levelId?: number): void;
  setPlayerName(name: string): string;
  getLeaderboardStatus(): LeaderboardConnectionState;
  simulateUpdateAvailable(): void;
}

declare global {
  interface Window {
    __GAME_TEST__?: GameTestBridge;
  }
}

export interface GameTestBridgeDeps {
  readyPromise: Promise<void>;
  fixedDt: number;
  sim: WasmSimulation;
  renderer: WebGPURaytracer;
  soundscape: ProceduralSoundscape;
  gallery: EmbroideryGalleryStore;
  sheets: MenuSheetsController;
  coach: CoachTooltipController;
  updateMgr: PwaUpdateController;
  loadedConfig: LoadedGameConfig;
  levelsCatalog: LevelsCatalog;
  getIsReady: () => boolean;
  getScreenMode: () => ScreenMode;
  getSettings: () => UserSettings;
  setSettings: (next: UserSettings) => void;
  getAspect: () => number;
  getFrameInFlight: () => boolean;
  setFrameInFlight: (inFlight: boolean) => void;
  setNeedsImmediateRender: (needs: boolean) => void;
  setDisplayedScore: (score: number) => void;
  markUserInteraction: () => void;
  clearRunTracking: () => void;
  prepareRunStart: (isTutorial?: boolean) => void;
  loadCatalogLevelById: (levelId: number) => RemoteLevelDef;
  launchEventLevel: (eventId: string, day: number) => void;
  getActiveEventContext: () => { eventId: string; editionYear: number; day: number } | null;
  openEventsSheet: () => void;
  refreshAfterCalendarOverride: () => void;
  syncClock: () => void;
  updateHud: (snap: SimSnapshot) => void;
  wakeRenderer: () => void;
  setScreen: (next: ScreenMode) => void;
  startFirstLoadIntro: () => void;
  finishIntroIntoTutorial: (immediateSkip?: boolean) => void;
  openSettings: () => void;
  openBoutique: () => void;
  openLevelLeaderboard: (levelId?: number) => void;
  setPlayerName: (name: string) => string;
  getLeaderboardStatus: () => LeaderboardConnectionState;
  syncUpdateBanner: () => void;
}

/**
 * Installs the deterministic AI Playtest & E2E Bridge (`window.__GAME_TEST__`, Spec 02).
 */
export function installGameTestBridge(deps: GameTestBridgeDeps): GameTestBridge {
  const {
    readyPromise,
    fixedDt,
    sim,
    renderer,
    soundscape,
    gallery,
    sheets,
    coach,
    updateMgr,
    loadedConfig,
    levelsCatalog,
    getIsReady,
    getScreenMode,
    getSettings,
    setSettings,
    getAspect,
    getFrameInFlight,
    setFrameInFlight,
    setNeedsImmediateRender,
    setDisplayedScore,
    markUserInteraction,
    clearRunTracking,
    prepareRunStart,
    loadCatalogLevelById,
    launchEventLevel,
    getActiveEventContext,
    openEventsSheet,
    refreshAfterCalendarOverride,
    syncClock,
    updateHud,
    wakeRenderer,
    setScreen,
    startFirstLoadIntro,
    finishIntroIntoTutorial,
    openSettings,
    openBoutique,
    openLevelLeaderboard,
    setPlayerName,
    getLeaderboardStatus,
    syncUpdateBanner,
  } = deps;

  const bridge: GameTestBridge = {
    ready: () => readyPromise,
    getState: () => {
      const prog = gallery.getSnapshot();
      const wallet = gallery.getStarWallet();
      const settings = getSettings();
      const today = getTodayDateKey().label;
      const ev = sheets.getPrimarySeasonalEvent();
      const trustedNow = getTrustedNow();
      const activeEv = getActiveEventContext();
      return {
        ready: getIsReady(),
        screen: getScreenMode(),
        activeSheet: sheets.getActiveSheet(),
        updateAvailable: updateMgr.hasUpdate(),
        tutorialActive: coach.isTutorialActive(),
        tutorialStep: coach.getTutorialStep(),
        activeTooltipTitle: coach.getActiveTooltipTitle(),
        onboardingCompleted: prog.onboardingCompleted,
        seenSpecials: [...prog.seenSpecials],
        playerName: prog.playerName,
        starWallet: {
          earned: wallet.earned,
          spent: wallet.spent,
          available: wallet.available,
        },
        avatar: {
          skin: prog.avatar.skin,
          frame: prog.avatar.frame,
          emblem: prog.avatar.emblem,
          ownedCount: prog.ownedCosmetics.length,
        },
        leaderboardStatus: getLeaderboardStatus(),
        timeMode: settings.timeMode,
        hapticsEnabled: settings.hapticsEnabled,
        configSource: loadedConfig.source,
        config: loadedConfig.config,
        levelsCatalog: {
          source: levelsCatalog.source,
          version: levelsCatalog.version,
          count: levelsCatalog.levels.length,
          chapters: levelsCatalog.chapters.length,
          events: levelsCatalog.events.length,
        },
        seasonal: {
          inSeason: ev ? isSeasonalEventInSeason(ev, trustedNow) : false,
          unlockedDays: ev ? getUnlockedEventDayCount(ev, trustedNow) : 0,
          editionYear: getEventEditionYear(trustedNow),
          activeEventId: activeEv?.eventId ?? null,
          activeEventDay: activeEv?.day ?? null,
          serverClock: getServerClockInfo(),
        },
        ...sim.readState(getAspect()),
        audio: soundscape.getDiagnostics(),
        gallery: {
          completedCuratedIds: Object.keys(prog.completedCurated).map((k) => Number(k)),
          completedEventKeys: Object.keys(prog.completedEvents),
          mandalasCompleted: prog.mandalasCompleted,
          dailyCompletedToday: prog.completedDailyDates.includes(today),
          dailyHistoryCount: prog.dailyHistory.length,
          randomHistoryCount: prog.randomHistory.length,
          customHistoryCount: prog.customHistory.length,
          seedDifficulty: prog.seedDifficulty,
        },
        renderer: renderer.getDiagnostics(),
      };
    },
    stepTicks: async (ticks: number, skipRender = false) => {
      const count = Math.max(1, Math.min(600, Math.floor(ticks)));
      syncClock();
      for (let i = 0; i < count; i++) {
        sim.step(fixedDt);
      }
      const snap = sim.readState(getAspect());
      setDisplayedScore(snap.score);
      if (skipRender) {
        updateHud(snap);
        setNeedsImmediateRender(false);
        return;
      }
      if (getFrameInFlight()) {
        await renderer.flush();
      }
      setFrameInFlight(true);
      try {
        renderer.render(sim.sceneView(), snap.elapsedSec);
        updateHud(snap);
        setNeedsImmediateRender(false);
        await renderer.flush();
      } finally {
        setFrameInFlight(false);
      }
    },
    tapTile: (tileIndex: number) => {
      markUserInteraction();
      if (coach.hasActiveSpecialTip()) {
        coach.dismiss();
      }
      const ok = sim.tapTile(tileIndex);
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
      return ok;
    },
    undo: () => {
      markUserInteraction();
      const ok = sim.undo();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
      return ok;
    },
    hint: () => {
      markUserInteraction();
      const idx = sim.hint();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
      return idx;
    },
    triggerActiveWiggle: () => {
      const idx = sim.triggerActiveWiggle();
      if (idx >= 0) wakeRenderer();
      return idx;
    },
    triggerRainbowWiggle: () => {
      const idx = sim.triggerRainbowWiggle();
      if (idx >= 0) wakeRenderer();
      return idx;
    },
    setTuning: (paramId: number, value: number) => {
      sim.setTuning(paramId, value);
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    reset: () => {
      markUserInteraction();
      clearRunTracking();
      sim.reset();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    loadLevel: (levelIndex: number) => {
      prepareRunStart(false);
      loadCatalogLevelById(levelIndex);
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    loadEventLevel: (eventId: string, day: number) => {
      launchEventLevel(eventId, day);
    },
    loadMandala: (seed: number, diffTier?: SeedDifficultyTier, theme = -1) => {
      prepareRunStart(false);
      const tier = typeof diffTier === 'number' ? gallery.setSeedDifficulty(diffTier) : gallery.getSeedDifficulty();
      sim.loadMandala(seed, tier, theme);
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    loadCustomSeed: (raw: string, diffTier?: SeedDifficultyTier, theme = -1) => {
      prepareRunStart(false);
      const seed = parseSeedInput(raw);
      const tier = typeof diffTier === 'number' ? gallery.setSeedDifficulty(diffTier) : gallery.getSeedDifficulty();
      sim.loadMandala(seed, tier, theme);
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
      return seed;
    },
    loadCustomGenerated: (opts) => {
      prepareRunStart(false);
      sim.loadCustomGenerated({
        seed: opts.seed ?? generateRandomSeed(),
        theme: opts.theme,
        cols: opts.cols,
        rows: opts.rows,
        colorCount: opts.colorCount,
        specialMask: opts.specialMask,
      });
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    loadDaily: (dateKey?: number) => {
      prepareRunStart(false);
      sim.loadDaily(dateKey ?? getTodayDateKey().keyNum);
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    setTimeOfDayOverride: (hours: number | null) => {
      setSettings(
        hours === null
          ? gallery.updateSettings({ timeMode: 'auto' })
          : gallery.updateSettings({ timeMode: 'manual', manualHour: hours }),
      );
      syncClock();
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    setCalendarDateOverride: (isoDate: string | null) => {
      setCalendarDateOverride(isoDate);
      refreshAfterCalendarOverride();
    },
    setTheme: (themeIndex: number) => {
      sim.setTheme(themeIndex);
      updateHud(sim.readState(getAspect()));
      wakeRenderer();
    },
    enterGame: () => {
      markUserInteraction();
      if (getScreenMode() === 'intro') sim.skipIntroUnravel();
      sheets.closeAll();
      setScreen('playing');
      updateHud(sim.readState(getAspect()));
    },
    openStartMenu: () => {
      if (getScreenMode() === 'intro') sim.skipIntroUnravel();
      coach.setTutorialActive(false);
      sheets.closeAll();
      setScreen('menu');
    },
    startIntro: () => startFirstLoadIntro(),
    skipIntro: () => finishIntroIntoTutorial(true),
    openSheet: (name: SheetName) => {
      sheets.closeAll();
      if (name === 'gallery') {
        sheets.renderGalleryUi();
        sheets.gallerySheet?.classList.remove('hidden');
        sheets.scrollGalleryToFrontier();
      } else if (name === 'events') {
        openEventsSheet();
      } else if (name === 'daily-library') {
        sheets.renderDailyLibraryUi();
        sheets.dailyLibrarySheet?.classList.remove('hidden');
      } else if (name === 'random') {
        sheets.renderRandomStudioUi();
        sheets.randomSheet?.classList.remove('hidden');
      } else if (name === 'custom') {
        sheets.renderCustomBuilderUi();
        sheets.customSheet?.classList.remove('hidden');
      } else if (name === 'settings') {
        openSettings();
      } else if (name === 'install') {
        sheets.installModal?.classList.remove('hidden');
      } else if (name === 'leaderboard') {
        openLevelLeaderboard();
      } else if (name === 'boutique') {
        openBoutique();
      }
      syncUpdateBanner();
      wakeRenderer();
    },
    openLeaderboard: (levelId?: number) => {
      openLevelLeaderboard(levelId);
    },
    setPlayerName: (name: string) => setPlayerName(name),
    getLeaderboardStatus: () => getLeaderboardStatus(),
    simulateUpdateAvailable: () => {
      updateMgr.simulateUpdateAvailable();
    },
  };

  window.__GAME_TEST__ = bridge;
  return bridge;
}
