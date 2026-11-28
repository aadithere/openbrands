import test from 'node:test';
import assert from 'node:assert/strict';
import { deterministicPlan, validatePlan } from '../../server/orchestrator/planner.js';

test('website objectives produce a research → design → build → QA plan', () => {
  const plan = deterministicPlan({ objective: 'Build a landing page for my studio', mode: 'brand', niche: 'design' });
  assert.deepEqual(plan.steps.map((step) => step.agentKey), ['researcher', 'designer', 'developer', 'qa_engineer']);
  assert.deepEqual(plan.steps[3].dependsOn, [2]);
  assert.equal(plan.steps.length, 4);
});

test('freelance growth objectives use the compliance-aware pipeline', () => {
  const plan = deterministicPlan({ objective: 'Find and qualify new clients for my service', mode: 'freelance' });
  assert.deepEqual(plan.steps.map((step) => step.agentKey), ['growth_researcher', 'outreach_writer', 'client_success']);
  assert.match(plan.notes, /approval/i);
});

test('video objectives include a bounded review step', () => {
  const plan = deterministicPlan({ objective: 'Review and improve my launch video', mode: 'brand' });
  assert.ok(plan.steps.some((step) => step.agentKey === 'video_reviewer'));
  assert.ok(plan.steps.every((step) => !/publish|send|spend/i.test(step.title)));
});

test('planner rejects unknown agents and forward dependencies', () => {
  assert.throws(
    () => validatePlan({ objective: 'x', steps: [{ title: 'Do a thing', agentKey: 'hacker', description: '', dependsOn: [] }] }),
  );
  assert.throws(
    () => validatePlan({
      objective: 'x',
      steps: [
        { title: 'First step', agentKey: 'researcher', description: '', dependsOn: [1] },
        { title: 'Second step', agentKey: 'designer', description: '', dependsOn: [] },
      ],
    }),
    /later step/,
  );
});

test('default plan is small and bounded', () => {
  const plan = deterministicPlan({ objective: 'Help me think about next quarter', mode: 'brand' });
  assert.ok(plan.steps.length <= 6);
  assert.ok(plan.steps.every((step) => step.dependsOn.every((dependency) => dependency >= 0)));
});
