// V5-10 47/66/67/92: unavailable proof is refused with a precise reason, duplicate results are idempotent while a
// disagreeing duplicate is diagnosable, false/stale/foreign evidence keeps its origin, and active/failed/uncertain/
// verified states are distinguishable in one observable plan rendering.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, recordRelease, readPlan, renderPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const A = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });

async function oneAc(c) {
  const g = await loadGraph(c);
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add the export button to the report page.' });
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: 'export button' });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return ac.id;
}
const record = async (c, acId, ev) => { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); await persistGraph(g, c); return { ok, g }; };

describe('unavailable, foreign and stale proof (V5-10 47/67)', () => {
  it.each(['unknown', 'UNAVAILABLE', 'unavailable: gateway timeout', 'unknown: live run not observable'])('proof recorded as "%s" is refused with a precise unavailable-evidence reason', async (ref) => {
    const c = await setup(); const ac = await oneAc(c);
    const { ok, g } = await record(c, ac, { kind: 'test', ref });
    expect(ok).toBe(false);
    expect(g.lastRejection).toBe('unavailable-evidence');
    expect(g.state.acs[ac].status).not.toBe('verified');
    expect(g.state.acs[ac].evidence || []).toHaveLength(0);
  });

  it('foreign evidence is refused with its origin named and never stored; real proof beside it still verifies', async () => {
    const c = await setup(); const ac = await oneAc(c);
    const foreign = await record(c, ac, { kind: 'receipt', ref: 'theirs', missionId: 'M-someone-else' });
    expect([foreign.ok, foreign.g.lastRejection]).toEqual([false, 'foreign-mission']);
    const real = await record(c, ac, { kind: 'test', ref: 'mine' });
    expect(real.ok).toBe(true);
    expect(real.g.state.acs[ac].evidence.map((e) => e.ref)).toEqual(['mine']);
    expect(real.g.state.acs[ac].evidence[0].missionId).toBe(c.missionId);
  });

  it('a false (failed) check and stale evidence keep their own origin and are never counted as current proof', async () => {
    const c = await setup();
    await setPlan({ ...A(c), objective: 'x', milestones: [{ id: 'M1', title: 't' }] });
    await setCandidate({ ...A(c), id: 'c1' });
    await addEvidence({ ...A(c), kind: 'test', ref: 'run-fail', ok: false, summary: 'exit 1' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'rev-1' });
    await setCandidate({ ...A(c), id: 'c2' });
    await addEvidence({ ...A(c), kind: 'test', ref: 'run-2' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev.find((e) => e.ref === 'run-fail')).toMatchObject({ ok: false, candidate: 'c1', stale: true, summary: 'exit 1' });
    expect(ev.find((e) => e.ref === 'rev-1')).toMatchObject({ ok: true, candidate: 'c1', stale: true });
    expect(ev.find((e) => e.ref === 'run-2')).toMatchObject({ ok: true, candidate: 'c2', stale: false });
  });
});

describe('duplicate results (V5-10 66)', () => {
  it('an identical duplicate is idempotent and reports no conflict', async () => {
    const c = await setup();
    await setPlan({ ...A(c), objective: 'x', milestones: [{ id: 'M1', title: 't' }] });
    await startJob({ ...A(c), jobId: 'j1', kind: 'tests', candidate: 'c1' });
    expect((await endJob({ ...A(c), jobId: 'j1', outcome: 'success', ref: 'r' })).ok).toBe(true);
    const dup = await endJob({ ...A(c), jobId: 'j1', outcome: 'success', ref: 'r' });
    expect(dup).toEqual({ ok: true, duplicate: true });
    expect(readPlan(c.projectRoot, c.missionId).jobs[0].status).toBe('success');
  });

  it('a disagreeing duplicate does not change the recorded outcome and names both outcomes', async () => {
    const c = await setup();
    await setPlan({ ...A(c), objective: 'x', milestones: [{ id: 'M1', title: 't' }] });
    await startJob({ ...A(c), jobId: 'j1', kind: 'tests', candidate: 'c1' });
    await endJob({ ...A(c), jobId: 'j1', outcome: 'failure', ref: 'first' });
    const dup = await endJob({ ...A(c), jobId: 'j1', outcome: 'success', ref: 'second' });
    expect(dup).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'failure', received: 'success' } });
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ status: 'failure', ref: 'first' });
  });
});

describe('active, failed, uncertain and verified are distinguishable (V5-10 92)', () => {
  it('one plan rendering tells all four apart, and each maps to a different structured state', async () => {
    const c = await setup();
    await setPlan({ ...A(c), objective: 'ship', milestones: [{ id: 'M1', title: 't' }] });
    await setCandidate({ ...A(c), id: 'c1' });
    await startJob({ ...A(c), jobId: 'jActive', kind: 'build', candidate: 'c1', key: 'a' });
    await startJob({ ...A(c), jobId: 'jFailed', kind: 'tests', candidate: 'c1', key: 'f' });
    await endJob({ ...A(c), jobId: 'jFailed', outcome: 'failure', ref: 'exit 1' });
    await intendMutation({ ...A(c), id: 'mUnc', action: 'git push', target: 'origin' });
    await recordRelease({ ...A(c), version: '1.2.3', verifiedRef: 'post-publish ok' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs.find((j) => j.jobId === 'jActive').status).toBe('running');
    expect(st.jobs.find((j) => j.jobId === 'jFailed').status).toBe('failure');
    expect(st.mutations.find((m) => m.id === 'mUnc').status).toBe('unknown');
    expect(st.releases[0].verifiedRef).toBe('post-publish ok');
    const text = renderPlan(st, 4000);
    expect(text).toMatch(/job jActive build running/);
    expect(text).toMatch(/job jFailed tests failure/);
    expect(text).toMatch(/\(post-publish verified\)/);
    expect(text).toMatch(/reconcile mUnc \(git push\)/);
    expect(text).not.toMatch(/job jActive build failure|job jFailed tests running/);
  });
});
