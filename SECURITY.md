# Security Policy

## Supported Versions

Pearl Loom is deployed continuously from `main` to **`https://pearl-loom.neuenfeldt.dev`** alongside its Cloudflare Worker leaderboard backend. Only the latest release on `main` is actively maintained and patched.

| Version | Supported |
| :--- | :--- |
| Latest release on `main` (`https://pearl-loom.neuenfeldt.dev`) | ✅ Yes |
| Older tags / stale PWA caches | ❌ No (use in-app update or reload) |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues or pull requests.**

If you discover a security issue in the Pearl Loom PWA, TinyGo WASM simulation, WebGPU shaders, or the Cloudflare Worker + D1 leaderboard API, please report it privately via GitHub Private Vulnerability Reporting:

- **Private Advisory Form**: https://github.com/patrickdomnick/pearl-loom/security/advisories/new

Please include as much detail as possible (reproduction steps, affected URL or file path, and potential impact). Pearl Loom is maintained by a solo developer on a best-effort basis; you can expect an initial acknowledgment within **7 days** and coordinated disclosure once a fix is verified and deployed.

## Security Architecture Overview

- **Client PWA (Zero Trackers / Zero Third-Party Ads)**: Runs locally via TinyGo WebAssembly (`sim/`) and WebGPU (`src/renderer/`) with `localStorage` persistence and optional anonymous leaderboard participation.
- **Cloudflare Worker & D1 Backend (`workers/leaderboard/`)**:
  - Enforces strict `ALLOWED_ORIGINS` CORS (`https://pearl-loom.neuenfeldt.dev` and local dev/preview origins).
  - Stores only **SHA-256 hashes** of random 256-bit device bearer tokens (`device_tokens.token_hash`) and single-use expiring `PL-XXXX-XX` cross-device Sync Codes (`link_codes.code_hash`); plaintext secrets are never persisted in D1.
  - Uses parameterized D1 SQL statements, display-name sanitization, per-user submission rate limiting, and server-side score/duration anti-cheat bounds (`level_bounds`) across all 220 campaign and 24 seasonal boards.
- **Supply Chain & CI Hardening**:
  - CodeQL static analysis across Go and JavaScript/TypeScript.
  - All GitHub Actions pinned to immutable commit SHAs with least-privilege permissions.
  - Dependabot configured with a 7-day supply-chain cooldown and CI-gated auto-merge for minor/patch updates.
