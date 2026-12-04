export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
}

interface AuthedUser {
  userId: string;
  displayName: string;
  avatarColor: string;
  avatarSkin: string;
  avatarFrame: string;
  avatarEmblem: string;
  ownedCosmetics: string[];
  lastSubmitMs: number;
}

interface ScoreRow {
  user_id: string;
  display_name: string;
  avatar_color: string;
  avatar_skin?: string;
  avatar_frame?: string;
  avatar_emblem?: string;
  score: number;
  stars: number;
  max_streak: number;
  clean_pct: number;
  updated_at: number;
}

const API_VERSION = 2;
// v4.0.0 reset the global scoring model (score-based stars, decaying Heart Pearl bonus) and wiped D1.
// Every score/sync write route rejects older clients so stale pre-reset scores can never be re-uploaded.
const MIN_WRITE_CLIENT_VERSION = '4.0.0';
const BOARD_KEY_RE =
  /^(?:curated:(?:[0-9]|[1-9][0-9]|1[0-9]{2}|2[0-1][0-9])|daily:20[2-9][0-9](?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])|event:[a-z0-9_]{2,16}(?:-20[2-9][0-9])?:(?:[1-9]|[1-9][0-9]))$/;
const EVENT_YEAR_KEY_RE = /^event:([a-z0-9_]{2,16})-20[2-9][0-9]:(\d+)$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SYNC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes ambiguous 0/O/1/I
const SYNC_CODE_TTL_MS = 15 * 60 * 1000;
const RATE_LIMIT_MS = 2_500;

const SKIN_HEX_MAP: Record<string, string> = {
  'skin-ruby': '#e8245a',
  'skin-sapphire': '#2264e8',
  'skin-emerald': '#14b56a',
  'skin-amber': '#f5b82e',
  'skin-amethyst': '#9b4df0',
  'skin-turquoise': '#12c5d4',
  'skin-rose-quartz': '#f47ba8',
  'skin-ivory': '#f5eedc',
  'skin-obsidian': '#232736',
  'skin-coral': '#ff6e54',
  'skin-opal': '#b8e8f5',
  'skin-cyber': '#0fe0ff',
  'skin-pop': '#ffd026',
  'skin-prism': '#6c4ef6',
  'skin-frost': '#7fd8ff',
  'skin-velvet': '#8e1440',
  'skin-gold': '#f6c438',
  'skin-nebula': '#4b268f',
  'skin-rainbow': '#ff5ca8',
  'skin-diamond': '#dff6ff',
  'skin-peppermint': '#e8243c',
};

const COSMETIC_PRICES: Record<string, number> = {
  // Skins (6 starters + 14 unlockables = 315 stars)
  'skin-ruby': 0,
  'skin-sapphire': 0,
  'skin-emerald': 0,
  'skin-amber': 0,
  'skin-amethyst': 0,
  'skin-turquoise': 0,
  'skin-rose-quartz': 5,
  'skin-ivory': 6,
  'skin-obsidian': 8,
  'skin-coral': 10,
  'skin-opal': 14,
  'skin-cyber': 16,
  'skin-pop': 16,
  'skin-prism': 20,
  'skin-frost': 22,
  'skin-velvet': 26,
  'skin-gold': 32,
  'skin-nebula': 38,
  'skin-rainbow': 47,
  'skin-diamond': 55,
  // December-only seasonal drop (24 stars each = one Advent edition's 72; no date gating server-side so owned items sync year-round)
  'skin-peppermint': 24,
  // Frames (1 free + 12 unlockables = 205 stars)
  'frame-none': 0,
  'frame-stitch': 4,
  'frame-bezel': 6,
  'frame-sparkles': 8,
  'frame-blossom': 11,
  'frame-circuit': 13,
  'frame-pop': 13,
  'frame-filigree': 16,
  'frame-holly': 18,
  'frame-laurel': 22,
  'frame-orbit': 24,
  'frame-diamond': 25,
  'frame-sovereign': 45,
  'frame-fairy-lights': 24,
  // Emblems (1 free + 10 unlockables = 100 stars)
  'emblem-initials': 0,
  'emblem-heart': 3,
  'emblem-star': 4,
  'emblem-blossom': 5,
  'emblem-diamond': 6,
  'emblem-moon': 8,
  'emblem-snowflake': 9,
  'emblem-bolt': 11,
  'emblem-clover': 13,
  'emblem-sun': 16,
  'emblem-crown': 25,
  'emblem-fir-tree': 24,
};

function parseOwnedCosmeticsJson(raw: unknown): string[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of list) {
    if (typeof id !== 'string' || seen.has(id)) continue;
    const price = COSMETIC_PRICES[id];
    if (typeof price === 'number' && price > 0) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function mergeOwnedCosmetics(existing: readonly string[], incoming: unknown, earnedStars: number): string[] {
  const merged = new Set<string>();
  let totalSpent = 0;
  for (const id of existing) {
    const price = COSMETIC_PRICES[id];
    if (typeof price === 'number' && price > 0 && !merged.has(id)) {
      merged.add(id);
      totalSpent += price;
    }
  }
  const incomingIds = parseOwnedCosmeticsJson(incoming);
  for (const id of incomingIds) {
    if (merged.has(id)) continue;
    const price = COSMETIC_PRICES[id];
    if (typeof price === 'number' && price > 0 && totalSpent + price <= earnedStars) {
      merged.add(id);
      totalSpent += price;
    }
  }
  return Array.from(merged);
}

function resolveCosmeticSlot(
  raw: unknown,
  prefix: 'skin-' | 'frame-' | 'emblem-',
  ownedSet: ReadonlySet<string>,
  fallback: string,
): string {
  if (typeof raw !== 'string' || !raw.startsWith(prefix)) return fallback;
  const price = COSMETIC_PRICES[raw];
  if (typeof price !== 'number') return fallback;
  if (price === 0 || ownedSet.has(raw)) return raw;
  return fallback;
}

async function fetchUserEarnedStars(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT COALESCE(SUM(stars), 0) AS total FROM scores WHERE user_id = ?1`)
    .bind(userId)
    .first<{ total: number }>();
  return Math.max(0, Number(row?.total ?? 0));
}

// The earliest timezone (UTC+14) starts a calendar day 14h before UTC; 1h extra absorbs client clock slop.
const EARLIEST_TZ_LEAD_MS = 15 * 60 * 60 * 1000;

/**
 * True when a Daily (`daily:YYYYMMDD`) or Advent door (`event:<id>-YYYY:D`, opens Dec D) can't have opened anywhere
 * on Earth yet. The client reads dates from the Cloudflare-synced clock, so only a tampered client sends these.
 */
function isBoardNotOpenYet(boardKey: string, nowMs: number): boolean {
  let opensUtcMs: number | null = null;
  const daily = /^daily:(\d{4})(\d{2})(\d{2})$/.exec(boardKey);
  if (daily) {
    opensUtcMs = Date.UTC(Number(daily[1]), Number(daily[2]) - 1, Number(daily[3]));
  } else {
    const ev = /^event:[a-z0-9_]{2,16}-(20[2-9][0-9]):(\d+)$/.exec(boardKey);
    if (ev) opensUtcMs = Date.UTC(Number(ev[1]), 11, Number(ev[2]));
  }
  return opensUtcMs !== null && opensUtcMs - EARLIEST_TZ_LEAD_MS > nowMs;
}

/** Resolves a yearly seasonal board key (e.g. `event:christmas-2026:1`) to its template bounds key (`event:christmas:1`). */
function resolveTemplateBoardKey(boardKey: string): string | null {
  const m = EVENT_YEAR_KEY_RE.exec(boardKey);
  if (!m) return null;
  return `event:${m[1]}:${m[2]}`;
}

/** Emits compact PII-free structured JSON telemetry visible in Cloudflare Workers Logs / `wrangler tail`. */
function logEvent(event: string, fields: Record<string, string | number | boolean | null> = {}): void {
  console.log(JSON.stringify({ service: 'pearl-loom-leaderboard', apiVersion: API_VERSION, event, ...fields }));
}

// ── Error telemetry (client_errors) ─────────────────────────────────────────
// Browsers POST crashes to /api/client-error; the Worker records its own 500s the same way.
// Rows are deduplicated by a server-computed fingerprint so a crash loop costs one row, not thousands.
const CLIENT_ERROR_KINDS = new Set(['error', 'rejection', 'gpu-validation', 'gpu-device-lost', 'boot', 'wasm']);
const ERROR_NEW_FINGERPRINTS_PER_DAY = 50;
const ERROR_REPORTS_PER_CLIENT_WINDOW = 20;
const ERROR_CLIENT_WINDOW_MS = 10 * 60 * 1000;
// Best-effort per-isolate limiter: cheap (no D1 reads) and enough to stop one noisy device.
const errorReportWindows = new Map<string, { start: number; count: number }>();

function cleanErrorText(v: unknown, maxLen: number): string {
  return typeof v === 'string' ? v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim().slice(0, maxLen) : '';
}

/** Strips volatile parts (numbers, hex ids, URLs, hashed bundle names) so repeats of one bug share a fingerprint. */
function normalizeErrorText(raw: string): string {
  return raw
    .replace(/https?:\/\/[^\s)]*\/([^/\s)?#]+)(?:[?#][^\s)]*)?/g, '$1')
    .replace(/-[A-Za-z0-9_]{6,}\.(js|mjs|wasm|css)\b/g, '.$1')
    .replace(/\b0x[0-9a-f]+\b/gi, '0x#')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/**
 * First stack frame reduced to `function file` (no line/column), so V8 `at fn (url:1:2)` and
 * WebKit `fn@url:1:2` frames of the same bug produce the same fingerprint across browsers and releases.
 */
function topStackFrame(stack: string, message: string): string {
  for (const rawLine of stack.split('\n')) {
    const line = rawLine.trim();
    if (!line || line === message || line.startsWith(message)) continue;
    const v8 = /^at\s+(?:async\s+)?(?:([^\s(]+)\s+\()?([^)]*?)\)?$/.exec(line);
    const webkit = v8 ? null : /^([^@\s]*)@(.+)$/.exec(line);
    const match = v8 ?? webkit;
    if (!match) continue;
    const fn = (match[1] ?? '').replace(/^Object\./, '') || '<anonymous>';
    const file = normalizeErrorText((match[2] ?? '').replace(/(?::\d+)+$/, ''));
    return `${fn} ${file}`;
  }
  return '';
}

async function errorFingerprint(kind: string, message: string, stack: string): Promise<string> {
  const digest = await sha256Hex(`${kind}|${normalizeErrorText(message)}|${topStackFrame(stack, message)}`);
  return digest.slice(0, 32);
}

interface ErrorReport {
  kind: string;
  message: string;
  stack: string;
  appVersion: string;
  platform: string;
  userAgent: string;
  screen: string;
}

/** Upserts one error occurrence. Returns false when the daily new-fingerprint cap dropped it. */
async function recordError(env: Env, report: ErrorReport, now = Date.now()): Promise<boolean> {
  const fingerprint = await errorFingerprint(report.kind, report.message, report.stack);
  const existing = await env.DB.prepare(`SELECT count FROM client_errors WHERE fingerprint = ?1`)
    .bind(fingerprint)
    .first<{ count: number }>();

  if (existing) {
    await env.DB.prepare(
      `UPDATE client_errors
       SET count = count + 1, last_seen = ?2,
           last_version = CASE WHEN ?3 <> '' THEN ?3 ELSE last_version END,
           user_agent = CASE WHEN ?4 <> '' THEN ?4 ELSE user_agent END
       WHERE fingerprint = ?1`,
    )
      .bind(fingerprint, now, report.appVersion, report.userAgent)
      .run();
    return true;
  }

  const newToday = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM client_errors WHERE first_seen > ?1`)
    .bind(now - 86_400_000)
    .first<{ cnt: number }>();
  if (Number(newToday?.cnt ?? 0) >= ERROR_NEW_FINGERPRINTS_PER_DAY) {
    logEvent('client_error_dropped', { reason: 'daily_new_fingerprint_cap', kind: report.kind });
    return false;
  }

  await env.DB.prepare(
    `INSERT INTO client_errors (
       fingerprint, kind, message, stack, first_version, last_version, platform, user_agent, screen,
       count, first_seen, last_seen, status
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6, ?7, ?8, 1, ?9, ?9, 'pending')
     ON CONFLICT(fingerprint) DO UPDATE SET count = count + 1, last_seen = excluded.last_seen`,
  )
    .bind(
      fingerprint,
      report.kind,
      report.message,
      report.stack,
      report.appVersion,
      report.platform,
      report.userAgent,
      report.screen,
      now,
    )
    .run();
  return true;
}

function allowErrorReport(clientKey: string, now: number): boolean {
  const win = errorReportWindows.get(clientKey);
  if (!win || now - win.start > ERROR_CLIENT_WINDOW_MS) {
    if (errorReportWindows.size > 5000) errorReportWindows.clear();
    errorReportWindows.set(clientKey, { start: now, count: 1 });
    return true;
  }
  win.count += 1;
  return win.count <= ERROR_REPORTS_PER_CLIENT_WINDOW;
}

function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return 'You';
  const cleaned = raw
    .replace(/[<>&"'`\r\n\t]/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'You';
}

function sanitizeAvatarColor(raw: unknown): string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw) ? raw : '#f5b82e';
}

function extractInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'Y';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomTokenHex(byteLen = 32): string {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateSyncCode(): string {
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  let chars = '';
  for (let i = 0; i < 6; i++) {
    chars += SYNC_ALPHABET[buf[i] % SYNC_ALPHABET.length];
  }
  return `PL-${chars.slice(0, 4)}-${chars.slice(4, 6)}`;
}

function normalizeSyncCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const stripped = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const core = stripped.startsWith('PL') && stripped.length === 8 ? stripped.slice(2) : stripped;
  if (core.length !== 6) return '';
  return `PL-${core.slice(0, 4)}-${core.slice(4, 6)}`;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowOrigin =
    allowed.length === 0
      ? '*'
      : allowed.includes(origin)
        ? origin
        : allowed[0];

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Version',
    'Access-Control-Expose-Headers': 'X-Server-Time, X-API-Version',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(request: Request, env: Env, data: unknown, status = 200): Response {
  const now = Date.now();
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-API-Version': String(API_VERSION),
      'X-Server-Time': String(now),
      ...corsHeaders(request, env),
    },
  });
}

function parseSemver(raw: string | null): number[] | null {
  if (!raw) return null;
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(raw.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function clientMeetsMinWriteVersion(request: Request): boolean {
  const got = parseSemver(request.headers.get('X-Client-Version'));
  const min = parseSemver(MIN_WRITE_CLIENT_VERSION) ?? [0, 0, 0];
  if (!got) return false;
  for (let i = 0; i < 3; i++) {
    if (got[i] !== min[i]) return got[i] > min[i];
  }
  return true;
}

/** Returns the 426 upgrade response for write routes when the client predates MIN_WRITE_CLIENT_VERSION. */
function rejectOutdatedClient(request: Request, env: Env): Response | null {
  if (clientMeetsMinWriteVersion(request)) return null;
  logEvent('client_upgrade_required', { endpoint: new URL(request.url).pathname, clientVersion: request.headers.get('X-Client-Version') });
  return json(request, env, { error: 'client_upgrade_required', minVersion: MIN_WRITE_CLIENT_VERSION }, 426);
}

async function authenticate(request: Request, env: Env): Promise<AuthedUser | null> {
  const header = request.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (token.length < 32 || token.length > 128) return null;

  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.user_id, u.display_name, u.avatar_color, u.avatar_skin, u.avatar_frame, u.avatar_emblem, u.owned_cosmetics, u.last_submit_ms
     FROM device_tokens dt
     JOIN users u ON u.user_id = dt.user_id
     WHERE dt.token_hash = ?1`,
  )
    .bind(tokenHash)
    .first<{
      user_id: string;
      display_name: string;
      avatar_color: string;
      avatar_skin: string;
      avatar_frame: string;
      avatar_emblem: string;
      owned_cosmetics: string;
      last_submit_ms: number;
    }>();

  if (!row) return null;

  // Non-blocking last_seen update
  await env.DB.prepare(`UPDATE device_tokens SET last_seen_at = ?1 WHERE token_hash = ?2`)
    .bind(Date.now(), tokenHash)
    .run();

  return {
    userId: row.user_id,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    avatarSkin: row.avatar_skin || '',
    avatarFrame: row.avatar_frame || 'frame-none',
    avatarEmblem: row.avatar_emblem || 'emblem-initials',
    ownedCosmetics: parseOwnedCosmeticsJson(row.owned_cosmetics),
    lastSubmitMs: row.last_submit_ms,
  };
}

function toEntry(row: ScoreRow, rank: number, currentUserId: string | null) {
  return {
    rank,
    playerName: row.display_name,
    initials: extractInitials(row.display_name),
    avatarColor: row.avatar_color,
    avatarSkin: row.avatar_skin ?? '',
    avatarFrame: row.avatar_frame || 'frame-none',
    avatarEmblem: row.avatar_emblem || 'emblem-initials',
    score: row.score,
    stars: row.stars,
    maxStreak: row.max_streak,
    cleanPct: row.clean_pct,
    isCurrentUser: currentUserId !== null && row.user_id === currentUserId,
  };
}

async function buildBoardPayload(
  env: Env,
  boardKey: string,
  currentUserId: string | null,
  prefetchedBounds?: BoardBounds,
) {
  // Independent reads run concurrently (one D1 round trip of latency instead of up to six sequential ones).
  const ENTRY_COLUMNS = `s.user_id, u.display_name, u.avatar_color, u.avatar_skin, u.avatar_frame, u.avatar_emblem, s.score, s.stars, s.max_streak, s.clean_pct, s.updated_at`;
  const [countRow, topRes, myRow, bounds] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS total FROM scores WHERE board_key = ?1`).bind(boardKey).first<{ total: number }>(),
    env.DB.prepare(
      `SELECT ${ENTRY_COLUMNS}
       FROM scores s
       JOIN users u ON u.user_id = s.user_id
       WHERE s.board_key = ?1
       ORDER BY s.score DESC, s.stars DESC, s.max_streak DESC, s.updated_at ASC
       LIMIT 50`,
    )
      .bind(boardKey)
      .all<ScoreRow>(),
    currentUserId
      ? env.DB.prepare(
          `SELECT ${ENTRY_COLUMNS}
           FROM scores s
           JOIN users u ON u.user_id = s.user_id
           WHERE s.board_key = ?1 AND s.user_id = ?2`,
        )
          .bind(boardKey, currentUserId)
          .first<ScoreRow>()
      : Promise.resolve(null),
    prefetchedBounds ? Promise.resolve(prefetchedBounds) : getBoardBounds(env, boardKey),
  ]);
  const totalPlayers = Number(countRow?.total ?? 0);

  const topRows = topRes.results ?? [];
  const topEntries = topRows.map((row, idx) => toEntry(row, idx + 1, currentUserId));

  let userEntry = topEntries.find((e) => e.isCurrentUser) ?? null;
  let rivalAbove = userEntry && userEntry.rank > 1 ? topEntries[userEntry.rank - 2] ?? null : null;
  let rivalBelow = userEntry && userEntry.rank < topEntries.length ? topEntries[userEntry.rank] ?? null : null;

  if (currentUserId && !userEntry && myRow) {
    const args = [boardKey, myRow.score, myRow.stars, myRow.max_streak, myRow.updated_at] as const;
    // Rank and immediate neighbours for out-of-top-50 players, fetched together.
    const [aheadRow, aboveDb, belowDb] = await Promise.all([
      env.DB.prepare(
        `SELECT COUNT(*) AS ahead
         FROM scores
         WHERE board_key = ?1
           AND (
             score > ?2
             OR (score = ?2 AND stars > ?3)
             OR (score = ?2 AND stars = ?3 AND max_streak > ?4)
             OR (score = ?2 AND stars = ?3 AND max_streak = ?4 AND updated_at < ?5)
           )`,
      )
        .bind(...args)
        .first<{ ahead: number }>(),
      env.DB.prepare(
        `SELECT ${ENTRY_COLUMNS}
         FROM scores s
         JOIN users u ON u.user_id = s.user_id
         WHERE s.board_key = ?1
           AND (
             s.score > ?2
             OR (s.score = ?2 AND s.stars > ?3)
             OR (s.score = ?2 AND s.stars = ?3 AND s.max_streak > ?4)
             OR (s.score = ?2 AND s.stars = ?3 AND s.max_streak = ?4 AND s.updated_at < ?5)
           )
         ORDER BY s.score ASC, s.stars ASC, s.max_streak ASC, s.updated_at DESC
         LIMIT 1`,
      )
        .bind(...args)
        .first<ScoreRow>(),
      env.DB.prepare(
        `SELECT ${ENTRY_COLUMNS}
         FROM scores s
         JOIN users u ON u.user_id = s.user_id
         WHERE s.board_key = ?1
           AND (
             s.score < ?2
             OR (s.score = ?2 AND s.stars < ?3)
             OR (s.score = ?2 AND s.stars = ?3 AND s.max_streak < ?4)
             OR (s.score = ?2 AND s.stars = ?3 AND s.max_streak = ?4 AND s.updated_at > ?5)
           )
         ORDER BY s.score DESC, s.stars DESC, s.max_streak DESC, s.updated_at ASC
         LIMIT 1`,
      )
        .bind(...args)
        .first<ScoreRow>(),
    ]);

    const myRank = Number(aheadRow?.ahead ?? 0) + 1;
    userEntry = toEntry(myRow, myRank, currentUserId);
    if (aboveDb) rivalAbove = toEntry(aboveDb, myRank - 1, currentUserId);
    if (belowDb) rivalBelow = toEntry(belowDb, myRank + 1, currentUserId);
  }

  const percentile =
    userEntry && totalPlayers > 0
      ? Math.max(1, Math.min(99, Math.ceil((userEntry.rank / totalPlayers) * 100)))
      : null;
  const nextRankGap =
    userEntry && rivalAbove ? Math.max(1, rivalAbove.score - userEntry.score) : null;

  return {
    boardKey,
    star2Threshold: bounds.star2Threshold,
    star3Threshold: bounds.star3Threshold,
    totalPlayers,
    podium: topEntries.slice(0, 3),
    topEntries,
    userEntry,
    rivalAbove,
    rivalBelow,
    percentile,
    nextRankGap,
    topTenScore: topEntries[Math.min(9, topEntries.length - 1)]?.score ?? 0,
    leaderScore: topEntries[0]?.score ?? 0,
    source: 'live' as const,
  };
}

// Per-board anti-cheat bounds. star thresholds are 0 for boards without a seeded level_bounds row
// (Daily Stitch) so clients fall back to their own sim-computed thresholds.
interface BoardBounds {
  pearls: number;
  maxScore: number;
  star2Threshold: number;
  star3Threshold: number;
}

// Daily Stitch worst case: 36 pearls, 6 colors, 4 layers, 3 Hearts (+2,000 early each), 2 Rainbows -> 125x ceiling.
const DAILY_BOUNDS: BoardBounds = { pearls: 36, maxScore: 72_000, star2Threshold: 0, star3Threshold: 0 };
// Hardcore 8x8 worst case (64 pearls, 6 colors, 4 layers, 3 Hearts, 2 Rainbows) with the +20% tuning margin.
const DEFAULT_FALLBACK_BOUNDS: BoardBounds = { pearls: 64, maxScore: 130_000, star2Threshold: 0, star3Threshold: 0 };
// Covers every board a long-time player can own (220 campaign + 24 Advent per year + one daily per day for years).
const MAX_SYNC_SCORES = 2000;
const D1_BATCH_CHUNK = 40;

interface IncomingScoreItem {
  boardKey?: unknown;
  score?: unknown;
  stars?: unknown;
  maxStreak?: unknown;
  cleanPct?: unknown;
}

interface CloudUserScoreRow {
  boardKey: string;
  score: number;
  stars: number;
  maxStreak: number;
  cleanPct: number;
  updatedAt: number;
}

async function getBoardBounds(env: Env, boardKey: string): Promise<BoardBounds> {
  if (boardKey.startsWith('daily:')) {
    return DAILY_BOUNDS;
  }
  const bound = await env.DB.prepare(
    `SELECT pearls, max_score, star2_threshold, star3_threshold FROM level_bounds WHERE board_key = ?1`,
  )
    .bind(boardKey)
    .first<{ pearls: number; max_score: number; star2_threshold: number; star3_threshold: number }>();
  if (bound) {
    return toBoardBounds(bound);
  }
  // Future-proof seasonal event fallback: event:christmas-2027:1 -> event:christmas:1
  const templateKey = resolveTemplateBoardKey(boardKey);
  if (templateKey) {
    const tpl = await env.DB.prepare(
      `SELECT pearls, max_score, star2_threshold, star3_threshold FROM level_bounds WHERE board_key = ?1`,
    )
      .bind(templateKey)
      .first<{ pearls: number; max_score: number; star2_threshold: number; star3_threshold: number }>();
    if (tpl) {
      return toBoardBounds(tpl);
    }
  }
  return DEFAULT_FALLBACK_BOUNDS;
}

function toBoardBounds(row: {
  pearls: number | bigint;
  max_score: number | bigint;
  star2_threshold?: number | bigint;
  star3_threshold?: number | bigint;
}): BoardBounds {
  return {
    pearls: Number(row.pearls),
    maxScore: Number(row.max_score),
    star2Threshold: Number(row.star2_threshold ?? 0),
    star3Threshold: Number(row.star3_threshold ?? 0),
  };
}

// level_bounds only changes on deploy/seed, so keep it per isolate for a short while instead of
// reading every row on each /api/me/sync. Keyed by the D1 binding so separate databases never mix.
const BOUNDS_CACHE_TTL_MS = 60_000;
const boundsCache = new WeakMap<object, { loadedAt: number; map: Map<string, BoardBounds> }>();

async function loadAllBoundsMap(env: Env): Promise<Map<string, BoardBounds>> {
  const cached = boundsCache.get(env.DB);
  if (cached && Date.now() - cached.loadedAt < BOUNDS_CACHE_TTL_MS) return cached.map;
  const map = await queryAllBoundsMap(env);
  boundsCache.set(env.DB, { loadedAt: Date.now(), map });
  return map;
}

async function queryAllBoundsMap(env: Env): Promise<Map<string, BoardBounds>> {
  const res = await env.DB.prepare(
    `SELECT board_key, pearls, max_score, star2_threshold, star3_threshold FROM level_bounds`,
  ).all<{
    board_key: string;
    pearls: number;
    max_score: number;
    star2_threshold: number;
    star3_threshold: number;
  }>();
  const map = new Map<string, BoardBounds>();
  for (const r of res.results ?? []) {
    map.set(r.board_key, toBoardBounds(r));
  }
  return map;
}

function buildUpsertScoreStmt(
  env: Env,
  boardKey: string,
  userId: string,
  score: number,
  stars: number,
  maxStreak: number,
  cleanPct: number,
  now: number,
): D1PreparedStatement {
  // Pure monotonic CRDT merge (Highest Score Wins + preserves best stars/streak/cleanPct regardless of sync order)
  return env.DB.prepare(
    `INSERT INTO scores (board_key, user_id, score, stars, max_streak, clean_pct, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT (board_key, user_id) DO UPDATE SET
       score = MAX(scores.score, excluded.score),
       stars = MAX(scores.stars, excluded.stars),
       max_streak = MAX(scores.max_streak, excluded.max_streak),
       clean_pct = MAX(scores.clean_pct, excluded.clean_pct),
       updated_at = CASE WHEN excluded.score > scores.score THEN excluded.updated_at ELSE scores.updated_at END
     WHERE excluded.score > scores.score
        OR excluded.stars > scores.stars
        OR excluded.max_streak > scores.max_streak
        OR excluded.clean_pct > scores.clean_pct`,
  ).bind(boardKey, userId, score, stars, maxStreak, cleanPct, now);
}

async function execBatched(env: Env, stmts: readonly D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < stmts.length; i += D1_BATCH_CHUNK) {
    const slice = stmts.slice(i, i + D1_BATCH_CHUNK);
    if (slice.length > 0) {
      await env.DB.batch(slice);
    }
  }
}

interface RejectedBulkScore {
  boardKey: string;
  reason: string;
}

async function buildBulkUpsertStatements(
  env: Env,
  userId: string,
  rawItems: unknown,
  now: number,
): Promise<{ stmts: D1PreparedStatement[]; rejected: RejectedBulkScore[] }> {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return { stmts: [], rejected: [] };
  const boundsMap = await loadAllBoundsMap(env);
  // Deduplicate incoming payload by boardKey keeping highest score/stars/streak
  const dedup = new Map<string, { score: number; stars: number; maxStreak: number; cleanPct: number }>();
  const rejected: RejectedBulkScore[] = [];

  for (const raw of rawItems.slice(0, MAX_SYNC_SCORES) as IncomingScoreItem[]) {
    if (typeof raw?.boardKey !== 'string' || !BOARD_KEY_RE.test(raw.boardKey)) {
      rejected.push({ boardKey: 'invalid', reason: 'invalid_board_key' });
      continue;
    }
    if (isBoardNotOpenYet(raw.boardKey, now)) {
      rejected.push({ boardKey: raw.boardKey, reason: 'board_not_open_yet' });
      continue;
    }
    const score = Math.floor(Number(raw.score));
    const stars = Math.floor(Number(raw.stars));
    const maxStreak = Math.floor(Number(raw.maxStreak));
    const cleanPct = Math.max(0, Math.min(100, Math.floor(Number(raw.cleanPct ?? 90))));
    const templateKey = resolveTemplateBoardKey(raw.boardKey);
    const bounds = raw.boardKey.startsWith('daily:')
      ? DAILY_BOUNDS
      : (boundsMap.get(raw.boardKey) ?? (templateKey ? boundsMap.get(templateKey) : undefined) ?? DEFAULT_FALLBACK_BOUNDS);
    if (!Number.isFinite(score) || score <= 0 || score > bounds.maxScore) {
      rejected.push({ boardKey: raw.boardKey, reason: 'score_out_of_bounds' });
      continue;
    }
    if (stars < 1 || stars > 3) {
      rejected.push({ boardKey: raw.boardKey, reason: 'invalid_stars' });
      continue;
    }
    if (maxStreak < 1 || maxStreak > bounds.pearls + 6) {
      rejected.push({ boardKey: raw.boardKey, reason: 'invalid_streak' });
      continue;
    }

    const prev = dedup.get(raw.boardKey);
    if (!prev) {
      dedup.set(raw.boardKey, { score, stars, maxStreak, cleanPct });
    } else {
      dedup.set(raw.boardKey, {
        score: Math.max(prev.score, score),
        stars: Math.max(prev.stars, stars),
        maxStreak: Math.max(prev.maxStreak, maxStreak),
        cleanPct: Math.max(prev.cleanPct, cleanPct),
      });
    }
  }

  const stmts: D1PreparedStatement[] = [];
  for (const [boardKey, s] of dedup.entries()) {
    stmts.push(buildUpsertScoreStmt(env, boardKey, userId, s.score, s.stars, s.maxStreak, s.cleanPct, now));
  }
  return { stmts, rejected };
}

async function fetchAllUserScores(env: Env, userId: string): Promise<CloudUserScoreRow[]> {
  const res = await env.DB.prepare(
    `SELECT board_key, score, stars, max_streak, clean_pct, updated_at
     FROM scores
     WHERE user_id = ?1`,
  )
    .bind(userId)
    .all<{
      board_key: string;
      score: number;
      stars: number;
      max_streak: number;
      clean_pct: number;
      updated_at: number;
    }>();

  return (res.results ?? []).map((r) => ({
    boardKey: r.board_key,
    score: Number(r.score),
    stars: Number(r.stars),
    maxStreak: Number(r.max_streak),
    cleanPct: Number(r.clean_pct),
    updatedAt: Number(r.updated_at),
  }));
}

async function fetchUserRankSummaries(
  env: Env,
  userId: string,
): Promise<{
  linkedDevices: number;
  summaries: Record<string, { rank: number; totalPlayers: number; percentile: number; tier: 'gold' | 'top' | 'ranked' }>;
}> {
  const rows = await env.DB.prepare(
    `SELECT
       my.board_key,
       my.score,
       (SELECT COUNT(*) FROM scores all_s WHERE all_s.board_key = my.board_key) AS total_players,
       (SELECT COUNT(*) FROM scores ahead
         WHERE ahead.board_key = my.board_key
           AND (
             ahead.score > my.score
             OR (ahead.score = my.score AND ahead.stars > my.stars)
             OR (ahead.score = my.score AND ahead.stars = my.stars AND ahead.max_streak > my.max_streak)
             OR (ahead.score = my.score AND ahead.stars = my.stars AND ahead.max_streak = my.max_streak AND ahead.updated_at < my.updated_at)
           )
       ) + 1 AS rank
     FROM scores my
     WHERE my.user_id = ?1`,
  )
    .bind(userId)
    .all<{ board_key: string; score: number; total_players: number; rank: number }>();

  const devCountRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM device_tokens WHERE user_id = ?1`)
    .bind(userId)
    .first<{ cnt: number }>();

  const summaries: Record<string, { rank: number; totalPlayers: number; percentile: number; tier: 'gold' | 'top' | 'ranked' }> = {};
  for (const r of rows.results ?? []) {
    const total = Math.max(1, Number(r.total_players));
    const rank = Math.max(1, Number(r.rank));
    const percentile = Math.max(1, Math.min(99, Math.ceil((rank / total) * 100)));
    const tier = rank <= 3 ? 'gold' : percentile <= 15 ? 'top' : 'ranked';
    summaries[r.board_key] = { rank, totalPlayers: total, percentile, tier };
  }

  return { linkedDevices: Number(devCountRow?.cnt ?? 1), summaries };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      // 1. Deep liveness & D1 health probe (also authoritative Cloudflare clock source for Seasonal Events)
      if (request.method === 'GET' && path === '/api/health') {
        const now = Date.now();
        try {
          const row = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM level_bounds`).first<{ cnt: number }>();
          return json(request, env, {
            ok: true,
            db: 'ok',
            apiVersion: API_VERSION,
            minClientVersion: MIN_WRITE_CLIENT_VERSION,
            boundsCount: Number(row?.cnt ?? 0),
            service: 'pearl-loom-leaderboard',
            serverTimeMs: now,
            ts: now,
          });
        } catch {
          logEvent('health_db_error');
          return json(
            request,
            env,
            {
              ok: false,
              db: 'error',
              apiVersion: API_VERSION,
              service: 'pearl-loom-leaderboard',
              serverTimeMs: now,
              ts: now,
            },
            503,
          );
        }
      }

      // 2. Zero-friction Anonymous Device Registration
      if (request.method === 'POST' && path === '/api/auth/anon') {
        const body = (await request.json().catch(() => ({}))) as {
          displayName?: unknown;
          avatarColor?: unknown;
          avatarSkin?: unknown;
          avatarFrame?: unknown;
          avatarEmblem?: unknown;
          platform?: unknown;
        };
        const now = Date.now();
        const userId = crypto.randomUUID();
        const token = randomTokenHex(32);
        const tokenHash = await sha256Hex(token);
        const displayName = sanitizeDisplayName(body.displayName);
        const emptyOwned = new Set<string>();
        const avatarSkin = resolveCosmeticSlot(body.avatarSkin, 'skin-', emptyOwned, 'skin-amber');
        const avatarFrame = resolveCosmeticSlot(body.avatarFrame, 'frame-', emptyOwned, 'frame-none');
        const avatarEmblem = resolveCosmeticSlot(body.avatarEmblem, 'emblem-', emptyOwned, 'emblem-initials');
        const avatarColor =
          SKIN_HEX_MAP[avatarSkin] ?? sanitizeAvatarColor(body.avatarColor);
        const platform = typeof body.platform === 'string' ? body.platform.slice(0, 24) : 'web';

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO users (user_id, display_name, avatar_color, avatar_skin, avatar_frame, avatar_emblem, owned_cosmetics, last_submit_ms, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, '[]', 0, ?7, ?7)`,
          ).bind(userId, displayName, avatarColor, avatarSkin, avatarFrame, avatarEmblem, now),
          env.DB.prepare(
            `INSERT INTO device_tokens (token_hash, user_id, platform, created_at, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, ?4)`,
          ).bind(tokenHash, userId, platform, now),
        ]);

        return json(
          request,
          env,
          {
            userId,
            token,
            displayName,
            avatarColor,
            avatarSkin,
            avatarFrame,
            avatarEmblem,
            ownedCosmetics: [],
            linkedDevices: 1,
          },
          201,
        );
      }

      // 3. Generate single-use 15-minute 8-char Sync Code (Safari-native cross-device linking)
      if (request.method === 'POST' && path === '/api/auth/sync-code') {
        const user = await authenticate(request, env);
        if (!user) return json(request, env, { error: 'unauthorized' }, 401);

        const now = Date.now();
        const expiresAt = now + SYNC_CODE_TTL_MS;
        const code = generateSyncCode();
        const codeHash = await sha256Hex(code);

        await env.DB.batch([
          env.DB.prepare(`DELETE FROM link_codes WHERE user_id = ?1 OR expires_at < ?2`).bind(user.userId, now),
          env.DB.prepare(
            `INSERT INTO link_codes (code_hash, user_id, expires_at, used_at, created_at)
             VALUES (?1, ?2, ?3, NULL, ?4)`,
          ).bind(codeHash, user.userId, expiresAt, now),
        ]);

        return json(request, env, { code, expiresAt });
      }

      // 4. Link another device using a Sync Code + full bi-directional Highest-Score-Wins merge
      if (request.method === 'POST' && path === '/api/auth/link') {
        const outdated = rejectOutdatedClient(request, env);
        if (outdated) return outdated;
        const body = (await request.json().catch(() => ({}))) as {
          code?: unknown;
          platform?: unknown;
          localScores?: IncomingScoreItem[];
          ownedCosmetics?: unknown;
          avatarSkin?: unknown;
          avatarFrame?: unknown;
          avatarEmblem?: unknown;
          avatarColor?: unknown;
        };
        const normalized = normalizeSyncCode(body.code);
        if (!normalized) return json(request, env, { error: 'invalid_code_format' }, 400);

        const now = Date.now();
        const codeHash = await sha256Hex(normalized);
        const codeRow = await env.DB.prepare(
          `SELECT code_hash, user_id, expires_at, used_at FROM link_codes WHERE code_hash = ?1`,
        )
          .bind(codeHash)
          .first<{ code_hash: string; user_id: string; expires_at: number; used_at: number | null }>();

        if (!codeRow || codeRow.used_at !== null || codeRow.expires_at < now) {
          return json(request, env, { error: 'code_invalid_or_expired' }, 400);
        }

        const targetUser = await env.DB.prepare(
          `SELECT user_id, display_name, avatar_color, avatar_skin, avatar_frame, avatar_emblem, owned_cosmetics
           FROM users WHERE user_id = ?1`,
        )
          .bind(codeRow.user_id)
          .first<{
            user_id: string;
            display_name: string;
            avatar_color: string;
            avatar_skin: string;
            avatar_frame: string;
            avatar_emblem: string;
            owned_cosmetics: string;
          }>();
        if (!targetUser) return json(request, env, { error: 'account_not_found' }, 404);

        const token = randomTokenHex(32);
        const tokenHash = await sha256Hex(token);
        const platform = typeof body.platform === 'string' ? body.platform.slice(0, 24) : 'web';

        await env.DB.batch([
          env.DB.prepare(`UPDATE link_codes SET used_at = ?1 WHERE code_hash = ?2`).bind(now, codeHash),
          env.DB.prepare(
            `INSERT INTO device_tokens (token_hash, user_id, platform, created_at, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, ?4)`,
          ).bind(tokenHash, targetUser.user_id, platform, now),
        ]);

        // Merge ALL up to 320 validated local scores (Highest Score Wins + Always Add Unplayed Levels)
        const { stmts: upsertStmts, rejected } = await buildBulkUpsertStatements(
          env,
          targetUser.user_id,
          body.localScores,
          now,
        );
        if (rejected.length > 0) {
          logEvent('sync_score_rejected', {
            endpoint: '/api/auth/link',
            count: rejected.length,
            sampleBoardKey: rejected[0].boardKey,
            sampleReason: rejected[0].reason,
          });
        }
        if (upsertStmts.length > 0) {
          await execBatched(env, upsertStmts);
        }

        const earnedStars = await fetchUserEarnedStars(env, targetUser.user_id);
        const existingOwned = parseOwnedCosmeticsJson(targetUser.owned_cosmetics);
        const mergedOwned = mergeOwnedCosmetics(existingOwned, body.ownedCosmetics, earnedStars);
        const ownedSet = new Set(mergedOwned);

        const avatarSkin = resolveCosmeticSlot(
          targetUser.avatar_skin || body.avatarSkin,
          'skin-',
          ownedSet,
          'skin-amber',
        );
        const avatarFrame = resolveCosmeticSlot(
          targetUser.avatar_frame || body.avatarFrame,
          'frame-',
          ownedSet,
          'frame-none',
        );
        const avatarEmblem = resolveCosmeticSlot(
          targetUser.avatar_emblem || body.avatarEmblem,
          'emblem-',
          ownedSet,
          'emblem-initials',
        );
        const avatarColor = SKIN_HEX_MAP[avatarSkin] ?? targetUser.avatar_color;

        await env.DB.prepare(
          `UPDATE users SET avatar_color = ?1, avatar_skin = ?2, avatar_frame = ?3, avatar_emblem = ?4, owned_cosmetics = ?5, updated_at = ?6 WHERE user_id = ?7`,
        )
          .bind(
            avatarColor,
            avatarSkin,
            avatarFrame,
            avatarEmblem,
            JSON.stringify(mergedOwned),
            now,
            targetUser.user_id,
          )
          .run();

        const [scores, rankInfo] = await Promise.all([
          fetchAllUserScores(env, targetUser.user_id),
          fetchUserRankSummaries(env, targetUser.user_id),
        ]);

        return json(request, env, {
          userId: targetUser.user_id,
          token,
          displayName: targetUser.display_name,
          avatarColor,
          avatarSkin,
          avatarFrame,
          avatarEmblem,
          ownedCosmetics: mergedOwned,
          linkedDevices: rankInfo.linkedDevices,
          mergedCount: upsertStmts.length,
          rejectedCount: rejected.length,
          scores,
          summaries: rankInfo.summaries,
        });
      }

      // 5. Bi-Directional Cloud Sync (backfills pre-update scores + pulls levels, higher PBs & cosmetics)
      if (request.method === 'POST' && path === '/api/me/sync') {
        const outdated = rejectOutdatedClient(request, env);
        if (outdated) return outdated;
        const user = await authenticate(request, env);
        if (!user) return json(request, env, { error: 'unauthorized' }, 401);

        const body = (await request.json().catch(() => ({}))) as {
          displayName?: unknown;
          avatarColor?: unknown;
          avatarSkin?: unknown;
          avatarFrame?: unknown;
          avatarEmblem?: unknown;
          ownedCosmetics?: unknown;
          scores?: IncomingScoreItem[];
        };
        const now = Date.now();

        let displayName = user.displayName;
        if (typeof body.displayName === 'string') {
          const candidate = sanitizeDisplayName(body.displayName);
          if (displayName === 'You' && candidate !== 'You') {
            displayName = candidate;
          }
        }

        const { stmts: upsertStmts, rejected } = await buildBulkUpsertStatements(env, user.userId, body.scores, now);
        if (rejected.length > 0) {
          logEvent('sync_score_rejected', {
            endpoint: '/api/me/sync',
            count: rejected.length,
            sampleBoardKey: rejected[0].boardKey,
            sampleReason: rejected[0].reason,
          });
        }
        if (upsertStmts.length > 0) {
          await execBatched(env, upsertStmts);
        }

        const earnedStars = await fetchUserEarnedStars(env, user.userId);
        const mergedOwned = mergeOwnedCosmetics(user.ownedCosmetics, body.ownedCosmetics, earnedStars);
        const ownedSet = new Set(mergedOwned);

        const avatarSkin =
          typeof body.avatarSkin === 'string' && body.avatarSkin.length > 0
            ? resolveCosmeticSlot(body.avatarSkin, 'skin-', ownedSet, user.avatarSkin || '')
            : user.avatarSkin;
        const avatarFrame =
          typeof body.avatarFrame === 'string' && body.avatarFrame.length > 0
            ? resolveCosmeticSlot(body.avatarFrame, 'frame-', ownedSet, user.avatarFrame)
            : user.avatarFrame;
        const avatarEmblem =
          typeof body.avatarEmblem === 'string' && body.avatarEmblem.length > 0
            ? resolveCosmeticSlot(body.avatarEmblem, 'emblem-', ownedSet, user.avatarEmblem)
            : user.avatarEmblem;
        const avatarColor =
          SKIN_HEX_MAP[avatarSkin] ??
          (body.avatarColor ? sanitizeAvatarColor(body.avatarColor) : user.avatarColor);

        // Skip the write when nothing changed (the common case for a routine foreground sync).
        const ownedJson = JSON.stringify(mergedOwned);
        const profileChanged =
          displayName !== user.displayName ||
          avatarColor !== user.avatarColor ||
          avatarSkin !== user.avatarSkin ||
          avatarFrame !== user.avatarFrame ||
          avatarEmblem !== user.avatarEmblem ||
          ownedJson !== JSON.stringify(user.ownedCosmetics);
        if (profileChanged) {
          await env.DB.prepare(
            `UPDATE users SET display_name = ?1, avatar_color = ?2, avatar_skin = ?3, avatar_frame = ?4, avatar_emblem = ?5, owned_cosmetics = ?6, updated_at = ?7 WHERE user_id = ?8`,
          )
            .bind(displayName, avatarColor, avatarSkin, avatarFrame, avatarEmblem, ownedJson, now, user.userId)
            .run();
        }

        const [scores, rankInfo] = await Promise.all([
          fetchAllUserScores(env, user.userId),
          fetchUserRankSummaries(env, user.userId),
        ]);

        return json(request, env, {
          displayName,
          avatarColor,
          avatarSkin,
          avatarFrame,
          avatarEmblem,
          ownedCosmetics: mergedOwned,
          linkedDevices: rankInfo.linkedDevices,
          mergedCount: upsertStmts.length,
          rejectedCount: rejected.length,
          scores,
          summaries: rankInfo.summaries,
        });
      }

      // 6. Update Display Name & Cosmetics Profile (instantly reflected across all 220+ boards via join)
      if (request.method === 'PATCH' && path === '/api/me/profile') {
        const user = await authenticate(request, env);
        if (!user) return json(request, env, { error: 'unauthorized' }, 401);

        const body = (await request.json().catch(() => ({}))) as {
          displayName?: unknown;
          avatarColor?: unknown;
          avatarSkin?: unknown;
          avatarFrame?: unknown;
          avatarEmblem?: unknown;
          ownedCosmetics?: unknown;
        };
        const displayName =
          typeof body.displayName === 'string' && body.displayName.trim().length > 0
            ? sanitizeDisplayName(body.displayName)
            : user.displayName;
        const now = Date.now();

        const earnedStars = await fetchUserEarnedStars(env, user.userId);
        const mergedOwned = mergeOwnedCosmetics(user.ownedCosmetics, body.ownedCosmetics, earnedStars);
        const ownedSet = new Set(mergedOwned);

        const avatarSkin =
          typeof body.avatarSkin === 'string'
            ? resolveCosmeticSlot(body.avatarSkin, 'skin-', ownedSet, user.avatarSkin || '')
            : user.avatarSkin;
        const avatarFrame =
          typeof body.avatarFrame === 'string'
            ? resolveCosmeticSlot(body.avatarFrame, 'frame-', ownedSet, user.avatarFrame)
            : user.avatarFrame;
        const avatarEmblem =
          typeof body.avatarEmblem === 'string'
            ? resolveCosmeticSlot(body.avatarEmblem, 'emblem-', ownedSet, user.avatarEmblem)
            : user.avatarEmblem;
        const avatarColor =
          SKIN_HEX_MAP[avatarSkin] ??
          (body.avatarColor ? sanitizeAvatarColor(body.avatarColor) : user.avatarColor);

        await env.DB.prepare(
          `UPDATE users SET display_name = ?1, avatar_color = ?2, avatar_skin = ?3, avatar_frame = ?4, avatar_emblem = ?5, owned_cosmetics = ?6, updated_at = ?7 WHERE user_id = ?8`,
        )
          .bind(
            displayName,
            avatarColor,
            avatarSkin,
            avatarFrame,
            avatarEmblem,
            JSON.stringify(mergedOwned),
            now,
            user.userId,
          )
          .run();

        const devCountRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM device_tokens WHERE user_id = ?1`)
          .bind(user.userId)
          .first<{ cnt: number }>();

        return json(request, env, {
          displayName,
          avatarColor,
          avatarSkin,
          avatarFrame,
          avatarEmblem,
          ownedCosmetics: mergedOwned,
          linkedDevices: Number(devCountRow?.cnt ?? 1),
        });
      }

      // 7. Batch Rank Summaries for Level Select (1 single request instead of 55 N+1 queries!)
      if (request.method === 'GET' && path === '/api/me/ranks') {
        const user = await authenticate(request, env);
        if (!user) return json(request, env, { error: 'unauthorized' }, 401);

        const rankInfo = await fetchUserRankSummaries(env, user.userId);
        return json(request, env, {
          displayName: user.displayName,
          linkedDevices: rankInfo.linkedDevices,
          summaries: rankInfo.summaries,
        });
      }

      // 8. Fetch Top-50 Leaderboard + Podium + Neighbor Rivals for a single level/daily
      if (request.method === 'GET' && path.startsWith('/api/boards/')) {
        const boardKey = decodeURIComponent(path.slice('/api/boards/'.length));
        if (!BOARD_KEY_RE.test(boardKey)) {
          return json(request, env, { error: 'invalid_board_key' }, 400);
        }
        const user = await authenticate(request, env);
        const payload = await buildBoardPayload(env, boardKey, user?.userId ?? null);
        return json(request, env, payload);
      }

      // 9. Submit Score (Tier 1 Pragmatic Security Guard + Monotonic PB Upsert)
      if (request.method === 'POST' && path === '/api/scores') {
        const outdated = rejectOutdatedClient(request, env);
        if (outdated) return outdated;
        const user = await authenticate(request, env);
        if (!user) return json(request, env, { error: 'unauthorized' }, 401);

        const now = Date.now();
        if (now - user.lastSubmitMs < RATE_LIMIT_MS) {
          logEvent('rate_limited', { boardKey: 'unknown' });
          return json(request, env, { error: 'rate_limited', retryAfterMs: RATE_LIMIT_MS }, 429);
        }

        const body = (await request.json().catch(() => ({}))) as {
          boardKey?: unknown;
          score?: unknown;
          stars?: unknown;
          maxStreak?: unknown;
          cleanPct?: unknown;
          durationMs?: unknown;
          displayName?: unknown;
          avatarColor?: unknown;
          avatarSkin?: unknown;
          avatarFrame?: unknown;
          avatarEmblem?: unknown;
        };

        const boardKey = typeof body.boardKey === 'string' ? body.boardKey : '';
        if (!BOARD_KEY_RE.test(boardKey)) {
          logEvent('score_rejected', { reason: 'invalid_board_key' });
          return json(request, env, { error: 'invalid_board_key' }, 400);
        }
        if (isBoardNotOpenYet(boardKey, Date.now())) {
          logEvent('score_rejected', { reason: 'board_not_open_yet', boardKey });
          return json(request, env, { error: 'board_not_open_yet' }, 400);
        }

        const score = Math.floor(Number(body.score));
        const stars = Math.floor(Number(body.stars));
        const maxStreak = Math.floor(Number(body.maxStreak));
        const cleanPct = Math.floor(Number(body.cleanPct ?? 90));
        const durationMs = Math.floor(Number(body.durationMs ?? 15_000));
        const bounds = await getBoardBounds(env, boardKey);

        // Tier 1 Physics & Plausibility Guard
        if (!Number.isFinite(score) || score <= 0 || score > bounds.maxScore) {
          logEvent('score_rejected', { reason: 'score_out_of_bounds', boardKey, score, maxAllowed: bounds.maxScore });
          return json(request, env, { error: 'score_out_of_bounds', maxAllowed: bounds.maxScore }, 400);
        }
        if (stars < 1 || stars > 3) {
          logEvent('score_rejected', { reason: 'invalid_stars', boardKey, stars });
          return json(request, env, { error: 'invalid_stars' }, 400);
        }
        if (maxStreak < 1 || maxStreak > bounds.pearls + 6) {
          logEvent('score_rejected', { reason: 'invalid_streak', boardKey, maxStreak });
          return json(request, env, { error: 'invalid_streak' }, 400);
        }
        if (cleanPct < 0 || cleanPct > 100) {
          logEvent('score_rejected', { reason: 'invalid_clean_pct', boardKey, cleanPct });
          return json(request, env, { error: 'invalid_clean_pct' }, 400);
        }
        const minDurationMs = Math.max(1_000, bounds.pearls * 65);
        if (!Number.isFinite(durationMs) || durationMs < minDurationMs) {
          logEvent('score_rejected', { reason: 'implausible_duration', boardKey, durationMs, minDurationMs });
          return json(request, env, { error: 'implausible_duration' }, 400);
        }

        // Capture previous rank before upsert so client can show accurate ▲ +N climb!
        let previousRank: number | null = null;
        const prevRow = await env.DB.prepare(
          `SELECT score, stars, max_streak, updated_at FROM scores WHERE board_key = ?1 AND user_id = ?2`,
        )
          .bind(boardKey, user.userId)
          .first<{ score: number; stars: number; max_streak: number; updated_at: number }>();

        if (prevRow) {
          const prevAhead = await env.DB.prepare(
            `SELECT COUNT(*) AS ahead FROM scores WHERE board_key = ?1 AND (
              score > ?2
              OR (score = ?2 AND stars > ?3)
              OR (score = ?2 AND stars = ?3 AND max_streak > ?4)
              OR (score = ?2 AND stars = ?3 AND max_streak = ?4 AND updated_at < ?5)
            )`,
          )
            .bind(boardKey, prevRow.score, prevRow.stars, prevRow.max_streak, prevRow.updated_at)
            .first<{ ahead: number }>();
          previousRank = Number(prevAhead?.ahead ?? 0) + 1;
        }

        const displayName = body.displayName ? sanitizeDisplayName(body.displayName) : user.displayName;
        const ownedSet = new Set(user.ownedCosmetics);
        const avatarSkin =
          typeof body.avatarSkin === 'string' && body.avatarSkin.length > 0
            ? resolveCosmeticSlot(body.avatarSkin, 'skin-', ownedSet, user.avatarSkin || '')
            : user.avatarSkin;
        const avatarFrame =
          typeof body.avatarFrame === 'string' && body.avatarFrame.length > 0
            ? resolveCosmeticSlot(body.avatarFrame, 'frame-', ownedSet, user.avatarFrame)
            : user.avatarFrame;
        const avatarEmblem =
          typeof body.avatarEmblem === 'string' && body.avatarEmblem.length > 0
            ? resolveCosmeticSlot(body.avatarEmblem, 'emblem-', ownedSet, user.avatarEmblem)
            : user.avatarEmblem;
        const avatarColor =
          SKIN_HEX_MAP[avatarSkin] ??
          (user.avatarSkin ? user.avatarColor : body.avatarColor ? sanitizeAvatarColor(body.avatarColor) : user.avatarColor);

        await env.DB.batch([
          env.DB.prepare(
            `UPDATE users SET display_name = ?1, avatar_color = ?2, avatar_skin = ?3, avatar_frame = ?4, avatar_emblem = ?5, last_submit_ms = ?6, updated_at = ?6 WHERE user_id = ?7`,
          ).bind(displayName, avatarColor, avatarSkin, avatarFrame, avatarEmblem, now, user.userId),
          buildUpsertScoreStmt(env, boardKey, user.userId, score, stars, maxStreak, cleanPct, now),
        ]);

        const payload = await buildBoardPayload(env, boardKey, user.userId, bounds);
        const rankDelta =
          previousRank !== null && payload.userEntry ? Math.max(0, previousRank - payload.userEntry.rank) : null;

        return json(request, env, {
          ...payload,
          previousRank,
          rankDelta,
        });
      }

      // 10. Submit Player Feedback / Bug Report (stored in D1, synced daily to GitHub Issues)
      if (request.method === 'POST' && path === '/api/feedback') {
        const body = (await request.json().catch(() => ({}))) as {
          category?: unknown;
          message?: unknown;
          displayName?: unknown;
          appVersion?: unknown;
          screen?: unknown;
          levelKey?: unknown;
          platform?: unknown;
          diagnostics?: unknown;
        };

        const rawCat = typeof body.category === 'string' ? body.category.trim().toLowerCase() : 'feedback';
        const category = rawCat === 'bug' || rawCat === 'idea' || rawCat === 'feedback' ? rawCat : 'feedback';
        const message =
          typeof body.message === 'string'
            ? body.message.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim()
            : '';

        if (message.length < 5) {
          return json(request, env, { error: 'message_too_short' }, 400);
        }
        if (message.length > 1500) {
          return json(request, env, { error: 'message_too_long' }, 400);
        }

        const user = await authenticate(request, env);
        const clientIdentity = user?.userId ?? request.headers.get('CF-Connecting-IP') ?? 'anonymous';
        const clientHash = await sha256Hex(`feedback:${clientIdentity}`);
        const now = Date.now();

        const recentRow = await env.DB.prepare(
          `SELECT created_at FROM feedback_reports WHERE client_hash = ?1 ORDER BY created_at DESC LIMIT 1`,
        )
          .bind(clientHash)
          .first<{ created_at: number }>();

        if (recentRow && now - Number(recentRow.created_at) < 60_000) {
          logEvent('feedback_rate_limited', { reason: 'cooldown_60s' });
          return json(request, env, { error: 'rate_limited', retryAfterSec: 60 }, 429);
        }

        const dayCountRow = await env.DB.prepare(
          `SELECT COUNT(*) AS cnt FROM feedback_reports WHERE client_hash = ?1 AND created_at > ?2`,
        )
          .bind(clientHash, now - 86_400_000)
          .first<{ cnt: number }>();

        if (Number(dayCountRow?.cnt ?? 0) >= 8) {
          logEvent('feedback_rate_limited', { reason: 'daily_cap' });
          return json(request, env, { error: 'daily_limit_reached' }, 429);
        }

        const cleanMeta = (v: unknown, maxLen: number): string =>
          typeof v === 'string' ? v.replace(/[\r\n\t\x00-\x1f\x7f]/g, ' ').trim().slice(0, maxLen) : '';

        const displayName = user?.displayName ?? sanitizeDisplayName(body.displayName);
        const appVersion = cleanMeta(body.appVersion, 32);
        const screen = cleanMeta(body.screen, 32);
        const levelKey = cleanMeta(body.levelKey, 48);
        const platform = cleanMeta(body.platform, 32) || 'web';
        const userAgent = cleanMeta(request.headers.get('User-Agent') ?? '', 240);

        let diagnosticsJson = '{}';
        if (body.diagnostics && typeof body.diagnostics === 'object' && !Array.isArray(body.diagnostics)) {
          try {
            const rawDiag = JSON.stringify(body.diagnostics);
            diagnosticsJson = rawDiag.length <= 2048 ? rawDiag : '{}';
          } catch {
            diagnosticsJson = '{}';
          }
        }

        const id = crypto.randomUUID();
        await env.DB.prepare(
          `INSERT INTO feedback_reports (
             id, user_id, client_hash, category, message, display_name,
             app_version, screen, level_key, platform, user_agent, diagnostics_json,
             status, created_at
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'pending', ?13)`,
        )
          .bind(
            id,
            user?.userId ?? null,
            clientHash,
            category,
            message,
            displayName,
            appVersion,
            screen,
            levelKey,
            platform,
            userAgent,
            diagnosticsJson,
            now,
          )
          .run();

        logEvent('feedback_submitted', { category, platform });
        return json(request, env, { ok: true, id, status: 'pending' }, 201);
      }

      // 11. Client error telemetry (deduplicated in D1, synced daily to GitHub Issues)
      if (request.method === 'POST' && path === '/api/client-error') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const kind = cleanErrorText(body.kind, 24);
        const message = cleanErrorText(body.message, 300);
        if (!CLIENT_ERROR_KINDS.has(kind) || message.length === 0) {
          return json(request, env, { error: 'invalid_report' }, 400);
        }

        const now = Date.now();
        const clientKey = await sha256Hex(`client-error:${request.headers.get('CF-Connecting-IP') ?? 'anonymous'}`);
        if (!allowErrorReport(clientKey, now)) {
          logEvent('client_error_rate_limited', { kind });
          return json(request, env, { error: 'rate_limited' }, 429);
        }

        const stored = await recordError(
          env,
          {
            kind,
            message,
            stack: cleanErrorText(body.stack, 2000),
            appVersion: cleanErrorText(body.appVersion, 32),
            platform: cleanErrorText(body.platform, 32) || 'web',
            userAgent: cleanErrorText(request.headers.get('User-Agent') ?? '', 240),
            screen: cleanErrorText(body.screen, 32),
          },
          now,
        );
        logEvent('client_error_reported', { kind, stored });
        return json(request, env, { ok: true, stored }, 202);
      }

      return json(request, env, { error: 'not_found' }, 404);
    } catch (err) {
      logEvent('internal_error', { path, message: err instanceof Error ? err.message : 'unknown' });
      try {
        await recordError(env, {
          kind: 'worker',
          message: `${request.method} ${path}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300),
          stack: err instanceof Error ? (err.stack ?? '').slice(0, 2000) : '',
          appVersion: `api-v${API_VERSION}`,
          platform: 'worker',
          userAgent: '',
          screen: '',
        });
      } catch {
        // Telemetry must never turn a 500 into something worse (e.g. D1 itself is down).
      }
      return json(request, env, { error: 'internal_error' }, 500);
    }
  },
};
