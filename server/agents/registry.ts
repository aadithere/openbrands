export interface AgentDefinition {
  key: string;
  label: string;
  version: number;
  description: string;
  allowedTools: string[];
  maxSteps: number;
  maxRuntimeSeconds: number;
  /** Agent can create external-action approvals but can never approve them. */
  canRequestExternalAction: boolean;
}

export const agentRegistry: AgentDefinition[] = [
  {
    key: 'orchestrator',
    label: 'Orchestrator',
    version: 1,
    description: 'Turns an owner request into a bounded, dependency-checked plan and delegates work.',
    allowedTools: ['read_workspace_context', 'save_document'],
    maxSteps: 20,
    maxRuntimeSeconds: 180,
    canRequestExternalAction: false,
  },
  {
    key: 'researcher',
    label: 'Researcher',
    version: 1,
    description: 'Fetches permitted public pages and stores source-backed findings with retrieval timestamps.',
    allowedTools: ['read_workspace_context', 'save_artifact', 'save_document'],
    maxSteps: 30,
    maxRuntimeSeconds: 300,
    canRequestExternalAction: false,
  },
  {
    key: 'browser_operator',
    label: 'Browser Operator',
    version: 1,
    description: 'Runs scoped browser captures through the local worker with an isolated profile and domain allowlist.',
    allowedTools: ['read_workspace_context', 'save_artifact'],
    maxSteps: 20,
    maxRuntimeSeconds: 300,
    canRequestExternalAction: false,
  },
  {
    key: 'brand_strategist',
    label: 'Brand Strategist',
    version: 1,
    description: 'Builds positioning hypotheses from owner-supplied facts and labels every assumption.',
    allowedTools: ['read_workspace_context', 'save_document'],
    maxSteps: 20,
    maxRuntimeSeconds: 240,
    canRequestExternalAction: false,
  },
  {
    key: 'designer',
    label: 'Designer',
    version: 1,
    description: 'Creates an original design system from the selected theme and writes design.md plus tokens.',
    allowedTools: ['read_workspace_context', 'read_theme_library', 'save_document', 'save_artifact'],
    maxSteps: 25,
    maxRuntimeSeconds: 240,
    canRequestExternalAction: false,
  },
  {
    key: 'developer',
    label: 'Developer',
    version: 1,
    description: 'Builds an original static site inside the project sandbox and records generated files.',
    allowedTools: ['read_workspace_context', 'save_artifact', 'save_document'],
    maxSteps: 40,
    maxRuntimeSeconds: 600,
    canRequestExternalAction: false,
  },
  {
    key: 'content_producer',
    label: 'Content Creator',
    version: 1,
    description: 'Creates a content calendar, hooks, captions and scripts aligned to the brand profile.',
    allowedTools: ['read_workspace_context', 'create_content_item', 'save_document'],
    maxSteps: 25,
    maxRuntimeSeconds: 240,
    canRequestExternalAction: false,
  },
  {
    key: 'video_reviewer',
    label: 'Video Reviewer',
    version: 1,
    description: 'Inspects local video with FFmpeg and returns timecoded severity-ranked findings.',
    allowedTools: ['read_workspace_context', 'save_artifact', 'save_qa_report', 'request_approval'],
    maxSteps: 25,
    maxRuntimeSeconds: 300,
    canRequestExternalAction: true,
  },
  {
    key: 'growth_researcher',
    label: 'Freelance Growth',
    version: 1,
    description: 'Finds and qualifies leads through official APIs only, preserving provenance and deduplication.',
    allowedTools: ['read_workspace_context', 'save_lead_record', 'save_artifact', 'update_lead_stage'],
    maxSteps: 30,
    maxRuntimeSeconds: 300,
    canRequestExternalAction: false,
  },
  {
    key: 'outreach_writer',
    label: 'Outreach Writer',
    version: 1,
    description: 'Drafts personalised messages from recorded evidence and requests approval before any send.',
    allowedTools: ['read_workspace_context', 'save_outreach_draft', 'request_approval', 'save_artifact'],
    maxSteps: 15,
    maxRuntimeSeconds: 180,
    canRequestExternalAction: true,
  },
  {
    key: 'client_success',
    label: 'Client Onboarding',
    version: 1,
    description: 'Creates questionnaires, kickoff briefs and delivery plans without sending anything.',
    allowedTools: ['read_workspace_context', 'save_document', 'save_artifact'],
    maxSteps: 20,
    maxRuntimeSeconds: 180,
    canRequestExternalAction: false,
  },
  {
    key: 'marketing',
    label: 'Marketing',
    version: 1,
    description: 'Prepares campaign plans and creative briefs with no spend or launch.',
    allowedTools: ['read_workspace_context', 'save_document', 'request_approval'],
    maxSteps: 20,
    maxRuntimeSeconds: 240,
    canRequestExternalAction: true,
  },
  {
    key: 'qa_engineer',
    label: 'QA Engineer',
    version: 1,
    description: 'Runs functional, accessibility-baseline and scope-checked checks, and writes a QA report.',
    allowedTools: ['read_workspace_context', 'save_qa_report', 'save_artifact'],
    maxSteps: 30,
    maxRuntimeSeconds: 600,
    canRequestExternalAction: false,
  },
  {
    key: 'reporting',
    label: 'Reporting',
    version: 1,
    description: 'Aggregates run cost, pipeline and delivery status into a report artifact.',
    allowedTools: ['read_workspace_context', 'save_artifact', 'save_document'],
    maxSteps: 15,
    maxRuntimeSeconds: 180,
    canRequestExternalAction: false,
  },
];

export function getAgentDefinition(key: string): AgentDefinition | undefined {
  return agentRegistry.find((agent) => agent.key === key);
}

export function agentKeys(): string[] {
  return agentRegistry.map((agent) => agent.key);
}
