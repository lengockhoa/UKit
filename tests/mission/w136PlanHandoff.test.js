// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import * as plan from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const read = (c, now) => plan.readPlan(c.projectRoot, c.missionId, now ? { now } : {});
async function planned() {
  const c = await setup('s1');
  await plan.setPlan({ ...A(c), objective: 'final scope and speed audit', milestones: [{ id: 'm1', title: 'audit scope' }, { id: 'm2', title: 'audit speed', after: ['m1'] }] });
  await plan.setCandidate({ ...A(c), id: 'cand-1', version: '1.0.0' });
  return c;
}

describe('V5-15 another authorized session can continue from the recorded state', () => {
  // V5-15 #237
  it('a fresh read from the files alone yields the objective, milestones, candidate, running job, evidence and the exact next action', async () => {
    const c = await planned();
    await plan.updateMilestone({ ...A(c), id: 'm1', status: 'done', note: 'scope bounded' });
    await plan.addEvidence({ ...A(c), kind: 'test', ref: 'vitest tests/audit.test.js' });
    await plan.startJob({ ...A(c), jobId: 'j1', kind: 'review', hostId: 'host-77', blocks: 'm2' });
    await plan.setNext({ ...A(c), action: 'wait for review j1 then audit speed' });
    const st = read(c);
    expect(st).toMatchObject({ objective: 'final scope and speed audit', candidate: { id: 'cand-1' } });
    expect(st.milestones.map((m) => [m.id, m.status])).toEqual([['m1', 'done'], ['m2', 'pending']]);
    expect(st.evidence.map((e) => e.ref)).toEqual(['vitest tests/audit.test.js']);
    expect(st.jobs[0]).toMatchObject({ jobId: 'j1', hostId: 'host-77', blocks: 'm2', status: 'running' });
    expect(st.next.action).toBe('wait for review j1 then audit speed');
    const text = plan.renderPlan(st, 2000);
    expect(text).toContain('milestones 1/2 done');
    expect(text).toContain('candidate cand-1');
  });

  // V5-15 #238
  it('the ready condition comes from observable state: a running gating job awaits, a finished one releases the milestone', async () => {
    const c = await planned();
    await plan.updateMilestone({ ...A(c), id: 'm1', status: 'done' });
    await plan.startJob({ ...A(c), jobId: 'j1', kind: 'review', blocks: 'm2' });
    expect(plan.nextStep(read(c))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'j1', blocks: 'm2' }] });
    await plan.endJob({ ...A(c), jobId: 'j1', outcome: 'success', ref: 'review-ok' });
    expect(plan.nextStep(read(c))).toMatchObject({ kind: 'milestone', milestone: 'm2' });
  });

  // V5-15 #238
  it('a dependent milestone is not ready until its declared dependency is done', async () => {
    const c = await planned();
    expect(plan.nextStep(read(c))).toMatchObject({ kind: 'milestone', milestone: 'm1' });
    await plan.updateMilestone({ ...A(c), id: 'm1', status: 'done' });
    expect(plan.nextStep(read(c)).milestone).toBe('m2');
    await plan.updateMilestone({ ...A(c), id: 'm2', status: 'done' });
    expect(plan.nextStep(read(c)).kind).toBe('complete');
  });
});

describe('V5-15 exact recovery or fallback for a material failure', () => {
  // V5-15 #240
  it('a job past its deadline without an end is never assumed done: next step is to reconcile its host id before any retry', async () => {
    const c = await planned();
    const t0 = Date.now();
    await plan.startJob({ ...A(c), jobId: 'j1', kind: 'audit', hostId: 'host-9', deadlineMs: 1000, now: t0 });
    const st = read(c, t0 + 5000);
    expect(plan.nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'j1', hostId: 'host-9' } });
    const rec = plan.reconcile(st, { liveJobIds: [] });
    expect(rec.mismatches[0]).toContain('job j1 (audit) recorded running but not live in this host');
    expect(rec.actions[0]).toContain('ukit mission plan job end j1 failure');
  });

  // V5-15 #240
  it('an intent with no receipt is reconciled against its target, never replayed; the receipt then clears it', async () => {
    const c = await planned();
    await plan.intendMutation({ ...A(c), id: 'mut1', action: 'apply patch', target: 'src/a.js' });
    expect(plan.nextStep(read(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'mut1', action: 'apply patch', target: 'src/a.js' }] });
    expect(plan.reconcile(read(c)).actions[0]).toContain('check src/a.js for apply patch; run ukit mission plan receipt mut1 success|absent');
    await plan.confirmMutation({ ...A(c), id: 'mut1', outcome: 'success', ref: 'sha-after' });
    expect(plan.nextStep(read(c)).kind).not.toBe('reconcile-mutation');
  });

  // V5-15 #240
  it('a changed candidate yields the exact fallback: stale evidence and jobs, rerun required verification', async () => {
    const c = await planned();
    const rec = plan.reconcile(read(c), { candidate: 'cand-2-aaaaaaaa' });
    expect(rec.mismatches).toEqual(['candidate changed (cand-1 -> cand-2-aaaaa)']);
    expect(rec.actions[0]).toContain('rerun required verification/review');
  });
});

describe('V5-15 the expected observation is recorded before the output is inspected', () => {
  // V5-15 #368 #391 #414 #437
  it('the trace pairs the action recorded as Next beforehand with the later executed result, in order', async () => {
    const c = await planned();
    await plan.setNext({ ...A(c), action: 'expect: 12 tests pass in tests/audit.test.js' });
    await plan.setNext({ ...A(c), action: 'expect: speed audit lists no spawn loop', verified: 'ran tests/audit.test.js: 12 passed', result: 'ok' });
    await plan.setNext({ ...A(c), verified: 'ran speed audit: spawn-loop flagged', result: 'fail' });
    const trace = read(c).trace;
    expect(trace.map((x) => [x.next, x.executed, x.result])).toEqual([
      ['expect: 12 tests pass in tests/audit.test.js', 'ran tests/audit.test.js: 12 passed', 'ok'],
      ['expect: speed audit lists no spawn loop', 'ran speed audit: spawn-loop flagged', 'fail'],
    ]);
    expect(plan.renderTrace(read(c))).toContain('[fail] next: expect: speed audit lists no spawn loop -> executed: ran speed audit: spawn-loop flagged');
  });

  // V5-15 #368 #391 #414 #437
  it('an executed result with no prior expectation is shown as having none recorded, never back-filled; a result needs a verified step', async () => {
    const c = await planned();
    await plan.setNext({ ...A(c), verified: 'looked at output first', result: 'ok' });
    expect(plan.renderTrace(read(c))).toContain('next: (none recorded) -> executed: looked at output first');
    expect(await plan.setNext({ ...A(c), action: 'x', result: 'ok' })).toMatchObject({ ok: false, reason: 'invalid-result' });
    expect(await plan.setNext({ ...A(c), verified: 'y', result: 'maybe' })).toMatchObject({ ok: false, reason: 'invalid-result' });
  });
});
