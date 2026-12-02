import type { ProceduralSoundscape } from '../audio/soundscape';
import {
  formatEventUnlockLabel,
  formatRemainingHoursMinutes,
  getEventEditionYear,
  getMsUntilNextEventDay,
  getSeasonalEventTierLabel,
  getTrustedNow,
  getUnlockedEventDayCount,
  isSeasonalEventInSeason,
  type SeasonalEventDef,
} from '../events';
import {
  EmbroideryGalleryStore,
  getTodayDateKey,
  type CustomModePrefs,
} from '../gallery';
import {
  buildCuratedBoardMeta,
  buildDailyBoardMeta,
  buildEventBoardMeta,
  type LeaderboardBoardMeta,
  type LeaderboardProvider,
  type LeaderboardUserRun,
} from '../leaderboard';
import { getLevelTierLabel, type LevelsCatalog, type RemoteLevelDef } from '../levels';
import {
  SEED_DIFFICULTIES,
  SPECIAL_MASK,
  VISUAL_THEMES,
  getDailyThemeForDateKey,
  getThemePalette,
  type SeedDifficultyTier,
} from '../wasmBridge';
import { createEmptyArchiveCard, createSquareArchiveCard } from './cards';

export type SheetName =
  | 'none'
  | 'gallery'
  | 'events'
  | 'daily-library'
  | 'random'
  | 'custom'
  | 'settings'
  | 'install'
  | 'leaderboard';

export function customPrefsToMask(p: CustomModePrefs): number {
  let mask = 0;
  if (p.hearts) mask |= SPECIAL_MASK.HEART;
  if (p.rainbows) mask |= SPECIAL_MASK.RAINBOW;
  if (p.hidden) mask |= SPECIAL_MASK.HIDDEN;
  if (p.locked) mask |= SPECIAL_MASK.LOCKED;
  return mask;
}

export interface SheetsHostCallbacks {
  getHapticsEnabled(): boolean;
  onSelectCampaignTheme(themeId: number): void;
  onLaunchCurated(levelId: number): void;
  onLaunchEventLevel(eventId: string, day: number): void;
  onLaunchDaily(dateKey: number): void;
  onLaunchRandom(seed: number, diff: SeedDifficultyTier, theme: number): void;
  onLaunchCustom(opts: {
    seed: number;
    theme: number;
    cols: number;
    rows: number;
    colorCount: number;
    specialMask: number;
  }): void;
  onOpenLeaderboard(req: {
    meta: LeaderboardBoardMeta;
    userRun: LeaderboardUserRun | null;
    onPlayLevel?: () => void;
  }): void;
}

/**
 * Owns Start Menu copy, Level Select, Seasonal Events, Daily Library, Random Studio, and Custom Mode sheets,
 * sharing a single DRY square embroidery card factory (`src/ui/cards.ts`).
 */
export class MenuSheetsController {
  private readonly gallery: EmbroideryGalleryStore;
  private readonly levelsCatalog: LevelsCatalog;
  private readonly soundscape: ProceduralSoundscape;
  private readonly leaderboard: LeaderboardProvider;
  private readonly host: SheetsHostCallbacks;

  private activeGalleryChapter: number;

  // Sheet roots
  readonly gallerySheet = document.getElementById('overlay-gallery');
  readonly eventsSheet = document.getElementById('overlay-events');
  readonly dailyLibrarySheet = document.getElementById('overlay-daily-library');
  readonly randomSheet = document.getElementById('overlay-random');
  readonly customSheet = document.getElementById('overlay-custom');
  readonly settingsSheet = document.getElementById('overlay-settings');
  readonly installModal = document.getElementById('overlay-install');
  readonly leaderboardSheet = document.getElementById('overlay-leaderboard');

  // Start menu dynamic labels
  private readonly menuChapterLabel = document.getElementById('menu-chapter-label');
  private readonly menuSeasonalBtn = document.getElementById('btn-mode-seasonal');
  private readonly menuSeasonalBadge = document.getElementById('menu-seasonal-badge');
  private readonly menuSeasonalMain = document.getElementById('menu-seasonal-main');
  private readonly menuSeasonalMeta = document.getElementById('menu-seasonal-meta');
  private readonly settingsEventsSub = document.getElementById('settings-events-sub');
  private readonly menuJourneyBadge = document.getElementById('menu-journey-badge');
  private readonly menuJourneyMain = document.getElementById('menu-journey-main');
  private readonly menuJourneyMeta = document.getElementById('menu-journey-meta');
  private readonly menuDailyBadge = document.getElementById('menu-daily-badge');
  private readonly menuDailyMeta = document.getElementById('menu-daily-meta');
  private readonly menuDailyLibMeta = document.getElementById('menu-daily-lib-meta');
  private readonly menuRandomMeta = document.getElementById('menu-random-meta');
  private readonly menuCustomMeta = document.getElementById('menu-custom-meta');
  private readonly menuGalleryLabel = document.getElementById('menu-gallery-label');

  // Level Select refs
  private readonly galleryEyebrowEl = document.getElementById('gallery-eyebrow');
  private readonly chapterTabsEl = document.getElementById('chapter-tabs');
  private readonly chapterBannerTitle = document.getElementById('chapter-banner-title');
  private readonly chapterBannerSub = document.getElementById('chapter-banner-sub');
  private readonly chapterBannerProgress = document.getElementById('chapter-banner-progress');
  private readonly chapterBannerStars = document.getElementById('chapter-banner-stars');
  private readonly chapterProgressBar = document.getElementById('chapter-progress-bar');
  private readonly chapterTierPillsEl = document.getElementById('chapter-tier-pills');
  private readonly galleryGridEl = document.getElementById('gallery-grid');
  private readonly galleryTopBtn = document.getElementById('btn-gallery-top');

  // Seasonal Events refs
  private readonly eventsEyebrowEl = document.getElementById('events-eyebrow');
  private readonly eventsTitleEl = document.getElementById('events-title');
  private readonly eventsBannerTitleEl = document.getElementById('events-banner-title');
  private readonly eventsBannerSubEl = document.getElementById('events-banner-sub');
  private readonly eventsBannerProgressEl = document.getElementById('events-banner-progress');
  private readonly eventsBannerStarsEl = document.getElementById('events-banner-stars');
  private readonly eventsProgressBarEl = document.getElementById('events-progress-bar');
  private readonly eventsStatusPillEl = document.getElementById('events-status-pill');
  private readonly eventsGridEl = document.getElementById('events-grid');

  private previewHydrateRaf = 0;
  private eventsCountdownTimer: number | null = null;

  // Daily Library refs
  private readonly dailyLibEyebrowEl = document.getElementById('daily-lib-eyebrow');
  private readonly dailyLibTodayTitle = document.getElementById('daily-lib-today-title');
  private readonly dailyLibTodaySub = document.getElementById('daily-lib-today-sub');
  private readonly dailyLibPlayTodayBtn = document.getElementById('btn-daily-lib-play-today');
  private readonly dailyLibraryGridEl = document.getElementById('daily-library-grid');

  // Random Studio refs
  private readonly randomStylePickerEl = document.getElementById('random-style-picker');
  private readonly seedDiffPickerEl = document.getElementById('seed-diff-picker');
  private readonly randomStartBadge = document.getElementById('random-start-badge');
  private readonly randomArchiveHeading = document.getElementById('random-archive-heading');
  private readonly randomHistoryGridEl = document.getElementById('random-history-grid');

  // Custom Builder refs
  private readonly customStylePickerEl = document.getElementById('custom-style-picker');
  private readonly customSizeReadoutEl = document.getElementById('custom-size-readout');
  private readonly customColsPickerEl = document.getElementById('custom-cols-picker');
  private readonly customRowsPickerEl = document.getElementById('custom-rows-picker');
  private readonly customColorPreviewEl = document.getElementById('custom-color-preview');
  private readonly customColorsPickerEl = document.getElementById('custom-colors-picker');
  private readonly customSpecialsPickerEl = document.getElementById('custom-specials-picker');
  private readonly customStartBadge = document.getElementById('custom-start-badge');
  private readonly customArchiveHeading = document.getElementById('custom-archive-heading');
  private readonly customHistoryGridEl = document.getElementById('custom-history-grid');

  constructor(
    gallery: EmbroideryGalleryStore,
    levelsCatalog: LevelsCatalog,
    soundscape: ProceduralSoundscape,
    leaderboard: LeaderboardProvider,
    host: SheetsHostCallbacks,
  ) {
    this.gallery = gallery;
    this.levelsCatalog = levelsCatalog;
    this.soundscape = soundscape;
    this.leaderboard = leaderboard;
    this.host = host;
    this.activeGalleryChapter = gallery.getSelectedCampaign();

    this.gallerySheet?.addEventListener(
      'scroll',
      () => {
        this.syncGalleryTopFab();
      },
      { passive: true },
    );

    this.galleryTopBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.gallerySheet?.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  syncGalleryTopFab(): void {
    if (!this.galleryTopBtn || !this.gallerySheet) return;
    const lbOpen = Boolean(this.leaderboardSheet && !this.leaderboardSheet.classList.contains('hidden'));
    const isVisible =
      !lbOpen && !this.gallerySheet.classList.contains('hidden') && this.gallerySheet.scrollTop > 180;
    this.galleryTopBtn.classList.toggle('hidden', !isVisible);
  }

  private cancelPreviewHydration(): void {
    if (this.previewHydrateRaf) {
      cancelAnimationFrame(this.previewHydrateRaf);
      this.previewHydrateRaf = 0;
    }
  }

  private clearEventsCountdownTimer(): void {
    if (this.eventsCountdownTimer !== null) {
      window.clearInterval(this.eventsCountdownTimer);
      this.eventsCountdownTimer = null;
    }
  }

  getActiveGalleryChapter(): number {
    return this.activeGalleryChapter;
  }

  setActiveGalleryChapter(chapterId: number): void {
    this.activeGalleryChapter = chapterId;
  }

  getCampaignById(campaignId: number) {
    return this.levelsCatalog.chapters.find((c) => c.id === campaignId) ?? this.levelsCatalog.chapters[0];
  }

  findCatalogLevel(levelId: number): RemoteLevelDef {
    return (
      this.levelsCatalog.levels.find((l) => l.id === levelId) ??
      this.levelsCatalog.levels[levelId % Math.max(1, this.levelsCatalog.levels.length)] ??
      this.levelsCatalog.levels[0]
    );
  }

  getPrimarySeasonalEvent(): SeasonalEventDef | null {
    return this.levelsCatalog.events[0] ?? null;
  }

  findSeasonalEvent(eventId: string): SeasonalEventDef | null {
    return this.levelsCatalog.events.find((e) => e.id === eventId) ?? this.getPrimarySeasonalEvent();
  }

  getActiveSheet(): SheetName {
    if (this.leaderboardSheet && !this.leaderboardSheet.classList.contains('hidden')) return 'leaderboard';
    if (this.eventsSheet && !this.eventsSheet.classList.contains('hidden')) return 'events';
    if (this.gallerySheet && !this.gallerySheet.classList.contains('hidden')) return 'gallery';
    if (this.dailyLibrarySheet && !this.dailyLibrarySheet.classList.contains('hidden')) return 'daily-library';
    if (this.randomSheet && !this.randomSheet.classList.contains('hidden')) return 'random';
    if (this.customSheet && !this.customSheet.classList.contains('hidden')) return 'custom';
    if (this.settingsSheet && !this.settingsSheet.classList.contains('hidden')) return 'settings';
    if (this.installModal && !this.installModal.classList.contains('hidden')) return 'install';
    return 'none';
  }

  isAnySheetOpen(): boolean {
    return this.getActiveSheet() !== 'none';
  }

  closeAll(): void {
    this.cancelPreviewHydration();
    this.clearEventsCountdownTimer();
    this.leaderboardSheet?.classList.add('hidden');
    this.eventsSheet?.classList.add('hidden');
    this.gallerySheet?.classList.add('hidden');
    this.galleryTopBtn?.classList.add('hidden');
    this.dailyLibrarySheet?.classList.add('hidden');
    this.randomSheet?.classList.add('hidden');
    this.customSheet?.classList.add('hidden');
    this.settingsSheet?.classList.add('hidden');
    this.installModal?.classList.add('hidden');
  }

  refreshAll(): void {
    this.refreshStartMenuCopy();
    // Only rebuild currently visible sheets immediately (prevents wasted 50-card DOM rebuilds while playing!)
    const active = this.getActiveSheet();
    if (active === 'gallery') this.renderGalleryUi();
    else if (active === 'events') this.renderEventsUi();
    else if (active === 'daily-library') this.renderDailyLibraryUi();
    else if (active === 'random') this.renderRandomStudioUi();
    else if (active === 'custom') this.renderCustomBuilderUi();
  }

  refreshStartMenuCopy(): void {
    const selectedId = this.gallery.getSelectedCampaign();
    const ch = this.getCampaignById(selectedId);
    const frontierId = this.gallery.getCampaignFrontierLevel(ch.levelIds);
    const frontierLvl = this.findCatalogLevel(frontierId);
    const chProg = this.gallery.getChapterCompletion(ch.id, ch.levelIds);
    const frontierPos = Math.max(0, ch.levelIds.indexOf(frontierId)) + 1;
    const allCompleted = chProg.done >= chProg.total && chProg.total > 0;
    const tierLabel = getLevelTierLabel(frontierLvl);

    const prog = this.gallery.getSnapshot();
    const totalDone = Object.keys(prog.completedCurated).length;
    const today = getTodayDateKey();
    const dailyTheme = getDailyThemeForDateKey(today.keyNum);
    const dailyDone = prog.completedDailyDates.includes(today.label);
    const diffDef = SEED_DIFFICULTIES[prog.seedDifficulty] ?? SEED_DIFFICULTIES[1];
    const cp = prog.customPrefs;

    // Seasonal Event Start Menu visibility (in-season directly on Start Menu; off-season inside Settings -> Advanced)
    const ev = this.getPrimarySeasonalEvent();
    if (ev) {
      const trustedNow = getTrustedNow();
      const inSeason = isSeasonalEventInSeason(ev, trustedNow);
      const editionYear = getEventEditionYear(trustedNow);
      const unlockedDays = getUnlockedEventDayCount(ev, trustedNow);
      const evProg = this.gallery.getEventProgress(ev.id, editionYear, ev.levels.length);

      this.menuSeasonalBtn?.classList.toggle('hidden', !inSeason);
      if (this.menuSeasonalBadge) {
        this.menuSeasonalBadge.textContent = `🎄 DECEMBER EVENT · ${editionYear} ADVENT`;
      }
      if (this.menuSeasonalMain) {
        this.menuSeasonalMain.textContent = ev.name;
      }
      if (this.menuSeasonalMeta) {
        if (unlockedDays >= ev.levels.length) {
          this.menuSeasonalMeta.textContent = `All ${ev.levels.length} doors open · ${evProg.done}/${ev.levels.length} cleared · ★ ${evProg.starsEarned}`;
        } else {
          const remainingMs = getMsUntilNextEventDay(ev, trustedNow);
          const nextPart = remainingMs !== null ? ` · Next in ${formatRemainingHoursMinutes(remainingMs)}` : '';
          this.menuSeasonalMeta.textContent = `Day ${unlockedDays} of ${ev.levels.length}${nextPart} · ${evProg.done}/${ev.levels.length} cleared`;
        }
      }
      if (this.settingsEventsSub) {
        this.settingsEventsSub.textContent = inSeason
          ? `${ev.name} ${editionYear} · ${unlockedDays}/${ev.levels.length} open today (${evProg.done} cleared)`
          : `${ev.name} · All ${ev.levels.length} levels unlocked off-season (${evProg.done}/${ev.levels.length} cleared)`;
      }
    } else {
      this.menuSeasonalBtn?.classList.add('hidden');
    }

    if (this.menuChapterLabel) {
      this.menuChapterLabel.textContent = `${this.levelsCatalog.chapters.length} CAMPAIGNS · ${totalDone}/${this.levelsCatalog.levels.length} MASTERED`;
    }
    if (this.menuJourneyBadge) {
      this.menuJourneyBadge.textContent = allCompleted
        ? `${ch.name.toUpperCase()} · MASTERED ✦`
        : `${ch.name.toUpperCase()} · LEVEL ${frontierPos} OF ${chProg.total}`;
    }
    if (this.menuJourneyMain) {
      this.menuJourneyMain.textContent = allCompleted ? `Replay ${frontierLvl.name}` : `Play ${frontierLvl.name}`;
    }
    if (this.menuJourneyMeta) {
      this.menuJourneyMeta.textContent = frontierLvl.noBlockers
        ? `${frontierLvl.grid} · ${tierLabel} · No Blockers`
        : `${frontierLvl.grid} · ${tierLabel} · ${frontierLvl.pearls} pearls`;
    }
    if (this.menuDailyBadge) {
      this.menuDailyBadge.textContent = `TODAY · ${dailyTheme.shortName.toUpperCase()}`;
    }
    if (this.menuDailyMeta) {
      this.menuDailyMeta.textContent = dailyDone ? `✦ Completed (${today.label})` : today.label;
    }
    if (this.menuDailyLibMeta) {
      const cnt = prog.dailyHistory.length;
      this.menuDailyLibMeta.textContent = cnt === 1 ? '1 stitch saved' : `${cnt} stitches saved`;
    }
    if (this.menuRandomMeta) {
      this.menuRandomMeta.textContent = `${diffDef.name} ${diffDef.grid} · ${prog.randomHistory.length} done`;
    }
    if (this.menuCustomMeta) {
      this.menuCustomMeta.textContent =
        prog.customHistory.length > 0
          ? `${cp.cols}×${cp.rows} · ${prog.customHistory.length} done`
          : `${cp.cols}×${cp.rows} · ${cp.colorCount} colors`;
    }
    if (this.menuGalleryLabel) {
      this.menuGalleryLabel.textContent = `Level Select · ${totalDone}/${this.levelsCatalog.levels.length} Mastered`;
    }
  }

  private formatEventsStatusText(
    ev: SeasonalEventDef,
    inSeason: boolean,
    unlockedDays: number,
    now: Date,
  ): string {
    if (!inSeason) {
      return `Off-Season Archive · All ${ev.levels.length} Doors Open`;
    }
    if (unlockedDays >= ev.levels.length) {
      return `All ${ev.levels.length} Doors Open`;
    }
    const remainingMs = getMsUntilNextEventDay(ev, now);
    const nextLabel =
      remainingMs !== null ? `Next stage in ${formatRemainingHoursMinutes(remainingMs)}` : 'Next stage soon';
    return unlockedDays === 1
      ? `Day 1 of ${ev.levels.length} Open · ${nextLabel}`
      : `Days 1–${unlockedDays} Open · ${nextLabel}`;
  }

  renderEventsUi(): void {
    const ev = this.getPrimarySeasonalEvent();
    if (!ev || !this.eventsGridEl) return;

    const prog = this.gallery.getSnapshot();
    const trustedNow = getTrustedNow();
    const inSeason = isSeasonalEventInSeason(ev, trustedNow);
    const editionYear = getEventEditionYear(trustedNow);
    const unlockedDays = getUnlockedEventDayCount(ev, trustedNow);
    const evProg = this.gallery.getEventProgress(ev.id, editionYear, ev.levels.length);

    if (this.eventsSheet) {
      this.eventsSheet.dataset.viewTheme = String(ev.themeId);
    }
    if (this.eventsEyebrowEl) {
      this.eventsEyebrowEl.textContent = inSeason
        ? `🎄 DECEMBER EVENT · ${ev.levels.length} ADVENT DAYS`
        : `🎄 SEASONAL ARCHIVE · ALL ${ev.levels.length} UNLOCKED`;
    }
    if (this.eventsTitleEl) {
      this.eventsTitleEl.textContent = ev.name;
    }
    if (this.eventsBannerTitleEl) {
      this.eventsBannerTitleEl.textContent = `${ev.name} ${editionYear}`;
    }
    if (this.eventsBannerSubEl) {
      this.eventsBannerSubEl.textContent = ev.subtitle;
    }
    if (this.eventsBannerProgressEl) {
      this.eventsBannerProgressEl.textContent = `${evProg.done}/${evProg.total}`;
    }
    if (this.eventsBannerStarsEl) {
      this.eventsBannerStarsEl.textContent = `★ ${evProg.starsEarned}/${evProg.starsTotal}`;
    }
    if (this.eventsProgressBarEl) {
      const pct = evProg.total > 0 ? Math.round((evProg.done / evProg.total) * 100) : 0;
      this.eventsProgressBarEl.style.width = `${pct}%`;
    }
    if (this.eventsStatusPillEl) {
      this.eventsStatusPillEl.classList.toggle('is-offseason', !inSeason);
      this.eventsStatusPillEl.textContent = this.formatEventsStatusText(ev, inSeason, unlockedDays, trustedNow);
    }

    this.clearEventsCountdownTimer();
    if (inSeason && unlockedDays < ev.levels.length) {
      const renderedUnlocked = unlockedDays;
      this.eventsCountdownTimer = window.setInterval(() => {
        if (!this.eventsSheet || this.eventsSheet.classList.contains('hidden')) {
          this.clearEventsCountdownTimer();
          return;
        }
        const now = getTrustedNow();
        const nowUnlocked = getUnlockedEventDayCount(ev, now);
        if (nowUnlocked !== renderedUnlocked) {
          this.renderEventsUi();
          this.refreshStartMenuCopy();
          return;
        }
        if (this.eventsStatusPillEl) {
          this.eventsStatusPillEl.textContent = this.formatEventsStatusText(
            ev,
            isSeasonalEventInSeason(ev, now),
            nowUnlocked,
            now,
          );
        }
      }, 30_000);
    }

    this.cancelPreviewHydration();
    this.eventsGridEl.innerHTML = '';

    const pal = getThemePalette(ev.themeId);
    const weekMeta: ReadonlyArray<{ heading: string; sub: string }> = [
      { heading: 'DAYS 01–06 · HEARTH WARM-UP', sub: '5×5–6×5 · ♥ Heart Intro' },
      { heading: 'DAYS 07–12 · SLEIGH BELLS & 🌈', sub: '6×6–7×6 · Tree, Gift & Rainbow' },
      { heading: 'DAYS 13–18 · FROST VAULTS & ? 🔒', sub: '7×7–8×7 · Snowflake, Hidden & Locked' },
      { heading: 'DAYS 19–24 · CHRISTMAS EVE FINALE', sub: '8×8 · Bell, Wreath & Grand Star' },
    ];

    const deferredHydrates: Array<{ dist: number; fn: () => void }> = [];
    const frag = document.createDocumentFragment();
    const focusIdx = Math.max(0, Math.min(ev.levels.length - 1, unlockedDays - 1));

    ev.levels.forEach((lvl, idx) => {
      const day = lvl.id;
      if (idx % 6 === 0) {
        const weekIdx = Math.floor(idx / 6);
        const slice = ev.levels.slice(idx, idx + 6);
        const doneInWeek = slice.filter((l) => Boolean(this.gallery.getEventCompletion(ev.id, editionYear, l.id))).length;
        const weekCleared = doneInWeek === slice.length && slice.length > 0;
        const meta = weekMeta[weekIdx] ?? {
          heading: `DAYS ${idx + 1}–${idx + slice.length}`,
          sub: '',
        };

        const divider = document.createElement('div');
        divider.className = `gallery-tier-divider${weekIdx === Math.floor(focusIdx / 6) ? ' is-active-tier' : ''}${weekCleared ? ' is-done' : ''}`;

        const leftRule = document.createElement('span');
        leftRule.className = 'tier-divider-rule';
        leftRule.setAttribute('aria-hidden', 'true');

        const pillWrap = document.createElement('div');
        pillWrap.className = 'tier-divider-pill';

        const topRow = document.createElement('div');
        topRow.className = 'tier-divider-top';

        const badgeSpan = document.createElement('span');
        badgeSpan.className = 'tier-divider-badge';
        badgeSpan.textContent = meta.heading;

        const progSpan = document.createElement('span');
        progSpan.className = 'tier-divider-prog';
        progSpan.textContent = weekCleared ? `✓ ${slice.length}/${slice.length}` : `${doneInWeek}/${slice.length}`;

        topRow.append(badgeSpan, progSpan);

        const subSpan = document.createElement('span');
        subSpan.className = 'tier-divider-sub';
        subSpan.textContent = meta.sub;

        pillWrap.append(topRow, subSpan);

        const rightRule = document.createElement('span');
        rightRule.className = 'tier-divider-rule';
        rightRule.setAttribute('aria-hidden', 'true');

        divider.append(leftRule, pillWrap, rightRule);
        frag.append(divider);
      }

      const done = this.gallery.getEventCompletion(ev.id, editionYear, day);
      const unlocked = day <= unlockedDays;
      const isTodayDoor = inSeason && unlocked && !done && day === unlockedDays;
      const tierLabel = getSeasonalEventTierLabel(day, lvl);
      const dist = Math.abs(idx - focusIdx);

      const specIcons: string[] = [];
      if ((lvl.maxHearts ?? 0) > 0) specIcons.push('♥');
      if ((lvl.maxRainbows ?? 0) > 0) specIcons.push('🌈');
      if ((lvl.maxHidden ?? 0) > 0) specIcons.push('?');
      if ((lvl.maxLocked ?? 0) > 0) specIcons.push('🔒');

      const boardMeta = buildEventBoardMeta(ev, editionYear, lvl, tierLabel);
      const userRun: LeaderboardUserRun | null = done
        ? { score: done.bestScore, stars: done.bestStars, maxStreak: done.bestMaxStreak }
        : null;
      const rankSummary =
        unlocked && userRun
          ? this.leaderboard.getUserRankSummary({
              meta: boardMeta,
              playerName: prog.playerName,
              userRun,
            })
          : null;

      const card = createSquareArchiveCard({
        badgeLeft: `DAY ${String(day).padStart(2, '0')}`,
        badgeRight: `${lvl.grid} · ${tierLabel}`,
        statusText: done ? '★'.repeat(Math.max(1, done.bestStars)) : unlocked ? 'OPEN' : '🔒',
        statusClass: done ? 'gallery-star' : unlocked ? 'gallery-play-chip' : 'gallery-lock-chip',
        title: lvl.name,
        scoreLabel: done ? `${done.bestScore.toLocaleString()} pts` : `${lvl.pearls} pearls`,
        stitches: lvl.stitches,
        themeId: ev.themeId,
        completed: Boolean(done),
        stars: done ? Math.max(1, Math.min(3, done.bestStars)) : undefined,
        current: isTodayDoor,
        locked: !unlocked,
        lockOverlayText: `🔒 ${formatEventUnlockLabel(ev, day)}`,
        paletteDots: lvl.colors.map((cIdx) => (pal[cIdx] ?? pal[0]).hex),
        footerRightText: specIcons.length > 0 ? specIcons.join(' ') : lvl.noBlockers ? 'No Blockers' : 'Festive Pearls',
        footerRightClass: specIcons.length > 0 ? 'square-card-specials' : 'square-card-sub',
        rankChip: unlocked
          ? {
              label: rankSummary
                ? rankSummary.rank === 1
                  ? '👑 #1'
                  : `🏆 #${rankSummary.rank}`
                : '🏆 Ranks',
              tier: rankSummary ? rankSummary.tier : 'browse',
              ariaLabel: rankSummary
                ? `View Day ${day} ${lvl.name} leaderboard, ranked number ${rankSummary.rank}`
                : `View Day ${day} ${lvl.name} leaderboard`,
              onClick: () => {
                this.soundscape.unlock();
                this.soundscape.playUiTap(this.host.getHapticsEnabled());
                this.host.onOpenLeaderboard({
                  meta: boardMeta,
                  userRun,
                  onPlayLevel: () => this.host.onLaunchEventLevel(ev.id, day),
                });
              },
            }
          : undefined,
        dataset: { eventId: ev.id, eventDay: String(day), locked: unlocked ? 'false' : 'true' },
        previewCacheKey: `ev-${ev.id}-${day}`,
        onRegisterDeferredPreview:
          dist <= 4
            ? undefined
            : (hydrate) => {
                deferredHydrates.push({ dist, fn: hydrate });
              },
        onClick: (btn) => {
          this.soundscape.unlock();
          if (!unlocked) {
            btn.classList.remove('locked-shake');
            void btn.offsetWidth;
            btn.classList.add('locked-shake');
            this.soundscape.playUiTap(this.host.getHapticsEnabled());
            return;
          }
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.host.onLaunchEventLevel(ev.id, day);
        },
      });
      frag.append(card);
    });

    this.eventsGridEl.append(frag);

    if (deferredHydrates.length > 0) {
      deferredHydrates.sort((a, b) => a.dist - b.dist);
      let cursor = 0;
      const pump = () => {
        const end = Math.min(cursor + 8, deferredHydrates.length);
        for (; cursor < end; cursor++) {
          deferredHydrates[cursor].fn();
        }
        if (cursor < deferredHydrates.length) {
          this.previewHydrateRaf = requestAnimationFrame(pump);
        } else {
          this.previewHydrateRaf = 0;
        }
      };
      this.previewHydrateRaf = requestAnimationFrame(pump);
    }
  }

  scrollEventsToLatestOpen(): void {
    if (!this.eventsGridEl || !this.eventsSheet) return;
    const sheet = this.eventsSheet;
    const targetCard =
      (this.eventsGridEl.querySelector('.square-level-card.is-current') as HTMLElement | null) ??
      (this.eventsGridEl.querySelector('.square-level-card[data-locked="false"]:not(.is-completed)') as HTMLElement | null);
    if (!targetCard || Number(targetCard.dataset.eventDay ?? '1') <= 2) {
      sheet.scrollTop = 0;
      return;
    }
    const centerOnCard = () => {
      const sheetRect = sheet.getBoundingClientRect();
      const cardRect = targetCard.getBoundingClientRect();
      if (sheetRect.height > 0 && cardRect.height > 0) {
        const desired = sheet.scrollTop + (cardRect.top - sheetRect.top) - (sheetRect.height - cardRect.height) * 0.45;
        sheet.scrollTop = Math.max(0, Math.round(desired));
      } else {
        targetCard.scrollIntoView({ behavior: 'instant', block: 'center' });
      }
    };
    centerOnCard();
    requestAnimationFrame(centerOnCard);
  }

  renderGalleryUi(): void {
    const prog = this.gallery.getSnapshot();
    const activeCh = this.getCampaignById(this.activeGalleryChapter);

    if (this.gallerySheet) {
      this.gallerySheet.dataset.viewTheme = String(activeCh.themeId);
    }
    if (this.galleryTopBtn) {
      this.galleryTopBtn.dataset.viewTheme = String(activeCh.themeId);
    }
    if (this.galleryEyebrowEl) {
      this.galleryEyebrowEl.textContent = `${this.levelsCatalog.chapters.length} CAMPAIGNS · ${this.levelsCatalog.levels.length} LEVELS`;
    }

    if (this.chapterTabsEl) {
      this.chapterTabsEl.innerHTML = '';
      this.levelsCatalog.chapters.forEach((ch) => {
        const theme = VISUAL_THEMES[ch.themeId] ?? VISUAL_THEMES[0];
        const chProg = this.gallery.getChapterCompletion(ch.id, ch.levelIds);
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = `chapter-tab${this.activeGalleryChapter === ch.id ? ' is-active' : ''}`;
        tab.dataset.chapterId = String(ch.id);
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', this.activeGalleryChapter === ch.id ? 'true' : 'false');

        const orb = document.createElement('span');
        orb.className = 'chapter-tab-orb';
        orb.style.background = theme.swatchGradient;

        const lbl = document.createElement('span');
        lbl.textContent = ch.shortName;

        const cnt = document.createElement('span');
        cnt.className = 'gallery-meta';
        cnt.textContent = `${chProg.done}/${chProg.total}`;

        tab.append(orb, lbl, cnt);
        tab.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.activeGalleryChapter = ch.id;
          this.gallery.setSelectedCampaign(ch.id);
          this.host.onSelectCampaignTheme(ch.themeId);
          this.refreshStartMenuCopy();
          this.renderGalleryUi();
          this.scrollGalleryToFrontier();
        });
        this.chapterTabsEl!.append(tab);
      });
    }

    const chProg = this.gallery.getChapterCompletion(activeCh.id, activeCh.levelIds);
    const chStars = this.gallery.getCampaignStars(activeCh.levelIds);
    const frontierId = this.gallery.getCampaignFrontierLevel(activeCh.levelIds);

    if (this.chapterBannerTitle) this.chapterBannerTitle.textContent = activeCh.name;
    if (this.chapterBannerSub) this.chapterBannerSub.textContent = activeCh.subtitle;
    if (this.chapterBannerProgress) this.chapterBannerProgress.textContent = `${chProg.done}/${chProg.total}`;
    if (this.chapterBannerStars) this.chapterBannerStars.textContent = `★ ${chStars.earned}/${chStars.total}`;
    if (this.chapterProgressBar) {
      const pct = chProg.total > 0 ? Math.round((chProg.done / chProg.total) * 100) : 0;
      this.chapterProgressBar.style.width = `${pct}%`;
    }

    if (!this.galleryGridEl) return;
    this.cancelPreviewHydration();
    this.galleryGridEl.innerHTML = '';

    const pal = getThemePalette(activeCh.themeId);
    const chapterLevels = this.levelsCatalog.levels.filter((l) => l.chapter === activeCh.id);
    const tierMeta: ReadonlyArray<{ pill: string; heading: string; sub: string }> = [
      { pill: '5×5', heading: 'TIER 1 · 5×5', sub: 'Warm-Up & ♥ Intro' },
      { pill: '6×5', heading: 'TIER 2 · 6×5', sub: 'Expanded Loom' },
      { pill: '6×6', heading: 'TIER 3 · 6×6', sub: 'Fun Shape · 🌈 Intro' },
      { pill: '7×6', heading: 'TIER 4 · 7×6', sub: 'Six-Color Ramp' },
      { pill: '7×7', heading: 'TIER 5 · 7×7', sub: 'Fun Shape · ? Intro' },
      { pill: '8×6', heading: 'TIER 6 · 8×6', sub: 'Wide Corridors' },
      { pill: '8×7', heading: 'TIER 7 · 8×7', sub: '🔒 Locked Intro' },
      { pill: '8×8 I', heading: 'TIER 8 · 8×8 STANDARD', sub: 'Fun Shape · Full Suite' },
      { pill: '8×8 II', heading: 'TIER 9 · 8×8 EXPERT', sub: 'Fun Shape · Expert' },
      { pill: '8×8 III', heading: 'TIER 10 · 8×8 MASTER', sub: 'Fun Shape · Grand 64' },
      { pill: '8×8 🔥', heading: 'TIER 11 · 8×8 HARDCORE', sub: 'Crucible · Dense Specials' },
    ];

    const tierCount = Math.ceil(chapterLevels.length / 5);
    const frontierPosInCamp = Math.max(0, activeCh.levelIds.indexOf(frontierId));
    const frontierTierIdx = Math.floor(frontierPosInCamp / 5);

    if (this.chapterTierPillsEl) {
      this.chapterTierPillsEl.innerHTML = '';
      for (let t = 0; t < tierCount; t++) {
        const slice = chapterLevels.slice(t * 5, (t + 1) * 5);
        const doneInTier = slice.filter((l) => Boolean(prog.completedCurated[l.id])).length;
        const meta = tierMeta[t] ?? {
          pill: slice[0]?.grid ?? `T${t + 1}`,
          heading: `TIER ${t + 1} · ${slice[0]?.grid ?? ''}`,
          sub: '',
        };
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `tier-pill${t === frontierTierIdx ? ' is-frontier' : ''}${doneInTier === slice.length && slice.length > 0 ? ' is-done' : ''}${t === 10 ? ' is-hardcore' : ''}`;
        pill.dataset.tierIdx = String(t);

        const lbl = document.createElement('span');
        lbl.textContent = meta.pill;

        const cnt = document.createElement('span');
        cnt.className = 'tier-pill-count';
        cnt.textContent = doneInTier === slice.length && slice.length > 0 ? '✓' : `${doneInTier}/${slice.length}`;

        pill.append(lbl, cnt);
        pill.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          const anchor = this.galleryGridEl?.querySelector(`[data-tier-anchor="${t}"]`);
          anchor?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        this.chapterTierPillsEl.append(pill);
      }
    }

    const deferredHydrates: Array<{ dist: number; fn: () => void }> = [];
    const frag = document.createDocumentFragment();

    chapterLevels.forEach((lvl, idxInCamp) => {
      if (idxInCamp % 5 === 0) {
        const t = Math.floor(idxInCamp / 5);
        const slice = chapterLevels.slice(idxInCamp, idxInCamp + 5);
        const doneInTier = slice.filter((l) => Boolean(prog.completedCurated[l.id])).length;
        const tierCleared = doneInTier === slice.length && slice.length > 0;
        const meta = tierMeta[t] ?? {
          pill: lvl.grid,
          heading: `TIER ${t + 1} · ${lvl.grid}`,
          sub: '',
        };

        const divider = document.createElement('div');
        divider.className = `gallery-tier-divider${t === frontierTierIdx ? ' is-active-tier' : ''}${tierCleared ? ' is-done' : ''}${t === 10 ? ' is-hardcore' : ''}`;
        divider.dataset.tierAnchor = String(t);

        const leftRule = document.createElement('span');
        leftRule.className = 'tier-divider-rule';
        leftRule.setAttribute('aria-hidden', 'true');

        const pillWrap = document.createElement('div');
        pillWrap.className = 'tier-divider-pill';

        const topRow = document.createElement('div');
        topRow.className = 'tier-divider-top';

        const badgeSpan = document.createElement('span');
        badgeSpan.className = 'tier-divider-badge';
        badgeSpan.textContent = meta.heading;

        const progSpan = document.createElement('span');
        progSpan.className = 'tier-divider-prog';
        progSpan.textContent = tierCleared ? '✓ 5/5' : `${doneInTier}/${slice.length}`;

        topRow.append(badgeSpan, progSpan);

        const subSpan = document.createElement('span');
        subSpan.className = 'tier-divider-sub';
        subSpan.textContent = meta.sub;

        pillWrap.append(topRow, subSpan);

        const rightRule = document.createElement('span');
        rightRule.className = 'tier-divider-rule';
        rightRule.setAttribute('aria-hidden', 'true');

        divider.append(leftRule, pillWrap, rightRule);
        frag.append(divider);
      }

      const done = prog.completedCurated[lvl.id];
      const unlocked = this.gallery.isLevelUnlocked(lvl.id, activeCh.levelIds);
      const isCurrent = unlocked && !done && lvl.id === frontierId;
      const tierLabel = getLevelTierLabel(lvl);
      const distFromFrontier = Math.abs(idxInCamp - frontierPosInCamp);

      const specIcons: string[] = [];
      if ((lvl.maxHearts ?? 0) > 0) specIcons.push('♥');
      if ((lvl.maxRainbows ?? 0) > 0) specIcons.push('🌈');
      if ((lvl.maxHidden ?? 0) > 0) specIcons.push('?');
      if ((lvl.maxLocked ?? 0) > 0) specIcons.push('🔒');

      const boardMeta = buildCuratedBoardMeta(lvl, activeCh.name, idxInCamp, tierLabel);
      const userRun: LeaderboardUserRun | null = done
        ? { score: done.bestScore, stars: done.bestStars, maxStreak: done.bestMaxStreak }
        : null;
      const rankSummary =
        unlocked && userRun
          ? this.leaderboard.getUserRankSummary({
              meta: boardMeta,
              playerName: prog.playerName,
              userRun,
            })
          : null;

      const card = createSquareArchiveCard({
        badgeLeft: `LVL ${String(idxInCamp + 1).padStart(2, '0')}`,
        badgeRight: `${lvl.grid} · ${tierLabel}`,
        statusText: done ? '★'.repeat(Math.max(1, done.bestStars)) : isCurrent ? 'PLAY' : '🔒',
        statusClass: done ? 'gallery-star' : isCurrent ? 'gallery-play-chip' : 'gallery-lock-chip',
        title: lvl.name,
        scoreLabel: done ? `${done.bestScore.toLocaleString()} pts` : `${lvl.pearls} pearls`,
        stitches: lvl.stitches,
        themeId: activeCh.themeId,
        completed: Boolean(done),
        stars: done ? Math.max(1, Math.min(3, done.bestStars)) : undefined,
        current: isCurrent,
        locked: !unlocked,
        lockOverlayText: `🔒 Clear Level ${idxInCamp}`,
        paletteDots: lvl.colors.map((cIdx) => (pal[cIdx] ?? pal[0]).hex),
        footerRightText: specIcons.length > 0 ? specIcons.join(' ') : lvl.noBlockers ? 'No Blockers' : 'Classic Pearls',
        footerRightClass: specIcons.length > 0 ? 'square-card-specials' : 'square-card-sub',
        rankChip: unlocked
          ? {
              label: rankSummary
                ? rankSummary.rank === 1
                  ? '👑 #1'
                  : `🏆 #${rankSummary.rank}`
                : '🏆 Ranks',
              tier: rankSummary ? rankSummary.tier : 'browse',
              ariaLabel: rankSummary
                ? `View ${lvl.name} leaderboard, ranked number ${rankSummary.rank}`
                : `View ${lvl.name} leaderboard`,
              onClick: () => {
                this.soundscape.unlock();
                this.soundscape.playUiTap(this.host.getHapticsEnabled());
                this.host.onOpenLeaderboard({
                  meta: boardMeta,
                  userRun,
                  onPlayLevel: () => this.host.onLaunchCurated(lvl.id),
                });
              },
            }
          : undefined,
        dataset: { levelIndex: String(lvl.id), locked: unlocked ? 'false' : 'true' },
        previewCacheKey: `lvl-${lvl.id}`,
        onRegisterDeferredPreview:
          distFromFrontier <= 4
            ? undefined
            : (hydrate) => {
                deferredHydrates.push({ dist: distFromFrontier, fn: hydrate });
              },
        onClick: (btn) => {
          this.soundscape.unlock();
          if (!unlocked) {
            btn.classList.remove('locked-shake');
            void btn.offsetWidth;
            btn.classList.add('locked-shake');
            this.soundscape.playUiTap(this.host.getHapticsEnabled());
            return;
          }
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.host.onLaunchCurated(lvl.id);
        },
      });
      frag.append(card);
    });

    this.galleryGridEl.append(frag);

    // Warm remaining offscreen bitmap previews radially outward from current level in smooth 8-card frames!
    if (deferredHydrates.length > 0) {
      deferredHydrates.sort((a, b) => a.dist - b.dist);
      let cursor = 0;
      const pump = () => {
        const end = Math.min(cursor + 8, deferredHydrates.length);
        for (; cursor < end; cursor++) {
          deferredHydrates[cursor].fn();
        }
        if (cursor < deferredHydrates.length) {
          this.previewHydrateRaf = requestAnimationFrame(pump);
        } else {
          this.previewHydrateRaf = 0;
        }
      };
      this.previewHydrateRaf = requestAnimationFrame(pump);
    }
  }

  /** Always positions Level Select directly at the campaign's current active level card! */
  scrollGalleryToFrontier(): void {
    if (!this.galleryGridEl || !this.gallerySheet) return;
    const sheet = this.gallerySheet;
    const targetCard =
      (this.galleryGridEl.querySelector('.square-level-card.is-current') as HTMLElement | null) ??
      (this.galleryGridEl.querySelector('.square-level-card:last-of-type') as HTMLElement | null);
    if (!targetCard) return;

    const posInCamp = Number(targetCard.dataset.levelIndex ?? '0') % 55;
    const centerOnCard = () => {
      if (posInCamp === 0) {
        sheet.scrollTop = 0;
      } else {
        const sheetRect = sheet.getBoundingClientRect();
        const cardRect = targetCard.getBoundingClientRect();
        if (sheetRect.height > 0 && cardRect.height > 0) {
          const desired = sheet.scrollTop + (cardRect.top - sheetRect.top) - (sheetRect.height - cardRect.height) * 0.5;
          sheet.scrollTop = Math.max(0, Math.round(desired));
        } else {
          targetCard.scrollIntoView({ behavior: 'instant', block: 'center' });
        }
      }
      this.syncGalleryTopFab();
    };

    // Run immediately AND confirm on next layout frame so iOS Safari never drops scroll position when unhiding!
    centerOnCard();
    requestAnimationFrame(centerOnCard);
  }

  renderDailyLibraryUi(): void {
    const today = getTodayDateKey();
    const dailyTheme = getDailyThemeForDateKey(today.keyNum);
    const history = this.gallery.getDailyHistory();
    const todayRec = history.find((d) => d.dateKey === today.keyNum) ?? null;
    const doneToday = Boolean(todayRec);
    const playerName = this.gallery.getPlayerName();

    if (this.dailyLibEyebrowEl) {
      this.dailyLibEyebrowEl.textContent = `${history.length} DAILY STITCH${history.length === 1 ? '' : 'ES'} SAVED`;
    }
    if (this.dailyLibTodayTitle) this.dailyLibTodayTitle.textContent = `Today · ${today.label}`;
    if (this.dailyLibTodaySub) {
      this.dailyLibTodaySub.textContent = doneToday
        ? `✦ Completed · ${dailyTheme.name} (6×6)`
        : `${dailyTheme.name} · 6×6 · ♥ 🌈`;
    }
    if (this.dailyLibPlayTodayBtn) {
      this.dailyLibPlayTodayBtn.textContent = doneToday ? 'Replay Today' : 'Play Today';
    }

    const dailyRanksBtn = document.getElementById('btn-daily-lib-ranks');
    if (dailyRanksBtn) {
      const todayMeta = buildDailyBoardMeta(
        today.keyNum,
        today.label,
        dailyTheme.id,
        dailyTheme.name,
        todayRec?.pearls ?? 32,
        todayRec?.grid ?? '6×6',
      );
      const todaySummary = todayRec
        ? this.leaderboard.getUserRankSummary({
            meta: todayMeta,
            playerName,
            userRun: {
              score: todayRec.bestScore,
              stars: todayRec.bestStars,
              maxStreak: todayRec.bestMaxStreak,
            },
          })
        : null;
      dailyRanksBtn.className = `card-rank-btn is-${todaySummary ? todaySummary.tier : 'browse'} daily-hero-rank-btn`;
      dailyRanksBtn.textContent = todaySummary
        ? todaySummary.rank === 1
          ? '👑 #1'
          : `🏆 #${todaySummary.rank}`
        : '🏆 Ranks';
    }

    if (!this.dailyLibraryGridEl) return;
    this.dailyLibraryGridEl.innerHTML = '';

    if (history.length === 0) {
      this.dailyLibraryGridEl.append(
        createEmptyArchiveCard(
          '✦',
          'No Daily Stitches Yet',
          "Complete today's Daily Stitch and your finished embroidery will appear here to admire or replay anytime.",
        ),
      );
      return;
    }

    for (const rec of history) {
      const theme = VISUAL_THEMES[rec.theme] ?? VISUAL_THEMES[0];
      const dailyMeta = buildDailyBoardMeta(rec.dateKey, rec.dateLabel, rec.theme, theme.name, rec.pearls, rec.grid);
      const userRun: LeaderboardUserRun = {
        score: rec.bestScore,
        stars: rec.bestStars,
        maxStreak: rec.bestMaxStreak,
      };
      const summary = this.leaderboard.getUserRankSummary({ meta: dailyMeta, playerName, userRun });
      const card = createSquareArchiveCard({
        badgeLeft: rec.dateLabel,
        badgeRight: `${theme.shortName} · ${rec.grid}`,
        statusText: '★'.repeat(Math.max(1, rec.bestStars)),
        statusClass: 'gallery-star',
        title: `Daily #${rec.dateKey}`,
        scoreLabel: `${rec.bestScore.toLocaleString()} pts`,
        stitches: rec.stitches,
        themeId: rec.theme,
        completed: true,
        stars: Math.max(1, Math.min(3, rec.bestStars)),
        previewCacheKey: `daily-${rec.dateKey}-${rec.theme}`,
        footerLeftSub: `${rec.pearls} pearls · Best ${rec.bestMaxStreak}× streak`,
        footerRightText: 'REPLAY',
        footerRightClass: 'gallery-play-chip',
        rankChip: summary
          ? {
              label: summary.rank === 1 ? '👑 #1' : `🏆 #${summary.rank}`,
              tier: summary.tier,
              ariaLabel: `View Daily ${rec.dateLabel} leaderboard, ranked number ${summary.rank}`,
              onClick: () => {
                this.soundscape.unlock();
                this.soundscape.playUiTap(this.host.getHapticsEnabled());
                this.host.onOpenLeaderboard({
                  meta: dailyMeta,
                  userRun,
                  onPlayLevel: () => this.host.onLaunchDaily(rec.dateKey),
                });
              },
            }
          : undefined,
        dataset: { dailyDateKey: String(rec.dateKey) },
        onClick: () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.host.onLaunchDaily(rec.dateKey);
        },
      });
      this.dailyLibraryGridEl.append(card);
    }
  }

  renderRandomStudioUi(): void {
    const stylePref = this.gallery.getRandomStylePref();
    const diffPref = this.gallery.getSeedDifficulty();
    const diffDef = SEED_DIFFICULTIES[diffPref] ?? SEED_DIFFICULTIES[1];
    const history = this.gallery.getRandomHistory();

    if (this.randomSheet) {
      const viewTheme = stylePref >= 0 ? stylePref : this.gallery.getSelectedCampaign();
      this.randomSheet.dataset.viewTheme = String(viewTheme);
    }
    if (this.randomStartBadge) {
      const styleName = stylePref < 0 ? 'RANDOM STYLE' : (VISUAL_THEMES[stylePref]?.shortName.toUpperCase() ?? 'JEWEL');
      this.randomStartBadge.textContent = `${styleName} · ${diffDef.name.toUpperCase()} ${diffDef.grid}`;
    }

    if (this.randomStylePickerEl) {
      this.randomStylePickerEl.innerHTML = '';
      const options = [
        { id: -1, label: 'Auto', grad: 'conic-gradient(from 0deg, #ff3b8d, #ffd83d, #2ce8a2, #29b6ff, #ff3b8d)' },
        ...VISUAL_THEMES.slice(0, 4).map((t) => ({ id: t.id, label: t.shortName, grad: t.swatchGradient })),
      ];
      for (const opt of options) {
        const isAct = opt.id === stylePref;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `style-pill-btn${isAct ? ' is-active' : ''}`;
        btn.dataset.randomStyle = String(opt.id);
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', isAct ? 'true' : 'false');

        const orb = document.createElement('span');
        orb.className = 'chapter-tab-orb';
        orb.style.background = opt.grad;

        const lbl = document.createElement('span');
        lbl.textContent = opt.label;

        btn.append(orb, lbl);
        btn.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.gallery.setRandomStylePref(opt.id);
          this.renderRandomStudioUi();
        });
        this.randomStylePickerEl.append(btn);
      }
    }

    if (this.seedDiffPickerEl) {
      this.seedDiffPickerEl.innerHTML = '';
      SEED_DIFFICULTIES.forEach((tier) => {
        const isAct = tier.id === diffPref;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `seed-diff-pill${isAct ? ' is-active' : ''}`;
        pill.dataset.seedDifficulty = String(tier.id);
        pill.setAttribute('role', 'radio');
        pill.setAttribute('aria-checked', isAct ? 'true' : 'false');

        const nSpan = document.createElement('span');
        nSpan.className = 'seed-diff-name';
        nSpan.textContent = tier.name;

        const gSpan = document.createElement('span');
        gSpan.className = 'seed-diff-grid';
        gSpan.textContent = tier.grid;

        const iSpan = document.createElement('span');
        iSpan.className = 'seed-diff-icons';
        iSpan.textContent = tier.specials;

        pill.append(nSpan, gSpan, iSpan);
        pill.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.gallery.setSeedDifficulty(tier.id);
          this.refreshStartMenuCopy();
          this.renderRandomStudioUi();
        });
        this.seedDiffPickerEl!.append(pill);
      });
    }

    if (this.randomArchiveHeading) {
      this.randomArchiveHeading.textContent = `COMPLETED RANDOM PATTERNS (${history.length})`;
    }
    if (!this.randomHistoryGridEl) return;
    this.randomHistoryGridEl.innerHTML = '';

    if (history.length === 0) {
      this.randomHistoryGridEl.append(
        createEmptyArchiveCard(
          '❖',
          'Your Random Archive',
          'Pick a style and difficulty above (or type any seed) to play—completed embroideries are saved here.',
        ),
      );
      return;
    }

    for (const rec of history) {
      const theme = VISUAL_THEMES[rec.theme] ?? VISUAL_THEMES[0];
      const tier = SEED_DIFFICULTIES[rec.difficulty] ?? SEED_DIFFICULTIES[1];
      const card = createSquareArchiveCard({
        badgeLeft: tier.name.toUpperCase(),
        badgeRight: `${theme.shortName} · ${rec.grid}`,
        statusText: '★'.repeat(Math.max(1, rec.bestStars)),
        statusClass: 'gallery-star',
        title: `Seed #${rec.seed}`,
        scoreLabel: `${rec.bestScore.toLocaleString()} pts`,
        stitches: rec.stitches,
        themeId: rec.theme,
        completed: true,
        stars: Math.max(1, Math.min(3, rec.bestStars)),
        previewCacheKey: `rand-${rec.seed}-${rec.difficulty}-${rec.theme}`,
        footerLeftSub: `${rec.pearls} pearls · ${rec.completedAt}`,
        footerRightText: 'REPLAY',
        footerRightClass: 'gallery-play-chip',
        dataset: { randomSeed: String(rec.seed) },
        onClick: () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.host.onLaunchRandom(rec.seed, rec.difficulty, rec.theme);
        },
      });
      this.randomHistoryGridEl.append(card);
    }
  }

  renderCustomBuilderUi(): void {
    const prefs = this.gallery.getCustomPrefs();
    const theme = VISUAL_THEMES[prefs.theme] ?? VISUAL_THEMES[0];
    const pal = getThemePalette(prefs.theme);

    if (this.customSheet) this.customSheet.dataset.viewTheme = String(prefs.theme);
    if (this.customSizeReadoutEl) this.customSizeReadoutEl.textContent = `${prefs.cols} × ${prefs.rows}`;
    if (this.customStartBadge) {
      this.customStartBadge.textContent = `${theme.shortName.toUpperCase()} · ${prefs.cols}×${prefs.rows} · ${prefs.colorCount} COLORS`;
    }

    if (this.customStylePickerEl) {
      this.customStylePickerEl.innerHTML = '';
      VISUAL_THEMES.slice(0, 4).forEach((t) => {
        const isAct = t.id === prefs.theme;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `style-pill-btn${isAct ? ' is-active' : ''}`;
        btn.dataset.customTheme = String(t.id);
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', isAct ? 'true' : 'false');

        const orb = document.createElement('span');
        orb.className = 'chapter-tab-orb';
        orb.style.background = t.swatchGradient;

        const lbl = document.createElement('span');
        lbl.textContent = t.shortName;

        btn.append(orb, lbl);
        btn.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.gallery.updateCustomPrefs({ theme: t.id });
          this.refreshStartMenuCopy();
          this.renderCustomBuilderUi();
        });
        this.customStylePickerEl!.append(btn);
      });
    }

    const renderSegRow = (
      container: HTMLElement | null,
      min: number,
      max: number,
      current: number,
      dataKey: 'customCols' | 'customRows' | 'customColors',
      onPick: (val: number) => void,
    ) => {
      if (!container) return;
      container.innerHTML = '';
      for (let v = min; v <= max; v++) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `seg-btn${current === v ? ' is-active' : ''}`;
        btn.dataset[dataKey] = String(v);
        btn.textContent = String(v);
        btn.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          onPick(v);
          this.refreshStartMenuCopy();
          this.renderCustomBuilderUi();
        });
        container.append(btn);
      }
    };

    renderSegRow(this.customColsPickerEl, 5, 8, prefs.cols, 'customCols', (cols) => this.gallery.updateCustomPrefs({ cols }));
    renderSegRow(this.customRowsPickerEl, 5, 8, prefs.rows, 'customRows', (rows) => this.gallery.updateCustomPrefs({ rows }));
    renderSegRow(this.customColorsPickerEl, 3, 6, prefs.colorCount, 'customColors', (colorCount) =>
      this.gallery.updateCustomPrefs({ colorCount }),
    );

    if (this.customColorPreviewEl) {
      this.customColorPreviewEl.innerHTML = '';
      for (let i = 0; i < prefs.colorCount; i++) {
        const d = document.createElement('span');
        d.className = 'gallery-dot';
        d.style.backgroundColor = (pal[i] ?? pal[0]).hex;
        this.customColorPreviewEl.append(d);
      }
    }

    if (this.customSpecialsPickerEl) {
      this.customSpecialsPickerEl.innerHTML = '';
      const defs: Array<{ key: keyof Pick<CustomModePrefs, 'hearts' | 'rainbows' | 'hidden' | 'locked'>; icon: string; name: string; sub: string }> = [
        { key: 'hearts', icon: '♥', name: 'Hearts', sub: 'Early bonus pts' },
        { key: 'rainbows', icon: '🌈', name: 'Rainbows', sub: 'Wild color match' },
        { key: 'hidden', icon: '?', name: 'Hidden', sub: 'Reveals when active' },
        { key: 'locked', icon: '🔒', name: 'Locked', sub: 'Clear 4 adjacent' },
      ];
      for (const d of defs) {
        const on = prefs[d.key];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `special-toggle-card${on ? ' is-on' : ''}`;
        btn.dataset.customSpecial = d.key;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.innerHTML =
          `<span class="special-toggle-icon" aria-hidden="true">${d.icon}</span>` +
          `<div><strong>${d.name}</strong><span>${on ? d.sub : 'Off'}</span></div>`;
        btn.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.gallery.updateCustomPrefs({ [d.key]: !on });
          this.renderCustomBuilderUi();
        });
        this.customSpecialsPickerEl.append(btn);
      }
    }

    const customHistory = this.gallery.getCustomHistory();
    if (this.customArchiveHeading) {
      this.customArchiveHeading.textContent = `COMPLETED CUSTOM PATTERNS (${customHistory.length})`;
    }
    if (!this.customHistoryGridEl) return;
    this.customHistoryGridEl.innerHTML = '';

    if (customHistory.length === 0) {
      this.customHistoryGridEl.append(
        createEmptyArchiveCard(
          '✦',
          'Your Custom Collection',
          'Design your own board above—every custom embroidery you complete will be saved here to admire or replay.',
        ),
      );
      return;
    }

    for (const rec of customHistory) {
      const recTheme = VISUAL_THEMES[rec.theme] ?? VISUAL_THEMES[0];
      const specIcons: string[] = [];
      if ((rec.specialMask & SPECIAL_MASK.HEART) !== 0) specIcons.push('♥');
      if ((rec.specialMask & SPECIAL_MASK.RAINBOW) !== 0) specIcons.push('🌈');
      if ((rec.specialMask & SPECIAL_MASK.HIDDEN) !== 0) specIcons.push('?');
      if ((rec.specialMask & SPECIAL_MASK.LOCKED) !== 0) specIcons.push('🔒');

      const card = createSquareArchiveCard({
        badgeLeft: rec.grid,
        badgeRight: `${recTheme.shortName} · ${rec.colorCount}c${specIcons.length > 0 ? ` · ${specIcons.join('')}` : ''}`,
        statusText: '★'.repeat(Math.max(1, rec.bestStars)),
        statusClass: 'gallery-star',
        title: `Custom #${rec.seed}`,
        scoreLabel: `${rec.bestScore.toLocaleString()} pts`,
        stitches: rec.stitches,
        themeId: rec.theme,
        completed: true,
        stars: Math.max(1, Math.min(3, rec.bestStars)),
        previewCacheKey: `cust-${rec.seed}-${rec.cols}x${rec.rows}-${rec.theme}`,
        footerLeftSub: `${rec.pearls} pearls · ${rec.completedAt}`,
        footerRightText: 'REPLAY',
        footerRightClass: 'gallery-play-chip',
        dataset: { customSeed: String(rec.seed) },
        onClick: () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.host.onLaunchCustom({
            seed: rec.seed,
            theme: rec.theme,
            cols: rec.cols,
            rows: rec.rows,
            colorCount: rec.colorCount,
            specialMask: rec.specialMask,
          });
        },
      });
      this.customHistoryGridEl.append(card);
    }
  }
}
