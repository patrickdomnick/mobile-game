import {
  getCachedEmbroideryPreviewUrl,
  renderEmbroideryPreviewDataUrl,
  type PreviewStitchTuple,
} from '../preview';

export interface SquareCardRankChip {
  label: string;
  tier: 'gold' | 'top' | 'ranked' | 'browse';
  ariaLabel: string;
  onClick: () => void;
}

export interface SquareArchiveCardOptions {
  badgeLeft: string;
  badgeRight: string;
  statusText: string;
  statusClass: 'gallery-star' | 'gallery-play-chip' | 'gallery-lock-chip';
  title: string;
  scoreLabel: string;
  stitches: ReadonlyArray<PreviewStitchTuple> | undefined;
  themeId: number;
  completed?: boolean;
  stars?: number;
  current?: boolean;
  locked?: boolean;
  lockOverlayText?: string;
  paletteDots?: string[];
  footerRightText: string;
  footerRightClass: 'square-card-specials' | 'square-card-sub' | 'gallery-play-chip';
  footerLeftSub?: string;
  rankChip?: SquareCardRankChip;
  dataset?: Record<string, string>;
  previewCacheKey?: string;
  /** When true, uses cached bitmap immediately if warm, or registers a deferred hydration callback. */
  onRegisterDeferredPreview?: (hydrate: () => void) => void;
  onClick: (card: HTMLElement) => void;
}

/**
 * Builds a precision 1-<rect> SVG star-tier border overlay (pathLength=400):
 *  - 2 stars: 8 symmetrical dashes (4 centered on corners + 4 centered on edges) with crisp whitespace gaps.
 *  - 1 star:  4 clean curved corner lines hugging only the 4 rounded corners.
 */
function buildStarBorderOverlay(stars: 1 | 2): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', `card-star-frame card-star-frame-${stars}`);
  svg.setAttribute('viewBox', '0 0 320 320');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const rect = document.createElementNS(ns, 'rect');
  rect.setAttribute('x', '2');
  rect.setAttribute('y', '2');
  rect.setAttribute('width', '316');
  rect.setAttribute('height', '316');
  rect.setAttribute('rx', '23');
  rect.setAttribute('ry', '23');
  rect.setAttribute('fill', 'none');
  rect.setAttribute('pathLength', '400');
  rect.setAttribute('stroke', 'currentColor');
  rect.setAttribute('stroke-width', '3.4');
  rect.setAttribute('stroke-linecap', 'round');

  if (stars === 2) {
    // 8 symmetrical segments (period 50): centered precisely on all 4 corners (94.1) & 4 edges (44.1)
    rect.setAttribute('stroke-dasharray', '28 22');
    rect.setAttribute('stroke-dashoffset', '20');
  } else {
    // 4 clean curved corner lines (period 100): centered precisely on all 4 rounded corners (94.1)
    rect.setAttribute('stroke-dasharray', '32 68');
    rect.setAttribute('stroke-dashoffset', '21.9');
  }

  svg.append(rect);
  return svg;
}

/**
 * Single DRY factory for Pearl Loom's 1-column square embroidery cards across
 * Level Select, Daily Library, Random Archive, and Custom Collection.
 */
export function createSquareArchiveCard(opts: SquareArchiveCardOptions): HTMLDivElement {
  const starTier =
    opts.completed && typeof opts.stars === 'number'
      ? (Math.max(1, Math.min(3, Math.round(opts.stars))) as 1 | 2 | 3)
      : opts.completed
        ? 3
        : 0;

  // Use div[role=button] so inner Rank pill <button> is valid accessible HTML (zero nested <button>!)
  const card = document.createElement('div');
  card.setAttribute('role', 'button');
  card.tabIndex = 0;
  card.className =
    `square-level-card` +
    `${opts.completed ? ' is-completed' : ''}` +
    `${starTier > 0 ? ` is-stars-${starTier}` : ''}` +
    `${opts.current ? ' is-current' : ''}` +
    `${opts.locked ? ' is-locked' : ''}`;

  if (opts.dataset) {
    for (const [k, v] of Object.entries(opts.dataset)) {
      card.dataset[k] = v;
    }
  }
  if (starTier > 0) {
    card.dataset.stars = String(starTier);
  }
  if (typeof opts.locked === 'boolean') {
    card.setAttribute('aria-disabled', opts.locked ? 'true' : 'false');
  }

  // Precision SVG star-tier border frame for 1-star (corners only) & 2-star (dashed lines)
  if (starTier === 1 || starTier === 2) {
    card.append(buildStarBorderOverlay(starTier));
  }

  // Top header row
  const head = document.createElement('div');
  head.className = 'square-card-head';

  const badges = document.createElement('span');
  badges.className = 'gallery-lvl-badges';

  const numEl = document.createElement('span');
  numEl.className = 'gallery-lvl-num';
  numEl.textContent = opts.badgeLeft;

  const gridEl = document.createElement('span');
  gridEl.className = 'gallery-lvl-grid';
  gridEl.textContent = opts.badgeRight;

  badges.append(numEl, gridEl);

  const headRight = document.createElement('div');
  headRight.className = 'square-card-head-right';

  if (opts.rankChip) {
    const rankBtn = document.createElement('button');
    rankBtn.type = 'button';
    rankBtn.className = `card-rank-btn is-${opts.rankChip.tier}`;
    rankBtn.textContent = opts.rankChip.label;
    rankBtn.setAttribute('aria-label', opts.rankChip.ariaLabel);
    const rankClick = opts.rankChip.onClick;
    rankBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      rankClick();
    });
    headRight.append(rankBtn);
  }

  const statusEl = document.createElement('span');
  statusEl.className = opts.statusClass;
  statusEl.textContent = opts.statusText;
  headRight.append(statusEl);

  head.append(badges, headRight);

  // Center cached Retina bitmap embroidery preview (1 lightweight <img> node instead of ~150 SVG nodes!)
  const previewWrap = document.createElement('div');
  previewWrap.className = 'square-card-preview';

  const img = document.createElement('img');
  img.className = `embroidery-preview-svg${opts.locked ? ' is-locked' : ''}`;
  img.width = 196;
  img.height = 196;
  img.alt = '';
  img.decoding = 'async';
  img.setAttribute('aria-hidden', 'true');

  const previewOpts = {
    locked: Boolean(opts.locked),
    size: 196,
    cacheKey: opts.previewCacheKey,
  };
  const warmUrl = getCachedEmbroideryPreviewUrl(opts.stitches, opts.themeId, previewOpts);
  if (warmUrl) {
    img.src = warmUrl;
  } else if (opts.onRegisterDeferredPreview) {
    opts.onRegisterDeferredPreview(() => {
      if (!img.src) {
        img.src = renderEmbroideryPreviewDataUrl(opts.stitches, opts.themeId, previewOpts);
      }
    });
  } else {
    img.src = renderEmbroideryPreviewDataUrl(opts.stitches, opts.themeId, previewOpts);
  }
  previewWrap.append(img);

  if (opts.locked && opts.lockOverlayText) {
    const lockTag = document.createElement('span');
    lockTag.className = 'square-lock-overlay';
    lockTag.textContent = opts.lockOverlayText;
    previewWrap.append(lockTag);
  }

  // Bottom metadata row
  const foot = document.createElement('div');
  foot.className = 'square-card-foot';

  const titleRow = document.createElement('div');
  titleRow.className = 'square-card-title-row';

  const nameEl = document.createElement('span');
  nameEl.className = 'square-card-name';
  nameEl.textContent = opts.title;

  const scoreTag = document.createElement('span');
  scoreTag.className = 'square-card-score';
  scoreTag.textContent = opts.scoreLabel;

  titleRow.append(nameEl, scoreTag);

  const metaRow = document.createElement('div');
  metaRow.className = 'square-card-meta-row';

  if (opts.paletteDots && opts.paletteDots.length > 0) {
    const dots = document.createElement('div');
    dots.className = 'square-card-dots';
    for (const hex of opts.paletteDots) {
      const d = document.createElement('span');
      d.className = 'gallery-dot';
      d.style.backgroundColor = hex;
      dots.append(d);
    }
    metaRow.append(dots);
  } else {
    const subLeft = document.createElement('span');
    subLeft.className = 'square-card-sub';
    subLeft.textContent = opts.footerLeftSub ?? '';
    metaRow.append(subLeft);
  }

  const rightMeta = document.createElement('span');
  rightMeta.className = opts.footerRightClass;
  rightMeta.textContent = opts.footerRightText;
  metaRow.append(rightMeta);

  foot.append(titleRow, metaRow);
  card.append(head, previewWrap, foot);
  card.addEventListener('click', () => opts.onClick(card));
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      opts.onClick(card);
    }
  });
  return card;
}

/** Single DRY factory for empty archive cards across Daily, Random, and Custom sheets. */
export function createEmptyArchiveCard(icon: string, heading: string, copy: string): HTMLDivElement {
  const empty = document.createElement('div');
  empty.className = 'empty-archive-card';

  const iconEl = document.createElement('span');
  iconEl.className = 'empty-archive-icon';
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.textContent = icon;

  const titleEl = document.createElement('strong');
  titleEl.textContent = heading;

  const pEl = document.createElement('p');
  pEl.textContent = copy;

  empty.append(iconEl, titleEl, pEl);
  return empty;
}
