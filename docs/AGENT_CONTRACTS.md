# Agent contracts

All agents use the common schemas in `server/agent-contracts.ts`. The registry in `server/agents/registry.ts` declares each agent's allowed tool names, maximum steps and runtime.

## Agent response requirements

Every run must return:

- A machine-readable status.
- A short human-readable summary.
- Structured output.
- A list of workspace-relative artifacts.
- A stable error code when execution fails.

Agents may request approval but cannot approve their own actions. They cannot invent a permission record or change a lead's opt-out state.

## Initial roles

| Agent key | Responsibility | Allowed tool boundary |
|---|---|---|
| orchestrator | Plan and delegate | Tasks, project context, approval requests, status |
| researcher | Competitor and market evidence | Public pages, browser screenshots, save research |
| brand_strategist | Audience, positioning, offer | Project context and documents |
| designer | Design system and creative direction | Theme library and asset briefs |
| developer | Website implementation | Restricted project files, allowlisted commands, local tests |
| content_producer | Scripts and content briefs | Brand context, documents, media briefs |
| video_reviewer | Video quality review | Media metadata, extracted transcript, frame inspection |
| growth_researcher | Lead research | Configured provider and public business pages |
| outreach_writer | Individual outreach drafts | Lead and permission records, save draft only |
| client_success | Questionnaire and kickoff | Questionnaire drafts, project plans and docs |
| qa_engineer | User-flow and authorised security QA | Playwright, exact-scope validation, QA reports |

## Tool rules

- Every tool has an execution location (`cloud` or `local`) and risk (`read`, `write`, `external`, `financial`, `destructive`).
- Tool input must be validated against a schema before execution.
- Local tools are restricted to an allowlisted project directory.
- External tools must re-check approval against the exact payload immediately before the action.
- Approval hashes must use canonical JSON; changing recipient, message, destination, account, amount or schedule invalidates approval.
- The model receives only the tool descriptions and fields required for the current task.
