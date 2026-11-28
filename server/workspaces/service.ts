import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso } from '../db/store.js';
import { audit } from '../audit.js';

export interface WorkspaceRow {
  id: string;
  owner_id: string;
  name: string;
  mode: 'brand' | 'freelance';
  entry_path: string;
  niche: string;
  website: string;
  theme_id: string;
  settings: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceSettings {
  approval_mode: boolean;
  automation_paused: boolean;
  timezone?: string;
  quiet_hours?: { start: string; end: string };
  monthly_budget_usd?: number;
}

export function parseSettings(raw: string): WorkspaceSettings {
  const defaults: WorkspaceSettings = { approval_mode: true, automation_paused: false };
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
    return { ...defaults, ...parsed };
  } catch {
    return defaults;
  }
}

export function createWorkspace(input: {
  ownerId: string;
  name: string;
  mode: 'brand' | 'freelance';
  entryPath: string;
  niche?: string;
  website?: string;
  themeId?: string;
}): WorkspaceRow {
  const id = randomUUID();
  const timestamp = nowIso();
  db().transaction(() => {
    db().run(
      `INSERT INTO workspaces (id, owner_id, name, mode, entry_path, niche, website, theme_id, settings, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.ownerId,
      input.name,
      input.mode,
      input.entryPath,
      input.niche ?? '',
      input.website ?? '',
      input.themeId ?? 'midnight',
      JSON.stringify({ approval_mode: true, automation_paused: false }),
      timestamp,
      timestamp,
    );
    db().run(
      'INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)',
      id,
      input.ownerId,
      'owner',
      timestamp,
    );
  });
  audit(id, { type: 'user', id: input.ownerId }, 'workspace.created', 'workspace', id, { mode: input.mode, entryPath: input.entryPath });
  return getWorkspaceRow(id)!;
}

export function getWorkspaceRow(workspaceId: string): WorkspaceRow | undefined {
  return db().get<WorkspaceRow>('SELECT * FROM workspaces WHERE id = ?', workspaceId);
}

export function listWorkspacesForUser(userId: string): WorkspaceRow[] {
  return db().all<WorkspaceRow>(
    `SELECT w.* FROM workspaces w JOIN workspace_members m ON m.workspace_id = w.id
      WHERE m.user_id = ? ORDER BY w.created_at ASC`,
    userId,
  );
}

export function updateWorkspace(workspaceId: string, patch: Partial<Pick<WorkspaceRow, 'name' | 'niche' | 'website' | 'theme_id'>>, actorId: string): WorkspaceRow {
  const current = getWorkspaceRow(workspaceId);
  if (!current) throw new Error('Workspace not found');
  const next = {
    name: patch.name ?? current.name,
    niche: patch.niche ?? current.niche,
    website: patch.website ?? current.website,
    theme_id: patch.theme_id ?? current.theme_id,
  };
  db().run(
    'UPDATE workspaces SET name = ?, niche = ?, website = ?, theme_id = ?, updated_at = ? WHERE id = ?',
    next.name,
    next.niche,
    next.website,
    next.theme_id,
    nowIso(),
    workspaceId,
  );
  audit(workspaceId, { type: 'user', id: actorId }, 'workspace.updated', 'workspace', workspaceId, next);
  return getWorkspaceRow(workspaceId)!;
}

export function setAutomationPaused(workspaceId: string, paused: boolean, actorId: string): WorkspaceSettings {
  const current = getWorkspaceRow(workspaceId);
  if (!current) throw new Error('Workspace not found');
  const settings = { ...parseSettings(current.settings), automation_paused: paused };
  db().run('UPDATE workspaces SET settings = ?, updated_at = ? WHERE id = ?', JSON.stringify(settings), nowIso(), workspaceId);
  audit(workspaceId, { type: 'user', id: actorId }, paused ? 'automation.paused' : 'automation.resumed', 'workspace', workspaceId, {});
  return settings;
}
