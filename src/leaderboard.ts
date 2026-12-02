import { formatEventBoardKey, type SeasonalEventDef } from './events';
import type { RemoteLevelDef } from './levels';
import { getThemePalette } from './wasmBridge';

export type LeaderboardBoardKey =
  | { kind: 'curated'; levelId: number }
  | { kind: 'daily'; dateKey: number }
  | { kind: 'event'; eventId: string; editionYear: number; day: number };

export interface LeaderboardEntry {
  rank: number;
  playerName: string;
  initials: string;
  avatarColor: string;
  avatarSkin?: string;
  avatarFrame?: string;
  avatarEmblem?: string;
  score: number;
  stars: number;
  maxStreak: number;
  cleanPct: number;
  isCurrentUser: boolean;
}

export interface UserAvatarProfile {
  avatarColor: string;
  avatarSkin: string;
  avatarFrame: string;
  avatarEmblem: string;
  ownedCosmetics: string[];
}

export interface LeaderboardUserRun {
  score: number;
  stars: number;
  maxStreak: number;
  cleanPct?: number;
  previousBestScore?: number | null;
}

export interface LeaderboardBoardMeta {
  boardKey: LeaderboardBoardKey;
  title: string;
  subtitle: string;
  eyebrow: string;
  themeId: number;
  grid: string;
  pearls: number;
  colorCount: number;
  maxHearts?: number;
  maxRainbows?: number;
  noBlockers?: boolean;
  isHardcore?: boolean;
}

export interface LeaderboardQueryParams {
  meta: LeaderboardBoardMeta;
  playerName: string;
  userRun: LeaderboardUserRun | null;
}

export interface LeaderboardRankSummary {
  rank: number;
  totalPlayers: number;
  percentile: number;
  tier: 'gold' | 'top' | 'ranked';
}

export interface LeaderboardSnapshot {
  boardKey: LeaderboardBoardKey;
  eyebrow: string;
  title: string;
  subtitle: string;
  themeId: number;
  grid: string;
  totalPlayers: number;
  podium: LeaderboardEntry[];
  topEntries: LeaderboardEntry[];
  userEntry: LeaderboardEntry | null;
  rivalAbove: LeaderboardEntry | null;
  rivalBelow: LeaderboardEntry | null;
  percentile: number | null;
  rankDelta: number | null;
  previousRank: number | null;
  nextRankGap: number | null;
  topTenScore: number;
  leaderScore: number;
  source: 'mock' | 'live' | 'cache' | 'offline';
  offlineNotice?: string;
}

export interface LeaderboardRejectionInfo {
  boardKey: string;
  status: number;
  reason: string;
  maxAllowed?: number;
  at: number;
}

export interface LeaderboardConnectionState {
  mode: 'mock' | 'cloudflare';
  status: 'mock' | 'online' | 'offline' | 'degraded';
  pendingOutbox: number;
  linkedDevices: number;
  hasDeviceToken: boolean;
  lastRejection?: LeaderboardRejectionInfo | null;
}

export interface SyncCodeResult {
  code: string;
  expiresAt: number;
}

export interface CloudScoreRecord {
  boardKey: string;
  score: number;
  stars: number;
  maxStreak: number;
  cleanPct?: number;
  updatedAt?: number;
}

export interface FullSyncResult {
  ok: boolean;
  displayName?: string;
  avatarColor?: string;
  avatarSkin?: string;
  avatarFrame?: string;
  avatarEmblem?: string;
  ownedCosmetics?: string[];
  linkedDevices?: number;
  mergedCount?: number;
  rejectedCount?: number;
  remoteScores: CloudScoreRecord[];
}

export interface LinkAccountResult {
  ok: boolean;
  displayName?: string;
  avatarColor?: string;
  avatarSkin?: string;
  avatarFrame?: string;
  avatarEmblem?: string;
  ownedCosmetics?: string[];
  linkedDevices?: number;
  remoteScores?: CloudScoreRecord[];
  error?: string;
}

export interface LocalScoreMergeItem {
  boardKey: string;
  score: number;
  stars: number;
  maxStreak: number;
  cleanPct?: number;
}

export type FeedbackCategory = 'bug' | 'feedback' | 'idea';

export interface FeedbackSubmission {
  category: FeedbackCategory;
  message: string;
  displayName?: string;
  appVersion?: string;
  screen?: string;
  levelKey?: string;
  diagnostics?: Record<string, string | number | boolean | null>;
}

export interface FeedbackResult {
  ok: boolean;
  id?: string;
  error?: string;
}

export function boardKeyToString(key: LeaderboardBoardKey): string {
  if (key.kind === 'curated') return `curated:${key.levelId}`;
  if (key.kind === 'daily') return `daily:${key.dateKey}`;
  return formatEventBoardKey(key.eventId, key.editionYear, key.day);
}

/**
 * Offline-first, backend-ready leaderboard abstraction.
 * Supports synchronous cache reads (for 120 FPS Level Select) and non-blocking async
 * Cloudflare Workers + D1 operations that NEVER throw or freeze the UI when offline.
 */
export interface LeaderboardProvider {
  getMode(): 'mock' | 'cloudflare';
  getConnectionState(): LeaderboardConnectionState;
  getBoardSnapshot(params: LeaderboardQueryParams): LeaderboardSnapshot;
  getCachedBoardSnapshot(params: LeaderboardQueryParams): LeaderboardSnapshot | null;
  getUserRankSummary(params: LeaderboardQueryParams): LeaderboardRankSummary | null;
  fetchBoardSnapshot(params: LeaderboardQueryParams): Promise<LeaderboardSnapshot>;
  submitRun(params: LeaderboardQueryParams, durationMs: number): Promise<LeaderboardSnapshot | null>;
  refreshMyRankSummaries(): Promise<boolean>;
  syncServerClock(): Promise<boolean>;
  syncAllScores(
    localScores: readonly LocalScoreMergeItem[],
    opts?: { bypassCircuit?: boolean; displayName?: string },
  ): Promise<FullSyncResult>;
  syncDisplayName(name: string): Promise<boolean>;
  syncProfile(profile: {
    displayName?: string;
    avatarColor?: string;
    avatarSkin?: string;
    avatarFrame?: string;
    avatarEmblem?: string;
    ownedCosmetics?: string[];
  }): Promise<boolean>;
  generateSyncCode(): Promise<SyncCodeResult | null>;
  linkWithSyncCode(code: string, localScores: readonly LocalScoreMergeItem[]): Promise<LinkAccountResult>;
  unlinkDevice(): void;
  flushOutbox(): Promise<number>;
  resetCircuitBreaker(): void;
  submitFeedback(submission: FeedbackSubmission): Promise<FeedbackResult>;
}

interface MockRivalRow {
  playerName: string;
  initials: string;
  avatarColor: string;
  score: number;
  stars: number;
  maxStreak: number;
  cleanPct: number;
}

interface CachedMockField {
  totalPlayers: number;
  rows: MockRivalRow[];
}

// 96 curated tasteful artisan/world-themed player handles for authentic local preview
const MOCK_HANDLES: readonly string[] = [
  'Aurelia', 'Sora.K', 'LoomFox', 'Clara V.', 'Kenji_P', 'Vespera', 'Nadia R.', 'MiloStitch',
  'Tessa B.', 'Oskar L.', 'Yuki.M', 'Bramwell', 'Hana_S', 'Eloise', 'Ronan C.', 'Zara.Q',
  'Lina.W', 'Theo_K', 'Mirabel', 'Dario F.', 'Freya.N', 'Caleb H.', 'Anika_J', 'Soren D.',
  'Isla.V', 'Mateo G.', 'Nora_T', 'Kian.B', 'Sylvie', 'Rafa.M', 'MeiLin', 'Arthur P.',
  'Camille', 'Toby.S', 'Elara_X', 'Devon R.', 'Priya.K', 'Felix_L', 'Amara', 'Jonas.W',
  'Klara_E', 'Nico.D', 'Maren', 'Hugo_V', 'Leila.A', 'Samir P.', 'Gwen_H', 'Luca.B',
  'Yuna.T', 'Rowan_C', 'Talia F.', 'Emil.K', 'Vera_M', 'Callum', 'Sienna', 'Idris.N',
  'Anya_R', 'Bastian', 'Poppy.L', 'Kaito_S', 'Odette', 'Marek.Z', 'Cleo_P', 'Gideon',
  'Esme.W', 'Henrik', 'Mina_H', 'Casper', 'Saffron', 'Dante.R', 'Noemi_K', 'Alaric',
  'PearlWisp', 'SilkWeaver', 'GoldHoop', 'PrismDot', 'VelvetPin', 'NeonLoom', 'CoralGem', 'OpalArc',
  'Juno.F', 'Ewan_B', 'Lyra.C', 'Stellan', 'Iris_G', 'Benoit', 'Nyla.M', 'Orson_T',
  'Maeve.D', 'Kieran', 'Zoe_V', 'Cyrus.H', 'Paloma', 'Viggo_N', 'Flora.S', 'Rory_K',
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashBoardKey(key: LeaderboardBoardKey): number {
  if (key.kind === 'curated') {
    return (0x9e3779b1 ^ Math.imul(key.levelId + 17, 0x85ebca6b)) >>> 0;
  }
  if (key.kind === 'event') {
    let h = (0x1225c0de ^ Math.imul(key.editionYear, 0x9e3779b1) ^ Math.imul(key.day + 11, 0x85ebca6b)) >>> 0;
    for (let i = 0; i < key.eventId.length; i++) {
      h = (Math.imul(h ^ key.eventId.charCodeAt(i), 0x27d4eb2f) + 0x165667b1) >>> 0;
    }
    return h;
  }
  return (0xc2b2ae35 ^ Math.imul(key.dateKey + 31, 0x27d4eb2f)) >>> 0;
}

export function extractInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'Y';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

/**
 * Estimates realistic Pearl Loom score ceiling & floor directly from sim/gameplay.go physics:
 *   - Base stitch: 100 * min(12, 1 + streak) -> exact triangular ramp up to 12x!
 *   - Color clear: +500 * colorCount
 *   - Ring/layer clear: +750 * estLayers
 *   - Completion bonuses: No Tray (+1,500) + No Hints (+750)
 *   - Special bonuses: Hearts (+200..500 each), Rainbows (+250 each)
 */
function estimateScoreBand(meta: LeaderboardBoardMeta): {
  floor: number;
  median: number;
  elite: number;
  ceiling: number;
  maxCleanStreak: number;
} {
  const pearls = Math.max(12, meta.pearls || 25);
  const colors = Math.max(3, Math.min(6, meta.colorCount || 4));
  const estLayers = pearls >= 54 ? 4 : pearls >= 24 ? 3 : 2;
  const hearts = Math.max(0, meta.maxHearts ?? 0);
  const rainbows = Math.max(0, meta.maxRainbows ?? 0);

  // Exact perfect-streak stitch sum: sum_{k=1..pearls} 100 * min(12, k)
  const perfectStitchPts =
    pearls <= 12 ? 100 * ((pearls * (pearls + 1)) / 2) : 100 * (78 + (pearls - 12) * 12);

  const colorBonus = colors * 500;
  const layerBonus = estLayers * 750;
  const heartMax = hearts * 450;
  const rainbowBonus = rainbows * 250;
  const theoreticalMax = perfectStitchPts + colorBonus + layerBonus + 2250 + heartMax + rainbowBonus;

  // On no-blocker warmups, top humans hit ~92% of theoretical max (so true perfection claims #1!).
  // On denser blocked boards, occasional tray resets keep realistic #1 around ~76%-86% of max.
  const topScale = meta.noBlockers ? 0.93 : meta.isHardcore ? 0.74 : pearls >= 48 ? 0.78 : 0.85;
  const ceiling = Math.round((theoreticalMax * topScale) / 10) * 10;
  const elite = Math.round((ceiling * 0.87) / 10) * 10;
  const median = Math.round((ceiling * 0.60) / 10) * 10;
  const floor = Math.round((ceiling * 0.27) / 10) * 10;

  return {
    floor: Math.max(2200, floor),
    median: Math.max(4500, median),
    elite: Math.max(6800, elite),
    ceiling: Math.max(8200, ceiling),
    maxCleanStreak: Math.min(pearls, Math.max(8, Math.round(pearls * 0.78))),
  };
}

/** Helper to build LeaderboardBoardMeta cleanly from a curated RemoteLevelDef + chapter metadata. */
export function buildCuratedBoardMeta(
  lvl: RemoteLevelDef,
  chapterName: string,
  posInChapter: number,
  tierLabel: string,
): LeaderboardBoardMeta {
  return {
    boardKey: { kind: 'curated', levelId: lvl.id },
    eyebrow: `${chapterName.toUpperCase()} · LEVEL ${String(posInChapter + 1).padStart(2, '0')}`,
    title: lvl.name,
    subtitle: `${lvl.grid} · ${tierLabel} · ${lvl.pearls} pearls`,
    themeId: lvl.theme,
    grid: lvl.grid,
    pearls: lvl.pearls,
    colorCount: lvl.colors.length,
    maxHearts: lvl.maxHearts ?? 0,
    maxRainbows: lvl.maxRainbows ?? 0,
    noBlockers: Boolean(lvl.noBlockers),
    isHardcore: posInChapter >= 50,
  };
}

/** Helper to build LeaderboardBoardMeta cleanly for a Daily Stitch. */
export function buildDailyBoardMeta(
  dateKey: number,
  dateLabel: string,
  themeId: number,
  themeName: string,
  pearls = 32,
  grid = '6×6',
): LeaderboardBoardMeta {
  return {
    boardKey: { kind: 'daily', dateKey },
    eyebrow: `DAILY STITCH · ${dateLabel}`,
    title: `${themeName} Daily`,
    subtitle: `${grid} · ${pearls} pearls · ♥ 🌈`,
    themeId,
    grid,
    pearls,
    colorCount: 5,
    maxHearts: 2,
    maxRainbows: 1,
    noBlockers: false,
    isHardcore: false,
  };
}

/** Helper to build LeaderboardBoardMeta cleanly for a Seasonal Event level (e.g., Winter Advent Day 1..24). */
export function buildEventBoardMeta(
  ev: SeasonalEventDef,
  editionYear: number,
  lvl: RemoteLevelDef,
  tierLabel: string,
): LeaderboardBoardMeta {
  const day = Math.max(1, lvl.id);
  return {
    boardKey: { kind: 'event', eventId: ev.id, editionYear, day },
    eyebrow: `${ev.name.toUpperCase()} ${editionYear} · DAY ${String(day).padStart(2, '0')}`,
    title: lvl.name,
    subtitle: `${lvl.grid} · ${tierLabel} · ${lvl.pearls} pearls`,
    themeId: lvl.theme,
    grid: lvl.grid,
    pearls: lvl.pearls,
    colorCount: lvl.colors.length,
    maxHearts: lvl.maxHearts ?? 0,
    maxRainbows: lvl.maxRainbows ?? 0,
    noBlockers: Boolean(lvl.noBlockers),
    isHardcore: day >= 24,
  };
}

/**
 * Deterministic, zero-latency local mock leaderboard provider.
 * Caches each board's generated rival field in memory so Level Select rendering
 * stays 120 FPS even across 55 cards per campaign.
 */
export class MockLeaderboardProvider implements LeaderboardProvider {
  private readonly cache = new Map<string, CachedMockField>();
  private readonly getAvatarProfile?: () => UserAvatarProfile;

  constructor(getAvatarProfile?: () => UserAvatarProfile) {
    this.getAvatarProfile = getAvatarProfile;
  }

  private cacheId(key: LeaderboardBoardKey): string {
    if (key.kind === 'curated') return `c:${key.levelId}`;
    if (key.kind === 'event') return `e:${key.eventId}:${key.editionYear}:${key.day}`;
    return `d:${key.dateKey}`;
  }

  private getOrBuildField(meta: LeaderboardBoardMeta): CachedMockField {
    const id = this.cacheId(meta.boardKey);
    const existing = this.cache.get(id);
    if (existing) return existing;

    const rng = mulberry32(hashBoardKey(meta.boardKey));
    const band = estimateScoreBand(meta);
    const palette = getThemePalette(meta.themeId);

    // Realistic player pool sizes (earlier/daily levels are busier, hardcore levels tighter)
    const basePlayers =
      meta.boardKey.kind === 'daily'
        ? 210 + Math.floor(rng() * 95)
        : meta.isHardcore
          ? 92 + Math.floor(rng() * 48)
          : 155 + Math.floor(rng() * 110);

    // Shuffle handle indices so top names vary cleanly per level
    const handleIndices = MOCK_HANDLES.map((_, idx) => idx);
    for (let i = handleIndices.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = handleIndices[i];
      handleIndices[i] = handleIndices[j];
      handleIndices[j] = tmp;
    }

    const rows: MockRivalRow[] = [];
    for (let i = 0; i < basePlayers; i++) {
      // Stratified quantile + slight Gaussian jitter for an organic arcade score curve
      const q = (i + 0.35 + rng() * 0.5) / basePlayers; // 0 = top player, 1 = bottom player
      let rawScore: number;
      if (q < 0.08) {
        // Elite podium & Top 8% cluster
        const t = q / 0.08;
        rawScore = band.ceiling - t * (band.ceiling - band.elite) + (rng() - 0.5) * 260;
      } else if (q < 0.52) {
        // Solid 3★ & strong 2★ middle pack
        const t = (q - 0.08) / 0.44;
        rawScore = band.elite - t * (band.elite - band.median) + (rng() - 0.5) * 340;
      } else {
        // Casual 2★ & 1★ tail
        const t = (q - 0.52) / 0.48;
        rawScore = band.median - t * (band.median - band.floor) + (rng() - 0.5) * 420;
      }

      const score = Math.max(1200, Math.round(rawScore / 10) * 10);
      const ratio = Math.max(0, Math.min(1, (score - band.floor) / Math.max(1, band.ceiling - band.floor)));
      const stars = ratio >= 0.56 ? 3 : ratio >= 0.28 ? 2 : 1;
      const maxStreak = Math.max(
        3,
        Math.min(meta.pearls, Math.round(3 + ratio * band.maxCleanStreak + (rng() - 0.4) * 3)),
      );
      const cleanPct = Math.max(48, Math.min(100, Math.round(54 + ratio * 46 - rng() * 6)));

      const baseHandle = MOCK_HANDLES[handleIndices[i % handleIndices.length]];
      const suffix = i >= handleIndices.length ? String(10 + Math.floor(rng() * 89)) : '';
      const playerName = suffix ? `${baseHandle.slice(0, 12)}${suffix}` : baseHandle;
      const swatch = palette[Math.floor(rng() * palette.length)] ?? palette[0];

      rows.push({
        playerName,
        initials: extractInitials(playerName),
        avatarColor: swatch.hex,
        score,
        stars,
        maxStreak,
        cleanPct,
      });
    }

    rows.sort((a, b) => b.score - a.score || b.stars - a.stars || b.maxStreak - a.maxStreak);

    // Ensure crisp spacing among the top 3 so podium feels dramatic and distinct
    if (rows.length >= 3) {
      if (rows[0].score <= rows[1].score) rows[0].score = rows[1].score + 120;
      if (rows[1].score <= rows[2].score) rows[1].score = rows[2].score + 80;
    }

    const field: CachedMockField = { totalPlayers: rows.length, rows };
    this.cache.set(id, field);
    return field;
  }

  private computeRankInField(rows: readonly MockRivalRow[], score: number): number {
    // Binary search for first mock row strictly less than user's score (ties favor user!)
    let lo = 0;
    let hi = rows.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid].score > score) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return lo + 1;
  }

  getUserRankSummary(params: LeaderboardQueryParams): LeaderboardRankSummary | null {
    if (!params.userRun) return null;
    const field = this.getOrBuildField(params.meta);
    const totalPlayers = field.totalPlayers + 1;
    const rank = this.computeRankInField(field.rows, params.userRun.score);
    const percentile = Math.max(1, Math.min(99, Math.ceil((rank / totalPlayers) * 100)));
    const tier: LeaderboardRankSummary['tier'] = rank <= 3 ? 'gold' : percentile <= 15 ? 'top' : 'ranked';
    return { rank, totalPlayers, percentile, tier };
  }

  getBoardSnapshot(params: LeaderboardQueryParams): LeaderboardSnapshot {
    const field = this.getOrBuildField(params.meta);
    const palette = getThemePalette(params.meta.themeId);
    const avatarProfile = this.getAvatarProfile?.();
    const userAvatar = avatarProfile?.avatarColor || palette[0]?.hex || '#f5b82e';
    const cleanName = params.playerName.trim() || 'You';

    const merged: LeaderboardEntry[] = [];
    let userEntry: LeaderboardEntry | null = null;
    let previousRank: number | null = null;
    let rankDelta: number | null = null;

    if (params.userRun) {
      const userIdx = this.computeRankInField(field.rows, params.userRun.score) - 1;
      const totalPlayers = field.totalPlayers + 1;
      const userCleanPct =
        typeof params.userRun.cleanPct === 'number'
          ? Math.max(0, Math.min(100, Math.round(params.userRun.cleanPct)))
          : params.userRun.stars >= 3
            ? 96
            : params.userRun.stars === 2
              ? 82
              : 66;

      userEntry = {
        rank: userIdx + 1,
        playerName: cleanName,
        initials: extractInitials(cleanName),
        avatarColor: userAvatar,
        avatarSkin: avatarProfile?.avatarSkin,
        avatarFrame: avatarProfile?.avatarFrame,
        avatarEmblem: avatarProfile?.avatarEmblem,
        score: params.userRun.score,
        stars: Math.max(1, Math.min(3, params.userRun.stars)),
        maxStreak: Math.max(1, params.userRun.maxStreak),
        cleanPct: userCleanPct,
        isCurrentUser: true,
      };

      if (
        typeof params.userRun.previousBestScore === 'number' &&
        params.userRun.previousBestScore > 0 &&
        params.userRun.score > params.userRun.previousBestScore
      ) {
        previousRank = this.computeRankInField(field.rows, params.userRun.previousBestScore);
        rankDelta = Math.max(0, previousRank - userEntry.rank);
      }

      // Build top 50 cleanly without copying all 250 entries
      const limit = Math.min(50, totalPlayers);
      for (let outIdx = 0; outIdx < limit; outIdx++) {
        if (outIdx === userIdx) {
          merged.push(userEntry);
        } else {
          const srcIdx = outIdx > userIdx ? outIdx - 1 : outIdx;
          const row = field.rows[srcIdx];
          if (row) {
            merged.push({
              rank: outIdx + 1,
              ...row,
              isCurrentUser: false,
            });
          }
        }
      }

      const aboveRow = userIdx > 0 ? field.rows[userIdx - 1] : null;
      const belowRow = userIdx < field.rows.length ? field.rows[userIdx] : null;

      const rivalAbove: LeaderboardEntry | null = aboveRow
        ? { rank: userIdx, ...aboveRow, isCurrentUser: false }
        : null;
      const rivalBelow: LeaderboardEntry | null = belowRow
        ? { rank: userIdx + 2, ...belowRow, isCurrentUser: false }
        : null;

      const percentile = Math.max(1, Math.min(99, Math.ceil((userEntry.rank / totalPlayers) * 100)));
      const nextRankGap = rivalAbove ? Math.max(1, rivalAbove.score - userEntry.score) : null;

      return {
        boardKey: params.meta.boardKey,
        eyebrow: params.meta.eyebrow,
        title: params.meta.title,
        subtitle: params.meta.subtitle,
        themeId: params.meta.themeId,
        grid: params.meta.grid,
        totalPlayers,
        podium: merged.slice(0, 3),
        topEntries: merged,
        userEntry,
        rivalAbove,
        rivalBelow,
        percentile,
        rankDelta,
        previousRank,
        nextRankGap,
        topTenScore: merged[9]?.score ?? field.rows[9]?.score ?? 0,
        leaderScore: merged[0]?.score ?? field.rows[0]?.score ?? 0,
        source: 'mock',
      };
    }

    // Unranked browsing view (from Level Select / Daily Library before completing)
    const limit = Math.min(50, field.rows.length);
    for (let i = 0; i < limit; i++) {
      merged.push({
        rank: i + 1,
        ...field.rows[i],
        isCurrentUser: false,
      });
    }

    return {
      boardKey: params.meta.boardKey,
      eyebrow: params.meta.eyebrow,
      title: params.meta.title,
      subtitle: params.meta.subtitle,
      themeId: params.meta.themeId,
      grid: params.meta.grid,
      totalPlayers: field.totalPlayers,
      podium: merged.slice(0, 3),
      topEntries: merged,
      userEntry: null,
      rivalAbove: null,
      rivalBelow: null,
      percentile: null,
      rankDelta: null,
      previousRank: null,
      nextRankGap: null,
      topTenScore: merged[9]?.score ?? 0,
      leaderScore: merged[0]?.score ?? 0,
      source: 'mock',
    };
  }

  getMode(): 'mock' {
    return 'mock';
  }

  getConnectionState(): LeaderboardConnectionState {
    return {
      mode: 'mock',
      status: 'mock',
      pendingOutbox: 0,
      linkedDevices: 1,
      hasDeviceToken: false,
    };
  }

  getCachedBoardSnapshot(params: LeaderboardQueryParams): LeaderboardSnapshot | null {
    return this.getBoardSnapshot(params);
  }

  async fetchBoardSnapshot(params: LeaderboardQueryParams): Promise<LeaderboardSnapshot> {
    return this.getBoardSnapshot(params);
  }

  async submitRun(params: LeaderboardQueryParams, _durationMs: number): Promise<LeaderboardSnapshot | null> {
    return this.getBoardSnapshot(params);
  }

  async refreshMyRankSummaries(): Promise<boolean> {
    return false;
  }

  async syncServerClock(): Promise<boolean> {
    return false;
  }

  async syncAllScores(
    _localScores: readonly LocalScoreMergeItem[],
    _opts?: { bypassCircuit?: boolean; displayName?: string },
  ): Promise<FullSyncResult> {
    return { ok: true, remoteScores: [] };
  }

  async syncDisplayName(_name: string): Promise<boolean> {
    return true;
  }

  async syncProfile(_profile: {
    displayName?: string;
    avatarColor?: string;
    avatarSkin?: string;
    avatarFrame?: string;
    avatarEmblem?: string;
    ownedCosmetics?: string[];
  }): Promise<boolean> {
    return true;
  }

  async generateSyncCode(): Promise<SyncCodeResult | null> {
    return null;
  }

  async linkWithSyncCode(_code: string, _localScores: readonly LocalScoreMergeItem[]): Promise<LinkAccountResult> {
    return {
      ok: false,
      error: 'Cross-device sync activates automatically once connected to Cloudflare live mode.',
    };
  }

  unlinkDevice(): void {
    // No-op in local mock mode
  }

  async flushOutbox(): Promise<number> {
    return 0;
  }

  resetCircuitBreaker(): void {
    // No-op in local mock mode
  }

  async submitFeedback(_submission: FeedbackSubmission): Promise<FeedbackResult> {
    return {
      ok: false,
      error: 'preview_mode',
    };
  }
}
