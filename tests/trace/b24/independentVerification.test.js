// @test-size small
// b24 lane E: independent eligible verification continues while a capability, job, reviewer or grant is pending (454).
// 4 cases (one per pending kind) on the real plan module with its mission store in a temp project.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, startJob, readPlan, nextStep, updateMilestone, setPlanBlocker } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
async function planned() {
  const c = await setup('s1');
  await setPlan({ ...lib(c), objective: 'ship export', milestones: [
    { id: 'build', title: 'build package' },
    { id: 'gated', title: 'gated verification', after: ['build'] },
    { id: 'verify-docs', title: 'verify docs examples', after: ['build'] },
  ] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '2.0.0' });
  await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
  return c;
}
// the pending thing parks only the gated milestone; the independent verification is next, is recorded, and completes
async function independentContinues(c, expectNext) {
  expect(expectNext(nextStep(plan(c)))).toEqual({ milestone: 'verify-docs', action: 'Start verify-docs: verify docs examples' });
  await addEvidence({ ...lib(c), kind: 'test', ref: 'docs examples PASS' });
  await updateMilestone({ ...lib(c), id: 'verify-docs', status: 'done' });
  const st = plan(c);
  expect(st.evidence.map((e) => e.ref)).toContain('docs examples PASS');
  expect(st.milestones.find((m) => m.id === 'verify-docs').status).toBe('done');
  expect(st.milestones.find((m) => m.id === 'gated').status).toBe('pending'); // the pending dependency is not skipped
}

describe('independent verification while something is pending', () => {
  it('[b24-454-capability] a pending host capability parks only the gated milestone', async () => {
    const c = await planned();
    await setPlanBlocker({ ...lib(c), id: 'cap', cause: 'host capability not yet verified', prerequisite: 'live host probe', milestone: 'gated' });
    await independentContinues(c, (n) => ({ milestone: n.milestone, action: n.action }));
  });
  it('[b24-454-job] a running job gating one milestone still leaves the independent verification ready', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'gated' });
    await independentContinues(c, (n) => (expect(n.kind).toBe('await-job'), n.ready));
  });
  it('[b24-454-reviewer] a pending reviewer on one milestone leaves the independent verification next', async () => {
    const c = await planned();
    await setPlanBlocker({ ...lib(c), id: 'rev', cause: 'reviewer verdict pending', prerequisite: 'review APPROVED', milestone: 'gated' });
    await independentContinues(c, (n) => ({ milestone: n.milestone, action: n.action }));
  });
  it('[b24-454-grant] a pending grant on one milestone leaves the independent verification next', async () => {
    const c = await planned();
    await setPlanBlocker({ ...lib(c), id: 'grant', cause: 'publish grant missing', prerequisite: 'owner grants publish@2.0.0', milestone: 'gated' });
    await independentContinues(c, (n) => ({ milestone: n.milestone, action: n.action }));
  });
});
