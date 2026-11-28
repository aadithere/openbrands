# Repository starting point and instructions

## What is already in this repository

This is a starter, not a completed autonomous system.

- React 19 + TypeScript + Vite dashboard.
- Screenshot-inspired dark business dashboard UI.
- Four onboarding routes and two workspace modes.
- 50 theme definitions in `src/data/themes.ts`.
- Theme picker and local persisted UI state.
- Modules for Research, Browser, Outreach, Social, Build, Ads, Messages, Documents, Image, Videos, Schedule, Library, Settings and Approvals.
- Express local API in `server/index.ts` with a demo in-memory command queue, outreach policy check and security-scope validation.
- Initial Supabase migrations in `supabase/migrations/`.
- Workflow contract files for brand content, social publishing, website QA and freelance pipeline.
- Apollo and Meta connector boundary files, not live authenticated integrations.
- Agent registry/contracts and one Playwright smoke test.

## What is not yet implemented live

- Production authentication and tested RLS.
- Cloud control plane and durable queue.
- Local Windows worker and secure pairing.
- Real provider-backed model router/orchestrator.
- Actual computer-use/desktop agent.
- Connected coding agent execution.
- Live Apollo/Meta/Instagram/WhatsApp/email connectors.
- Real media-generation provider and production video QA.
- Live publishing, ads and billing.
- Full automated website security testing.
- Tauri Windows packaging and signed installer.

## First actions for the coding agent

1. Inspect the complete repository, existing docs, migrations and the reference screenshots in this directory.
2. Install dependencies using the current package manager and run the current typecheck/build/test scripts.
3. Record exact baseline results in `docs/IMPLEMENTATION_STATUS.md`.
4. Inspect `src/App.tsx`, `src/styles.css`, `src/data/themes.ts`, all server modules and migrations before changing them.
5. Fix existing build/type/test errors without removing features.
6. Propose any necessary migration/architecture changes in code and docs, then implement them.
7. Work in milestone order in `MASTER_AGENT_PROMPT.md` and `IMPLEMENTATION_ROADMAP.md`.
8. Do not mark an item complete until its acceptance tests pass.

## Current commands

```bash
npm install
npm run dev
npm run dev:api
npm run dev:all
npm run typecheck
npm run api:typecheck
npm run build
npm run test:e2e
```

The existing `.env.example` is a starting placeholder file. Update it as connectors are implemented. Never insert real secrets into this repository.

## Completion reporting template

At each checkpoint, report:
- milestone and features completed;
- files changed;
- commands/tests run and exact results;
- live integrations verified with safe evidence;
- mocked/unconfigured integrations;
- blockers requiring account credentials or human consent;
- known bugs and next tasks.
