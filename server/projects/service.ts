import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { audit } from '../audit.js';

export interface ProjectRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  type: string;
  status: string;
  theme_id: string | null;
  deadline: string | null;
  metadata: string;
  created_at: string;
  updated_at: string;
}

export function createProject(input: {
  workspaceId: string;
  name: string;
  description?: string;
  type?: string;
  themeId?: string | null;
  deadline?: string | null;
}): ProjectRow {
  const id = randomUUID();
  const timestamp = nowIso();
  db().run(
    `INSERT INTO projects (id, workspace_id, name, description, type, status, theme_id, deadline, metadata, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'planning', ?, ?, '{}', ?, ?)`,
    id,
    input.workspaceId,
    input.name,
    input.description ?? '',
    input.type ?? 'general',
    input.themeId ?? null,
    input.deadline ?? null,
    timestamp,
    timestamp,
  );
  audit(input.workspaceId, { type: 'system' }, 'project.created', 'project', id, { name: input.name, type: input.type ?? 'general' });
  return db().get<ProjectRow>('SELECT * FROM projects WHERE id = ?', id)!;
}

export function listProjects(workspaceId: string): ProjectRow[] {
  return db().all<ProjectRow>('SELECT * FROM projects WHERE workspace_id = ? ORDER BY created_at DESC', workspaceId);
}

export function getProject(workspaceId: string, projectId: string): ProjectRow | undefined {
  return db().get<ProjectRow>('SELECT * FROM projects WHERE workspace_id = ? AND id = ?', workspaceId, projectId);
}

export function serializeProject(row: ProjectRow) {
  const tasks = db().all<{ status: string }>('SELECT status FROM tasks WHERE workspace_id = ? AND project_id = ?', row.workspace_id, row.id);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    type: row.type,
    status: row.status,
    themeId: row.theme_id,
    deadline: row.deadline,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    taskCounts: {
      total: tasks.length,
      completed: tasks.filter((task) => task.status === 'completed').length,
      waitingApproval: tasks.filter((task) => task.status === 'waiting_approval').length,
      failed: tasks.filter((task) => task.status === 'failed').length,
    },
    metadata: parseJson<Record<string, unknown>>(row.metadata, {}),
  };
}
