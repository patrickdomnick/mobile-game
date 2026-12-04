declare const __APP_VERSION__: string | undefined;

import type { LeaderboardConfig } from './config';
import { recordCloudflareServerTime } from './events';
import {
  MockLeaderboardProvider,
  boardKeyToString,
  extractInitials,
  type CloudScoreRecord,
  type FeedbackResult,
  type FeedbackSubmission,
  type FullSyncResult,
  type LeaderboardConnectionState,
  type LeaderboardEntry,
  type LeaderboardProvider,
  type LeaderboardQueryParams,
  type LeaderboardRankSummary,
  type LeaderboardRejectionInfo,
  type LeaderboardSnapshot,
  type LinkAccountResult,
  type LocalScoreMergeItem,
  type SyncCodeResult,
  type UserAvatarProfile,
  resolveBoardStarThresholds,
} from './leaderboard';

// v2: Pearl Loom v4.0.0 reset the global scoring model & D1 (score-based stars). Every v1 auth token, rank cache,
// board cache and pending outbox item refers to pre-reset data, so the v1 keys are purged on construction.
const AUTH_STORAGE_KEY = 'pearl-loom-cf-auth-v2';
const RANK_CACHE_STORAGE_KEY = 'pearl-loom-lb-ranks-v2';
const BOARD_CACHE_STORAGE_KEY = 'pearl-loom-lb-boards-v2';
const OUTBOX_STORAGE_KEY = 'pearl-loom-lb-outbox-v2';
const LEGACY_V1_STORAGE_KEYS = [
  'pearl-loom-cf-auth-v1',
  'pearl-loom-lb-ranks-v1',
  'pearl-loom-lb-boards-v1',
  'pearl-loom-lb-outbox-v1',
];
/** Announced on every request; the Worker rejects score/sync writes from clients below its minimum with 426. */
const CLIENT_VERSION = typeof __APP_VERSION__ === 'string' && __APP_VERSION__.length > 0 ? __APP_VERSION__ : '4.0.0';

const MAX_CACHED_BOARDS = 24;
const MAX_OUTBOX_ITEMS = 60;
// Must stay <= the Worker's MAX_SYNC_SCORES. Anything cut here never reaches D1, so the server would count
// fewer stars than the device and refuse cosmetics bought with the difference.
const MAX_SYNC_PAYLOAD_ITEMS = 2000;
const CIRCUIT_FAILURE_THRESHOLD = 2;
const CIRCUIT_BACKOFFS_MS = [8_000, 15_000, 30_000];

interface StoredAuth {
  userId: string;
  token: string;
  displayName: string;
  linkedDevices: number;
}

interface OutboxItem {
  boardKey: string;
  score: number;
  stars: number;
  maxStreak: number;
  cleanPct: number;
  durationMs: number;
  displayName: string;
  avatarColor: string;
  avatarSkin?: string;
  avatarFrame?: string;
  avatarEmblem?: string;
  queuedAt: number;
}

interface WorkerBoardPayload {
  boardKey: string;
  /** v4.0.0 score thresholds from D1 level_bounds (0 for Daily boards -> client falls back to its own sim). */
  star2Threshold?: number;
  star3Threshold?: number;
  totalPlayers: number;
  podium: LeaderboardEntry[];
  topEntries: LeaderboardEntry[];
  userEntry: LeaderboardEntry | null;
  rivalAbove: LeaderboardEntry | null;
  rivalBelow: LeaderboardEntry | null;
  percentile: number | null;
  nextRankGap: number | null;
  previousRank?: number | null;
  rankDelta?: number | null;
  topTenScore: number;
  leaderScore: number;
  source?: 'live';
}

interface StoredBoardCacheEntry {
  cachedAt: number;
  payload: WorkerBoardPayload;
}

export interface CloudflareProviderOptions {
  apiBaseUrl: string;
  requestTimeoutMs?: number;
  getPlayerName: () => string;
  getAvatarProfile?: () => UserAvatarProfile;
  fetchImpl?: typeof fetch;
}

function detectPlatformTag(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)) {
    return 'ios-pwa';
  }
  if (/Android/i.test(ua)) return 'android-pwa';
  return 'desktop-pwa';
}

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

/**
 * Bulletproof offline-first Cloudflare Workers + D1 Leaderboard Provider.
 *
 * Guarantees:
 * - Zero unhandled rejections, zero console error spam, zero UI lockups when offline or server is dead.
 * - Strict AbortController timeout on every request (default 6.5s read / 8.5s write).
 * - Two-strike exponential circuit breaker (8s -> 15s -> 30s) so single mobile blips never show false Offline.
 * - Single-batch bi-directional CRDT sync (POST /api/me/sync) backfilling pre-update scores & pulling multi-device progress.
 * - Synchronous local rank & board cache so Level Select stays 120 FPS.
 */
export class CloudflareLeaderboardProvider implements LeaderboardProvider {
  private readonly apiBaseUrl: string;
  private readonly readTimeoutMs: number;
  private readonly writeTimeoutMs: number;
  private readonly getPlayerName: () => string;
  private readonly getAvatarProfile: () => UserAvatarProfile;
  private readonly fetchFn: typeof fetch;

  private auth: StoredAuth | null;
  private rankCache: Record<string, LeaderboardRankSummary>;
  private boardCache: Record<string, StoredBoardCacheEntry>;
  private outbox: OutboxItem[];

  private failureCount = 0;
  private circuitOpenUntil = 0;
  private lastStatus: 'online' | 'offline' | 'degraded' = 'online';
  private lastRejection: LeaderboardRejectionInfo | null = null;
  private onUpgradeRequired: (() => void) | null = null;
  private authPromise: Promise<StoredAuth | null> | null = null;
  private syncInFlight: Promise<FullSyncResult> | null = null;

  constructor(opts: CloudflareProviderOptions) {
    this.apiBaseUrl = opts.apiBaseUrl.replace(/\/+$/, '');
    this.readTimeoutMs = Math.max(1000, opts.requestTimeoutMs ?? 6500);
    this.writeTimeoutMs = Math.max(this.readTimeoutMs, Math.min(12_000, this.readTimeoutMs + 2000));
    this.getPlayerName = opts.getPlayerName;
    this.getAvatarProfile =
      opts.getAvatarProfile ??
      (() => ({
        avatarColor: '#f5b82e',
        avatarSkin: 'skin-amber',
        avatarFrame: 'frame-none',
        avatarEmblem: 'emblem-initials',
        ownedCosmetics: [],
      }));
    this.fetchFn = opts.fetchImpl ?? ((input, init) => fetch(input, init));

    this.auth = readJsonStorage<StoredAuth | null>(AUTH_STORAGE_KEY, null);
    this.rankCache = readJsonStorage<Record<string, LeaderboardRankSummary>>(RANK_CACHE_STORAGE_KEY, {});
    this.boardCache = readJsonStorage<Record<string, StoredBoardCacheEntry>>(BOARD_CACHE_STORAGE_KEY, {});
    this.outbox = readJsonStorage<OutboxItem[]>(OUTBOX_STORAGE_KEY, []);

    // One-time purge of every pre-v4.0.0 key (stale device tokens, cached ranks/boards and queued scores)
    for (const key of LEGACY_V1_STORAGE_KEYS) {
      try {
        if (localStorage.getItem(key) !== null) localStorage.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.lastStatus = 'offline';
    }
  }

  getMode(): 'cloudflare' {
    return 'cloudflare';
  }

  getConnectionState(): LeaderboardConnectionState {
    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const status = isBrowserOffline
      ? 'offline'
      : this.isCircuitOpen()
        ? 'degraded'
        : this.lastStatus;
    return {
      mode: 'cloudflare',
      status,
      pendingOutbox: this.outbox.length,
      linkedDevices: this.auth?.linkedDevices ?? 1,
      hasDeviceToken: Boolean(this.auth?.token),
      lastRejection: this.lastRejection,
    };
  }

  resetCircuitBreaker(): void {
    this.failureCount = 0;
    this.circuitOpenUntil = 0;
    this.lastStatus = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online';
  }

  private clearStaleAuth(): void {
    this.auth = null;
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  private isCircuitOpen(): boolean {
    return this.circuitOpenUntil > Date.now();
  }

  private recordNetworkSuccess(): void {
    this.failureCount = 0;
    this.circuitOpenUntil = 0;
    this.lastStatus = 'online';
  }

  private recordNetworkFailure(): void {
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.failureCount = Math.min(this.failureCount + 1, CIRCUIT_BACKOFFS_MS.length + CIRCUIT_FAILURE_THRESHOLD);
    if (isOffline) {
      this.lastStatus = 'offline';
      this.circuitOpenUntil = Date.now() + CIRCUIT_BACKOFFS_MS[0];
      return;
    }
    // Require 2 consecutive failures before tripping the circuit breaker so a single cellular hiccup doesn't lock out the UI
    if (this.failureCount >= CIRCUIT_FAILURE_THRESHOLD) {
      this.lastStatus = 'degraded';
      const idx = Math.min(this.failureCount - CIRCUIT_FAILURE_THRESHOLD, CIRCUIT_BACKOFFS_MS.length - 1);
      this.circuitOpenUntil = Date.now() + CIRCUIT_BACKOFFS_MS[idx];
    }
  }

  private async safeJsonFetch<T>(
    path: string,
    opts: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; token?: string; timeoutMs?: number; bypassCircuit?: boolean } = {},
  ): Promise<{ ok: boolean; status: number; data: T | null; networkError: boolean }> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.lastStatus = 'offline';
      return { ok: false, status: 0, data: null, networkError: true };
    }
    if (!opts.bypassCircuit && this.isCircuitOpen()) {
      return { ok: false, status: 0, data: null, networkError: true };
    }

    const controller = new AbortController();
    const timeout = opts.timeoutMs ?? (opts.method === 'POST' || opts.method === 'PATCH' ? this.writeTimeoutMs : this.readTimeoutMs);
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const headers: Record<string, string> = { 'X-Client-Version': CLIENT_VERSION };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      if (opts.token) headers.Authorization = `Bearer ${opts.token}`;

      const resp = await this.fetchFn(`${this.apiBaseUrl}${path}`, {
        method: opts.method ?? 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: controller.signal,
        cache: 'no-store',
      });

      const hdrTime = Number(resp.headers?.get?.('X-Server-Time') ?? NaN);
      const data = (await resp.json().catch(() => null)) as T | null;
      const bodyObj = data as { serverTimeMs?: unknown; ts?: unknown } | null;
      const bodyTime =
        typeof bodyObj?.serverTimeMs === 'number'
          ? bodyObj.serverTimeMs
          : typeof bodyObj?.ts === 'number'
            ? bodyObj.ts
            : NaN;
      const authoritativeMs = Number.isFinite(hdrTime) ? hdrTime : bodyTime;
      if (Number.isFinite(authoritativeMs)) {
        recordCloudflareServerTime(authoritativeMs);
      }

      if (resp.status >= 500) {
        this.recordNetworkFailure();
        return { ok: false, status: resp.status, data, networkError: true };
      }

      // 2xx or clean 4xx validation response means the backend is reachable & healthy
      this.recordNetworkSuccess();
      return { ok: resp.ok, status: resp.status, data, networkError: false };
    } catch {
      this.recordNetworkFailure();
      return { ok: false, status: 0, data: null, networkError: true };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Lightweight non-blocking sync of Cloudflare authoritative edge time via GET /api/health. */
  async syncServerClock(): Promise<boolean> {
    const res = await this.safeJsonFetch<{ ok?: boolean; serverTimeMs?: number; ts?: number }>('/api/health', {
      method: 'GET',
      timeoutMs: this.readTimeoutMs,
    });
    return res.ok;
  }

  private async ensureAuth(bypassCircuit = false): Promise<StoredAuth | null> {
    if (this.auth?.token) return this.auth;
    if (this.authPromise) return this.authPromise;

    this.authPromise = (async () => {
      const profile = this.getAvatarProfile();
      const res = await this.safeJsonFetch<{
        userId: string;
        token: string;
        displayName: string;
        linkedDevices: number;
      }>('/api/auth/anon', {
        method: 'POST',
        body: {
          displayName: this.getPlayerName(),
          avatarColor: profile.avatarColor,
          avatarSkin: profile.avatarSkin,
          avatarFrame: profile.avatarFrame,
          avatarEmblem: profile.avatarEmblem,
          platform: detectPlatformTag(),
        },
        bypassCircuit,
      });

      if (res.ok && res.data?.token && res.data?.userId) {
        this.auth = {
          userId: res.data.userId,
          token: res.data.token,
          displayName: res.data.displayName || this.getPlayerName(),
          linkedDevices: res.data.linkedDevices || 1,
        };
        writeJsonStorage(AUTH_STORAGE_KEY, this.auth);
        return this.auth;
      }
      return null;
    })();

    try {
      return await this.authPromise;
    } finally {
      this.authPromise = null;
    }
  }

  private hydrateSnapshot(
    params: LeaderboardQueryParams,
    payload: WorkerBoardPayload,
    source: 'live' | 'cache',
    offlineNotice?: string,
  ): LeaderboardSnapshot {
    const cleanName = params.playerName.trim() || 'You';
    const profile = this.getAvatarProfile();
    // Keep current user's edited display name & pearl avatar visually fresh even in cached snapshots
    const patchUser = (e: LeaderboardEntry | null): LeaderboardEntry | null =>
      e && e.isCurrentUser
        ? {
            ...e,
            playerName: cleanName,
            initials: extractInitials(cleanName),
            avatarColor: profile.avatarColor,
            avatarSkin: profile.avatarSkin,
            avatarFrame: profile.avatarFrame,
            avatarEmblem: profile.avatarEmblem,
          }
        : e;

    const topEntries = (payload.topEntries ?? []).map((e) => patchUser(e)!);
    const podium = (payload.podium ?? topEntries.slice(0, 3)).map((e) => patchUser(e)!);

    const thresholds = resolveBoardStarThresholds(params.meta, payload);

    return {
      boardKey: params.meta.boardKey,
      eyebrow: params.meta.eyebrow,
      title: params.meta.title,
      subtitle: params.meta.subtitle,
      themeId: params.meta.themeId,
      grid: params.meta.grid,
      star2Threshold: thresholds.star2Threshold,
      star3Threshold: thresholds.star3Threshold,
      totalPlayers: payload.totalPlayers ?? 0,
      podium,
      topEntries,
      userEntry: patchUser(payload.userEntry ?? null),
      rivalAbove: patchUser(payload.rivalAbove ?? null),
      rivalBelow: patchUser(payload.rivalBelow ?? null),
      percentile: payload.percentile ?? null,
      rankDelta: payload.rankDelta ?? null,
      previousRank: payload.previousRank ?? null,
      nextRankGap: payload.nextRankGap ?? null,
      topTenScore: payload.topTenScore ?? 0,
      leaderScore: payload.leaderScore ?? 0,
      source,
      offlineNotice,
    };
  }

  private buildOfflineFallbackSnapshot(params: LeaderboardQueryParams): LeaderboardSnapshot {
    const cleanName = params.playerName.trim() || 'You';
    const thresholds = resolveBoardStarThresholds(params.meta);
    const profile = this.getAvatarProfile();
    const userEntry: LeaderboardEntry | null = params.userRun
      ? {
          rank: 0,
          playerName: cleanName,
          initials: extractInitials(cleanName),
          avatarColor: profile.avatarColor,
          avatarSkin: profile.avatarSkin,
          avatarFrame: profile.avatarFrame,
          avatarEmblem: profile.avatarEmblem,
          score: params.userRun.score,
          stars: Math.max(1, Math.min(3, params.userRun.stars)),
          maxStreak: Math.max(1, params.userRun.maxStreak),
          cleanPct: params.userRun.cleanPct ?? 90,
          isCurrentUser: true,
        }
      : null;

    return {
      boardKey: params.meta.boardKey,
      eyebrow: params.meta.eyebrow,
      title: params.meta.title,
      subtitle: params.meta.subtitle,
      themeId: params.meta.themeId,
      grid: params.meta.grid,
      star2Threshold: thresholds.star2Threshold,
      star3Threshold: thresholds.star3Threshold,
      totalPlayers: 0,
      podium: [],
      topEntries: [],
      userEntry,
      rivalAbove: null,
      rivalBelow: null,
      percentile: null,
      rankDelta: null,
      previousRank: null,
      nextRankGap: null,
      topTenScore: 0,
      leaderScore: 0,
      source: 'offline',
      offlineNotice: 'Rankings offline — your scores are saved on this device and will sync automatically.',
    };
  }

  private saveBoardToCache(keyStr: string, payload: WorkerBoardPayload): void {
    this.boardCache[keyStr] = { cachedAt: Date.now(), payload };
    const keys = Object.keys(this.boardCache);
    if (keys.length > MAX_CACHED_BOARDS) {
      keys.sort((a, b) => (this.boardCache[a]?.cachedAt ?? 0) - (this.boardCache[b]?.cachedAt ?? 0));
      for (const oldKey of keys.slice(0, keys.length - MAX_CACHED_BOARDS)) {
        delete this.boardCache[oldKey];
      }
    }
    writeJsonStorage(BOARD_CACHE_STORAGE_KEY, this.boardCache);

    if (payload.userEntry && payload.totalPlayers > 0) {
      const rank = payload.userEntry.rank;
      const percentile = Math.max(1, Math.min(99, Math.ceil((rank / payload.totalPlayers) * 100)));
      this.rankCache[keyStr] = {
        rank,
        totalPlayers: payload.totalPlayers,
        percentile,
        tier: rank <= 3 ? 'gold' : percentile <= 15 ? 'top' : 'ranked',
      };
      writeJsonStorage(RANK_CACHE_STORAGE_KEY, this.rankCache);
    }
  }

  /** Called when the Worker answers 426 (this build is older than its minimum): the UI should look for an app update. */
  setUpgradeRequiredHandler(handler: (() => void) | null): void {
    this.onUpgradeRequired = handler;
  }

  private notifyUpgradeRequired(): void {
    try {
      this.onUpgradeRequired?.();
    } catch {
      // never let UI callbacks break score submission
    }
  }

  private enqueueOutbox(item: OutboxItem): void {
    const idx = this.outbox.findIndex((x) => x.boardKey === item.boardKey);
    if (idx >= 0) {
      const prev = this.outbox[idx];
      if (item.score >= prev.score) {
        this.outbox[idx] = item;
      }
    } else {
      this.outbox.unshift(item);
      if (this.outbox.length > MAX_OUTBOX_ITEMS) {
        this.outbox.length = MAX_OUTBOX_ITEMS;
      }
    }
    writeJsonStorage(OUTBOX_STORAGE_KEY, this.outbox);
  }

  getUserRankSummary(params: LeaderboardQueryParams): LeaderboardRankSummary | null {
    if (!params.userRun) return null;
    const keyStr = boardKeyToString(params.meta.boardKey);
    return this.rankCache[keyStr] ?? null;
  }

  getCachedBoardSnapshot(params: LeaderboardQueryParams): LeaderboardSnapshot | null {
    const keyStr = boardKeyToString(params.meta.boardKey);
    const cached = this.boardCache[keyStr];
    if (!cached) return null;
    return this.hydrateSnapshot(params, cached.payload, 'cache');
  }

  getBoardSnapshot(params: LeaderboardQueryParams): LeaderboardSnapshot {
    return this.getCachedBoardSnapshot(params) ?? this.buildOfflineFallbackSnapshot(params);
  }

  async fetchBoardSnapshot(params: LeaderboardQueryParams): Promise<LeaderboardSnapshot> {
    const keyStr = boardKeyToString(params.meta.boardKey);
    if (!this.auth?.token && params.userRun) {
      await this.ensureAuth();
    }

    let res = await this.safeJsonFetch<WorkerBoardPayload>(`/api/boards/${encodeURIComponent(keyStr)}`, {
      method: 'GET',
      token: this.auth?.token,
    });

    if (res.ok && res.data) {
      let data = res.data;

      // Self-heal: if this device has a completed local score that is missing online OR higher than the server PB,
      // sync it immediately via /api/me/sync (no 2.5s rate-limit collision) and refresh the live board!
      const localRun = params.userRun;
      if (
        localRun &&
        localRun.score > 0 &&
        (!data.userEntry || localRun.score > data.userEntry.score)
      ) {
        const auth = await this.ensureAuth(true);
        if (auth) {
          const healRes = await this.syncAllScores(
            [
              {
                boardKey: keyStr,
                score: Math.round(localRun.score),
                stars: Math.max(1, Math.min(3, Math.round(localRun.stars))),
                maxStreak: Math.max(1, Math.round(localRun.maxStreak)),
                cleanPct: Math.max(0, Math.min(100, Math.round(localRun.cleanPct ?? 90))),
              },
            ],
            { bypassCircuit: true, displayName: params.playerName },
          );
          if (healRes.ok) {
            const refreshed = await this.safeJsonFetch<WorkerBoardPayload>(
              `/api/boards/${encodeURIComponent(keyStr)}`,
              { method: 'GET', token: this.auth?.token, bypassCircuit: true },
            );
            if (refreshed.ok && refreshed.data) {
              data = refreshed.data;
            }
          }
        }
      }

      this.saveBoardToCache(keyStr, data);
      return this.hydrateSnapshot(params, data, 'live');
    }

    const cached = this.boardCache[keyStr];
    if (cached) {
      return this.hydrateSnapshot(
        params,
        cached.payload,
        'cache',
        'Offline · Showing last saved rankings',
      );
    }
    return this.buildOfflineFallbackSnapshot(params);
  }

  async submitRun(params: LeaderboardQueryParams, durationMs: number): Promise<LeaderboardSnapshot | null> {
    if (!params.userRun) return null;
    const keyStr = boardKeyToString(params.meta.boardKey);
    const profile = this.getAvatarProfile();
    const item: OutboxItem = {
      boardKey: keyStr,
      score: Math.round(params.userRun.score),
      stars: Math.max(1, Math.min(3, Math.round(params.userRun.stars))),
      maxStreak: Math.max(1, Math.round(params.userRun.maxStreak)),
      cleanPct: Math.max(0, Math.min(100, Math.round(params.userRun.cleanPct ?? 90))),
      durationMs: Math.max(2000, Math.round(durationMs)),
      displayName: params.playerName.trim() || 'You',
      avatarColor: profile.avatarColor,
      avatarSkin: profile.avatarSkin,
      avatarFrame: profile.avatarFrame,
      avatarEmblem: profile.avatarEmblem,
      queuedAt: Date.now(),
    };

    let auth = await this.ensureAuth();
    if (!auth) {
      this.enqueueOutbox(item);
      return null;
    }

    let res = await this.safeJsonFetch<WorkerBoardPayload>('/api/scores', {
      method: 'POST',
      token: auth.token,
      body: item,
    });

    // Self-recover once if a stored device token was invalidated
    if (res.status === 401) {
      this.clearStaleAuth();
      auth = await this.ensureAuth(true);
      if (auth) {
        res = await this.safeJsonFetch<WorkerBoardPayload>('/api/scores', {
          method: 'POST',
          token: auth.token,
          body: item,
          bypassCircuit: true,
        });
      }
    }

    if (res.ok && res.data) {
      if (this.lastRejection?.boardKey === keyStr) {
        this.lastRejection = null;
      }
      this.saveBoardToCache(keyStr, res.data);
      const before = this.outbox.length;
      this.outbox = this.outbox.filter((x) => x.boardKey !== keyStr);
      if (this.outbox.length !== before) writeJsonStorage(OUTBOX_STORAGE_KEY, this.outbox);
      return this.hydrateSnapshot(params, res.data, 'live');
    }

    // Queue on network / 5xx / 429 rate-limit / 426 outdated build (the run uploads after the app updates);
    // log & record structured diagnostics on other 4xx validation rejections
    if (res.networkError || res.status === 429 || res.status === 426) {
      this.enqueueOutbox(item);
      if (res.status === 426) this.notifyUpgradeRequired();
    } else if (res.status >= 400 && res.status < 500) {
      const errPayload = res.data as { error?: unknown; maxAllowed?: unknown } | null;
      const reason = typeof errPayload?.error === 'string' ? errPayload.error : `http_${res.status}`;
      const maxAllowed = typeof errPayload?.maxAllowed === 'number' ? errPayload.maxAllowed : undefined;
      this.lastRejection = {
        boardKey: keyStr,
        status: res.status,
        reason,
        maxAllowed,
        at: Date.now(),
      };
      console.warn('[leaderboard] Score rejected by server:', {
        boardKey: keyStr,
        status: res.status,
        reason,
        score: item.score,
        maxStreak: item.maxStreak,
        durationMs: item.durationMs,
        ...(maxAllowed !== undefined ? { maxAllowed } : {}),
      });
    }
    return null;
  }

  async refreshMyRankSummaries(): Promise<boolean> {
    if (!this.auth?.token) return false;
    let res = await this.safeJsonFetch<{
      displayName?: string;
      linkedDevices?: number;
      summaries?: Record<string, LeaderboardRankSummary>;
    }>('/api/me/ranks', {
      method: 'GET',
      token: this.auth.token,
    });

    if (res.status === 401) {
      this.clearStaleAuth();
      return false;
    }

    if (res.ok && res.data?.summaries) {
      this.rankCache = { ...this.rankCache, ...res.data.summaries };
      writeJsonStorage(RANK_CACHE_STORAGE_KEY, this.rankCache);
      if (typeof res.data.linkedDevices === 'number' && this.auth) {
        this.auth.linkedDevices = res.data.linkedDevices;
        writeJsonStorage(AUTH_STORAGE_KEY, this.auth);
      }
      return true;
    }
    return false;
  }

  /**
   * Bi-directional single-batch cloud sync (POST /api/me/sync):
   * - Uploads all local completions + queued outbox runs (Highest Score Wins on server).
   * - Downloads ALL cloud scores + rank summaries so caller can merge unplayed levels & higher PBs locally.
   */
  async syncAllScores(
    localScores: readonly LocalScoreMergeItem[],
    opts: { bypassCircuit?: boolean; displayName?: string } = {},
  ): Promise<FullSyncResult> {
    if (this.syncInFlight) return this.syncInFlight;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.lastStatus = 'offline';
      return { ok: false, remoteScores: [] };
    }
    if (!opts.bypassCircuit && this.isCircuitOpen()) {
      return { ok: false, remoteScores: [] };
    }

    const run = (async (): Promise<FullSyncResult> => {
      const bypass = Boolean(opts.bypassCircuit);
      let auth = await this.ensureAuth(bypass);
      if (!auth) return { ok: false, remoteScores: [] };

      // Combine local gallery scores + queued outbox items (deduplicated by Highest Score Wins)
      const combinedMap = new Map<string, LocalScoreMergeItem>();
      const addItem = (s: LocalScoreMergeItem): void => {
        if (!s?.boardKey || s.score <= 0) return;
        const prev = combinedMap.get(s.boardKey);
        if (!prev) {
          combinedMap.set(s.boardKey, {
            boardKey: s.boardKey,
            score: Math.round(s.score),
            stars: Math.max(1, Math.min(3, Math.round(s.stars))),
            maxStreak: Math.max(1, Math.round(s.maxStreak)),
            cleanPct: Math.max(0, Math.min(100, Math.round(s.cleanPct ?? 90))),
          });
        } else {
          combinedMap.set(s.boardKey, {
            boardKey: s.boardKey,
            score: Math.max(prev.score, Math.round(s.score)),
            stars: Math.max(prev.stars, Math.max(1, Math.min(3, Math.round(s.stars)))),
            maxStreak: Math.max(prev.maxStreak, Math.max(1, Math.round(s.maxStreak))),
            cleanPct: Math.max(prev.cleanPct ?? 90, Math.max(0, Math.min(100, Math.round(s.cleanPct ?? 90)))),
          });
        }
      };
      // Queued runs go first so the payload cap can never cut them off.
      for (const o of this.outbox) addItem(o);
      for (const s of localScores) addItem(s);

      const payloadScores = Array.from(combinedMap.values()).slice(0, MAX_SYNC_PAYLOAD_ITEMS);
      const payloadKeys = new Set(payloadScores.map((p) => p.boardKey));
      // Only drop queued runs that actually went out in this request.
      const outboxKeysSent = new Set(this.outbox.map((o) => o.boardKey).filter((k) => payloadKeys.has(k)));
      const profile = this.getAvatarProfile();
      const body = {
        displayName: (opts.displayName ?? this.getPlayerName()).trim() || 'You',
        avatarColor: profile.avatarColor,
        avatarSkin: profile.avatarSkin,
        avatarFrame: profile.avatarFrame,
        avatarEmblem: profile.avatarEmblem,
        ownedCosmetics: profile.ownedCosmetics,
        scores: payloadScores,
      };

      type SyncResponse = {
        displayName?: string;
        avatarColor?: string;
        avatarSkin?: string;
        avatarFrame?: string;
        avatarEmblem?: string;
        ownedCosmetics?: string[];
        linkedDevices?: number;
        mergedCount?: number;
        rejectedCount?: number;
        scores?: CloudScoreRecord[];
        summaries?: Record<string, LeaderboardRankSummary>;
      };

      let res = await this.safeJsonFetch<SyncResponse>('/api/me/sync', {
        method: 'POST',
        token: auth.token,
        body,
        bypassCircuit: bypass,
      });

      if (res.status === 401) {
        this.clearStaleAuth();
        auth = await this.ensureAuth(true);
        if (auth) {
          res = await this.safeJsonFetch<SyncResponse>('/api/me/sync', {
            method: 'POST',
            token: auth.token,
            body,
            bypassCircuit: true,
          });
        }
      }

      if (res.ok && res.data) {
        const rejectedCount = typeof res.data.rejectedCount === 'number' ? res.data.rejectedCount : 0;
        if (rejectedCount > 0) {
          console.warn('[leaderboard] Some local scores skipped during cloud sync:', {
            rejectedCount,
            mergedCount: res.data.mergedCount ?? 0,
          });
        } else {
          this.lastRejection = null;
        }
        if (res.data.summaries) {
          this.rankCache = { ...this.rankCache, ...res.data.summaries };
          writeJsonStorage(RANK_CACHE_STORAGE_KEY, this.rankCache);
        }
        if (this.auth) {
          if (typeof res.data.linkedDevices === 'number') this.auth.linkedDevices = res.data.linkedDevices;
          if (res.data.displayName) this.auth.displayName = res.data.displayName;
          writeJsonStorage(AUTH_STORAGE_KEY, this.auth);
        }
        if (outboxKeysSent.size > 0) {
          this.outbox = this.outbox.filter((x) => !outboxKeysSent.has(x.boardKey));
          writeJsonStorage(OUTBOX_STORAGE_KEY, this.outbox);
        }
        // Invalidate cached boards that were updated so next open fetches fresh live rank
        if ((res.data.mergedCount ?? 0) > 0) {
          for (const key of combinedMap.keys()) {
            delete this.boardCache[key];
          }
          writeJsonStorage(BOARD_CACHE_STORAGE_KEY, this.boardCache);
        }
        return {
          ok: true,
          displayName: res.data.displayName,
          avatarColor: res.data.avatarColor,
          avatarSkin: res.data.avatarSkin,
          avatarFrame: res.data.avatarFrame,
          avatarEmblem: res.data.avatarEmblem,
          ownedCosmetics: Array.isArray(res.data.ownedCosmetics) ? res.data.ownedCosmetics : undefined,
          linkedDevices: res.data.linkedDevices,
          mergedCount: res.data.mergedCount ?? 0,
          rejectedCount,
          remoteScores: Array.isArray(res.data.scores) ? res.data.scores : [],
        };
      }

      if (res.status === 426) this.notifyUpgradeRequired();
      return { ok: false, remoteScores: [] };
    })();

    this.syncInFlight = run;
    try {
      return await run;
    } finally {
      this.syncInFlight = null;
    }
  }

  async syncDisplayName(name: string): Promise<boolean> {
    const profile = this.getAvatarProfile();
    return this.syncProfile({
      displayName: name,
      avatarColor: profile.avatarColor,
      avatarSkin: profile.avatarSkin,
      avatarFrame: profile.avatarFrame,
      avatarEmblem: profile.avatarEmblem,
      ownedCosmetics: profile.ownedCosmetics,
    });
  }

  async syncProfile(profile: {
    displayName?: string;
    avatarColor?: string;
    avatarSkin?: string;
    avatarFrame?: string;
    avatarEmblem?: string;
    ownedCosmetics?: string[];
  }): Promise<boolean> {
    const auth = await this.ensureAuth(true);
    if (!auth) return false;

    const currentProfile = this.getAvatarProfile();
    const res = await this.safeJsonFetch<{
      displayName: string;
      avatarColor?: string;
      avatarSkin?: string;
      avatarFrame?: string;
      avatarEmblem?: string;
      ownedCosmetics?: string[];
      linkedDevices?: number;
    }>('/api/me/profile', {
      method: 'PATCH',
      token: auth.token,
      body: {
        displayName: profile.displayName ?? this.getPlayerName(),
        avatarColor: profile.avatarColor ?? currentProfile.avatarColor,
        avatarSkin: profile.avatarSkin ?? currentProfile.avatarSkin,
        avatarFrame: profile.avatarFrame ?? currentProfile.avatarFrame,
        avatarEmblem: profile.avatarEmblem ?? currentProfile.avatarEmblem,
        ownedCosmetics: profile.ownedCosmetics ?? currentProfile.ownedCosmetics,
      },
      bypassCircuit: true,
    });

    if (res.ok && res.data) {
      this.auth = {
        ...auth,
        displayName: res.data.displayName,
        linkedDevices: res.data.linkedDevices ?? auth.linkedDevices,
      };
      writeJsonStorage(AUTH_STORAGE_KEY, this.auth);
      this.boardCache = {};
      writeJsonStorage(BOARD_CACHE_STORAGE_KEY, this.boardCache);
      return true;
    }
    return false;
  }

  async generateSyncCode(): Promise<SyncCodeResult | null> {
    const auth = await this.ensureAuth(true);
    if (!auth) return null;

    let res = await this.safeJsonFetch<SyncCodeResult>('/api/auth/sync-code', {
      method: 'POST',
      token: auth.token,
      bypassCircuit: true,
    });

    if (res.status === 401) {
      this.clearStaleAuth();
      const freshAuth = await this.ensureAuth(true);
      if (freshAuth) {
        res = await this.safeJsonFetch<SyncCodeResult>('/api/auth/sync-code', {
          method: 'POST',
          token: freshAuth.token,
          bypassCircuit: true,
        });
      }
    }

    return res.ok && res.data?.code ? res.data : null;
  }

  async linkWithSyncCode(code: string, localScores: readonly LocalScoreMergeItem[]): Promise<LinkAccountResult> {
    const profile = this.getAvatarProfile();
    const res = await this.safeJsonFetch<{
      userId?: string;
      token?: string;
      displayName?: string;
      avatarColor?: string;
      avatarSkin?: string;
      avatarFrame?: string;
      avatarEmblem?: string;
      ownedCosmetics?: string[];
      linkedDevices?: number;
      scores?: CloudScoreRecord[];
      summaries?: Record<string, LeaderboardRankSummary>;
      error?: string;
    }>('/api/auth/link', {
      method: 'POST',
      body: {
        code,
        platform: detectPlatformTag(),
        localScores: localScores.slice(0, MAX_SYNC_PAYLOAD_ITEMS),
        avatarColor: profile.avatarColor,
        avatarSkin: profile.avatarSkin,
        avatarFrame: profile.avatarFrame,
        avatarEmblem: profile.avatarEmblem,
        ownedCosmetics: profile.ownedCosmetics,
      },
      bypassCircuit: true,
    });

    if (res.ok && res.data?.token && res.data?.userId) {
      this.auth = {
        userId: res.data.userId,
        token: res.data.token,
        displayName: res.data.displayName || 'You',
        linkedDevices: res.data.linkedDevices ?? 2,
      };
      writeJsonStorage(AUTH_STORAGE_KEY, this.auth);
      // Clear stale board cache and hydrate unified rank summaries immediately
      this.boardCache = {};
      writeJsonStorage(BOARD_CACHE_STORAGE_KEY, this.boardCache);
      if (res.data.summaries) {
        this.rankCache = { ...res.data.summaries };
        writeJsonStorage(RANK_CACHE_STORAGE_KEY, this.rankCache);
      } else {
        void this.refreshMyRankSummaries();
      }
      // Clear outbox items since all local scores were just merged into the linked account
      if (this.outbox.length > 0) {
        this.outbox = [];
        writeJsonStorage(OUTBOX_STORAGE_KEY, this.outbox);
      }
      return {
        ok: true,
        displayName: this.auth.displayName,
        avatarColor: res.data.avatarColor,
        avatarSkin: res.data.avatarSkin,
        avatarFrame: res.data.avatarFrame,
        avatarEmblem: res.data.avatarEmblem,
        ownedCosmetics: Array.isArray(res.data.ownedCosmetics) ? res.data.ownedCosmetics : undefined,
        linkedDevices: this.auth.linkedDevices,
        remoteScores: Array.isArray(res.data.scores) ? res.data.scores : [],
      };
    }

    if (res.networkError) {
      return { ok: false, error: 'Offline or server unreachable. Try again when connected.' };
    }
    return {
      ok: false,
      error: res.data?.error === 'code_invalid_or_expired' ? 'Sync code is invalid or expired.' : 'Check your code and try again.',
    };
  }

  unlinkDevice(): void {
    this.auth = null;
    this.rankCache = {};
    this.boardCache = {};
    try {
      localStorage.removeItem(AUTH_STORAGE_KEY);
      localStorage.removeItem(RANK_CACHE_STORAGE_KEY);
      localStorage.removeItem(BOARD_CACHE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  async flushOutbox(): Promise<number> {
    if (this.outbox.length === 0) return 0;
    if (this.isCircuitOpen()) return 0;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;

    const beforeCount = this.outbox.length;
    const syncRes = await this.syncAllScores([], { bypassCircuit: false });
    if (syncRes.ok) {
      return Math.max(0, beforeCount - this.outbox.length);
    }
    return 0;
  }

  async submitFeedback(submission: FeedbackSubmission): Promise<FeedbackResult> {
    const res = await this.safeJsonFetch<{ ok?: boolean; id?: string; error?: string }>('/api/feedback', {
      method: 'POST',
      token: this.auth?.token,
      bypassCircuit: true,
      body: {
        category: submission.category,
        message: submission.message,
        displayName: submission.displayName ?? this.getPlayerName(),
        appVersion: submission.appVersion ?? '',
        screen: submission.screen ?? '',
        levelKey: submission.levelKey ?? '',
        platform: detectPlatformTag(),
        diagnostics: submission.diagnostics ?? {},
      },
    });

    if (res.ok && res.data?.ok) {
      return { ok: true, id: res.data.id };
    }
    if (res.networkError) {
      return { ok: false, error: 'offline' };
    }
    return { ok: false, error: res.data?.error ?? `http_${res.status}` };
  }
}

/** Factory selecting Cloudflare Workers + D1 live mode or local deterministic Mock mode cleanly. */
export function createLeaderboardProvider(
  cfg: LeaderboardConfig,
  getPlayerName: () => string,
  getAvatarProfile?: () => UserAvatarProfile,
): LeaderboardProvider {
  if (cfg.mode === 'cloudflare' && cfg.apiBaseUrl) {
    return new CloudflareLeaderboardProvider({
      apiBaseUrl: cfg.apiBaseUrl,
      requestTimeoutMs: cfg.requestTimeoutMs,
      getPlayerName,
      getAvatarProfile,
    });
  }
  return new MockLeaderboardProvider(getAvatarProfile);
}
