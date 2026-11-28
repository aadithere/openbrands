# OpenBrands Agent Handoff Pack

This folder is intended to be handed directly to a coding agent (Codex, Claude Code, Cursor, Windsurf or another repository-aware engineering agent) together with the repository root.

## Start here

1. Open `MASTER_AGENT_PROMPT.md` and follow it as the primary instruction.
2. Read `PROJECT_STATUS_AND_START.md` to understand what exists and what is missing.
3. Follow `IMPLEMENTATION_ROADMAP.md` milestone by milestone.
4. Use `ACCEPTANCE_TESTS.md` as the definition of done.
5. Use the task prompts in `prompts/` to delegate parallel work only after shared contracts and boundaries are agreed.

## Contents

- `MASTER_AGENT_PROMPT.md` — principal build instruction and full product requirements.
- `IMPLEMENTATION_ROADMAP.md` — milestones, workstreams and release gates.
- `ARCHITECTURE_DECISIONS.md` — locked decisions and state/event contracts.
- `WORKFLOWS_AND_AGENT_SPECS.md` — Brand, Freelance, video, website and security workflows.
- `INTEGRATION_CONTRACTS.md` — provider integration requirements.
- `DATA_MODEL_REQUIREMENTS.md` — required entities, RLS and data rules.
- `ACCEPTANCE_TESTS.md` — measurable tests.
- `SECURITY_AND_AUTONOMY.md` — tool, outreach, media and approval boundaries.
- `PROJECT_STATUS_AND_START.md` — honest baseline inventory and first actions.
- `prompts/` — focused prompts for delegated engineering work.
- `reference-screenshots/` — user-supplied dashboard references.

## Important

The included repository is a starter, not a completed autonomous agent. The handoff explicitly requires the implementing agent to verify baseline status, implement missing systems, run tests and report blockers. External providers may need credentials, app approval, account eligibility or paid usage. Do not assume all services are free.
