import test from 'node:test';
import assert from 'node:assert/strict';
import { useTestDb, db } from '../../server/context.js';
import { createUserWithWorkspace } from './helpers.js';
import { cancelTask, claimTask, completeTask, createTask, failTask, listTasks, requeueExpiredLeases } from '../../server/queue.js';

test('dependent tasks wait for their prerequisite', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Queue test');
  const first = createTask({ workspaceId: workspace.id, title: 'First step', agentKey: 'researcher' });
  createTask({ workspaceId: workspace.id, title: 'Second step', agentKey: 'designer', dependsOn: [first.id] });

  const claimed = claimTask('test-runner');
  assert.equal(claimed?.id, first.id);
  assert.equal(claimTask('test-runner'), null, 'dependent task must not be claimable yet');

  completeTask(first.id, { ok: true });
  const second = claimTask('test-runner');
  assert.equal(second?.title, 'Second step');
  completeTask(second!.id, { ok: true });
  assert.equal(claimTask('test-runner'), null);
});

test('cancelled workflow is not claimable', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Cancel test');
  db().run(
    `INSERT INTO workflow_runs (id, workspace_id, workflow_key, status, objective, plan, input, output, paused, created_at, updated_at)
     VALUES ('wf-cancel', ?, 'test', 'cancelled', 'cancel', '{}', '{}', '{}', 1, ?, ?)`,
    workspace.id,
    new Date().toISOString(),
    new Date().toISOString(),
  );
  createTask({ workspaceId: workspace.id, title: 'Should not run', agentKey: 'researcher', workflowRunId: 'wf-cancel' });
  assert.equal(claimTask('test-runner'), null);
});

test('failed tasks retry with backoff then stop at the attempt limit', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Retry test');
  const task = createTask({ workspaceId: workspace.id, title: 'Flaky step', agentKey: 'researcher', maxAttempts: 2 });
  const claimed = claimTask('test-runner');
  assert.ok(claimed);
  failTask(task.id, 'transient failure', true);
  let row = listTasks(workspace.id).find((item) => item.id === task.id)!;
  assert.equal(row.status, 'queued');
  assert.equal(row.attempts, 1);

  db().run('UPDATE tasks SET available_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), task.id);
  const retried = claimTask('test-runner');
  assert.equal(retried?.id, task.id);
  failTask(task.id, 'permanent failure', true);
  row = listTasks(workspace.id).find((item) => item.id === task.id)!;
  assert.equal(row.status, 'failed');
  assert.equal(row.attempts, 2);
});

test('expired leases are recovered for another runner', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Lease test');
  const task = createTask({ workspaceId: workspace.id, title: 'Lease step', agentKey: 'researcher' });
  const claimed = claimTask('dead-runner');
  assert.ok(claimed);
  db().run('UPDATE tasks SET lease_expires_at = ? WHERE id = ?', new Date(Date.now() - 1000).toISOString(), task.id);
  const recovered = requeueExpiredLeases();
  assert.equal(recovered, 1);
  const reclaimed = claimTask('live-runner');
  assert.equal(reclaimed?.id, task.id);
});

test('cancel prevents a queued task from running', () => {
  useTestDb();
  const { userId, workspace } = createUserWithWorkspace('Cancel task test');
  const task = createTask({ workspaceId: workspace.id, title: 'Cancel me', agentKey: 'researcher' });
  cancelTask(workspace.id, task.id, userId);
  assert.equal(claimTask('test-runner'), null);
  assert.equal(listTasks(workspace.id)[0].status, 'cancelled');
});

test('task creation is idempotent per workspace key', () => {
  useTestDb();
  const { workspace } = createUserWithWorkspace('Idempotency test');
  const first = createTask({ workspaceId: workspace.id, title: 'Once', agentKey: 'researcher', idempotencyKey: 'key-1' });
  const second = createTask({ workspaceId: workspace.id, title: 'Once', agentKey: 'researcher', idempotencyKey: 'key-1' });
  assert.equal(first.id, second.id);
  assert.equal(listTasks(workspace.id).length, 1);
});
