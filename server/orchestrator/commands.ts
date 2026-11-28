import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { audit, emitEvent } from '../audit.js';
import { createTask, refreshWorkflow, serializeTask } from '../queue.js';
import { createProject, getProject } from '../projects/service.js';
import { planWithModel } from './planner.js';
import type { Plan } from '../../shared/schemas.js';
import { workspaceCredentials } from '../integrations/credentials.js';
import type { WorkspaceRow } from '../workspaces/service.js';

export interface WorkflowDetail {
  id: string;
  workflowKey: string;
  status: string;
  objective: string;
  plan: Plan;
  planSource: string;
  note: string;
  projectId: string | null;
  tasks: ReturnType<typeof serializeTask>[];
  createdAt: string;
}

export function serializeWorkflow(row: Record<string, unknown>, tasks = db().all<Record<string, unknown>>('SELECT * FROM tasks WHERE workflow_run_id = ? ORDER BY created_at', String(row.id))) {
  const plan = parseJson<Plan>(String(row.plan ?? '{}'), { objective: String(row.objective ?? ''), steps: [], notes: '' });
  return {
    id: String(row.id),
    workflowKey: String(row.workflow_key),
    status: String(row.status),
    objective: String(row.objective),
    plan,
    planSource: plan.notes?.includes('deterministic') ? 'deterministic' : 'model',
    note: plan.notes ?? '',
    projectId: (row.project_id as string | null) ?? null,
    paused: Boolean(row.paused),
    input: parseJson<Record<string, unknown>>(String(row.input ?? '{}'), {}),
    createdAt: String(row.created_at),
    completedAt: (row.completed_at as string | null) ?? null,
    tasks: tasks.map((task) => serializeTask(task as never)),
  };
}

export async function submitCommand(input: {
  workspace: WorkspaceRow;
  userId: string;
  message: string;
  projectId?: string;
  projectName?: string;
  themeId?: string;
}): Promise<WorkflowDetail> {
  const workspaceId = input.workspace.id;
  let projectId = input.projectId;
  if (projectId) {
    const project = getProject(workspaceId, projectId);
    if (!project) projectId = undefined;
  }
  if (!projectId && input.projectName) {
    projectId = createProject({
      workspaceId,
      name: input.projectName,
      description: input.message.slice(0, 500),
      type: /website|landing|site/i.test(input.message) ? 'website' : input.workspace.mode === 'brand' ? 'brand' : 'delivery',
      themeId: input.themeId ?? input.workspace.theme_id,
    }).id;
  }

  const planResult = await planWithModel(workspaceId, {
    objective: input.message,
    mode: input.workspace.mode,
    niche: input.workspace.niche,
    website: input.workspace.website,
    hasApollo: Boolean(workspaceCredentials(workspaceId, 'apollo')?.apiKey),
  });

  const workflowId = randomUUID();
  const timestamp = nowIso();
  const plan = planResult.plan;
  const tasks: Array<ReturnType<typeof createTask>> = [];
  const indexToTaskId = new Map<number, string>();

  db().transaction(() => {
    db().run(
      `INSERT INTO workflow_runs (id, workspace_id, project_id, workflow_key, workflow_version, status, objective, plan, input, output, paused, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 'queued', ?, ?, ?, '{}', 0, ?, ?)`,
      workflowId,
      workspaceId,
      projectId ?? null,
      plan.steps.some((step) => step.agentKey === 'growth_researcher') ? 'freelance-pipeline' : plan.steps.some((step) => step.agentKey === 'developer') ? 'website-build' : 'custom',
      input.message.slice(0, 500),
      JSON.stringify({ ...plan, notes: `${plan.notes} ${planResult.note}`.trim() }),
      JSON.stringify({ request: input.message, projectId: projectId ?? null }),
      timestamp,
      timestamp,
    );
    plan.steps.forEach((planStep, index) => {
      const dependsOn = planStep.dependsOn.map((dependencyIndex) => indexToTaskId.get(dependencyIndex)).filter((value): value is string => Boolean(value));
      const task = createTask({
        workspaceId,
        projectId: projectId ?? null,
        workflowRunId: workflowId,
        title: planStep.title,
        description: planStep.description,
        agentKey: planStep.agentKey,
        dependsOn,
        idempotencyKey: `${workflowId}:step:${index}`,
        input: {
          objective: input.message,
          planStep: planStep.description,
          workspace: {
            name: input.workspace.name,
            niche: input.workspace.niche,
            website: input.workspace.website,
            mode: input.workspace.mode,
            themeId: input.themeId ?? input.workspace.theme_id,
          },
        },
        priority: index === 0 ? 2 : 3,
      });
      indexToTaskId.set(index, task.id);
      tasks.push(task);
    });
  });

  audit(workspaceId, { type: 'user', id: input.userId }, 'command.submitted', 'workflow_run', workflowId, {
    objective: input.message.slice(0, 300),
    planSource: planResult.source,
    steps: plan.steps.length,
  });
  emitEvent(workspaceId, 'workflow.created', { workflowRunId: workflowId, planSource: planResult.source, steps: plan.steps.length }, {
    workflowRunId: workflowId,
    projectId: projectId ?? null,
  });
  refreshWorkflow(workflowId);
  const row = db().get<Record<string, unknown>>('SELECT * FROM workflow_runs WHERE id = ?', workflowId)!;
  const detail = serializeWorkflow(row);
  return { ...detail, note: `${plan.notes} ${planResult.note}`.trim() };
}
