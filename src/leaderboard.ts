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

/** v4.0.0 score-based star thresholds: Score >= star3Threshold → 3★, >= star2Threshold → 2★, else 1★. */
export interface StarThresholds {
  star2Threshold: number;
  star3Threshold: number;
}

/** Points still needed to reach the next star tier (null once 3★ is earned or thresholds are unknown). */
export interface NextStarGap {
  nextStars: 2 | 3;
  points: number;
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
  /** Distinct concentric stitch layers (derived from the catalog stitches when available). */
  layerCount?: number;
  noBlockers?: boolean;
  isHardcore?: boolean;
  /** Exact thresholds from the played sim board (takes precedence over derived / Worker values). */
  star2Threshold?: number;
  star3Threshold?: number;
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
  /** v4.0.0 score-based star thresholds of this board (0 = unknown, e.g. an unplayed Daily). */
  star2Threshold: number;
  star3Threshold: number;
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
  /** Optional: notified when the server refuses writes from this outdated build (HTTP 426). */
  setUpgradeRequiredHandler?(handler: (() => void) | null): void;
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

// ---------------------------------------------------------------------------
// v4.0.0 score-based stars — exact mirrors of sim/gameplay.go (default tuning). Parity is enforced by
// sim/seed_bounds_parity_test.go and scripts/check-contracts.mjs for every shipped board.
// ---------------------------------------------------------------------------
export const STAR2_THRESHOLD_RATIO = 0.4;
export const STAR3_THRESHOLD_RATIO = 0.6;
export const DEFAULT_HEART_BONUS_MAX = 2000;
export const DEFAULT_HEART_BONUS_MIN = 200;

function roundToNearest50(v: number): number {
  return v <= 50 ? 50 : Math.round(v / 50) * 50;
}

/** Mirror of sim/gameplay.go ComputeStarThresholdsFromDirectPerfect (40% / 60% of DirectPerfectScore). */
export function computeStarThresholdsFromDirectPerfect(directPerfect: number): StarThresholds {
  const star2Threshold = roundToNearest50(directPerfect * STAR2_THRESHOLD_RATIO);
  const rounded3 = roundToNearest50(directPerfect * STAR3_THRESHOLD_RATIO);
  return { star2Threshold, star3Threshold: rounded3 <= star2Threshold ? star2Threshold + 50 : rounded3 };
}

/**
 * Mirror of sim/gameplay.go computeDirectPerfectScore(): the score of a flawless all-direct run (unbroken streak,
 * every colour/layer/special bonus, each Heart Pearl at its two-thirds-of-decay reference bonus).
 */
export function computeDirectPerfectScoreFromStats(stats: {
  pearls: number;
  colorCount: number;
  layerCount: number;
  maxHearts: number;
  maxRainbows: number;
}): number {
  const pearls = Math.max(1, Math.round(stats.pearls));
  let multSum = 0;
  for (let i = 1; i <= pearls; i++) multSum += Math.min(12, 1 + i);
  const heartRef = DEFAULT_HEART_BONUS_MIN + Math.round((DEFAULT_HEART_BONUS_MAX - DEFAULT_HEART_BONUS_MIN) * (2 / 3));
  return (
    100 * multSum +
    Math.max(1, stats.colorCount) * 500 +
    Math.max(1, stats.layerCount) * 750 +
    2250 +
    Math.max(0, stats.maxHearts) * heartRef +
    Math.max(0, stats.maxRainbows) * 250
  );
}

/** Counts distinct concentric stitch layers in a catalog level (falls back to 3). */
export function countStitchLayers(stitches?: readonly unknown[]): number {
  const layers = new Set<number>();
  if (Array.isArray(stitches)) {
    for (const st of stitches) {
      if (Array.isArray(st) && typeof st[3] === 'number') layers.add(st[3]);
    }
  }
  return layers.size > 0 ? layers.size : 3;
}

/** Derives exact star thresholds from a catalog level definition (stitches give colours & layers). */
export function computeStarThresholdsFromLevel(lvl: {
  pearls?: number;
  colors?: readonly unknown[];
  maxHearts?: number;
  maxRainbows?: number;
  stitches?: readonly unknown[];
}): StarThresholds {
  const stitches = Array.isArray(lvl.stitches) ? lvl.stitches : [];
  const colorSet = new Set<number>();
  for (const st of stitches) {
    if (Array.isArray(st) && typeof st[2] === 'number') colorSet.add(st[2]);
  }
  const directPerfect = computeDirectPerfectScoreFromStats({
    pearls: stitches.length > 0 ? stitches.length : (lvl.pearls ?? 25),
    colorCount: colorSet.size > 0 ? colorSet.size : (lvl.colors?.length ?? 4),
    layerCount: countStitchLayers(stitches),
    maxHearts: lvl.maxHearts ?? 0,
    maxRainbows: lvl.maxRainbows ?? 0,
  });
  return computeStarThresholdsFromDirectPerfect(directPerfect);
}

/**
 * Resolves the thresholds for a board: exact sim values on the meta win, then the Worker payload (D1
 * level_bounds), then the catalog-derived mirror. Returns zeros for boards none of them can describe.
 */
export function resolveBoardStarThresholds(
  meta: LeaderboardBoardMeta,
  remote?: { star2Threshold?: number; star3Threshold?: number },
): StarThresholds {
  const valid = (s2: number, s3: number) =>
    Number.isFinite(s2) && Number.isFinite(s3) && s2 > 0 && s3 > s2
      ? { star2Threshold: Math.round(s2), star3Threshold: Math.round(s3) }
      : null;
  if (meta.boardKey.kind === 'daily') {
    return valid(meta.star2Threshold ?? 0, meta.star3Threshold ?? 0) ?? { star2Threshold: 0, star3Threshold: 0 };
  }
  return (
    valid(meta.star2Threshold ?? 0, meta.star3Threshold ?? 0) ??
    valid(remote?.star2Threshold ?? 0, remote?.star3Threshold ?? 0) ??
    computeStarThresholdsFromLevel({
      pearls: meta.pearls,
      colors: Array.from({ length: Math.max(1, meta.colorCount || 4) }, (_, i) => i),
      maxHearts: meta.maxHearts,
      maxRainbows: meta.maxRainbows,
    })
  );
}

/** Score-based star rating (1..3) for a finished run, or null when the thresholds are unknown. */
export function starsForScore(score: number, t: StarThresholds): number | null {
  if (!(t.star2Threshold > 0 && t.star3Threshold > t.star2Threshold)) return null;
  return score >= t.star3Threshold ? 3 : score >= t.star2Threshold ? 2 : 1;
}

/** Exact points missing to the next star tier; null once 3★ is earned or the thresholds are unknown. */
export function computeNextStarGap(score: number, t: StarThresholds): NextStarGap | null {
  const stars = starsForScore(score, t);
  if (stars === null || stars === 3) return null;
  return stars === 1
    ? { nextStars: 2, points: Math.max(1, t.star2Threshold - score) }
    : { nextStars: 3, points: Math.max(1, t.star3Threshold - score) };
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
  star2: number;
  star3: number;
  oneStarCeiling: number;
  topThreeStarFloor: number;
} {
  const pearls = Math.max(12, meta.pearls || 25);
  const direct = computeDirectPerfectScoreFromStats({
    pearls,
    colorCount: meta.colorCount || 4,
    layerCount: meta.layerCount ?? 3,
    maxHearts: Math.max(0, meta.maxHearts ?? 0),
    maxRainbows: Math.max(0, meta.maxRainbows ?? 0),
  });
  const { star2Threshold: star2, star3Threshold: star3 } = resolveBoardStarThresholds(meta);
  const round10 = (v: number) => Math.round(v / 10) * 10;

  // Mock field shaped like the live board (~20% 3★ · 60% 2★ · 20% 1★). The mock ceiling (88% of a flawless
  // all-direct run) stays beatable by a strong but imperfect human run.
  return {
    floor: round10(direct * 0.24),
    median: round10(star2 + (star3 - star2) * 0.55),
    elite: round10(star3),
    ceiling: round10(direct * 0.88),
    maxCleanStreak: Math.min(pearls, Math.max(8, Math.round(pearls * 0.78))),
    star2,
    star3,
    oneStarCeiling: round10(star2 * 0.96),
    topThreeStarFloor: round10(direct * 0.74),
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
    layerCount: countStitchLayers(lvl.stitches),
    noBlockers: Boolean(lvl.noBlockers),
    isHardcore: posInChapter >= 50,
    ...computeStarThresholdsFromLevel(lvl),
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
  star2Threshold = 0,
  star3Threshold = 0,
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
    star2Threshold,
    star3Threshold,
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
    layerCount: countStitchLayers(lvl.stitches),
    noBlockers: Boolean(lvl.noBlockers),
    isHardcore: day >= 24,
    ...computeStarThresholdsFromLevel(lvl),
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
      // Four star bands (0..6% podium, 6..20% 3★ pack, 20..80% 2★ pack, 80..100% 1★ tail): higher quantiles
      // score lower inside their band, so each band's star tier is implied by the board's score thresholds.
      let lo: number;
      let hi: number;
      let bandStart: number;
      let bandEnd: number;
      if (q < 0.06) {
        bandStart = 0;
        bandEnd = 0.06;
        lo = band.topThreeStarFloor;
        hi = band.ceiling;
      } else if (q < 0.2) {
        bandStart = 0.06;
        bandEnd = 0.2;
        lo = band.star3;
        hi = band.topThreeStarFloor;
      } else if (q < 0.8) {
        bandStart = 0.2;
        bandEnd = 0.8;
        lo = band.star2;
        hi = band.star3;
      } else {
        bandStart = 0.8;
        bandEnd = 1;
        lo = Math.max(1200, band.floor);
        hi = band.oneStarCeiling;
      }
      const t = (q - bandStart) / (bandEnd - bandStart);
      let rawScore = hi - t * (hi - lo) + (rng() - 0.5) * Math.max(120, (hi - lo) * 0.08);
      // Jitter must never push a row across its band's star threshold (keep 100 pts clear of it)
      rawScore = Math.min(hi - 100, Math.max(lo + 100, rawScore));

      const score = Math.max(1200, Math.round(rawScore / 10) * 10);
      const ratio = Math.max(0, Math.min(1, (score - band.floor) / Math.max(1, band.ceiling - band.floor)));
      const stars = starsForScore(score, { star2Threshold: band.star2, star3Threshold: band.star3 }) ?? 1;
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
    const thresholds = resolveBoardStarThresholds(params.meta);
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
        star2Threshold: thresholds.star2Threshold,
        star3Threshold: thresholds.star3Threshold,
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
      star2Threshold: thresholds.star2Threshold,
      star3Threshold: thresholds.star3Threshold,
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
