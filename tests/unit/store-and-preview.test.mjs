import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

test('EmbroideryGalleryStore v3 -> v5 legacy migration resets campaign completions while preserving archives & onboarding', () => {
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
  assert.deepEqual(snap.seenSpecials, ['heart', 'rainbow']);
  assert.equal(snap.dailyHistory.length, 1);
  assert.equal(snap.settings.hapticsEnabled, false);
  assert.equal(snap.settings.manualHour, 19.5);
});

test('EmbroideryGalleryStore v4 -> v5 lossless migration preserves all 1-50 stars across all 4 campaigns and unlocks Level 51', () => {
  const storage = installMemoryStorage();
  storage.set(
    'pearl-loom-gallery-v2',
    JSON.stringify({
      catalogVersion: 4,
      completedCurated: {
        23: { bestScore: 4100, bestStars: 2, bestMaxStreak: 6, completedAt: '2026-11-29' }, // Jewel L24
        49: { bestScore: 8900, bestStars: 3, bestMaxStreak: 12, completedAt: '2026-11-29' }, // Jewel L50
        50: { bestScore: 3100, bestStars: 3, bestMaxStreak: 7, completedAt: '2026-11-29' }, // Neon L01 -> id 55
        102: { bestScore: 2900, bestStars: 2, bestMaxStreak: 5, completedAt: '2026-11-29' }, // Pop L03 -> id 112
        199: { bestScore: 9200, bestStars: 3, bestMaxStreak: 14, completedAt: '2026-11-29' }, // Prism L50 -> id 214
      },
      onboardingCompleted: true,
      seenSpecials: ['heart', 'rainbow', 'hidden', 'locked'],
    }),
  );

  const migrated = new EmbroideryGalleryStore();
  const snap = migrated.getSnapshot();
  assert.equal(snap.catalogVersion, 5);
  assert.equal(snap.completedCurated[23]?.bestStars, 2);
  assert.equal(snap.completedCurated[49]?.bestStars, 3);
  assert.equal(snap.completedCurated[55]?.bestScore, 3100);
  assert.equal(snap.completedCurated[112]?.bestStars, 2);
  assert.equal(snap.completedCurated[214]?.bestScore, 9200);
  assert.equal(snap.completedCurated[50], undefined, 'old Neon L01 id 50 must NOT bleed into Jewel L51!');

  // Jewel L51 (id 50) must be immediately unlocked right after Jewel L50 (id 49) was completed!
  const jewelIds = Array.from({ length: 55 }, (_, i) => i);
  assert.equal(migrated.isLevelUnlocked(50, jewelIds), true);
  assert.equal(migrated.isLevelUnlocked(51, jewelIds), false);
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
});

test('EmbroideryGalleryStore persists sanitized playerName and returns previousBestScore from recordCompletion', () => {
  installMemoryStorage();
  const store = new EmbroideryGalleryStore();
  assert.equal(store.getPlayerName(), 'You');
  assert.equal(store.setPlayerName('  Atelier   Master 999999  '), 'Atelier Master 9');
  assert.equal(store.setPlayerName('   '), 'You');
  store.setPlayerName('Patrick');

  const first = store.recordCompletion('curated', 1, 8200, 2, 5);
  assert.equal(first.previousBestScore, null);
  assert.equal(first.isNewBest, true);

  const second = store.recordCompletion('curated', 1, 12450, 3, 9);
  assert.equal(second.previousBestScore, 8200);
  assert.equal(second.isNewBest, true);

  const reloaded = new EmbroideryGalleryStore();
  assert.equal(reloaded.getPlayerName(), 'Patrick');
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
    if (url.endsWith('/api/auth/sync-code') && method === 'POST') {
      return new Response(JSON.stringify({ code: 'PL-7K4M-9X', expiresAt: Date.now() + 900_000 }), { status: 200 });
    }
    if (url.endsWith('/api/auth/link') && method === 'POST') {
      return new Response(
        JSON.stringify({ userId: 'u-1', token: 'b'.repeat(64), displayName: 'Patrick', linkedDevices: 2 }),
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

  // 1. Dead server: submitRun & fetchBoardSnapshot must NEVER throw, must trip circuit breaker & queue to outbox!
  const deadSubmit = await provider.submitRun(params, 14_000);
  assert.equal(deadSubmit, null);
  const stAfterDead = provider.getConnectionState();
  assert.equal(stAfterDead.status, 'degraded');
  assert.equal(stAfterDead.pendingOutbox, 1);

  const callsBeforeBreaker = fetchCalls;
  const deadBoard = await provider.fetchBoardSnapshot(params);
  assert.equal(deadBoard.source, 'offline');
  assert.equal(fetchCalls, callsBeforeBreaker, 'circuit breaker must prevent hammering a dead server');

  // 2. Server recovers: resetCircuitBreaker + flushOutbox syncs queued score & populates Level Select rank cache!
  serverAlive = true;
  provider.resetCircuitBreaker();
  const flushed = await provider.flushOutbox();
  assert.equal(flushed, 1);
  assert.equal(provider.getConnectionState().pendingOutbox, 0);
  assert.equal(provider.getConnectionState().status, 'online');

  const cachedRank = provider.getUserRankSummary(params);
  assert.ok(cachedRank && cachedRank.rank === 2 && cachedRank.tier === 'gold');

  // 3. Cross-device 8-char Sync Code generation & device linking
  const codeRes = await provider.generateSyncCode();
  assert.equal(codeRes?.code, 'PL-7K4M-9X');
  const linkRes = await provider.linkWithSyncCode('PL-7K4M-9X', [{ boardKey: 'curated:0', score: 15200, stars: 3, maxStreak: 12 }]);
  assert.equal(linkRes.ok, true);
  assert.equal(linkRes.linkedDevices, 2);
});

test('Cloudflare D1 SQL seed files cover all 220 curated level bounds and realistic local mock scores', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const boundsSql = fs.readFileSync(path.join(root, 'workers/leaderboard/seed-bounds.sql'), 'utf8');
  const mockSql = fs.readFileSync(path.join(root, 'workers/leaderboard/seed-mock.sql'), 'utf8');

  const boundRows = boundsSql.match(/^INSERT OR REPLACE INTO level_bounds /gm) ?? [];
  assert.equal(boundRows.length, 220, 'seed-bounds.sql must contain exact bounds for all 220 curated levels');

  const mockUserRows = mockSql.match(/^INSERT OR REPLACE INTO users /gm) ?? [];
  const mockScoreRows = mockSql.match(/^INSERT OR REPLACE INTO scores /gm) ?? [];
  assert.ok(mockUserRows.length >= 24, 'seed-mock.sql should seed a rich roster of mock users');
  assert.ok(mockScoreRows.length >= 1000, 'seed-mock.sql should seed realistic scores across sample campaign levels');
});


