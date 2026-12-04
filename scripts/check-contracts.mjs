#!/usr/bin/env node
/**
 * Fast fail-early contract & pitfall guard (< 100ms).
 * Catches ABI drift, WGSL reserved keywords, double-gamma regressions,
 * accidental visual spoilers, and broken relative PWA paths BEFORE build/E2E!
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// ---------------------------------------------------------------------------
// 1. Verify Go <-> TypeScript <-> WGSL SceneData Float Count ABI Parity
// ---------------------------------------------------------------------------
const goEngine = readText('sim/engine.go');
const goArtworks = readText('sim/artworks.go');
const goSolver = readText('sim/solver.go');
const tsMain = readText('src/main.ts');
const wgsl = readText('src/renderer/raytrace.wgsl');

function extractConst(src, name) {
  const m = src.match(new RegExp(`\\b${name}\\s*=\\s*(\\d+)`));
  return m ? Number(m[1]) : null;
}

const goHeader = extractConst(goEngine, 'SceneHeaderFloats');
const goNumColors = extractConst(goArtworks, 'NumColors');
const goMaxTiles = extractConst(goSolver, 'MaxGridTiles');
const goMaxHoop = extractConst(goEngine, 'MaxHoopPearls');
const goTrayCap = extractConst(goSolver, 'TrayCapacity');
const goMaxFlying = extractConst(goEngine, 'MaxFlying');

if ([goHeader, goNumColors, goMaxTiles, goMaxHoop, goTrayCap, goMaxFlying].some((v) => v === null)) {
  errors.push('ABI check failed: could not parse all Go scene layout constants from sim/.');
} else {
  const goCellLut = extractConst(goEngine, 'SceneCellLUTFloats') ?? 0;
  const goSceneFloats =
    goHeader + goNumColors * 4 + (goMaxTiles + goMaxHoop + goTrayCap + goMaxFlying) * 8 + goCellLut;

  const tsBufMatch = tsMain.match(/SCENE_BUFFER_BYTES\s*=\s*(\d+)\s*\*\s*4/);
  if (!tsBufMatch) {
    errors.push('ABI check failed: SCENE_BUFFER_BYTES not found in src/main.ts.');
  } else {
    const tsSceneFloats = Number(tsBufMatch[1]);
    if (tsSceneFloats !== goSceneFloats) {
      errors.push(
        `ABI mismatch: sim/engine.go packs ${goSceneFloats} floats, but src/main.ts allocates ${tsSceneFloats} floats.`,
      );
    }
  }

  const structMatch = wgsl.match(/struct\s+SceneData\s*\{([\s\S]*?)\};/);
  if (!structMatch) {
    errors.push('ABI check failed: struct SceneData not found in src/renderer/raytrace.wgsl.');
  } else {
    let wgslFloats = 0;
    const body = structMatch[1];
    for (const rawLine of body.split('\n')) {
      const line = rawLine.replace(/\/\/.*$/, '').trim();
      if (!line) continue;
      if (/:\s*vec4<f32>/.test(line)) {
        wgslFloats += 4;
      } else {
        const arrVec4 = line.match(/:\s*array<vec4<f32>,\s*(\d+)>/);
        const arrNode = line.match(/:\s*array<PearlNode,\s*(\d+)>/);
        if (arrVec4) wgslFloats += 4 * Number(arrVec4[1]);
        else if (arrNode) wgslFloats += 8 * Number(arrNode[1]);
      }
    }
    if (wgslFloats !== goSceneFloats) {
      errors.push(
        `ABI mismatch: sim/engine.go packs ${goSceneFloats} floats, but raytrace.wgsl SceneData sums to ${wgslFloats} floats.`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 2. WGSL Reserved Keywords & Shader Color-Space Pitfall Guard
// ---------------------------------------------------------------------------
const wgslNoComments = wgsl.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const reservedKeywords = [
  'meta',
  'ref',
  'self',
  'type',
  'using',
  'virtual',
  'yield',
  'abstract',
  'async',
  'await',
  'class',
  'final',
  'namespace',
  'null',
  'private',
  'protected',
  'public',
  'static',
  'super',
  'this',
];
for (const kw of reservedKeywords) {
  // Check field definitions ("kw:") or variable declarations ("let kw", "var kw")
  const re = new RegExp(`(?:\\b(?:let|var|fn)\\s+${kw}\\b|\\b${kw}\\s*:)`);
  if (re.test(wgslNoComments)) {
    errors.push(`WGSL reserved keyword "${kw}" used as identifier in src/renderer/raytrace.wgsl.`);
  }
}

// Guard against washed-out double-gamma regressions: toLinear must exist and be called!
if (!/fn\s+toLinear\s*\(/.test(wgslNoComments) || !/toLinear\s*\(/.test(wgslNoComments)) {
  errors.push('Color-space guard: src/renderer/raytrace.wgsl must convert sRGB colors via toLinear() before lighting.');
}

// ---------------------------------------------------------------------------
// 3. Zero-Spoiler Simulation Invariant Guard
// ---------------------------------------------------------------------------
// Ensure unblocked state (bit 2) is NEVER packed into GPU scene tile flags.
const goRenderSync = readText('sim/render_sync.go');
const tilePackStart = goRenderSync.indexOf('// --- Board Tiles');
if (tilePackStart < 0) {
  errors.push('Zero-spoiler guard failed: could not locate "// --- Board Tiles" in sim/render_sync.go.');
} else {
  const tilePackSection = goRenderSync.slice(tilePackStart);
  const hoopSectionIdx = tilePackSection.indexOf('// --- Embroidery Hoop');
  const tilePackOnly = hoopSectionIdx > 0 ? tilePackSection.slice(0, hoopSectionIdx) : tilePackSection;
  if (/flags\s*\|=\s*2\b/.test(tilePackOnly)) {
    errors.push('Zero-spoiler violation: sim/render_sync.go must NOT pack unblocked bit (flags |= 2) into GPU scene buffer.');
  }
}

// ---------------------------------------------------------------------------
// 4. Dead Legacy CSS Regression Guard
// ---------------------------------------------------------------------------
const styleCss = readText('src/style.css');
const forbiddenLegacySelectors = [
  '.menu-campaign-strip',
  '.menu-campaign-pill',
  '.theme-strip',
  '.theme-chip',
  '.settings-theme-grid',
  '.solar-chip',
  '.install-chip',
  '.gallery-item',
  '.gallery-special-row',
  '.start-theme-block',
];
for (const sel of forbiddenLegacySelectors) {
  if (styleCss.includes(sel)) {
    errors.push(`Dead CSS regression: legacy selector "${sel}" found in src/style.css.`);
  }
}

// ---------------------------------------------------------------------------
// 5. GitHub Pages Subpath Portability Guard (base: './' & relative assets)
// ---------------------------------------------------------------------------
const viteConfig = readText('vite.config.ts');
if (!/base:\s*['"]\.\/['"]/.test(viteConfig)) {
  errors.push("Subpath portability: vite.config.ts must keep base: './'.");
}

const indexHtml = readText('index.html');
for (const badAttr of ['href="/manifest.webmanifest"', 'href="/apple-touch-icon.png"', 'href="/game.wasm"', 'href="/icon.svg"']) {
  if (indexHtml.includes(badAttr)) {
    errors.push(`Subpath portability: index.html contains root-relative ${badAttr}; use ./ instead.`);
  }
}

const manifest = JSON.parse(readText('public/manifest.webmanifest'));
if (manifest.start_url !== './' || manifest.scope !== './') {
  errors.push('Subpath portability: manifest.webmanifest start_url and scope must be "./".');
}

const swJs = readText('public/sw.js');
if (!/CACHE_NAME\s*=\s*['"]pearl-loom-v\d+['"]/.test(swJs)) {
  errors.push('PWA guard: public/sw.js must define versioned CACHE_NAME (pearl-loom-vN).');
}

// ---------------------------------------------------------------------------
// 6. Curated Level Catalog Parity Guard (Go <-> levels.json <-> TS fallback)
// ---------------------------------------------------------------------------
const goChapters = extractConst(goArtworks, 'NumChapters');
const goLevelsPerChapter = extractConst(goArtworks, 'LevelsPerChapter');
const tsGallery = readText('src/gallery.ts');
const tsBridge = readText('src/wasmBridge.ts');
const tsCatVerMatch = tsGallery.match(/CURRENT_CATALOG_VERSION\s*=\s*(\d+)/);

if (goChapters === null || goLevelsPerChapter === null || !tsCatVerMatch) {
  errors.push('Catalog parity guard failed: could not parse NumChapters/LevelsPerChapter/CURRENT_CATALOG_VERSION.');
} else {
  const expectedTotal = goChapters * goLevelsPerChapter;
  const expectedVersion = Number(tsCatVerMatch[1]);
  const levelsJson = JSON.parse(readText('public/levels.json'));

  if (levelsJson.version !== expectedVersion) {
    errors.push(
      `Catalog parity: public/levels.json version (${levelsJson.version}) != CURRENT_CATALOG_VERSION (${expectedVersion}).`,
    );
  }
  if (!Array.isArray(levelsJson.chapters) || levelsJson.chapters.length !== goChapters) {
    errors.push(
      `Catalog parity: public/levels.json chapters (${levelsJson.chapters?.length}) != sim/artworks.go NumChapters (${goChapters}).`,
    );
  }
  if (!Array.isArray(levelsJson.levels) || levelsJson.levels.length !== expectedTotal) {
    errors.push(
      `Catalog parity: public/levels.json levels (${levelsJson.levels?.length}) != Go total (${expectedTotal}). Re-run "cd sim && go run ./cmd/export-levels".`,
    );
  }

  const chapterCountMatches = [...tsBridge.matchAll(/count:\s*(\d+)\s*\}/g)].map((m) => Number(m[1]));
  const tsChapterSum = chapterCountMatches.reduce((acc, n) => acc + n, 0);
  if (chapterCountMatches.length !== goChapters || tsChapterSum !== expectedTotal) {
    errors.push(
      `Catalog parity: src/wasmBridge.ts CHAPTERS counts (${chapterCountMatches.join('+')}=${tsChapterSum}) != Go total (${expectedTotal}).`,
    );
  }

  const goEvents = readText('sim/events.go');
  const expectedChristmasDays = extractConst(goEvents, 'ChristmasEventDays') ?? 24;
  const exportedEvents = Array.isArray(levelsJson.events) ? levelsJson.events : [];
  const christmasEv = exportedEvents.find((ev) => ev?.id === 'christmas');
  if (!christmasEv || !Array.isArray(christmasEv.levels) || christmasEv.levels.length !== expectedChristmasDays) {
    errors.push(
      `Catalog parity: public/levels.json seasonal event "christmas" has ${christmasEv?.levels?.length ?? 0} levels != sim/events.go ChristmasEventDays (${expectedChristmasDays}). Re-run "cd sim && go run ./cmd/export-levels".`,
    );
  }

  // -------------------------------------------------------------------------
  // 7. Cloudflare Leaderboard API Contract & Bounds Parity Guard
  // -------------------------------------------------------------------------
  const clientCf = readText('src/leaderboardCloudflare.ts');
  const workerSrc = readText('workers/leaderboard/src/index.ts');
  const seedBounds = readText('workers/leaderboard/seed-bounds.sql');
  const requiredRoutes = [
    '/api/health',
    '/api/auth/anon',
    '/api/auth/sync-code',
    '/api/auth/link',
    '/api/me/sync',
    '/api/me/profile',
    '/api/me/ranks',
    '/api/boards/',
    '/api/scores',
    '/api/feedback',
  ];
  for (const route of requiredRoutes) {
    if (!clientCf.includes(route)) {
      errors.push(`API contract: client src/leaderboardCloudflare.ts missing expected route "${route}".`);
    }
    if (!workerSrc.includes(route)) {
      errors.push(`API contract: Worker workers/leaderboard/src/index.ts missing handler for "${route}".`);
    }
  }
  // Live tuning must keep the Heart Pearl defaults the seeded bounds/thresholds were computed with
  // (sim/gameplay.go computeDirectPerfectScore reads them). Go-side parity: sim/seed_bounds_parity_test.go.
  const liveConfig = JSON.parse(readText('public/config.json'));
  if (liveConfig?.scoring?.heartBonusMax !== 2000 || liveConfig?.scoring?.heartBonusMin !== 200) {
    errors.push(
      `Backend bounds parity: public/config.json scoring.heartBonusMax/Min (${liveConfig?.scoring?.heartBonusMax}/${liveConfig?.scoring?.heartBonusMin}) must stay 2000/200 — the v4.0.0 seeded star thresholds assume these defaults.`,
    );
  }

  const boundMatches = [
    ...seedBounds.matchAll(
      /^INSERT OR REPLACE INTO level_bounds \(board_key, pearls, max_score, star2_threshold, star3_threshold\) VALUES \('([^']+)',\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\);$/gm,
    ),
  ];
  const expectedEventTotal = exportedEvents.reduce(
    (sum, ev) => sum + (Array.isArray(ev?.levels) ? ev.levels.length : 0),
    0,
  );
  const expectedBoundsTotal = expectedTotal + expectedEventTotal;
  if (boundMatches.length !== expectedBoundsTotal) {
    errors.push(
      `Backend bounds parity: workers/leaderboard/seed-bounds.sql has ${boundMatches.length} rows != expected total (${expectedTotal} curated + ${expectedEventTotal} seasonal = ${expectedBoundsTotal}). Re-run "pnpm lb:export-sql".`,
    );
  } else {
    const boundsByKey = new Map();
    for (const m of boundMatches) {
      boundsByKey.set(m[1], {
        pearls: Number(m[2]),
        maxScore: Number(m[3]),
        star2: Number(m[4]),
        star3: Number(m[5]),
      });
    }
    const roundToNearest50 = (v) => (v <= 50 ? 50 : Math.round(v / 50) * 50);
    const validateBoundRow = (boardKey, lvl) => {
      const row = boundsByKey.get(boardKey);
      if (!row) {
        errors.push(`Backend bounds parity: missing ${boardKey} in workers/leaderboard/seed-bounds.sql.`);
        return false;
      }
      const stitches = Array.isArray(lvl.stitches) ? lvl.stitches : [];
      const expectedPearls = stitches.length;
      if (row.pearls !== expectedPearls) {
        errors.push(
          `Backend bounds parity: ${boardKey} has pearls=${row.pearls} in seed-bounds.sql != stitches.length (${expectedPearls}). Re-run "pnpm lb:export-sql".`,
        );
        return false;
      }
      const colorSet = new Set();
      const layerSet = new Set();
      for (const s of stitches) {
        if (Array.isArray(s)) {
          if (typeof s[2] === 'number') colorSet.add(s[2]);
          if (typeof s[3] === 'number') layerSet.add(s[3]);
        }
      }
      let multSum = 0;
      for (let i = 1; i <= expectedPearls; i++) {
        multSum += Math.min(12, 1 + i);
      }
      const colors = colorSet.size > 0 ? colorSet.size : 4;
      const layers = layerSet.size > 0 ? layerSet.size : 3;
      const hearts = Math.max(0, Number(lvl.maxHearts ?? 0));
      const rainbows = Math.max(0, Number(lvl.maxRainbows ?? 0));
      // sim/gameplay.go: decaying +2,000 -> +200 Heart Pearl bonus (never multiplied by the streak)
      const theoreticalCeiling =
        125 * multSum + colors * 500 + layers * 750 + 2250 + hearts * 2000 + rainbows * 250;
      if (row.maxScore < theoreticalCeiling) {
        errors.push(
          `Backend bounds parity: ${boardKey} max_score (${row.maxScore}) < sim/gameplay.go theoretical 125x ceiling (${theoreticalCeiling}). Re-run "pnpm lb:export-sql".`,
        );
        return false;
      }
      if (row.maxScore > theoreticalCeiling * 2) {
        errors.push(
          `Backend bounds parity: ${boardKey} max_score (${row.maxScore}) unexpectedly exceeds 2x theoretical ceiling (${theoreticalCeiling}).`,
        );
        return false;
      }
      // v4.0.0 score-based stars: DirectPerfectScore (all-direct flawless run) -> 40% = 2★, 60% = 3★ (nearest 50)
      const heartRef = 200 + Math.round(((2000 - 200) * 2) / 3);
      const directPerfect =
        100 * multSum + colors * 500 + layers * 750 + 2250 + hearts * heartRef + rainbows * 250;
      const expectedStar2 = roundToNearest50(directPerfect * 0.4);
      const expectedStar3 = Math.max(roundToNearest50(directPerfect * 0.6), expectedStar2 + 50);
      if (row.star2 !== expectedStar2 || row.star3 !== expectedStar3) {
        errors.push(
          `Backend bounds parity: ${boardKey} star thresholds (${row.star2}/${row.star3}) != sim/gameplay.go 40%/60% of DirectPerfectScore ${directPerfect} (${expectedStar2}/${expectedStar3}). Re-run "pnpm lb:export-sql".`,
        );
        return false;
      }
      return true;
    };

    if (Array.isArray(levelsJson.levels)) {
      for (const lvl of levelsJson.levels) {
        if (!validateBoundRow(`curated:${lvl.id}`, lvl)) break;
      }
    }
    for (const ev of exportedEvents) {
      if (!Array.isArray(ev?.levels)) continue;
      for (const lvl of ev.levels) {
        if (!validateBoundRow(`event:${ev.id}:${lvl.id}`, lvl)) break;
      }
    }

    // Validate the 5 calibrated AI Leaderboard Players seed (workers/leaderboard/seed-ai-players.sql)
    const aiSeedPath = path.join(ROOT, 'workers/leaderboard/seed-ai-players.sql');
    if (!fs.existsSync(aiSeedPath)) {
      errors.push('AI seed missing: workers/leaderboard/seed-ai-players.sql not found. Run "pnpm lb:gen-ai".');
    } else {
      const aiSeed = fs.readFileSync(aiSeedPath, 'utf8');
      const userMatches = [
        ...aiSeed.matchAll(
          /^INSERT OR REPLACE INTO users \(user_id, display_name, avatar_color, last_submit_ms, created_at, updated_at\) VALUES \('([^']+)',\s*'((?:[^']|'')*)',\s*'([^']+)',/gm,
        ),
      ];
      // Ordered #1..#5: Linnea M. (mid 3★) > Henrik_K / Yumi.S / Mateo_R (tiered 2★) > Pippin (rock bottom)
      const AI_USER_IDS = ['ai-player-01', 'ai-player-02', 'ai-player-03', 'ai-player-04', 'ai-player-05'];
      // Pippin is 1★ wherever hint-reliant play can drop below the 2★ threshold. Tiny boards whose completion
      // bonuses alone approach that threshold may leave him just above it (2★) — never 3★, always strictly #5.
      // Accepted for v4.0.0 (3/244 boards, all the 14-pearl Level-1 layout): at most 500 pts above the 2★ threshold.
      const AI_ALLOW_ROCK_BOTTOM_TWO_STAR = true;
      const PIPPIN_TWO_STAR_TOLERANCE = 500;
      const MAX_PIPPIN_TWO_STAR_BOARDS = 6;
      if (userMatches.length !== AI_USER_IDS.length) {
        errors.push(`AI seed parity: expected ${AI_USER_IDS.length} AI users in seed-ai-players.sql, found ${userMatches.length}.`);
      } else {
        AI_USER_IDS.forEach((uid, i) => {
          const um = userMatches[i];
          if (!um || um[1] !== uid) {
            errors.push(`AI seed parity: expected AI user #${i + 1} to be ${uid}, found ${um?.[1] ?? 'none'}.`);
            return;
          }
          const name = um[2].replace(/''/g, "'");
          const color = um[3];
          if (name.length < 1 || name.length > 16) {
            errors.push(`AI seed parity: invalid display_name "${name}" length (${name.length}).`);
          }
          if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
            errors.push(`AI seed parity: invalid avatar_color "${color}" for ${uid}.`);
          }
        });
        for (const retired of ['ai-player-06', 'ai-player-07', 'ai-player-08', 'ai-player-09', 'ai-player-10']) {
          if (!aiSeed.includes(`'${retired}'`) || !/DELETE FROM scores WHERE user_id IN \(/.test(aiSeed)) {
            errors.push(`AI seed parity: missing cleanup DELETE for retired ${retired} (safe repeated remote D1 execution).`);
            break;
          }
        }
      }

      const scoreMatches = [
        ...aiSeed.matchAll(
          /^\s*\('([^']+)',\s*'([^']+)',\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)[,;]\s*$/gm,
        ),
      ];
      const expectedAiRows = AI_USER_IDS.length * boundMatches.length;
      if (scoreMatches.length !== expectedAiRows) {
        errors.push(
          `AI seed parity: seed-ai-players.sql has ${scoreMatches.length} score rows != expected ${expectedAiRows} (${AI_USER_IDS.length} AIs x ${boundMatches.length} boards).`,
        );
      } else {
        const boardScores = new Map();
        for (const sm of scoreMatches) {
          const boardKey = sm[1];
          const userId = sm[2];
          const score = Number(sm[3]);
          const stars = Number(sm[4]);
          const maxStreak = Number(sm[5]);
          const cleanPct = Number(sm[6]);

          const templateKey = boardKey.replace(/^event:([a-z0-9_]+)-20\d{2}:(\d+)$/, 'event:$1:$2');
          const bound = boundsByKey.get(boardKey) ?? boundsByKey.get(templateKey);
          if (!bound) {
            errors.push(`AI seed bounds: unknown board_key "${boardKey}" in seed-ai-players.sql.`);
            break;
          }
          if (!Number.isFinite(score) || score <= 0 || score > bound.maxScore) {
            errors.push(`AI seed bounds: ${boardKey} ${userId} score ${score} out of range (1..${bound.maxScore}).`);
            break;
          }
          if (stars < 1 || stars > 3 || maxStreak < 1 || maxStreak > bound.pearls + 4 || cleanPct < 0 || cleanPct > 100) {
            errors.push(`AI seed stats: ${boardKey} ${userId} invalid stats (stars=${stars}, streak=${maxStreak}, clean=${cleanPct}).`);
            break;
          }
          // Stars are strictly score-based in v4.0.0: every seeded row must agree with the board's thresholds
          const expectedStars = score >= bound.star3 ? 3 : score >= bound.star2 ? 2 : 1;
          if (stars !== expectedStars) {
            errors.push(`AI seed star parity: ${boardKey} ${userId} score ${score} implies ${expectedStars}★ (thresholds ${bound.star2}/${bound.star3}) but row says ${stars}★.`);
            break;
          }
          if (!boardScores.has(boardKey)) boardScores.set(boardKey, new Map());
          boardScores.get(boardKey).set(userId, { score, stars });
        }

        if (boardScores.size !== boundMatches.length) {
          errors.push(`AI seed coverage: covered ${boardScores.size} boards != expected ${boundMatches.length}.`);
        } else {
          let threeStarRows = 0;
          let oneStarRows = 0;
          let rockBottomTwoStarBoards = 0;
          for (const [bKey, map] of boardScores.entries()) {
            if (map.size !== AI_USER_IDS.length) {
              errors.push(`AI seed coverage: ${bKey} has ${map.size} AI rows != ${AI_USER_IDS.length}.`);
              break;
            }
            const linnea = map.get('ai-player-01');
            const pippin = map.get('ai-player-05');
            let minOther = Infinity;
            let minThreeStar = Infinity;
            let maxTwoStar = 0;
            let minTwoStar = Infinity;
            let maxOneStar = 0;
            for (const [uid, entry] of map.entries()) {
              if (entry.stars === 3) threeStarRows++;
              if (entry.stars === 1) oneStarRows++;
              if (uid !== 'ai-player-05' && entry.score < minOther) minOther = entry.score;
              if (entry.stars === 3 && entry.score < minThreeStar) minThreeStar = entry.score;
              if (entry.stars === 2) {
                if (entry.score > maxTwoStar) maxTwoStar = entry.score;
                if (entry.score < minTwoStar) minTwoStar = entry.score;
              }
              if (entry.stars === 1 && entry.score > maxOneStar) maxOneStar = entry.score;
            }
            // Ceilings first: #1 holds the only 3★ slot; #2-#4 are 2★; Pippin never reaches 3★ and is strictly #5
            if (linnea.stars !== 3) {
              errors.push(`AI seed calibration: ${bKey} ai-player-01 (Linnea M.) must be 3★, got ${linnea.stars}★ (${linnea.score} < ${boundsByKey.get(bKey)?.star3}).`);
              break;
            }
            for (const uid of ['ai-player-02', 'ai-player-03', 'ai-player-04']) {
              if (map.get(uid).stars !== 2) {
                errors.push(`AI seed calibration: ${bKey} ${uid} must be 2★, got ${map.get(uid).stars}★ (score ${map.get(uid).score}).`);
              }
            }
            if (pippin.stars === 3 || !(pippin.score < minOther)) {
              errors.push(`AI seed rock-bottom: ${bKey} ai-player-05 (${pippin.score}, ${pippin.stars}★) must be strictly < minOther (${minOther}) and never 3★.`);
              break;
            }
            if (pippin.stars !== 1) {
              const star2 = (boundsByKey.get(bKey) ?? boundsByKey.get(bKey.replace(/^event:([a-z0-9_]+)-20\d{2}:/, 'event:$1:')))?.star2 ?? 0;
              if (AI_ALLOW_ROCK_BOTTOM_TWO_STAR && pippin.score < star2 + PIPPIN_TWO_STAR_TOLERANCE) rockBottomTwoStarBoards++;
              else {
                errors.push(`AI seed rock-bottom: ${bKey} ai-player-05 (Pippin) must be 1★ (< star2 ${star2}) or within ${PIPPIN_TWO_STAR_TOLERANCE} pts above it, got ${pippin.stars}★ (score ${pippin.score}).`);
                break;
              }
            }
            if (minThreeStar < Infinity && maxTwoStar >= minThreeStar) {
              errors.push(`AI seed star-tier inversion: ${bKey} max 2★ (${maxTwoStar}) >= min 3★ (${minThreeStar}).`);
              break;
            }
            if (minTwoStar < Infinity && maxOneStar >= minTwoStar) {
              errors.push(`AI seed star-tier inversion: ${bKey} max 1★ (${maxOneStar}) >= min 2★ (${minTwoStar}).`);
              break;
            }
          }
          const totalAiRows = boardScores.size * AI_USER_IDS.length;
          if (totalAiRows > 0) {
            const threeStarPct = (threeStarRows * 100) / totalAiRows;
            const oneStarPct = (oneStarRows * 100) / totalAiRows;
            if (threeStarPct < 15 || threeStarPct > 25) {
              errors.push(`AI seed mix: 3★ share ${threeStarPct.toFixed(1)}% outside 15%..25% (expected ~20%).`);
            }
            if (oneStarPct < 15 || oneStarPct > 25) {
              errors.push(`AI seed mix: 1★ share ${oneStarPct.toFixed(1)}% outside 15%..25% (expected ~20%).`);
            }
          }
          if (rockBottomTwoStarBoards > MAX_PIPPIN_TWO_STAR_BOARDS) {
            errors.push(`AI seed rock-bottom: Pippin is 2★ on ${rockBottomTwoStarBoards} boards (> ${MAX_PIPPIN_TWO_STAR_BOARDS} accepted tiny-board deviations).`);
          }
          if (AI_ALLOW_ROCK_BOTTOM_TWO_STAR && rockBottomTwoStarBoards > 0) {
            console.log(`  ℹ AI seed: Pippin landed 2★ just above the threshold on ${rockBottomTwoStarBoards}/${boardScores.size} boards (allowed).`);
          }
        }
      }
    }
  }

  // Validate 1-to-1 Cosmetic Catalog ID & Price Parity (src/cosmetics.ts <-> workers/leaderboard/src/index.ts)
  const tsCosmetics = readText('src/cosmetics.ts');
  const clientCosmeticEntries = [
    ...tsCosmetics.matchAll(/id:\s*'([^']+)'[\s\S]*?price:\s*(\d+)/g),
  ];
  const workerPricesBlockMatch = workerSrc.match(/const COSMETIC_PRICES:\s*Record<string,\s*number>\s*=\s*\{([\s\S]*?)\};/);
  if (!workerPricesBlockMatch || clientCosmeticEntries.length === 0) {
    errors.push('Cosmetic parity guard failed: could not parse catalog entries from src/cosmetics.ts or worker COSMETIC_PRICES.');
  } else {
    const workerPrices = new Map();
    for (const m of workerPricesBlockMatch[1].matchAll(/'([^']+)'\s*:\s*(\d+)/g)) {
      workerPrices.set(m[1], Number(m[2]));
    }
    const clientPrices = new Map();
    for (const m of clientCosmeticEntries) {
      clientPrices.set(m[1], Number(m[2]));
    }
    if (clientPrices.size !== workerPrices.size) {
      errors.push(
        `Cosmetic parity: src/cosmetics.ts has ${clientPrices.size} items, worker COSMETIC_PRICES has ${workerPrices.size}.`,
      );
    }
    for (const [id, price] of clientPrices.entries()) {
      if (!workerPrices.has(id)) {
        errors.push(`Cosmetic parity: Worker COSMETIC_PRICES missing "${id}".`);
      } else if (workerPrices.get(id) !== price) {
        errors.push(
          `Cosmetic parity: "${id}" price is ${price} in src/cosmetics.ts vs ${workerPrices.get(id)} in Worker.`,
        );
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 8. Release Version Parity Guard (package.json <-> git vX.Y.Z release tags)
// ---------------------------------------------------------------------------
function compareSemver(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

const pkgJson = JSON.parse(readText('package.json'));
const pkgVer = typeof pkgJson.version === 'string' ? pkgJson.version.trim() : '';
if (!/^\d+\.\d+\.\d+$/.test(pkgVer) || pkgVer === '0.1.0') {
  errors.push(
    `Release version parity: package.json version "${pkgVer}" must be a real semver aligned with GitHub release tags (not placeholder 0.1.0).`,
  );
} else {
  try {
    const tagsRaw = execFileSync('git', ['tag', '--list', 'v*.*.*', '--sort=-v:refname'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const latestTag = tagsRaw
      .split(/\r?\n/)
      .map((t) => t.trim())
      .find((t) => /^v\d+\.\d+\.\d+$/.test(t));
    if (latestTag) {
      const latestVer = latestTag.slice(1);
      if (compareSemver(pkgVer, latestVer) < 0) {
        errors.push(
          `Release version parity: package.json version (${pkgVer}) is behind latest git release tag (${latestTag}). Bump package.json to match or exceed ${latestTag}.`,
        );
      }
    }

    const pkgStatus = execFileSync('git', ['status', '--porcelain', '--', 'package.json'], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    const enforceHeadTagParity = pkgStatus.length === 0 || process.env.GITHUB_REF_TYPE === 'tag';

    if (enforceHeadTagParity) {
      const headTagsRaw = execFileSync('git', ['tag', '--points-at', 'HEAD', 'v*.*.*'], {
        cwd: ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      for (const tag of headTagsRaw.split(/\r?\n/).map((t) => t.trim())) {
        if (/^v\d+\.\d+\.\d+$/.test(tag) && tag.slice(1) !== pkgVer) {
          errors.push(
            `Release version parity: HEAD tag ${tag} does not match package.json version (${pkgVer}).`,
          );
        }
      }
    }
  } catch {
    // Gracefully skip git tag checks when running outside git or in shallow clones without tags
  }
}

if (errors.length > 0) {
  console.error('Contract guard FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  '✓ Contract guard passed (Go/TS/WGSL ABI parity, WGSL keywords, linear PBR, zero-spoiler, clean CSS, PWA subpath, 220-level + seasonal catalog, Cloudflare API parity & release version parity)',
);
