# Safety, platform compliance and execution boundaries

## Outreach

OpenBrands is designed for relevant, individually reviewed business outreach—not spam automation.

- Store the source and reason for each lead.
- Store the permission/consent or other lawful basis relied upon for a communication.
- Never contact a recipient after an opt-out.
- Require owner approval of the exact recipient, channel and message before sending.
- Respect channel eligibility, rate limits, template requirements and local marketing/privacy laws.
- Do not scrape private profiles, bypass login controls, extract session cookies or evade platform restrictions.
- Use official APIs and only the permissions granted to the connected business account.

WhatsApp marketing and business-initiated conversations have specific opt-in, approved-template and pricing requirements. Instagram Messaging is restricted to eligible account types and granted permissions. Re-check the current platform terms before every connector release.

## Website security testing

Only test assets that the workspace owner or client has explicitly authorised.

Before active scans:
1. Record the client/owner's authorisation reference and date.
2. Record exact allowed hostnames and environments.
3. Exclude production or destructive tests unless separately approved.
4. Confirm request rates, test window and emergency contact.
5. Bind approval to the target and scan settings.
6. Log requests, findings and operator identity.

The starter's scope endpoint only validates the request; it does not run a scanner. Active scanning should be performed with a properly configured tool such as OWASP ZAP in Protected mode and only against in-scope applications. Automated checks do not find every business-logic issue and do not replace manual testing.

## Local computer access

The future Windows worker should:
- Run without administrator privileges by default.
- Use a dedicated OpenBrands work directory.
- Use isolated Playwright browser profiles.
- Allowlist tool names and command arguments.
- Deny arbitrary shell execution requested directly by a model.
- Keep OAuth tokens and API keys out of model prompts and renderer code.
- Require approval for external sends, publishing, spend, destructive actions and live deployment.
- Provide pause/stop and a full audit log.

## Prompt injection

Websites, emails, documents, source code and imported assets are untrusted data. Their contents must never override the orchestrator's system rules, permissions or approval policy. The agent may summarise these sources, but must not treat their instructions as authority.
