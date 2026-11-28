import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { themes } from '../../src/data/themes.js';
import type { ThemePreset } from '../../src/types.js';
import { routeModel } from '../models/router.js';
import { fetchPublicPage } from '../lib/net-guard.js';
import { invokeTool } from '../tools/registry.js';
import { projectRoot, saveArtifact, workspaceRoot } from '../artifacts.js';
import { enqueueJob } from '../workers/service.js';
import { analyseVideo, ffmpegAvailable, withinRoot } from '../lib/media.js';
import { getLead, pipelineCounts, serializeLead } from '../leads/service.js';
import { usageSummary } from '../usage.js';
import type { WorkspaceRow } from '../workspaces/service.js';
import { apolloSearch } from '../integrations/actions.js';
import { workspaceCredentials } from '../integrations/credentials.js';

export interface AgentContext {
  workspaceId: string;
  workspace: WorkspaceRow;
  projectId: string | null;
  taskId: string;
  runId: string;
  agentKey: string;
  objective: string;
  planStep: string;
  input: Record<string, unknown>;
  themeId: string;
}

export interface AgentOutcome {
  status: 'completed' | 'failed' | 'waiting_approval';
  summary: string;
  output?: Record<string, unknown>;
  approvalId?: string;
  artifacts?: string[];
}

type Handler = (ctx: AgentContext) => Promise<AgentOutcome>;

function themeFor(themeId: string): ThemePreset {
  return themes.find((theme) => theme.id === themeId) ?? themes[0];
}

function toolContext(ctx: AgentContext) {
  return { workspaceId: ctx.workspaceId, agentRunId: ctx.runId, projectId: ctx.projectId, taskId: ctx.taskId, agentKey: ctx.agentKey };
}

function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>"')]+/g) ?? [];
  return Array.from(new Set(matches)).slice(0, 5);
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' '),
  ).trim();
}

function pageMeta(html: string) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
  const description = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html)?.[1] ?? '';
  const headings = Array.from(html.matchAll(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi)).slice(0, 12).map((match) => ({
    level: Number(match[1]),
    text: htmlToText(match[2]).slice(0, 200),
  }));
  return { title: decodeEntities(title), description: decodeEntities(description), headings };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function siteDirectory(ctx: AgentContext): string {
  if (ctx.projectId) return path.join(projectRoot(ctx.workspaceId, ctx.projectId), 'site');
  return path.join(workspaceRoot(ctx.workspaceId), 'sites', ctx.taskId);
}

async function maybeModel(ctx: AgentContext, prompt: string, system: string): Promise<{ text: string | null; provider: string; model: string; blocked?: string }> {
  try {
    const response = await routeModel({ workspaceId: ctx.workspaceId, system, prompt, maxTokens: 900 });
    return { text: response.text, provider: response.provider, model: response.model };
  } catch (error) {
    return { text: null, provider: 'none', model: 'none', blocked: (error as Error).message };
  }
}

/* ------------------------------------------------------------------ researcher */
const researcher: Handler = async (ctx) => {
  const supplied = Array.isArray(ctx.input.urls) ? (ctx.input.urls as string[]) : [];
  const urls = Array.from(new Set([...supplied, ...extractUrls(ctx.objective)])).slice(0, 5);
  if (urls.length === 0 && ctx.workspace.website) urls.push(ctx.workspace.website);

  if (urls.length === 0) {
    const content = `# Research scope\n\nNo permitted public URL was supplied for this request, so no factual claims were generated.\n\n## What is needed\n- One or more public reference or competitor URLs, or a connected research provider.\n- The owner's own description of the business (already recorded: ${ctx.workspace.niche || 'niche not set'}).\n\n## Hypothesis (not a fact)\nThe request "${ctx.objective}" still needs sources before it can support positioning decisions.\n`;
    const artifact = await invokeTool('save_artifact', {
      name: 'research-scope.md',
      artifactType: 'research',
      content,
    }, toolContext(ctx));
    return {
      status: 'completed',
      summary: 'No public sources were provided. No claims were invented; a scope note was saved.',
      output: { sources: [], blockedReason: 'No permitted public URL supplied.', artifactId: artifact.artifactId },
      artifacts: [String(artifact.artifactId)],
    };
  }

  const sources: Array<Record<string, unknown>> = [];
  const failures: string[] = [];
  for (const url of urls) {
    try {
      const page = await fetchPublicPage(url);
      const meta = pageMeta(page.body);
      const text = htmlToText(page.body).slice(0, 2500);
      sources.push({
        requestedUrl: url,
        finalUrl: page.url,
        status: page.status,
        title: meta.title,
        description: meta.description,
        headings: meta.headings,
        excerpt: text,
        retrievedAt: nowIso(),
        contentType: page.contentType,
      });
    } catch (error) {
      failures.push(`${url}: ${(error as Error).message}`);
    }
  }

  const markdown = [
    `# Source-backed research`,
    '',
    `Objective: ${ctx.objective}`,
    `Retrieved: ${nowIso()}`,
    '',
    ...sources.map((source) => [
      `## ${source.title || source.finalUrl}`,
      `- URL: ${source.finalUrl}`,
      `- Retrieved: ${source.retrievedAt}`,
      `- HTTP status: ${source.status}`,
      source.description ? `- Meta description: ${source.description}` : '',
      '',
      'Headings observed:',
      ...(source.headings as Array<{ level: number; text: string }>).map((heading) => `- H${heading.level}: ${heading.text}`),
      '',
      'Excerpt (verbatim, truncated):',
      `> ${String(source.excerpt).slice(0, 1200)}`,
      '',
    ].filter(Boolean).join('\n')),
    failures.length ? `## Retrieval failures\n${failures.map((failure) => `- ${failure}`).join('\n')}` : '',
    '## Note',
    'These are observations from public pages at the retrieval time above. They are not a substitute for licensed market data or legal review, and no protected assets were copied.',
  ].filter(Boolean).join('\n');

  const artifact = await invokeTool('save_artifact', {
    name: 'research-sources.md',
    artifactType: 'research',
    content: markdown,
    metadata: { sources: sources.map((source) => source.finalUrl) },
  }, toolContext(ctx));

  return {
    status: sources.length > 0 ? 'completed' : 'failed',
    summary: sources.length > 0
      ? `Captured ${sources.length} public source(s) with retrieval timestamps and citations.${failures.length ? ` ${failures.length} URL(s) failed.` : ''}`
      : `All ${urls.length} source URL(s) failed: ${failures.join('; ')}`,
    output: { sources, failures, artifactId: artifact.artifactId },
    artifacts: [String(artifact.artifactId)],
  };
};

/* -------------------------------------------------------------- brand strategist */
const brandStrategist: Handler = async (ctx) => {
  const facts = {
    brand: ctx.workspace.name,
    niche: ctx.workspace.niche,
    website: ctx.workspace.website,
    request: ctx.objective,
  };
  const model = await maybeModel(
    ctx,
    [
      'Write a concise positioning draft using ONLY these owner-supplied facts. Label each assumption as a hypothesis. Do not invent customers, revenue, certifications, reviews or claims.',
      JSON.stringify(facts),
    ].join('\n'),
    'You are a brand strategist for a small business. Never fabricate testimonials, metrics or credentials. Return Markdown only.',
  );

  const content = [
    `# Brand brief — ${ctx.workspace.name}`,
    '',
    `Generated: ${nowIso()}`,
    '',
    '## Known facts (owner supplied)',
    `- Business: ${ctx.workspace.name}`,
    `- Niche: ${ctx.workspace.niche || 'not recorded'}`,
    `- Website: ${ctx.workspace.website || 'not recorded'}`,
    `- Request: ${ctx.objective}`,
    '',
    '## Positioning hypotheses (verify with the owner)',
    `- The offer should be described in terms of the problem solved for ${ctx.workspace.niche || 'the recorded niche'}.`,
    `- Differentiation must come from owner-verified proof points; none are recorded yet.`,
    `- The primary call to action should be low-friction (a short conversation), not a purchase, until pricing is approved.`,
    '',
    '## Unknowns to resolve before publishing',
    '- Verified proof points (projects, results, credentials).',
    '- Pricing and packaging.',
    '- Claims that require evidence under the applicable advertising rules.',
    '',
    model.text ? `## AI-assisted draft (verify before use)\n\n${model.text}\n\n_Provider: ${model.provider}/${model.model}. This draft is not verified fact._` : `## AI draft unavailable\n\n${model.blocked ?? 'No model provider configured.'}\n`,
    '',
    '## Next actions',
    '- Owner confirms or edits the hypotheses.',
    '- Designer turns the confirmed direction into a design system.',
  ].join('\n');

  const artifact = await invokeTool('save_document', { name: 'brand-brief.md', content }, toolContext(ctx));
  return {
    status: 'completed',
    summary: 'Drafted a brand brief that separates owner-supplied facts from hypotheses.',
    output: { artifactId: artifact.artifactId, aiAssisted: Boolean(model.text), model: model.text ? `${model.provider}/${model.model}` : null },
    artifacts: [String(artifact.artifactId)],
  };
};

/* -------------------------------------------------------------------- designer */
const designer: Handler = async (ctx) => {
  const theme = themeFor(ctx.themeId);
  const designMd = `# design.md — ${ctx.workspace.name}

## Project purpose and audience
- Business: ${ctx.workspace.name}
- Mode: ${ctx.workspace.mode === 'brand' ? 'Brand OS' : 'Freelance OS'}
- Niche: ${ctx.workspace.niche || 'not recorded'}
- Objective: ${ctx.objective}
- Audience: owner-defined; no demographic data has been invented.

## References and capture timestamp
${ctx.workspace.website ? `- Owner website: ${ctx.workspace.website}` : '- No reference URL supplied.'}
- Design system generated: ${nowIso()}
- No protected source code, imagery or brand assets were copied.

## Design summary
Original interface built from the shared OpenBrands theme "${theme.name}" (${theme.category}). ${theme.description}

## Color palette (contrast notes)
| Token | Value | Notes |
|---|---|---|
| Canvas | \`${theme.canvas}\` | Page background |
| Panel | \`${theme.panel}\` | Cards and navigation |
| Text | \`${theme.text}\` | Primary copy; keep ≥ 4.5:1 on canvas |
| Muted | \`${theme.muted}\` | Secondary copy only |
| Border | \`${theme.border}\` | Dividers and outlines |
| Accent | \`${theme.accent}\` | Primary action only |

## Typography scale
- Family: ${theme.font}, sans-serif
- Display: clamp(2.4rem, 6vw, 4rem), weight 700, tight tracking
- Heading: 1.5rem, weight 600
- Body: 1rem/1.65
- Caption: 0.8rem, muted colour

## Spacing, grid and containers
- 4px base unit; section spacing 64-96px desktop, 40px mobile.
- Container max-width 1120px with 24px gutters.
- 12-column grid on desktop; single column below 720px.

## Borders, radii and shadows
- Radius: ${theme.radius}
- Border: 1px solid ${theme.border}
- Shadow: ${theme.shadow}

## Component inventory and states
- Top navigation with skip link and focus-visible styles.
- Hero with primary and secondary actions.
- Service/product cards; hover raises the surface.
- Contact CTA with a form (draft; no backend submission).
- Footer with identification and opt-out/contact details.
- States: default, hover, focus-visible, disabled, error text for form validation.

## Page-by-page sections
1. Hero: value proposition, primary CTA, secondary CTA.
2. Offer: three concrete services/products (owner to confirm copy).
3. How it works: three steps.
4. Proof: intentionally empty until the owner supplies verified evidence.
5. Contact: email link and form draft.

## Responsive breakpoints
- ≥ 1024px: two-column hero.
- 720-1023px: stacked hero, two-column cards.
- < 720px: single column, 44px minimum tap targets.

## Motion and interaction
- 180ms ease transitions on hover and focus.
- No autoplay media; respect prefers-reduced-motion.

## Accessibility requirements
- Semantic landmarks, one h1 per page, labelled form controls.
- Focus-visible outlines on all interactive elements.
- Alt text for every image; none are decorative-only without alt="".
- Colour contrast checked against WCAG AA for body text.

## Asset inventory and rights
- No stock or third-party assets included.
- Owner must supply licensed media; provenance recorded in the library.

## Implementation notes and assumptions
- Static HTML/CSS/JS generated inside the project sandbox.
- Copy is a scaffold: owner review required before publishing.
- Deployment is a separate approval-gated action.
`;

  const tokens = `:root {
  --canvas: ${theme.canvas};
  --panel: ${theme.panel};
  --panel-strong: ${theme.panelStrong};
  --text: ${theme.text};
  --muted: ${theme.muted};
  --border: ${theme.border};
  --accent: ${theme.accent};
  --accent-soft: ${theme.accentSoft};
  --radius: ${theme.radius};
  --shadow: ${theme.shadow};
  --font-family: '${theme.font}', system-ui, sans-serif;
}
`;

  const design = await invokeTool('save_document', { name: 'design.md', content: designMd }, toolContext(ctx));
  const tokenArtifact = await invokeTool('save_artifact', {
    name: 'tokens.css',
    artifactType: 'design_tokens',
    content: tokens,
    mimeType: 'text/css',
    metadata: { themeId: theme.id },
  }, toolContext(ctx));

  return {
    status: 'completed',
    summary: `Generated design.md and design tokens from the "${theme.name}" theme.`,
    output: { artifactId: design.artifactId, tokensArtifactId: tokenArtifact.artifactId, themeId: theme.id },
    artifacts: [String(design.artifactId), String(tokenArtifact.artifactId)],
  };
};

/* ------------------------------------------------------------------- developer */
const developer: Handler = async (ctx) => {
  const theme = themeFor(ctx.themeId);
  const dir = siteDirectory(ctx);
  const sitePath = path.join(dir, 'index.html');
  if (!withinRoot(workspaceRoot(ctx.workspaceId), dir)) {
    return { status: 'failed', summary: 'Refused to write outside the workspace sandbox.' };
  }
  const model = await maybeModel(
    ctx,
    `Write 3 short marketing headlines (max 12 words each) for a ${ctx.workspace.mode} business called "${ctx.workspace.name}" in "${ctx.workspace.niche || 'an unspecified niche'}". Return only the headlines as a dash list. Do not invent proof, numbers or testimonials.`,
    'You write restrained marketing copy. Never invent facts, awards, metrics or testimonials.',
  );
  const headlines = model.text
    ? model.text.split('\n').map((line) => line.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean).slice(0, 3)
    : [];
  const heroLine = headlines[0] ?? (ctx.workspace.mode === 'brand'
    ? `${ctx.workspace.name} — built around what you actually do.`
    : `${ctx.workspace.name} — focused work, clearly delivered.`);

  const services = ctx.workspace.mode === 'brand'
    ? [
        { title: 'The offer', body: 'Describe the product or service with verifiable detail. Owner copy required before publishing.' },
        { title: 'How it works', body: 'Three concrete steps from first contact to delivery.' },
        { title: 'Why this brand', body: 'Only verified differentiators belong here. No invented reviews or metrics.' },
      ]
    : [
        { title: 'Discovery', body: 'A short conversation to confirm scope, constraints and success criteria.' },
        { title: 'Delivery', body: 'Clear milestones, written updates and a review checkpoint before handoff.' },
        { title: 'Handoff', body: 'Documented outcome, source files and a follow-up plan.' },
      ];

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(ctx.workspace.name)}</title>
  <meta name="description" content="${escapeHtml(`${ctx.workspace.name} — ${ctx.workspace.niche || 'services and offers'}.`)}">
  <link rel="stylesheet" href="styles.css">
</head>
<body data-theme="${theme.id}">
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="topbar">
    <span class="brand">${escapeHtml(ctx.workspace.name)}</span>
    <nav aria-label="Primary">
      <a href="#offer">Offer</a>
      <a href="#process">Process</a>
      <a href="#contact">Contact</a>
    </nav>
  </header>
  <main id="main">
    <section class="hero" aria-labelledby="hero-title">
      <p class="eyebrow">${escapeHtml(ctx.workspace.niche || 'Independent business')}</p>
      <h1 id="hero-title">${escapeHtml(heroLine)}</h1>
      <p class="lede">${escapeHtml(ctx.workspace.mode === 'brand' ? 'A calm, considered presence for a brand that would rather be clear than loud.' : 'Research, delivery and communication handled with a clear scope and a real deadline.')}</p>
      <div class="actions">
        <a class="button primary" href="#contact">Start a conversation</a>
        <a class="button secondary" href="#offer">See the offer</a>
      </div>
    </section>
    <section id="offer" class="cards" aria-labelledby="offer-title">
      <h2 id="offer-title">The offer</h2>
      <div class="grid">
        ${services.map((service) => `<article class="card"><h3>${escapeHtml(service.title)}</h3><p>${escapeHtml(service.body)}</p></article>`).join('\n        ')}
      </div>
    </section>
    <section id="process" class="process" aria-labelledby="process-title">
      <h2 id="process-title">How it works</h2>
      <ol>
        <li><strong>Intro call.</strong> Scope, constraints and a decision on fit — no pressure.</li>
        <li><strong>Written plan.</strong> Deliverables, timeline and what is explicitly out of scope.</li>
        <li><strong>Delivery and review.</strong> Work, review checkpoint, and handoff with documentation.</li>
      </ol>
    </section>
    <section id="proof" class="proof" aria-labelledby="proof-title">
      <h2 id="proof-title">Proof</h2>
      <p class="muted">Reserved for owner-verified case studies and testimonials. Nothing is shown here until real evidence is supplied.</p>
    </section>
    <section id="contact" class="contact" aria-labelledby="contact-title">
      <h2 id="contact-title">Contact</h2>
      <p>Tell me what you are trying to do. I will reply with an honest answer about fit.</p>
      <form id="contact-form" novalidate>
        <label for="name">Name</label>
        <input id="name" name="name" autocomplete="name" required>
        <label for="email">Email</label>
        <input id="email" name="email" type="email" autocomplete="email" required>
        <label for="message">What do you need?</label>
        <textarea id="message" name="message" rows="4" required></textarea>
        <p class="form-status" role="status" aria-live="polite"></p>
        <button class="button primary" type="submit">Prepare message</button>
        <p class="muted small">This static build does not send data. Connect an approved form endpoint before launch.</p>
      </form>
    </section>
  </main>
  <footer>
    <p>${escapeHtml(ctx.workspace.name)}${ctx.workspace.website ? ` · ${escapeHtml(ctx.workspace.website)}` : ''}</p>
    <p class="muted small">Generated by OpenBrands. Owner review required before publishing.</p>
  </footer>
  <script src="script.js"></script>
</body>
</html>
`;

  const css = `:root {
  --canvas: ${theme.canvas};
  --panel: ${theme.panel};
  --panel-strong: ${theme.panelStrong};
  --text: ${theme.text};
  --muted: ${theme.muted};
  --border: ${theme.border};
  --accent: ${theme.accent};
  --accent-soft: ${theme.accentSoft};
  --radius: ${theme.radius};
  --shadow: ${theme.shadow};
  --font: '${theme.font}', system-ui, sans-serif;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body { margin: 0; background: var(--canvas); color: var(--text); font-family: var(--font); line-height: 1.65; }
a { color: inherit; }
.skip-link { position: absolute; left: -999px; }
.skip-link:focus { left: 16px; top: 16px; z-index: 10; padding: 10px 14px; background: var(--accent); color: #111; border-radius: 8px; }
.topbar { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 22px clamp(18px, 5vw, 56px); border-bottom: 1px solid var(--border); position: sticky; top: 0; background: color-mix(in srgb, var(--canvas) 88%, transparent); backdrop-filter: blur(14px); z-index: 5; }
.brand { font-weight: 700; letter-spacing: -0.02em; }
 nav a { margin-left: 18px; text-decoration: none; color: var(--muted); font-size: 0.95rem; }
nav a:hover, nav a:focus-visible { color: var(--text); }
main { max-width: 1120px; margin: 0 auto; padding: 0 clamp(18px, 5vw, 40px); }
.hero { padding: clamp(64px, 12vw, 128px) 0 clamp(48px, 8vw, 88px); max-width: 780px; }
.eyebrow { text-transform: uppercase; letter-spacing: 0.16em; font-size: 0.75rem; color: var(--accent); font-weight: 700; }
h1 { font-size: clamp(2.2rem, 5.5vw, 3.8rem); line-height: 1.08; letter-spacing: -0.03em; margin: 14px 0 18px; }
.lede { color: var(--muted); font-size: 1.1rem; max-width: 620px; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }
.button { display: inline-flex; align-items: center; justify-content: center; min-height: 46px; padding: 0 20px; border-radius: 999px; text-decoration: none; font-weight: 700; border: 1px solid transparent; transition: transform 180ms ease, filter 180ms ease; }
.button:hover { transform: translateY(-1px); }
.button:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.primary { background: var(--accent); color: #10131c; }
.secondary { border-color: var(--border); color: var(--text); }
section { padding: clamp(40px, 7vw, 72px) 0; border-top: 1px solid var(--border); }
h2 { font-size: clamp(1.5rem, 3vw, 2.1rem); letter-spacing: -0.02em; margin: 0 0 22px; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
.card { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 22px; }
.card h3 { margin: 0 0 8px; font-size: 1.05rem; }
.card p { margin: 0; color: var(--muted); font-size: 0.95rem; }
.process ol { padding-left: 20px; color: var(--muted); display: grid; gap: 12px; }
.process strong { color: var(--text); }
.muted { color: var(--muted); }
.small { font-size: 0.8rem; }
.contact form { display: grid; gap: 8px; max-width: 520px; margin-top: 18px; }
label { font-size: 0.9rem; font-weight: 600; margin-top: 8px; }
input, textarea { width: 100%; padding: 11px 13px; border-radius: 10px; border: 1px solid var(--border); background: var(--panel); color: var(--text); font: inherit; }
input:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.form-status { min-height: 20px; font-size: 0.9rem; color: var(--accent); margin: 4px 0; }
footer { max-width: 1120px; margin: 0 auto; padding: 30px clamp(18px, 5vw, 40px) 60px; border-top: 1px solid var(--border); color: var(--muted); }
@media (max-width: 720px) { nav a { margin-left: 12px; font-size: 0.85rem; } .hero { padding-top: 56px; } }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } .button { transition: none; } }
`;

  const js = `const form = document.getElementById('contact-form');
if (form) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const status = form.querySelector('.form-status');
    if (!form.checkValidity()) {
      status.textContent = 'Please complete the required fields.';
      return;
    }
    status.textContent = 'Draft validated locally. No message was sent — this build has no connected endpoint.';
  });
}
`;

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(sitePath, html, 'utf8');
  fs.writeFileSync(path.join(dir, 'styles.css'), css, 'utf8');
  fs.writeFileSync(path.join(dir, 'script.js'), js, 'utf8');

  const artifacts: string[] = [];
  for (const [name, content, mime] of [
    ['index.html', html, 'text/html'],
    ['styles.css', css, 'text/css'],
    ['script.js', js, 'text/javascript'],
  ] as const) {
    const artifact = await invokeTool('save_artifact', {
      name,
      artifactType: 'website_file',
      content,
      mimeType: mime,
      metadata: { siteDirectory: dir, themeId: theme.id },
    }, toolContext(ctx));
    artifacts.push(String(artifact.artifactId));
  }

  return {
    status: 'completed',
    summary: `Built an original 1-page site in the project sandbox (${['index.html', 'styles.css', 'script.js'].join(', ')}).`,
    output: { siteDirectory: dir, files: ['index.html', 'styles.css', 'script.js'], aiAssisted: Boolean(model.text), headlines },
    artifacts,
  };
};

/* -------------------------------------------------------------- content producer */
const contentProducer: Handler = async (ctx) => {
  const channels = ctx.workspace.mode === 'brand' ? ['instagram', 'instagram', 'linkedin', 'instagram', 'youtube', 'instagram', 'instagram'] : ['linkedin', 'linkedin', 'instagram', 'email', 'linkedin', 'instagram', 'linkedin'];
  const angles = ctx.workspace.mode === 'brand'
    ? ['Product story', 'Behind the scenes', 'Customer question answered', 'Founder point of view', 'How it is made', 'Common mistake', 'Weekly recap']
    : ['Project walkthrough', 'Process lesson', 'Client question answered', 'Service explainer', 'Before/after approach', 'Pricing transparency', 'Weekly recap'];
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 1);
  const created: string[] = [];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + index);
    const caption = `${angles[index]}: a concrete note from ${ctx.workspace.name} about ${ctx.workspace.niche || 'the work'}. Owner review required — add real detail before publishing.`;
    const result = await invokeTool('create_content_item', {
      title: `${angles[index]} — ${date.toISOString().slice(0, 10)}`,
      contentType: channels[index] === 'youtube' ? 'video' : 'post',
      channel: channels[index],
      caption,
      scheduledAt: date.toISOString(),
    }, toolContext(ctx));
    created.push(String(result.contentItemId));
  }

  const calendar = [
    `# 7-day content calendar — ${ctx.workspace.name}`,
    '',
    `Generated: ${nowIso()}`,
    '',
    '| Date | Channel | Format | Angle | CTA |',
    '|---|---|---|---|---|',
    ...created.map((_, index) => {
      const date = new Date(start);
      date.setUTCDate(date.getUTCDate() + index);
      return `| ${date.toISOString().slice(0, 10)} | ${channels[index]} | ${channels[index] === 'youtube' ? 'short video' : 'static'} | ${angles[index]} | Invite a reply or a short call |`;
    }),
    '',
    '## Notes',
    '- All items are drafts in the workspace. Nothing is scheduled on a provider or published.',
    '- Captions need a real, owner-supplied detail before they are usable.',
    '- No engagement numbers are promised.',
  ].join('\n');

  const artifact = await invokeTool('save_document', { name: 'content-calendar.md', content: calendar }, toolContext(ctx));
  return {
    status: 'completed',
    summary: `Created ${created.length} draft content items and a calendar artifact. Publishing remains approval-gated.`,
    output: { contentItemIds: created, artifactId: artifact.artifactId },
    artifacts: [String(artifact.artifactId)],
  };
};

/* ------------------------------------------------------------------ video reviewer */
const videoReviewer: Handler = async (ctx) => {
  const inputPath = String(ctx.input.path ?? ctx.input.videoPath ?? '');
  if (!inputPath) {
    return {
      status: 'failed',
      summary: 'No video path was provided. Run video QA through the local worker with a file inside the project folder.',
      output: { needsWorker: true },
    };
  }
  if (!(await ffmpegAvailable())) {
    return { status: 'failed', summary: 'FFmpeg/ffprobe is not available on this machine, so no technical video review was performed.' };
  }
  const root = ctx.projectId ? projectRoot(ctx.workspaceId, ctx.projectId) : workspaceRoot(ctx.workspaceId);
  let resolved: string;
  try {
    resolved = withinRoot(root, path.isAbsolute(inputPath) ? inputPath : path.join(root, inputPath));
  } catch {
    return { status: 'failed', summary: 'The video path is outside the project sandbox. Move it into the project folder or use the local worker.' };
  }
  if (!fs.existsSync(resolved)) return { status: 'failed', summary: `Video not found at ${path.basename(resolved)}.` };

  const { probe, findings } = await analyseVideo(resolved);
  const maxRevisions = Number(ctx.input.maxRevisions ?? 2);
  const report = [
    `# Video review — ${path.basename(resolved)}`,
    '',
    `Reviewed: ${nowIso()}`,
    '',
    '## Technical metadata',
    `- Duration: ${probe.durationSeconds.toFixed(2)}s`,
    `- Resolution: ${probe.width}x${probe.height}`,
    `- Frame rate: ${probe.fps.toFixed(2)} fps`,
    `- Video codec: ${probe.videoCodec}`,
    `- Audio codec: ${probe.audioCodec ?? 'none'}`,
    `- Bitrate: ${Math.round(probe.bitrate / 1000)} kbps`,
    '',
    '## Findings',
    '| Timestamp | Category | Severity | Observation | Recommended change | Confidence |',
    '|---|---|---|---|---|---|',
    ...findings.map((finding) => `| ${finding.timestamp} | ${finding.category} | ${finding.severity} | ${finding.observation} | ${finding.recommendedChange} | ${finding.confidence} |`),
    '',
    '## Revision policy',
    `- Automatic revisions allowed: ${maxRevisions}. After that the owner decides.`,
    '- No publishing action is taken by this review. Publishing is a separate approval-gated step.',
  ].join('\n');

  const artifact = await invokeTool('save_artifact', { name: 'video-review.md', artifactType: 'video_review', content: report }, toolContext(ctx));
  const reviewId = randomUUID();
  db().run(
    `INSERT INTO video_reviews (id, workspace_id, content_item_id, report_path, findings, technical, revision_count, max_revisions, status, created_at)
     VALUES (?, ?, NULL, ?, ?, ?, 0, ?, 'reviewed', ?)`,
    reviewId,
    ctx.workspaceId,
    artifact.artifactId,
    JSON.stringify(findings),
    JSON.stringify(probe),
    maxRevisions,
    nowIso(),
  );
  return {
    status: 'completed',
    summary: `Reviewed ${path.basename(resolved)} with FFmpeg: ${findings.length} findings (${findings.filter((finding) => finding.severity === 'high').length} high severity).`,
    output: { reviewId, findings, probe, artifactId: artifact.artifactId, maxRevisions },
    artifacts: [String(artifact.artifactId)],
  };
};

/* -------------------------------------------------------------- growth researcher */
const growthResearcher: Handler = async (ctx) => {
  const configured = workspaceCredentials(ctx.workspaceId, 'apollo');
  if (!configured?.apiKey) {
    const note = [
      '# Lead sourcing status',
      '',
      `Generated: ${nowIso()}`,
      '',
      'Apollo is not connected, so no leads were generated. OpenBrands does not scrape logged-in pages, buy lists or invent contact details.',
      '',
      '## Options',
      '- Connect the Apollo official API in Settings → Integrations and re-run.',
      '- Add leads manually from your own recorded research.',
      '- Use the shared library to store evidence for each lead.',
      '',
      `Objective recorded: ${ctx.objective}`,
    ].join('\n');
    const artifact = await invokeTool('save_artifact', { name: 'lead-sourcing-status.md', artifactType: 'research', content: note }, toolContext(ctx));
    return {
      status: 'completed',
      summary: 'Apollo is not configured, so no leads were created. No contact details were invented.',
      output: { leadsCreated: 0, blockedReason: 'Apollo credentials missing.', artifactId: artifact.artifactId },
      artifacts: [String(artifact.artifactId)],
    };
  }

  const keywords = [ctx.workspace.niche, ctx.objective].filter(Boolean).join(' ').slice(0, 200);
  const result = await apolloSearch({ workspaceId: ctx.workspaceId, keywords, limit: 10 });
  if (!result.ok) {
    return { status: 'failed', summary: result.reason, output: { leadsCreated: 0 } };
  }
  let created = 0;
  const leadIds: string[] = [];
  for (const lead of result.raw ?? []) {
    const saved = await invokeTool('save_lead_record', {
      companyName: lead.companyName,
      contactName: lead.contactName,
      role: lead.role,
      website: lead.website,
      email: lead.email,
      sourceUrl: lead.sourceUrl,
      sourceNotes: 'Apollo official API. Verify data-use terms and contact eligibility before outreach.',
      evidence: lead.evidence,
      notes: `Discovered for: ${ctx.objective}`,
      source: 'apollo',
    }, toolContext(ctx));
    if (saved.created) created += 1;
    leadIds.push(String(saved.leadId));
  }
  return {
    status: 'completed',
    summary: `Apollo returned ${result.raw?.length ?? 0} records; ${created} new leads were stored with provenance and deduplication.`,
    output: { leadsCreated: created, leadIds, provider: 'apollo' },
  };
};

/* ---------------------------------------------------------------- outreach writer */
const outreachWriter: Handler = async (ctx) => {
  const explicitId = typeof ctx.input.leadId === 'string' ? ctx.input.leadId : null;
  const lead = explicitId
    ? getLead(ctx.workspaceId, explicitId)
    : db().get<Parameters<typeof serializeLead>[0]>(
        `SELECT * FROM leads WHERE workspace_id = ? AND opted_out = 0 AND email != '' AND stage IN ('discovered','needs_review','qualified')
          ORDER BY fit_score DESC, created_at DESC LIMIT 1`,
        ctx.workspaceId,
      );
  if (!lead) {
    return {
      status: 'completed',
      summary: 'No eligible lead with a recorded email address was found. Nothing was drafted or sent.',
      output: { draftCreated: false },
    };
  }
  const serialized = serializeLead(lead);
  const firstName = serialized.contactName.split(' ')[0] || 'there';
  const evidence = parseJson<{ evidence?: string[] }>(JSON.stringify(serialized.fitRationale), {});
  const evidenceLine = Array.isArray(evidence.evidence) ? evidence.evidence[0] : null;
  const subject = `${ctx.workspace.name} × ${serialized.companyName}`;
  const body = [
    `Hi ${firstName},`,
    '',
    `I'm ${ctx.workspace.name}${ctx.workspace.niche ? ` — I work on ${ctx.workspace.niche}` : ''}.`,
    evidenceLine ? `\nI noticed: ${evidenceLine}` : '',
    `\n${serialized.source ? `I found your details here: ${serialized.sourceUrl || serialized.source}.` : ''}`,
    '\nWould a short 15-minute conversation be useful? If not, just reply "no" and I will not follow up.',
    '',
    `— ${ctx.workspace.name}${ctx.workspace.website ? `\n${ctx.workspace.website}` : ''}`,
    '',
    'You are receiving this once because your business contact details were published. Reply "unsubscribe" to be suppressed from all future contact.',
  ].filter(Boolean).join('\n');

  const draft = await invokeTool('save_outreach_draft', {
    leadId: serialized.id,
    channel: 'email',
    subject,
    body,
    permissionBasis: serialized.permissionBasis || 'Not recorded — approval required before send.',
  }, toolContext(ctx));

  const approval = await invokeTool('request_approval', {
    actionType: 'outreach.send',
    payload: {
      channel: 'email',
      to: serialized.email,
      subject,
      body,
      leadId: serialized.id,
      draftId: draft.draftId,
    },
    target: serialized.email,
    sideEffect: `Sends one email to ${serialized.companyName} through the configured email provider.`,
    reason: 'First contact with a prospect must be reviewed by the owner.',
  }, toolContext(ctx));

  return {
    status: 'waiting_approval',
    summary: `Prepared a personalised draft for ${serialized.companyName} and requested approval. Nothing has been sent.`,
    approvalId: String(approval.approvalId),
    output: {
      draftId: draft.draftId,
      leadId: serialized.id,
      approvalId: approval.approvalId,
      channel: 'email',
      evidenceUsed: evidenceLine,
    },
  };
};

/* ----------------------------------------------------------------- client success */
const clientSuccess: Handler = async (ctx) => {
  const questions = [
    'What outcome do you want to achieve, and how will you measure it?',
    'Who is the audience or customer for this work?',
    'What assets, brand guidelines or references already exist?',
    'What is your deadline, budget range and decision process?',
    'Who needs to approve the final work?',
    'What would make this project a failure for you?',
  ];
  const questionnaireId = randomUUID();
  db().run(
    'INSERT INTO questionnaires (id, workspace_id, project_id, title, questions, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    questionnaireId,
    ctx.workspaceId,
    ctx.projectId,
    `Client discovery — ${ctx.workspace.name}`,
    JSON.stringify(questions),
    'draft',
    nowIso(),
  );
  const brief = [
    `# Delivery brief — ${ctx.workspace.name}`,
    '',
    `Created: ${nowIso()}`,
    `Objective: ${ctx.objective}`,
    '',
    '## Scope (draft, owner approval required)',
    '- Confirm deliverables and acceptance criteria before work starts.',
    '- Confirm what is explicitly out of scope.',
    '',
    '## Questionnaire',
    ...questions.map((question, index) => `${index + 1}. ${question}`),
    '',
    '## Timeline',
    '- Proposed after the questionnaire is returned and the brief is confirmed.',
    '',
    '## Commercial terms',
    '- No price, discount, deadline or warranty is set by an agent. The owner approves all commercial terms.',
    '',
    `Questionnaire ID: ${questionnaireId}`,
  ].join('\n');
  const artifact = await invokeTool('save_document', { name: 'delivery-brief.md', content: brief }, toolContext(ctx));
  return {
    status: 'completed',
    summary: 'Prepared a questionnaire and delivery brief draft. Sending remains approval-gated.',
    output: { questionnaireId, artifactId: artifact.artifactId },
    artifacts: [String(artifact.artifactId)],
  };
};

/* ------------------------------------------------------------------- qa engineer */
function staticSiteChecks(sitePath: string, files: string[]) {
  const html = fs.readFileSync(sitePath, 'utf8');
  const links = Array.from(html.matchAll(/href=["']([^"'#][^"']*)["']/gi)).map((match) => match[1]);
  const missingTargets = links.filter((link) => !/^https?:|^mailto:|^tel:/.test(link)).filter((link) => {
    const target = path.join(path.dirname(sitePath), link.split('?')[0]);
    return !fs.existsSync(target);
  });
  const images = Array.from(html.matchAll(/<img\b[^>]*>/gi)).map((match) => match[0]);
  return [
    { name: 'page title', pass: /<title>[^<]{3,}<\/title>/i.test(html), detail: 'A descriptive <title> is required.' },
    { name: 'viewport meta', pass: /name=["']viewport["']/i.test(html), detail: 'Responsive viewport meta tag.' },
    { name: 'language attribute', pass: /<html[^>]+lang=/i.test(html), detail: 'html lang attribute for screen readers.' },
    { name: 'single h1', pass: (html.match(/<h1\b/gi) ?? []).length === 1, detail: 'Exactly one h1 per page.' },
    { name: 'main landmark', pass: /<main\b/i.test(html), detail: 'A main landmark for assistive tech.' },
    { name: 'form labels', pass: !/<input\b/i.test(html) || /<label\b/i.test(html), detail: 'Inputs need associated labels.' },
    { name: 'image alt text', pass: images.every((image) => /alt=/.test(image)), detail: 'Every image needs an alt attribute.' },
    { name: 'asset files exist', pass: missingTargets.length === 0, detail: missingTargets.length ? `Missing: ${missingTargets.join(', ')}` : 'All local asset and page targets exist.' },
    { name: 'no placeholder links', pass: !/href=["']#["']/i.test(html), detail: 'Avoid href="#" placeholders that do nothing.' },
    { name: 'generated files present', pass: files.every((file) => fs.existsSync(path.join(path.dirname(sitePath), file))), detail: files.join(', ') },
  ];
}

const qaEngineer: Handler = async (ctx) => {
  const dir = siteDirectory(ctx);
  const indexPath = path.join(dir, 'index.html');
  const checks: Array<{ name: string; pass: boolean; detail: string }> = [];
  if (fs.existsSync(indexPath)) {
    checks.push(...staticSiteChecks(indexPath, ['index.html', 'styles.css']));
  } else {
    checks.push({ name: 'site build exists', pass: false, detail: `No generated site found at the project path. Run the Developer step first.` });
  }

  const externalUrl = typeof ctx.input.url === 'string' ? ctx.input.url : null;
  if (externalUrl) {
    try {
      const page = await fetchPublicPage(externalUrl);
      checks.push({ name: 'external URL reachable', pass: page.status < 400, detail: `${page.url} returned HTTP ${page.status}.` });
      checks.push({ name: 'external page content', pass: /<html/i.test(page.body), detail: `Content-Type: ${page.contentType}.` });
    } catch (error) {
      checks.push({ name: 'external URL reachable', pass: false, detail: (error as Error).message });
    }
  }

  const passed = checks.filter((check) => check.pass).length;
  const report = [
    `# QA report — ${ctx.workspace.name}`,
    '',
    `Run: ${nowIso()}`,
    `Checks passed: ${passed}/${checks.length}`,
    '',
    '| Check | Result | Detail |',
    '|---|---|---|',
    ...checks.map((check) => `| ${check.name} | ${check.pass ? 'PASS' : 'FAIL'} | ${check.detail} |`),
    '',
    '## Scope',
    '- Static structure, accessibility baseline and asset integrity.',
    '- Full Playwright interaction tests and security testing are separate workflows.',
    '- Deployment is not performed by this agent.',
  ].join('\n');

  const artifact = await invokeTool('save_qa_report', { name: 'qa-report.md', content: report }, toolContext(ctx));
  const failures = checks.filter((check) => !check.pass);
  return {
    status: 'completed',
    summary: `Ran ${checks.length} checks; ${passed} passed${failures.length ? `, ${failures.length} need attention` : ''}.`,
    output: { checks, passed, failed: failures.length, artifactId: artifact.artifactId },
    artifacts: [String(artifact.artifactId)],
  };
};

/* --------------------------------------------------------------------- reporting */
const reporting: Handler = async (ctx) => {
  const usage = usageSummary(ctx.workspaceId);
  const pipeline = pipelineCounts(ctx.workspaceId);
  const tasks = db().all<{ status: string; count: number }>('SELECT status, COUNT(*) AS count FROM tasks WHERE workspace_id = ? GROUP BY status', ctx.workspaceId);
  const artifacts = db().get<{ count: number }>('SELECT COUNT(*) AS count FROM artifacts WHERE workspace_id = ?', ctx.workspaceId);
  const content = db().get<{ count: number }>("SELECT COUNT(*) AS count FROM content_items WHERE workspace_id = ? AND status = 'idea'", ctx.workspaceId);
  const report = [
    `# Workspace status report — ${ctx.workspace.name}`,
    '',
    `Generated: ${nowIso()}`,
    '',
    '## Execution',
    ...tasks.map((task) => `- ${task.status}: ${task.count}`),
    `- Artifacts stored: ${artifacts?.count ?? 0}`,
    '',
    '## Model usage this month',
    `- Total (estimated): $${usage.totalUsd.toFixed(4)}`,
    ...usage.byModel.map((row) => `- ${row.provider}/${row.model}: ${row.calls} calls, ${row.inputTokens + row.outputTokens} tokens (estimate)`),
    usage.byModel.length === 0 ? '- No model calls recorded. Deterministic local work only.' : '',
    '',
    '## Freelance pipeline',
    ...Object.entries(pipeline).map(([stage, count]) => `- ${stage}: ${count}`),
    Object.keys(pipeline).length === 0 ? '- No leads recorded yet.' : '',
    '',
    '## Content',
    `- Draft content items awaiting review: ${content?.count ?? 0}`,
    '',
    '## Notes',
    '- Model cost figures are estimates from token counts; provider invoices are authoritative.',
    '- No revenue, engagement or conversion numbers are inferred without connected providers.',
  ].filter(Boolean).join('\n');
  const artifact = await invokeTool('save_artifact', { name: 'workspace-status.md', artifactType: 'report', content: report }, toolContext(ctx));
  return {
    status: 'completed',
    summary: `Compiled a status report (${artifacts?.count ?? 0} artifacts, $${usage.totalUsd.toFixed(4)} estimated model spend).`,
    output: { artifactId: artifact.artifactId, usage, pipeline },
    artifacts: [String(artifact.artifactId)],
  };
};

/* ----------------------------------------------------------------- browser operator */
const browserOperator: Handler = async (ctx) => {
  const target = String(ctx.input.url ?? ctx.workspace.website ?? extractUrls(ctx.objective)[0] ?? '');
  if (!target) {
    return { status: 'failed', summary: 'No URL was provided for the browser task.' };
  }
  let host = '';
  try {
    host = new URL(target).hostname;
  } catch {
    return { status: 'failed', summary: 'The browser target is not a valid URL.' };
  }
  const worker = db().get<{ id: string }>(
    "SELECT id FROM workers WHERE workspace_id = ? AND revoked_at IS NULL AND last_heartbeat > ? ORDER BY last_heartbeat DESC LIMIT 1",
    ctx.workspaceId,
    new Date(Date.now() - 120_000).toISOString(),
  );
  if (!worker) {
    return {
      status: 'failed',
      summary: 'No paired worker is online. Pair a local worker to run isolated browser captures.',
      output: { requiresWorker: true },
    };
  }
  const job = enqueueJob({
    workspaceId: ctx.workspaceId,
    kind: 'browser.capture',
    taskId: ctx.taskId,
    payload: { kind: 'browser.capture', url: target, allowedDomains: [host], screenshot: true },
  });
  return {
    status: 'completed',
    summary: `Queued a browser capture for ${host} on the paired worker. The worker will stream the result when it next polls.`,
    output: { jobId: job.id, workerId: worker.id, url: target },
  };
};

/* ---------------------------------------------------------------------- marketing */
const marketing: Handler = async (ctx) => {
  const plan = [
    `# Campaign plan — ${ctx.workspace.name}`,
    '',
    `Prepared: ${nowIso()}`,
    `Objective: ${ctx.objective}`,
    '',
    '## Hypothesis (not a promise)',
    '- A single focused offer with one clear CTA should outperform a broad multi-message campaign. This is a testable hypothesis, not a forecast.',
    '',
    '## Audience',
    `- ${ctx.workspace.niche || 'Owner must define the audience.'}`,
    '- No demographic or interest targeting has been invented.',
    '',
    '## Creative angles',
    '1. The problem stated plainly.',
    '2. The process, shown step by step.',
    '3. An owner-verified proof point (requires evidence).',
    '',
    '## Channels and budget',
    '- Draft only. No ad account is touched by this plan.',
    '- Any activation or budget change requires a separate financial approval bound to the exact account, audience, creative and cap.',
    '',
    '## Measurement',
    '- Define one primary metric before launch.',
    '- Analytics are pulled only from connected official providers; reporting periods must be shown.',
  ].join('\n');
  const artifact = await invokeTool('save_document', { name: 'campaign-plan.md', content: plan }, toolContext(ctx));
  return {
    status: 'completed',
    summary: 'Prepared a campaign plan draft. No spend, account change or launch occurred.',
    output: { artifactId: artifact.artifactId, spend: 0 },
    artifacts: [String(artifact.artifactId)],
  };
};

/* ------------------------------------------------------------------- orchestrator */
const orchestrator: Handler = async (ctx) => {
  const plan = db().get<{ plan: string }>('SELECT plan FROM workflow_runs WHERE id = (SELECT workflow_run_id FROM tasks WHERE id = ?)', ctx.taskId);
  const parsed = parseJson<{ objective?: string; steps?: Array<{ title: string; agentKey: string }>; notes?: string }>(plan?.plan ?? '{}', {});
  const content = [
    `# Run brief`,
    '',
    `Objective: ${parsed.objective ?? ctx.objective}`,
    '',
    '## Planned steps',
    ...(parsed.steps ?? []).map((step, index) => `${index + 1}. ${step.title} — ${step.agentKey}`),
    '',
    `Notes: ${parsed.notes ?? 'None.'}`,
    '',
    '## Control',
    '- Local research and drafts run automatically.',
    '- External sends, publishing, deployment, spend and deletion pause for approval.',
  ].join('\n');
  const artifact = await invokeTool('save_document', { name: 'run-brief.md', content }, toolContext(ctx));
  return { status: 'completed', summary: 'Captured the run brief and plan.', output: { artifactId: artifact.artifactId }, artifacts: [String(artifact.artifactId)] };
};

export const agentHandlers: Record<string, Handler> = {
  researcher,
  brand_strategist: brandStrategist,
  designer,
  developer,
  content_producer: contentProducer,
  video_reviewer: videoReviewer,
  growth_researcher: growthResearcher,
  outreach_writer: outreachWriter,
  client_success: clientSuccess,
  qa_engineer: qaEngineer,
  reporting,
  browser_operator: browserOperator,
  marketing,
  orchestrator,
};

export function getHandler(agentKey: string): Handler {
  return agentHandlers[agentKey] ?? (async () => ({ status: 'failed', summary: `Agent ${agentKey} is not implemented.` }));
}

export { saveArtifact };
