import type { ProceduralSoundscape } from '../audio/soundscape';
import type { EmbroideryGalleryStore } from '../gallery';
import { formatNumber, t } from '../i18n';
import { computeNextStarGap, type StarThresholds } from '../leaderboard';
import {
  extractInitials,
  type LeaderboardBoardMeta,
  type LeaderboardEntry,
  type LeaderboardProvider,
  type LeaderboardSnapshot,
  type LeaderboardUserRun,
} from '../leaderboard';
import { createPearlAvatar } from './avatar';

export interface LeaderboardOpenRequest {
  meta: LeaderboardBoardMeta;
  userRun: LeaderboardUserRun | null;
  onPlayLevel?: () => void;
}

export interface CompleteSpotlightElements {
  card: HTMLElement | null;
  rankBadge: HTMLElement | null;
  pctBadge: HTMLElement | null;
  deltaBadge: HTMLElement | null;
  statusLine: HTMLElement | null;
  ladder: HTMLElement | null;
  expandBtn: HTMLButtonElement | null;
}

export interface CompleteSpotlightRenderOpts {
  syncing?: boolean;
  offlinePending?: boolean;
  replayKeptBest?: number | null;
}

/**
 * Renders the Compact Rank Spotlight + Neighbor Rivals card inside #overlay-complete.
 * Handles live, mock, syncing shimmer, and zero-error offline fallback states cleanly.
 */
export function renderCompleteRankSpotlight(
  snap: LeaderboardSnapshot | null,
  els: CompleteSpotlightElements,
  opts: CompleteSpotlightRenderOpts = {},
): void {
  if (!els.card) return;
  if (!snap && !opts.syncing && !opts.offlinePending) {
    els.card.classList.add('hidden');
    return;
  }

  els.card.classList.remove('hidden');
  els.card.classList.toggle('is-syncing', Boolean(opts.syncing));

  const trophyEl = els.card.querySelector('.complete-rank-trophy');

  // Offline / unreachable state with no valid ranked snapshot yet
  if (!snap || snap.source === 'offline' || !snap.userEntry || snap.userEntry.rank <= 0) {
    if (trophyEl) trophyEl.textContent = opts.syncing ? '✦' : '☁';
    if (els.rankBadge) {
      els.rankBadge.textContent = opts.syncing ? t('lb.syncingBadge') : t('lb.savedLocallyBadge');
      els.rankBadge.classList.remove('is-gold');
    }
    if (els.pctBadge) {
      els.pctBadge.textContent = opts.syncing ? t('lb.updatingRank') : t('lb.offlineModeShort');
    }
    if (els.deltaBadge) {
      els.deltaBadge.classList.remove('is-climb', 'is-new', 'is-crown');
      els.deltaBadge.classList.add('is-new');
      els.deltaBadge.textContent = opts.syncing ? t('lb.liveBadge') : t('lb.queuedBadge');
    }
    if (els.statusLine) {
      els.statusLine.textContent = opts.syncing
        ? t('lb.submittingMsg')
        : t('lb.unreachableMsg');
      els.statusLine.classList.remove('hidden');
    }
    if (els.ladder) {
      els.ladder.innerHTML = '';
    }
    if (els.expandBtn) {
      els.expandBtn.textContent = opts.syncing ? t('lb.viewTop50') : t('lb.viewRankings');
    }
    return;
  }

  const u = snap.userEntry;

  if (trophyEl) {
    trophyEl.textContent = u.rank === 1 ? '👑' : '🏆';
  }
  if (els.rankBadge) {
    els.rankBadge.textContent = `#${u.rank}`;
    els.rankBadge.classList.toggle('is-gold', u.rank <= 3);
  }
  if (els.pctBadge) {
    els.pctBadge.textContent = t('lb.ofPlayersTopPct', {
      total: formatNumber(snap.totalPlayers),
      pct: snap.percentile ?? 1,
    });
  }
  if (els.deltaBadge) {
    els.deltaBadge.classList.remove('is-climb', 'is-new', 'is-crown', 'hidden');
    if (u.rank === 1) {
      els.deltaBadge.textContent = t('lb.crownLeader');
      els.deltaBadge.classList.add('is-crown');
    } else if (snap.rankDelta !== null && snap.rankDelta > 0) {
      els.deltaBadge.textContent = `▲ +${snap.rankDelta}`;
      els.deltaBadge.classList.add('is-climb');
    } else if (snap.previousRank === null) {
      els.deltaBadge.textContent = t('lb.newRank');
      els.deltaBadge.classList.add('is-new');
    } else {
      els.deltaBadge.textContent = t('lb.pbRank', { rank: u.rank });
      els.deltaBadge.classList.add('is-new');
    }
  }
  if (els.statusLine) {
    if (snap.source === 'cache') {
      els.statusLine.textContent = t('lb.cacheStatus');
      els.statusLine.classList.remove('hidden');
    } else if (typeof opts.replayKeptBest === 'number' && opts.replayKeptBest > 0) {
      els.statusLine.textContent = t('lb.replayKeptBest', { best: formatNumber(opts.replayKeptBest) });
      els.statusLine.classList.remove('hidden');
    } else {
      els.statusLine.classList.add('hidden');
    }
  }
  if (els.expandBtn) {
    els.expandBtn.textContent = t('lb.viewTop50');
  }

  if (els.ladder) {
    els.ladder.innerHTML = '';
    const rowsToShow: Array<{ entry: LeaderboardEntry; gapText: string; role: 'above' | 'you' | 'below' }> = [];

    if (snap.rivalAbove) {
      const gap = Math.max(1, snap.rivalAbove.score - u.score);
      rowsToShow.push({
        entry: snap.rivalAbove,
        gapText: `+${formatNumber(gap)}`,
        role: 'above',
      });
    }

    rowsToShow.push({
      entry: u,
      gapText: `${formatNumber(u.score)}`,
      role: 'you',
    });

    if (snap.rivalBelow) {
      const gap = Math.max(0, u.score - snap.rivalBelow.score);
      rowsToShow.push({
        entry: snap.rivalBelow,
        gapText: gap > 0 ? `-${formatNumber(gap)}` : t('common.tied'),
        role: 'below',
      });
    } else if (u.rank === 1 && snap.topEntries[2]) {
      const third = snap.topEntries[2];
      const gap = Math.max(0, u.score - third.score);
      rowsToShow.push({
        entry: third,
        gapText: `-${formatNumber(gap)}`,
        role: 'below',
      });
    }

    if (u.rank === 1 && snap.topEntries[1] && !snap.rivalBelow) {
      const second = snap.topEntries[1];
      rowsToShow.splice(1, 0, {
        entry: second,
        gapText: `-${formatNumber(Math.max(0, u.score - second.score))}`,
        role: 'below',
      });
    }

    const frag = document.createDocumentFragment();
    for (const item of rowsToShow.slice(0, 3)) {
      const row = document.createElement('div');
      row.className = `complete-ladder-row is-${item.role}`;

      const rankEl = document.createElement('span');
      rankEl.className = 'complete-ladder-rank';
      rankEl.textContent = `#${item.entry.rank}`;

      const avatar = createPearlAvatar({
        initials: item.entry.initials,
        avatarColor: item.entry.avatarColor,
        avatarSkin: item.entry.avatarSkin,
        avatarFrame: item.entry.avatarFrame,
        avatarEmblem: item.entry.avatarEmblem,
        size: 'sm',
      });

      const nameWrap = document.createElement('span');
      nameWrap.className = 'complete-ladder-name';
      nameWrap.textContent = item.entry.playerName;
      if (item.role === 'you') {
        const tag = document.createElement('span');
        tag.className = 'lb-you-pill';
        tag.textContent = t('common.youTag');
        nameWrap.append(tag);
      }

      const rightEl = document.createElement('span');
      rightEl.className = 'complete-ladder-score';
      rightEl.textContent = item.gapText;

      row.append(rankEl, avatar, nameWrap, rightEl);
      frag.append(row);
    }
    els.ladder.append(frag);
  }
}

export interface LeaderboardSheetHostCallbacks {
  getHapticsEnabled(): boolean;
  onPlayerNameChanged(): void;
  onVisibilityChanged(): void;
  onConnectionStateChanged?(): void;
  onOpenBoutique?(): void;
}

/**
 * Owns the full theme-synced #overlay-leaderboard sheet:
 * Top-3 Podium (with graceful Open Spot slots for early live boards), Sticky Personal Standing Bar,
 * Top-50 Ranked List, Offline/Retry Bar, and inline Player Name editor.
 */
export class LeaderboardSheetController {
  readonly root = document.getElementById('overlay-leaderboard');
  private readonly closeBtn = document.getElementById('btn-close-leaderboard');
  private readonly eyebrowEl = document.getElementById('lb-eyebrow');
  private readonly titleEl = document.getElementById('lb-title');
  private readonly subtitleEl = document.getElementById('lb-subtitle');
  private readonly nameBtn = document.getElementById('btn-lb-edit-name');
  private readonly identityAvatarEl = document.getElementById('lb-identity-avatar');
  private readonly customizeBtn = document.getElementById('btn-lb-open-boutique');
  private readonly nameLabelEl = document.getElementById('lb-player-name-label');
  private readonly nameForm = document.getElementById('lb-name-form') as HTMLFormElement | null;
  private readonly nameInput = document.getElementById('input-lb-player-name') as HTMLInputElement | null;
  private readonly nameCancelBtn = document.getElementById('btn-lb-name-cancel');
  private readonly statusBarEl = document.getElementById('lb-status-bar');
  private readonly statusTextEl = document.getElementById('lb-status-text');
  private readonly retryBtn = document.getElementById('btn-lb-retry');
  private readonly podiumEl = document.getElementById('lb-podium');
  private readonly starTargetsEl = document.getElementById('lb-star-targets');
  private readonly youBannerEl = document.getElementById('lb-you-banner');
  private readonly listEl = document.getElementById('lb-list');
  private readonly footerNoteEl = document.getElementById('lb-preview-note');

  private activeRequest: LeaderboardOpenRequest | null = null;
  private lastSnapshot: LeaderboardSnapshot | null = null;
  private fetchGen = 0;

  constructor(
    private readonly provider: LeaderboardProvider,
    private readonly gallery: EmbroideryGalleryStore,
    private readonly soundscape: ProceduralSoundscape,
    private readonly host: LeaderboardSheetHostCallbacks,
  ) {
    this.closeBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.close();
    });

    this.nameBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.toggleNameEditor(true);
    });

    this.customizeBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.host.onOpenBoutique?.();
    });

    this.nameCancelBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.toggleNameEditor(false);
    });

    this.nameInput?.addEventListener('blur', () => {
      // Prevent iOS Safari standalone PWA viewport drift after keyboard dismissal
      window.scrollTo(0, 0);
    });

    this.nameForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      const nextName = this.gallery.setPlayerName(this.nameInput?.value ?? '');
      if (this.nameLabelEl) this.nameLabelEl.textContent = nextName;
      this.toggleNameEditor(false);
      void this.provider.syncDisplayName(nextName).then((synced) => {
        if (synced && this.isOpen() && this.activeRequest) {
          this.refreshLive(this.activeRequest, false);
        }
      });
      this.rerender();
      this.host.onPlayerNameChanged();
    });

    this.retryBtn?.addEventListener('click', () => {
      if (!this.activeRequest) return;
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.provider.resetCircuitBreaker();
      this.refreshLive(this.activeRequest, true);
    });
  }

  isOpen(): boolean {
    return Boolean(this.root && !this.root.classList.contains('hidden'));
  }

  getLastSnapshot(): LeaderboardSnapshot | null {
    return this.lastSnapshot;
  }

  open(req: LeaderboardOpenRequest): LeaderboardSnapshot {
    this.activeRequest = req;
    this.toggleNameEditor(false);
    const playerName = this.gallery.getPlayerName();
    const cachedOrMock =
      this.provider.getCachedBoardSnapshot({ meta: req.meta, playerName, userRun: req.userRun }) ??
      this.provider.getBoardSnapshot({ meta: req.meta, playerName, userRun: req.userRun });

    this.applySnapshotToDom(cachedOrMock, req.onPlayLevel, this.provider.getMode() === 'cloudflare');
    if (this.root) {
      this.root.classList.remove('hidden');
      this.root.scrollTop = 0;
    }
    this.host.onVisibilityChanged();

    if (this.provider.getMode() === 'cloudflare') {
      this.refreshLive(req, false);
    }
    return cachedOrMock;
  }

  close(): void {
    if (!this.isOpen()) return;
    this.fetchGen++;
    this.toggleNameEditor(false);
    this.root?.classList.add('hidden');
    this.host.onVisibilityChanged();
  }

  rerender(): void {
    if (!this.activeRequest || !this.isOpen()) return;
    const playerName = this.gallery.getPlayerName();
    const snap =
      this.provider.getCachedBoardSnapshot({
        meta: this.activeRequest.meta,
        playerName,
        userRun: this.activeRequest.userRun,
      }) ??
      this.provider.getBoardSnapshot({
        meta: this.activeRequest.meta,
        playerName,
        userRun: this.activeRequest.userRun,
      });
    this.applySnapshotToDom(snap, this.activeRequest.onPlayLevel, false);
  }

  private refreshLive(req: LeaderboardOpenRequest, showLoadingStatus: boolean): void {
    const gen = ++this.fetchGen;
    if (showLoadingStatus && this.statusBarEl && this.statusTextEl) {
      this.statusBarEl.className = 'lb-status-bar is-loading';
      this.statusTextEl.textContent = t('lb.refreshing');
      this.retryBtn?.classList.add('hidden');
    }

    const playerName = this.gallery.getPlayerName();
    void this.provider
      .fetchBoardSnapshot({ meta: req.meta, playerName, userRun: req.userRun })
      .then((fresh) => {
        this.host.onConnectionStateChanged?.();
        if (gen !== this.fetchGen || !this.isOpen()) return;
        this.applySnapshotToDom(fresh, req.onPlayLevel, false);
      });
  }

  private toggleNameEditor(show: boolean): void {
    if (!this.nameForm) return;
    this.nameForm.classList.toggle('hidden', !show);
    if (show && this.nameInput) {
      this.nameInput.value = this.gallery.getPlayerName();
      requestAnimationFrame(() => {
        this.nameInput?.focus();
        this.nameInput?.select();
      });
    }
  }

  private applySnapshotToDom(
    snap: LeaderboardSnapshot,
    onPlayLevel: (() => void) | undefined,
    isLoadingLive: boolean,
  ): void {
    this.lastSnapshot = snap;
    const playerName = this.gallery.getPlayerName();

    if (this.root) {
      this.root.dataset.viewTheme = String(snap.themeId);
    }
    if (this.eyebrowEl) this.eyebrowEl.textContent = snap.eyebrow;
    if (this.titleEl) this.titleEl.textContent = snap.title;
    if (this.subtitleEl) {
      this.subtitleEl.textContent =
        snap.source === 'offline'
          ? `${snap.subtitle} · Offline`
          : `${snap.subtitle} · ${formatNumber(snap.totalPlayers)} ${snap.totalPlayers === 1 ? t('common.playerSingular') : t('common.playerPlural')}`;
    }
    if (this.nameLabelEl) this.nameLabelEl.textContent = playerName;
    if (this.identityAvatarEl) {
      const loadout = this.gallery.getAvatarLoadout();
      this.identityAvatarEl.innerHTML = '';
      this.identityAvatarEl.append(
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

    this.renderStatusBar(snap, isLoadingLive);
    this.renderPodium(snap);
    this.renderStarTargets(snap);
    this.renderStandingBanner(snap, onPlayLevel);
    this.renderList(snap);
    this.renderFooterNote(snap);
  }

  private renderStatusBar(snap: LeaderboardSnapshot, isLoadingLive: boolean): void {
    if (!this.statusBarEl || !this.statusTextEl) return;
    if (isLoadingLive) {
      this.statusBarEl.className = 'lb-status-bar is-loading';
      this.statusTextEl.textContent = t('lb.syncingLive');
      this.retryBtn?.classList.add('hidden');
      return;
    }
    if (snap.source === 'offline' || Boolean(snap.offlineNotice)) {
      this.statusBarEl.className = 'lb-status-bar is-offline';
      this.statusTextEl.textContent =
        snap.offlineNotice ?? t('lb.offlineBanner');
      this.retryBtn?.classList.remove('hidden');
      return;
    }
    this.statusBarEl.className = 'lb-status-bar hidden';
  }

  private renderFooterNote(snap: LeaderboardSnapshot): void {
    if (!this.footerNoteEl) return;
    const conn = this.provider.getConnectionState();
    if (snap.source === 'mock') {
      this.footerNoteEl.textContent = t('lb.previewNote');
    } else if (snap.source === 'live' || (snap.source === 'cache' && !snap.offlineNotice && conn.status === 'online')) {
      const pending = conn.pendingOutbox > 0 ? t('lb.livePending', { count: conn.pendingOutbox }) : '';
      this.footerNoteEl.textContent = t('lb.liveNote', { pending });
    } else {
      const pending = conn.pendingOutbox > 0 ? t('lb.offlinePending', { count: conn.pendingOutbox }) : '';
      this.footerNoteEl.textContent = t('lb.offlineNote', { pending });
    }
  }

  private renderPodium(snap: LeaderboardSnapshot): void {
    if (!this.podiumEl) return;
    this.podiumEl.innerHTML = '';

    // Classic stepped podium ordering: #2 (left), #1 (center tallest), #3 (right)
    const order: Array<{ idx: number; place: 1 | 2 | 3; crest: string }> = [
      { idx: 1, place: 2, crest: '🥈' },
      { idx: 0, place: 1, crest: '👑' },
      { idx: 2, place: 3, crest: '🥉' },
    ];

    const frag = document.createDocumentFragment();
    for (const slot of order) {
      const entry = snap.podium[slot.idx];

      const col = document.createElement('div');
      if (!entry) {
        // Graceful frosted Open Spot pedestal for newly launched / offline live boards!
        col.className = `lb-pedestal lb-place-${slot.place} is-open-spot`;

        const crest = document.createElement('span');
        crest.className = 'lb-pedestal-crest';
        crest.setAttribute('aria-hidden', 'true');
        crest.textContent = slot.crest;

        const orb = createPearlAvatar({
          initials: '?',
          avatarColor: '#6c7a96',
          size: slot.place === 1 ? 'lg' : 'md',
          isOpenSpot: true,
        });

        const nameEl = document.createElement('strong');
        nameEl.className = 'lb-pedestal-name';
        nameEl.textContent = t('lb.openSpot');

        const scoreEl = document.createElement('span');
        scoreEl.className = 'lb-pedestal-score';
        scoreEl.textContent = '—';

        const plinth = document.createElement('div');
        plinth.className = 'lb-pedestal-plinth';
        plinth.textContent = `#${slot.place}`;

        col.append(crest, orb, nameEl, scoreEl, plinth);
        frag.append(col);
        continue;
      }

      col.className = `lb-pedestal lb-place-${slot.place}${entry.isCurrentUser ? ' is-you' : ''}`;

      const crest = document.createElement('span');
      crest.className = 'lb-pedestal-crest';
      crest.setAttribute('aria-hidden', 'true');
      crest.textContent = slot.crest;

      const avatar = createPearlAvatar({
        initials: entry.initials,
        avatarColor: entry.avatarColor,
        avatarSkin: entry.avatarSkin,
        avatarFrame: entry.avatarFrame,
        avatarEmblem: entry.avatarEmblem,
        size: slot.place === 1 ? 'lg' : 'md',
      });

      const nameEl = document.createElement('strong');
      nameEl.className = 'lb-pedestal-name';
      nameEl.textContent = entry.playerName;

      const starsEl = document.createElement('span');
      starsEl.className = 'lb-pedestal-stars';
      starsEl.textContent = '★'.repeat(entry.stars);

      const scoreEl = document.createElement('span');
      scoreEl.className = 'lb-pedestal-score';
      scoreEl.textContent = formatNumber(entry.score);

      const plinth = document.createElement('div');
      plinth.className = 'lb-pedestal-plinth';
      plinth.textContent = entry.isCurrentUser ? `${t('common.youTag')} · #${slot.place}` : `#${slot.place}`;

      col.append(crest, avatar, nameEl, starsEl, scoreEl, plinth);
      frag.append(col);
    }

    this.podiumEl.append(frag);
  }

  /** Thresholds of the current board as a plain pair (zeros when unknown, e.g. an unplayed Daily). */
  private static thresholdsOf(snap: LeaderboardSnapshot): StarThresholds {
    return { star2Threshold: snap.star2Threshold ?? 0, star3Threshold: snap.star3Threshold ?? 0 };
  }

  /**
   * v4.0.0 Star Targets bar directly below the podium: exact ★★ / ★★★ score thresholds of this board, ✓ on
   * attained tiers and the exact points still missing on the next one.
   */
  private renderStarTargets(snap: LeaderboardSnapshot): void {
    const el = this.starTargetsEl;
    if (!el) return;
    el.innerHTML = '';
    const thresholds = LeaderboardSheetController.thresholdsOf(snap);
    if (!(thresholds.star2Threshold > 0 && thresholds.star3Threshold > thresholds.star2Threshold)) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');

    const score = snap.userEntry && snap.userEntry.rank >= 0 ? snap.userEntry.score : null;
    const gap = score !== null ? computeNextStarGap(score, thresholds) : null;
    const tiers: Array<{ stars: 2 | 3; target: number; label: string; textKey: 'lb.starTargetTwo' | 'lb.starTargetThree' }> = [
      { stars: 2, target: thresholds.star2Threshold, label: '★★', textKey: 'lb.starTargetTwo' },
      { stars: 3, target: thresholds.star3Threshold, label: '★★★', textKey: 'lb.starTargetThree' },
    ];

    const frag = document.createDocumentFragment();
    for (const tier of tiers) {
      const reached = score !== null && score >= tier.target;
      const isNext = gap !== null && gap.nextStars === tier.stars;
      const cell = document.createElement('div');
      cell.className = `lb-star-target${reached ? ' is-reached' : ''}${isNext ? ' is-next' : ''}`;

      const starsEl = document.createElement('span');
      starsEl.className = 'lb-star-target-stars';
      starsEl.textContent = tier.label;

      const scoreEl = document.createElement('strong');
      scoreEl.className = 'lb-star-target-score';
      scoreEl.textContent = t(tier.textKey, { score: formatNumber(tier.target) });

      const statusEl = document.createElement('span');
      statusEl.className = 'lb-star-target-status';
      statusEl.textContent = reached
        ? `✓ ${t('lb.starTargetReached')}`
        : isNext && gap
          ? t('lb.starTargetMissing', { points: formatNumber(gap.points) })
          : t('lb.starTargetToGo');

      cell.append(starsEl, scoreEl, statusEl);
      frag.append(cell);
    }

    const note = document.createElement('p');
    note.className = 'lb-star-targets-note';
    note.textContent = gap ? t('lb.starTargetsNote') : score !== null ? t('lb.starTargetsDone') : t('lb.starTargetsUnranked');
    frag.append(note);
    el.append(frag);
  }

  /** Sticky golden "★ +N pts to ★★★" tag shown in the standing banner whenever fewer than 3 stars are earned. */
  private buildStarGapTag(snap: LeaderboardSnapshot): HTMLSpanElement | null {
    const u = snap.userEntry;
    if (!u) return null;
    const gap = computeNextStarGap(u.score, LeaderboardSheetController.thresholdsOf(snap));
    if (!gap) return null;
    const tag = document.createElement('span');
    tag.className = 'lb-you-star-gap';
    tag.textContent = t('lb.youStarGap', {
      current: '★'.repeat(gap.nextStars - 1),
      points: formatNumber(gap.points),
      next: gap.nextStars === 3 ? '★★★' : '★★',
    });
    return tag;
  }

  private renderStandingBanner(snap: LeaderboardSnapshot, onPlayLevel?: () => void): void {
    if (!this.youBannerEl) return;
    this.youBannerEl.innerHTML = '';

    // Offline with a saved local score
    if (snap.source === 'offline') {
      this.youBannerEl.className = 'lb-you-banner is-unranked';
      const copy = document.createElement('div');
      copy.className = 'lb-you-copy';
      const heading = document.createElement('strong');
      heading.textContent = snap.userEntry
        ? `${snap.userEntry.playerName} · ${t('common.pts', { score: formatNumber(snap.userEntry.score) })}`
        : t('lb.offlineHeading');
      const sub = document.createElement('span');
      sub.textContent = snap.userEntry
        ? t('lb.offlineSubSaved')
        : t('lb.offlineSubEmpty');
      copy.append(heading, sub);
      const offlineGap = this.buildStarGapTag(snap);
      if (offlineGap) copy.append(offlineGap);
      this.youBannerEl.append(copy);

      if (onPlayLevel) {
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'lb-banner-action is-primary';
        playBtn.textContent = snap.userEntry ? t('common.replay') : t('lb.playLevel');
        playBtn.addEventListener('click', () => {
          this.soundscape.unlock();
          this.soundscape.playUiTap(this.host.getHapticsEnabled());
          this.close();
          onPlayLevel();
        });
        this.youBannerEl.append(playBtn);
      }
      return;
    }

    if (snap.userEntry && snap.userEntry.rank > 0) {
      const u = snap.userEntry;
      this.youBannerEl.className = 'lb-you-banner is-ranked';

      const left = document.createElement('div');
      left.className = 'lb-you-banner-left';

      const rankPill = document.createElement('span');
      rankPill.className = `lb-you-rank-pill${u.rank <= 3 ? ' is-gold' : ''}`;
      rankPill.textContent = u.rank === 1 ? '👑 #1' : `#${u.rank}`;

      const copy = document.createElement('div');
      copy.className = 'lb-you-copy';

      const heading = document.createElement('strong');
      heading.textContent = t('lb.youTopPct', { name: u.playerName, pct: snap.percentile ?? 1 });

      const sub = document.createElement('span');
      sub.textContent =
        snap.nextRankGap !== null && snap.rivalAbove
          ? t('lb.ptsPassRival', {
              score: formatNumber(u.score),
              gap: formatNumber(snap.nextRankGap),
              rival: snap.rivalAbove.playerName,
            })
          : t('lb.ptsChampion', { score: formatNumber(u.score) });

      copy.append(heading, sub);
      const rankedGap = this.buildStarGapTag(snap);
      if (rankedGap) copy.append(rankedGap);
      left.append(rankPill, copy);

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'lb-banner-action';
      jumpBtn.textContent = u.rank <= 3 ? t('lb.podiumBtn') : t('lb.findMeBtn');
      jumpBtn.addEventListener('click', () => {
        this.soundscape.unlock();
        this.soundscape.playUiTap(this.host.getHapticsEnabled());
        if (u.rank <= 3) {
          this.root?.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          const row = this.listEl?.querySelector('.lb-row.is-you');
          row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });

      this.youBannerEl.append(left, jumpBtn);
      return;
    }

    // Unranked browsing state (opened from Level Select / Daily Library before completing)
    this.youBannerEl.className = 'lb-you-banner is-unranked';

    const copy = document.createElement('div');
    copy.className = 'lb-you-copy';

    const heading = document.createElement('strong');
    heading.textContent = snap.totalPlayers === 0 ? t('lb.firstChampionTitle') : t('lb.notRankedTitle');

    const sub = document.createElement('span');
    sub.textContent =
      snap.totalPlayers === 0
        ? t('lb.firstChampionSub')
        : t('lb.top10StartsSub', {
            topTen: formatNumber(snap.topTenScore),
            leader: formatNumber(snap.leaderScore),
          });

    copy.append(heading, sub);
    this.youBannerEl.append(copy);

    if (onPlayLevel) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'lb-banner-action is-primary';
      playBtn.textContent = t('lb.playLevel');
      playBtn.addEventListener('click', () => {
        this.soundscape.unlock();
        this.soundscape.playUiTap(this.host.getHapticsEnabled());
        this.close();
        onPlayLevel();
      });
      this.youBannerEl.append(playBtn);
    }
  }

  private createRankRow(entry: LeaderboardEntry): HTMLDivElement {
    const row = document.createElement('div');
    row.className = `lb-row${entry.isCurrentUser ? ' is-you' : ''}${entry.rank <= 10 ? ' is-top10' : ''}`;
    row.dataset.rank = String(entry.rank);

    const rankEl = document.createElement('span');
    rankEl.className = 'lb-row-rank';
    rankEl.textContent = `#${entry.rank}`;

    const avatar = createPearlAvatar({
      initials: entry.initials,
      avatarColor: entry.avatarColor,
      avatarSkin: entry.avatarSkin,
      avatarFrame: entry.avatarFrame,
      avatarEmblem: entry.avatarEmblem,
      size: 'sm',
    });

    const info = document.createElement('div');
    info.className = 'lb-row-info';

    const nameLine = document.createElement('div');
    nameLine.className = 'lb-row-name-line';

    const nameEl = document.createElement('strong');
    nameEl.className = 'lb-row-name';
    nameEl.textContent = entry.playerName;
    nameLine.append(nameEl);

    if (entry.isCurrentUser) {
      const youTag = document.createElement('span');
      youTag.className = 'lb-you-pill';
      youTag.textContent = t('common.youTag');
      nameLine.append(youTag);
    }

    const meta = document.createElement('span');
    meta.className = 'lb-row-meta';
    meta.textContent = t('lb.rowMeta', {
      stars: `${'★'.repeat(entry.stars)}${'☆'.repeat(3 - entry.stars)}`,
      streak: entry.maxStreak,
      clean: entry.cleanPct,
    });

    info.append(nameLine, meta);

    const scoreEl = document.createElement('span');
    scoreEl.className = 'lb-row-score';
    scoreEl.textContent = formatNumber(entry.score);

    row.append(rankEl, avatar, info, scoreEl);
    return row;
  }

  private renderList(snap: LeaderboardSnapshot): void {
    if (!this.listEl) return;
    this.listEl.innerHTML = '';

    if (snap.source === 'offline') {
      const card = document.createElement('div');
      card.className = 'lb-empty-note';
      card.textContent = t('lb.noOfflineSnapshot');
      this.listEl.append(card);
      return;
    }

    const listEntries = snap.topEntries.slice(3);
    if (listEntries.length === 0) {
      const card = document.createElement('div');
      card.className = 'lb-empty-note';
      card.textContent =
        snap.totalPlayers === 0
          ? t('lb.noScoresYet')
          : t('lb.allOnPodium');
      this.listEl.append(card);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const entry of listEntries) {
      frag.append(this.createRankRow(entry));
    }

    // If user placed outside Top 50, pin a clean divider + their immediate context below #50
    if (snap.userEntry && snap.userEntry.rank > 50) {
      const divider = document.createElement('div');
      divider.className = 'lb-ellipsis-divider';
      divider.textContent = t('lb.yourStandingDivider', {
        rank: snap.userEntry.rank,
        total: formatNumber(snap.totalPlayers),
      });
      frag.append(divider);

      if (snap.rivalAbove && snap.rivalAbove.rank > 50) {
        frag.append(this.createRankRow(snap.rivalAbove));
      }
      frag.append(this.createRankRow(snap.userEntry));
      if (snap.rivalBelow) {
        frag.append(this.createRankRow(snap.rivalBelow));
      }
    }

    this.listEl.append(frag);
  }
}
