import test from 'node:test';
import assert from 'node:assert/strict';
import { useTestDb } from '../../server/context.js';
import { createUserWithWorkspace } from './helpers.js';
import { assertAuthorisedTarget, createAuthorisation, listAuthorisations } from '../../server/security/service.js';
import { assertPublicHttpUrl } from '../../server/lib/net-guard.js';
import { addSuppression, isSuppressed, listSuppression, normalizeAddress } from '../../server/outreach/suppression.js';

const baseInput = {
  authorisingPerson: 'Client owner',
  authorisationReference: 'SOW-2026-001',
  exactHosts: ['client-site.test'],
  permittedMethods: ['passive' as const],
  validUntil: new Date(Date.now() + 86_400_000).toISOString(),
  rateLimitPerMinute: 5,
  exclusions: [],
  emergencyContact: '',
};

test('security scope rejects wildcards and IP ranges', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Security scope');
  assert.throws(
    () => createAuthorisation(workspace.id, userId, { ...baseInput, exactHosts: ['*.example.com'] }),
    /not an exact FQDN/,
  );
  assert.throws(
    () => createAuthorisation(workspace.id, userId, { ...baseInput, exactHosts: ['10.0.0.0/8'] }),
    /not an exact FQDN/,
  );
});

test('out-of-scope hosts are rejected at execution time', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Security execution');
  const authorisation = createAuthorisation(workspace.id, userId, baseInput);
  assert.equal(listAuthorisations(workspace.id).length, 1);
  assert.throws(
    () => assertAuthorisedTarget(workspace.id, authorisation.id, 'https://someone-else.test', 'passive'),
    /not in the authorised host list/,
  );
  assert.doesNotThrow(() => assertAuthorisedTarget(workspace.id, authorisation.id, 'https://client-site.test/about', 'passive'));
  assert.throws(
    () => assertAuthorisedTarget(workspace.id, authorisation.id, 'https://client-site.test', 'active'),
    /not included in the recorded authorisation/,
  );
});

test('private network research targets are blocked', async () => {
  await assert.rejects(() => assertPublicHttpUrl('http://127.0.0.1/admin'), /blocked|Private/);
  await assert.rejects(() => assertPublicHttpUrl('http://localhost:8787'), /not reachable|blocked/);
  await assert.rejects(() => assertPublicHttpUrl('file:///C:/Windows/win.ini'), /http and https/);
});

test('suppression normalises and blocks across channels', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Suppression');
  addSuppression({ workspaceId: workspace.id, channel: 'email', address: '  Prospect@Example.COM ', reason: 'unsubscribe request' });
  assert.equal(normalizeAddress('email', '  Prospect@Example.COM '), 'prospect@example.com');
  assert.equal(isSuppressed(workspace.id, 'email', 'PROSPECT@example.com'), true);
  assert.equal(isSuppressed(workspace.id, 'email', 'other@example.com'), false);
  assert.equal(listSuppression(workspace.id).length, 1);
  addSuppression({ workspaceId: workspace.id, channel: 'whatsapp', address: '+91 (90000) 00000', reason: 'opt out' });
  assert.equal(isSuppressed(workspace.id, 'whatsapp', '+919000000000'), true);
  assert.equal(isSuppressed(workspace.id, 'whatsapp', '+919000000001'), false);
});
