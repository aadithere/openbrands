# OpenBrands acceptance test catalogue

These are required product tests. Implement the tests in the actual test framework; this document is not itself evidence that they pass.

## P0 — Security and isolation
- [ ] Anonymous user cannot access private workspace data.
- [ ] Workspace A user cannot read/write Workspace B data through Supabase or API.
- [ ] Frontend bundle contains no service-role key, provider secret or worker signing secret.
- [ ] Logs/events redact access tokens, cookies, email content where not necessary and secrets.
- [ ] Revoked worker cannot reconnect or claim a job.
- [ ] Tool call outside project sandbox is rejected, including `../`, symlink and absolute-path escape.
- [ ] Unapproved external action is denied by backend even if UI sends a forged request.
- [ ] Approval with modified payload/target/budget hash is denied.
- [ ] Expired/rejected approval is denied; agent cannot approve itself.
- [ ] Out-of-scope domain and redirect are rejected by browser/security runner.
- [ ] Active scan is denied absent valid written authorisation and specific active-test approval.
- [ ] Suppressed/opted-out contact cannot be queued or sent.

## P0 — Onboarding and workspaces
- [ ] All four onboarding paths create the correct mode and entry-path value.
- [ ] Multiple workspaces can be created and switched.
- [ ] Brand/Freelance records do not cross-contaminate.
- [ ] Selected theme persists after reload and applies to shared dashboard.
- [ ] Exactly 50 themes are available, searchable and previewable.
- [ ] User can change theme without changing data or workflow configuration.

## P1 — Command and orchestration
- [ ] Command submission validates empty/oversized input and attachment metadata.
- [ ] Planner produces schema-valid DAG and detects cycles/unknown agents.
- [ ] Independent tasks can run concurrently within configured concurrency limit.
- [ ] Dependent task waits until prerequisite completed.
- [ ] Worker outage leaves task recoverable after lease expiry.
- [ ] Retry is bounded and idempotent.
- [ ] Pause/cancel prevents new tool actions and safely handles in-flight action.
- [ ] Progress events reconnect without losing final state.
- [ ] Model routing respects selected provider, capabilities and spend cap.
- [ ] Missing provider credential yields actionable blocked state, not fake completion.

## P1 — Research/design/build
- [ ] Researcher stores source URL, timestamp, summary and evidence for each factual claim.
- [ ] Design agent generates complete design.md using required sections.
- [ ] Generated design tokens derive from selected theme or explicitly explain deviations.
- [ ] Developer writes only within sandboxed project root.
- [ ] Build/typecheck test results are persisted.
- [ ] QA produces test report and screenshots/artifacts.
- [ ] Public deployment cannot occur without exact approval.

## P1 — Freelance workflow
- [ ] Lead includes source/provenance and evidence; no invented contact details.
- [ ] Dedupe prevents repeated record creation.
- [ ] Fit score displays factor-level rationale and uncertainty.
- [ ] Draft is personalised only from evidence and approved profile facts.
- [ ] Sending is blocked without channel eligibility and approval.
- [ ] Opt-out immediately suppresses all future sends.
- [ ] Call preparation uses actual record and owner-confirmed availability.
- [ ] Closed-won creates questionnaire/project draft without automatically sending.
- [ ] Questionnaire responses map into an editable brief.
- [ ] Price, scope and delivery promises require owner approval.

## P1 — Brand workflow
- [ ] Brand profile has required fields and claim restrictions.
- [ ] Competitor research separates sourced facts from hypotheses.
- [ ] Content plan includes format, channel, audience, message, CTA and date.
- [ ] Video review returns findings with timestamp/severity/category/confidence.
- [ ] Revision count never exceeds configured limit without owner approval.
- [ ] Publishing is queued as draft and requires approval.
- [ ] Provider API failure leaves item failed/needs attention, not published.
- [ ] Analytics metrics show source and reporting period.

## P1 — Worker/browser/coding
- [ ] Pairing code is single-use and expires.
- [ ] Worker credentials are stored in OS secure storage where available.
- [ ] Worker outbound-only mode verified; no open inbound listener.
- [ ] Playwright runs with dedicated isolated user data directory.
- [ ] Browser domain policy blocks disallowed navigation and redirects.
- [ ] Downloads are stored under project sandbox and type/size validated.
- [ ] Coding CLI is detected and version reported; missing CLI shown honestly.
- [ ] Commands run with timeout/output caps and no shell interpolation from untrusted strings.

## P2 — Release and operations
- [ ] Windows install/start/stop/uninstall verified on Windows.
- [ ] Update mechanism verifies signatures before install.
- [ ] Database backup and restore tested.
- [ ] Worker reconnect and task recovery tested after machine restart.
- [ ] Cost dashboard sums provider usage without double counting.
- [ ] User can export/delete workspace data according to retention policy.
- [ ] Error reporting has trace IDs without leaking secrets.
