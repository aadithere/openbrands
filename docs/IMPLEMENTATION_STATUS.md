# OpenBrands implementation status

**Last verified:** 2026-11-28 on Windows 11 (Git Bash), Node v24.19.0, npm 11.17.0.

This document records what actually runs in this repository and what is still blocked.
It replaces the earlier baseline inventory. Anything marked **blocked** was not exercised
because no provider account or credential exists in this environment.

## Verification actually run

| Command | Result |
| --- | --- |
| `npm install` | Passed, 179 packages |
| `npm run typecheck` (client) | Passed, 0 errors |
| `npm run api:typecheck` (server + worker + shared) | Passed, 0 errors |
| `npm run build` | Passed (`tsc --noEmit` + Vite; 1598 modules, 350 kB JS / 52.6 kB CSS) |
| `npm run test:server` | 36 tests, 36 pass, 0 fail (~4 s) |

The server test suite runs against an in-memory SQLite database and a temp data directory
(`tests/server/setup.ts`), with every provider key deleted, so a pass cannot come from a
live network call.

`npm run test:e2e` (Playwright) has **not** been run against the running dev server yet;
the smoke spec still targets the old static demo surface and is not a pass claim.

## What is implemented and working

### Runtime and persistence
- Node 24 built-in `node:sqlite` (`DatabaseSync`), WAL, schema migrations applied on boot.
- Durable tables for users, sessions, workspaces, projects, artifacts, leads, outreach drafts,
  tasks, workflows, approvals, external actions, integrations, secrets, audit log, events,
  approvals queue, content, security authorisations, pairing codes, workers and worker jobs.
- AES-256-GCM credential vault (`OPENBRANDS_MASTER_KEY` or generated `data/.vault-key`);
  secrets are never returned to the browser.

### Auth and isolation
- Loopback-only local owner login: `POST /api/auth/local` sets an HttpOnly `openbrands_session`
  cookie; bearer tokens are accepted for API clients and tests.
- Optional Supabase HS256 JWT verification (issuer, audience, expiry).
- Every workspace route resolves membership and role server-side; cross-workspace reads return 403
  (covered by tests).

### Workspaces, projects, artifacts
- Four onboarding paths (`own-freelance`, `own-brand`, `start-freelancing`, `start-brand`),
  brand/freelance modes, 50 themes from `src/data/themes.ts` persisted per workspace.
- Project sandboxes under the data directory; artifacts are content-addressed rows with files.
- Static site preview route serves generated `index.html` from the sandbox only.

### Orchestration and agents
- Deterministic planner (no model required) plus validated model plans; unknown agents and
  forward dependencies are rejected (tested).
- Runner with task leases, attempt limits, retry backoff, expired-lease recovery, workflow
  status derivation and idempotent task creation (tested).
- 14 registered agents with per-agent tool allowlists; every tool call is audited.
- Website pipeline (research → design → build → QA) produces `research-scope.md`, `design.md`,
  `tokens.css`, `index.html`, `styles.css`, `script.js` and `qa-report.md` in one API-driven run
  (tested end to end through HTTP).
- Static QA checks links, titles, viewport metadata and duplicated IDs in the generated site.

### Local capabilities (real, not mocked)
- SSRF-guarded public page research: only http/https, DNS-resolved and private ranges blocked.
- Site scaffolding and file writes restricted to the project sandbox with path traversal checks.
- Command allowlist in the worker; arbitrary shell execution is refused.
- FFmpeg/FFprobe media inspection; Playwright capture in an isolated profile (worker side).
- Outbound-only worker transport: `POST /api/workers/pair`, `/heartbeat`, `/claim`, `/complete`;
  hashed worker tokens, revocation, workspace-scoped job claiming (tested).

### Approvals and safety
- Every outbound send, publish, spend or destructive action requires an approval whose
  `payload_hash` matches the exact stored payload; a changed payload is refused (tested).
- Rejected/expired approvals cannot execute (tested); pause switch blocks execution (tested).
- Suppression list normalises emails/phone numbers and blocks sends at execution time (tested).
- Active security testing requires a recorded authorisation with exact hosts, permitted methods,
  validity window, rate limit and emergency contact; wildcard hosts and IP ranges are refused (tested).
- No CAPTCHA/rate-limit evasion, no scraping behind logins, no invented lead records; leads require
  a source URL, evidence and permission basis.

### Integrations (adapters present, credentials absent)
- Real HTTP adapters for Resend email, Instagram Graph publish, WhatsApp template send and Apollo
  people search; health checks call the provider and record `connected_verified` only on success.
- Model router for OpenAI, Anthropic, Gemini and Ollama with a per-workspace monthly budget gate.
- **Blocked:** no keys exist, so every provider reports `not_configured`; execution attempts return
  an honest failure and are recorded in `external_actions` (tested for email).

## Browser check performed

- Dev stack started with `npm run dev:all` (API `127.0.0.1:8787`, Vite `127.0.0.1:5173`); both answered 200.
- `POST /api/auth/local` returned the local owner session; `GET /api/workspaces` returned an empty list before onboarding and the created workspace afterwards.
- In the preview browser: onboarding rendered, the "I own a brand" path was selected, step 2 accepted
  name/niche, "Create workspace" persisted `Northstar Studio` and the dashboard rendered it with the
  live API summary (queue, content and activity panels all in empty state). No console errors.
- Only the Home view was seen; Agents, Growth, Content, Integrations, Activity and Settings tabs were
  not opened, and no screenshot comparison against the reference images was made.
- Browser/worker tooling (Playwright capture, FFmpeg review) is implemented but only unit-level paths
  ran; no real capture was performed.

## 0.3.0 — desktop packaging and provider expansion (2026-11-28)

| Check | Result |
| --- | --- |
| `npm run typecheck` / `npm run api:typecheck` | Passed, 0 errors |
| `npm run test:server` | 36 tests, 36 pass, 0 fail |
| `npm run build` (client) | Passed, 1600 modules, 354 kB JS / 92 kB CSS |
| `npm run build:desktop` | Passed: UI + `desktop/dist/server.mjs` (1.5 MB) + `schema.sql` copy |
| Bundled desktop server under plain `node` | Booted, migrated a temp DB, served `GET /api/health` 200 |
| Ollama auto-connect (real daemon, `ollama serve`) | Startup log: *Ollama detected at http://127.0.0.1:11434 with 2 model(s); attached to 1 workspace(s)*; integration state `connected_verified` |
| Live generation through the router | `POST /models/test` → provider `ollama`, model `gemma4:26b`, text `pong`, 23 in / 63 out tokens, $0 |
| Claude Code CLI | Detected on PATH (v2.1.287); health check reports *not usable: Not logged in · Please run /login* instead of a false pass |
| Codex CLI | Not installed here — reported as `not_configured` |
| `npm run dist:win` | NSIS installer and portable `.exe` built in `release/` (unsigned) |
| macOS installer | Not built here (needs macOS); `.github/workflows/release.yml` builds `dmg`/`zip` on a macOS runner |

New providers: OpenRouter and NVIDIA NIM (OpenAI-compatible), Claude Code and Codex CLIs (explicit
selection, sandboxed cwd, prompt over stdin). New endpoints: `POST /integrations/local/scan` and
`POST /models/test`. No hosted provider key exists in this environment, so OpenAI, Anthropic, Gemini,
OpenRouter and NVIDIA NIM remain wired-but-unverified.

## Deliberately not built

- Code signing and macOS notarisation (installers are unsigned).
- A Tauri shell (the desktop app is Electron).
- A hosted multi-tenant control plane; this build is local-first with optional Supabase auth.
- Automated active penetration testing. The scope validator and authorisation record exist; the
  scanner itself is intentionally not included.
- Payment collection and ads spend execution (approval + policy exist, no provider adapter).
- Any claim of "fully autonomous": outreach, publishing, spend and deletions always wait for a
  human approval bound to the payload hash.
