/**
 * Client error telemetry: sends crashes that players would otherwise never report
 * (JS exceptions, unhandled rejections, WebGPU validation / device loss, boot and WASM failures)
 * to the leaderboard Worker's `POST /api/client-error`. The Worker deduplicates them by fingerprint
 * in D1 and a daily GitHub Action turns each new fingerprint into one GitHub Issue.
 *
 * Zero-throw and quiet by design: never logs, never retries, at most a few reports per session.
 */

export type ClientErrorKind = 'error' | 'rejection' | 'gpu-validation' | 'gpu-device-lost' | 'boot' | 'wasm';

export interface ClientErrorPayload {
  kind: ClientErrorKind;
  message: string;
  stack: string;
  appVersion: string;
  platform: string;
  screen: string;
}

const MAX_REPORTS_PER_SESSION = 5;
const MAX_QUEUED_BEFORE_CONFIG = 10;

// Noise that is not ours or not actionable.
const IGNORED_MESSAGE_RE = /^(?:Script error\.?|ResizeObserver loop|Load failed$|AbortError|The operation was aborted)/i;
const IGNORED_STACK_RE = /(?:chrome|moz|safari(?:-web)?)-extension:\/\//i;

let apiBaseUrl = '';
let appVersion = '';
let enabled = false;
let configured = false;
let sentCount = 0;
let getScreen: () => string = () => 'boot';
let skipEnvironmentCheck = false;
const seen = new Set<string>();
const queued: ClientErrorPayload[] = [];
let fetchFn: typeof fetch | null = typeof fetch === 'function' ? fetch.bind(globalThis) : null;

function detectPlatformTag(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1)) {
    return 'ios-pwa';
  }
  if (/Android/i.test(ua)) return 'android-pwa';
  return 'desktop-pwa';
}

/** Local dev, `vite preview` E2E runs and automated browsers never report. */
function isReportingEnvironment(): boolean {
  if (typeof location === 'undefined' || typeof navigator === 'undefined') return false;
  if (navigator.webdriver) return false;
  return !/^(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname);
}

function describe(value: unknown): { message: string; stack: string } {
  if (value instanceof Error) {
    return { message: `${value.name}: ${value.message}`, stack: value.stack ?? '' };
  }
  if (typeof value === 'string') return { message: value, stack: '' };
  try {
    return { message: JSON.stringify(value) ?? String(value), stack: '' };
  } catch {
    return { message: String(value), stack: '' };
  }
}

function send(payload: ClientErrorPayload): void {
  if (!fetchFn || !apiBaseUrl) return;
  try {
    void fetchFn(`${apiBaseUrl}/api/client-error`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Telemetry must never surface its own failures.
  }
}

/** Reports one error. Duplicates within a session and anything past the per-session cap are dropped. */
export function reportClientError(kind: ClientErrorKind, error: unknown): void {
  try {
    const { message, stack } = describe(error);
    const trimmed = message.trim().slice(0, 300);
    if (!trimmed || IGNORED_MESSAGE_RE.test(trimmed) || IGNORED_STACK_RE.test(stack)) return;

    const key = `${kind}|${trimmed}`;
    if (seen.has(key) || sentCount >= MAX_REPORTS_PER_SESSION) return;
    seen.add(key);
    sentCount += 1;

    let screen = '';
    try {
      screen = getScreen();
    } catch {
      screen = '';
    }

    const payload: ClientErrorPayload = {
      kind,
      message: trimmed,
      stack: stack.slice(0, 2000),
      appVersion,
      platform: detectPlatformTag(),
      screen,
    };

    if (!configured) {
      if (queued.length < MAX_QUEUED_BEFORE_CONFIG) queued.push(payload);
      return;
    }
    if (enabled) send(payload);
  } catch {
    // Never throw from the error reporter.
  }
}

/** Installs global `error` / `unhandledrejection` listeners. Call once, as early as possible. */
export function installGlobalErrorHandlers(version: string): void {
  appVersion = version;
  if (typeof window === 'undefined') return;
  window.addEventListener('error', (event: ErrorEvent) => {
    // Resource load failures (img/script tags) bubble without an ErrorEvent message; skip them.
    if (!event.message && !event.error) return;
    reportClientError('error', event.error ?? event.message);
  });
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    reportClientError('rejection', event.reason);
  });
}

/**
 * Points the reporter at the Worker once `config.json` is loaded and flushes anything queued during boot.
 * An empty `baseUrl` (mock leaderboard mode) disables reporting.
 */
export function configureErrorReporter(opts: { apiBaseUrl: string; getScreen?: () => string }): void {
  apiBaseUrl = opts.apiBaseUrl.replace(/\/+$/, '');
  if (opts.getScreen) getScreen = opts.getScreen;
  configured = true;
  enabled = apiBaseUrl.length > 0 && (skipEnvironmentCheck || isReportingEnvironment());
  const pending = queued.splice(0, queued.length);
  if (enabled) pending.forEach(send);
}

/** Test hook: clears session state, swaps `fetch`, and optionally skips the localhost/webdriver check. */
export function resetErrorReporterForTests(opts: { fetchFn?: typeof fetch | null; skipEnvironmentCheck?: boolean } = {}): void {
  apiBaseUrl = '';
  appVersion = '';
  enabled = false;
  configured = false;
  sentCount = 0;
  getScreen = () => 'boot';
  seen.clear();
  queued.length = 0;
  if (opts.fetchFn !== undefined) fetchFn = opts.fetchFn;
  skipEnvironmentCheck = opts.skipEnvironmentCheck ?? false;
}
