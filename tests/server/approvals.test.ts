import test from 'node:test';
import assert from 'node:assert/strict';
import { useTestDb } from '../../server/context.js';
import { createUserWithWorkspace } from './helpers.js';
import {
  assertApprovedAction,
  assertExecutionAllowed,
  createApproval,
  decideApproval,
  getApproval,
  listApprovals,
} from '../../server/approvals/service.js';
import { db } from '../../server/context.js';
import { nowIso } from '../../server/db/store.js';

const payload = { channel: 'email', to: 'buyer@example.com', subject: 'Hello', body: 'A specific message.' };

test('approval is denied until the exact payload is approved', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Approval test');

  assert.throws(
    () => assertApprovedAction({ workspaceId: workspace.id, actionType: 'email.send', payload }),
    /No valid approval matches/,
  );

  const created = createApproval({
    workspaceId: workspace.id,
    actionType: 'email.send',
    payload,
    target: payload.to,
    sideEffect: 'Sends one email.',
  });
  assert.equal(listApprovals(workspace.id, 'pending').length, 1);

  decideApproval({ workspaceId: workspace.id, approvalId: created.id, userId, decision: 'approve' });
  const approved = assertApprovedAction({ workspaceId: workspace.id, actionType: 'email.send', payload });
  assert.equal(approved.id, created.id);

  assert.throws(
    () => assertApprovedAction({ workspaceId: workspace.id, actionType: 'email.send', payload: { ...payload, body: 'Changed after approval.' } }),
    /No valid approval matches/,
  );
  assert.throws(
    () => assertApprovedAction({ workspaceId: workspace.id, actionType: 'email.send', payload, approvalId: 'some-other-id' }),
    /does not match this exact payload/,
  );
});

test('rejected approval cannot be approved or executed', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Rejected test');
  const created = createApproval({ workspaceId: workspace.id, actionType: 'email.send', payload, target: payload.to, sideEffect: 'Sends one email.' });
  decideApproval({ workspaceId: workspace.id, approvalId: created.id, userId, decision: 'reject' });
  assert.throws(
    () => decideApproval({ workspaceId: workspace.id, approvalId: created.id, userId, decision: 'approve' }),
    /already rejected/,
  );
  assert.throws(
    () => assertApprovedAction({ workspaceId: workspace.id, actionType: 'email.send', payload }),
    /No valid approval matches/,
  );
});

test('expired approval is denied and marked expired', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Expiry test');
  const created = createApproval({
    workspaceId: workspace.id,
    actionType: 'email.send',
    payload,
    target: payload.to,
    sideEffect: 'Sends one email.',
    expiresMinutes: -5,
  });
  db().run("UPDATE approvals SET expires_at = ? WHERE id = ?", new Date(Date.now() - 60_000).toISOString(), created.id);
  assert.throws(
    () => decideApproval({ workspaceId: workspace.id, approvalId: created.id, userId, decision: 'approve' }),
    /expired/i,
  );
  assert.notEqual(getApproval(workspace.id, created.id).status, 'approved');
  assert.throws(
    () => assertApprovedAction({ workspaceId: workspace.id, actionType: 'email.send', payload }),
    /No valid approval matches/,
  );
});

test('approvals are isolated by workspace', () => {
  useTestDb();
  const first = createUserWithWorkspace('Workspace A');
  const second = createUserWithWorkspace('Workspace B', 'freelance', 'own-freelance');
  const created = createApproval({
    workspaceId: first.workspace.id,
    actionType: 'email.send',
    payload,
    target: payload.to,
    sideEffect: 'Sends one email.',
  });
  assert.throws(() => getApproval(second.workspace.id, created.id), /Approval not found/);
});

test('paused automation blocks execution even with an approval', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Paused test');
  db().run(
    'UPDATE workspaces SET settings = ? WHERE id = ?',
    JSON.stringify({ approval_mode: true, automation_paused: true }),
    workspace.id,
  );
  assert.throws(() => assertExecutionAllowed(workspace.id), /automation is paused/i);
  db().run(
    'UPDATE workspaces SET settings = ? WHERE id = ?',
    JSON.stringify({ approval_mode: true, automation_paused: false }),
    workspace.id,
  );
  assert.doesNotThrow(() => assertExecutionAllowed(workspace.id));
});

test('policy assigns high friction and expiry to financial actions', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Policy test');
  const approval = createApproval({
    workspaceId: workspace.id,
    actionType: 'ads.budget',
    payload: { account: 'act_1', campaign: 'launch', dailyBudget: 500, currency: 'INR' },
    target: 'act_1',
    sideEffect: 'Raises daily ad budget.',
    costAmount: 500,
    costCurrency: 'INR',
  });
  assert.equal(approval.policy.risk, 'financial');
  assert.equal(approval.policy.highFriction, true);
  assert.ok(new Date(approval.expiresAt).getTime() > Date.parse(nowIso()));
  const listed = listApprovals(workspace.id);
  assert.equal(listed[0].highFriction, true);
  assert.equal(listed[0].cost.amount, 500);
});
