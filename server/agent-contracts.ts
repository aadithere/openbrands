import { z } from 'zod';

export const AgentInputSchema = z.object({
  workspaceId: z.string().uuid(),
  projectId: z.string().uuid().optional(),
  taskId: z.string().uuid(),
  runId: z.string().uuid(),
  objective: z.string().min(1).max(5000),
  context: z.record(z.unknown()).default({}),
  constraints: z.array(z.string()).default([]),
});

export const AgentArtifactSchema = z.object({
  name: z.string().min(1),
  type: z.string().min(1),
  relativePath: z.string().optional(),
  mimeType: z.string().optional(),
  metadata: z.record(z.unknown()).default({}),
});

export const AgentResultSchema = z.object({
  status: z.enum(['completed', 'failed', 'waiting_approval']),
  summary: z.string(),
  output: z.record(z.unknown()).default({}),
  artifacts: z.array(AgentArtifactSchema).default([]),
  errorCode: z.string().optional(),
});

export type AgentInput = z.infer<typeof AgentInputSchema>;
export type AgentArtifact = z.infer<typeof AgentArtifactSchema>;
export type AgentResult = z.infer<typeof AgentResultSchema>;

export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  name: string;
  description: string;
  execution: 'cloud' | 'local';
  risk: 'read' | 'write' | 'external' | 'financial' | 'destructive';
  inputSchema: z.ZodType<TInput>;
  execute(input: TInput, context: { workspaceId: string; runId: string }): Promise<TOutput>;
}

export interface AgentDefinition {
  key: string;
  version: number;
  description: string;
  allowedTools: string[];
  maxSteps: number;
  maxRuntimeSeconds: number;
}
