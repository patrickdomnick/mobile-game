#!/usr/bin/env node
/**
 * Generates deterministic Cloudflare D1 SQL seed files directly from public/levels.json:
 *   1. workers/leaderboard/seed-bounds.sql — Production physics max-score ceilings + v4.0.0 score-based star thresholds for all 220 curated levels.
 *   2. workers/leaderboard/seed-mock.sql   — Local/dev realistic mock players & scores for testing the real Worker locally.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS_PATH = path.join(ROOT, 'public/levels.json');
const BOUNDS_OUT = path.join(ROOT, 'workers/leaderboard/seed-bounds.sql');
const MOCK_OUT = path.join(ROOT, 'workers/leaderboard/seed-mock.sql');

const levelsJson = JSON.parse(fs.readFileSync(LEVELS_PATH, 'utf8'));
const levels = levelsJson.levels ?? [];
const events = Array.isArray(levelsJson.events) ? levelsJson.events : [];

const PALETTES = [
  ['#e8245a', '#ffd026', '#1fd1eb', '#2ad474', '#a855f7', '#ff7b29'],
  ['#ff1a94', '#0aebff', '#ffe224', '#39ff7e', '#b55cff', '#ff5b24'],
  ['#e9292e', '#ffd60a', '#1685ff', '#1ac466', '#9b3bff', '#ff7b0a'],
  ['#f02461', '#2b8dff', '#ffd538', '#22d39c', '#a848fa', '#ff7847'],
  ['#db1a33', '#15994d', '#f5c233', '#38c7f5', '#a833b8', '#f5eee0'],
];

const MOCK_HANDLES = [
  'Aurelia', 'Sora.K', 'LoomFox', 'Clara V.', 'Kenji_P', 'Vespera', 'Nadia R.', 'MiloStitch',
  'Tessa B.', 'Oskar L.', 'Yuki.M', 'Bramwell', 'Hana_S', 'Eloise', 'Ronan C.', 'Zara.Q',
  'Lina.W', 'Theo_K', 'Mirabel', 'Dario F.', 'Freya.N', 'Caleb H.', 'Anika_J', 'Soren D.',
  'Isla.V', 'Mateo G.', 'Nora_T', 'Kian.B', 'Sylvie', 'Rafa.M', 'MeiLin', 'Arthur P.',
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Extract exact pearl, color, and concentric layer counts directly from public/levels.json stitches. */
export function extractLevelStats(lvl) {
  const stitches = Array.isArray(lvl.stitches) ? lvl.stitches : [];
  const cols = Math.max(4, Number(lvl.cols || 5));
  const rows = Math.max(4, Number(lvl.rows || 5));
  const pearls = stitches.length > 0 ? stitches.length : Math.max(12, Number(lvl.pearls || cols * rows));
  const colorSet = new Set();
  const layerSet = new Set();
  for (const s of stitches) {
    if (Array.isArray(s)) {
      if (typeof s[2] === 'number') colorSet.add(s[2]);
      if (typeof s[3] === 'number') layerSet.add(s[3]);
    }
  }
  const colors = colorSet.size > 0 ? colorSet.size : Math.max(3, Math.min(6, Array.isArray(lvl.colors) ? lvl.colors.length : 4));
  const layers = layerSet.size > 0 ? layerSet.size : Math.max(2, Math.ceil(Math.max(cols, rows) / 2));
  const hearts = Math.max(0, Number(lvl.maxHearts ?? 0));
  const rainbows = Math.max(0, Number(lvl.maxRainbows ?? 0));
  return { pearls, colors, layers, hearts, rainbows };
}

/**
 * Mirrors sim/engine.go default tuning (public/config.json scoring.heartBonusMax / heartBonusMin).
 * seed-bounds.sql thresholds are only exact while the live config keeps these defaults (enforced by check-contracts).
 */
export const DEFAULT_HEART_BONUS_MAX = 2000;
export const DEFAULT_HEART_BONUS_MIN = 200;
export const STAR2_THRESHOLD_RATIO = 0.4;
export const STAR3_THRESHOLD_RATIO = 0.6;

function roundToNearest50(v) {
  return v <= 50 ? 50 : Math.round(v / 50) * 50;
}

/** Exact mirror of sim/gameplay.go ComputeStarThresholdsFromDirectPerfect. */
export function computeStarThresholdsFromDirectPerfect(directPerfect) {
  const star2 = roundToNearest50(directPerfect * STAR2_THRESHOLD_RATIO);
  const star3 = roundToNearest50(directPerfect * STAR3_THRESHOLD_RATIO);
  return { star2, star3: star3 <= star2 ? star2 + 50 : star3 };
}

/**
 * Exact mirror of sim/gameplay.go computeDirectPerfectScore() with default tuning: the score of a flawless
 * all-direct run (unbroken streak, every color/layer/special bonus, each Heart collected at its expected
 * two-thirds-of-decay reference bonus). Star thresholds are 40% / 60% of this value.
 */
export function computeDirectPerfectScore(lvl) {
  const { pearls, colors, layers, hearts, rainbows } = extractLevelStats(lvl);
  let multSum = 0;
  for (let i = 1; i <= pearls; i++) {
    multSum += Math.min(12, 1 + i);
  }
  const heartRef =
    DEFAULT_HEART_BONUS_MIN + Math.round((DEFAULT_HEART_BONUS_MAX - DEFAULT_HEART_BONUS_MIN) * (2 / 3));
  return 100 * multSum + colors * 500 + layers * 750 + 2250 + hearts * heartRef + rainbows * 250;
}

/**
 * Exact theoretical upper bound matching sim/gameplay.go (+20% safety margin for live config tuning):
 * - currentMultiplier() = min(12, 1 + Streak) -> first 11 pearls pay multipliers 2..12 (sum = 77), rest pay 12x
 * - Tray cascade pearls pay 125 * multiplier (25% above direct 100 * multiplier), upper-bounded safely
 * - Plus color clear (+500 each), layer clear (+750 each), no-tray (+1500), no-undo/hint (+750), hearts (+2,000 each), rainbows (+250)
 */
export function computeLevelMaxScore(lvl) {
  const { pearls, colors, layers, hearts, rainbows } = extractLevelStats(lvl);
  let multSum = 0;
  for (let i = 1; i <= pearls; i++) {
    multSum += Math.min(12, 1 + i);
  }
  // Upper bound allowing up to full 125-pt cascade scoring + direct-play bonuses so real runs never false-positive
  const maxStitchPts = 125 * multSum;
  const rawMax = maxStitchPts + colors * 500 + layers * 750 + 2250 + hearts * DEFAULT_HEART_BONUS_MAX + rainbows * 250;
  return Math.ceil((rawMax * 1.2) / 100) * 100;
}

function sqlEsc(str) {
  return String(str).replace(/'/g, "''");
}

// 1. Generate seed-bounds.sql (Production + Local)
let eventBoundCount = 0;
const boundsLines = [
  '-- Auto-generated by scripts/export-leaderboard-sql.mjs from public/levels.json',
  `-- Total curated levels: ${levels.length}`,
  '',
];
for (const lvl of levels) {
  const boardKey = `curated:${lvl.id}`;
  const { pearls } = extractLevelStats(lvl);
  const maxScore = computeLevelMaxScore(lvl);
  const { star2, star3 } = computeStarThresholdsFromDirectPerfect(computeDirectPerfectScore(lvl));
  boundsLines.push(
    `INSERT OR REPLACE INTO level_bounds (board_key, pearls, max_score, star2_threshold, star3_threshold) VALUES ('${boardKey}', ${pearls}, ${maxScore}, ${star2}, ${star3});`,
  );
}
if (events.length > 0) {
  boundsLines.push('');
  boundsLines.push('-- Seasonal Event template bounds (future-proof fallback for yearly keys event:<slug>-<YYYY>:<day>)');
  for (const ev of events) {
    const evLevels = Array.isArray(ev.levels) ? ev.levels : [];
    for (const lvl of evLevels) {
      const boardKey = `event:${ev.id}:${lvl.id}`;
      const { pearls } = extractLevelStats(lvl);
      const maxScore = computeLevelMaxScore(lvl);
      const { star2, star3 } = computeStarThresholdsFromDirectPerfect(computeDirectPerfectScore(lvl));
      boundsLines.push(
        `INSERT OR REPLACE INTO level_bounds (board_key, pearls, max_score, star2_threshold, star3_threshold) VALUES ('${sqlEsc(boardKey)}', ${pearls}, ${maxScore}, ${star2}, ${star3});`,
      );
      eventBoundCount++;
    }
  }
}
fs.writeFileSync(BOUNDS_OUT, `${boundsLines.join('\n')}\n`, 'utf8');

// 2. Generate seed-mock.sql (Local Dev & Testing Only — 32 mock users across opening & showcase levels of all worlds + Advent)
const now = 1764480000000;
const mockLines = [
  '-- Auto-generated LOCAL DEV mock seed by scripts/export-leaderboard-sql.mjs',
  '-- Apply ONLY to local D1 (`wrangler d1 execute pearl-loom-lb --local --file=seed-mock.sql`) for visual testing.',
  '',
];

MOCK_HANDLES.forEach((handle, i) => {
  const uid = `mock-user-${String(i + 1).padStart(2, '0')}`;
  const col = PALETTES[i % PALETTES.length][i % 6];
  mockLines.push(
    `INSERT OR REPLACE INTO users (user_id, display_name, avatar_color, last_submit_ms, created_at, updated_at) VALUES ('${uid}', '${sqlEsc(handle)}', '${col}', 0, ${now}, ${now});`,
  );
});
mockLines.push('');

// Populate first 10 levels + tier showcases + hardcore L51/L55 across all 4 campaigns (64 representative levels)
const sampleOffsets = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 54];
let scoreRowsCount = 0;

for (let ch = 0; ch < 4; ch++) {
  for (const offset of sampleOffsets) {
    const levelId = ch * 55 + offset;
    const lvl = levels.find((l) => l.id === levelId);
    if (!lvl) continue;

    const rng = mulberry32(0x51a7c0de ^ Math.imul(levelId + 19, 0x85ebca6b));
    const { pearls } = extractLevelStats(lvl);
    const maxScore = computeLevelMaxScore(lvl);
    const ceiling = Math.round((maxScore * (lvl.noBlockers ? 0.78 : offset >= 50 ? 0.64 : 0.72)) / 10) * 10;
    const floor = Math.round((ceiling * 0.34) / 10) * 10;

    for (let u = 0; u < MOCK_HANDLES.length; u++) {
      const uid = `mock-user-${String(u + 1).padStart(2, '0')}`;
      const q = (u + 0.3 + rng() * 0.5) / MOCK_HANDLES.length;
      const raw = ceiling - q * (ceiling - floor) + (rng() - 0.5) * 320;
      const score = Math.max(1800, Math.min(maxScore - 100, Math.round(raw / 10) * 10));
      const ratio = (score - floor) / Math.max(1, ceiling - floor);
      const { star2, star3 } = computeStarThresholdsFromDirectPerfect(computeDirectPerfectScore(lvl));
      const stars = score >= star3 ? 3 : score >= star2 ? 2 : 1;
      const maxStreak = Math.max(3, Math.min(pearls, Math.round(3 + ratio * pearls * 0.75)));
      const cleanPct = Math.max(52, Math.min(100, Math.round(58 + ratio * 42)));
      const ts = now - Math.floor(rng() * 86_400_000 * 7);

      mockLines.push(
        `INSERT OR REPLACE INTO scores (board_key, user_id, score, stars, max_streak, clean_pct, updated_at) VALUES ('curated:${levelId}', '${uid}', ${score}, ${stars}, ${maxStreak}, ${cleanPct}, ${ts});`,
      );
      scoreRowsCount++;
    }
  }
}

// Populate sample local mock scores for Winter Advent Days 1–3
for (const ev of events) {
  const evLevels = Array.isArray(ev.levels) ? ev.levels.slice(0, 3) : [];
  for (const lvl of evLevels) {
    const boardKey = `event:${ev.id}-2026:${lvl.id}`;
    const rng = mulberry32(0x1225c0de ^ Math.imul(lvl.id + 7, 0x9e3779b1));
    const { pearls } = extractLevelStats(lvl);
    const maxScore = computeLevelMaxScore(lvl);
    const ceiling = Math.round((maxScore * (lvl.noBlockers ? 0.78 : 0.72)) / 10) * 10;
    const floor = Math.round((ceiling * 0.34) / 10) * 10;

    for (let u = 0; u < MOCK_HANDLES.length; u++) {
      const uid = `mock-user-${String(u + 1).padStart(2, '0')}`;
      const q = (u + 0.3 + rng() * 0.5) / MOCK_HANDLES.length;
      const raw = ceiling - q * (ceiling - floor) + (rng() - 0.5) * 320;
      const score = Math.max(1800, Math.min(maxScore - 100, Math.round(raw / 10) * 10));
      const ratio = (score - floor) / Math.max(1, ceiling - floor);
      const { star2, star3 } = computeStarThresholdsFromDirectPerfect(computeDirectPerfectScore(lvl));
    const stars = score >= star3 ? 3 : score >= star2 ? 2 : 1;
      const maxStreak = Math.max(3, Math.min(pearls, Math.round(3 + ratio * pearls * 0.75)));
      const cleanPct = Math.max(52, Math.min(100, Math.round(58 + ratio * 42)));
      const ts = now - Math.floor(rng() * 86_400_000 * 7);

      mockLines.push(
        `INSERT OR REPLACE INTO scores (board_key, user_id, score, stars, max_streak, clean_pct, updated_at) VALUES ('${sqlEsc(boardKey)}', '${uid}', ${score}, ${stars}, ${maxStreak}, ${cleanPct}, ${ts});`,
      );
      scoreRowsCount++;
    }
  }
}

fs.writeFileSync(MOCK_OUT, `${mockLines.join('\n')}\n`, 'utf8');
console.log(
  `✓ Exported ${levels.length} curated + ${eventBoundCount} seasonal event level bounds -> workers/leaderboard/seed-bounds.sql & ${scoreRowsCount} local mock scores -> workers/leaderboard/seed-mock.sql`,
);
