import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db } from './context.js';
import { env } from './env.js';
import { nowIso, parseJson } from './db/store.js';
import { sha256 } from './lib/crypto.js';

export interface ArtifactRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  agent_run_id: string | null;
  name: string;
  artifact_type: string;
  storage_path: string | null;
  mime_type: string;
  size_bytes: number;
  checksum: string;
  metadata: string;
  created_at: string;
}

export function workspaceRoot(workspaceId: string): string {
  return path.join(env.dataDir, 'workspaces', workspaceId);
}

export function projectRoot(workspaceId: string, projectId: string): string {
  return path.join(workspaceRoot(workspaceId), 'projects', projectId);
}

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'artifact';
}

export function saveArtifact(input: {
  workspaceId: string;
  projectId?: string | null;
  agentRunId?: string | null;
  name: string;
  artifactType: string;
  content: string | Buffer;
  mimeType?: string;
  metadata?: Record<string, unknown>;
}): ArtifactRow {
  const id = randomUUID();
  const buffer = Buffer.isBuffer(input.content) ? input.content : Buffer.from(input.content, 'utf8');
  const dir = path.join(workspaceRoot(input.workspaceId), 'artifacts', input.projectId ?? 'general');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${id}-${safeFilename(input.name)}`);
  fs.writeFileSync(filePath, buffer);
  db().run(
    `INSERT INTO artifacts (id, workspace_id, project_id, agent_run_id, name, artifact_type, storage_path, mime_type, size_bytes, checksum, metadata, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    input.workspaceId,
    input.projectId ?? null,
    input.agentRunId ?? null,
    input.name,
    input.artifactType,
    filePath,
    input.mimeType ?? 'text/plain',
    buffer.byteLength,
    sha256(buffer),
    JSON.stringify(input.metadata ?? {}),
    nowIso(),
  );
  return db().get<ArtifactRow>('SELECT * FROM artifacts WHERE id = ?', id)!;
}

export function listArtifacts(workspaceId: string, projectId?: string): ArtifactRow[] {
  return projectId
    ? db().all<ArtifactRow>('SELECT * FROM artifacts WHERE workspace_id = ? AND project_id = ? ORDER BY created_at DESC', workspaceId, projectId)
    : db().all<ArtifactRow>('SELECT * FROM artifacts WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200', workspaceId);
}

export function serializeArtifact(row: ArtifactRow) {
  return {
    id: row.id,
    name: row.name,
    artifactType: row.artifact_type,
    projectId: row.project_id,
    agentRunId: row.agent_run_id,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    checksum: row.checksum,
    metadata: parseJson<Record<string, unknown>>(row.metadata, {}),
    createdAt: row.created_at,
  };
}

export function readArtifactContent(row: ArtifactRow, maxBytes = 200_000): string {
  if (!row.storage_path || !fs.existsSync(row.storage_path)) return '';
  const buffer = fs.readFileSync(row.storage_path);
  return buffer.subarray(0, maxBytes).toString('utf8');
}

/** Returns a path only if it resolves inside the workspace artifact root. */
export function artifactPathFor(workspaceId: string, artifactId: string): string | null {
  const row = db().get<ArtifactRow>('SELECT * FROM artifacts WHERE workspace_id = ? AND id = ?', workspaceId, artifactId);
  if (!row?.storage_path) return null;
  const root = workspaceRoot(workspaceId);
  const resolved = path.resolve(row.storage_path);
  if (!resolved.startsWith(path.resolve(root) + path.sep)) return null;
  return resolved;
}
