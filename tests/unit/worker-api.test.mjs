import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import worker from '../../workers/leaderboard/src/index.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATION_0001 = fs.readFileSync(
  path.join(ROOT, 'workers/leaderboard/migrations/0001_initial.sql'),
  'utf8',
);
const MIGRATION_0002 = fs.readFileSync(
  path.join(ROOT, 'workers/leaderboard/migrations/0002_feedback.sql'),
  'utf8',
);
const MIGRATION_0003 = fs.readFileSync(
  path.join(ROOT, 'workers/leaderboard/migrations/0003_cosmetics.sql'),
  'utf8',
);
const MIGRATION_0004 = fs.readFileSync(
  path.join(ROOT, 'workers/leaderboard/migrations/0004_v4_scoring_reset.sql'),
  'utf8',
);
const MIGRATION_0005 = fs.readFileSync(
  path.join(ROOT, 'workers/leaderboard/migrations/0005_client_errors.sql'),
  'utf8',
);
const SEED_BOUNDS = fs.readFileSync(path.join(ROOT, 'workers/leaderboard/seed-bounds.sql'), 'utf8');

/** Minimal Cloudflare D1 adapter backed by Node 22 built-in SQLite for real SQL integration testing. */
function createSqliteD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(MIGRATION_0001);
  db.exec(MIGRATION_0002);
  db.exec(MIGRATION_0003);
  db.exec(MIGRATION_0004);
  db.exec(MIGRATION_0005);
  db.exec(SEED_BOUNDS);

  const makeStmt = (sql, params = []) => ({
    sql,
    params,
    bind(...args) {
      return makeStmt(sql, args);
    },
    async first() {
      const row = db.prepare(sql).get(...params);
      return row ?? null;
    },
    async all() {
      const results = db.prepare(sql).all(...params);
      return { results };
    },
    async run() {
      const res = db.prepare(sql).run(...params);
      return { success: true, meta: { changes: res.changes } };
    },
  });

  const d1 = {
    prepare(sql) {
      return makeStmt(sql);
    },
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) {
          out.push(await s.run());
        }
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, d1 };
}

/** v4.0.0+ clients announce themselves on every request; pass clientVersion: null to simulate a stale PWA. */
async function reqJson(env, method, pathStr, { token, body, headers: extraHeaders, clientVersion = '4.0.0' } = {}) {
  const headers = { Origin: 'https://pearl-loom.neuenfeldt.dev', ...extraHeaders };
  if (clientVersion !== null && !('X-Client-Version' in headers)) {
    headers['X-Client-Version'] = clientVersion;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const req = new Request(`https://lb.example.test${pathStr}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const res = await worker.fetch(req, env);
  const data = await res.json();
  return { status: res.status, headers: res.headers, data };
}

test('Cloudflare Worker API executes end-to-end against real SQLite D1: health, auth, anti-cheat bounds, rate limit, rankings & Sync Code linking', async () => {
  const { db, d1 } = createSqliteD1();
  const env = {
    DB: d1,
    ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev,http://localhost:5173',
  };

  // 1. Deep /api/health probe verifies D1 + all 244 level bounds + X-API-Version + CORS
  const health = await reqJson(env, 'GET', '/api/health', {
    headers: { Origin: 'https://pearl-loom.neuenfeldt.dev' },
  });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('Access-Control-Allow-Origin'), 'https://pearl-loom.neuenfeldt.dev');
  assert.equal(health.headers.get('X-API-Version'), '2');
  assert.equal(health.data.ok, true);
  assert.equal(health.data.db, 'ok');
  assert.equal(health.data.apiVersion, 2);
  assert.equal(health.data.minClientVersion, '4.0.0');
  assert.equal(health.data.boundsCount, 244);

  // Disallowed legacy GitHub Pages origin falls back to primary custom domain (never echoed)
  const disallowedHealth = await reqJson(env, 'GET', '/api/health', {
    headers: { Origin: 'https://patrickdomnick.github.io' },
  });
  assert.equal(disallowedHealth.status, 200);
  assert.equal(disallowedHealth.headers.get('Access-Control-Allow-Origin'), 'https://pearl-loom.neuenfeldt.dev');

  // 2. Anonymous auth registers user and stores ONLY SHA-256 hash of token (never plaintext!)
  const authA = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'Patrick', avatarColor: '#e8245a', platform: 'ios-pwa' },
  });
  assert.equal(authA.status, 201);
  assert.ok(authA.data.token.length === 64);
  const storedTokenRow = db.prepare(`SELECT token_hash FROM device_tokens WHERE user_id = ?1`).get(authA.data.userId);
  assert.ok(storedTokenRow && storedTokenRow.token_hash !== authA.data.token, 'plaintext token must NEVER be stored in D1');

  const authB = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'Aurelia', avatarColor: '#1fd1eb', platform: 'desktop-pwa' },
  });
  assert.equal(authB.status, 201);

  // 3. Anti-cheat Tier 1 guard rejects tampered score > max_score and implausible speed
  const cheatScore = await reqJson(env, 'POST', '/api/scores', {
    token: authA.data.token,
    body: { boardKey: 'curated:0', score: 999_999, stars: 3, maxStreak: 12, cleanPct: 100, durationMs: 25_000 },
  });
  assert.equal(cheatScore.status, 400);
  assert.equal(cheatScore.data.error, 'score_out_of_bounds');

  const tooFast = await reqJson(env, 'POST', '/api/scores', {
    token: authA.data.token,
    body: { boardKey: 'curated:0', score: 12_000, stars: 3, maxStreak: 12, cleanPct: 100, durationMs: 400 },
  });
  assert.equal(tooFast.status, 400);
  assert.equal(tooFast.data.error, 'implausible_duration');

  // 4. Valid submissions, rate limit enforcement, and monotonic PB preservation
  const subA = await reqJson(env, 'POST', '/api/scores', {
    token: authA.data.token,
    body: { boardKey: 'curated:0', score: 13_400, stars: 3, maxStreak: 12, cleanPct: 96, durationMs: 18_000 },
  });
  assert.equal(subA.status, 200);
  assert.equal(subA.data.userEntry.rank, 1);
  assert.equal(subA.data.totalPlayers, 1);

  // Immediate rapid resubmit triggers 429 rate_limited
  const spam = await reqJson(env, 'POST', '/api/scores', {
    token: authA.data.token,
    body: { boardKey: 'curated:0', score: 14_000, stars: 3, maxStreak: 12, cleanPct: 100, durationMs: 18_000 },
  });
  assert.equal(spam.status, 429);
  assert.equal(spam.data.error, 'rate_limited');

  // Advance last_submit_ms in SQLite to simulate 5s elapsed, then submit LOWER score -> PB must NOT downgrade!
  db.prepare(`UPDATE users SET last_submit_ms = 0 WHERE user_id = ?1`).run(authA.data.userId);
  const lowerResub = await reqJson(env, 'POST', '/api/scores', {
    token: authA.data.token,
    body: { boardKey: 'curated:0', score: 9_100, stars: 1, maxStreak: 5, cleanPct: 70, durationMs: 18_000 },
  });
  assert.equal(lowerResub.status, 200);
  assert.equal(lowerResub.data.userEntry.score, 13_400, 'monotonic PB upsert must never downgrade a player PB');

  // Player B beats Player A -> Player B takes #1 and sees Player A as rivalBelow
  const subB = await reqJson(env, 'POST', '/api/scores', {
    token: authB.data.token,
    body: { boardKey: 'curated:0', score: 14_200, stars: 3, maxStreak: 14, cleanPct: 100, durationMs: 19_000 },
  });
  assert.equal(subB.status, 200);
  assert.equal(subB.data.userEntry.rank, 1);
  assert.equal(subB.data.rivalBelow.playerName, 'Patrick');
  assert.equal(subB.data.totalPlayers, 2);

  // 5. Batch /api/me/ranks returns Player A as #2 of 2 cleanly in 1 query
  const ranksA = await reqJson(env, 'GET', '/api/me/ranks', { token: authA.data.token });
  assert.equal(ranksA.status, 200);
  assert.equal(ranksA.data.summaries['curated:0'].rank, 2);
  assert.equal(ranksA.data.summaries['curated:0'].totalPlayers, 2);

  // 6. Display name sanitization via PATCH /api/me/profile reflects immediately on board queries
  const patchName = await reqJson(env, 'PATCH', '/api/me/profile', {
    token: authA.data.token,
    body: { displayName: '  <b>Pat_iPhone</b>  ' },
  });
  assert.equal(patchName.status, 200);
  assert.equal(patchName.data.displayName, 'b Pat_iPhone /b');

  // 7. Safari-native 8-char Sync Code linking merges higher local PBs and rejects single-use replay!
  const codeRes = await reqJson(env, 'POST', '/api/auth/sync-code', { token: authA.data.token });
  assert.equal(codeRes.status, 200);
  assert.match(codeRes.data.code, /^PL-[A-Z2-9]{4}-[A-Z2-9]{2}$/);

  const linkRes = await reqJson(env, 'POST', '/api/auth/link', {
    body: {
      code: codeRes.data.code,
      platform: 'desktop-pwa',
      localScores: [{ boardKey: 'curated:0', score: 14_500, stars: 3, maxStreak: 14, cleanPct: 100 }],
    },
  });
  assert.equal(linkRes.status, 200);
  assert.equal(linkRes.data.userId, authA.data.userId);
  assert.equal(linkRes.data.linkedDevices, 2);

  // Linked device's higher local PB (14,500) merged and took #1 on curated:0!
  const boardAfterLink = await reqJson(env, 'GET', '/api/boards/curated:0', { token: linkRes.data.token });
  assert.equal(boardAfterLink.status, 200);
  assert.equal(boardAfterLink.data.userEntry.rank, 1);
  assert.equal(boardAfterLink.data.userEntry.score, 14_500);

  // Reusing the same single-use Sync Code must fail with 400!
  const replayLink = await reqJson(env, 'POST', '/api/auth/link', {
    body: { code: codeRes.data.code, platform: 'android-pwa' },
  });
  assert.equal(replayLink.status, 400);
  assert.equal(replayLink.data.error, 'code_invalid_or_expired');

  // 8. 8x8 Hardcore 64-pearl level (curated:54) with high 3-star score & 60x streak must be ACCEPTED by exact stitch bounds!
  db.prepare(`UPDATE users SET last_submit_ms = 0 WHERE user_id = ?1`).run(authA.data.userId);
  const hardcoreSub = await reqJson(env, 'POST', '/api/scores', {
    token: authA.data.token,
    body: { boardKey: 'curated:54', score: 84_500, stars: 3, maxStreak: 60, cleanPct: 98, durationMs: 32_000 },
  });
  assert.equal(hardcoreSub.status, 200);
  assert.equal(hardcoreSub.data.userEntry.score, 84_500);

  db.close();
});

test('Cloudflare Worker bi-directional sync (POST /api/me/sync & /api/auth/link): Highest Score Wins, Always Add Unplayed Levels & >100 chunked scores', async () => {
  const { db, d1 } = createSqliteD1();
  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };

  // Device A registers & syncs Levels 0, 1, 2 (Level 1 = 21,000, 2 stars)
  const devA = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'Patrick', platform: 'ios-pwa' },
  });
  assert.equal(devA.status, 201);

  const syncA1 = await reqJson(env, 'POST', '/api/me/sync', {
    token: devA.data.token,
    body: {
      displayName: 'Patrick',
      scores: [
        { boardKey: 'curated:0', score: 16_000, stars: 3, maxStreak: 14 },
        { boardKey: 'curated:1', score: 21_000, stars: 2, maxStreak: 11 },
        { boardKey: 'curated:2', score: 22_000, stars: 3, maxStreak: 18 },
      ],
    },
  });
  assert.equal(syncA1.status, 200);
  assert.equal(syncA1.data.mergedCount, 3);
  assert.equal(syncA1.data.scores.length, 3);

  // Device A generates Sync Code; Device B has Levels 1 (higher: 24,500!), 3, 4 + Daily + 100 more levels (>60 cap!)
  const codeRes = await reqJson(env, 'POST', '/api/auth/sync-code', { token: devA.data.token });
  assert.equal(codeRes.status, 200);

  const devBScores = [
    { boardKey: 'curated:0', score: 12_000, stars: 1, maxStreak: 6 }, // LOWER than Device A -> Device A's 16,000 MUST win!
    { boardKey: 'curated:1', score: 24_500, stars: 3, maxStreak: 15 }, // HIGHER than Device A -> Device B's 24,500 MUST win!
    { boardKey: 'curated:3', score: 26_000, stars: 3, maxStreak: 20 },
    { boardKey: 'curated:4', score: 27_500, stars: 3, maxStreak: 21 },
    { boardKey: 'daily:20261201', score: 34_000, stars: 3, maxStreak: 24 },
  ];
  for (let id = 10; id < 110; id++) {
    devBScores.push({ boardKey: `curated:${id}`, score: 15_000 + id * 10, stars: 3, maxStreak: 10 });
  }

  const linkB = await reqJson(env, 'POST', '/api/auth/link', {
    body: {
      code: codeRes.data.code,
      platform: 'desktop-pwa',
      localScores: devBScores,
    },
  });
  assert.equal(linkB.status, 200);
  assert.equal(linkB.data.linkedDevices, 2);
  // Total merged boards = curated:0,1,2,3,4 (5) + daily:20261201 (1) + curated:10..109 (100) = 106!
  assert.equal(linkB.data.scores.length, 106, 'all >100 levels from both devices must merge without 60-score truncation');

  const byKeyB = new Map(linkB.data.scores.map((s) => [s.boardKey, s]));
  assert.equal(byKeyB.get('curated:0').score, 16_000, 'Highest Score Wins: Device A 16,000 beats Device B 12,000');
  assert.equal(byKeyB.get('curated:0').stars, 3);
  assert.equal(byKeyB.get('curated:1').score, 24_500, 'Highest Score Wins: Device B 24,500 beats Device A 21,000');
  assert.equal(byKeyB.get('curated:1').stars, 3);
  assert.equal(byKeyB.get('curated:2').score, 22_000, 'Device B pulled unplayed curated:2 from Device A');
  assert.equal(byKeyB.get('curated:3').score, 26_000);
  assert.equal(byKeyB.get('curated:109').score, 16_090);
  assert.equal(byKeyB.get('daily:20261201').score, 34_000);

  // Device A syncs again with curated:70 (35,543 from Issue #1!) + 1 tampered score -> valid scores merge & rejectedCount === 1
  const syncA2 = await reqJson(env, 'POST', '/api/me/sync', {
    token: devA.data.token,
    body: {
      scores: [
        { boardKey: 'curated:0', score: 16_000, stars: 3, maxStreak: 14 },
        { boardKey: 'curated:1', score: 21_000, stars: 2, maxStreak: 11 },
        { boardKey: 'curated:70', score: 35_543, stars: 3, maxStreak: 22 },
        { boardKey: 'curated:0', score: 999_999, stars: 3, maxStreak: 12 }, // Tampered -> rejectedCount: 1
      ],
    },
  });
  assert.equal(syncA2.status, 200);
  assert.equal(syncA2.data.rejectedCount, 1, 'tampered score in sync batch must be counted in rejectedCount');
  assert.equal(syncA2.data.scores.length, 106);
  const byKeyA = new Map(syncA2.data.scores.map((s) => [s.boardKey, s]));
  assert.equal(byKeyA.get('curated:1').score, 24_500);
  assert.equal(byKeyA.get('curated:4').score, 27_500);
  assert.equal(byKeyA.get('curated:70').score, 35_543, 'Issue #1 live Warp Vortex 35,543 score must sync cleanly');
  assert.equal(byKeyA.get('daily:20261201').score, 34_000);

  db.close();
});

test('Cloudflare Worker emits X-Server-Time and validates future-proof yearly seasonal event keys via template bounds', async () => {
  const { db, d1 } = createSqliteD1();
  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };

  // 1. /api/health returns serverTimeMs, 244 bounds rows (220 curated + 24 seasonal), and X-Server-Time header
  const healthReq = new Request('https://lb.example.test/api/health', {
    method: 'GET',
    headers: { Origin: 'https://pearl-loom.neuenfeldt.dev' },
  });
  const healthRes = await worker.fetch(healthReq, env);
  assert.equal(healthRes.status, 200);
  const serverTimeHeader = Number(healthRes.headers.get('X-Server-Time'));
  assert.ok(Number.isFinite(serverTimeHeader) && serverTimeHeader > 1_700_000_000_000);
  assert.match(healthRes.headers.get('Access-Control-Expose-Headers') ?? '', /X-Server-Time/);
  const healthData = await healthRes.json();
  assert.equal(healthData.boundsCount, 244);
  assert.ok(Number.isFinite(healthData.serverTimeMs));

  // 2. Register user & submit score on event:christmas-2026:1 (resolved via template bound event:christmas:1)
  const auth = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'SantaLoom', platform: 'ios-pwa' },
  });
  assert.equal(auth.status, 201);

  const sub2026 = await reqJson(env, 'POST', '/api/scores', {
    token: auth.data.token,
    body: { boardKey: 'event:christmas-2026:1', score: 15_400, stars: 3, maxStreak: 14, cleanPct: 100, durationMs: 12_000 },
  });
  assert.equal(sub2026.status, 200);
  assert.equal(sub2026.data.userEntry.rank, 1);
  assert.equal(sub2026.data.userEntry.score, 15_400);

  // 3. Any other edition (2025 Day 24 8x8 finale) validates cleanly against the template with ZERO new SQL rows!
  db.prepare(`UPDATE users SET last_submit_ms = 0 WHERE user_id = ?1`).run(auth.data.userId);
  const sub2025 = await reqJson(env, 'POST', '/api/scores', {
    token: auth.data.token,
    body: { boardKey: 'event:christmas-2025:24', score: 82_000, stars: 3, maxStreak: 58, cleanPct: 97, durationMs: 36_000 },
  });
  assert.equal(sub2025.status, 200);
  assert.equal(sub2025.data.userEntry.score, 82_000);

  // 3b. Doors and dailies that haven't opened anywhere on Earth yet are refused (tampered client clocks)
  db.prepare(`UPDATE users SET last_submit_ms = 0 WHERE user_id = ?1`).run(auth.data.userId);
  const futureDoor = await reqJson(env, 'POST', '/api/scores', {
    token: auth.data.token,
    body: { boardKey: 'event:christmas-2099:24', score: 82_000, stars: 3, maxStreak: 58, cleanPct: 97, durationMs: 36_000 },
  });
  assert.equal(futureDoor.status, 400);
  assert.equal(futureDoor.data.error, 'board_not_open_yet');
  db.prepare(`UPDATE users SET last_submit_ms = 0 WHERE user_id = ?1`).run(auth.data.userId);
  const futureDaily = await reqJson(env, 'POST', '/api/scores', {
    token: auth.data.token,
    body: { boardKey: 'daily:20991231', score: 10_000, stars: 2, maxStreak: 10, cleanPct: 90, durationMs: 20_000 },
  });
  assert.equal(futureDaily.status, 400);
  assert.equal(futureDaily.data.error, 'board_not_open_yet');

  // 4. Tampered impossible score on event:christmas-2026:1 is rejected using exact template ceiling!
  db.prepare(`UPDATE users SET last_submit_ms = 0 WHERE user_id = ?1`).run(auth.data.userId);
  const tampered = await reqJson(env, 'POST', '/api/scores', {
    token: auth.data.token,
    body: { boardKey: 'event:christmas-2026:1', score: 999_999, stars: 3, maxStreak: 14, cleanPct: 100, durationMs: 12_000 },
  });
  assert.equal(tampered.status, 400);
  assert.equal(tampered.data.error, 'score_out_of_bounds');

  // 5. Bulk /api/me/sync merges seasonal event scores cleanly via template bounds
  const syncRes = await reqJson(env, 'POST', '/api/me/sync', {
    token: auth.data.token,
    body: {
      scores: [
        { boardKey: 'event:christmas-2026:2', score: 19_200, stars: 3, maxStreak: 16 },
        { boardKey: 'event:christmas-2026:1', score: 17_800, stars: 3, maxStreak: 14 },
        { boardKey: 'daily:20991231', score: 10_000, stars: 2, maxStreak: 10 },
      ],
    },
  });
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.data.rejectedCount, 1, 'the not-yet-open daily is skipped, the rest merges');
  const byKey = new Map(syncRes.data.scores.map((s) => [s.boardKey, s]));
  assert.equal(byKey.get('event:christmas-2026:1').score, 17_800);
  assert.equal(byKey.get('event:christmas-2026:2').score, 19_200);
  assert.equal(byKey.get('event:christmas-2025:24').score, 82_000);
  assert.equal(byKey.has('daily:20991231'), false);

  db.close();
});

test('5 renamed AI leaderboard players seed all 220 campaign + 24 Winter Advent boards with score-based star tiers, a rock-bottom #5 and board star thresholds', async () => {
  const aiSeedPath = path.join(ROOT, 'workers/leaderboard/seed-ai-players.sql');
  const aiSeedSql = fs.readFileSync(aiSeedPath, 'utf8');
  const { db, d1 } = createSqliteD1();
  db.exec(aiSeedSql);

  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };

  const userCnt = db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE user_id LIKE 'ai-player-%'`).get().cnt;
  const scoreCnt = db.prepare(`SELECT COUNT(*) AS cnt FROM scores WHERE user_id LIKE 'ai-player-%'`).get().cnt;
  assert.equal(userCnt, 5);
  assert.equal(scoreCnt, 5 * 244);
  // The retired v3.x roster must never linger after a re-seed
  assert.equal(db.prepare(`SELECT COUNT(*) AS cnt FROM users WHERE user_id IN ('ai-player-06','ai-player-07','ai-player-08','ai-player-09','ai-player-10')`).get().cnt, 0);

  // Every board: Linnea M. holds the only 3★ slot, Henrik_K / Yumi.S / Mateo_R are tiered 2★, Pippin is strictly #5
  const names = db.prepare(`SELECT user_id, display_name FROM users WHERE user_id LIKE 'ai-player-%' ORDER BY user_id`).all();
  assert.deepEqual(
    names.map((r) => r.display_name),
    ['Linnea M.', 'Henrik_K', 'Yumi.S', 'Mateo_R', 'Pippin'],
  );
  const tierRows = db
    .prepare(
      `SELECT s.user_id, s.stars, COUNT(*) AS cnt, MIN(s.score) AS minScore, MAX(s.score) AS maxScore
       FROM scores s WHERE s.user_id LIKE 'ai-player-%' GROUP BY s.user_id, s.stars ORDER BY s.user_id, s.stars`,
    )
    .all();
  const tiersByUser = new Map();
  for (const r of tierRows) {
    if (!tiersByUser.has(r.user_id)) tiersByUser.set(r.user_id, []);
    tiersByUser.get(r.user_id).push(`${r.stars}★x${r.cnt}`);
  }
  assert.deepEqual(tiersByUser.get('ai-player-01'), ['3★x244'], 'Linnea M. must always be 3★');
  for (const uid of ['ai-player-02', 'ai-player-03', 'ai-player-04']) {
    assert.deepEqual(tiersByUser.get(uid), ['2★x244'], `${uid} must always be 2★`);
  }
  const pippinTiers = tiersByUser.get('ai-player-05');
  assert.ok(pippinTiers && !pippinTiers.some((t) => t.startsWith('3★')), 'Pippin must never reach 3★');
  const pippinOneStar = pippinTiers?.find((t) => t.startsWith('1★')) ?? '1★x0';
  assert.ok(Number(pippinOneStar.split('x')[1]) >= 240, `Pippin should be 1★ on nearly every board (got ${pippinTiers})`);

  // Sample Campaign & Winter Advent boards return all 5 AI players with Pippin at #5 + exact star thresholds
  const bounds = db.prepare(`SELECT board_key, star2_threshold, star3_threshold FROM level_bounds`).all();
  const boundsByKey = new Map(bounds.map((r) => [r.board_key, r]));
  for (const key of ['curated:0', 'curated:54', 'curated:219', 'event:christmas-2026:1', 'event:christmas-2026:24']) {
    const res = await reqJson(env, 'GET', `/api/boards/${encodeURIComponent(key)}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.totalPlayers, 5, `${key} should have 5 AI players`);
    assert.equal(res.data.podium.length, 3);
    assert.equal(res.data.topEntries.length, 5);
    assert.equal(res.data.topEntries[0].playerName, 'Linnea M.', `${key} #1 must be Linnea M.`);
    assert.equal(res.data.topEntries[0].stars, 3);
    assert.equal(res.data.topEntries[4].playerName, 'Pippin', `${key} #5 must be Pippin`);
    assert.ok(res.data.topEntries[0].score > res.data.topEntries[4].score);
    const row = boundsByKey.get(key) ?? boundsByKey.get(key.replace(/^event:([a-z0-9_]+)-20\d{2}:/, 'event:$1:'));
    assert.equal(res.data.star2Threshold, row.star2_threshold, `${key} star2Threshold`);
    assert.equal(res.data.star3Threshold, row.star3_threshold, `${key} star3Threshold`);
  }

  // Daily boards have no seeded bounds row -> thresholds are 0 so clients derive them from their own sim
  const daily = await reqJson(env, 'GET', '/api/boards/daily%3A20261201');
  assert.equal(daily.status, 200);
  assert.equal(daily.data.star2Threshold, 0);
  assert.equal(daily.data.star3Threshold, 0);

  // Register a real human user, claim #1 on curated:0 & event:christmas-2026:1, then re-run seed-ai-players.sql
  const human = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'Patrick', platform: 'ios-pwa' },
  });
  assert.equal(human.status, 201);

  const subCampaign = await reqJson(env, 'POST', '/api/scores', {
    token: human.data.token,
    body: { boardKey: 'curated:0', score: 18_500, stars: 3, maxStreak: 14, cleanPct: 100, durationMs: 14_000 },
  });
  assert.equal(subCampaign.status, 200);
  assert.equal(subCampaign.data.userEntry.rank, 1);
  assert.equal(subCampaign.data.totalPlayers, 6);

  db.prepare(`UPDATE users SET last_submit_ms = 0 WHERE user_id = ?1`).run(human.data.userId);
  const subAdvent = await reqJson(env, 'POST', '/api/scores', {
    token: human.data.token,
    body: { boardKey: 'event:christmas-2026:1', score: 18_200, stars: 3, maxStreak: 14, cleanPct: 100, durationMs: 14_000 },
  });
  assert.equal(subAdvent.status, 200);
  assert.equal(subAdvent.data.userEntry.rank, 1);
  assert.equal(subAdvent.data.totalPlayers, 6);

  // Re-applying AI seed must be 100% idempotent and NEVER disturb real human records!
  db.exec(aiSeedSql);
  const afterReseed = await reqJson(env, 'GET', '/api/boards/curated:0', { token: human.data.token });
  assert.equal(afterReseed.status, 200);
  assert.equal(afterReseed.data.totalPlayers, 6);
  assert.equal(afterReseed.data.userEntry.rank, 1);
  assert.equal(afterReseed.data.userEntry.score, 18_500);

  db.close();
});

test('POST /api/feedback validates messages, hashes client identity, enforces 60s rate limit, and attaches authenticated player context', async () => {
  const { db, d1 } = createSqliteD1();
  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };

  // 1. Short message rejected with 400
  const tooShort = await reqJson(env, 'POST', '/api/feedback', {
    body: { category: 'bug', message: 'hi' },
  });
  assert.equal(tooShort.status, 400);
  assert.equal(tooShort.data.error, 'message_too_short');

  // 2. Anonymous submission stores pending row with hashed client_hash
  const anonRes = await reqJson(env, 'POST', '/api/feedback', {
    headers: { 'CF-Connecting-IP': '203.0.113.9', 'User-Agent': 'Mozilla/5.0 iPhone' },
    body: {
      category: 'bug',
      message: 'Pearl tray clipped slightly on landscape rotate.',
      appVersion: '3.8.0',
      screen: 'playing',
      levelKey: 'curated:12',
      platform: 'ios-pwa',
      diagnostics: { dpr: 3, viewport: '393x852' },
    },
  });
  assert.equal(anonRes.status, 201);
  assert.equal(anonRes.data.ok, true);
  assert.equal(anonRes.data.status, 'pending');
  assert.ok(anonRes.data.id);

  const storedAnon = db
    .prepare(`SELECT user_id, client_hash, category, status, level_key FROM feedback_reports WHERE id = ?1`)
    .get(anonRes.data.id);
  assert.equal(storedAnon.user_id, null);
  assert.equal(storedAnon.category, 'bug');
  assert.equal(storedAnon.status, 'pending');
  assert.equal(storedAnon.level_key, 'curated:12');
  assert.ok(!storedAnon.client_hash.includes('203.0.113.9'), 'raw IP must never be stored in D1');

  // 3. Immediate repeat from same client triggers 429 cooldown
  const spamRes = await reqJson(env, 'POST', '/api/feedback', {
    headers: { 'CF-Connecting-IP': '203.0.113.9' },
    body: { category: 'idea', message: 'Another rapid report within 60 seconds.' },
  });
  assert.equal(spamRes.status, 429);
  assert.equal(spamRes.data.error, 'rate_limited');

  // 4. Authenticated player attaches user_id and display_name
  const auth = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'Craptik', platform: 'ios-pwa' },
  });
  assert.equal(auth.status, 201);

  const authedRes = await reqJson(env, 'POST', '/api/feedback', {
    token: auth.data.token,
    body: { category: 'idea', message: 'Would love a Spring Blossom seasonal world!' },
  });
  assert.equal(authedRes.status, 201);
  const storedAuthed = db
    .prepare(`SELECT user_id, display_name, category FROM feedback_reports WHERE id = ?1`)
    .get(authedRes.data.id);
  assert.equal(storedAuthed.user_id, auth.data.userId);
  assert.equal(storedAuthed.display_name, 'Craptik');
  assert.equal(storedAuthed.category, 'idea');

  db.close();
});

test('POST /api/client-error dedupes by normalized fingerprint, validates kinds, caps new fingerprints per day & rate limits noisy clients', async () => {
  const { db, d1 } = createSqliteD1();
  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };
  const ipA = { 'CF-Connecting-IP': '198.51.100.21', 'User-Agent': 'Mozilla/5.0 iPhone' };

  const invalid = await reqJson(env, 'POST', '/api/client-error', {
    headers: ipA,
    body: { kind: 'worker', message: 'clients may not spoof worker errors' },
  });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.data.error, 'invalid_report');

  // Same bug from two releases: numbers, hashed bundle names and URLs differ but the fingerprint must not.
  const first = await reqJson(env, 'POST', '/api/client-error', {
    headers: ipA,
    body: {
      kind: 'error',
      message: 'TypeError: Cannot read properties of undefined (reading 12)',
      stack: 'TypeError: Cannot read properties of undefined (reading 12)\n    at drawTray (https://pearl-loom.neuenfeldt.dev/assets/index-AbC123xy.js:10:200)',
      appVersion: '4.0.1',
      platform: 'ios-pwa',
      screen: 'playing',
    },
  });
  assert.equal(first.status, 202);
  assert.equal(first.data.stored, true);

  const repeat = await reqJson(env, 'POST', '/api/client-error', {
    headers: { 'CF-Connecting-IP': '198.51.100.22' },
    body: {
      kind: 'error',
      message: 'TypeError: Cannot read properties of undefined (reading 7)',
      stack: 'TypeError: Cannot read properties of undefined (reading 7)\n    drawTray@https://pearl-loom.neuenfeldt.dev/assets/index-Zz99Qq88.js:11:42',
      appVersion: '4.0.2',
    },
  });
  assert.equal(repeat.status, 202, 'WebKit-style frame of the same bug');

  const repeatV8 = await reqJson(env, 'POST', '/api/client-error', {
    headers: { 'CF-Connecting-IP': '198.51.100.23' },
    body: {
      kind: 'error',
      message: 'TypeError: Cannot read properties of undefined (reading 99)',
      stack: 'TypeError: x\n    at drawTray (https://pearl-loom.neuenfeldt.dev/assets/index-Qw12Er34.js:12:8)',
      appVersion: '4.0.3',
    },
  });
  assert.equal(repeatV8.status, 202);

  const row = db
    .prepare(`SELECT count, first_version, last_version, status, platform FROM client_errors WHERE platform = 'ios-pwa'`)
    .get();
  assert.equal(row.count, 3, 'Safari + Chrome repeats across releases increment one row');
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM client_errors').get().cnt, 1);
  assert.equal(row.first_version, '4.0.1');
  assert.equal(row.last_version, '4.0.3');
  assert.equal(row.status, 'pending');
  assert.ok(
    !db.prepare('SELECT user_agent FROM client_errors').all().some((r) => r.user_agent.includes('198.51.100')),
    'raw IP must never be stored',
  );

  // Per-client limiter: 20 reports per 10 minutes per isolate.
  const ipNoisy = { 'CF-Connecting-IP': '198.51.100.99' };
  let lastStatus = 0;
  for (let i = 0; i < 21; i++) {
    const res = await reqJson(env, 'POST', '/api/client-error', {
      headers: ipNoisy,
      body: { kind: 'rejection', message: 'loop rejection' },
    });
    lastStatus = res.status;
  }
  assert.equal(lastStatus, 429);

  // Daily cap on brand-new fingerprints protects the D1 write quota from fingerprint spam.
  const now = Date.now();
  const insert = db.prepare(
    `INSERT INTO client_errors (fingerprint, kind, message, count, first_seen, last_seen) VALUES (?1, 'error', 'spam', 1, ?2, ?2)`,
  );
  for (let i = 0; i < 50; i++) insert.run(`spam-${i}`, now);
  const capped = await reqJson(env, 'POST', '/api/client-error', {
    headers: { 'CF-Connecting-IP': '198.51.100.50' },
    body: { kind: 'boot', message: 'Brand new boot failure' },
  });
  assert.equal(capped.status, 202);
  assert.equal(capped.data.stored, false);

  db.close();
});

test('Worker 500s are recorded as kind=worker client_errors without masking the original response', async () => {
  const { db, d1 } = createSqliteD1();
  const brokenD1 = {
    ...d1,
    prepare(sql) {
      if (sql.includes('feedback_reports')) throw new Error('D1_ERROR: simulated outage 42');
      return d1.prepare(sql);
    },
  };
  const env = { DB: brokenD1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };
  const res = await reqJson(env, 'POST', '/api/feedback', {
    headers: { 'CF-Connecting-IP': '203.0.113.77' },
    body: { category: 'bug', message: 'This will hit the simulated outage.' },
  });
  assert.equal(res.status, 500);
  const row = db.prepare(`SELECT kind, message, platform FROM client_errors`).get();
  assert.equal(row.kind, 'worker');
  assert.equal(row.platform, 'worker');
  assert.match(row.message, /^POST \/api\/feedback: D1_ERROR: simulated outage 42$/);
  db.close();
});

test('Cloudflare Worker API persists cosmetics, enforces earned-star bounds, preserves avatar on score submit & keeps AI plain', async () => {
  const { db, d1 } = createSqliteD1();
  const env = {
    DB: d1,
    ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev',
  };

  // Seed a classic AI player using 0003 defaults
  db.prepare(
    `INSERT INTO users (user_id, display_name, avatar_color, last_submit_ms, created_at, updated_at)
     VALUES ('ai-player-01', 'Linnea M.', '#e8245a', 0, 1000, 1000)`,
  ).run();
  db.prepare(
    `INSERT INTO scores (board_key, user_id, score, stars, max_streak, clean_pct, updated_at)
     VALUES ('curated:0', 'ai-player-01', 12500, 3, 10, 92, 1000)`,
  ).run();

  // Register player with deterministic starter skin
  const auth = await reqJson(env, 'POST', '/api/auth/anon', {
    body: {
      displayName: 'VelvetPearl',
      avatarColor: '#14b56a',
      avatarSkin: 'skin-emerald',
      avatarFrame: 'frame-none',
      avatarEmblem: 'emblem-initials',
      platform: 'ios-pwa',
    },
  });
  assert.equal(auth.status, 201);
  assert.equal(auth.data.avatarSkin, 'skin-emerald');

  // Submit 3★ on curated:0 and curated:1 (earnedStars = 6★) via /api/me/sync along with offline purchases!
  const syncRes = await reqJson(env, 'POST', '/api/me/sync', {
    token: auth.data.token,
    body: {
      displayName: 'VelvetPearl',
      avatarSkin: 'skin-emerald',
      avatarFrame: 'frame-none',
      avatarEmblem: 'emblem-heart',
      // emblem-heart (3★) fits in 6★; skin-diamond (55★) must be rejected by server star-cap!
      ownedCosmetics: ['emblem-heart', 'skin-diamond'],
      scores: [
        { boardKey: 'curated:0', score: 13200, stars: 3, maxStreak: 10, cleanPct: 95 },
        { boardKey: 'curated:1', score: 13500, stars: 3, maxStreak: 10, cleanPct: 95 },
      ],
    },
  });
  assert.equal(syncRes.status, 200);
  assert.deepEqual(syncRes.data.ownedCosmetics, ['emblem-heart']);
  assert.equal(syncRes.data.avatarEmblem, 'emblem-heart');
  assert.equal(syncRes.data.avatarSkin, 'skin-emerald');

  // Attempt to equip unowned frame via PATCH /api/me/profile -> falls back to owned frame-none
  const patchBad = await reqJson(env, 'PATCH', '/api/me/profile', {
    token: auth.data.token,
    body: {
      avatarSkin: 'skin-ruby',
      avatarFrame: 'frame-sovereign',
      avatarEmblem: 'emblem-heart',
      ownedCosmetics: ['emblem-heart'],
    },
  });
  assert.equal(patchBad.status, 200);
  assert.equal(patchBad.data.avatarSkin, 'skin-ruby');
  assert.equal(patchBad.data.avatarColor, '#e8245a');
  assert.equal(patchBad.data.avatarFrame, 'frame-none');
  assert.equal(patchBad.data.avatarEmblem, 'emblem-heart');

  // Submitting a score without cosmetic fields NEVER overwrites the player's equipped avatar!
  const scoreRes = await reqJson(env, 'POST', '/api/scores', {
    token: auth.data.token,
    body: {
      boardKey: 'curated:0',
      score: 13900,
      stars: 3,
      maxStreak: 11,
      cleanPct: 98,
      durationMs: 16_000,
    },
  });
  assert.equal(scoreRes.status, 200);
  assert.equal(scoreRes.data.userEntry.avatarSkin, 'skin-ruby');
  assert.equal(scoreRes.data.userEntry.avatarEmblem, 'emblem-heart');

  // AI player stays on classic plain pearl
  const aiEntry = scoreRes.data.topEntries.find((e) => e.playerName === 'Linnea M.');
  assert.ok(aiEntry);
  assert.equal(aiEntry.avatarSkin, '');
  assert.equal(aiEntry.avatarFrame, 'frame-none');
  assert.equal(aiEntry.avatarEmblem, 'emblem-initials');

  // Sync code link merges cosmetics onto new device
  const codeRes = await reqJson(env, 'POST', '/api/auth/sync-code', { token: auth.data.token });
  assert.equal(codeRes.status, 200);
  const linkRes = await reqJson(env, 'POST', '/api/auth/link', {
    body: { code: codeRes.data.code, platform: 'desktop-pwa', localScores: [] },
  });
  assert.equal(linkRes.status, 200);
  assert.deepEqual(linkRes.data.ownedCosmetics, ['emblem-heart']);
  assert.equal(linkRes.data.avatarSkin, 'skin-ruby');
  assert.equal(linkRes.data.avatarEmblem, 'emblem-heart');

  db.close();
});





test('v4.0.0 write gate: stale or missing X-Client-Version gets 426 client_upgrade_required on every score/sync write route', async () => {
  const { db, d1 } = createSqliteD1();
  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };

  const auth = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'Stale', platform: 'ios-pwa' },
    clientVersion: null,
  });
  assert.equal(auth.status, 201, 'anonymous registration stays open to old clients');
  const token = auth.data.token;

  // Missing header, pre-4.0 versions and garbage values are all rejected before any write happens
  for (const clientVersion of [null, '3.10.0', '3.99.99', 'not-a-version']) {
    const score = await reqJson(env, 'POST', '/api/scores', {
      token,
      clientVersion,
      body: { boardKey: 'curated:0', score: 9_000, stars: 2, maxStreak: 8, cleanPct: 90, durationMs: 14_000 },
    });
    assert.equal(score.status, 426, `/api/scores with X-Client-Version ${clientVersion}`);
    assert.equal(score.data.error, 'client_upgrade_required');
    assert.equal(score.data.minVersion, '4.0.0');

    const sync = await reqJson(env, 'POST', '/api/me/sync', {
      token,
      clientVersion,
      body: { scores: [{ boardKey: 'curated:0', score: 9_000, stars: 2, maxStreak: 8 }] },
    });
    assert.equal(sync.status, 426, `/api/me/sync with X-Client-Version ${clientVersion}`);
    assert.equal(sync.data.error, 'client_upgrade_required');

    const link = await reqJson(env, 'POST', '/api/auth/link', {
      clientVersion,
      body: { code: 'PL-7K4M-9X', localScores: [] },
    });
    assert.equal(link.status, 426, `/api/auth/link with X-Client-Version ${clientVersion}`);
    assert.equal(link.data.error, 'client_upgrade_required');
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM scores').get().cnt, 0, 'rejected writes must never persist');

  // Current clients pass the gate
  const ok = await reqJson(env, 'POST', '/api/scores', {
    token,
    clientVersion: '4.0.1',
    body: { boardKey: 'curated:0', score: 9_000, stars: 2, maxStreak: 8, cleanPct: 90, durationMs: 14_000 },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.userEntry.stars, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM scores').get().cnt, 1);

  db.close();
});

test('migration 0004 wipes every pre-v4.0.0 score, token, link code and user while preserving feedback_reports', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(MIGRATION_0001);
  db.exec(MIGRATION_0002);
  db.exec(MIGRATION_0003);
  db.prepare(
    `INSERT INTO users (user_id, display_name, avatar_color, last_submit_ms, created_at, updated_at)
     VALUES ('legacy-human', 'Patrick', '#f5b82e', 0, 1000, 1000)`,
  ).run();
  db.prepare(
    `INSERT INTO device_tokens (token_hash, user_id, platform, created_at, last_seen_at)
     VALUES ('abc', 'legacy-human', 'ios-pwa', 1000, 1000)`,
  ).run();
  db.prepare(
    `INSERT INTO link_codes (code_hash, user_id, expires_at, created_at) VALUES ('def', 'legacy-human', 9999, 1000)`,
  ).run();
  db.prepare(
    `INSERT INTO scores (board_key, user_id, score, stars, max_streak, clean_pct, updated_at)
     VALUES ('curated:0', 'legacy-human', 18500, 3, 14, 100, 1000)`,
  ).run();
  db.prepare(
    `INSERT INTO feedback_reports (id, client_hash, category, message, created_at)
     VALUES ('fb-1', 'hash', 'feedback', 'Love it', 1000)`,
  ).run();

  db.exec(MIGRATION_0004);

  for (const table of ['scores', 'link_codes', 'device_tokens', 'users']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get().cnt, 0, `${table} must be wiped`);
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM feedback_reports').get().cnt, 1, 'feedback is preserved');
  const cols = db.prepare('PRAGMA table_info(level_bounds)').all().map((c) => c.name);
  assert.ok(cols.includes('star2_threshold') && cols.includes('star3_threshold'), 'threshold columns added');
  // Fresh bounds (with star thresholds) are re-seeded right after the migration by the deploy workflow
  db.exec(SEED_BOUNDS);
  assert.equal(db.prepare('SELECT COUNT(*) AS cnt FROM level_bounds').get().cnt, 244);
  const curated0 = db.prepare(`SELECT star2_threshold, star3_threshold FROM level_bounds WHERE board_key = 'curated:0'`).get();
  assert.ok(curated0.star2_threshold > 0 && curated0.star3_threshold > curated0.star2_threshold);
  db.close();
});

test('POST /api/me/sync skips no-op writes: unchanged scores and profile cause zero D1 row updates', async () => {
  const { db, d1 } = createSqliteD1();
  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };
  db.exec(`
    CREATE TABLE write_log (tbl TEXT NOT NULL);
    CREATE TRIGGER log_scores_update AFTER UPDATE ON scores BEGIN INSERT INTO write_log VALUES ('scores'); END;
    CREATE TRIGGER log_users_update AFTER UPDATE ON users BEGIN INSERT INTO write_log VALUES ('users'); END;
  `);
  const countWrites = (tbl) => db.prepare('SELECT COUNT(*) AS n FROM write_log WHERE tbl = ?').get(tbl).n;

  const auth = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'QuietLoom', avatarColor: '#14b56a', platform: 'ios-pwa' },
  });
  assert.equal(auth.status, 201);

  const body = {
    displayName: 'QuietLoom',
    scores: [
      { boardKey: 'curated:0', score: 12000, stars: 2, maxStreak: 8, cleanPct: 90 },
      { boardKey: 'curated:1', score: 12100, stars: 2, maxStreak: 8, cleanPct: 90 },
    ],
  };
  const first = await reqJson(env, 'POST', '/api/me/sync', { token: auth.data.token, body });
  assert.equal(first.status, 200);

  const scoresBefore = countWrites('scores');
  const usersBefore = countWrites('users');
  const again = await reqJson(env, 'POST', '/api/me/sync', { token: auth.data.token, body });
  assert.equal(again.status, 200);
  assert.equal(countWrites('scores'), scoresBefore, 'identical scores must not rewrite rows');
  assert.equal(countWrites('users'), usersBefore, 'unchanged profile must not rewrite the users row');
  assert.equal(again.data.scores.length, 2);

  // A better score still lands (and only that row is written).
  const better = await reqJson(env, 'POST', '/api/me/sync', {
    token: auth.data.token,
    body: { ...body, scores: [{ boardKey: 'curated:0', score: 12500, stars: 2, maxStreak: 8, cleanPct: 90 }, body.scores[1]] },
  });
  assert.equal(better.status, 200);
  assert.equal(countWrites('scores'), scoresBefore + 1);
  const row = db.prepare(`SELECT score FROM scores WHERE board_key = 'curated:0' AND user_id = ?`).get(auth.data.userId);
  assert.equal(row.score, 12500);
});

test('GET /api/boards ranks a player outside the top 50 with correct neighbours above and below', async () => {
  const { db, d1 } = createSqliteD1();
  const env = { DB: d1, ALLOWED_ORIGINS: 'https://pearl-loom.neuenfeldt.dev' };

  const auth = await reqJson(env, 'POST', '/api/auth/anon', {
    body: { displayName: 'DeepRank', avatarColor: '#14b56a', platform: 'ios-pwa' },
  });
  assert.equal(auth.status, 201);

  // 60 rivals: scores 20000, 19900, ... so the player's 14150 lands at rank 60 (59 ahead, 1 behind).
  const insUser = db.prepare(
    `INSERT INTO users (user_id, display_name, avatar_color, last_submit_ms, created_at, updated_at) VALUES (?, ?, '#e8245a', 0, 1000, 1000)`,
  );
  const insScore = db.prepare(
    `INSERT INTO scores (board_key, user_id, score, stars, max_streak, clean_pct, updated_at) VALUES ('curated:0', ?, ?, 2, 8, 90, 1000)`,
  );
  for (let i = 0; i < 60; i++) {
    insUser.run(`rival-${i}`, `Rival ${i}`);
    insScore.run(`rival-${i}`, 20000 - i * 100);
  }
  const sync = await reqJson(env, 'POST', '/api/me/sync', {
    token: auth.data.token,
    body: { scores: [{ boardKey: 'curated:0', score: 14150, stars: 2, maxStreak: 8, cleanPct: 90 }] },
  });
  assert.equal(sync.status, 200);

  const board = await reqJson(env, 'GET', '/api/boards/curated:0', { token: auth.data.token });
  assert.equal(board.status, 200);
  assert.equal(board.data.totalPlayers, 61);
  assert.equal(board.data.topEntries.length, 50);
  assert.equal(board.data.userEntry.rank, 60);
  assert.equal(board.data.userEntry.score, 14150);
  assert.equal(board.data.rivalAbove.rank, 59);
  assert.equal(board.data.rivalAbove.score, 14200);
  assert.equal(board.data.rivalBelow.rank, 61);
  assert.equal(board.data.rivalBelow.score, 14100);
  assert.equal(board.data.nextRankGap, 50);
});
