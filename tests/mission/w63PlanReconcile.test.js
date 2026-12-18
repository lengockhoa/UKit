// V5-08 wave 6: reconcile before effect, no repeated effect, one end result, candidate invalidation, exact blockers.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, confirmMutation, setNext, setPlanBlocker,
  readPlan, nextStep, reconcile, renderPlan, publishDecision, recordRelease, grantRelease,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
async function planned(cand = 'cand-1') {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'release' }], releaseGates: ['release-verify', 'review', 'release-grant'] });
  await setCandidate({ ...lib(c), id: cand, version: '1.0.0' });
  return c;
}
const gates = async (c, cand) => {
  await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv.json', candidate: cand });
  await addEvidence({ ...lib(c), kind: 'review', ref: 'rev.json', candidate: cand });
  await grantRelease({ ...lib(c), version: '1.0.0', candidate: cand, by: 'owner' });
};
import { setup } from './_wp3-helpers.js';

describe('inspect state before an effect and never repeat one', () => {
  // V5-08 #27
  it('an intent without a receipt is reconciled against the target before any other next step, even with a next action set', async () => {
    const c = await planned();
    await setNext({ ...lib(c), action: 'Publish the package' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'action' });
    await intendMutation({ ...lib(c), id: 'm1', action: 'git tag v1.0.0', target: 'refs/tags/v1.0.0', head: 'aaaa1111' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'm1', target: 'refs/tags/v1.0.0' }] });
    const rec = reconcile(plan(c), { head: 'bbbb2222' });
    expect(rec.mismatches.join()).toMatch(/mutation m1 .*no receipt; HEAD moved since the intent \(aaaa1111 -> bbbb2222\): it probably happened/);
    expect(rec.actions.join()).toMatch(/never replay blindly/);
  });

  // V5-08 #489
  it('the same intent is not repeated once it succeeded or while its outcome is unknown', async () => {
    const c = await planned();
    expect((await intendMutation({ ...lib(c), id: 'push1', action: 'git push' })).ok).toBe(true);
    expect(await intendMutation({ ...lib(c), id: 'push1', action: 'git push' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect((await confirmMutation({ ...lib(c), id: 'push1', outcome: 'success', ref: 'sha1' })).ok).toBe(true);
    expect(await intendMutation({ ...lib(c), id: 'push1', action: 'git push' })).toEqual({ ok: false, reason: 'already-done' });
    expect(count(c, 'mutation.intent')).toBe(1);
    // a replayed job start of a running job is refused too, so no second process is launched
    expect((await startJob({ ...lib(c), jobId: 'j1', kind: 'verify' })).ok).toBe(true);
    expect((await startJob({ ...lib(c), jobId: 'j2', kind: 'verify' })).reason).toBe('already-running');
    expect(count(c, 'job.start')).toBe(1);
  });
});

describe('one end result per original job', () => {
  // V5-08 #488 #261
  it('a second, conflicting result for the same job is kept as provenance and never replaces the first', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'j1', kind: 'verify', hostId: 'host-1' });
    expect((await endJob({ ...lib(c), jobId: 'j1', outcome: 'success', ref: 'run-1' })).ok).toBe(true);
    const again = await endJob({ ...lib(c), jobId: 'j1', outcome: 'failure', ref: 'late' });
    expect(again).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'success', received: 'failure' } });
    expect(count(c, 'job.end')).toBe(1);
    expect(count(c, 'job.conflict')).toBe(1);
    expect(plan(c).jobs.find((j) => j.jobId === 'j1')).toMatchObject({ status: 'success', hostId: 'host-1' });
    expect(await endJob({ ...lib(c), jobId: 'j1', outcome: 'success', ref: 'run-1' })).toEqual({ ok: true, duplicate: true });
    expect(count(c, 'job.end')).toBe(1);
  });

  // V5-08 #491
  it('when the controller lease expires only one of two racing sessions becomes the resumer that may schedule effects', async () => {
    const c = await planned();
    const t0 = Date.now();
    await acquireController({ ...lib(c), sessionKey: 'old', ttlMs: 10, now: t0 - 60_000 });
    const [a, b] = await Promise.all([
      acquireController({ ...lib(c), sessionKey: 'A', ttlMs: 60_000, now: t0 }),
      acquireController({ ...lib(c), sessionKey: 'B', ttlMs: 60_000, now: t0 }),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const [winner, loser] = a.ok ? ['A', 'B'] : ['B', 'A'];
    expect((a.ok ? a : b).generation).toBe(2);
    expect((await startJob({ ...lib(c), jobId: 'jl', kind: 'verify', sessionKey: loser })).controllerHeld).toBe(true);
    expect((await startJob({ ...lib(c), jobId: 'jw', kind: 'verify', sessionKey: winner })).ok).toBe(true);
    expect(plan(c).jobs.map((j) => j.jobId)).toEqual(['jw']);
  });
});

describe('what invalidates an earlier result', () => {
  // V5-08 #76 #268
  it('a candidate change makes the job and its evidence stale and a result from another candidate is never a success', async () => {
    const c = await planned('cand-1');
    await startJob({ ...lib(c), jobId: 'j1', kind: 'verify' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv-1', candidate: 'cand-1' });
    expect(plan(c).jobs[0].stale).toBe(false);
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    expect(plan(c).jobs[0].stale).toBe(true);
    expect(plan(c).evidence[0].stale).toBe(true);
    expect(reconcile(plan(c), { candidate: 'cand-3' }).mismatches.join()).toMatch(/candidate changed \(cand-2 -> cand-3\)/);
    await startJob({ ...lib(c), jobId: 'j2', kind: 'test', candidate: 'cand-2' });
    const r = await endJob({ ...lib(c), jobId: 'j2', outcome: 'success', ref: 'x', candidate: 'cand-1' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-2', executed: 'cand-1' } });
  });

  // V5-08 #147
  it('after a candidate change the final gates are missing again and publish is eligible only after they are re-run', async () => {
    const c = await planned('cand-1');
    await gates(c, 'cand-1');
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review', 'release-grant'] });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv-2', candidate: 'cand-2' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing).toEqual(['review', 'release-grant']);
    await addEvidence({ ...lib(c), kind: 'review', ref: 'rev-2', candidate: 'cand-2' });
    await grantRelease({ ...lib(c), version: '1.0.0', candidate: 'cand-2', by: 'owner' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
  });

  // V5-08 #225
  it('the candidate proof recorded before the release stays attached to the release record', async () => {
    const c = await planned('cand-1');
    await gates(c, 'cand-1');
    await recordRelease({ ...lib(c), version: '1.0.0', gitHead: 'abc123', integrity: 'sha512-xyz' });
    expect(plan(c).releases[0]).toMatchObject({ version: '1.0.0', candidate: 'cand-1', gitHead: 'abc123' });
    expect(plan(c).evidence.filter((x) => !x.stale).map((x) => x.kind).sort()).toEqual(['release-grant', 'release-verify', 'review']);
  });

  // V5-08 #301 #490
  it('a result keeps its producing session and generation and its candidate even after it becomes stale', async () => {
    const c = await planned('cand-1');
    await acquireController({ ...lib(c), sessionKey: 'sA' });
    await addEvidence({ ...lib(c), sessionKey: 'sA', kind: 'review', ref: 'rev-A', candidate: 'cand-1' });
    await setCandidate({ ...lib(c), id: 'cand-2' });
    expect(plan(c).evidence[0]).toMatchObject({ ref: 'rev-A', candidate: 'cand-1', stale: true, by: { session: 'sA', generation: 1 } });
  });
});

describe('a missing observation stays visible with its prerequisite', () => {
  // V5-08 #250 #497
  it('a blocker names its cause and exact prerequisite in next step and in the plan text, and no pass is recorded', async () => {
    const c = await planned();
    await setPlanBlocker({ ...lib(c), id: 'b1', cause: 'host not reachable', prerequisite: 'start the omp host and rerun ukit mission job status' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'b1', prerequisite: 'start the omp host and rerun ukit mission job status' }] });
    expect(renderPlan(plan(c))).toContain('blocked: b1 needs start the omp host and rerun ukit mission job status');
    expect(plan(c).evidence).toEqual([]);
    expect(plan(c).complete).toBe(false);
  });

  // V5-08 #319
  it('a receipt recorded as unknown or unavailable is refused and leaves the requirement unverified', async () => {
    const c = await setup();
    const g = await loadGraph(c);
    const p = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add the export button to the report page.' });
    const rq = g.addRequirement({ promptId: p.prompt.promptId, text: 'Add the export button' });
    const t = g.addTask({ reqIds: [rq.id], title: 'impl' });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    for (const ref of ['UNKNOWN', 'unavailable: host offline']) {
      expect(g.recordEvidence(ac.id, { kind: 'receipt', ref })).toBe(false);
      expect(g.lastRejection).toBe('unavailable-evidence');
    }
    await persistGraph(g, c);
    const after = await loadGraph(c);
    expect(after.state.acs[ac.id].status).not.toBe('verified');
    expect(after.isComplete().missing).toContain(rq.id);
  });
});
