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
import { getCheapestLockedPrice } from '../cosmetics';
import {
  EmbroideryGalleryStore,
  getTodayDateKey,
  type CustomModePrefs,
} from '../gallery';
import { formatNumber, t } from '../i18n';
import {
  buildCuratedBoardMeta,
  buildDailyBoardMeta,
  buildEventBoardMeta,
  extractInitials,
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
import { createPearlAvatar } from './avatar';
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
  | 'leaderboard'
  | 'boutique';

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
  readonly boutiqueSheet = document.getElementById('overlay-boutique');

  // Start menu dynamic labels
  private readonly menuProfileBtn = document.getElementById('btn-menu-profile');
  private readonly menuProfileAvatar = document.getElementById('menu-profile-avatar');
  private readonly menuProfileName = document.getElementById('menu-profile-name');
  private readonly menuProfileStars = document.getElementById('menu-profile-stars');
  private readonly menuProfileDot = document.getElementById('menu-profile-dot');
  private readonly menuChapterLabel = document.getElementById('menu-chapter-label');
  private readonly menuSeasonalBtn = document.getElementById('btn-mode-seasonal');
  private readonly menuSeasonalBadge = document.getElementById('menu-seasonal-badge');
  private readonly menuSeasonalMain = document.getElementById('menu-seasonal-main');
  private readonly menuSeasonalMeta = document.getElementById('menu-seasonal-meta');
  private readonly settingsEventsSub = document.getElementById('settings-events-sub');
  private readonly settingsEventsCard = document.getElementById('settings-events-card');
  private readonly settingsAdvancedLabel = document.getElementById('settings-advanced-label');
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
    const boutiqueOpen = Boolean(this.boutiqueSheet && !this.boutiqueSheet.classList.contains('hidden'));
    const isVisible =
      !lbOpen &&
      !boutiqueOpen &&
      !this.gallerySheet.classList.contains('hidden') &&
      this.gallerySheet.scrollTop > 180;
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
    if (this.boutiqueSheet && !this.boutiqueSheet.classList.contains('hidden')) return 'boutique';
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
    this.boutiqueSheet?.classList.add('hidden');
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

    // Seasonal Event visibility: December only (Start Menu + Settings -> Advanced); hidden everywhere off-season
    const ev = this.getPrimarySeasonalEvent();
    if (ev) {
      const trustedNow = getTrustedNow();
      const inSeason = isSeasonalEventInSeason(ev, trustedNow);
      const editionYear = getEventEditionYear(trustedNow);
      const unlockedDays = getUnlockedEventDayCount(ev, trustedNow);
      const evProg = this.gallery.getEventProgress(ev.id, editionYear, ev.levels.length);

      this.menuSeasonalBtn?.classList.toggle('hidden', !inSeason);
      // December-only event: no off-season archive in Settings either.
      this.settingsEventsCard?.classList.toggle('hidden', !inSeason);
      this.settingsAdvancedLabel?.classList.toggle('hidden', !inSeason);
      if (this.menuSeasonalBadge) {
        this.menuSeasonalBadge.textContent = t('menu.seasonalBadge', { year: editionYear });
      }
      if (this.menuSeasonalMain) {
        this.menuSeasonalMain.textContent = ev.name;
      }
      if (this.menuSeasonalMeta) {
        if (unlockedDays >= ev.levels.length) {
          this.menuSeasonalMeta.textContent = t('menu.seasonalOpenAll', {
            total: ev.levels.length,
            done: evProg.done,
            stars: evProg.starsEarned,
          });
        } else {
          const remainingMs = getMsUntilNextEventDay(ev, trustedNow);
          this.menuSeasonalMeta.textContent =
            remainingMs !== null
              ? t('menu.seasonalDayMeta', {
                  day: unlockedDays,
                  total: ev.levels.length,
                  countdown: formatRemainingHoursMinutes(remainingMs),
                  done: evProg.done,
                })
              : t('menu.seasonalDayMetaNoTime', {
                  day: unlockedDays,
                  total: ev.levels.length,
                  done: evProg.done,
                });
        }
      }
      if (this.settingsEventsSub) {
        this.settingsEventsSub.textContent = inSeason
          ? t('settings.eventsSubInSeason', {
              name: ev.name,
              year: editionYear,
              open: unlockedDays,
              total: ev.levels.length,
              done: evProg.done,
            })
          : t('settings.eventsSubOffSeason', {
              name: ev.name,
              total: ev.levels.length,
              done: evProg.done,
            });
      }
    } else {
      this.menuSeasonalBtn?.classList.add('hidden');
      this.settingsEventsCard?.classList.add('hidden');
      this.settingsAdvancedLabel?.classList.add('hidden');
    }

    if (this.menuChapterLabel) {
      this.menuChapterLabel.textContent = t('menu.masteredBadge', {
        chapters: this.levelsCatalog.chapters.length,
        done: totalDone,
        total: this.levelsCatalog.levels.length,
      });
    }
    if (this.menuJourneyBadge) {
      this.menuJourneyBadge.textContent = allCompleted
        ? t('menu.journeyMasteredBadge', { name: ch.name.toUpperCase() })
        : t('menu.journeyLevelBadge', { name: ch.name.toUpperCase(), pos: frontierPos, total: chProg.total });
    }
    if (this.menuJourneyMain) {
      this.menuJourneyMain.textContent = allCompleted
        ? t('menu.journeyReplay', { name: frontierLvl.name })
        : t('menu.journeyPlay', { name: frontierLvl.name });
    }
    if (this.menuJourneyMeta) {
      this.menuJourneyMeta.textContent = frontierLvl.noBlockers
        ? t('menu.journeyMetaNoBlockers', { grid: frontierLvl.grid, tier: tierLabel })
        : t('menu.journeyMeta', { grid: frontierLvl.grid, tier: tierLabel, pearls: frontierLvl.pearls });
    }
    if (this.menuDailyBadge) {
      this.menuDailyBadge.textContent = t('menu.dailyBadge', { theme: dailyTheme.shortName.toUpperCase() });
    }
    if (this.menuDailyMeta) {
      this.menuDailyMeta.textContent = dailyDone ? t('menu.dailyCompleted', { date: today.label }) : today.label;
    }
    if (this.menuDailyLibMeta) {
      const cnt = prog.dailyHistory.length;
      this.menuDailyLibMeta.textContent =
        cnt === 1 ? t('menu.dailySavedOne') : t('menu.dailySavedMany', { count: cnt });
    }
    if (this.menuRandomMeta) {
      const diffName = t((['tier.easy', 'tier.medium', 'tier.hard', 'tier.hardcore'] as const)[diffDef.id] ?? 'tier.medium');
      this.menuRandomMeta.textContent = t('menu.randomMeta', {
        diff: diffName,
        grid: diffDef.grid,
        done: prog.randomHistory.length,
      });
    }
    if (this.menuCustomMeta) {
      this.menuCustomMeta.textContent =
        prog.customHistory.length > 0
          ? t('menu.customMetaDone', { cols: cp.cols, rows: cp.rows, done: prog.customHistory.length })
          : t('menu.customMetaColors', { cols: cp.cols, rows: cp.rows, colors: cp.colorCount });
    }
    if (this.menuGalleryLabel) {
      this.menuGalleryLabel.textContent = t('menu.galleryLabel', {
        done: totalDone,
        total: this.levelsCatalog.levels.length,
      });
    }

    // Start Menu Top-Left Profile & Star Wallet Pill
    const wallet = this.gallery.getStarWallet();
    const loadout = this.gallery.getAvatarLoadout();
    const playerName = this.gallery.getPlayerName();
    const cheapestLocked = getCheapestLockedPrice(this.gallery.getOwnedCosmetics(), getTrustedNow());
    const hasAffordable = cheapestLocked !== null && wallet.available >= cheapestLocked;

    if (this.menuProfileAvatar) {
      this.menuProfileAvatar.innerHTML = '';
      this.menuProfileAvatar.append(
        createPearlAvatar({
          initials: extractInitials(playerName),
          avatarColor: this.gallery.getAvatarColor(),
          avatarSkin: loadout.skin,
          avatarFrame: loadout.frame,
          avatarEmblem: loadout.emblem,
          size: 'xs',
        }),
      );
    }
    if (this.menuProfileName) {
      this.menuProfileName.textContent = playerName;
    }
    if (this.menuProfileStars) {
      this.menuProfileStars.textContent = `★ ${formatNumber(wallet.available)}`;
    }
    if (this.menuProfileDot) {
      this.menuProfileDot.classList.toggle('hidden', !hasAffordable);
    }
    if (this.menuProfileBtn) {
      this.menuProfileBtn.setAttribute(
        'aria-label',
        t('boutique.profileAria', { name: playerName, stars: formatNumber(wallet.available) }),
      );
    }
  }

  private formatEventsStatusText(
    ev: SeasonalEventDef,
    inSeason: boolean,
    unlockedDays: number,
    now: Date,
  ): string {
    if (!inSeason) {
      return t('events.offSeasonStatus', { count: ev.levels.length });
    }
    if (unlockedDays >= ev.levels.length) {
      return t('events.allOpenStatus', { count: ev.levels.length });
    }
    const remainingMs = getMsUntilNextEventDay(ev, now);
    const nextLabel =
      remainingMs !== null
        ? t('events.nextStageIn', { time: formatRemainingHoursMinutes(remainingMs) })
        : t('events.nextStageSoon');
    return unlockedDays === 1
      ? t('events.day1Status', { total: ev.levels.length, next: nextLabel })
      : t('events.daysStatus', { day: unlockedDays, next: nextLabel });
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
        ? t('events.eyebrowInSeason', { count: ev.levels.length })
        : t('events.eyebrowOffSeason', { count: ev.levels.length });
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
      { heading: t('events.week1'), sub: t('events.week1Sub') },
      { heading: t('events.week2'), sub: t('events.week2Sub') },
      { heading: t('events.week3'), sub: t('events.week3Sub') },
      { heading: t('events.week4'), sub: t('events.week4Sub') },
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
        badgeLeft: t('events.dayBadge', { num: String(day).padStart(2, '0') }),
        badgeRight: `${lvl.grid} · ${tierLabel}`,
        statusText: done ? '★'.repeat(Math.max(1, done.bestStars)) : unlocked ? t('events.openBadge') : '🔒',
        statusClass: done ? 'gallery-star' : unlocked ? 'gallery-play-chip' : 'gallery-lock-chip',
        title: lvl.name,
        scoreLabel: done
          ? t('common.pts', { score: formatNumber(done.bestScore) })
          : t('common.pearlsCount', { count: lvl.pearls }),
        stitches: lvl.stitches,
        themeId: ev.themeId,
        completed: Boolean(done),
        stars: done ? Math.max(1, Math.min(3, done.bestStars)) : undefined,
        current: isTodayDoor,
        locked: !unlocked,
        lockOverlayText: `🔒 ${formatEventUnlockLabel(ev, day)}`,
        paletteDots: lvl.colors.map((cIdx) => (pal[cIdx] ?? pal[0]).hex),
        footerRightText:
          specIcons.length > 0 ? specIcons.join(' ') : lvl.noBlockers ? t('common.noBlockers') : t('common.festivePearls'),
        footerRightClass: specIcons.length > 0 ? 'square-card-specials' : 'square-card-sub',
        rankChip: unlocked
          ? {
              label: rankSummary
                ? rankSummary.rank === 1
                  ? '👑 #1'
                  : `🏆 #${rankSummary.rank}`
                : t('common.ranks'),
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
      this.galleryEyebrowEl.textContent = t('gallery.eyebrow', {
        chapters: this.levelsCatalog.chapters.length,
        levels: this.levelsCatalog.levels.length,
      });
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
      { pill: '5×5', heading: t('gallery.tier1'), sub: t('gallery.tier1Sub') },
      { pill: '6×5', heading: t('gallery.tier2'), sub: t('gallery.tier2Sub') },
      { pill: '6×6', heading: t('gallery.tier3'), sub: t('gallery.tier3Sub') },
      { pill: '7×6', heading: t('gallery.tier4'), sub: t('gallery.tier4Sub') },
      { pill: '7×7', heading: t('gallery.tier5'), sub: t('gallery.tier5Sub') },
      { pill: '8×6', heading: t('gallery.tier6'), sub: t('gallery.tier6Sub') },
      { pill: '8×7', heading: t('gallery.tier7'), sub: t('gallery.tier7Sub') },
      { pill: '8×8 I', heading: t('gallery.tier8'), sub: t('gallery.tier8Sub') },
      { pill: '8×8 II', heading: t('gallery.tier9'), sub: t('gallery.tier9Sub') },
      { pill: '8×8 III', heading: t('gallery.tier10'), sub: t('gallery.tier10Sub') },
      { pill: '8×8 🔥', heading: t('gallery.tier11'), sub: t('gallery.tier11Sub') },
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
        badgeLeft: t('gallery.levelBadge', { num: String(idxInCamp + 1).padStart(2, '0') }),
        badgeRight: `${lvl.grid} · ${tierLabel}`,
        statusText: done ? '★'.repeat(Math.max(1, done.bestStars)) : isCurrent ? t('common.play') : '🔒',
        statusClass: done ? 'gallery-star' : isCurrent ? 'gallery-play-chip' : 'gallery-lock-chip',
        title: lvl.name,
        scoreLabel: done
          ? t('common.pts', { score: formatNumber(done.bestScore) })
          : t('common.pearlsCount', { count: lvl.pearls }),
        stitches: lvl.stitches,
        themeId: activeCh.themeId,
        completed: Boolean(done),
        stars: done ? Math.max(1, Math.min(3, done.bestStars)) : undefined,
        current: isCurrent,
        locked: !unlocked,
        lockOverlayText: t('gallery.clearPrev', { num: idxInCamp }),
        paletteDots: lvl.colors.map((cIdx) => (pal[cIdx] ?? pal[0]).hex),
        footerRightText:
          specIcons.length > 0 ? specIcons.join(' ') : lvl.noBlockers ? t('common.noBlockers') : t('common.classicPearls'),
        footerRightClass: specIcons.length > 0 ? 'square-card-specials' : 'square-card-sub',
        rankChip: unlocked
          ? {
              label: rankSummary
                ? rankSummary.rank === 1
                  ? '👑 #1'
                  : `🏆 #${rankSummary.rank}`
                : t('common.ranks'),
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
      const plural = history.length === 1 ? '' : this.gallery.getSettings().language === 'de' || document.documentElement.lang === 'de' ? 'E' : 'ES';
      this.dailyLibEyebrowEl.textContent = t('daily.eyebrow', { count: history.length, plural });
    }
    if (this.dailyLibTodayTitle) this.dailyLibTodayTitle.textContent = t('daily.todayTitle', { date: today.label });
    if (this.dailyLibTodaySub) {
      this.dailyLibTodaySub.textContent = doneToday
        ? t('daily.todayCompleted', { theme: dailyTheme.name })
        : t('daily.todayOpen', { theme: dailyTheme.name });
    }
    if (this.dailyLibPlayTodayBtn) {
      this.dailyLibPlayTodayBtn.textContent = doneToday ? t('daily.replayToday') : t('daily.playToday');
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
        todayRec?.star2Threshold ?? 0,
        todayRec?.star3Threshold ?? 0,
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
        : t('common.ranks');
    }

    if (!this.dailyLibraryGridEl) return;
    this.dailyLibraryGridEl.innerHTML = '';

    if (history.length === 0) {
      this.dailyLibraryGridEl.append(
        createEmptyArchiveCard(
          '✦',
          t('daily.emptyTitle'),
          t('daily.emptyCopy'),
        ),
      );
      return;
    }

    for (const rec of history) {
      const theme = VISUAL_THEMES[rec.theme] ?? VISUAL_THEMES[0];
      const dailyMeta = buildDailyBoardMeta(
        rec.dateKey,
        rec.dateLabel,
        rec.theme,
        theme.name,
        rec.pearls,
        rec.grid,
        rec.star2Threshold ?? 0,
        rec.star3Threshold ?? 0,
      );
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
        title: t('daily.cardTitle', { key: rec.dateKey }),
        scoreLabel: t('common.pts', { score: formatNumber(rec.bestScore) }),
        stitches: rec.stitches,
        themeId: rec.theme,
        completed: true,
        stars: Math.max(1, Math.min(3, rec.bestStars)),
        previewCacheKey: `daily-${rec.dateKey}-${rec.theme}`,
        footerLeftSub: t('daily.cardFooter', { pearls: rec.pearls, streak: rec.bestMaxStreak }),
        footerRightText: t('daily.replayChip'),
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
      const styleName = stylePref < 0 ? t('random.randomStyle') : (VISUAL_THEMES[stylePref]?.shortName.toUpperCase() ?? 'JEWEL');
      const diffName = t((['tier.easy', 'tier.medium', 'tier.hard', 'tier.hardcore'] as const)[diffDef.id] ?? 'tier.medium').toUpperCase();
      this.randomStartBadge.textContent = `${styleName} · ${diffName} ${diffDef.grid}`;
    }

    if (this.randomStylePickerEl) {
      this.randomStylePickerEl.innerHTML = '';
      const options = [
        { id: -1, label: t('common.auto'), grad: 'conic-gradient(from 0deg, #ff3b8d, #ffd83d, #2ce8a2, #29b6ff, #ff3b8d)' },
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
        nSpan.textContent = t((['tier.easy', 'tier.medium', 'tier.hard', 'tier.hardcore'] as const)[tier.id] ?? 'tier.medium');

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
      this.randomArchiveHeading.textContent = t('random.archiveHeading', { count: history.length });
    }
    if (!this.randomHistoryGridEl) return;
    this.randomHistoryGridEl.innerHTML = '';

    if (history.length === 0) {
      this.randomHistoryGridEl.append(
        createEmptyArchiveCard(
          '❖',
          t('random.emptyTitle'),
          t('random.emptyCopy'),
        ),
      );
      return;
    }

    for (const rec of history) {
      const theme = VISUAL_THEMES[rec.theme] ?? VISUAL_THEMES[0];
      const tier = SEED_DIFFICULTIES[rec.difficulty] ?? SEED_DIFFICULTIES[1];
      const diffName = t((['tier.easy', 'tier.medium', 'tier.hard', 'tier.hardcore'] as const)[tier.id] ?? 'tier.medium').toUpperCase();
      const card = createSquareArchiveCard({
        badgeLeft: diffName,
        badgeRight: `${theme.shortName} · ${rec.grid}`,
        statusText: '★'.repeat(Math.max(1, rec.bestStars)),
        statusClass: 'gallery-star',
        title: t('random.cardTitle', { seed: rec.seed }),
        scoreLabel: t('common.pts', { score: formatNumber(rec.bestScore) }),
        stitches: rec.stitches,
        themeId: rec.theme,
        completed: true,
        stars: Math.max(1, Math.min(3, rec.bestStars)),
        previewCacheKey: `rand-${rec.seed}-${rec.difficulty}-${rec.theme}`,
        footerLeftSub: `${t('common.pearlsCount', { count: rec.pearls })} · ${rec.completedAt}`,
        footerRightText: t('daily.replayChip'),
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
      this.customStartBadge.textContent = `${theme.shortName.toUpperCase()} · ${prefs.cols}×${prefs.rows} · ${t('common.colorsCount', { count: prefs.colorCount }).toUpperCase()}`;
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
        { key: 'hearts', icon: '♥', name: t('custom.hearts'), sub: t('custom.heartsSub') },
        { key: 'rainbows', icon: '🌈', name: t('custom.rainbows'), sub: t('custom.rainbowsSub') },
        { key: 'hidden', icon: '?', name: t('custom.hidden'), sub: t('custom.hiddenSub') },
        { key: 'locked', icon: '🔒', name: t('custom.locked'), sub: t('custom.lockedSub') },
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
          `<div><strong>${d.name}</strong><span>${on ? d.sub : t('common.off')}</span></div>`;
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
      this.customArchiveHeading.textContent = t('custom.archiveHeading', { count: customHistory.length });
    }
    if (!this.customHistoryGridEl) return;
    this.customHistoryGridEl.innerHTML = '';

    if (customHistory.length === 0) {
      this.customHistoryGridEl.append(
        createEmptyArchiveCard(
          '✦',
          t('custom.emptyTitle'),
          t('custom.emptyCopy'),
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
        title: t('custom.cardTitle', { seed: rec.seed }),
        scoreLabel: t('common.pts', { score: formatNumber(rec.bestScore) }),
        stitches: rec.stitches,
        themeId: rec.theme,
        completed: true,
        stars: Math.max(1, Math.min(3, rec.bestStars)),
        previewCacheKey: `cust-${rec.seed}-${rec.cols}x${rec.rows}-${rec.theme}`,
        footerLeftSub: `${t('common.pearlsCount', { count: rec.pearls })} · ${rec.completedAt}`,
        footerRightText: t('daily.replayChip'),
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
