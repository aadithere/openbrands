# OpenBrands product specification

## Product promise

OpenBrands is a shared AI operating system for starting and running either a freelance business or an independent brand. It helps users research, create, communicate, manage work and improve delivery from one workspace.

## Entry paths

| Entry path | Mode | Initial setup |
|---|---|---|
| I own a freelance business | Freelance | Services, ideal clients, portfolio, current pipeline |
| I own a brand | Brand | Brand name, category, audience, products/offers, channels |
| I want to start freelancing | Freelance | Skill selection, service package, starter portfolio, target market |
| I want to start a brand | Brand | Idea validation, audience, offer, name and identity exploration |

Users can create multiple independent workspaces, each with its own mode, theme, niche and settings. A workspace can add many projects and clients. The product should not lock a user into a single mode forever.

## Shared capabilities

- Command center and natural-language task intake.
- Research and controlled browser.
- Website builder/developer workflow.
- 50 shared design themes and token export.
- Brand assets, image and video production briefs.
- Documents, client questionnaires and proposals.
- Schedule and workflow calendar.
- Library and project-scoped artifacts.
- Approval center and audit history.
- User-flow testing and authorised security QA.

## Brand OS

1. Validate the niche and audience using permitted data sources.
2. Define positioning, promise, offer and differentiators.
3. Generate identity direction and apply one of the shared themes.
4. Build the website and test the critical user journey.
5. Plan a content calendar and produce scripts/assets.
6. Review video quality: hook, pacing, clarity, captions, audio, brand fit, CTA, format.
7. Generate bounded revisions and compare the result against the original review.
8. Prepare social posts and campaigns as drafts.
9. Require a human approval for publishing, spending and external outreach.
10. Review performance and update the content hypothesis.

## Freelance OS

1. Help the user choose a service and market.
2. Create service packages, portfolio and case-study pages.
3. Research relevant companies and contacts through allowed public sources and connected providers.
4. Score prospect fit with evidence and source URLs.
5. Create contextual, individual message drafts.
6. Require human review before sending; honour opt-outs and channel-specific rules.
7. Track replies, qualification and discovery call bookings.
8. Keep the user responsible for the actual discovery call and scope negotiation.
9. After the owner marks a deal closed-won, prepare the client folder and intake questionnaire.
10. Convert questionnaire responses into the scope, task plan, timeline and delivery checklist.
11. Run site QA, user-flow tests and authorised security checks.
12. Prepare a handoff pack and request client sign-off.

## Agent roles

- Orchestrator: plan and delegate; no unrestricted tools.
- Researcher: collect evidence and sources; do not fabricate leads.
- Brand strategist: positioning, audience and offer hypothesis.
- Designer: token systems, design briefs and original visual direction.
- Developer: coding agent adapter and website implementation.
- Content producer: scripts, captions, shot lists and creative briefs.
- Video reviewer: identify quality issues and recommend revisions.
- Growth researcher: lead fit, opportunity and channel research.
- Outreach writer: create drafts, not unsupervised bulk sends.
- Client success: questionnaire, kickoff pack and follow-up drafts.
- QA engineer: user-flow and authorised security test plans.

## Shared design themes

The starter includes 50 shared themes. Each theme is a set of design tokens, not a full prebuilt site. Generated work should export a `design.md` and a token file that preserves the chosen theme while still allowing per-project customisation.

## Approval policy

Always require human approval for:
- Sending an email, Instagram DM or WhatsApp message.
- Publishing social posts or stories.
- Creating, enabling or changing ad campaigns and spend limits.
- Making payments or purchases.
- Deploying to a live domain.
- Deleting or overwriting important user data.
- Running active security tests.

Approval must be bound to the exact action payload, destination/account, amount (when applicable) and expiry. Changing any of those details invalidates the approval.

## Phase 1 acceptance criteria

- Dashboard launches locally.
- User can complete all four onboarding paths.
- Brand/Freelance mode changes the dashboard context.
- All 50 themes appear and can be selected.
- Dock modules open usable workspace panels.
- User can add a task to the local queue.
- Demo approvals can be reviewed and resolved locally.
- API safety checks reject outreach without permission and approval.
- Website scope validation rejects a host not explicitly listed.
