import test from 'node:test';
import assert from 'node:assert/strict';
import { useTestDb, db } from '../../server/context.js';
import { createUserWithWorkspace } from './helpers.js';
import {
  authenticateWorker,
  claimJob,
  completeJob,
  createPairingCode,
  enqueueJob,
  listWorkers,
  pairWorker,
  revokeWorker,
} from '../../server/workers/service.js';

test('pairing code is single-use and produces an outbound worker token', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Worker pairing');
  const { code } = createPairingCode(workspace.id, userId);
  const paired = pairWorker({ code, name: 'Test PC', platform: 'win32-x64', capabilities: ['filesystem'] });
  assert.equal(paired.workspaceId, workspace.id);
  assert.ok(paired.token.length > 20);

  assert.throws(
    () => pairWorker({ code, name: 'Second PC', platform: 'win32-x64' }),
    /already been used/,
  );

  const worker = authenticateWorker(paired.token);
  assert.equal(worker.id, paired.workerId);
  assert.equal(listWorkers(workspace.id)[0].online, true);
});

test('expired pairing code is refused', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Worker expiry');
  const { code } = createPairingCode(workspace.id, userId);
  db().run('UPDATE pairing_codes SET expires_at = ? WHERE workspace_id = ?', new Date(Date.now() - 1000).toISOString(), workspace.id);
  assert.throws(() => pairWorker({ code, name: 'Late PC', platform: 'win32-x64' }), /expired/);
});

test('revoked worker cannot authenticate or claim work', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Worker revoke');
  const { code } = createPairingCode(workspace.id, userId);
  const paired = pairWorker({ code, name: 'Revoke me', platform: 'win32-x64' });
  revokeWorker(workspace.id, paired.workerId, userId);
  assert.throws(() => authenticateWorker(paired.token), /invalid|revoked/i);
  const listed = listWorkers(workspace.id)[0];
  assert.equal(listed.revoked, true);
  assert.equal(listed.online, false);
});

test('worker only claims jobs from its own workspace', () => {
  useTestDb();
  const first = createUserWithWorkspace('Worker A');
  const second = createUserWithWorkspace('Worker B', 'freelance', 'own-freelance');
  const pairedA = pairWorker({ code: createPairingCode(first.workspace.id, first.userId).code, name: 'A', platform: 'win32-x64' });
  const workerA = authenticateWorker(pairedA.token);
  const pairedB = pairWorker({ code: createPairingCode(second.workspace.id, second.userId).code, name: 'B', platform: 'win32-x64' });
  const workerB = authenticateWorker(pairedB.token);

  const job = enqueueJob({
    workspaceId: first.workspace.id,
    kind: 'fs.list',
    payload: { kind: 'fs.list', path: '.' },
  });
  assert.equal(claimJob(workerB), null, 'worker B must not see workspace A jobs');

  const claimed = claimJob(workerA);
  assert.equal(claimed?.id, job.id);
  completeJob(workerA.id, job.id, { entries: [] }, undefined, ['ok']);
  const row = db().get<{ status: string; logs: string }>('SELECT status, logs FROM worker_jobs WHERE id = ?', job.id);
  assert.equal(row?.status, 'succeeded');
  assert.match(row?.logs ?? '', /ok/);
});
