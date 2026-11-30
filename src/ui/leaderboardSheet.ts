import type { ProceduralSoundscape } from '../audio/soundscape';
import type { EmbroideryGalleryStore } from '../gallery';
import type {
  LeaderboardBoardMeta,
  LeaderboardEntry,
  LeaderboardProvider,
  LeaderboardSnapshot,
  LeaderboardUserRun,
} from '../leaderboard';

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
  ladder: HTMLElement | null;
  expandBtn: HTMLButtonElement | null;
}

function createPearlAvatar(initials: string, colorHex: string, size: 'sm' | 'md' | 'lg' = 'md'): HTMLSpanElement {
  const orb = document.createElement('span');
  orb.className = `lb-avatar lb-avatar-${size}`;
  orb.style.setProperty('--orb-color', colorHex);
  orb.setAttribute('aria-hidden', 'true');
  orb.textContent = initials;
  return orb;
}

/**
 * Renders the Compact Rank Spotlight + Neighbor Rivals card inside #overlay-complete.
 */
export function renderCompleteRankSpotlight(
  snap: LeaderboardSnapshot | null,
  els: CompleteSpotlightElements,
): void {
  if (!els.card) return;
  if (!snap || !snap.userEntry) {
    els.card.classList.add('hidden');
    return;
  }

  els.card.classList.remove('hidden');
  const u = snap.userEntry;

  const trophyEl = els.card.querySelector('.complete-rank-trophy');
  if (trophyEl) {
    trophyEl.textContent = u.rank === 1 ? '👑' : '🏆';
  }
  if (els.rankBadge) {
    els.rankBadge.textContent = `#${u.rank}`;
    els.rankBadge.classList.toggle('is-gold', u.rank <= 3);
  }
  if (els.pctBadge) {
    els.pctBadge.textContent = `of ${snap.totalPlayers} · Top ${snap.percentile ?? 1}%`;
  }
  if (els.deltaBadge) {
    els.deltaBadge.classList.remove('is-climb', 'is-new', 'is-crown', 'hidden');
    if (u.rank === 1) {
      els.deltaBadge.textContent = '👑 #1 LEADER';
      els.deltaBadge.classList.add('is-crown');
    } else if (snap.rankDelta !== null && snap.rankDelta > 0) {
      els.deltaBadge.textContent = `▲ +${snap.rankDelta}`;
      els.deltaBadge.classList.add('is-climb');
    } else if (snap.previousRank === null) {
      els.deltaBadge.textContent = '★ NEW RANK';
      els.deltaBadge.classList.add('is-new');
    } else {
      els.deltaBadge.textContent = `PB · #${u.rank}`;
      els.deltaBadge.classList.add('is-new');
    }
  }

  if (els.ladder) {
    els.ladder.innerHTML = '';
    const rowsToShow: Array<{ entry: LeaderboardEntry; gapText: string; role: 'above' | 'you' | 'below' }> = [];

    if (snap.rivalAbove) {
      const gap = Math.max(1, snap.rivalAbove.score - u.score);
      rowsToShow.push({
        entry: snap.rivalAbove,
        gapText: `+${gap.toLocaleString()}`,
        role: 'above',
      });
    }

    rowsToShow.push({
      entry: u,
      gapText: `${u.score.toLocaleString()}`,
      role: 'you',
    });

    if (snap.rivalBelow) {
      const gap = Math.max(0, u.score - snap.rivalBelow.score);
      rowsToShow.push({
        entry: snap.rivalBelow,
        gapText: gap > 0 ? `-${gap.toLocaleString()}` : 'Tied',
        role: 'below',
      });
    } else if (u.rank === 1 && snap.topEntries[2]) {
      const third = snap.topEntries[2];
      const gap = Math.max(0, u.score - third.score);
      rowsToShow.push({
        entry: third,
        gapText: `-${gap.toLocaleString()}`,
        role: 'below',
      });
    }

    // If user is #1, also ensure #2 appears nicely directly below them
    if (u.rank === 1 && snap.topEntries[1] && !snap.rivalBelow) {
      const second = snap.topEntries[1];
      rowsToShow.splice(1, 0, {
        entry: second,
        gapText: `-${Math.max(0, u.score - second.score).toLocaleString()}`,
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

      const avatar = createPearlAvatar(item.entry.initials, item.entry.avatarColor, 'sm');

      const nameWrap = document.createElement('span');
      nameWrap.className = 'complete-ladder-name';
      nameWrap.textContent = item.entry.playerName;
      if (item.role === 'you') {
        const tag = document.createElement('span');
        tag.className = 'lb-you-pill';
        tag.textContent = 'YOU';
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
}

/**
 * Owns the full theme-synced #overlay-leaderboard sheet:
 * Top-3 Podium, Sticky Personal Standing Bar, Top-50 Ranked List, and inline Player Name editor.
 */
export class LeaderboardSheetController {
  readonly root = document.getElementById('overlay-leaderboard');
  private readonly closeBtn = document.getElementById('btn-close-leaderboard');
  private readonly eyebrowEl = document.getElementById('lb-eyebrow');
  private readonly titleEl = document.getElementById('lb-title');
  private readonly subtitleEl = document.getElementById('lb-subtitle');
  private readonly nameBtn = document.getElementById('btn-lb-edit-name');
  private readonly nameLabelEl = document.getElementById('lb-player-name-label');
  private readonly nameForm = document.getElementById('lb-name-form') as HTMLFormElement | null;
  private readonly nameInput = document.getElementById('input-lb-player-name') as HTMLInputElement | null;
  private readonly nameCancelBtn = document.getElementById('btn-lb-name-cancel');
  private readonly podiumEl = document.getElementById('lb-podium');
  private readonly youBannerEl = document.getElementById('lb-you-banner');
  private readonly listEl = document.getElementById('lb-list');

  private activeRequest: LeaderboardOpenRequest | null = null;
  private lastSnapshot: LeaderboardSnapshot | null = null;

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

    this.nameCancelBtn?.addEventListener('click', () => {
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      this.toggleNameEditor(false);
    });

    this.nameForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.soundscape.unlock();
      this.soundscape.playUiTap(this.host.getHapticsEnabled());
      const nextName = this.gallery.setPlayerName(this.nameInput?.value ?? '');
      if (this.nameLabelEl) this.nameLabelEl.textContent = nextName;
      this.toggleNameEditor(false);
      this.rerender();
      this.host.onPlayerNameChanged();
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
    const snap = this.renderFromRequest(req);
    if (this.root) {
      this.root.classList.remove('hidden');
      this.root.scrollTop = 0;
    }
    this.host.onVisibilityChanged();
    return snap;
  }

  close(): void {
    if (!this.isOpen()) return;
    this.toggleNameEditor(false);
    this.root?.classList.add('hidden');
    this.host.onVisibilityChanged();
  }

  rerender(): void {
    if (!this.activeRequest || !this.isOpen()) return;
    this.renderFromRequest(this.activeRequest);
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

  private renderFromRequest(req: LeaderboardOpenRequest): LeaderboardSnapshot {
    const playerName = this.gallery.getPlayerName();
    const snap = this.provider.getBoardSnapshot({
      meta: req.meta,
      playerName,
      userRun: req.userRun,
    });
    this.lastSnapshot = snap;

    if (this.root) {
      this.root.dataset.viewTheme = String(snap.themeId);
    }
    if (this.eyebrowEl) this.eyebrowEl.textContent = snap.eyebrow;
    if (this.titleEl) this.titleEl.textContent = snap.title;
    if (this.subtitleEl) {
      this.subtitleEl.textContent = `${snap.subtitle} · ${snap.totalPlayers.toLocaleString()} players`;
    }
    if (this.nameLabelEl) this.nameLabelEl.textContent = playerName;

    this.renderPodium(snap);
    this.renderStandingBanner(snap, req.onPlayLevel);
    this.renderList(snap);
    return snap;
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
      if (!entry) continue;

      const col = document.createElement('div');
      col.className = `lb-pedestal lb-place-${slot.place}${entry.isCurrentUser ? ' is-you' : ''}`;

      const crest = document.createElement('span');
      crest.className = 'lb-pedestal-crest';
      crest.setAttribute('aria-hidden', 'true');
      crest.textContent = slot.crest;

      const avatar = createPearlAvatar(entry.initials, entry.avatarColor, slot.place === 1 ? 'lg' : 'md');

      const nameEl = document.createElement('strong');
      nameEl.className = 'lb-pedestal-name';
      nameEl.textContent = entry.playerName;

      const starsEl = document.createElement('span');
      starsEl.className = 'lb-pedestal-stars';
      starsEl.textContent = '★'.repeat(entry.stars);

      const scoreEl = document.createElement('span');
      scoreEl.className = 'lb-pedestal-score';
      scoreEl.textContent = entry.score.toLocaleString();

      const plinth = document.createElement('div');
      plinth.className = 'lb-pedestal-plinth';
      plinth.textContent = entry.isCurrentUser ? `YOU · #${slot.place}` : `#${slot.place}`;

      col.append(crest, avatar, nameEl, starsEl, scoreEl, plinth);
      frag.append(col);
    }

    this.podiumEl.append(frag);
  }

  private renderStandingBanner(snap: LeaderboardSnapshot, onPlayLevel?: () => void): void {
    if (!this.youBannerEl) return;
    this.youBannerEl.innerHTML = '';

    if (snap.userEntry) {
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
      heading.textContent = `${u.playerName} · Top ${snap.percentile ?? 1}%`;

      const sub = document.createElement('span');
      sub.textContent =
        snap.nextRankGap !== null && snap.rivalAbove
          ? `${u.score.toLocaleString()} pts · +${snap.nextRankGap.toLocaleString()} to pass ${snap.rivalAbove.playerName}`
          : `${u.score.toLocaleString()} pts · Reigning Champion!`;

      copy.append(heading, sub);
      left.append(rankPill, copy);

      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'lb-banner-action';
      jumpBtn.textContent = u.rank <= 3 ? '★ Podium' : 'Find Me ↓';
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
    heading.textContent = 'Not Ranked Yet';

    const sub = document.createElement('span');
    sub.textContent = `Top 10 starts at ${snap.topTenScore.toLocaleString()} · #1 is ${snap.leaderScore.toLocaleString()}`;

    copy.append(heading, sub);
    this.youBannerEl.append(copy);

    if (onPlayLevel) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'lb-banner-action is-primary';
      playBtn.textContent = 'Play Level';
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

    const avatar = createPearlAvatar(entry.initials, entry.avatarColor, 'sm');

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
      youTag.textContent = 'YOU';
      nameLine.append(youTag);
    }

    const meta = document.createElement('span');
    meta.className = 'lb-row-meta';
    meta.textContent = `${'★'.repeat(entry.stars)}${'☆'.repeat(3 - entry.stars)} · ${entry.maxStreak}× streak · ${entry.cleanPct}% clean`;

    info.append(nameLine, meta);

    const scoreEl = document.createElement('span');
    scoreEl.className = 'lb-row-score';
    scoreEl.textContent = entry.score.toLocaleString();

    row.append(rankEl, avatar, info, scoreEl);
    return row;
  }

  private renderList(snap: LeaderboardSnapshot): void {
    if (!this.listEl) return;
    this.listEl.innerHTML = '';

    const frag = document.createDocumentFragment();
    // Entries #4..#50 (Top 3 shine on the podium right above!)
    const listEntries = snap.topEntries.slice(3);
    for (const entry of listEntries) {
      frag.append(this.createRankRow(entry));
    }

    // If user placed outside Top 50, pin a clean divider + their immediate context below #50
    if (snap.userEntry && snap.userEntry.rank > 50) {
      const divider = document.createElement('div');
      divider.className = 'lb-ellipsis-divider';
      divider.textContent = `• • •  YOUR STANDING (#${snap.userEntry.rank} of ${snap.totalPlayers})  • • •`;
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
