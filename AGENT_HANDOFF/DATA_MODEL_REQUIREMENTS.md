# OpenBrands data model requirements

The repository already contains initial Supabase migrations. Review and extend them; do not blindly replace existing tables or weaken their RLS. Use additive migrations and test against a clean database.

## Core entities

### Identity and workspace
- `profiles`: user preferences and profile metadata.
- `workspaces`: owner, mode (`brand|freelance`), entry path, niche, theme, settings.
- `workspace_members`: roles and permissions.
- `workers`: paired local devices, public key/token hash, capabilities, last heartbeat, revocation timestamp.
- `integrations`: provider, account label, state, scopes, secret reference, expiry metadata.
- `model_configs`: provider/model/capabilities/budget/secret reference.

### Business data
- `brands`: voice, positioning, audience, offers, products, restrictions, proof points.
- `clients`: contacts, company, source, status, notes.
- `projects`: workspace, mode, client/brand, objective, status, due date, theme.
- `leads`: company/contact, evidence, fit score explanation, source provenance, eligibility, pipeline stage.
- `lead_sources`: provider, URL/record id, retrieval time, source terms/use notes.
- `contact_permissions`: channel, opt-in/permission evidence, status, timestamp and source.
- `suppression_entries`: global/workspace opt-out, reason, normalized channel/address and timestamps.
- `conversations`/`messages`: thread state, direction, channel, provider IDs, draft/sent/replied state, approval link.
- `questionnaires`, `questionnaire_questions`, `questionnaire_responses`: templates, versions and response history.
- `proposals`/`statements_of_work`: editable draft, pricing, terms, approval and status.

### Execution
- `tasks`: task hierarchy, dependencies, priority, status, input/output, attempt count.
- `workflow_definitions`: versioned JSON/DAG, schema and enabled state.
- `workflow_runs`: durable execution state, input/output, trace, worker and lease.
- `workflow_steps`: step config, dependencies, result, retry state.
- `agent_definitions`: key/version, prompt/config, tool allowlist, model policy and limits.
- `agent_runs`: agent/model/usage, status, input/output, errors and timing.
- `tool_calls`: tool name/version, sanitized input, risk, approval reference, result/error, duration.
- `approvals`: exact canonical payload/hash, destination, cost, reason, status, reviewer, expiry.
- `artifacts`: workspace/project/run, storage path, local path, MIME, checksum, version, provenance.
- `events`/`audit_events`: immutable lifecycle and security events.

### Brand/content
- `content_plans`, `content_items`, `content_assets`, `video_reviews`, `video_findings`, `revision_attempts`, `publishing_queue`, `published_posts`, `analytics_snapshots`, `experiments`.

### QA/security
- `test_suites`, `test_runs`, `test_cases`, `test_results`.
- `security_authorisations`: authorising person, evidence, scope, exclusions, methods, window, limits and expiry.
- `security_targets`: exact allowlisted hosts/addresses and port constraints.
- `security_test_runs`, `security_findings`.

## Mandatory data rules
- Add `workspace_id` to workspace-owned rows and enforce RLS.
- Use foreign keys and cascade rules deliberately; preserve audit records on deletion where required.
- Use `created_at`, `updated_at`, actor IDs and versioning for mutable business records.
- Store provider tokens/secrets in a vault; database stores only references.
- Do not store raw session cookies or passwords.
- Store source provenance and permission evidence for leads.
- Keep suppression entries even when a lead/client is archived.
- Store approval payload hash and verify before execution.
- Use idempotency keys and provider operation IDs for all external actions.
- Keep audit logs append-only for regular app roles.
- Add indexes for workspace/status, due date, run ID, and lookup keys.
- Add retention/deletion policies for PII, conversations, raw media and security evidence.

## RLS acceptance tests
Create two users in two separate workspaces. Assert that user A cannot select, insert, update, delete or infer the existence of user B's clients, leads, assets, conversations, tasks, integrations or artifacts. Test both direct table access and API endpoints. Service-role access is restricted to backend service only.
