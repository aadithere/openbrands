import { planSchema, type BusinessMode, type Plan, type PlanStep } from '../../shared/schemas.js';
import { routeModel } from '../models/router.js';
import { agentKeys } from '../agents/registry.js';

export interface PlanContext {
  objective: string;
  mode: BusinessMode;
  niche?: string;
  website?: string;
  hasApollo?: boolean;
}

function step(title: string, agentKey: PlanStep['agentKey'], description: string, dependsOn: number[] = []): PlanStep {
  return { title, agentKey, description, dependsOn };
}

/**
 * Deterministic planner. It never needs a model provider, so the product remains
 * useful offline. Model planning is attempted first when a provider is configured.
 */
export function deterministicPlan(context: PlanContext): Plan {
  const objective = context.objective;
  const text = objective.toLowerCase();
  const brand = context.mode === 'brand';

  const websiteIntent = /website|landing|site|storefront|web page|webpage|build/.test(text);
  const contentIntent = /content|social|post|calendar|caption|video|reel|creative/.test(text);
  const leadIntent = /lead|prospect|outreach|client|pitch|sales|pipeline|freelanc/.test(text);
  const researchIntent = /research|competitor|market|audience|analysis|analyse|analyze/.test(text);
  const videoIntent = /video|reel|footage|edit/.test(text);
  const qaIntent = /qa|test|quality|accessib|broken link/.test(text);

  if (websiteIntent) {
    return planSchema.parse({
      objective,
      notes: 'Website workflow: research references, choose tokens from the shared theme, build an original site, then run functional QA. Deployment is a separate approved action.',
      steps: [
        step('Collect permitted reference research', 'researcher', 'Fetch the provided public URLs and store citations. No protected assets are copied.', []),
        step('Create design.md and theme tokens', 'designer', 'Derive an original design system from the selected workspace theme.', [0]),
        step('Build the original site in the project sandbox', 'developer', 'Generate HTML/CSS/JS files inside the project folder.', [1]),
        step('Run functional and accessibility-baseline QA', 'qa_engineer', 'Check structure, links, forms, alt text, viewport and console-level risks.', [2]),
      ],
    });
  }

  if (videoIntent) {
    return planSchema.parse({
      objective,
      notes: 'Video workflow uses local FFmpeg inspection. Revision is bounded; the owner decides on further changes.',
      steps: [
        step('Plan the video edit and creative brief', 'content_producer', 'Define hook, pacing, captions and CTA requirements.', []),
        step('Run local technical and quality review', 'video_reviewer', 'Probe with FFmpeg, detect black/silent segments and score the rubric.', [0]),
        step('Summarise the revision decision', 'reporting', 'Record findings, revision count and owner decision request.', [1]),
      ],
    });
  }

  if (leadIntent && !brand) {
    return planSchema.parse({
      objective,
      notes: 'Freelance pipeline: qualify leads with evidence, draft from facts only, and require a human approval before any send.',
      steps: [
        step('Research and qualify leads from approved sources', 'growth_researcher', 'Use official APIs when connected. Never invent contact details.', []),
        step('Prepare a personalised outreach draft', 'outreach_writer', 'Draft from recorded evidence and request approval for the exact message.', [0]),
        step('Prepare client onboarding pack', 'client_success', 'Questionnaire and delivery brief templates for a won client.', [1]),
      ],
    });
  }

  if (contentIntent) {
    return planSchema.parse({
      objective,
      notes: 'Content plan is prepared as a draft. Publishing is a separate approval-gated action.',
      steps: [
        step('Create the content calendar', 'content_producer', 'Plan formats, channels, hooks and CTAs.', []),
        step('Review channel fit and produce a summary', 'reporting', 'Summarise planned items and flag missing assets.', [0]),
      ],
    });
  }

  if (researchIntent) {
    return planSchema.parse({
      objective,
      notes: 'Research stores sources and retrieval timestamps. Unsourced claims are marked as hypotheses.',
      steps: [
        step('Research permitted public sources', 'researcher', 'Fetch supplied URLs and record evidence with citations.', []),
        step('Synthesise positioning observations', brand ? 'brand_strategist' : 'reporting', 'Separate sourced facts from hypotheses.', [0]),
      ],
    });
  }

  return planSchema.parse({
    objective,
    notes: 'Default plan: capture the request, produce a scoped working document and record the next actions.',
    steps: [
      step('Capture the request and workspace context', 'orchestrator', 'Summarise objective, constraints and next actions.', []),
      step(brand ? 'Draft a brand brief' : 'Draft a service delivery brief', brand ? 'brand_strategist' : 'client_success', 'Produce a structured brief for owner review.', [0]),
    ],
  });
}

export function validatePlan(input: unknown): Plan {
  const plan = planSchema.parse(input);
  const keys = new Set(agentKeys());
  for (const [index, planStep] of plan.steps.entries()) {
    if (!keys.has(planStep.agentKey)) throw new Error(`Unknown agent ${planStep.agentKey} at step ${index + 1}.`);
    for (const dependency of planStep.dependsOn) {
      if (dependency >= index) throw new Error(`Step ${index + 1} depends on a later step (${dependency + 1}).`);
    }
  }
  return plan;
}

/**
 * Model-assisted planning. The model only proposes a plan; it is validated for
 * unknown agents, cycles and out-of-range dependencies, then falls back safely.
 */
export async function planWithModel(workspaceId: string, context: PlanContext): Promise<{ plan: Plan; source: 'model' | 'deterministic'; note: string }> {
  const fallback = deterministicPlan(context);
  try {
    const response = await routeModel({
      workspaceId,
      json: true,
      maxTokens: 900,
      system: [
        'You are the OpenBrands planner.',
        `Allowed agents: ${agentKeys().join(', ')}.`,
        'Return JSON only: {"objective":string,"notes":string,"steps":[{"title":string,"agentKey":string,"description":string,"dependsOn":number[]}]}.',
        'dependsOn refers to earlier zero-based step indexes. Maximum 6 steps. Never plan external sends, publishes, payments or deployments as automatic steps.',
        'Do not invent facts about the business.',
      ].join('\n'),
      prompt: JSON.stringify(context),
    });
    const parsed = validatePlan(JSON.parse(response.text));
    return { plan: parsed, source: 'model', note: `Planned with ${response.provider}/${response.model}.` };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { plan: fallback, source: 'deterministic', note: `Model planning unavailable (${message}). Used the deterministic planner.` };
  }
}
