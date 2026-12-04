import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Allow Node 22 native TypeScript runner to resolve Vite-style extensionless relative .ts imports
registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !path.extname(specifier) && context.parentURL) {
      const parentDir = path.dirname(fileURLToPath(context.parentURL));
      const tsPath = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(tsPath)) {
        return { url: pathToFileURL(tsPath).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

// Minimal in-memory localStorage mock for pure Node unit tests
function installMemoryStorage() {
  const map = new Map();
  globalThis.localStorage = {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(key) {
      map.delete(key);
    },
    setItem(key, value) {
      map.set(String(key), String(value));
    },
  };
  return map;
}

const { parseSeedInput, getDailyThemeForDateKey, SPECIAL_MASK } = await import('../../src/wasmBridge.ts');
const { renderEmbroideryPreviewSvg } = await import('../../src/preview.ts');
const { EmbroideryGalleryStore, CURRENT_CATALOG_VERSION } = await import('../../src/gallery.ts');
const { getLevelTierLabel } = await import('../../src/levels.ts');

test('parseSeedInput parses numeric seeds deterministically and hashes words cleanly', () => {
  assert.equal(parseSeedInput('20261125'), 20261125);
  assert.equal(parseSeedInput('  424242  '), 424242);
  const hashA = parseSeedInput('emerald-lotus');
  const hashB = parseSeedInput('  emerald-lotus  ');
  const hashOther = parseSeedInput('sunbeam-brooch');
  assert.equal(hashA, hashB);
  assert.notEqual(hashA, hashOther);
  assert.ok(hashA > 0 && Number.isInteger(hashA));
});

test('getDailyThemeForDateKey rotates deterministically across all 4 visual themes', () => {
  const seen = new Set();
  for (let d = 0; d < 28; d++) {
    const theme = getDailyThemeForDateKey(20261101 + d);
    assert.ok(theme.id >= 0 && theme.id <= 3);
    assert.ok(theme.name.length > 0);
    seen.add(theme.id);
  }
  assert.equal(seen.size, 4, 'expected all 4 visual themes across 28 daily keys');
});

test('getLevelTierLabel tags sculpted square breathers as Fun Shape and .2 showcases cleanly', () => {
  assert.equal(getLevelTierLabel({ id: 0, noBlockers: true, difficulty: 0 }), 'Warm-Up');
  assert.equal(getLevelTierLabel({ id: 1, noBlockers: true, difficulty: 0, maxHearts: 2 }), '♥ Intro');
  assert.equal(getLevelTierLabel({ id: 11, difficulty: 1, maxRainbows: 2, maxHearts: 0 }), '🌈 Intro');
  assert.equal(getLevelTierLabel({ id: 21, difficulty: 1, maxHidden: 4, maxHearts: 0 }), '? Intro');
  assert.equal(getLevelTierLabel({ id: 31, difficulty: 1, maxLocked: 2, maxHearts: 0 }), '🔒 Intro');
  assert.equal(getLevelTierLabel({ id: 10, boardShape: 14, difficulty: 3 }), 'Fun Shape');
  assert.equal(getLevelTierLabel({ id: 49, difficulty: 11 }), 'Masterpiece');
  assert.equal(getLevelTierLabel({ id: 50, difficulty: 12 }), 'Hardcore');
  assert.equal(getLevelTierLabel({ id: 54, difficulty: 16 }), 'Hardcore');
});

test('renderEmbroideryPreviewSvg produces crisp theme-matched SVG for unlocked and locked previews', () => {
  const stitches = [
    [0, 0, 0],
    [0.45, -0.35, 1],
    [-0.45, 0.35, 2],
  ];
  for (let theme = 0; theme < 4; theme++) {
    const unlockedSvg = renderEmbroideryPreviewSvg(stitches, theme, { locked: false, size: 196 });
    assert.ok(unlockedSvg.startsWith('<svg '), `theme ${theme} should render <svg>`);
    assert.ok(unlockedSvg.includes('embroidery-preview-svg'));
    assert.ok(unlockedSvg.includes('<circle '), `theme ${theme} should render pearl circles`);

    const lockedSvg = renderEmbroideryPreviewSvg(stitches, theme, { locked: true, size: 196 });
    assert.ok(lockedSvg.includes('embroidery-preview-svg is-locked'));
    assert.ok(lockedSvg.includes('opacity="0.62"'));
  }
});

test('EmbroideryGalleryStore tracks sequential unlocks, onboarding, specials, and all 3 mode archives', () => {
  installMemoryStorage();
  const store = new EmbroideryGalleryStore();

  assert.equal(store.isOnboardingCompleted(), false);
  store.markOnboardingCompleted();
  assert.equal(store.isOnboardingCompleted(), true);

  assert.equal(store.hasSeenSpecial('heart'), false);
  store.markSpecialSeen('heart');
  assert.equal(store.hasSeenSpecial('heart'), true);

  // Sequential campaign unlocking: Level 0 unlocked, Level 1 locked until Level 0 completed
  const levelIds = [0, 1, 2];
  assert.equal(store.isLevelUnlocked(0, levelIds), true);
  assert.equal(store.isLevelUnlocked(1, levelIds), false);
  store.recordCompletion('curated', 0, 3200, 3, 7);
  assert.equal(store.isLevelUnlocked(1, levelIds), true);
  assert.equal(store.isLevelUnlocked(2, levelIds), false);

  // Daily, Random, and Custom archive persistence with SVG stitches
  const sampleStitches = [
    [0, 0, 0],
    [0.5, 0.2, 1],
  ];
  store.recordCompletion('daily', 20261125, 4100, 3, 8, {
    seed: 20261125,
    theme: 1,
    grid: '6×6',
    pearls: 28,
    stitches: sampleStitches,
  });
  store.recordCompletion('mandala', 551234, 2900, 2, 5, {
    seed: 551234,
    theme: 2,
    difficulty: 0,
    grid: '5×5',
    pearls: 20,
    stitches: sampleStitches,
  });
  store.recordCompletion('custom', 777111, 5100, 3, 9, {
    seed: 777111,
    theme: 3,
    cols: 6,
    rows: 5,
    colorCount: 4,
    specialMask: SPECIAL_MASK.HEART | SPECIAL_MASK.RAINBOW,
    grid: '6×5',
    pearls: 26,
    stitches: sampleStitches,
  });

  // Rehydrate from localStorage into a fresh store instance
  const reloaded = new EmbroideryGalleryStore();
  assert.equal(reloaded.isOnboardingCompleted(), true);
  assert.equal(reloaded.hasSeenSpecial('heart'), true);
  assert.equal(reloaded.getDailyHistory().length, 1);
  assert.equal(reloaded.getRandomHistory().length, 1);
  assert.equal(reloaded.getCustomHistory().length, 1);
  assert.equal(reloaded.getCustomHistory()[0].seed, 777111);
  assert.equal(reloaded.getCustomHistory()[0].cols, 6);
  assert.equal(reloaded.getCustomHistory()[0].rows, 5);
});

test('EmbroideryGalleryStore v3 -> v6 legacy migration wipes all progression (v4.0.0 scoring reset) while preserving onboarding & settings', () => {
  const storage = installMemoryStorage();
  storage.set(
    'pearl-loom-gallery-v2',
    JSON.stringify({
      completedCurated: {
        0: { bestScore: 3000, bestStars: 3, bestMaxStreak: 6, completedAt: '2026-11-25' },
        13: { bestScore: 4200, bestStars: 3, bestMaxStreak: 8, completedAt: '2026-11-25' },
      },
      completedDailyDates: ['2026-11-25'],
      dailyHistory: [
        {
          dateKey: 20261125,
          dateLabel: '2026-11-25',
          theme: 1,
          bestScore: 4100,
          bestStars: 3,
          bestMaxStreak: 7,
          grid: '6×6',
          pearls: 28,
          stitches: [[0, 0, 0]],
        },
      ],
      randomHistory: [],
      customHistory: [],
      onboardingCompleted: true,
      seenSpecials: ['heart', 'rainbow'],
      settings: { hapticsEnabled: false, timeMode: 'manual', manualHour: 19.5 },
    }),
  );

  const migrated = new EmbroideryGalleryStore();
  const snap = migrated.getSnapshot();
  assert.equal(snap.catalogVersion, CURRENT_CATALOG_VERSION);
  assert.deepEqual(snap.completedCurated, {});
  assert.equal(snap.onboardingCompleted, true);
  assert.deepEqual(snap.seenSpecials, []);
  assert.equal(snap.dailyHistory.length, 0);
  assert.deepEqual(snap.completedDailyDates, []);
  assert.equal(snap.settings.hapticsEnabled, false);
  assert.equal(snap.settings.manualHour, 19.5);
});

test('EmbroideryGalleryStore v5 -> v6 (Pearl Loom v4.0.0) wipes every pre-reset score, star, archive & cosmetic but keeps name, language & settings', () => {
  const storage = installMemoryStorage();
  storage.set(
    'pearl-loom-gallery-v2',
    JSON.stringify({
      catalogVersion: 5,
      completedCurated: {
        0: { bestScore: 4100, bestStars: 3, bestMaxStreak: 6, completedAt: '2026-11-29' },
        49: { bestScore: 8900, bestStars: 3, bestMaxStreak: 12, completedAt: '2026-11-29' },
      },
      completedEvents: { 'christmas:2026:1': { bestScore: 12000, bestStars: 3, bestMaxStreak: 9, completedAt: '2026-12-01' } },
      completedDailyDates: ['2026-12-01'],
      dailyStarsByDate: { 20261201: 3 },
      dailyHistory: [
        { dateKey: 20261201, dateLabel: '2026-12-01', theme: 1, bestScore: 4100, bestStars: 3, bestMaxStreak: 7, grid: '6×6', pearls: 28, stitches: [[0, 0, 0]] },
      ],
      randomHistory: [{ seed: 1, difficulty: 1, theme: 0, bestScore: 100, bestStars: 1, bestMaxStreak: 1 }],
      mandalasCompleted: 4,
      selectedCampaign: 2,
      ownedCosmetics: ['emblem-heart'],
      onboardingCompleted: true,
      seenSpecials: ['heart', 'rainbow', 'hidden', 'locked'],
      playerName: 'Patrick',
      nameConfirmed: true,
      settings: { hapticsEnabled: false, timeMode: 'manual', manualHour: 9, language: 'de' },
    }),
  );

  const migrated = new EmbroideryGalleryStore();
  const snap = migrated.getSnapshot();
  assert.equal(snap.catalogVersion, 6);
  assert.equal(CURRENT_CATALOG_VERSION, 6);
  assert.deepEqual(snap.completedCurated, {});
  assert.deepEqual(snap.completedEvents, {});
  assert.deepEqual(snap.completedDailyDates, []);
  assert.deepEqual(snap.dailyStarsByDate, {});
  assert.equal(snap.dailyHistory.length, 0);
  assert.equal(snap.randomHistory.length, 0);
  assert.equal(snap.mandalasCompleted, 0);
  assert.equal(snap.selectedCampaign, 0);
  assert.deepEqual(snap.ownedCosmetics, []);
  assert.deepEqual(snap.seenSpecials, []);
  assert.equal(migrated.getStarWallet().earned, 0);
  // Identity & preferences survive the reset
  assert.equal(snap.playerName, 'Patrick');
  assert.equal(snap.nameConfirmed, true);
  assert.equal(snap.onboardingCompleted, true);
  assert.equal(snap.settings.language, 'de');
  assert.equal(snap.settings.hapticsEnabled, false);

  // Reset is persisted exactly once: a reload keeps new v6 progress
  migrated.recordCompletion('curated', 0, 9000, 2, 6);
  const reloaded = new EmbroideryGalleryStore();
  assert.equal(reloaded.getSnapshot().completedCurated[0]?.bestScore, 9000);
});

test('v4.0.0 score-based star helpers mirror sim/gameplay.go thresholds and compute exact next-star gaps', async () => {
  const lb = await import('../../src/leaderboard.ts');
  // Level 1 (curated:0): DirectPerfectScore 17,300 -> 6,900 / 10,400 (matches seed-bounds.sql & the Go sim)
  assert.deepEqual(lb.computeStarThresholdsFromDirectPerfect(17_300), { star2Threshold: 6_900, star3Threshold: 10_400 });
  const t = { star2Threshold: 6_900, star3Threshold: 10_400 };
  assert.equal(lb.starsForScore(6_899, t), 1);
  assert.equal(lb.starsForScore(6_900, t), 2);
  assert.equal(lb.starsForScore(10_400, t), 3);
  assert.deepEqual(lb.computeNextStarGap(6_480, t), { nextStars: 2, points: 420 });
  assert.deepEqual(lb.computeNextStarGap(9_160, t), { nextStars: 3, points: 1_240 });
  assert.equal(lb.computeNextStarGap(12_000, t), null);
  assert.equal(lb.computeNextStarGap(5_000, { star2Threshold: 0, star3Threshold: 0 }), null, 'unknown thresholds never show a gap');

  // Every seeded curated / event bound equals the client-side derivation from public/levels.json
  const levels = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/levels.json'), 'utf8'));
  const seed = fs.readFileSync(path.join(ROOT, 'workers/leaderboard/seed-bounds.sql'), 'utf8');
  const rows = new Map(
    [...seed.matchAll(/VALUES \('([^']+)',\s*\d+,\s*\d+,\s*(\d+),\s*(\d+)\);/g)].map((m) => [m[1], [Number(m[2]), Number(m[3])]]),
  );
  for (const lvl of levels.levels) {
    const got = lb.computeStarThresholdsFromLevel(lvl);
    assert.deepEqual([got.star2Threshold, got.star3Threshold], rows.get(`curated:${lvl.id}`), `curated:${lvl.id}`);
  }
});

test('MockLeaderboardProvider produces deterministic rankings, live user merge, neighbor rivals, and rank climb deltas', async () => {
  const { MockLeaderboardProvider } = await import('../../src/leaderboard.ts');
  const provider = new MockLeaderboardProvider();
  const meta = {
    boardKey: { kind: 'curated', levelId: 4 },
    eyebrow: 'JEWEL ATELIER · LEVEL 05',
    title: 'Garnet Star',
    subtitle: '5×5 · Classic · 24 pearls',
    themeId: 0,
    grid: '5×5',
    pearls: 24,
    colorCount: 5,
    maxHearts: 2,
    maxRainbows: 0,
    noBlockers: false,
    isHardcore: false,
  };

  // Unranked browse snapshot
  const browseA = provider.getBoardSnapshot({ meta, playerName: 'You', userRun: null });
  const browseB = provider.getBoardSnapshot({ meta, playerName: 'You', userRun: null });
  assert.equal(browseA.podium.length, 3);
  assert.equal(browseA.topEntries.length, 50);
  assert.equal(browseA.userEntry, null);
  assert.equal(browseA.leaderScore, browseB.leaderScore, 'mock field must be deterministic across calls');
  for (let i = 1; i < browseA.topEntries.length; i++) {
    assert.ok(
      browseA.topEntries[i - 1].score >= browseA.topEntries[i].score,
      `expected monotonic scores at rank ${i + 1}`,
    );
  }

  // Ranked user merge + climb delta when improving score
  const midScore = browseA.topEntries[24].score;
  const highScore = browseA.topEntries[4].score + 10;
  const ranked = provider.getBoardSnapshot({
    meta,
    playerName: 'Patrick',
    userRun: {
      score: highScore,
      stars: 3,
      maxStreak: 11,
      cleanPct: 96,
      previousBestScore: midScore,
    },
  });
  assert.ok(ranked.userEntry);
  assert.equal(ranked.userEntry.playerName, 'Patrick');
  assert.equal(ranked.userEntry.initials, 'PA');
  assert.equal(ranked.userEntry.rank, 5);
  assert.ok(ranked.rivalAbove && ranked.rivalAbove.rank === 4);
  assert.ok(ranked.rivalBelow && ranked.rivalBelow.rank === 6);
  assert.ok(ranked.rankDelta !== null && ranked.rankDelta >= 15, `expected strong climb delta, got ${ranked.rankDelta}`);
  assert.ok(ranked.nextRankGap !== null && ranked.nextRankGap > 0);

  // v4.0.0: every mock row's stars follow the board's score thresholds, and the snapshot exposes them
  assert.ok(browseA.star2Threshold > 0 && browseA.star3Threshold > browseA.star2Threshold);
  for (const e of browseA.topEntries) {
    const expected = e.score >= browseA.star3Threshold ? 3 : e.score >= browseA.star2Threshold ? 2 : 1;
    assert.equal(e.stars, expected, `mock row #${e.rank} (${e.score}) stars`);
  }
});

test('EmbroideryGalleryStore persists sanitized playerName and returns previousBestScore from recordCompletion', async () => {
  installMemoryStorage();
  const { isLegacyPlaceholderName } = await import('../../src/playerName.ts');
  const store = new EmbroideryGalleryStore();
  const initialName = store.getPlayerName();
  assert.ok(initialName.length >= 6 && initialName.length <= 16);
  assert.equal(isLegacyPlaceholderName(initialName), false);
  assert.equal(store.isNameConfirmed(), false);

  assert.equal(store.setPlayerName('  Atelier   Master 999999  '), 'Atelier Master 9');
  assert.equal(store.isNameConfirmed(), true);
  assert.equal(store.setPlayerName('   '), 'Atelier Master 9');
  store.setPlayerName('Patrick');

  const first = store.recordCompletion('curated', 1, 8200, 2, 5);
  assert.equal(first.previousBestScore, null);
  assert.equal(first.isNewBest, true);

  const second = store.recordCompletion('curated', 1, 12450, 3, 9);
  assert.equal(second.previousBestScore, 8200);
  assert.equal(second.isNewBest, true);

  const worse = store.recordCompletion('curated', 1, 9100, 2, 4);
  assert.equal(worse.previousBestScore, 12450);
  assert.equal(worse.isNewBest, false);
  assert.equal(store.getSnapshot().completedCurated[1]?.bestScore, 12450);

  const reloaded = new EmbroideryGalleryStore();
  assert.equal(reloaded.getPlayerName(), 'Patrick');
  assert.equal(reloaded.isNameConfirmed(), true);
});

test('CloudflareLeaderboardProvider handles dead server & offline errors with zero throws, circuit breaker, outbox queue & reconnect flush', async () => {
  installMemoryStorage();
  const { CloudflareLeaderboardProvider } = await import('../../src/leaderboardCloudflare.ts');

  let serverAlive = false;
  let fetchCalls = 0;
  const mockFetch = async (input, init = {}) => {
    fetchCalls++;
    if (!serverAlive) {
      throw new TypeError('Failed to fetch (simulated dead server)');
    }
    const url = String(input);
    const method = init.method ?? 'GET';
    if (url.endsWith('/api/auth/anon') && method === 'POST') {
      return new Response(
        JSON.stringify({ userId: 'u-1', token: 'a'.repeat(64), displayName: 'Patrick', linkedDevices: 1 }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/scores') && method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}'));
      return new Response(
        JSON.stringify({
          boardKey: body.boardKey,
          totalPlayers: 42,
          podium: [
            { rank: 1, playerName: 'Aurelia', initials: 'AU', avatarColor: '#e8245a', score: 17000, stars: 3, maxStreak: 12, cleanPct: 98, isCurrentUser: false },
          ],
          topEntries: [
            { rank: 1, playerName: 'Aurelia', initials: 'AU', avatarColor: '#e8245a', score: 17000, stars: 3, maxStreak: 12, cleanPct: 98, isCurrentUser: false },
            { rank: 2, playerName: 'Patrick', initials: 'PA', avatarColor: '#f5b82e', score: body.score, stars: body.stars, maxStreak: body.maxStreak, cleanPct: body.cleanPct, isCurrentUser: true },
          ],
          userEntry: { rank: 2, playerName: 'Patrick', initials: 'PA', avatarColor: '#f5b82e', score: body.score, stars: body.stars, maxStreak: body.maxStreak, cleanPct: body.cleanPct, isCurrentUser: true },
          rivalAbove: { rank: 1, playerName: 'Aurelia', initials: 'AU', avatarColor: '#e8245a', score: 17000, stars: 3, maxStreak: 12, cleanPct: 98, isCurrentUser: false },
          rivalBelow: null,
          percentile: 5,
          nextRankGap: Math.max(1, 17000 - body.score),
          previousRank: null,
          rankDelta: null,
          topTenScore: body.score,
          leaderScore: 17000,
          source: 'live',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/me/sync') && method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}'));
      const scores = Array.isArray(body.scores) ? body.scores : [];
      const summaries = {};
      for (const s of scores) {
        summaries[s.boardKey] = { rank: 2, totalPlayers: 42, percentile: 5, tier: 'gold' };
      }
      return new Response(
        JSON.stringify({
          displayName: 'Patrick',
          linkedDevices: 1,
          mergedCount: scores.length,
          scores,
          summaries,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/boards/') && method === 'GET') {
      return new Response(
        JSON.stringify({
          boardKey: 'curated:0',
          totalPlayers: 42,
          podium: [
            { rank: 1, playerName: 'Aurelia', initials: 'AU', avatarColor: '#e8245a', score: 17000, stars: 3, maxStreak: 12, cleanPct: 98, isCurrentUser: false },
          ],
          topEntries: [
            { rank: 1, playerName: 'Aurelia', initials: 'AU', avatarColor: '#e8245a', score: 17000, stars: 3, maxStreak: 12, cleanPct: 98, isCurrentUser: false },
            { rank: 2, playerName: 'Patrick', initials: 'PA', avatarColor: '#f5b82e', score: 15200, stars: 3, maxStreak: 12, cleanPct: 100, isCurrentUser: true },
          ],
          userEntry: { rank: 2, playerName: 'Patrick', initials: 'PA', avatarColor: '#f5b82e', score: 15200, stars: 3, maxStreak: 12, cleanPct: 100, isCurrentUser: true },
          rivalAbove: { rank: 1, playerName: 'Aurelia', initials: 'AU', avatarColor: '#e8245a', score: 17000, stars: 3, maxStreak: 12, cleanPct: 98, isCurrentUser: false },
          rivalBelow: null,
          percentile: 5,
          nextRankGap: 1800,
          topTenScore: 15200,
          leaderScore: 17000,
          source: 'live',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.endsWith('/api/auth/sync-code') && method === 'POST') {
      return new Response(JSON.stringify({ code: 'PL-7K4M-9X', expiresAt: Date.now() + 900_000 }), { status: 200 });
    }
    if (url.endsWith('/api/auth/link') && method === 'POST') {
      return new Response(
        JSON.stringify({
          userId: 'u-1',
          token: 'b'.repeat(64),
          displayName: 'Patrick',
          linkedDevices: 2,
          scores: [
            { boardKey: 'curated:0', score: 15200, stars: 3, maxStreak: 12 },
            { boardKey: 'curated:5', score: 29400, stars: 3, maxStreak: 18 },
          ],
          summaries: {
            'curated:0': { rank: 2, totalPlayers: 42, percentile: 5, tier: 'gold' },
            'curated:5': { rank: 1, totalPlayers: 10, percentile: 10, tier: 'gold' },
          },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
  };

  const provider = new CloudflareLeaderboardProvider({
    apiBaseUrl: 'https://lb.example.test',
    requestTimeoutMs: 1200,
    getPlayerName: () => 'Patrick',
    fetchImpl: mockFetch,
  });

  const meta = {
    boardKey: { kind: 'curated', levelId: 0 },
    eyebrow: 'JEWEL ATELIER · LEVEL 01',
    title: 'Sunbeam Brooch',
    subtitle: '5×5 · Warm-Up · 14 pearls',
    themeId: 0,
    grid: '5×5',
    pearls: 14,
    colorCount: 3,
  };
  const params = {
    meta,
    playerName: 'Patrick',
    userRun: { score: 15200, stars: 3, maxStreak: 12, cleanPct: 100 },
  };

  // 1. Single transient failure queues outbox WITHOUT prematurely flipping UI to degraded/Offline!
  const deadSubmit1 = await provider.submitRun(params, 14_000);
  assert.equal(deadSubmit1, null);
  assert.equal(provider.getConnectionState().status, 'online', 'single transient failure must not flip UI into false Offline');
  assert.equal(provider.getConnectionState().pendingOutbox, 1);

  // 2. Second consecutive failure trips the 2-strike circuit breaker to prevent hammering a genuinely dead server
  const deadSubmit2 = await provider.submitRun(params, 14_000);
  assert.equal(deadSubmit2, null);
  assert.equal(provider.getConnectionState().status, 'degraded');

  const callsBeforeBreaker = fetchCalls;
  const deadBoard = await provider.fetchBoardSnapshot(params);
  assert.equal(deadBoard.source, 'offline');
  assert.equal(fetchCalls, callsBeforeBreaker, 'circuit breaker must prevent hammering a dead server');

  // 3. Server recovers: resetCircuitBreaker + flushOutbox syncs via single-batch /api/me/sync & populates rank cache!
  serverAlive = true;
  provider.resetCircuitBreaker();
  const flushed = await provider.flushOutbox();
  assert.equal(flushed, 1);
  assert.equal(provider.getConnectionState().pendingOutbox, 0);
  assert.equal(provider.getConnectionState().status, 'online');

  const cachedRank = provider.getUserRankSummary(params);
  assert.ok(cachedRank && cachedRank.rank === 2 && cachedRank.tier === 'gold');

  // 4. Cross-device 8-char Sync Code generation & bi-directional linking returns remoteScores!
  const codeRes = await provider.generateSyncCode();
  assert.equal(codeRes?.code, 'PL-7K4M-9X');
  const linkRes = await provider.linkWithSyncCode('PL-7K4M-9X', [{ boardKey: 'curated:0', score: 15200, stars: 3, maxStreak: 12 }]);
  assert.equal(linkRes.ok, true);
  assert.equal(linkRes.linkedDevices, 2);
  assert.equal(linkRes.remoteScores?.length, 2);
});

test('CloudflareLeaderboardProvider.fetchBoardSnapshot self-heals pre-update local scores missing online', async () => {
  installMemoryStorage();
  const { CloudflareLeaderboardProvider } = await import('../../src/leaderboardCloudflare.ts');
  let syncedScore = null;
  const mockFetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    if (url.endsWith('/api/auth/anon') && method === 'POST') {
      return new Response(
        JSON.stringify({ userId: 'u-heal', token: 'c'.repeat(64), displayName: 'Patrick', linkedDevices: 1 }),
        { status: 201 },
      );
    }
    if (url.endsWith('/api/me/sync') && method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}'));
      syncedScore = body.scores?.[0]?.score ?? null;
      return new Response(
        JSON.stringify({
          displayName: 'Patrick',
          linkedDevices: 1,
          mergedCount: 1,
          scores: body.scores ?? [],
          summaries: { 'curated:8': { rank: 1, totalPlayers: 1, percentile: 100, tier: 'gold' } },
        }),
        { status: 200 },
      );
    }
    if (url.includes('/api/boards/curated%3A8') && method === 'GET') {
      const userEntry = syncedScore
        ? { rank: 1, playerName: 'Patrick', initials: 'PA', avatarColor: '#f5b82e', score: syncedScore, stars: 3, maxStreak: 22, cleanPct: 95, isCurrentUser: true }
        : null;
      return new Response(
        JSON.stringify({
          boardKey: 'curated:8',
          totalPlayers: userEntry ? 1 : 0,
          podium: userEntry ? [userEntry] : [],
          topEntries: userEntry ? [userEntry] : [],
          userEntry,
          rivalAbove: null,
          rivalBelow: null,
          percentile: userEntry ? 100 : null,
          nextRankGap: null,
          topTenScore: userEntry ? userEntry.score : 0,
          leaderScore: userEntry ? userEntry.score : 0,
          source: 'live',
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
  };

  const provider = new CloudflareLeaderboardProvider({
    apiBaseUrl: 'https://lb.example.test',
    requestTimeoutMs: 1200,
    getPlayerName: () => 'Patrick',
    fetchImpl: mockFetch,
  });

  const snap = await provider.fetchBoardSnapshot({
    meta: {
      boardKey: { kind: 'curated', levelId: 8 },
      eyebrow: 'JEWEL ATELIER · LEVEL 09',
      title: 'Amber Filigree',
      subtitle: '6×6 · 26 pearls',
      themeId: 0,
      grid: '6×6',
      pearls: 26,
      colorCount: 4,
    },
    playerName: 'Patrick',
    userRun: { score: 37_200, stars: 3, maxStreak: 22, cleanPct: 95 },
  });

  assert.equal(snap.source, 'live');
  assert.equal(syncedScore, 37_200, 'missing pre-update local score must auto-sync via /api/me/sync');
  assert.equal(snap.userEntry?.rank, 1);
  assert.equal(snap.userEntry?.score, 37_200);
});

test('EmbroideryGalleryStore.mergeCloudScores implements Highest Score Wins + Always Add Unplayed Levels cleanly', () => {
  installMemoryStorage();
  const store = new EmbroideryGalleryStore();

  // Local device beat Level 0 (16,000, 3★), Level 1 (18,000, 2★), and Daily 20261201 (22,000 with stitch preview)
  store.recordCompletion('curated', 0, 16_000, 3, 14);
  store.recordCompletion('curated', 1, 18_000, 2, 10);
  store.recordCompletion('daily', 0, 22_000, 2, 12, {
    seed: 20261201,
    theme: 1,
    grid: '6×6',
    pearls: 32,
    stitches: [[0, 0, 1]],
  });

  const stats = store.mergeCloudScores([
    { boardKey: 'curated:0', score: 11_000, stars: 1, maxStreak: 5 }, // Lower -> ignored (Highest Score Wins!)
    { boardKey: 'curated:1', score: 23_500, stars: 3, maxStreak: 15 }, // Higher -> upgrades Level 1!
    { boardKey: 'curated:2', score: 25_000, stars: 3, maxStreak: 18 }, // Unplayed locally -> added!
    { boardKey: 'daily:20261201', score: 29_000, stars: 3, maxStreak: 20 }, // Higher daily -> upgrades while keeping stitches!
    { boardKey: 'daily:20261130', score: 27_500, stars: 3, maxStreak: 19 }, // Unplayed daily -> added!
  ]);

  assert.equal(stats.changed, true);
  assert.equal(stats.addedCurated, 1);
  assert.equal(stats.upgradedCurated, 1);
  assert.equal(stats.addedDaily, 1);
  assert.equal(stats.upgradedDaily, 1);

  const snap = store.getSnapshot();
  assert.equal(snap.completedCurated[0].bestScore, 16_000, 'lower cloud score must never overwrite higher local PB');
  assert.equal(snap.completedCurated[1].bestScore, 23_500, 'higher cloud score must win over lower local PB');
  assert.equal(snap.completedCurated[1].bestStars, 3);
  assert.equal(snap.completedCurated[2].bestScore, 25_000, 'unplayed cloud level must be added locally');
  assert.equal(store.isLevelUnlocked(3, [0, 1, 2, 3, 4]), true, 'syncing curated:2 must automatically unlock curated:3');

  const d1 = snap.dailyHistory.find((d) => d.dateKey === 20261201);
  const d0 = snap.dailyHistory.find((d) => d.dateKey === 20261130);
  assert.equal(d1?.bestScore, 29_000);
  assert.equal(d1?.stitches.length, 1, 'upgrading daily PB from cloud must preserve local embroidery stitches');
  assert.equal(d0?.bestScore, 27_500);
  assert.equal(store.exportSyncableScores().length, 5);
});

test('Cloudflare D1 SQL seed files cover all 220 curated + 24 seasonal level bounds and realistic local mock scores', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const boundsSql = fs.readFileSync(path.join(root, 'workers/leaderboard/seed-bounds.sql'), 'utf8');
  const mockSql = fs.readFileSync(path.join(root, 'workers/leaderboard/seed-mock.sql'), 'utf8');

  const boundRows = boundsSql.match(/^INSERT OR REPLACE INTO level_bounds /gm) ?? [];
  assert.equal(boundRows.length, 244, 'seed-bounds.sql must contain exact bounds for all 220 curated + 24 seasonal template levels');
  assert.match(boundsSql, /'curated:54', 64, \d{6}/, '8x8 64-pearl curated:54 must have exact 64-pearl 6-digit ceiling');
  assert.match(boundsSql, /'event:christmas:1', \d+, \d+/, 'Christmas Day 1 template bound must be exported');
  assert.match(boundsSql, /'event:christmas:24', 62, \d{6}/, 'Christmas Day 24 8x8 finale template bound must be exported');

  const mockUserRows = mockSql.match(/^INSERT OR REPLACE INTO users /gm) ?? [];
  const mockScoreRows = mockSql.match(/^INSERT OR REPLACE INTO scores /gm) ?? [];
  assert.ok(mockUserRows.length >= 24, 'seed-mock.sql should seed a rich roster of mock users');
  assert.ok(mockScoreRows.length >= 1000, 'seed-mock.sql should seed realistic scores across sample campaign levels');
});

test('CloudflareLeaderboardProvider records structured 400 rejection diagnostics and clears on clean recovery sync', async () => {
  installMemoryStorage();
  const { CloudflareLeaderboardProvider } = await import('../../src/leaderboardCloudflare.ts');

  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args);

  try {
    const mockFetch = async (input, init = {}) => {
      const url = String(input);
      const method = init.method ?? 'GET';
      if (url.endsWith('/api/auth/anon') && method === 'POST') {
        return new Response(
          JSON.stringify({ userId: 'u-rej', token: 'd'.repeat(64), displayName: 'Patrick', linkedDevices: 1 }),
          { status: 201 },
        );
      }
      if (url.endsWith('/api/scores') && method === 'POST') {
        return new Response(
          JSON.stringify({ error: 'score_out_of_bounds', maxAllowed: 33600 }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/me/sync') && method === 'POST') {
        const body = JSON.parse(String(init.body ?? '{}'));
        return new Response(
          JSON.stringify({
            displayName: 'Patrick',
            linkedDevices: 1,
            mergedCount: body.scores?.length ?? 0,
            rejectedCount: 0,
            scores: body.scores ?? [],
            summaries: { 'curated:70': { rank: 1, totalPlayers: 1, percentile: 100, tier: 'gold' } },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    };

    const provider = new CloudflareLeaderboardProvider({
      apiBaseUrl: 'https://lb.example.test',
      requestTimeoutMs: 1200,
      getPlayerName: () => 'Patrick',
      fetchImpl: mockFetch,
    });

    const params = {
      meta: {
        boardKey: { kind: 'curated', levelId: 70 },
        eyebrow: 'NEON LOOM · LEVEL 16',
        title: 'Warp Vortex',
        subtitle: '6×6 · 28 pearls',
        themeId: 1,
        grid: '6×6',
        pearls: 28,
        colorCount: 4,
      },
      playerName: 'Patrick',
      userRun: { score: 35_543, stars: 3, maxStreak: 22, cleanPct: 96 },
    };

    const res = await provider.submitRun(params, 18_000);
    assert.equal(res, null);
    const connAfter400 = provider.getConnectionState();
    assert.equal(connAfter400.status, 'online', 'HTTP 400 must not mark healthy server offline');
    assert.equal(connAfter400.lastRejection?.boardKey, 'curated:70');
    assert.equal(connAfter400.lastRejection?.status, 400);
    assert.equal(connAfter400.lastRejection?.reason, 'score_out_of_bounds');
    assert.equal(connAfter400.lastRejection?.maxAllowed, 33600);
    assert.ok(warnings.length >= 1, 'HTTP 400 score rejection must emit console.warn diagnostics');

    // Once server bounds are fixed, clean reconciliation sync clears lastRejection
    const syncRes = await provider.syncAllScores([{ boardKey: 'curated:70', score: 35_543, stars: 3, maxStreak: 22 }]);
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.rejectedCount, 0);
    assert.equal(provider.getConnectionState().lastRejection, null);
  } finally {
    console.warn = origWarn;
  }
});

test('inspect-leaderboard.mjs enforces strict SELECT-only SQL guard and parses .env cleanly', async () => {
  const { assertReadOnlySql, parseEnvFile } = await import('../../scripts/inspect-leaderboard.mjs');

  assert.equal(
    assertReadOnlySql('SELECT COUNT(*) FROM scores WHERE board_key = ?1;'),
    'SELECT COUNT(*) FROM scores WHERE board_key = ?1',
  );
  assert.throws(() => assertReadOnlySql('DELETE FROM scores'), /non-SELECT|mutating/i);
  assert.throws(() => assertReadOnlySql('UPDATE users SET display_name = "x"'), /non-SELECT|mutating/i);
  assert.throws(() => assertReadOnlySql('INSERT INTO scores VALUES (1)'), /non-SELECT|mutating/i);
  assert.throws(() => assertReadOnlySql('DROP TABLE scores'), /non-SELECT|mutating/i);
  assert.throws(() => assertReadOnlySql('PRAGMA table_info(scores)'), /non-SELECT|mutating/i);
  assert.throws(() => assertReadOnlySql('SELECT 1; DELETE FROM scores'), /multi-statement/i);

  const parsed = parseEnvFile(`
    # comment
    CLOUDFLARE_ACCOUNT_ID=acc_123
    CLOUDFLARE_READ_TOKEN="tok_abc_456"
    LEADERBOARD_API_URL='https://example.workers.dev'
  `);
  assert.equal(parsed.CLOUDFLARE_ACCOUNT_ID, 'acc_123');
  assert.equal(parsed.CLOUDFLARE_READ_TOKEN, 'tok_abc_456');
  assert.equal(parsed.LEADERBOARD_API_URL, 'https://example.workers.dev');
});

test('classify-dependabot-pr.mjs auto-merges minor/patch/grouped/security updates and holds major or unknown bumps', async () => {
  const { classifyDependabotPr } = await import('../../scripts/classify-dependabot-pr.mjs');

  // 1. Single patch/minor bump -> allow auto-merge
  assert.equal(
    classifyDependabotPr({ title: 'chore(deps): bump vite from 8.3.8 to 8.4.1', body: '', labels: ['dependencies'] })
      .allowAutoMerge,
    true,
  );

  // 2. Grouped minor-and-patch table -> allow auto-merge
  const groupedMinor = classifyDependabotPr({
    title: 'chore(deps): bump the root-minor-and-patch group with 2 updates',
    body: '| Package | From | To |\n| --- | --- | --- |\n| [vite](https://github.com/vitejs/vite) | `8.3.8` | `8.4.0` |\n| [typescript](https://github.com/microsoft/TypeScript) | `7.0.2` | `7.0.5` |',
    labels: ['dependencies'],
  });
  assert.equal(groupedMinor.allowAutoMerge, true);
  assert.equal(groupedMinor.reason, 'minor_or_patch');

  // 3. Major npm bump -> hold for 1-click review
  const majorVite = classifyDependabotPr({
    title: 'chore(deps): bump vite from 8.3.8 to 9.0.0',
    body: '',
    labels: ['dependencies'],
  });
  assert.equal(majorVite.allowAutoMerge, false);
  assert.equal(majorVite.reason, 'major_version_bump');
  assert.deepEqual(majorVite.majorBumps, ['8.3.8 -> 9.0.0']);

  // 4. Major GitHub Actions bump (v4 -> v5) -> hold
  const majorAction = classifyDependabotPr({
    title: 'chore(ci): bump actions/checkout from 4 to 5',
    body: 'Bumps actions/checkout from 4 to 5.',
    labels: ['dependencies', 'ci'],
  });
  assert.equal(majorAction.allowAutoMerge, false);
  assert.equal(majorAction.reason, 'major_version_bump');

  // 5. Security vulnerability PR -> allow auto-merge even across major bump
  const securityPr = classifyDependabotPr({
    title: 'chore(deps): bump example from 1.0.0 to 2.0.0',
    body: 'Fixes a security vulnerability (CVE-2026-12345).',
    labels: ['dependencies', 'security'],
  });
  assert.equal(securityPr.allowAutoMerge, true);
  assert.equal(securityPr.reason, 'security_update');

  // 6. Unrecognized version format -> fail closed!
  const unknownPr = classifyDependabotPr({
    title: 'chore(deps): update dependencies',
    body: 'No version numbers here.',
    labels: ['dependencies'],
  });
  assert.equal(unknownPr.allowAutoMerge, false);
  assert.equal(unknownPr.reason, 'unrecognized_version_format');

  // 7. Minor bump whose collapsible <details> release notes mention an upstream major bump -> still auto-merge!
  const minorWithChangelogNoise = classifyDependabotPr({
    title: 'chore(deps): bump vite from 8.3.8 to 8.4.0',
    body: 'Bumps vite from 8.3.8 to 8.4.0.\n<details><summary>Release notes</summary>Bumps internal-tool from 1.0.0 to 2.0.0</details>',
    labels: ['dependencies'],
  });
  assert.equal(minorWithChangelogNoise.allowAutoMerge, true);
  assert.equal(minorWithChangelogNoise.reason, 'minor_or_patch');
});

test('Seasonal Events calendar gating, Cloudflare server clock sync, and yearly Advent storage work cleanly', async () => {
  installMemoryStorage();
  const eventsMod = await import('../../src/events.ts');
  eventsMod.resetServerClockForTests();

  const mockEvent = {
    id: 'christmas',
    activeMonth: 12,
    levels: Array.from({ length: 24 }, (_, idx) => ({ id: idx + 1 })),
  };

  // 1. Dec 1: in-season, only Day 1 unlocked
  const dec1 = new Date(2026, 11, 1, 12, 0, 0);
  assert.equal(eventsMod.isSeasonalEventInSeason(mockEvent, dec1), true);
  assert.equal(eventsMod.getUnlockedEventDayCount(mockEvent, dec1), 1);
  assert.equal(eventsMod.isEventDayUnlocked(mockEvent, 1, dec1), true);
  assert.equal(eventsMod.isEventDayUnlocked(mockEvent, 2, dec1), false);

  // 2. Dec 2: Day 1 and Day 2 both unlocked without beating Day 1; Day 3 locked
  const dec2 = new Date(2026, 11, 2, 12, 0, 0);
  assert.equal(eventsMod.getUnlockedEventDayCount(mockEvent, dec2), 2);
  assert.equal(eventsMod.isEventDayUnlocked(mockEvent, 2, dec2), true);
  assert.equal(eventsMod.isEventDayUnlocked(mockEvent, 3, dec2), false);

  // 3. Dec 25: all 24 doors unlocked
  const dec25 = new Date(2026, 11, 25, 12, 0, 0);
  assert.equal(eventsMod.getUnlockedEventDayCount(mockEvent, dec25), 24);

  // 4. Off-season (July 15, Jan 1): December-only, so every door is closed (no off-season replay / star farming)
  const jul15 = new Date(2026, 6, 15, 12, 0, 0);
  assert.equal(eventsMod.isSeasonalEventInSeason(mockEvent, jul15), false);
  assert.equal(eventsMod.getUnlockedEventDayCount(mockEvent, jul15), 0);
  assert.equal(eventsMod.isEventDayUnlocked(mockEvent, 1, jul15), false);
  const jan1 = new Date(2027, 0, 1, 0, 5, 0);
  assert.equal(eventsMod.getUnlockedEventDayCount(mockEvent, jan1), 0);
  assert.equal(eventsMod.isEventDayUnlocked(mockEvent, 24, jan1), false);
  assert.equal(eventsMod.getMsUntilNextEventDay(mockEvent, jan1), null);

  // 5. Cloudflare authoritative server clock offset shifts getTrustedNow() cleanly
  const fakeLocalNow = Date.UTC(2026, 11, 20, 12, 0, 0); // user tampered device clock to Dec 20
  const authoritativeServerNow = Date.UTC(2026, 11, 2, 12, 0, 0); // Cloudflare says Dec 2!
  eventsMod.recordCloudflareServerTime(authoritativeServerNow, fakeLocalNow);
  assert.equal(eventsMod.getServerClockInfo().source, 'cloudflare');
  assert.equal(eventsMod.getServerClockInfo().offsetMs, authoritativeServerNow - fakeLocalNow);

  // 6. Future-proof yearly board keys parse & round-trip across years (2026, 2027...)
  assert.equal(eventsMod.formatEventBoardKey('christmas', 2026, 1), 'event:christmas-2026:1');
  assert.equal(eventsMod.formatEventBoardKey('christmas', 2027, 24), 'event:christmas-2027:24');
  assert.deepEqual(eventsMod.parseEventBoardKey('event:christmas-2027:24'), {
    eventId: 'christmas',
    editionYear: 2027,
    day: 24,
  });

  // 7. Gallery store records, exports & CRDT-merges seasonal event scores (Highest Score Wins + Always Add Unplayed)
  const store = new EmbroideryGalleryStore();
  store.recordEventCompletion('christmas', 2026, 1, 16_500, 3, 14);
  const prog1 = store.getEventProgress('christmas', 2026, 24);
  assert.equal(prog1.done, 1);
  assert.equal(prog1.starsEarned, 3);
  assert.equal(prog1.starsTotal, 72);

  const exported = store.exportSyncableScores();
  assert.ok(exported.some((s) => s.boardKey === 'event:christmas-2026:1' && s.score === 16_500));

  const mergeStats = store.mergeCloudScores([
    { boardKey: 'event:christmas-2026:1', score: 12_000, stars: 2, maxStreak: 9 }, // lower -> ignored
    { boardKey: 'event:christmas-2026:2', score: 19_800, stars: 3, maxStreak: 16 }, // unplayed -> added!
  ]);
  assert.equal(mergeStats.addedEvent, 1);
  assert.equal(mergeStats.upgradedEvent, 0);
  assert.equal(store.getEventCompletion('christmas', 2026, 1)?.bestScore, 16_500);
  assert.equal(store.getEventCompletion('christmas', 2026, 2)?.bestScore, 19_800);
  eventsMod.resetServerClockForTests();
});

test('Seasonal countdown HH:MM helper & feedback markdown sanitizer work cleanly', async () => {
  const eventsMod = await import('../../src/events.ts');
  const syncMod = await import('../../scripts/sync-feedback-to-github.mjs');

  const mockEvent = {
    activeMonth: 12,
    levels: Array.from({ length: 24 }, (_, idx) => ({ id: idx + 1 })),
  };

  const dec2Evening = new Date(2026, 11, 2, 19, 26, 0);
  const msEvening = eventsMod.getMsUntilNextEventDay(mockEvent, dec2Evening);
  assert.equal(eventsMod.formatRemainingHoursMinutes(msEvening), '04:34');

  const dec2Late = new Date(2026, 11, 2, 23, 59, 40);
  const msLate = eventsMod.getMsUntilNextEventDay(mockEvent, dec2Late);
  assert.equal(eventsMod.formatRemainingHoursMinutes(msLate), '00:01');

  const dec24 = new Date(2026, 11, 24, 12, 0, 0);
  assert.equal(eventsMod.getMsUntilNextEventDay(mockEvent, dec24), null);

  const jul15 = new Date(2026, 6, 15, 12, 0, 0);
  assert.equal(eventsMod.getMsUntilNextEventDay(mockEvent, jul15), null);

  const sanitized = syncMod.sanitizeMarkdown('Ping @patrickdomnick <script>alert(1)</script> ```js\ncode\n```');
  assert.ok(!sanitized.includes('<script>'));
  assert.ok(sanitized.includes('`@patrickdomnick`'));
  assert.ok(!sanitized.includes('```'));

  const issue = syncMod.buildIssuePayload({
    id: 'rep-123',
    category: 'bug',
    message: 'Tray got stuck after undo @everyone <img src=x>',
    display_name: 'Craptik',
    app_version: '3.8.0',
    platform: 'ios-pwa',
    screen: 'playing',
    level_key: 'curated:12',
    diagnostics_json: JSON.stringify({ dpr: 3, viewport: '393x852' }),
    created_at: Date.UTC(2026, 11, 2, 19, 0, 0),
  });
  assert.match(issue.title, /^🐞 \[Bug Report\]/);
  assert.deepEqual(issue.labels, ['player-feedback', 'bug']);
  assert.ok(issue.body.includes('`@everyone`'));
  assert.ok(issue.body.includes('&lt;img src=x&gt;'));
  assert.ok(issue.body.includes('curated:12'));
});

test('v3.9 playerName generator, legacy migration confirmation, and EN/DE i18n parity', async () => {
  const nameMod = await import('../../src/playerName.ts');
  const i18nMod = await import('../../src/i18n.ts');

  for (let i = 0; i < 30; i++) {
    const generated = nameMod.generateRandomPlayerName();
    assert.match(generated, /^[A-Z][a-z]+[A-Z][a-z]+$/);
    assert.ok(generated.length <= 16, `expected <= 16 chars, got ${generated}`);
    assert.notEqual(generated, 'You');
  }
  assert.equal(nameMod.isLegacyPlaceholderName(''), true);
  assert.equal(nameMod.isLegacyPlaceholderName('You'), true);
  assert.equal(nameMod.isLegacyPlaceholderName('you'), true);
  assert.equal(nameMod.isLegacyPlaceholderName('Du'), true);
  assert.equal(nameMod.isLegacyPlaceholderName('AmberLoom'), false);

  // Confirm flow on fresh store
  installMemoryStorage();
  const fresh = new EmbroideryGalleryStore();
  const startName = fresh.getPlayerName();
  assert.equal(fresh.isNameConfirmed(), false);
  const confirmed = fresh.confirmPlayerName();
  assert.equal(confirmed, startName);
  assert.equal(fresh.isNameConfirmed(), true);

  // Legacy migration: existing progress + "You" upgrades name and avoids nagging after level 1
  installMemoryStorage();
  globalThis.localStorage.setItem(
    'pearl-loom-gallery-v2',
    JSON.stringify({
      catalogVersion: 6,
      completedCurated: { '0': { bestScore: 4200, bestStars: 3, bestMaxStreak: 6, completedAt: '2026-12-01' } },
      playerName: 'You',
    }),
  );
  const migratedAnon = new EmbroideryGalleryStore();
  assert.notEqual(migratedAnon.getPlayerName(), 'You');
  assert.equal(nameMod.isLegacyPlaceholderName(migratedAnon.getPlayerName()), false);
  assert.equal(migratedAnon.isNameConfirmed(), true);

  // Legacy migration: existing custom name is preserved cleanly
  installMemoryStorage();
  globalThis.localStorage.setItem(
    'pearl-loom-gallery-v2',
    JSON.stringify({
      catalogVersion: 6,
      completedCurated: {},
      playerName: 'Patrick',
    }),
  );
  const migratedCustom = new EmbroideryGalleryStore();
  assert.equal(migratedCustom.getPlayerName(), 'Patrick');
  assert.equal(migratedCustom.isNameConfirmed(), true);

  // i18n locale detection, switching, number formatting, and 100% EN/DE key parity
  assert.equal(i18nMod.detectDeviceLocale({ language: 'de-DE', languages: ['de-DE', 'en-US'] }), 'de');
  assert.equal(i18nMod.detectDeviceLocale({ language: 'de-AT' }), 'de');
  assert.equal(i18nMod.detectDeviceLocale({ language: 'en-US', languages: ['en-US'] }), 'en');
  assert.equal(i18nMod.detectDeviceLocale({ language: 'fr-FR' }), 'en');

  assert.equal(i18nMod.setLanguagePref('de'), 'de');
  assert.equal(i18nMod.getActiveLocale(), 'de');
  assert.equal(i18nMod.t('settings.title'), 'Einstellungen');
  assert.ok(i18nMod.formatNumber(12450).includes('12'));

  assert.equal(i18nMod.setLanguagePref('en'), 'en');
  assert.equal(i18nMod.getActiveLocale(), 'en');
  assert.equal(i18nMod.t('settings.title'), 'Settings');

  const enKeys = Object.keys(i18nMod.TRANSLATIONS.en).sort();
  const deKeys = Object.keys(i18nMod.TRANSLATIONS.de).sort();
  assert.deepEqual(deKeys, enKeys);
  for (const key of enKeys) {
    assert.ok(
      typeof i18nMod.TRANSLATIONS.en[key] === 'string' && i18nMod.TRANSLATIONS.en[key].trim().length > 0,
      `empty EN translation for ${key}`,
    );
    assert.ok(
      typeof i18nMod.TRANSLATIONS.de[key] === 'string' && i18nMod.TRANSLATIONS.de[key].trim().length > 0,
      `empty DE translation for ${key}`,
    );
  }
});

test('Pearl Boutique cosmetics catalog, Star Wallet math, purchases, equips, and cloud CRDT merge', async () => {
  const cosmetics = await import('../../src/cosmetics.ts');

  // Catalog math: 39 unlockables (incl. 3 December-only 24★ items) totaling 692★ + 8 free defaults
  assert.equal(cosmetics.COSMETIC_CATALOG_STATS.unlockableCount, 39);
  assert.equal(cosmetics.COSMETIC_CATALOG_STATS.totalCatalogCost, 692);
  assert.equal(cosmetics.STARTER_PEARL_SKINS.length, 6);
  assert.equal(
    cosmetics.pickDeterministicStarterSkin('AmberLoom'),
    cosmetics.pickDeterministicStarterSkin('AmberLoom'),
  );

  installMemoryStorage();
  const store = new EmbroideryGalleryStore();
  assert.equal(store.getStarWallet().available, 0);

  // Ranked modes award spendable stars; upgrading 2★ -> 3★ grants strictly +1★
  const r1 = store.recordCompletion('curated', 0, 12000, 2, 5);
  assert.equal(r1.starsDelta, 2);
  assert.equal(store.getStarWallet().available, 2);

  const r1Upgrade = store.recordCompletion('curated', 0, 14000, 3, 8);
  assert.equal(r1Upgrade.starsDelta, 1);
  assert.equal(store.getStarWallet().available, 3);

  // Random & Custom modes NEVER grant spendable stars
  const rRand = store.recordCompletion('mandala', 1, 9000, 3, 4, { seed: 4242, theme: 0 });
  assert.equal(rRand.starsDelta, 0);
  const rCust = store.recordCompletion('custom', 1, 9000, 3, 4, { seed: 123, theme: 1, cols: 5, rows: 5, colorCount: 3 });
  assert.equal(rCust.starsDelta, 0);
  assert.equal(store.getStarWallet().available, 3);

  // Seasonal Event + Daily Stitch award stars, and Daily survives past 90-entry UI cap
  const rEv = store.recordEventCompletion('christmas', 2026, 1, 11000, 3, 6);
  assert.equal(rEv.starsDelta, 3);
  const rDaily = store.recordCompletion('daily', 20261202, 13000, 2, 7, { seed: 20261202, theme: 0 });
  assert.equal(rDaily.starsDelta, 2);
  assert.equal(store.getStarWallet().earned, 8);

  // Cannot buy item above balance (14★ Opal with 8★ fails)
  const failOpal = store.purchaseCosmetic('skin-opal', new Date(2026, 6, 15));
  assert.equal(failOpal.ok, false);
  assert.equal(failOpal.reason, 'insufficient_stars');

  // Buy Heart emblem (3★) and Rose Quartz skin (5★) -> 8 - 8 = 0★ left and auto-equipped!
  const buyHeart = store.purchaseCosmetic('emblem-heart', new Date(2026, 6, 15));
  assert.equal(buyHeart.ok, true);
  assert.equal(buyHeart.availableStars, 5);
  assert.equal(store.getAvatarLoadout().emblem, 'emblem-heart');

  const buyRose = store.purchaseCosmetic('skin-rose-quartz', new Date(2026, 6, 15));
  assert.equal(buyRose.ok, true);
  assert.equal(buyRose.availableStars, 0);
  assert.equal(store.getAvatarLoadout().skin, 'skin-rose-quartz');
  assert.equal(store.getAvatarColor(), '#f47ba8');

  // Cannot equip unowned item, can equip owned/free item
  assert.equal(store.equipCosmetic('frame-sovereign'), false);
  assert.equal(store.equipCosmetic('skin-ruby'), true);
  assert.equal(store.getAvatarLoadout().skin, 'skin-ruby');

  // Lossless dailyStarsByDate backfill + persistence past 90-entry dailyHistory
  const oldKey = '20250101';
  store.mergeCloudScores([{ boardKey: `daily:${oldKey}`, score: 10000, stars: 3, maxStreak: 6 }]);
  assert.equal(store.getStarWallet().breakdown.daily, 5);

  // CRDT cloud cosmetics union-merge
  const changed = store.mergeCloudCosmetics(
    {
      ownedCosmetics: ['frame-stitch', 'emblem-heart'],
      avatarSkin: 'skin-rose-quartz',
      avatarFrame: 'frame-stitch',
      avatarEmblem: 'emblem-heart',
    },
    { preferRemoteAvatar: true },
  );
  assert.equal(changed, true);
  assert.ok(store.ownsCosmetic('frame-stitch'));
  assert.equal(store.getAvatarLoadout().frame, 'frame-stitch');
  assert.equal(store.getAvatarLoadout().skin, 'skin-rose-quartz');
});






test('CloudflareLeaderboardProvider purges pre-v4.0.0 v1 storage keys and announces X-Client-Version on every request', async () => {
  const storage = installMemoryStorage();
  for (const k of ['pearl-loom-cf-auth-v1', 'pearl-loom-lb-ranks-v1', 'pearl-loom-lb-boards-v1', 'pearl-loom-lb-outbox-v1']) {
    storage.set(k, JSON.stringify({ stale: true }));
  }
  const { CloudflareLeaderboardProvider } = await import('../../src/leaderboardCloudflare.ts');
  const seenVersions = [];
  const provider = new CloudflareLeaderboardProvider({
    apiBaseUrl: 'https://lb.example.test',
    getPlayerName: () => 'Patrick',
    fetchImpl: async (_input, init = {}) => {
      seenVersions.push(init.headers?.['X-Client-Version']);
      return new Response(JSON.stringify({ ok: true, serverTimeMs: Date.now() }), { status: 200 });
    },
  });
  for (const k of ['pearl-loom-cf-auth-v1', 'pearl-loom-lb-ranks-v1', 'pearl-loom-lb-boards-v1', 'pearl-loom-lb-outbox-v1']) {
    assert.equal(globalThis.localStorage.getItem(k), null, `${k} must be purged`);
  }
  assert.equal(provider.getConnectionState().hasDeviceToken, false, 'stale v1 tokens are never reused');
  await provider.syncServerClock();
  assert.equal(seenVersions.length, 1);
  assert.match(String(seenVersions[0]), /^\d+\.\d+\.\d+/);
  const [major] = String(seenVersions[0]).split('.').map(Number);
  assert.ok(major >= 4, 'client must announce >= 4.0.0');
});

test('December-only seasonal cosmetics: one 24★ item per slot, buyable only in December, kept all year', async () => {
  const cosmetics = await import('../../src/cosmetics.ts');
  const seasonal = cosmetics.ALL_COSMETICS.filter((c) => c.seasonMonth !== undefined);
  assert.deepEqual(
    seasonal.map((c) => [c.slot, c.id, c.price, c.seasonMonth]),
    [
      ['skin', 'skin-peppermint', 24, 12],
      ['frame', 'frame-fairy-lights', 24, 12],
      ['emblem', 'emblem-fir-tree', 24, 12],
    ],
  );
  assert.equal(seasonal.reduce((sum, c) => sum + c.price, 0), 72);

  const dec = new Date(2026, 11, 4, 12);
  const jul = new Date(2027, 6, 15, 12);
  assert.equal(cosmetics.isCosmeticOnSale(seasonal[0], dec), true);
  assert.equal(cosmetics.isCosmeticOnSale(seasonal[0], jul), false);
  assert.equal(cosmetics.isCosmeticOnSale(cosmetics.getCosmeticById('skin-opal'), jul), true);

  installMemoryStorage();
  const store = new EmbroideryGalleryStore();
  for (let day = 1; day <= 9; day++) {
    store.recordEventCompletion('christmas', 2026, day, 11000, 3, 6);
  }
  assert.equal(store.getStarWallet().available, 27);

  // Off-season: refused (and never counted as the cheapest affordable unlock), wallet untouched
  const offSeason = store.purchaseCosmetic('frame-fairy-lights', jul);
  assert.equal(offSeason.ok, false);
  assert.equal(offSeason.reason, 'out_of_season');
  assert.equal(store.getStarWallet().available, 27);
  const ownedNone = store.getOwnedCosmetics();
  assert.equal(cosmetics.getCheapestLockedPrice(ownedNone, jul), 3);

  // In December: purchase succeeds and auto-equips
  const buyTree = store.purchaseCosmetic('emblem-fir-tree', dec);
  assert.equal(buyTree.ok, true);
  assert.equal(buyTree.availableStars, 3);
  assert.equal(store.getAvatarLoadout().emblem, 'emblem-fir-tree');

  // Owned seasonal items stay equippable all year and survive a reload
  assert.equal(store.equipCosmetic('emblem-initials'), true);
  assert.equal(store.equipCosmetic('emblem-fir-tree'), true);
  const reloaded = new EmbroideryGalleryStore();
  assert.ok(reloaded.ownsCosmetic('emblem-fir-tree'));
  assert.equal(reloaded.getAvatarLoadout().emblem, 'emblem-fir-tree');
});

test('CloudflareLeaderboardProvider keeps a run queued on 426 (outdated build), asks for an update, and uploads it first on the next sync', async () => {
  installMemoryStorage();
  const { CloudflareLeaderboardProvider } = await import('../../src/leaderboardCloudflare.ts');

  let upgradeAsks = 0;
  let outdated = true;
  const syncBodies = [];
  const mockFetch = async (input, init = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    if (url.endsWith('/api/auth/anon') && method === 'POST') {
      return new Response(JSON.stringify({ userId: 'u-426', token: 'e'.repeat(64), displayName: 'Patrick', linkedDevices: 1 }), { status: 201 });
    }
    if (outdated && (url.endsWith('/api/scores') || url.endsWith('/api/me/sync'))) {
      return new Response(JSON.stringify({ error: 'client_upgrade_required', minVersion: '9.9.9' }), { status: 426 });
    }
    if (url.endsWith('/api/me/sync') && method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}'));
      syncBodies.push(body);
      return new Response(JSON.stringify({ displayName: 'Patrick', linkedDevices: 1, mergedCount: body.scores.length, rejectedCount: 0, scores: body.scores }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
  };

  const provider = new CloudflareLeaderboardProvider({
    apiBaseUrl: 'https://lb.example.test',
    requestTimeoutMs: 1200,
    getPlayerName: () => 'Patrick',
    fetchImpl: mockFetch,
  });
  provider.setUpgradeRequiredHandler(() => {
    upgradeAsks++;
  });

  const params = {
    meta: { boardKey: { kind: 'daily', dateKey: 20261204 }, eyebrow: 'DAILY', title: 'Daily', subtitle: '', themeId: 0, grid: '6×6', pearls: 30, colorCount: 4 },
    playerName: 'Patrick',
    userRun: { score: 21_000, stars: 2, maxStreak: 12, cleanPct: 90 },
  };
  assert.equal(await provider.submitRun(params, 20_000), null);
  assert.equal(provider.getConnectionState().pendingOutbox, 1, 'a 426 must keep the run queued instead of dropping it');
  assert.equal(upgradeAsks, 1);

  // Still outdated: a full sync fails, keeps the queue, and asks again
  assert.equal((await provider.syncAllScores([])).ok, false);
  assert.equal(provider.getConnectionState().pendingOutbox, 1);
  assert.equal(upgradeAsks, 2);

  // After updating: the queued run goes out first, even when local scores alone would fill the payload cap
  outdated = false;
  const manyLocal = Array.from({ length: 2100 }, (_, i) => ({ boardKey: `daily:2020${String(Math.floor(i / 28) % 12 + 1).padStart(2, '0')}${String((i % 28) + 1).padStart(2, '0')}`, score: 5000 + i, stars: 1, maxStreak: 3 }));
  const ok = await provider.syncAllScores(manyLocal);
  assert.equal(ok.ok, true);
  assert.equal(syncBodies[0].scores[0].boardKey, 'daily:20261204');
  assert.equal(provider.getConnectionState().pendingOutbox, 0);
});

test('EmbroideryGalleryStore exports every Daily ever played for cloud sync, not just the 90 kept in the Daily Library', () => {
  installMemoryStorage();
  const store = new EmbroideryGalleryStore();
  const base = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 120; i++) {
    const d = new Date(base + i * 86_400_000);
    const dateKey = d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    store.recordCompletion('daily', 0, 10_000 + i, 2, 8, { seed: dateKey, theme: 0, grid: '6×6', pearls: 30, stitches: [] });
  }
  assert.equal(store.getSnapshot().dailyHistory.length, 90, 'Daily Library UI cap stays at 90');
  const dailyExports = store.exportSyncableScores().filter((s) => s.boardKey.startsWith('daily:'));
  assert.equal(dailyExports.length, 120, 'all 120 dailies must sync so the server counts the same stars as the device');
  assert.equal(dailyExports[0].boardKey, 'daily:20260430', 'newest daily first');
  assert.equal(store.getStarWallet().breakdown.daily, 240);

  const reloaded = new EmbroideryGalleryStore();
  assert.equal(reloaded.exportSyncableScores().filter((s) => s.boardKey.startsWith('daily:')).length, 120);
});

test('Daily Stitch date follows the Cloudflare-synced clock, not the device clock', async () => {
  installMemoryStorage();
  const eventsMod = await import('../../src/events.ts');
  const { getTodayDateKey } = await import('../../src/gallery.ts');
  eventsMod.resetServerClockForTests();
  // Device clock says Dec 20, Cloudflare says Dec 4 (noon UTC keeps the local date stable in any CI timezone)
  const fakeLocalNow = Date.UTC(2026, 11, 20, 12, 0, 0);
  eventsMod.recordCloudflareServerTime(Date.UTC(2026, 11, 4, 12, 0, 0), fakeLocalNow);
  const realNow = Date.now;
  Date.now = () => fakeLocalNow;
  try {
    assert.equal(getTodayDateKey().keyNum, 20261204);
    assert.equal(getTodayDateKey().label, '2026-12-04');
  } finally {
    Date.now = realNow;
    eventsMod.resetServerClockForTests();
  }
});
