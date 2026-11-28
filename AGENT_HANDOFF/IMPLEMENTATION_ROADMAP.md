# OpenBrands implementation roadmap and execution contract

## Product north star
OpenBrands is one shared AI business operating system with two workspace modes (Freelance and Brand) and four entry paths. It automates research, planning, creation, operations and measurement. The owner approves consequential external actions and remains the human closer for sales calls by default.

## Build order and acceptance gates

| Stage | Build | Acceptance gate |
|---|---|---|
| 0. Audit | Inspect source, screenshots, docs, migrations and build status | `IMPLEMENTATION_STATUS.md` reports verified existing vs missing functionality |
| 1. App shell | Responsive dashboard, onboarding, workspace switching, theme chooser, route states | All 4 paths create isolated workspaces and reload correctly |
| 2. Identity/data | Auth, RLS, migrations, CRUD, audit | Cross-workspace access tests prove isolation |
| 3. Orchestration | Durable task queue, DAG, model router, run events, approvals | Task survives API/worker restart and cannot bypass approvals |
| 4. Local worker | Pairing, secure outbound connection, scoped tools, Playwright | Worker executes a scoped browser job and can be revoked |
| 5. Core agents | Orchestrator, Researcher, Browser, Designer, Developer, QA | Reference URL → design.md → original local site → tests |
| 6. Freelance OS | Lead source, qualification, CRM, outreach draft, reply triage, call prep, questionnaire, SOW | Test lead journey to approved questionnaire; no unapproved send |
| 7. Brand OS | Brand strategy, content calendar, creative generation adapters, video QA/revision, publishing | Test content flow with fixture/local tools and publishing approval |
| 8. Release | Security, E2E, diagnostics, packaging, deployment and backup docs | Release checklist passes and limitations are disclosed |

## Workstream decomposition

### A. Product/UI
- Maintain screenshot-inspired dark dashboard.
- Add responsive app shell, command center and module routing.
- Build workspace selector and four-path onboarding.
- Make Brand/Freelance modes clear and independent.
- Implement shared theme gallery with 50 presets and live preview.
- Build projects, agents, task timeline, artifacts, approvals, integrations and settings.
- Add accessibility, keyboard navigation and empty/loading/error states.

### B. Identity/data
- User authentication and device pairing.
- Workspace memberships/roles and strict RLS.
- Projects, clients, brands, assets, leads, conversations and tasks.
- Workflow/agent/tool run storage, artifacts, events and usage.
- Approvals with hash-bound payload.
- Content calendar, video reviews, publishing queue and analytics.
- Intake questionnaires, responses, proposals and delivery handoff.
- Security authorisations and audit trails.

### C. Agent/orchestration
- Shared typed contracts and Zod validation.
- Planner returns DAG, not free-form shell instructions.
- Scheduler supports atomic claim/lease/heartbeat/retry/cancel/resume.
- Model router supports providers and budget selection.
- Agent context includes only relevant workspace/project memory.
- Tool registry enforces allowlists and risk classes.
- Agent run budget: max steps, max runtime, max model spend and max retries.
- Structured errors, trace IDs, cost metrics and evidence.

### D. Local execution
- Windows worker with outbound WSS connection.
- One-time pairing flow; credentials in OS credential store.
- Project root sandbox; block path traversal and symlinks escaping root.
- Process runner with explicit command allowlist, timeout and output caps.
- Playwright browser profile isolated from personal browser.
- Domain allowlist and download directory restrictions.
- Coding CLI detection and project-scoped invocation.
- FFmpeg tool with explicit input/output path controls.
- Computer-use adapter only if safe provider exists; no unrestricted keyboard/mouse access.

### E. Freelance automation
- Lead sourcing via official APIs and permitted/public sources.
- Lead source provenance and data freshness.
- Dedupe and evidence-based scoring.
- Suppression and contact permission checks before any channel action.
- Draft outreach personalised from evidence, never fabricate.
- Human approval before first send and all sends by default.
- Reply intent classification and next-step drafts.
- Booking/call preparation, owner attends call.
- Closed-won creates questionnaire and kickoff plan, not a false commitment.
- Questionnaire response compiles into an editable brief.
- Proposal, SOW and invoicing integrations are drafts pending owner review.

### F. Brand automation
- Brand onboarding and offer/product profile.
- Market/competitor research with citations and confidence labels.
- Theme-to-design-token export.
- Website build through Framer official integration if available or coding agent.
- Content strategy, calendar, copy, assets and video briefs.
- Video review rubric and timecoded findings.
- Max 2 automatic revision attempts by default; owner review after.
- Publish only after approval and platform permission check.
- Performance analytics and experiment suggestions.

## Definition of done for every feature
- UI has real loading, success, empty and error states.
- API validates request and checks identity, workspace and authorization.
- Database persists state; no in-memory-only state for core work.
- Audit event emitted for consequential state changes.
- Unit test for core logic; integration test for DB/API; E2E for critical UI.
- Documentation and `.env.example` updated.
- Failure/timeout/retry path tested.
- No unsupported success claims or fake connected states.

## Release gates
1. Security review and RLS proof.
2. No secrets found in frontend bundle, logs or repository.
3. Workspace isolation tests pass.
4. Approval bypass tests pass (must deny).
5. Worker revocation test passes.
6. Outreach suppression/opt-out tests pass.
7. Security scope tests reject out-of-scope hosts and redirects.
8. E2E suite covers four onboarding paths and core workflow.
9. Backup and restore procedure tested.
10. Windows install/uninstall/start/stop checked on a real Windows environment or clearly marked as not verified.
