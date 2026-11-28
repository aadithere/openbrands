# OpenBrands

**A local-first business operating system for people starting or running a brand or freelance business.**

OpenBrands runs a real API, a durable SQLite task queue, a deterministic planner, 14 bounded agents, an
approval gate bound to exact payload hashes, and an outbound-only local worker for browser/media tools.
It supports two workspace modes and four onboarding paths:

- I own a freelance business
- I own a brand
- I want to start freelancing
- I want to start a brand

Both modes share the same theme library, research, build, content, documents, approvals and project history.

> **Integrations need credentials.** Model providers and business connectors are real adapters, but every
> provider reports `not_configured` until you supply keys and its live health check succeeds. Nothing here
> fakes a connection, sends outreach or spends money without an approval you granted to that exact payload.
> See `docs/IMPLEMENTATION_STATUS.md` for what was verified and what is blocked.

## Run it

Requirements: Node.js 22.5+ (uses built-in `node:sqlite`; verified on Node 24), npm.

```bash
npm install
cp .env.example .env      # optional; defaults work for local use
npm run dev:all
```

- Dashboard: `http://127.0.0.1:5173`
- API: `http://127.0.0.1:8787` (`GET /api/health`)
- Vite proxies `/api` to the API, so use one origin in the browser.

The first browser on the machine claims the single-owner loopback session. Data lives in `./data/`
(SQLite database, project sandboxes, generated artifacts, vault key). `data/` is git-ignored.

Production-style run:

```bash
npm run build
npm start
```

## Desktop app

OpenBrands also runs as a desktop application. The Electron shell starts the bundled API on a free
loopback port, keeps its database in the OS app-data folder and opens the dashboard in its own window.

```bash
npm run desktop        # build the UI + server bundle, then launch the shell
npm run dist:win       # Windows: NSIS installer + portable .exe in release/
npm run dist:mac       # macOS: .dmg + .zip (must run on macOS)
```

Tagged releases are built for both platforms by `.github/workflows/release.yml`. The published
installers are unsigned, so Windows SmartScreen and macOS Gatekeeper warn on first launch.

## Model providers

| Provider | How it connects | Budget gate |
| --- | --- | --- |
| Ollama | Probed on `http://127.0.0.1:11434` at startup and from **Scan local runtimes** | Free — never blocked |
| Google Gemini | `GOOGLE_AI_API_KEY`, or the Integrations screen | Paid |
| OpenRouter | `OPENROUTER_API_KEY`, OpenAI-compatible `/chat/completions` | Paid |
| NVIDIA NIM | `NVIDIA_API_KEY` against `integrate.api.nvidia.com/v1` | Free tier (no per-token price) |
| Claude Code CLI | Found on PATH and verified with one live headless prompt | Uses your subscription |
| Codex CLI | Found on PATH | Uses your subscription |

CLI providers run only when chosen explicitly (`preferredProvider`) and always inside
`data/cli-runs/<workspace>`, never in the application directory. `POST /api/workspaces/:id/models/test`
makes one real routing call so you can see which provider answered and what it cost.

## Verify

```bash
npm run typecheck        # client
npm run api:typecheck    # server + worker + shared
npm run test:server      # 36 tests: approvals, queue, workers, security, planner, HTTP end-to-end
npm run build
```

Current results are recorded in `docs/IMPLEMENTATION_STATUS.md`.

## How a command flows

```text
dashboard -> POST /api/workspaces/:id/commands
          -> planner (deterministic, optional model)
          -> tasks row per step (leases, retries, dependencies)
          -> runner or local worker claims a task
          -> agent writes artifacts into the project sandbox
          -> outbound action? -> approval required (payload hash bound)
          -> executor -> provider adapter -> external_actions + audit log
```

Generated sites are written to the project sandbox and served at
`/api/workspaces/:id/projects/:projectId/site` after static QA.

## Local worker

The worker connects outbound only; the server never dials into your machine.

```bash
npm run worker:pair -- --code ABC123 --root "C:/path/to/projects"   # code from Settings
npm run worker:run
```

It enforces a sandbox root, an allowlisted command set, Playwright captures in an isolated profile and
FFmpeg/FFprobe media inspection. Pairing codes are single-use and short-lived; tokens are stored hashed
and can be revoked from Settings.

## Approval and safety model

- Outbound sends, publishes, deploys, spend, deletions and active security tests require an approval.
- Approval is bound to the SHA-256 of the exact action payload; editing the payload invalidates it.
- Rejections and expiry are enforced server-side; a pause switch stops all execution.
- The suppression list blocks opted-out recipients at execution time.
- Active security testing needs a recorded authorisation: exact hosts, methods, validity window, rate limit.
- No scraping behind logins, no CAPTCHA or rate-limit evasion, no invented lead data.
- Integration secrets are encrypted at rest (AES-256-GCM) and never returned to the browser.

## Repository map

```text
src/                     React dashboard (API-driven, 50 themes)
server/
  routes.ts              HTTP API surface
  auth.ts                local owner session + optional Supabase JWT
  db/                    schema, store, migrations
  orchestrator/          planner, command intake, runner
  agents/                14 agents + registry
  tools/                 allowlisted tool registry with audit
  approvals/             policy, hash binding, decisions
  actions/               approved-action executor
  integrations/          credential vault, health checks, provider adapters
  workers/               pairing, jobs, revocation
  security/              authorised-scope validation
  outreach/              suppression list
shared/schemas.ts        Zod contracts shared by API, worker and UI
worker/                  outbound local worker + sandboxed tools
tests/server/            Node test suite (in-memory DB, no network)
docs/                    product spec, integration notes, safety, status
supabase/migrations/     optional hosted-auth schema
```

## Known limits

- Browser check covered onboarding and the Home dashboard only; the other tabs were not clicked through.
- Ollama is verified live against a real local daemon (detection, attachment and a real generation);
  hosted providers (OpenAI, Anthropic, Gemini, OpenRouter, NVIDIA NIM) were not exercised because no
  keys exist in this environment. Claude Code is installed here but signed out, which the health check reports.
- Playwright E2E spec targets the previous static demo and is not part of the passing checks.
- Local-first single-owner auth; hosted multi-tenant deployment is not provisioned.

See `docs/IMPLEMENTATION_STATUS.md`, `docs/SAFETY_AND_COMPLIANCE.md` and `docs/PRODUCT_SPEC.md`.
