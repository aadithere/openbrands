import { z } from 'zod';

/** Shared runtime contracts used by both the API and the web client. */

export const businessModeSchema = z.enum(['brand', 'freelance']);
export const entryPathSchema = z.enum(['own-freelance', 'own-brand', 'start-freelancing', 'start-brand']);

export const workspaceCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  mode: businessModeSchema,
  entryPath: entryPathSchema,
  niche: z.string().trim().max(160).optional().default(''),
  website: z.string().trim().max(300).optional().default(''),
  themeId: z.string().trim().min(1).max(60).default('midnight'),
});

export const workspaceUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  niche: z.string().trim().max(160).optional(),
  website: z.string().trim().max(300).optional(),
  themeId: z.string().trim().min(1).max(60).optional(),
});

export const agentKeySchema = z.enum([
  'orchestrator',
  'researcher',
  'browser_operator',
  'brand_strategist',
  'designer',
  'developer',
  'content_producer',
  'video_reviewer',
  'growth_researcher',
  'outreach_writer',
  'client_success',
  'marketing',
  'qa_engineer',
  'reporting',
]);

export const taskStatusSchema = z.enum([
  'pending',
  'queued',
  'running',
  'waiting_approval',
  'completed',
  'failed',
  'cancelled',
]);

export const workflowStatusSchema = z.enum([
  'draft',
  'queued',
  'running',
  'paused',
  'waiting_approval',
  'completed',
  'failed',
  'cancelled',
]);

export const planStepSchema = z.object({
  title: z.string().min(3).max(200),
  agentKey: agentKeySchema,
  description: z.string().max(1000).optional().default(''),
  dependsOn: z.array(z.number().int().min(0)).max(10).optional().default([]),
});
export const planSchema = z.object({
  objective: z.string().min(1).max(5000),
  steps: z.array(planStepSchema).min(1).max(20),
  notes: z.string().max(2000).optional().default(''),
});

export const commandCreateSchema = z.object({
  message: z.string().trim().min(1).max(5000),
  projectId: z.string().uuid().optional(),
  projectName: z.string().trim().min(1).max(120).optional(),
  themeId: z.string().trim().max(60).optional(),
});

/** Approval action types and the deterministic policy classes attached to them. */
export const actionTypeSchema = z.enum([
  'outreach.send',
  'email.send',
  'social.publish',
  'deploy.preview',
  'deploy.production',
  'ads.budget',
  'payment.create',
  'data.delete',
  'account.settings',
  'security.active_scan',
  'security.passive_scan',
  'browser.external_submit',
  'document.send',
  'media.publish',
]);

export const approvalDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(1000).optional(),
});

export const approvalExecuteSchema = z.object({
  /** Optional idempotency key. Reuses an earlier result when supplied twice. */
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const leadStageSchema = z.enum([
  'discovered',
  'needs_review',
  'qualified',
  'draft_ready',
  'approved_to_contact',
  'contacted',
  'replied',
  'call_booked',
  'proposal',
  'won',
  'lost',
  'suppressed',
]);

export const outreachChannelSchema = z.enum(['email', 'instagram', 'whatsapp']);

export const leadCreateSchema = z.object({
  companyName: z.string().trim().min(1).max(200),
  contactName: z.string().trim().max(160).optional().default(''),
  role: z.string().trim().max(160).optional().default(''),
  website: z.string().trim().max(300).optional().default(''),
  email: z.string().trim().max(200).optional().default(''),
  sourceUrl: z.string().trim().max(500).optional().default(''),
  sourceNotes: z.string().trim().max(1000).optional().default(''),
  notes: z.string().trim().max(2000).optional().default(''),
  evidence: z.array(z.string().trim().min(1).max(500)).max(20).optional().default([]),
  fitScore: z.number().min(0).max(100).optional(),
  permissionBasis: z.string().trim().max(300).optional().default(''),
  permissionEvidence: z.string().trim().max(1000).optional().default(''),
  optInChannels: z.array(outreachChannelSchema).max(3).optional().default([]),
});

export const leadUpdateSchema = z.object({
  stage: leadStageSchema.optional(),
  notes: z.string().trim().max(2000).optional(),
  fitScore: z.number().min(0).max(100).optional(),
  permissionBasis: z.string().trim().max(300).optional(),
  permissionEvidence: z.string().trim().max(1000).optional(),
  email: z.string().trim().max(200).optional(),
  contactName: z.string().trim().max(160).optional(),
  role: z.string().trim().max(160).optional(),
});

export const outreachDraftSchema = z.object({
  leadId: z.string().uuid(),
  channel: outreachChannelSchema,
  subject: z.string().trim().max(200).optional().default(''),
  body: z.string().trim().min(1).max(8000),
  permissionBasis: z.string().trim().max(300).optional().default(''),
});

export const suppressionSchema = z.object({
  channel: outreachChannelSchema,
  address: z.string().trim().min(3).max(300),
  reason: z.string().trim().min(1).max(300),
});

export const projectCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional().default(''),
  type: z.enum(['general', 'website', 'brand', 'content', 'delivery', 'campaign']).default('general'),
  themeId: z.string().trim().max(60).optional(),
  deadline: z.string().datetime().optional(),
});

export const taskCreateSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  assignedAgent: agentKeySchema.default('orchestrator'),
  projectId: z.string().uuid().optional(),
  priority: z.number().int().min(1).max(5).default(3),
});

export const artifactCreateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  artifactType: z.string().trim().min(1).max(60),
  content: z.string().max(500_000),
  mimeType: z.string().trim().max(120).optional().default('text/plain'),
  projectId: z.string().uuid().optional(),
  metadata: z.record(z.unknown()).optional().default({}),
});

export const videoReviewSchema = z.object({
  /** Server-local or worker-local path. Reviewed only when a worker can read it. */
  path: z.string().trim().min(1).max(500),
  maxRevisions: z.number().int().min(0).max(5).default(2),
  brief: z.string().trim().max(2000).optional().default(''),
});

export const questionnaireCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  projectId: z.string().uuid().optional(),
  clientId: z.string().uuid().optional(),
  questions: z.array(z.string().trim().min(3).max(500)).min(1).max(40),
});

export const questionnaireResponseSchema = z.object({
  answers: z.record(z.string().max(5000)),
});

export const securityAuthorisationSchema = z.object({
  authorisingPerson: z.string().trim().min(2).max(200),
  authorisationReference: z.string().trim().min(4).max(300),
  exactHosts: z.array(z.string().trim().min(3).max(253)).min(1).max(20),
  permittedMethods: z.array(z.enum(['passive', 'active', 'user_flow'])).min(1),
  validUntil: z.string().datetime(),
  rateLimitPerMinute: z.number().int().min(1).max(120).default(10),
  exclusions: z.array(z.string().trim().max(300)).max(20).optional().default([]),
  emergencyContact: z.string().trim().max(200).optional().default(''),
});

export const securityScanSchema = z.object({
  authorisationId: z.string().uuid(),
  targetUrl: z.string().url(),
  scanType: z.enum(['passive', 'active', 'user_flow']),
});

export const integrationProviderSchema = z.enum([
  'openai',
  'anthropic',
  'gemini',
  'ollama',
  'openrouter',
  'nvidia',
  'claude_code',
  'codex',
  'notion',
  'apollo',
  'meta',
  'instagram',
  'whatsapp',
  'resend',
  'supabase',
]);

export const integrationCredentialSchema = z.object({
  provider: integrationProviderSchema,
  accountLabel: z.string().trim().max(120).optional().default(''),
  credentials: z.record(z.string().min(1).max(4000)),
});

export const workerPairSchema = z.object({
  code: z.string().trim().min(6).max(40),
  name: z.string().trim().min(1).max(120),
  platform: z.string().trim().min(1).max(60),
  version: z.string().trim().max(40).optional().default('0.1.0'),
  capabilities: z.array(z.string().trim().max(60)).max(30).optional().default([]),
});

export const workerResultSchema = z.object({
  result: z.unknown().optional(),
  error: z.string().max(4000).optional(),
  logs: z.array(z.string().max(4000)).max(200).optional().default([]),
});

/** Worker job contract. The worker re-validates every payload locally. */
export const workerJobKindSchema = z.enum([
  'fs.list',
  'fs.read',
  'fs.write',
  'command.run',
  'browser.capture',
  'playwright.flow',
  'media.probe',
  'media.review',
]);

const safeRelativePath = z.string().min(1).max(400).refine(
  (value) => !/^([a-zA-Z]:[\\/]|\\\\|\/)/.test(value) && !value.split(/[\\/]/).includes('..'),
  'Path must be relative and stay inside the project root.',
);

export const workerJobPayloadSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('fs.list'), path: safeRelativePath.default('.') }),
  z.object({ kind: z.literal('fs.read'), path: safeRelativePath }),
  z.object({ kind: z.literal('fs.write'), path: safeRelativePath, content: z.string().max(2_000_000) }),
  z.object({ kind: z.literal('command.run'), command: z.string().max(60), args: z.array(z.string().max(300)).max(20).default([]) }),
  z.object({
    kind: z.literal('browser.capture'),
    url: z.string().url(),
    allowedDomains: z.array(z.string().min(1).max(253)).min(1).max(20),
    screenshot: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal('playwright.flow'),
    url: z.string().url(),
    allowedDomains: z.array(z.string().min(1).max(253)).min(1).max(20),
    viewport: z.enum(['desktop', 'mobile']).default('desktop'),
    checks: z.array(z.enum(['status', 'title', 'main_landmark', 'console_errors', 'horizontal_overflow', 'links'])).min(1),
  }),
  z.object({ kind: z.literal('media.probe'), path: safeRelativePath }),
  z.object({ kind: z.literal('media.review'), path: safeRelativePath, maxRevisions: z.number().int().min(0).max(5).default(2) }),
]);

export type BusinessMode = z.infer<typeof businessModeSchema>;
export type EntryPath = z.infer<typeof entryPathSchema>;
export type AgentKey = z.infer<typeof agentKeySchema>;
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type WorkflowStatus = z.infer<typeof workflowStatusSchema>;
export type ActionType = z.infer<typeof actionTypeSchema>;
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;
export type Plan = z.infer<typeof planSchema>;
export type PlanStep = z.infer<typeof planStepSchema>;
export type OutreachChannel = z.infer<typeof outreachChannelSchema>;
export type LeadStage = z.infer<typeof leadStageSchema>;
export type IntegrationProvider = z.infer<typeof integrationProviderSchema>;
export type WorkerJobKind = z.infer<typeof workerJobKindSchema>;
export type WorkerJobPayload = z.infer<typeof workerJobPayloadSchema>;

export const APPROVAL_REQUIRED_ACTIONS: ActionType[] = [
  'outreach.send',
  'email.send',
  'social.publish',
  'deploy.preview',
  'deploy.production',
  'ads.budget',
  'payment.create',
  'data.delete',
  'account.settings',
  'security.active_scan',
  'browser.external_submit',
  'document.send',
  'media.publish',
];
