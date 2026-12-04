import { getActiveLocale, t } from './i18n';
import type { RemoteLevelDef } from './levels';

const CLOCK_STORAGE_KEY = 'pearl-loom-server-clock-v1';

const MONTH_SHORT_NAMES_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const MONTH_SHORT_NAMES_DE = [
  'Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun',
  'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez',
] as const;

export interface SeasonalEventDef {
  index: number;
  id: string;
  name: string;
  shortName: string;
  subtitle: string;
  themeId: number;
  activeMonth: number; // 1..12 (12 = December)
  levels: readonly RemoteLevelDef[];
}

export interface ServerClockInfo {
  synced: boolean;
  offsetMs: number;
  syncedAt: number | null;
  source: 'override' | 'cloudflare' | 'device';
}

interface PersistedClockState {
  offsetMs: number;
  syncedAt: number;
}

let cachedOffsetMs = 0;
let cachedSyncedAt: number | null = null;
let loadedFromStorage = false;
let calendarOverrideMs: number | null = null;

function ensureClockLoaded(): void {
  if (loadedFromStorage) return;
  loadedFromStorage = true;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(CLOCK_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<PersistedClockState>;
    if (typeof parsed.offsetMs === 'number' && Number.isFinite(parsed.offsetMs)) {
      cachedOffsetMs = parsed.offsetMs;
    }
    if (typeof parsed.syncedAt === 'number' && Number.isFinite(parsed.syncedAt)) {
      cachedSyncedAt = parsed.syncedAt;
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Updates the authoritative Cloudflare edge clock offset from any Worker response (`X-Server-Time` or `/api/health`).
 * Prevents casual local clock tampering while gracefully preserving offline functionality.
 */
export function recordCloudflareServerTime(serverTimeMs: number, nowLocalMs = Date.now()): void {
  if (!Number.isFinite(serverTimeMs) || serverTimeMs < 1_700_000_000_000 || serverTimeMs > 4_102_444_800_000) {
    return;
  }
  ensureClockLoaded();
  cachedOffsetMs = Math.round(serverTimeMs - nowLocalMs);
  cachedSyncedAt = nowLocalMs;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(
        CLOCK_STORAGE_KEY,
        JSON.stringify({ offsetMs: cachedOffsetMs, syncedAt: cachedSyncedAt }),
      );
    }
  } catch {
    // ignore quota errors
  }
}

/** Deterministic calendar override for automated testing (`'2026-12-01'`, `'2026-07-15'`, or `null` to restore real clock). */
export function setCalendarDateOverride(isoDate: string | null): void {
  if (!isoDate) {
    calendarOverrideMs = null;
    return;
  }
  // Parse YYYY-MM-DD at local noon to avoid midnight timezone boundary drift during tests
  const m = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
    calendarOverrideMs = dt.getTime();
    return;
  }
  const parsed = Date.parse(isoDate);
  calendarOverrideMs = Number.isFinite(parsed) ? parsed : null;
}

export function getTrustedNow(): Date {
  if (calendarOverrideMs !== null) {
    return new Date(calendarOverrideMs);
  }
  ensureClockLoaded();
  return new Date(Date.now() + cachedOffsetMs);
}

export function getServerClockInfo(): ServerClockInfo {
  if (calendarOverrideMs !== null) {
    return { synced: true, offsetMs: 0, syncedAt: calendarOverrideMs, source: 'override' };
  }
  ensureClockLoaded();
  return {
    synced: cachedSyncedAt !== null,
    offsetMs: cachedOffsetMs,
    syncedAt: cachedSyncedAt,
    source: cachedSyncedAt !== null ? 'cloudflare' : 'device',
  };
}

/** Resets in-memory clock cache (used by unit tests). */
export function resetServerClockForTests(): void {
  cachedOffsetMs = 0;
  cachedSyncedAt = null;
  loadedFromStorage = false;
  calendarOverrideMs = null;
}

/** Returns true when the seasonal event is currently in its featured calendar month (e.g., December for Christmas). */
export function isSeasonalEventInSeason(ev: Pick<SeasonalEventDef, 'activeMonth'>, now = getTrustedNow()): boolean {
  return now.getMonth() + 1 === ev.activeMonth;
}

/**
 * Returns how many Advent days are unlocked for `ev` at `now`:
 * - In-season (December): unlocks 1 day per calendar date (`Dec 1 -> 1`, `Dec 2 -> 2`, ..., `Dec 24-31 -> 24`).
 * - Off-season (Jan-Nov): 0. The event is December-only, so it can't be replayed (or farmed for stars) the rest of the year.
 */
export function getUnlockedEventDayCount(
  ev: Pick<SeasonalEventDef, 'activeMonth' | 'levels'>,
  now = getTrustedNow(),
): number {
  const total = ev.levels.length;
  if (total <= 0) return 0;
  if (!isSeasonalEventInSeason(ev, now)) {
    return 0;
  }
  return Math.max(1, Math.min(total, now.getDate()));
}

/** Advent doors unlock purely by calendar date (no need to beat earlier days first!). */
export function isEventDayUnlocked(
  ev: Pick<SeasonalEventDef, 'activeMonth' | 'levels'>,
  day: number,
  now = getTrustedNow(),
): boolean {
  if (!Number.isInteger(day) || day < 1 || day > ev.levels.length) return false;
  return day <= getUnlockedEventDayCount(ev, now);
}

/** Future-proof yearly edition number for leaderboards & completion history (e.g., 2026, 2027...). */
export function getEventEditionYear(now = getTrustedNow()): number {
  return Math.max(2025, Math.min(2099, now.getFullYear()));
}

/** Storage key inside EmbroideryGalleryStore.completedEvents (e.g., `"christmas-2026:1"`). */
export function formatEventStorageKey(eventId: string, editionYear: number, day: number): string {
  return `${eventId}-${editionYear}:${day}`;
}

/** Future-proof Cloudflare Leaderboard board_key (e.g., `"event:christmas-2026:1"`). */
export function formatEventBoardKey(eventId: string, editionYear: number, day: number): string {
  return `event:${eventId}-${editionYear}:${day}`;
}

/** Parses `"event:christmas-2026:1"` (or legacy template `"event:christmas:1"`) into structured parts. */
export function parseEventBoardKey(
  boardKey: string,
): { eventId: string; editionYear: number | null; day: number } | null {
  const m = boardKey.match(/^event:([a-z0-9_]{2,16})(?:-(20[2-9][0-9]))?:([1-9]|[1-9][0-9])$/);
  if (!m) return null;
  const day = Number(m[3]);
  if (!Number.isInteger(day) || day < 1 || day > 99) return null;
  return {
    eventId: m[1],
    editionYear: m[2] ? Number(m[2]) : null,
    day,
  };
}

export function formatEventUnlockLabel(ev: Pick<SeasonalEventDef, 'activeMonth'>, day: number): string {
  const idx = Math.max(1, Math.min(12, ev.activeMonth)) - 1;
  const monthNames = getActiveLocale() === 'de' ? MONTH_SHORT_NAMES_DE : MONTH_SHORT_NAMES_EN;
  const monthName = monthNames[idx] ?? 'Dec';
  return t('events.unlocksOn', { month: monthName, day });
}

/**
 * Returns milliseconds remaining until the next seasonal stage opens (local midnight of next day),
 * or `null` when off-season or all stages are already unlocked.
 */
export function getMsUntilNextEventDay(
  ev: Pick<SeasonalEventDef, 'activeMonth' | 'levels'>,
  now = getTrustedNow(),
): number | null {
  if (!isSeasonalEventInSeason(ev, now)) return null;
  if (getUnlockedEventDayCount(ev, now) >= ev.levels.length) return null;
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, nextMidnight.getTime() - now.getTime());
}

/** Formats remaining milliseconds as zero-padded `HH:MM` (rounded up to whole minutes, min `00:01`). */
export function formatRemainingHoursMinutes(remainingMs: number): string {
  const totalMinutes = Math.max(1, Math.ceil(Math.max(0, remainingMs) / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function getSeasonalEventTierLabel(day: number, lvl: { noBlockers?: boolean; boardShape?: number; difficulty: number; maxHearts?: number; maxRainbows?: number; maxHidden?: number; maxLocked?: number }): string {
  if (day === 2 && (lvl.maxHearts ?? 0) > 0) return t('tier.heartIntro');
  if (day === 9 && (lvl.maxRainbows ?? 0) > 0 && (lvl.maxHearts ?? 0) === 0) return t('tier.rainbowIntro');
  if (day === 13 && (lvl.maxHidden ?? 0) > 0 && (lvl.maxHearts ?? 0) === 0) return t('tier.hiddenIntro');
  if (day === 17 && (lvl.maxLocked ?? 0) > 0 && (lvl.maxHearts ?? 0) === 0) return t('tier.lockedIntro');
  if (day === 24) return t('tier.finale');
  if (lvl.noBlockers || lvl.difficulty <= 0) return t('tier.warmUp');
  if (lvl.boardShape && lvl.boardShape > 0) return t('tier.funShape');
  if (lvl.difficulty <= 2) return t('tier.easy');
  if (lvl.difficulty <= 4) return t('tier.medium');
  if (lvl.difficulty <= 6) return t('tier.challenging');
  if (lvl.difficulty <= 8) return t('tier.hard');
  if (lvl.difficulty <= 10) return t('tier.expert');
  return t('tier.masterpiece');
}
