# OpenBrands integration contracts

All connectors follow the same lifecycle and are optional. Use official APIs, provider SDKs and documented OAuth flows. A connector without credentials is still implemented as a typed adapter with validation, mock contract tests and clear setup guidance.

## Common connector interface

```ts
export type IntegrationState =
  | 'not_configured' | 'needs_credentials' | 'connecting'
  | 'connected_unverified' | 'connected_verified' | 'error' | 'revoked';

export interface ConnectorHealth {
  state: IntegrationState;
  accountLabel?: string;
  grantedScopes: string[];
  missingScopes: string[];
  checkedAt?: string;
  message: string;
}

export interface Connector {
  id: string;
  capabilities: string[];
  health(): Promise<ConnectorHealth>;
  disconnect(): Promise<void>;
}
```

Connector methods must return typed provider errors, retryability and rate-limit metadata. Never log bearer tokens or personal data unnecessarily.

## Model providers

- OpenAI: text/vision/model capabilities as supported by selected API; structured output where available.
- Anthropic: messages/tool-use capabilities as supported.
- Google Gemini: generate/content/vision capabilities as supported.
- Ollama: local endpoint, model discovery and health check; never assume a model is installed.

Store provider, model, capability, context limits, pricing metadata (editable/fetched), secret reference, timeout and enabled state. Model router reports actual token/cost when provider returns it; estimates are labelled estimates.

## Coding agents

- Detect executable path/version and feature availability.
- Keep adapter separate for Codex CLI, Claude Code and future tools.
- Require explicit project root, command, timeout and environment allowlist.
- Run in sandboxed directory and capture stdout/stderr/exit code/diff/artifacts.
- Never pass secrets into prompts or process args; use environment injection only for the exact child process when required.
- Do not assume a CLI is installed, logged in or licensed. Add a setup/diagnostic screen.

## Browser

Use Playwright in an isolated profile. Record allowed domains, session owner, current URL and browser action log. No scraping behind login unless user directly authorises the exact account and the service rules permit automation. No anti-bot evasion, CAPTCHA bypass or rate-limit circumvention.

## Apollo

Official API adapter only. Implement authentication configuration, endpoint selection based on current documented account access, rate limits/credits, source metadata, deduplication and explicit data-use handling. Do not scrape Apollo web UI or bypass credits/seat restrictions. Mark lead enrichment unavailable when account lacks endpoint/credits.

## Meta / Instagram

Official Meta APIs only. Model app review, business/creator account eligibility, granted scopes, webhook verification, token expiration, rate limits and content-format constraints. Separate create-draft from publish. Publish requires per-post approval by default. Never promise API coverage for features the current account/app does not have.

## WhatsApp Business

Use supported WhatsApp Business Platform integration. Track opt-in evidence, message category, template approval, template language and account state. Never send marketing messages without required opt-in. Expose template, policy and pricing requirements in UI. All initial messages and default follow-ups require approval.

## Email

Use connected OAuth email provider or a reputable transactional email service. Respect unsubscribe/suppression. Store message ID, recipient, send status and provider response. Never send without valid approval and sender configuration. For user mailbox, create drafts first unless user approved send action.

## Framer / website builders

Use official documented MCP/API/export capabilities when available. Check exact account plan and capabilities. If not available, use a coding agent to create a standalone site and explain that it is not a Framer-native project. Never invent an MCP server or endpoint.

## Image/video generation

Adapters for configured providers. Make provider, model, prompt, input asset rights, generation duration, resolution, watermark/licensing terms and cost visible. Keep local FFmpeg processing deterministic and free of provider assumptions. Do not send client files to a provider without workspace permission/approval.

## Analytics and ads

Read-only analytics connector can be enabled independently. Campaign creation and all spend/budget changes are financial/external actions requiring explicit approval that displays ad account, objective, audience, placements, creatives, schedule and maximum spend. Enforce spend caps where platform allows; fail closed if budget cannot be reliably bounded.

## Deployment

Separate preview deploy and production deploy. Show git commit, project, domain, environment, build result and expected charges. Production deploy requires approval. Never expose deployment tokens to browser UI.
