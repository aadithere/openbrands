# OpenBrands architecture decisions

| ID | Decision | Rationale / constraint |
|---|---|---|
| ADR-001 | Hybrid local/cloud architecture | Cloud persists state and coordinates; Windows worker handles local files, browser and coding tools. |
| ADR-002 | Local worker makes outbound authenticated connections | No public inbound port or remote shell on the user's PC. |
| ADR-003 | Multi-provider model router | Provider can be swapped; model selection based on capability, budget, latency and availability. |
| ADR-004 | Human approval is default | External and irreversible side effects require deterministic approval enforcement. |
| ADR-005 | Shared core across Brand and Freelance | Same projects, themes, agents, tools, approvals and history with workspace-specific workflows. |
| ADR-006 | PostgreSQL durable job queue initially | Simpler operations; add dedicated queue only when measured throughput requires it. |
| ADR-007 | Playwright-first browser automation | Prefer DOM/accessibility interaction and official APIs; visual control is fallback. |
| ADR-008 | Coding agents run in project sandboxes | Their access is restricted to the assigned project and allowlisted commands. |
| ADR-009 | Functional QA separated from security testing | User-flow tests don't require penetration-testing permission; active security tests do. |
| ADR-010 | Cost visibility and hard caps | Local/open-source paths may be free; model, data, messaging, hosting and media providers can charge. |
| ADR-011 | Local-first development mode | App remains useful with no external credentials; connectors expose honest setup states. |
| ADR-012 | Preserve current Vite/React starter | Stabilise and extend before migrating to more infrastructure; wrap in Tauri when stable. |

## Required state model

Task lifecycle: `draft → pending → queued → running → waiting_approval → running → completed | failed | cancelled`.

Workflow lifecycle: `draft → queued → running ↔ paused → completed | failed | cancelled`.

Approval lifecycle: `pending → approved | rejected | expired | cancelled`. Approval is immutable; a changed action creates a new approval.

Worker lifecycle: `unpaired → paired/online → offline → revoked`. Revocation invalidates worker credentials immediately.

Integration lifecycle: `not_configured → needs_credentials → connecting → connected_unverified → connected_verified | error | revoked`.

## Event envelope

All realtime events should carry:

```json
{
  "id": "uuid",
  "type": "task.progress",
  "occurredAt": "ISO-8601",
  "workspaceId": "uuid",
  "projectId": "uuid-or-null",
  "workflowRunId": "uuid-or-null",
  "taskId": "uuid-or-null",
  "agentRunId": "uuid-or-null",
  "workerId": "uuid-or-null",
  "traceId": "uuid",
  "payload": {}
}
```

Never include API keys, OAuth tokens, cookies, full sensitive message bodies or unnecessary personal data in events.
