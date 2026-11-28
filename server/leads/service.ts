import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { sha256 } from '../lib/crypto.js';
import { audit } from '../audit.js';
import type { leadCreateSchema } from '../../shared/schemas.js';

export interface LeadRow {
  id: string;
  workspace_id: string;
  company_name: string;
  contact_name: string;
  role: string;
  website: string;
  email: string;
  stage: string;
  fit_score: number | null;
  fit_rationale: string;
  notes: string;
  source: string;
  source_url: string;
  source_notes: string;
  retrieved_at: string;
  permission_basis: string;
  permission_evidence: string;
  opted_out: number;
  dedupe_key: string;
  created_at: string;
  updated_at: string;
}

function domainOf(input: { website: string; email: string }): string {
  if (input.website) {
    try {
      return new URL(input.website.startsWith('http') ? input.website : `https://${input.website}`).hostname.replace(/^www\./, '').toLowerCase();
    } catch {
      return input.website.toLowerCase();
    }
  }
  const at = input.email.indexOf('@');
  return at >= 0 ? input.email.slice(at + 1).toLowerCase() : '';
}

export function dedupeKey(companyName: string, website: string, email: string): string {
  return sha256(`${companyName.trim().toLowerCase()}|${domainOf({ website, email })}`);
}

/**
 * Explainable lead prioritisation. The score is a prioritisation aid, not evidence
 * of buyer intent, and every factor is returned with its rationale.
 */
export function scoreLead(input: {
  niche: string;
  notes: string;
  evidence: string[];
  permissionBasis: string;
  retrievedAt: string;
  source: string;
  hasEmail: boolean;
}): { score: number; rationale: Array<{ factor: string; points: number; max: number; reason: string }>; uncertainty: string } {
  const nicheWords = input.niche.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3);
  const haystack = `${input.notes} ${input.evidence.join(' ')}`.toLowerCase();
  const overlap = nicheWords.filter((word) => haystack.includes(word));
  const fitPoints = Math.min(30, overlap.length * 10);
  const evidencePoints = Math.min(20, input.evidence.length * 5);
  const permissionPoints = input.permissionBasis.trim() ? 20 : 0;
  const ageDays = (Date.now() - Date.parse(input.retrievedAt)) / 86_400_000;
  const recencyPoints = Number.isFinite(ageDays) && ageDays <= 30 ? 15 : Number.isFinite(ageDays) && ageDays <= 90 ? 7 : 0;
  const sourcePoints = input.source === 'apollo' ? 10 : 15;
  const channelPoints = input.hasEmail ? 5 : 0;
  const score = Math.min(100, fitPoints + evidencePoints + permissionPoints + recencyPoints + sourcePoints + channelPoints);
  const rationale = [
    { factor: 'service_fit', points: fitPoints, max: 30, reason: overlap.length ? `Matches ${overlap.join(', ')} in recorded evidence.` : 'No niche overlap found in the recorded evidence.' },
    { factor: 'evidence', points: evidencePoints, max: 20, reason: `${input.evidence.length} evidence item(s) recorded with the lead.` },
    { factor: 'permission', points: permissionPoints, max: 20, reason: input.permissionBasis ? 'A lawful contact basis is recorded.' : 'No contact permission or lawful basis recorded.' },
    { factor: 'recency', points: recencyPoints, max: 15, reason: `Source retrieved ${Number.isFinite(ageDays) ? Math.round(ageDays) : 'unknown'} day(s) ago.` },
    { factor: 'source_reliability', points: sourcePoints, max: 15, reason: `Source: ${input.source}.` },
    { factor: 'channel', points: channelPoints, max: 5, reason: input.hasEmail ? 'A contact address is recorded.' : 'No contact address recorded.' },
  ];
  return {
    score,
    rationale,
    uncertainty: 'Prioritisation only. Contact eligibility and buyer interest must be verified before any outreach.',
  };
}

export function createLead(workspaceId: string, input: z.infer<typeof leadCreateSchema>, source = 'manual') {
  const retrievedAt = nowIso();
  const key = dedupeKey(input.companyName, input.website, input.email);
  const existing = db().get<LeadRow>('SELECT * FROM leads WHERE workspace_id = ? AND dedupe_key = ?', workspaceId, key);
  if (existing) return { lead: existing, created: false };

  const workspace = db().get<{ niche: string }>('SELECT niche FROM workspaces WHERE id = ?', workspaceId);
  const scoring = scoreLead({
    niche: workspace?.niche ?? '',
    notes: input.notes,
    evidence: input.evidence,
    permissionBasis: input.permissionBasis,
    retrievedAt,
    source,
    hasEmail: Boolean(input.email),
  });
  const id = randomUUID();
  const fitScore = input.fitScore ?? scoring.score;
  db().transaction(() => {
    db().run(
      `INSERT INTO leads (id, workspace_id, company_name, contact_name, role, website, email, stage, fit_score, fit_rationale, notes,
        source, source_url, source_notes, retrieved_at, permission_basis, permission_evidence, opted_out, dedupe_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'discovered', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      id,
      workspaceId,
      input.companyName,
      input.contactName ?? '',
      input.role ?? '',
      input.website ?? '',
      input.email ?? '',
      fitScore,
      JSON.stringify({ factors: scoring.rationale, uncertainty: scoring.uncertainty }),
      input.notes ?? '',
      source,
      input.sourceUrl ?? '',
      input.sourceNotes ?? '',
      retrievedAt,
      input.permissionBasis ?? '',
      input.permissionEvidence ?? '',
      key,
      retrievedAt,
      retrievedAt,
    );
    db().run(
      `INSERT INTO lead_sources (id, workspace_id, lead_id, provider, url, record_id, retrieved_at, terms_note, raw)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      randomUUID(),
      workspaceId,
      id,
      source,
      input.sourceUrl ?? '',
      '',
      retrievedAt,
      input.sourceNotes ?? '',
      JSON.stringify({ evidence: input.evidence }),
    );
    for (const channel of input.optInChannels ?? []) {
      db().run(
        `INSERT INTO contact_permissions (id, workspace_id, lead_id, channel, status, basis, evidence, recorded_at)
         VALUES (?, ?, ?, ?, 'opted_in', ?, ?, ?)`,
        randomUUID(),
        workspaceId,
        id,
        channel,
        input.permissionBasis ?? '',
        input.permissionEvidence ?? '',
        retrievedAt,
      );
    }
  });
  audit(workspaceId, { type: 'user' }, 'lead.created', 'lead', id, { source, companyName: input.companyName });
  return { lead: db().get<LeadRow>('SELECT * FROM leads WHERE id = ?', id)!, created: true };
}

export function listLeads(workspaceId: string): LeadRow[] {
  return db().all<LeadRow>('SELECT * FROM leads WHERE workspace_id = ? ORDER BY fit_score DESC, created_at DESC', workspaceId);
}

export function getLead(workspaceId: string, leadId: string): LeadRow | undefined {
  return db().get<LeadRow>('SELECT * FROM leads WHERE workspace_id = ? AND id = ?', workspaceId, leadId);
}

export function updateLead(workspaceId: string, leadId: string, patch: Record<string, unknown>, actorId: string) {
  const lead = getLead(workspaceId, leadId);
  if (!lead) return null;
  const allowed: Record<string, string> = {
    stage: 'stage',
    notes: 'notes',
    fitScore: 'fit_score',
    permissionBasis: 'permission_basis',
    permissionEvidence: 'permission_evidence',
    email: 'email',
    contactName: 'contact_name',
    role: 'role',
  };
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [key, column] of Object.entries(allowed)) {
    if (patch[key] !== undefined) {
      sets.push(`${column} = ?`);
      values.push(patch[key]);
    }
  }
  if (sets.length === 0) return lead;
  db().run(`UPDATE leads SET ${sets.join(', ')}, updated_at = ? WHERE workspace_id = ? AND id = ?`, ...values, nowIso(), workspaceId, leadId);
  audit(workspaceId, { type: 'user', id: actorId }, 'lead.updated', 'lead', leadId, patch);
  return getLead(workspaceId, leadId)!;
}

export function serializeLead(row: LeadRow) {
  return {
    id: row.id,
    companyName: row.company_name,
    contactName: row.contact_name,
    role: row.role,
    website: row.website,
    email: row.email,
    stage: row.stage,
    fitScore: row.fit_score,
    fitRationale: parseJson<Record<string, unknown>>(row.fit_rationale, {}),
    notes: row.notes,
    source: row.source,
    sourceUrl: row.source_url,
    sourceNotes: row.source_notes,
    retrievedAt: row.retrieved_at,
    permissionBasis: row.permission_basis,
    permissionEvidence: row.permission_evidence,
    optedOut: Boolean(row.opted_out),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function pipelineCounts(workspaceId: string): Record<string, number> {
  const rows = db().all<{ stage: string; count: number }>('SELECT stage, COUNT(*) AS count FROM leads WHERE workspace_id = ? GROUP BY stage', workspaceId);
  return Object.fromEntries(rows.map((row) => [row.stage, Number(row.count)]));
}
