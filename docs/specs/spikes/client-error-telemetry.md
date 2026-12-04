# Spike — Client Error Telemetry → Deduplicated GitHub Issues (`Status: Prototyping`)

## Problem

Crashes on players' phones were invisible unless someone wrote in-game feedback. The client had no global
`error` / `unhandledrejection` handler, WebGPU `uncapturederror` messages stayed in renderer memory, `device.lost`
recovery was silent, and a failed boot or TinyGo `panic` only showed the fallback banner.

## Constraints

- **$0/month.** The Worker runs on Workers Free; the PWA is on GitHub Pages. Tail Workers and Workers Logpush are
  Paid-only, so the existing Worker + D1 + daily GitHub Action pipeline is reused instead.
- **D1 Free quota:** 100k rows written/day, 5M read/day, shared with the leaderboard. Telemetry must never threaten it.
- **Privacy:** no raw IPs, no player names, no free text from players. Only error text, stack, app version,
  platform tag, current screen and User-Agent.

## Design

1. **Client (`src/errorReporter.ts`)**
   - Captures `error`, `unhandledrejection`, WebGPU `uncapturederror` (`gpu-validation`), `device.lost`
     (`gpu-device-lost`, except `destroyed`), boot failures (`boot`) and WASM stderr (`wasm`, e.g. TinyGo panics).
   - Installed first in `bootstrap()`; reports raised before `config.json` loads are queued (max 10), then flushed.
   - At most **5 reports per session**, each distinct `kind|message` once. Ignores `Script error.`,
     `ResizeObserver loop…`, aborts and browser-extension stacks.
   - Silent in `mock` leaderboard mode, on `localhost` / `127.0.0.1` (dev + E2E) and when `navigator.webdriver` is set.
   - `fetch(..., { keepalive: true })`, zero-throw, no retries, no console output.
2. **Worker (`POST /api/client-error`, `0005_client_errors.sql`)**
   - Fingerprint is computed **server-side**: `sha256(kind | normalized message | top frame)`. Normalization strips
     numbers, hex ids, URLs and hashed bundle names; the top frame is reduced to `function file` so V8 and WebKit
     stacks of the same bug — and the same bug across releases — share one row.
   - One row per fingerprint: repeats bump `count`, `last_seen`, `last_version`. ~1 D1 write per report.
   - Guards: ≤ 20 reports per client IP hash per 10 min (per isolate, no D1 cost); ≤ 50 **new** fingerprints per
     day globally (repeats of known errors still count).
   - The Worker's own uncaught 500s are recorded as `kind = worker` through the same table.
3. **Daily sync (`scripts/sync-feedback-to-github.mjs`, same 08:00 UTC job)**
   - Each `pending` fingerprint opens one Issue labelled `crash` + `bug` (sanitized, untrusted text fenced).
   - An already-filed fingerprint gets one comment when `count ≥ max(2 × reported_count, reported_count + 10)`,
     so a spreading crash resurfaces without spamming.

## Not done (yet)

- No reopening of closed Issues on regression; growth comments land on the closed Issue instead.
- No source maps (`vite build` keeps `sourcemap: false`), so stacks show minified frames; function names survive
  only where Vite keeps them.
- Cloudflare Web Analytics (page views / Web Vitals) was considered and deferred.

## Exit criteria for `Status: Locked`

Deployed for a week with no D1 quota impact, and at least one real crash Issue that was actionable.
