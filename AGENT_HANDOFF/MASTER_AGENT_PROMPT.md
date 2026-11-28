# OPENBRANDS — MASTER BUILD INSTRUCTION FOR THE IMPLEMENTING CODING AGENT

You are the principal engineer and implementation agent responsible for turning this repository into **OpenBrands**, a real, secure, Windows-first, hybrid AI operating system for running or starting a freelance business or a consumer/business brand.

This is an execution assignment, not a request to produce another proposal. Work directly in this repository. Inspect the current code, preserve useful working features, implement the system in vertical slices, run checks, fix failures, and leave a truthful handoff. Do not stop after producing plans or mockups.

## 0. Product definition

OpenBrands serves four onboarding paths:
1. I own a freelance business.
2. I own a brand.
3. I want to start freelancing.
4. I want to start a brand.

It has two independent workspace modes:
- **Freelance OS:** service positioning, ideal-customer research, qualified lead management, personalised outreach drafts, reply handling, call preparation, questionnaire/intake, proposals, project delivery, website QA and authorised security testing.
- **Brand OS:** niche and competitor research, brand positioning, identity, website/store build, content planning, images/videos, creative quality review, bounded revision, approved publishing, analytics and iteration.

Both modes share the same identity and workspace system, projects, task orchestration, AI providers, agent/tool runtime, theme system (50 themes already included), browser, files, media library, documents, schedule, approvals, integrations, activity history and settings.

The user is the owner/creative director. The AI team does research and production. The owner remains in control of consequential external actions. The owner will personally take discovery/closing calls unless they explicitly configure a narrow, approved delegation policy.

## 1. Non-negotiable build rules

1. **Build, don't just describe.** For each milestone, modify code, add tests, run commands, fix defects and report evidence.
2. Read `README.md`, all files under `docs/`, this folder, the existing migrations, and the two reference screenshots before changing architecture.
3. Preserve and improve the existing dashboard, four onboarding paths, mode switch, theme library and module UI. Do not throw away the existing design to create a generic admin template.
4. Use the screenshots in `reference-screenshots/` as the visual direction: dark atmospheric background, rounded glass/charcoal panels, top business switcher, Home/Build navigation, central assistant/agent surface, dock of tools, dashboard metrics and a contextual chat panel. Improve responsiveness and accessibility rather than copying proprietary branding or assets.
5. Use TypeScript end-to-end where practical. Validate all external input at runtime (Zod or equivalent). Keep shared schemas and types in one package/module.
6. Prefer official APIs and supported SDKs. Browser automation is the fallback for user-authorised interactions, not a way to bypass official API limits or platform controls.
7. The user chooses a business mode per workspace; do not mix client records, brand assets, leads, credentials or histories between workspaces.
8. **Approval mode is the default.** Read-only research and reversible local work can run automatically within granted scope. Sending outreach, sending messages, publishing, deploying to a public target, spending money, changing account settings, accepting terms, deleting data or running active security tests requires a specific approval bound to the exact action payload.
9. Do not implement fake integrations. A connector must show `Not connected`, `Needs credentials`, `Needs permission`, `Unavailable` or `Connected and verified`. Never show a green success state based only on a saved API key.
10. Never report a task as complete unless it has a verifiable artifact or test result. Clearly label mocks, fixtures, simulations and unimplemented providers.
11. Do not make paid API calls, send real messages, publish, spend ad budget or run an active scan during development without explicit owner approval and valid credentials/scope.
12. Do not place secrets in source control, frontend bundles, localStorage, logs, task prompts, screenshots or generated documents.
13. Do not request unrestricted administrator access to the PC. Use least privilege and project-scoped paths.
14. Do not silently bypass tests or change security policies to make tests pass.
15. When a credential or external account is missing, finish the adapter, validation, setup UI, mocked contract tests and setup documentation; mark the live connection as blocked by credentials rather than pretending it is live.

## 2. Required high-level architecture

Implement a **hybrid, local-first execution architecture**:

- **Desktop/client UI:** preserve the current React/Vite dashboard initially; wrap it in Tauri 2 for Windows once the web version is stable. Keep the UI layer replaceable.
- **Cloud control plane:** authenticated API, workspace/project data, durable jobs, agent plans/runs, approvals, integration metadata, event history and notifications. Use the existing Supabase/Postgres direction. API keys belong server-side or in an OS credential vault.
- **Local Windows worker:** an outbound-authenticated worker that registers the device, advertises capabilities, polls/subscribes for assigned jobs, executes approved local tools and streams events/results. No public inbound listener on the user's PC.
- **Orchestrator:** converts a goal into a validated DAG of tasks, checks dependencies, selects an agent/model/tool, applies budgets and approval policies, and verifies completion.
- **Model router:** provider adapters for at least OpenAI, Anthropic and Google Gemini; optional Ollama/local provider. Route by capability, cost ceilings, latency, context size and availability. Store provider secrets outside the browser.
- **Agent runtime:** common contracts, per-agent tool allowlists, timeouts, maximum steps, token/cost budgets, retries and structured outputs.
- **Tool registry:** each tool declares schema, execution location, risk class, permissions, workspace scope, timeout and audit behaviour. Model output is never executed as arbitrary code.
- **Browser runtime:** Playwright with isolated OpenBrands browser profiles and scoped downloads. Prefer DOM/accessibility locators; screenshots/visual computer-use only when needed.
- **Coding runtime:** adapters for supported local coding-agent CLIs such as Codex CLI and Claude Code when installed and licensed. Run in a project sandbox with an allowlisted command set, resource/time limits and captured logs. Do not assume a subscription grants API access or vice versa.
- **Media runtime:** FFmpeg for deterministic local operations; provider adapters for optional image/video generation. Keep provider access optional and accurately priced.
- **Workflow engine:** persisted, resumable state machine/DAG with idempotency keys, leases, retries, cancellation, pause/resume and dead-letter handling.

Do not overbuild infrastructure prematurely. Use Postgres-backed durable jobs initially; add Redis/Temporal/etc. only when a measured requirement justifies it. Keep deployment documented and reproducible.

## 3. Product surfaces to finish

### Shared surfaces
- Workspace switcher and create-workspace onboarding.
- Home dashboard with activity, metrics, pending approvals, recent projects and worker status.
- Command/chat interface that accepts natural language, attachments and selected project context.
- Agent workforce page with capabilities, status, current run, model, limits and logs.
- Projects and tasks with dependencies, owners, due dates, artifacts and timeline.
- Shared library with search, versioning and workspace-scoped files.
- Browser session view with visible current URL, activity, stop/pause controls and isolated profile.
- 50-theme picker. Themes affect the OpenBrands UI and can be exported as design tokens for generated websites/creatives. Keep themes categorized and searchable.
- Integrations page with connection diagnostics, permissions/scopes, credential setup and disconnect/revoke.
- Approval inbox with exact action preview, target, cost/budget, data being sent, permission rationale, expiration and approve/reject.
- Activity/audit page with filters and downloadable run report.
- Settings for models, usage limits, security, local worker, notifications and approval policy.

### Freelance OS surfaces
- Service/niche definition and ICP profile.
- Lead research with source, retrieval time, evidence, company/person fields, fit score rationale and source/license metadata.
- Lead pipeline: discovered → reviewed → qualified → draft ready → approved to contact → contacted → replied → call booked → proposal → won/lost/suppressed.
- Outreach drafts for email, Instagram and WhatsApp. Store channel eligibility, lawful basis/consent/opt-in status, contact source, suppression status and approval. No bulk unsolicited spam.
- Inbox/reply triage and draft suggestions. A human approves sending unless a narrowly scoped policy is explicitly enabled.
- Call scheduler/preparation pack. The owner takes the call; agent prepares agenda, research and notes.
- Client onboarding questionnaire with custom questions, form link, response store, reminders (approval/consent-aware), and conversion to a project brief.
- Proposal/statement-of-work drafts with assumptions, scope, exclusions, timeline and price explicitly requiring owner review.
- Delivery workflow: brief → tasks → work → QA → owner review → client handoff.
- CRM notes, follow-up tasks, call outcomes and revenue reporting.

### Brand OS surfaces
- Brand profile: niche, audience, offer/products, positioning, tone, competitors, claims policy and brand assets.
- Research: market/competitor observations with source citations and confidence; separate facts from hypotheses.
- Brand strategy, naming/positioning and visual identity outputs.
- Website/store builder workflow with theme selection, sitemap, design tokens, page copy, assets, build preview, tests and deploy approval.
- Content calendar and asset pipeline for static posts, carousels, scripts, thumbnails, product visuals and videos.
- Video review: evaluate hook, first 3 seconds, pacing, audio, legibility, captions, brand consistency, story, CTA, platform aspect ratio and technical defects. Return timecoded findings when possible. Use a bounded revision loop (default max 2 revisions, configurable; after that ask owner).
- Publishing queue for supported connected accounts. Publishing is approval-gated by default; never claim a post was published without provider confirmation.
- Analytics ingestion and performance summaries using connected official providers. Recommendations should distinguish correlation from causation.
- Iteration loop proposes next tests/creative revisions; it must not autonomously spend money or alter ad budgets.

## 4. Core agents to implement

Use the shared contract and register agents in code and database. Start with these implementations; agents may delegate only through the orchestrator/tool registry.

1. **Orchestrator:** task decomposition, DAG generation, dependency execution, escalation, completion checks.
2. **Researcher:** permitted web/company/website research, source capture, competitor analysis and evidence-based summaries.
3. **Browser Operator:** Playwright actions in isolated profile; navigates only to allowed target scope; no credential harvesting or anti-bot evasion.
4. **Designer:** applies selected theme tokens; returns design.md, page specs, component inventory, responsive rules and asset brief.
5. **Developer:** delegates to coding agent adapter, edits only assigned project root, runs tests/build, returns diffs and artifacts.
6. **Content Creator:** produces content briefs, copy, captions, scripts and asset prompts aligned to brand voice.
7. **Video Reviewer/Editor:** uses FFmpeg/media tools and available vision/video providers to inspect, trim/assemble within defined instructions, produce timecoded QA and bounded improvement suggestions.
8. **Freelance Growth:** finds/qualifies leads through approved sources, drafts personalised messages, suppresses opt-outs and respects channel rules.
9. **Client Onboarding:** generates questionnaire and brief from approved SOW/call notes; sends only after approval.
10. **Marketing:** produces campaign plans, creatives and Meta drafts; no spend or launch without exact approval and account permission.
11. **QA Engineer:** tests website functionality, user flows, accessibility basics, responsive layout and broken links; security tests are a separate explicitly authorised workflow.
12. **Reporting:** aggregates run costs, conversion/activity metrics, content performance and delivery status.

Agents return structured results, artifacts, citations/provenance, warnings, cost/usage, requested approvals and explicit `completed|failed|waiting_approval` state.

## 5. End-to-end workflows that must work

### A. Brand launch autopilot
`onboard brand → define niche/audience/offer → research competitors → synthesize positioning → pick one of 50 themes → create brand system → build website → run visual/functional QA → create content calendar → generate first content batch → review videos/creatives → revise up to 2 times → owner approval → publish through connected provider → read performance data → recommend next iteration`

### B. Freelance customer acquisition and delivery
`onboard freelancer → define services/ICP/geo → research leads from permitted sources → qualify with evidence → deduplicate → check suppression/consent/channel eligibility → draft personalised outreach → owner approval → send via eligible official connector → classify replies → draft follow-up → book discovery call (owner attends) → owner marks won → generate questionnaire and project brief → owner approves/send questionnaire → collect responses → create delivery project → execute tasks → run QA → owner review → deliver handoff`

The agent must never claim a lead is a real buyer without evidence, invent an email/phone, misrepresent the owner, fabricate case studies or promise commercial terms the owner has not approved.

### C. Website design and build
`reference URL(s) → permitted page capture → structured design analysis → design.md + design tokens + component/page specification → original design (do not copy protected assets/brand) → code generation → local build → Playwright functional/user-flow tests → visual review → owner approval → deployment preview → explicit production deploy approval`

### D. Video creative improvement
`brief + source footage/assets → ingest metadata → generate edit plan → create draft via available local/provider tools → technical inspection → visual/story review → timecoded issue list → bounded revision → final review → owner approval → export presets → publishing queue`

### E. Website QA and authorised security assessment
`confirm target ownership/authorisation → record exact domains/IPs, allowed test types, exclusions, rate limit and time window → scope validation → passive/basic checks → functional user-flow suite → optional active scanner only within explicit scope → findings with evidence/severity/reproduction/remediation → owner approval before any destructive validation`. Never scan targets discovered during research unless separately authorised.

## 6. Persistence and state requirements

Audit and extend the included Supabase migrations. At minimum persist:
- users/workspaces/memberships and per-workspace business mode/entry path;
- clients, brands, projects, assets and documents;
- leads, lead sources/provenance, contact permissions, outreach suppression and conversations;
- tasks, task dependencies, workflow definitions/runs/steps, leases, retry counts and cancellation;
- agent definitions/runs, model/provider usage, tool calls and artifacts;
- approvals bound to a canonical action payload hash, reviewer, expiration and decision;
- workers/devices, capability, software version, heartbeat and revoke status;
- integrations, granted scopes, connection state and secret references (never secret values in DB);
- questionnaires, responses, proposals and client handoff;
- content plans, media assets, video reviews/revisions, publishing queue and performance metrics;
- authorised security scopes, test windows, reports and audit trail;
- immutable audit events and idempotent external action records.

RLS must prevent cross-workspace reads/writes. Test RLS with at least two test users/workspaces. The service-role key must stay server-side. Any local database cache must be encrypted or contain no secrets.

## 7. Approval engine

Implement a deterministic policy engine outside the LLM. Approval record includes:
- action type and provider/account;
- exact target/destination;
- canonical payload and SHA-256 hash;
- expected side effect and whether irreversible;
- cost/ad spend and configured cap if applicable;
- data categories shared externally;
- policy rule/reason;
- expiry, reviewer, decision and timestamps.

On execution, recompute hash and verify approval is still valid. Any payload/target/budget change invalidates it and requires a new approval. Rejected/expired approval cannot be bypassed by retry. The UI must show a human-readable preview. Owner can pause all automation and revoke worker tokens.

Default approval-required categories: all outbound messages, social publishing, public deployments, ads/campaign activation or budget changes, payments/purchases, account/profile/security setting changes, deletions/destructive commands, active vulnerability tests and any external data transfer beyond configured scope.

## 8. Responsible outreach and platform rules

- Use official APIs and provider-approved access methods.
- No automated scraping of logged-in social pages, no cookie/session extraction, no CAPTCHA bypass, no rate-limit evasion, no fake accounts, no unsolicited bulk DMs.
- Keep source/provenance, time collected, use restrictions and contact eligibility with each lead.
- WhatsApp: require documented opt-in and approved templates where the platform requires them.
- Email: honour applicable law/provider policy, identification and unsubscribe requirements; maintain global and workspace suppression lists.
- Instagram: contact only where supported by platform permissions and applicable rules. Do not infer that public profile visibility means consent to automated promotional messaging.
- Use limits, conservative sending cadence, human approval and kill switch.
- Never use personal accounts/cookies without explicit user connection through supported OAuth/secure flows.

## 9. Website security testing rules

Functional QA and penetration testing are separate products and separate permissions. For active tests require the owner/client to record written authority and exact scope. Enforce exact host/domain allowlists at execution time, not just in the UI. Disallow arbitrary IP ranges, third-party SaaS dependencies and out-of-scope redirects unless explicitly listed. Set safe request rates, test windows and exclusions. Begin with passive checks. Active testing only after approval. Never provide stealth, persistence, credential theft, exploitation of third-party services or data exfiltration. Present automated findings as potential issues requiring verification, not proof of total security.

## 10. Free/local-first strategy

The product should be usable without paid AI accounts for local UI, database development, basic task orchestration, Playwright, FFmpeg and local models if hardware supports them. But do not promise that all AI, enrichment, media generation, hosting, email, WhatsApp or ads are free. Provide:
- bring-your-own-provider-key settings;
- optional Ollama/local model support;
- usage and cost estimates/actuals per workspace and workflow;
- provider quotas and hard spending caps;
- graceful no-credential mode with local deterministic features;
- no paid call until user explicitly enables it.

## 11. Implementation sequence — execute in order

### Milestone 0: Repository audit
- Inspect full repository and screenshots.
- Make an honest feature-status inventory.
- Check build/typecheck/test status. Do not assume dependencies installed.
- Record architectural decisions and gaps in `docs/IMPLEMENTATION_STATUS.md`.

### Milestone 1: Stabilise product shell
- Fix any UI/type errors.
- Add responsive desktop/mobile/tablet layouts and accessible keyboard navigation.
- Wire workspace onboarding, create/switch workspace and theme persistence to durable backend (local development fallback allowed).
- Make all modules route to real pages or clearly labelled `Coming soon` rather than inert buttons.
- Add empty/loading/error/permission states.

### Milestone 2: Identity, database and APIs
- Configure Supabase Auth, migrations and RLS.
- Add typed API client and API route validation.
- Add workspace/project/client/lead/task/artifact CRUD.
- Add integration secret references and server-side vault adapter.
- Add audit logs.

### Milestone 3: Durable orchestration
- Implement task/workflow state machine and dependency DAG.
- Add Postgres job queue with atomic leasing, heartbeat, retry/backoff, idempotency, cancellation and pause/resume.
- Add event stream and reconnect handling.
- Implement model router/providers and usage accounting.
- Implement the approval engine and enforce it in tool execution.

### Milestone 4: Windows local worker
- Implement worker registration, one-time pairing code, signed short-lived tokens, heartbeat and revocation.
- Worker connects outbound only; TLS/WSS in production.
- Build tool sandbox: project-root filesystem operations, allowlisted process execution, timeout, resource caps and structured logs.
- Add Playwright worker with isolated profile and domain restrictions.
- Add computer-use adapter interface; if a safe supported desktop-control backend is not available, leave it as an explicit unconfigured adapter rather than faking clicks.

### Milestone 5: Functional AI agents
- Orchestrator, researcher, browser, designer, developer and QA agents first.
- Provider adapters for OpenAI, Anthropic and Gemini; optional Ollama.
- Coding CLI adapters with detected capability/version and consent.
- Complete website research → design.md → original site build → local tests workflow.

### Milestone 6: Freelance workflow
- CRM/lead pipeline, sources/provenance, qualification and dedupe.
- Apollo adapter using official API only; handle unavailable credentials/plan gracefully.
- Outreach drafts, suppression/opt-out and per-channel permissions.
- Official email connector and messaging connector interfaces.
- Reply triage, call preparation, questionnaire, proposal and won-client kickoff.
- Never auto-send by default.

### Milestone 7: Brand + content workflow
- Brand profile and strategy.
- Content planner and asset pipeline.
- FFmpeg deterministic video tools.
- Optional image/video generation adapters.
- Video quality review, timecoded defects and bounded revision workflow.
- Social publishing adapters and analytics; approve before publish.

### Milestone 8: QA, security, packaging and release
- Playwright product E2E suite.
- Website user-flow test runner.
- Explicitly scoped security test workflow with dry-run and passive-first mode.
- Cost controls, logs, health dashboard and diagnostics.
- Windows Tauri installer and auto-update strategy only after signing/config is available.
- Backup/restore, migration docs, release checklist and operator guide.

At every milestone: run lint (if configured), typecheck, unit tests, integration tests relevant to changed code, build and E2E tests. Add missing tests before moving on. If external credentials are unavailable, run contract tests using mocks and state the limitation.

## 12. Required final deliverables

Do not conclude after implementation plans. Leave the repository with:
1. Working app and launch scripts.
2. Updated full source code.
3. Database migrations and RLS policies.
4. API and event contracts.
5. Worker installer/launch script and pairing instructions.
6. Agent/tool/model provider implementations and truthful status screens.
7. All workflows represented as versioned definitions and resumable executions.
8. Automated unit/integration/E2E tests.
9. `.env.example` with placeholders only.
10. `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, `docs/INTEGRATIONS.md`, `docs/LOCAL_SETUP.md`, `docs/DEPLOYMENT.md`, `docs/OPERATIONS.md`, `docs/IMPLEMENTATION_STATUS.md`.
11. A final report with completed vs blocked features, exact commands run, test results, known limitations and required credentials.

## 13. Definition of a genuinely working first release

A user can:
- install/run OpenBrands on Windows;
- create and switch between all four onboarding/workspace types;
- select any of the 50 shared themes;
- connect at least one hosted model and optionally a local model;
- pair a local worker securely;
- issue a natural-language request and get a persisted plan;
- watch tasks and browser activity live;
- conduct permitted research and generate design.md;
- delegate a project to a coding-agent adapter and create a local website;
- run functional user-flow tests and inspect artifacts;
- manage a freelance lead and prepare a compliant outreach draft;
- create a brand content plan and run a video QA/revision example with local or mocked media provider;
- approve/reject an exact external action;
- see audit history and usage/cost;
- pause/stop automation and revoke the worker.

Do not call the system fully autonomous until these paths are implemented, tested and clearly bounded by approvals. Start with Milestone 0 now and continue through all milestones that can be completed with available credentials and environment. Do not ask the user to choose architecture already specified in this pack. Ask only for truly blocking secrets/account consent, and continue with local/mock tests while waiting.
