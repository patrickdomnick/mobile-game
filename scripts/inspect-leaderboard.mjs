#!/usr/bin/env node
/**
 * Pearl Loom — Strictly Read-Only Production Leaderboard Observability CLI (`pnpm lb:inspect`)
 *
 * Inspects:
 *   1. Live `/api/health` endpoint (zero credentials required)
 *   2. Cloudflare D1 database state via strictly SELECT-only REST queries (`D1:Read`)
 *   3. Cloudflare Workers Observability structured logs (`Workers Observability:Read`)
 *
 * Reads local `.env` / `.env.local` (gitignored) or process environment variables.
 * Never prints tokens and refuses any non-SELECT SQL query.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOARD_KEY_RE = /^(?:curated:(?:[0-9]|[1-9][0-9]|1[0-9]{2}|2[0-1][0-9])|daily:20[2-9][0-9](?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01]))$/;

/**
 * Hard read-only SQL guard: permits ONLY single SELECT statements.
 * Throws immediately on INSERT/UPDATE/DELETE/DROP/ALTER/CREATE/REPLACE/PRAGMA/ATTACH or stacked `;` queries.
 */
export function assertReadOnlySql(sql) {
  if (typeof sql !== 'string') {
    throw new Error('SQL query must be a string.');
  }
  const stripped = sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();

  if (!stripped) {
    throw new Error('Refused empty SQL query.');
  }
  // Allow optional single trailing semicolon, forbid any embedded semicolons (stacked statements)
  const withoutTrailingSemi = stripped.replace(/;\s*$/, '');
  if (withoutTrailingSemi.includes(';')) {
    throw new Error('Refused multi-statement SQL query in read-only inspector.');
  }
  if (!/^SELECT\b/i.test(withoutTrailingSemi)) {
    throw new Error(`Refused non-SELECT SQL statement in read-only inspector: "${withoutTrailingSemi.slice(0, 48)}"`);
  }
  const forbidden = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|PRAGMA|ATTACH|DETACH|VACUUM|REINDEX|BEGIN|COMMIT|ROLLBACK)\b/i;
  if (forbidden.test(withoutTrailingSemi)) {
    throw new Error(`Refused mutating/admin SQL keyword in read-only inspector: "${withoutTrailingSemi.slice(0, 64)}"`);
  }
  return withoutTrailingSemi;
}

/** Minimal zero-dependency `.env` file parser (does not overwrite existing env vars). */
export function parseEnvFile(text) {
  const out = {};
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

function loadLocalEnv() {
  const merged = {};
  for (const rel of ['.env', '.env.local']) {
    const full = path.join(ROOT, rel);
    if (fs.existsSync(full)) {
      Object.assign(merged, parseEnvFile(fs.readFileSync(full, 'utf8')));
    }
  }
  return { ...merged, ...process.env };
}

function discoverDefaults() {
  let apiBaseUrl = '';
  let databaseId = '';
  let workerName = 'pearl-loom-leaderboard';

  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/config.json'), 'utf8'));
    apiBaseUrl = String(cfg?.leaderboard?.apiBaseUrl ?? '').trim().replace(/\/+$/, '');
  } catch {
    // Optional fallback
  }

  try {
    const toml = fs.readFileSync(path.join(ROOT, 'workers/leaderboard/wrangler.toml'), 'utf8');
    const dbMatch = toml.match(/database_id\s*=\s*"([^"]+)"/);
    if (dbMatch) databaseId = dbMatch[1];
    const nameMatch = toml.match(/^name\s*=\s*"([^"]+)"/m);
    if (nameMatch) workerName = nameMatch[1];
  } catch {
    // Optional fallback
  }

  return { apiBaseUrl, databaseId, workerName };
}

function parseDurationMs(raw) {
  const m = String(raw || '60m').trim().match(/^(\d+)(s|m|h|d)$/i);
  if (!m) return 60 * 60 * 1000;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 's') return n * 1000;
  if (unit === 'm') return n * 60 * 1000;
  if (unit === 'h') return n * 60 * 60 * 1000;
  return n * 24 * 60 * 60 * 1000;
}

function parseArgs(argv) {
  const opts = {
    health: false,
    db: false,
    logs: false,
    board: '',
    since: '60m',
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--health') opts.health = true;
    else if (a === '--db') opts.db = true;
    else if (a === '--logs') opts.logs = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--board' && argv[i + 1]) opts.board = argv[++i];
    else if (a.startsWith('--board=')) opts.board = a.slice('--board='.length);
    else if (a === '--since' && argv[i + 1]) opts.since = argv[++i];
    else if (a.startsWith('--since=')) opts.since = a.slice('--since='.length);
  }
  if (!opts.health && !opts.db && !opts.logs && !opts.board) {
    opts.health = true;
    opts.db = true;
    opts.logs = true;
  }
  return opts;
}

function printHelp() {
  console.log(`Pearl Loom Read-Only Leaderboard Inspector (pnpm lb:inspect)

Usage:
  pnpm lb:inspect [options]

Options:
  --health             Probe live GET /api/health (no Cloudflare token required)
  --db                 Run read-only SELECT summary queries against Cloudflare D1
  --board <boardKey>   Inspect bounds & top 10 rows for a board (e.g. curated:70 or daily:20261201)
  --logs               Query Cloudflare Workers Observability structured events
  --since <duration>   Log lookback window (default: 60m; supports s/m/h/d)
  --json               Emit machine-readable JSON output
  -h, --help           Show this help message

Configuration (.env.local or shell environment):
  CLOUDFLARE_ACCOUNT_ID    Cloudflare Account ID
  CLOUDFLARE_READ_TOKEN    Scoped read-only token (D1:Read + Workers Observability:Read)
                           Falls back to CLOUDFLARE_API_TOKEN if unset.
`);
}

async function queryD1ReadOnly(accountId, databaseId, token, sql, params = []) {
  const safeSql = assertReadOnlySql(sql);
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(databaseId)}/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql: safeSql, params }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || !payload?.success) {
    const errMsg = payload?.errors?.[0]?.message ?? `HTTP ${resp.status}`;
    throw new Error(`D1 read query failed: ${errMsg}`);
  }
  return payload.result?.[0]?.results ?? [];
}

async function checkHealth(apiBaseUrl) {
  if (!apiBaseUrl) return { ok: false, error: 'LEADERBOARD_API_URL not configured' };
  const t0 = performance.now();
  try {
    const resp = await fetch(`${apiBaseUrl}/api/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });
    const latencyMs = Math.round(performance.now() - t0);
    const data = await resp.json().catch(() => null);
    return {
      ok: resp.ok && Boolean(data?.ok),
      status: resp.status,
      latencyMs,
      apiVersion: resp.headers.get('X-API-Version'),
      data,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - t0),
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function inspectDatabase(accountId, databaseId, token, boardKey) {
  const counts = await queryD1ReadOnly(
    accountId,
    databaseId,
    token,
    `SELECT
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM device_tokens) AS device_tokens,
       (SELECT COUNT(*) FROM scores) AS scores,
       (SELECT COUNT(*) FROM level_bounds) AS level_bounds`,
  );
  const boundsStats = await queryD1ReadOnly(
    accountId,
    databaseId,
    token,
    `SELECT MIN(pearls) AS min_pearls, MAX(pearls) AS max_pearls, MIN(max_score) AS min_cap, MAX(max_score) AS max_cap FROM level_bounds`,
  );
  const topBoards = await queryD1ReadOnly(
    accountId,
    databaseId,
    token,
    `SELECT board_key, COUNT(*) AS players, MAX(score) AS top_score, MAX(updated_at) AS last_updated
     FROM scores
     GROUP BY board_key
     ORDER BY players DESC, last_updated DESC
     LIMIT 10`,
  );

  const out = {
    counts: counts[0] ?? null,
    boundsStats: boundsStats[0] ?? null,
    topBoards,
  };

  if (boardKey) {
    if (!BOARD_KEY_RE.test(boardKey)) {
      throw new Error(`Invalid boardKey "${boardKey}". Expected curated:0..219 or daily:YYYYMMDD.`);
    }
    const bound = await queryD1ReadOnly(
      accountId,
      databaseId,
      token,
      `SELECT board_key, pearls, max_score FROM level_bounds WHERE board_key = ?1`,
      [boardKey],
    );
    const topScores = await queryD1ReadOnly(
      accountId,
      databaseId,
      token,
      `SELECT u.display_name, s.score, s.stars, s.max_streak, s.clean_pct, s.updated_at
       FROM scores s
       JOIN users u ON u.user_id = s.user_id
       WHERE s.board_key = ?1
       ORDER BY s.score DESC, s.stars DESC, s.max_streak DESC, s.updated_at ASC
       LIMIT 10`,
      [boardKey],
    );
    out.board = { boardKey, bound: bound[0] ?? null, topScores };
  }

  return out;
}

async function queryObservabilityLogs(accountId, workerName, token, sinceMs) {
  const to = Date.now();
  const from = to - sinceMs;
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/workers/observability/telemetry/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        queryId: 'pearl-loom-inspect',
        view: 'events',
        timeframe: { from, to },
        limit: 40,
        parameters: {
          filters: [
            {
              key: '$metadata.service',
              operation: 'eq',
              type: 'string',
              value: workerName,
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || payload?.success === false) {
    const errMsg = payload?.errors?.[0]?.message ?? `HTTP ${resp.status}`;
    return {
      ok: false,
      error: errMsg,
      hint: 'Ensure your read-only token includes Account > Workers Observability > Read.',
    };
  }
  const events = payload?.result?.events?.events ?? payload?.result?.events ?? [];
  return {
    ok: true,
    windowMs: sinceMs,
    count: Array.isArray(events) ? events.length : 0,
    events: Array.isArray(events) ? events.slice(0, 25) : [],
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const env = loadLocalEnv();
  const defaults = discoverDefaults();
  const rawEnvUrl = String(env.LEADERBOARD_API_URL || '').trim();
  const effectiveEnvUrl = rawEnvUrl && !/[<>]/.test(rawEnvUrl) ? rawEnvUrl : '';
  const apiBaseUrl = (effectiveEnvUrl || defaults.apiBaseUrl || '').trim().replace(/\/+$/, '');
  const accountId = String(env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const databaseId = String(env.CLOUDFLARE_D1_DATABASE_ID || defaults.databaseId || '').trim();
  const token = String(
    env.CLOUDFLARE_READ_TOKEN || env.CLOUDFLARE_READONLY_API_TOKEN || env.CLOUDFLARE_API_TOKEN || '',
  ).trim();

  const report = {
    checkedAt: new Date().toISOString(),
    apiBaseUrl,
    workerName: defaults.workerName,
  };

  if (opts.health) {
    report.health = await checkHealth(apiBaseUrl);
  }

  if (opts.db || opts.board) {
    if (!accountId || !token || !databaseId) {
      report.db = {
        skipped: true,
        reason: 'Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_READ_TOKEN in .env.local (see .env.example) to inspect remote D1.',
      };
    } else {
      report.db = await inspectDatabase(accountId, databaseId, token, opts.board);
    }
  }

  if (opts.logs) {
    if (!accountId || !token) {
      report.logs = {
        skipped: true,
        reason: 'Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_READ_TOKEN in .env.local to query Workers Observability logs.',
      };
    } else {
      report.logs = await queryObservabilityLogs(accountId, defaults.workerName, token, parseDurationMs(opts.since));
    }
  }

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`\n=== Pearl Loom Leaderboard Inspector (${report.checkedAt}) ===`);
  if (report.health) {
    const h = report.health;
    console.log(
      `\n[Health] ${h.ok ? 'OK' : 'FAILED'} (${h.latencyMs ?? '?'}ms) ${apiBaseUrl}/api/health -> ${JSON.stringify(h.data ?? h.error)}`,
    );
  }
  if (report.db) {
    if (report.db.skipped) {
      console.log(`\n[D1] Skipped: ${report.db.reason}`);
    } else {
      console.log('\n[D1 Counts]', JSON.stringify(report.db.counts));
      console.log('[D1 Bounds]', JSON.stringify(report.db.boundsStats));
      console.log('[D1 Active Boards]');
      if (report.db.topBoards.length === 0) {
        console.log('  (no score rows yet)');
      } else {
        for (const b of report.db.topBoards) {
          console.log(`  - ${b.board_key}: ${b.players} player(s), top=${b.top_score}`);
        }
      }
      if (report.db.board) {
        console.log(`\n[Board ${report.db.board.boardKey}] Bound:`, JSON.stringify(report.db.board.bound));
        for (const [idx, s] of report.db.board.topScores.entries()) {
          console.log(`  #${idx + 1} ${s.display_name} — ${s.score} pts (${s.stars}★, ${s.max_streak}×, ${s.clean_pct}%)`);
        }
      }
    }
  }
  if (report.logs) {
    if (report.logs.skipped) {
      console.log(`\n[Logs] Skipped: ${report.logs.reason}`);
    } else if (!report.logs.ok) {
      console.log(`\n[Logs] Unavailable: ${report.logs.error} (${report.logs.hint})`);
    } else {
      console.log(`\n[Logs] ${report.logs.count} recent event(s) in last ${opts.since}`);
      for (const ev of report.logs.events.slice(0, 10)) {
        console.log(' ', JSON.stringify(ev?.$metadata?.message ?? ev));
      }
    }
  }
  console.log('');
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error(`[lb:inspect] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
