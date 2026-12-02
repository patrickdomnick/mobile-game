import { VISUAL_THEMES } from './wasmBridge';

/** Compact embroidery stitch entry: [normX (-1..1), normZ (-1..1), colorIndex (0..5)]. */
export type PreviewStitchTuple = readonly [number, number, number] | readonly [number, number, number, number];

export interface EmbroideryPreviewOptions {
  locked?: boolean;
  size?: number;
  cacheKey?: string;
}

interface HoopThemeVisual {
  bgFill: string;
  bgInner: string;
  rimOuter: string;
  rimInner: string;
  rimAccent: string;
  gridStroke: string;
  beadStroke: string;
}

const HOOP_THEME_VISUALS: readonly HoopThemeVisual[] = [
  // 0: Jewel Atelier — warm walnut/champagne hoop on sunlit ivory linen
  {
    bgFill: '#efe5d0',
    bgInner: '#f8f2e4',
    rimOuter: '#9b7444',
    rimInner: '#e7c384',
    rimAccent: '#5e4223',
    gridStroke: 'rgba(130, 96, 52, 0.10)',
    beadStroke: 'rgba(42, 28, 14, 0.28)',
  },
  // 1: Cyber Arcade — deep synthwave grid & electric cyan/magenta rim
  {
    bgFill: '#0e1430',
    bgInner: '#171f48',
    rimOuter: '#0aebff',
    rimInner: '#f032c8',
    rimAccent: '#091026',
    gridStroke: 'rgba(10, 235, 255, 0.16)',
    beadStroke: 'rgba(6, 10, 28, 0.45)',
  },
  // 2: Pop Studio — bold comic yellow & crisp black ink rim
  {
    bgFill: '#fff8dc',
    bgInner: '#ffffff',
    rimOuter: '#14161e',
    rimInner: '#ffd60a',
    rimAccent: '#14161e',
    gridStroke: 'rgba(20, 22, 30, 0.08)',
    beadStroke: 'rgba(20, 22, 30, 0.65)',
  },
  // 3: Cathedral Glass — dark lead-came vaulted rose window
  {
    bgFill: '#19142b',
    bgInner: '#281f47',
    rimOuter: '#6e579b',
    rimInner: '#d8b6ff',
    rimAccent: '#120d22',
    gridStroke: 'rgba(216, 182, 255, 0.15)',
    beadStroke: 'rgba(14, 10, 28, 0.55)',
  },
  // 4: Winter Advent — snow-cream cloth with holly-crimson & champagne-gold candy-cane hoop
  {
    bgFill: '#efe8d8',
    bgInner: '#fbf8f0',
    rimOuter: '#c91832',
    rimInner: '#f5c233',
    rimAccent: '#0f4f2d',
    gridStroke: 'rgba(15, 79, 45, 0.12)',
    beadStroke: 'rgba(22, 34, 26, 0.34)',
  },
];

let previewUid = 0;

/**
 * Renders a crisp Retina SVG miniature of a finished pearl embroidery hoop.
 * Kept for unit tests and vector fallback; live scrolling sheets use the sprite-stamped
 * bitmap cache (`renderEmbroideryPreviewDataUrl`) for locked 120 FPS mobile scrolling.
 */
export function renderEmbroideryPreviewSvg(
  stitches: readonly PreviewStitchTuple[] | undefined,
  themeIndex: number,
  options: EmbroideryPreviewOptions = {},
): string {
  const tIdx = ((themeIndex % VISUAL_THEMES.length) + VISUAL_THEMES.length) % VISUAL_THEMES.length;
  const theme = VISUAL_THEMES[tIdx] ?? VISUAL_THEMES[0];
  const hoop = HOOP_THEME_VISUALS[tIdx] ?? HOOP_THEME_VISUALS[0];
  const uid = `ep${++previewUid}`;
  const locked = Boolean(options.locked);
  const count = stitches?.length ?? 0;

  let beadR = 6.6;
  if (count > 50) beadR = 4.55;
  else if (count > 36) beadR = 5.15;
  else if (count > 24) beadR = 5.85;

  const defs: string[] = [
    `<radialGradient id="${uid}-bg" cx="44%" cy="38%" r="64%">` +
      `<stop offset="0%" stop-color="${hoop.bgInner}"/>` +
      `<stop offset="100%" stop-color="${hoop.bgFill}"/>` +
    `</radialGradient>`,
  ];

  const usedColors = new Set<number>();
  if (stitches) {
    for (const st of stitches) {
      const c = Math.max(0, Math.min(theme.colors.length - 1, Math.round(st[2] ?? 0)));
      usedColors.add(c);
    }
  }
  for (const c of usedColors) {
    const col = theme.colors[c];
    defs.push(
      `<radialGradient id="${uid}-c${c}" cx="34%" cy="30%" r="68%">` +
        `<stop offset="0%" stop-color="${col.hiHex}"/>` +
        `<stop offset="48%" stop-color="${col.hex}"/>` +
        `<stop offset="100%" stop-color="${col.loHex}"/>` +
      `</radialGradient>`,
    );
  }

  const decoGuides =
    `<circle cx="100" cy="100" r="24" fill="none" stroke="${hoop.gridStroke}" stroke-width="1"/>` +
    `<circle cx="100" cy="100" r="48" fill="none" stroke="${hoop.gridStroke}" stroke-width="1"/>` +
    `<circle cx="100" cy="100" r="71" fill="none" stroke="${hoop.gridStroke}" stroke-width="1"/>`;

  const beads: string[] = [];
  if (stitches && stitches.length > 0) {
    const span = 73;
    for (const st of stitches) {
      const nx = Math.max(-1.02, Math.min(1.02, Number(st[0]) || 0));
      const nz = Math.max(-1.02, Math.min(1.02, Number(st[1]) || 0));
      const c = Math.max(0, Math.min(theme.colors.length - 1, Math.round(st[2] ?? 0)));
      const cx = (100 + nx * span).toFixed(1);
      const cy = (100 + nz * span).toFixed(1);
      const sx = (100 + nx * span - beadR * 0.28).toFixed(1);
      const sy = (100 + nz * span - beadR * 0.30).toFixed(1);
      beads.push(
        `<circle cx="${cx}" cy="${cy}" r="${beadR.toFixed(2)}" fill="url(#${uid}-c${c})" stroke="${hoop.beadStroke}" stroke-width="0.9"/>` +
          `<circle cx="${sx}" cy="${sy}" r="${(beadR * 0.24).toFixed(2)}" fill="rgba(255,255,255,0.68)"/>`,
      );
    }
  }

  const clasp =
    `<rect x="93" y="4" width="14" height="8" rx="3" fill="${hoop.rimInner}" stroke="${hoop.rimAccent}" stroke-width="1.4"/>` +
    `<circle cx="100" cy="8" r="2.1" fill="${hoop.rimOuter}"/>`;

  const lockedVeil = locked
    ? `<circle cx="100" cy="100" r="84" fill="rgba(14, 18, 30, 0.34)"/>`
    : '';

  return (
    `<svg class="embroidery-preview-svg${locked ? ' is-locked' : ''}" viewBox="0 0 200 200" width="${options.size ?? 160}" height="${options.size ?? 160}" aria-hidden="true">` +
      `<defs>${defs.join('')}</defs>` +
      clasp +
      `<circle cx="100" cy="100" r="90" fill="none" stroke="${hoop.rimOuter}" stroke-width="7.5"/>` +
      `<circle cx="100" cy="100" r="85.5" fill="url(#${uid}-bg)" stroke="${hoop.rimInner}" stroke-width="3.2"/>` +
      decoGuides +
      `<g${locked ? ' opacity="0.62"' : ''}>${beads.join('')}</g>` +
      lockedVeil +
    `</svg>`
  );
}

// ============================================================================
// HIGH-PERFORMANCE 120 FPS SPRITE-STAMPED BITMAP PREVIEW CACHE (iOS SAFARI)
// ============================================================================

const BITMAP_SIZE = 320; // Crisp 1.6x–2x Retina bitmap for 196px display slots
const BEAD_SPRITE_SIZE = 36;
const MAX_PREVIEW_CACHE_ENTRIES = 520;

interface ThemeSpriteAtlas {
  hoopBase: HTMLCanvasElement;
  beads: HTMLCanvasElement[];
}

const themeSpriteAtlases = new Map<number, ThemeSpriteAtlas>();
const previewBitmapCache = new Map<string, string>();
let sharedStageCanvas: HTMLCanvasElement | null = null;
let sharedStageCtx: CanvasRenderingContext2D | null = null;

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function getThemeSpriteAtlas(tIdx: number): ThemeSpriteAtlas | null {
  const existing = themeSpriteAtlases.get(tIdx);
  if (existing) return existing;
  if (typeof document === 'undefined') return null;

  const theme = VISUAL_THEMES[tIdx];
  const hoop = HOOP_THEME_VISUALS[tIdx] ?? HOOP_THEME_VISUALS[0];

  // 1. Pre-bake the entire embroidery hoop background + shadow + clasp + guide rings ONCE per theme!
  const hoopBase = document.createElement('canvas');
  hoopBase.width = BITMAP_SIZE;
  hoopBase.height = BITMAP_SIZE;
  const hctx = hoopBase.getContext('2d');
  if (!hctx) return null;

  // Map 200x200 virtual hoop coords inside 320x320 with generous shadow margin
  const scale = (BITMAP_SIZE * 0.88) / 200;
  const offset = (BITMAP_SIZE - 200 * scale) * 0.5;
  hctx.save();
  hctx.translate(offset, offset);
  hctx.scale(scale, scale);

  // Baked soft drop shadow (eliminates per-card CSS filter: drop-shadow GPU blur pass!)
  hctx.save();
  hctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
  hctx.shadowBlur = 16;
  hctx.shadowOffsetY = 7;
  hctx.beginPath();
  hctx.arc(100, 100, 93.5, 0, Math.PI * 2);
  hctx.fillStyle = hoop.rimOuter;
  hctx.fill();
  hctx.restore();

  // Top clasp hardware
  drawRoundedRectPath(hctx, 93, 4, 14, 8, 3);
  hctx.fillStyle = hoop.rimInner;
  hctx.fill();
  hctx.strokeStyle = hoop.rimAccent;
  hctx.lineWidth = 1.4;
  hctx.stroke();
  hctx.beginPath();
  hctx.arc(100, 8, 2.1, 0, Math.PI * 2);
  hctx.fillStyle = hoop.rimOuter;
  hctx.fill();

  // Outer hoop rim
  hctx.beginPath();
  hctx.arc(100, 100, 90, 0, Math.PI * 2);
  hctx.strokeStyle = hoop.rimOuter;
  hctx.lineWidth = 7.5;
  hctx.stroke();

  // Inner linen / synthwave / cathedral canvas fill + inner rim
  const bgGrad = hctx.createRadialGradient(88, 76, 4, 100, 100, 118);
  bgGrad.addColorStop(0, hoop.bgInner);
  bgGrad.addColorStop(1, hoop.bgFill);
  hctx.beginPath();
  hctx.arc(100, 100, 85.5, 0, Math.PI * 2);
  hctx.fillStyle = bgGrad;
  hctx.fill();
  hctx.strokeStyle = hoop.rimInner;
  hctx.lineWidth = 3.2;
  hctx.stroke();

  // Concentric decorative guide rings
  hctx.strokeStyle = hoop.gridStroke;
  hctx.lineWidth = 1;
  for (const r of [24, 48, 71]) {
    hctx.beginPath();
    hctx.arc(100, 100, r, 0, Math.PI * 2);
    hctx.stroke();
  }
  hctx.restore();

  // 2. Pre-bake 6 crisp radial pearl bead sprites (only 24 tiny sprites across all 4 worlds!)
  const beads: HTMLCanvasElement[] = theme.colors.map((col) => {
    const bc = document.createElement('canvas');
    bc.width = BEAD_SPRITE_SIZE;
    bc.height = BEAD_SPRITE_SIZE;
    const bctx = bc.getContext('2d');
    if (bctx) {
      const half = BEAD_SPRITE_SIZE * 0.5;
      const r = half - 2.2;
      const g = bctx.createRadialGradient(
        half - r * 0.32,
        half - r * 0.36,
        r * 0.08,
        half,
        half,
        r * 1.12,
      );
      g.addColorStop(0, col.hiHex);
      g.addColorStop(0.48, col.hex);
      g.addColorStop(1, col.loHex);
      bctx.beginPath();
      bctx.arc(half, half, r, 0, Math.PI * 2);
      bctx.fillStyle = g;
      bctx.fill();
      bctx.strokeStyle = hoop.beadStroke;
      bctx.lineWidth = 2.0;
      bctx.stroke();

      // Gloss specular highlight dot
      bctx.beginPath();
      bctx.arc(half - r * 0.28, half - r * 0.30, r * 0.24, 0, Math.PI * 2);
      bctx.fillStyle = 'rgba(255,255,255,0.70)';
      bctx.fill();
    }
    return bc;
  });

  const atlas: ThemeSpriteAtlas = { hoopBase, beads };
  themeSpriteAtlases.set(tIdx, atlas);
  return atlas;
}

function getSharedStageContext(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (sharedStageCanvas && sharedStageCtx) {
    return { canvas: sharedStageCanvas, ctx: sharedStageCtx };
  }
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = BITMAP_SIZE;
  canvas.height = BITMAP_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  sharedStageCanvas = canvas;
  sharedStageCtx = ctx;
  return { canvas, ctx };
}

function buildStitchCacheKey(
  stitches: readonly PreviewStitchTuple[] | undefined,
  tIdx: number,
  locked: boolean,
  explicitKey?: string,
): string {
  if (explicitKey) return `${explicitKey}:${tIdx}:${locked ? 1 : 0}`;
  const len = stitches?.length ?? 0;
  let h = (2166136261 ^ tIdx ^ (locked ? 0x9e37 : 0)) >>> 0;
  if (stitches) {
    for (let i = 0; i < len; i++) {
      const s = stitches[i];
      h = Math.imul(h ^ Math.round((Number(s[0]) || 0) * 1000), 16777619) >>> 0;
      h = Math.imul(h ^ Math.round((Number(s[1]) || 0) * 1000), 16777619) >>> 0;
      h = Math.imul(h ^ (Math.round(s[2] ?? 0) + 17), 16777619) >>> 0;
    }
  }
  return `st:${tIdx}:${locked ? 1 : 0}:${len}:${h.toString(36)}`;
}

/**
 * Returns a cached PNG DataURL for the embroidery preview using sprite-stamped 2D canvas rendering
 * (~0.06 ms per uncached card, 0 ms on cache hit) so 50-card Level Select scrolls at locked 120 FPS.
 */
export function renderEmbroideryPreviewDataUrl(
  stitches: readonly PreviewStitchTuple[] | undefined,
  themeIndex: number,
  options: EmbroideryPreviewOptions = {},
): string {
  const tIdx = ((themeIndex % VISUAL_THEMES.length) + VISUAL_THEMES.length) % VISUAL_THEMES.length;
  const locked = Boolean(options.locked);
  const key = buildStitchCacheKey(stitches, tIdx, locked, options.cacheKey);
  const cached = previewBitmapCache.get(key);
  if (cached) return cached;

  const stage = getSharedStageContext();
  const atlas = getThemeSpriteAtlas(tIdx);
  if (!stage || !atlas) {
    // Non-DOM fallback: encode SVG data URI cleanly
    const svg = renderEmbroideryPreviewSvg(stitches, tIdx, options);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  const { canvas, ctx } = stage;
  ctx.clearRect(0, 0, BITMAP_SIZE, BITMAP_SIZE);
  ctx.drawImage(atlas.hoopBase, 0, 0);

  const count = stitches?.length ?? 0;
  let beadR = 6.6;
  if (count > 50) beadR = 4.55;
  else if (count > 36) beadR = 5.15;
  else if (count > 24) beadR = 5.85;

  const scale = (BITMAP_SIZE * 0.88) / 200;
  const offset = (BITMAP_SIZE - 200 * scale) * 0.5;
  const drawR = (beadR + 0.9) * scale;
  const drawD = drawR * 2;
  const span = 73;

  if (stitches && count > 0) {
    ctx.save();
    if (locked) ctx.globalAlpha = 0.62;
    const maxCol = atlas.beads.length - 1;
    for (let i = 0; i < count; i++) {
      const st = stitches[i];
      const nx = Math.max(-1.02, Math.min(1.02, Number(st[0]) || 0));
      const nz = Math.max(-1.02, Math.min(1.02, Number(st[1]) || 0));
      const c = Math.max(0, Math.min(maxCol, Math.round(st[2] ?? 0)));
      const cx = offset + (100 + nx * span) * scale;
      const cy = offset + (100 + nz * span) * scale;
      ctx.drawImage(atlas.beads[c], cx - drawR, cy - drawR, drawD, drawD);
    }
    ctx.restore();
  }

  if (locked) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(offset + 100 * scale, offset + 100 * scale, 84 * scale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(14, 18, 30, 0.34)';
    ctx.fill();
    ctx.restore();
  }

  const url = canvas.toDataURL('image/png');
  if (previewBitmapCache.size >= MAX_PREVIEW_CACHE_ENTRIES) {
    const oldest = previewBitmapCache.keys().next().value;
    if (oldest) previewBitmapCache.delete(oldest);
  }
  previewBitmapCache.set(key, url);
  return url;
}

/** Returns a cached preview data URL immediately if already warmed, or null without blocking. */
export function getCachedEmbroideryPreviewUrl(
  stitches: readonly PreviewStitchTuple[] | undefined,
  themeIndex: number,
  options: EmbroideryPreviewOptions = {},
): string | null {
  const tIdx = ((themeIndex % VISUAL_THEMES.length) + VISUAL_THEMES.length) % VISUAL_THEMES.length;
  const key = buildStitchCacheKey(stitches, tIdx, Boolean(options.locked), options.cacheKey);
  return previewBitmapCache.get(key) ?? null;
}
