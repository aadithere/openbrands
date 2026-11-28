import { randomUUID } from 'node:crypto';
import { db } from '../context.js';
import { nowIso, parseJson } from '../db/store.js';
import { HttpError, NotFoundError } from '../lib/errors.js';
import { assertPublicHttpUrl, fetchPublicPage } from '../lib/net-guard.js';
import { audit } from '../audit.js';
import type { z } from 'zod';
import type { securityAuthorisationSchema } from '../../shared/schemas.js';

export interface AuthorisationRow {
  id: string;
  workspace_id: string;
  authorising_person: string;
  authorisation_reference: string;
  exact_hosts: string;
  permitted_methods: string;
  exclusions: string;
  rate_limit_per_minute: number;
  emergency_contact: string;
  valid_until: string;
  created_by: string;
  created_at: string;
}

export function createAuthorisation(workspaceId: string, userId: string, input: z.infer<typeof securityAuthorisationSchema>) {
  const id = randomUUID();
  const hosts = input.exactHosts.map((host) => host.toLowerCase().trim());
  for (const host of hosts) {
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) {
      throw new HttpError(400, `"${host}" is not an exact FQDN. IP ranges and wildcards are not allowed.`, 'invalid_scope');
    }
    if (host.includes('*')) throw new HttpError(400, 'Wildcard hosts are not allowed in a security scope.', 'invalid_scope');
  }
  db().run(
    `INSERT INTO security_authorisations (id, workspace_id, authorising_person, authorisation_reference, exact_hosts, permitted_methods,
      exclusions, rate_limit_per_minute, emergency_contact, valid_until, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    workspaceId,
    input.authorisingPerson,
    input.authorisationReference,
    JSON.stringify(hosts),
    JSON.stringify(input.permittedMethods),
    JSON.stringify(input.exclusions ?? []),
    input.rateLimitPerMinute,
    input.emergencyContact ?? '',
    input.validUntil,
    userId,
    nowIso(),
  );
  audit(workspaceId, { type: 'user', id: userId }, 'security.authorisation_recorded', 'security_authorisation', id, {
    reference: input.authorisationReference,
    hosts,
    methods: input.permittedMethods,
  });
  return getAuthorisation(workspaceId, id)!;
}

export function getAuthorisation(workspaceId: string, id: string): AuthorisationRow | undefined {
  return db().get<AuthorisationRow>('SELECT * FROM security_authorisations WHERE workspace_id = ? AND id = ?', workspaceId, id);
}

export function listAuthorisations(workspaceId: string) {
  return db().all<AuthorisationRow>('SELECT * FROM security_authorisations WHERE workspace_id = ? ORDER BY created_at DESC', workspaceId).map((row) => ({
    id: row.id,
    authorisingPerson: row.authorising_person,
    authorisationReference: row.authorisation_reference,
    exactHosts: parseJson<string[]>(row.exact_hosts, []),
    permittedMethods: parseJson<string[]>(row.permitted_methods, []),
    exclusions: parseJson<string[]>(row.exclusions, []),
    rateLimitPerMinute: row.rate_limit_per_minute,
    validUntil: row.valid_until,
    createdAt: row.created_at,
  }));
}

/** Revalidates the exact host at execution time, not only in the UI. */
export function assertAuthorisedTarget(workspaceId: string, authorisationId: string, targetUrl: string, scanType: 'passive' | 'active' | 'user_flow') {
  const authorisation = getAuthorisation(workspaceId, authorisationId);
  if (!authorisation) throw new NotFoundError('Authorisation not found in this workspace.');
  if (authorisation.valid_until <= nowIso()) throw new HttpError(403, 'The recorded authorisation window has expired.', 'authorisation_expired');
  const methods = parseJson<string[]>(authorisation.permitted_methods, []);
  if (!methods.includes(scanType)) throw new HttpError(403, `Method "${scanType}" is not included in the recorded authorisation.`, 'method_not_authorised');
  const url = new URL(targetUrl);
  const hosts = parseJson<string[]>(authorisation.exact_hosts, []);
  if (!hosts.includes(url.hostname.toLowerCase())) {
    throw new HttpError(403, `${url.hostname} is not in the authorised host list. Out-of-scope targets are refused.`, 'out_of_scope');
  }
  for (const exclusion of parseJson<string[]>(authorisation.exclusions, [])) {
    if (url.pathname.startsWith(exclusion)) throw new HttpError(403, `Path ${exclusion} is excluded from testing.`, 'excluded_path');
  }
  return authorisation;
}

export async function runPassiveChecks(workspaceId: string, authorisationId: string, targetUrl: string, userId: string) {
  const authorisation = assertAuthorisedTarget(workspaceId, authorisationId, targetUrl, 'passive');
  await assertPublicHttpUrl(targetUrl);
  const page = await fetchPublicPage(targetUrl, 2);
  const headers = new Map<string, string>();
  const html = page.body;
  const findings: Array<Record<string, unknown>> = [];

  if (!/<meta[^>]+http-equiv=["']content-security-policy/i.test(html)) {
    findings.push({
      severity: 'info',
      title: 'No Content-Security-Policy meta tag observed',
      evidence: 'CSP is best assessed from response headers; absence in HTML alone is not proof of misconfiguration.',
      remediation: 'Review response headers at the edge and add a CSP where appropriate.',
    });
  }
  if (page.status >= 400) {
    findings.push({
      severity: 'low',
      title: `Target returned HTTP ${page.status}`,
      evidence: `Final URL ${page.url}`,
      remediation: 'Confirm the target is live before further testing.',
    });
  }
  if (/<form[^>]+action=["']http:\/\//i.test(html)) {
    findings.push({
      severity: 'medium',
      title: 'Form posts over plain HTTP',
      evidence: 'An HTML form action uses http://.',
      remediation: 'Serve the form over HTTPS.',
    });
  }
  if (/<input[^>]+type=["']password["']/i.test(html) && !targetUrl.startsWith('https://')) {
    findings.push({
      severity: 'high',
      title: 'Password field on a plain HTTP page',
      evidence: 'A password input was found on an http:// target.',
      remediation: 'Redirect to HTTPS and enable HSTS.',
    });
  }

  const scanId = randomUUID();
  for (const finding of findings) {
    db().run(
      `INSERT INTO security_findings (id, workspace_id, authorisation_id, target, scan_type, severity, title, evidence, reproduction, remediation, created_at)
       VALUES (?, ?, ?, ?, 'passive', ?, ?, ?, ?, ?, ?)`,
      randomUUID(),
      workspaceId,
      authorisationId,
      page.url,
      finding.severity,
      finding.title,
      finding.evidence,
      'Open the target URL and inspect the reported element or header.',
      finding.remediation,
      nowIso(),
    );
  }
  audit(workspaceId, { type: 'user', id: userId }, 'security.passive_scan', 'security_scan', scanId, {
    target: page.url,
    findings: findings.length,
    reference: authorisation.authorisation_reference,
  });
  return {
    scanId,
    target: page.url,
    status: page.status,
    contentType: page.contentType,
    headersObserved: Array.from(headers.keys()),
    findings,
    note: 'Passive checks only. Findings are potential issues requiring verification, not proof of security status.',
  };
}

export function listFindings(workspaceId: string) {
  return db().all<Record<string, unknown>>('SELECT * FROM security_findings WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100', workspaceId).map((row) => ({
    id: row.id,
    target: row.target,
    scanType: row.scan_type,
    severity: row.severity,
    title: row.title,
    evidence: row.evidence,
    remediation: row.remediation,
    createdAt: row.created_at,
  }));
}
