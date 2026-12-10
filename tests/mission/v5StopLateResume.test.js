// V5-09 76/82/85-87/92/105-107: under a standing STOP no new work launches whatever else changes; late results stay
// historical evidence bound to their job/attempt/candidate and never grant authority; after an explicit resume the
// obligations are re-evaluated and only current eligible work is ready.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, confirmMutation, updateMilestone, readPlan, nextStep, publishDecision, reconcile } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
async function planned() {
  const c = await setup('s1');
  await say(c, 'implement the export feature in src/export.js');
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  await setPlan({ ...A(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
  await setCandidate({ ...A(c), id: 'c1' });
  return c;
}

describe('no descendant launches after the stop fence (V5-09 76)', () => {
  it('a candidate change, a new job key or a new kind never re-opens launching while STOP stands', async () => {
    const c = await planned();
    await say(c, 'stop');
    await setCandidate({ ...A(c), id: 'c2' }); // environment/candidate change
    for (const args of [{ jobId: 'a', kind: 'tests', candidate: 'c2' }, { jobId: 'b', kind: 'review', key: 'other', candidate: 'c1' }, { jobId: 'd', kind: 'build' }]) {
      expect(await startJob({ ...A(c), ...args })).toMatchObject({ ok: false, reason: 'owner-stop' });
    }
    expect(readPlan(c.projectRoot, c.missionId).jobs).toHaveLength(0);
  });
});

describe('late results while stopped (V5-09 82/85/86/87/92)', () => {
  it('a result is matched by job id and attempt: a replay or a different job id never ends another attempt', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'j1', kind: 'tests' });
    await say(c, 'stop');
    await endJob({ ...A(c), jobId: 'j1', outcome: 'failure', ref: 'late1' });
    await endJob({ ...A(c), jobId: 'j1', outcome: 'success', ref: 'replay' }); // conflicting replay
    await endJob({ ...A(c), jobId: 'other', outcome: 'success', ref: 'foreign' }); // unknown identity
    const jobs = readPlan(c.projectRoot, c.missionId).jobs;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ jobId: 'j1', status: 'failure', ref: 'late1', attempt: 1, candidate: 'c1' });
  });

  it('an accepted effect with an intent is reconciled from observed state before any retry; rollback is never assumed', async () => {
    const c = await planned();
    await intendMutation({ ...A(c), id: 'pub', action: 'npm publish', target: 'registry', head: 'aaaaaaaa11' });
    await say(c, 'stop');
    const st = readPlan(c.projectRoot, c.missionId);
    const rec = reconcile(st, { head: 'bbbbbbbb22', version: '9.9.9', registryVersion: '9.9.9' });
    expect(rec.mismatches.join('\n')).toMatch(/pub.*intent but no receipt.*probably happened/);
    expect(rec.mismatches.join('\n')).toMatch(/registry already serves 9.9.9/);
    expect(rec.actions.join('\n')).toMatch(/never replay blindly/);
    // a retry of the unreceipted intent is refused (STOP); the observed receipt is still accepted as evidence
    expect(await intendMutation({ ...A(c), id: 'pub', action: 'npm publish' })).toMatchObject({ ok: false, reason: 'owner-stop' });
    expect((await confirmMutation({ ...A(c), id: 'pub', outcome: 'success', ref: 'npm view 9.9.9' })).ok).toBe(true);
    expect(await confirmMutation({ ...A(c), id: 'pub', outcome: 'absent' })).toMatchObject({ ok: false, reason: 'already-success' });
  });

  it('late evidence is kept as history but grants no authority: STOP still refuses new work and a publish', async () => {
    const c = await planned();
    await say(c, 'stop');
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'run-1' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'rev-1' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence.map((e) => [e.kind, e.ok, e.stale])).toEqual([['release-verify', true, false], ['review', true, false]]);
    expect(publishDecision(st, { version: '9.9.9' }).decision).toBe('stopped');
    expect(nextStep(st).kind).toBe('stopped');
    expect(await startJob({ ...A(c), jobId: 'n', kind: 'tests' })).toMatchObject({ ok: false, reason: 'owner-stop' });
  });

  it('evidence bound to a superseded candidate is retained as stale history, never as current proof', async () => {
    const c = await planned();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'run-old' });
    await say(c, 'stop');
    await setCandidate({ ...A(c), id: 'c2' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ ref: 'run-old', candidate: 'c1', stale: true });
  });
});

describe('after an explicit resume (V5-09 105/106/107)', () => {
  it('lifts STOP only by a work order, re-opens the publish obligations on the current candidate, and readies only eligible work', async () => {
    const c = await planned();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'r1' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'v1' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '9.9.9' }).decision).toBe('eligible');
    await updateMilestone({ ...A(c), id: 'M1', status: 'done' });
    await say(c, 'stop');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
    await setCandidate({ ...A(c), id: 'c2' }); // source changed while stopped
    await say(c, 'ok');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped'); // acknowledgement is not a resume
    await say(c, 'tiếp tục');
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.ownerStop).toBeNull();
    // obligations re-evaluated against the new candidate: old proof no longer counts
    expect(publishDecision(st, { version: '9.9.9' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    // only current eligible work: M1 is done so the exact next action is M2
    expect(nextStep(st)).toEqual({ kind: 'milestone', milestone: 'M2', action: 'Start M2: docs' });
    expect((await startJob({ ...A(c), jobId: 'after', kind: 'tests' })).ok).toBe(true);
  });

  it('a job that is no longer live blocks a replacement launch until reconciled', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'old', kind: 'tests', deadlineMs: 1000, now: Date.now() - 5000 });
    await say(c, 'stop');
    await say(c, 'tiếp tục');
    const st = readPlan(c.projectRoot, c.missionId);
    expect(reconcile(st, { liveJobIds: [] }).mismatches.join('\n')).toMatch(/job old \(tests\) recorded running but not live/);
    expect(await startJob({ ...A(c), jobId: 'new', kind: 'tests' })).toMatchObject({ ok: false, reason: 'unreconciled-timeout' });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'old' } });
  });
});
