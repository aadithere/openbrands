# Integration plan

This starter intentionally provides connector boundaries rather than pretending that accounts are already connected.

| Integration | Planned use | Prerequisites | Starter status |
|---|---|---|---|
| Apollo | Company/contact research and enrichment | Apollo account, API key, endpoint eligibility and credits | Adapter placeholder |
| Instagram / Meta | Eligible messaging, publishing and insights | Meta app, professional account, permissions, app review where required | Adapter placeholder |
| WhatsApp Business Platform | Customer support and opted-in business messaging | Business setup, approved templates where required, recipient permission and pricing review | Not wired |
| Email provider | Send approved proposals and follow-ups | Verified sending domain, provider account, consent/lawful-basis process, unsubscribe handling | Not wired |
| OpenAI / Anthropic / Google | Model routing | Server-side API keys and usage controls | Wired (key required, unverified here) |
| OpenRouter | Model routing across hosted and `:free` models | OpenRouter key | Wired (key required, unverified here) |
| NVIDIA NIM | OpenRouter-style chat completions on build.nvidia.com | NVIDIA Developer key with a free endpoint | Wired (key required, unverified here) |
| Ollama | Local inference | Local daemon on `127.0.0.1:11434` | **Verified live**: auto-detected, attached, real generation |
| Claude Code CLI | Headless coding runs on your subscription | `claude` on PATH and signed in | Wired; detection + live probe verified, signed-out state reported |
| Codex CLI | Headless coding runs | `codex` on PATH | Wired; not installed in this environment |
| Notion | Import documents as Markdown artifacts | Internal integration token; the page shared with that integration | Wired (token required, unverified here) |
| Playwright | Browser automation and user-flow tests | Local worker, isolated browser context | Workflow design only |
| OWASP ZAP | Authorised web security test support | Written authorisation, exact scope, scan policy and security operator | Scope validator only |
| FFmpeg | Local media transforms | Local FFmpeg installation | Planned |
| Framer / Vercel / GitHub | Website build/deploy workflow | Account and authorised API or CLI access | Not wired |

## Recommended connector sequence

1. Model provider (for task planning and drafting).
2. Local worker and Playwright.
3. GitHub and Vercel for website delivery.
4. Apollo for permitted lead research.
5. Email provider for approved one-to-one communication.
6. Meta publishing/messaging after app review and account eligibility.
7. WhatsApp Business Platform after opt-in and template workflows are implemented.
8. Video/image providers only after a local editing pipeline and quality-review schema exist.

## Cost expectations

The app shell, theme library, local queue, Playwright, FFmpeg and ZAP are free/open-source components. Hosted AI, Apollo credits, messaging, premium media generation, hosting, domain registration and payment services may cost money. “Free forever for every action” is not a technically honest promise.

## Official documentation to re-check before implementing live adapters

- Apollo API overview: https://docs.apollo.io/reference/apollo-api
- WhatsApp Business Messaging Policy: https://whatsappbusiness.com/policy/
- Meta Graph API messaging reference: https://developers.facebook.com/docs/graph-api/reference/v27.0/message
- Meta Instagram Messaging changelog: https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog
- OWASP ZAP active scan guidance: https://www.zaproxy.org/docs/desktop/start/features/ascan/
- OWASP ZAP scope guidance: https://www.zaproxy.org/docs/desktop/start/features/scope/
