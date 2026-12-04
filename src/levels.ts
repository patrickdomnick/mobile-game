import type { SeasonalEventDef } from './events';
import { t } from './i18n';
import { CHAPTERS, CURATED_LEVELS, type ChapterDef } from './wasmBridge';

// v7: catalog version 6 (Pearl Loom v4.0.0 scoring reset) — never serve a pre-reset catalog from cache.
const LEVELS_CACHE_KEY = 'pearl-loom-levels-catalog-v7';

export function getLevelTierLabel(lvl: {
  id?: number;
  noBlockers?: boolean;
  boardShape?: number;
  difficulty: number;
  maxHearts?: number;
  maxRainbows?: number;
  maxHidden?: number;
  maxLocked?: number;
}): string {
  const pos = typeof lvl.id === 'number' ? ((lvl.id % 55) + 55) % 55 : -1;
  if (pos === 1 && (lvl.maxHearts ?? 0) > 0) return t('tier.heartIntro');
  if (pos === 11 && (lvl.maxRainbows ?? 0) > 0 && (lvl.maxHearts ?? 0) === 0) return t('tier.rainbowIntro');
  if (pos === 21 && (lvl.maxHidden ?? 0) > 0 && (lvl.maxHearts ?? 0) === 0) return t('tier.hiddenIntro');
  if (pos === 31 && (lvl.maxLocked ?? 0) > 0 && (lvl.maxHearts ?? 0) === 0) return t('tier.lockedIntro');
  if (lvl.noBlockers || lvl.difficulty <= 0) return t('tier.warmUp');
  if (lvl.boardShape && lvl.boardShape > 0) return t('tier.funShape');
  if (lvl.difficulty <= 2) return t('tier.easy');
  if (lvl.difficulty <= 4) return t('tier.medium');
  if (lvl.difficulty <= 6) return t('tier.challenging');
  if (lvl.difficulty <= 8) return t('tier.hard');
  if (lvl.difficulty <= 10) return t('tier.expert');
  if (lvl.difficulty <= 11) return t('tier.masterpiece');
  return t('tier.hardcore');
}

/** Compact 4-tuple stitch entry in levels.json: [x, z, colorIndex, layerIndex]. */
export type RemoteStitchTuple = readonly [number, number, number, number];

export interface RemoteLevelDef {
  id: number;
  chapter: number;
  theme: number;
  name: string;
  cols: number;
  rows: number;
  difficulty: number;
  seed: number;
  noBlockers?: boolean;
  maxHearts?: number;
  maxRainbows?: number;
  maxHidden?: number;
  maxLocked?: number;
  boardShape?: number;
  stitches?: readonly RemoteStitchTuple[];
  // Derived UI summary fields
  grid: string;
  pearls: number;
  colors: readonly number[];
}

export interface RemoteChapterDef extends ChapterDef {
  levelIds: readonly number[];
}

export interface LevelsCatalog {
  version: number;
  source: 'network' | 'cache' | 'builtin';
  chapters: readonly RemoteChapterDef[];
  levels: readonly RemoteLevelDef[];
  events: readonly SeasonalEventDef[];
}

interface RawLevelEntry {
  id: number;
  chapter: number;
  theme: number;
  name: string;
  cols: number;
  rows: number;
  difficulty: number;
  seed: number;
  noBlockers?: boolean;
  maxHearts?: number;
  maxRainbows?: number;
  maxHidden?: number;
  maxLocked?: number;
  boardShape?: number;
  stitches: RemoteStitchTuple[];
}

interface RawLevelsPayload {
  version?: number;
  chapters?: Array<{
    id: number;
    roman: string;
    name: string;
    shortName: string;
    themeId: number;
    subtitle: string;
  }>;
  levels?: RawLevelEntry[];
  events?: Array<{
    index?: number;
    id: string;
    name: string;
    shortName?: string;
    subtitle?: string;
    themeId?: number;
    activeMonth?: number;
    levels?: RawLevelEntry[];
  }>;
}

function normalizeLevelEntry(item: RawLevelEntry): RemoteLevelDef | null {
  if (
    !item ||
    typeof item.id !== 'number' ||
    typeof item.cols !== 'number' ||
    typeof item.rows !== 'number' ||
    !Array.isArray(item.stitches) ||
    item.stitches.length === 0
  ) {
    return null;
  }
  const colorSet = new Set<number>();
  for (const st of item.stitches) {
    if (Array.isArray(st) && typeof st[2] === 'number') {
      colorSet.add(st[2]);
    }
  }
  const colors = Array.from(colorSet).sort((a, b) => a - b);
  return {
    id: item.id,
    chapter: item.chapter ?? 0,
    theme: item.theme ?? 0,
    name: String(item.name || `Pattern ${item.id + 1}`),
    cols: item.cols,
    rows: item.rows,
    difficulty: item.difficulty ?? 1,
    seed: (item.seed >>> 0) || (item.id + 1) * 1009,
    noBlockers: Boolean(item.noBlockers),
    maxHearts: typeof item.maxHearts === 'number' ? item.maxHearts : 0,
    maxRainbows: typeof item.maxRainbows === 'number' ? item.maxRainbows : 0,
    maxHidden: typeof item.maxHidden === 'number' ? item.maxHidden : 0,
    maxLocked: typeof item.maxLocked === 'number' ? item.maxLocked : 0,
    boardShape: typeof item.boardShape === 'number' ? item.boardShape : 0,
    stitches: item.stitches,
    grid: `${item.cols}×${item.rows}`,
    pearls: item.stitches.length,
    colors,
  };
}

function buildBuiltinEvents(): SeasonalEventDef[] {
  const names = [
    'Advent Candle', 'Gingerbread Heart', 'Holly Berry', 'Tinsel Star', 'Mistletoe Ring',
    'St. Nicholas Pine', 'Cinnamon Swirl', 'Sleigh Bells', 'Northern Aurora', 'Ribbon Gift Box',
    'Candy Cane Lace', 'Frost Snowflake', 'Wrapped Presents', 'Fireside Glow', 'Starlight Garland',
    'Winter Solstice', 'Nutcracker Vault', 'Yuletide Bell', 'Golden Reindeer', 'Silver Sleigh',
    'Advent Wreath', 'Midnight Carol', 'Bethlehem Crown', 'Christmas Eve Star',
  ];
  const levels: RemoteLevelDef[] = names.map((name, idx) => {
    const day = idx + 1;
    const cols = day <= 5 ? 5 : day <= 10 ? 6 : day <= 16 ? 7 : 8;
    const rows = day <= 5 ? 5 : day <= 8 ? 5 : day <= 11 ? 6 : day <= 16 ? 7 : day <= 20 ? 7 : 8;
    const colorCount = day <= 3 ? 3 : day <= 8 ? 4 : day <= 15 ? 5 : 6;
    return {
      id: day,
      chapter: 0,
      theme: 4,
      name,
      cols,
      rows,
      difficulty: day <= 2 ? 0 : Math.min(11, Math.ceil(day / 2)),
      seed: (0x12250000 + day * 257 + 31) >>> 0,
      noBlockers: day <= 2,
      maxHearts: day === 1 || day === 9 || day === 13 || day === 17 ? 0 : 2,
      maxRainbows: day >= 9 && day !== 13 && day !== 17 ? 1 : 0,
      maxHidden: day >= 13 && day !== 17 ? 2 : 0,
      maxLocked: day >= 17 ? 2 : 0,
      boardShape: 0,
      grid: `${cols}×${rows}`,
      pearls: Math.min(62, 12 + day * 2),
      colors: [0, 1, 2, 3, 5, 4].slice(0, colorCount).sort((a, b) => a - b),
    };
  });
  return [
    {
      index: 0,
      id: 'christmas',
      name: 'Winter Advent',
      shortName: 'Advent',
      subtitle: '24 festive patterns · Dec 1–24',
      themeId: 4,
      activeMonth: 12,
      levels,
    },
  ];
}

function normalizePayload(raw: RawLevelsPayload, source: 'network' | 'cache'): LevelsCatalog | null {
  if (!raw || !Array.isArray(raw.chapters) || !Array.isArray(raw.levels) || raw.levels.length === 0) {
    return null;
  }

  const levels: RemoteLevelDef[] = [];
  for (const item of raw.levels) {
    const norm = normalizeLevelEntry(item);
    if (norm) levels.push(norm);
  }

  if (levels.length === 0) return null;

  const chapters: RemoteChapterDef[] = raw.chapters.map((ch) => {
    const matching = levels.filter((l) => l.chapter === ch.id);
    const firstIdx = matching.length > 0 ? levels.indexOf(matching[0]) : 0;
    return {
      id: ch.id,
      roman: ch.roman || String(ch.id + 1),
      name: ch.name || `World ${ch.id + 1}`,
      shortName: ch.shortName || ch.name || `World ${ch.id + 1}`,
      themeId: ch.themeId ?? 0,
      subtitle: ch.subtitle || '',
      startIndex: Math.max(0, firstIdx),
      count: matching.length,
      levelIds: matching.map((l) => l.id),
    };
  });

  const events: SeasonalEventDef[] = [];
  if (Array.isArray(raw.events)) {
    for (let i = 0; i < raw.events.length; i++) {
      const ev = raw.events[i];
      if (!ev || typeof ev.id !== 'string' || !Array.isArray(ev.levels) || ev.levels.length === 0) continue;
      const evLevels: RemoteLevelDef[] = [];
      for (const item of ev.levels) {
        const norm = normalizeLevelEntry(item);
        if (norm) evLevels.push(norm);
      }
      if (evLevels.length === 0) continue;
      events.push({
        index: typeof ev.index === 'number' ? ev.index : i,
        id: ev.id,
        name: String(ev.name || ev.id),
        shortName: String(ev.shortName || ev.name || ev.id),
        subtitle: String(ev.subtitle || ''),
        themeId: typeof ev.themeId === 'number' ? ev.themeId : 4,
        activeMonth: typeof ev.activeMonth === 'number' ? ev.activeMonth : 12,
        levels: evLevels,
      });
    }
  }

  return {
    version: typeof raw.version === 'number' ? raw.version : 1,
    source,
    chapters,
    levels,
    events: events.length > 0 ? events : buildBuiltinEvents(),
  };
}

export function getBuiltinLevelsCatalog(): LevelsCatalog {
  const levels: RemoteLevelDef[] = CURATED_LEVELS.map((l) => {
    const [cStr, rStr] = l.grid.split('×');
    return {
      id: l.id,
      chapter: l.chapter,
      theme: l.theme,
      name: l.name,
      cols: Number(cStr) || 5,
      rows: Number(rStr) || 5,
      difficulty: l.difficulty,
      noBlockers: l.noBlockers,
      maxHearts: l.maxHearts,
      maxRainbows: l.maxRainbows,
      maxHidden: l.maxHidden,
      maxLocked: l.maxLocked,
      boardShape: l.boardShape,
      seed: (l.id + 1) * 1001,
      grid: l.grid,
      pearls: l.pearls,
      colors: l.colors,
    };
  });

  const chapters: RemoteChapterDef[] = CHAPTERS.map((ch) => {
    const matching = levels.filter((l) => l.chapter === ch.id);
    return {
      ...ch,
      count: matching.length,
      levelIds: matching.map((l) => l.id),
    };
  });

  return {
    version: 5,
    source: 'builtin',
    chapters,
    levels,
    events: buildBuiltinEvents(),
  };
}

/**
 * Fetches curated levels from server JSON (`./levels.json`) so new levels can be pushed without an app update.
 * Offline play is served by the Service Worker cache (levels.json is precached), so the catalog is no longer
 * copied into localStorage on every launch (that was a ~200 KB synchronous write on the main thread).
 */
export async function loadLevelsCatalog(url = './levels.json'): Promise<LevelsCatalog> {
  // 1. Network (via the Service Worker, which falls back to its cache when the network is slow or offline)
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.ok) {
      const raw = (await res.json()) as RawLevelsPayload;
      const parsed = normalizePayload(raw, 'network');
      if (parsed) {
        try {
          // Free the legacy localStorage copy written by earlier versions.
          localStorage.removeItem(LEVELS_CACHE_KEY);
        } catch {
          // Storage unavailable -> nothing to clean up
        }
        return parsed;
      }
    }
  } catch {
    // Offline or restricted network -> fall through to cached catalog
  }

  // 2. Legacy localStorage copy from earlier versions (offline without a Service Worker cache)
  try {
    const cachedStr = localStorage.getItem(LEVELS_CACHE_KEY);
    if (cachedStr) {
      const parsed = normalizePayload(JSON.parse(cachedStr) as RawLevelsPayload, 'cache');
      if (parsed) return parsed;
    }
  } catch {
    // Corrupted cache -> fall through to built-in catalog
  }

  // 3. Built-in compiled fallback (first-ever offline launch)
  return getBuiltinLevelsCatalog();
}
