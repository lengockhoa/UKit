// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: distinct task outcomes, candidate-scoped results that must be reconciled before use,
// missing observations kept visible with an exact prerequisite, intended vs observed effect counts, ready work while a
// job runs, effects held open until observed, and receipt/result/scope reconciliation before finalizing.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph, persistGraph, setCandidate, addEvidence, startJob, endJob, nextStep, reconcile, renderPlan, publishDecision, explainMissing, lib, plan, planned, graphWithTask, mismatch, missingObservation } from './w81PlanStatesHarness.js';

afterEach(cleanRoots);

describe('distinct outcomes in task state', () => {
  // V5-04 #453
  it('keeps active, failed, waiting, blocked and verified outcomes as distinct recorded states', async () => {
    const c = await planned();
    const { g, rq, t, ac } = await graphWithTask(c);
    const t2 = g.addTask({ reqIds: [rq.id], title: 'blocked part', paths: ['src/b'] });
    const t3 = g.addTask({ reqIds: [rq.id], title: 'active part', paths: ['src/c'] });
    expect(g.setTaskStatus(t.id, 'verified')).toBe(false); // verified is never settable by assertion
    g.setTaskStatus(t2.id, 'blocked'); g.setBlocker(t2.id, { code: 'needs-creds', reason: 'missing token' });
    g.setTaskStatus(t3.id, 'in_progress');
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#a' })).toBe(true);
    await persistGraph(g, c);
    const g2 = await loadGraph(c);
    expect([g2.state.tasks[t.id].status, g2.state.tasks[t2.id].status, g2.state.tasks[t3.id].status]).toEqual(['verified', 'blocked', 'in_progress']);
    expect(g2.readySet().map((x) => x.id)).not.toContain(t2.id);
    await startJob({ ...lib(c), jobId: 'j-wait', kind: 'test-suite' });
    expect(nextStep(plan(c)).kind).toBe('await-job'); // waiting
    await endJob({ ...lib(c), jobId: 'j-wait', outcome: 'failure', ref: 'exit 1' });
    const st = plan(c);
    expect(st.jobs.find((j) => j.jobId === 'j-wait').status).toBe('failure'); // failed, not waiting
    expect(nextStep(st)).toMatchObject({ kind: 'recover-job', job: { jobId: 'j-wait', status: 'failure' } });
  });
});


describe('result scope of an earlier candidate', () => {
  // V5-04 #448
  it('keeps a review run on an earlier worker candidate bound to that candidate after the candidate changes', async () => {
    const c = await planned();
    await addEvidence({ ...lib(c), kind: 'review', ref: 'review-1.md' });
    await addEvidence({ ...lib(c), kind: 'test', ref: 'vitest-1.json' });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' });
    const ev = plan(c).evidence;
    expect(ev.find((x) => x.ref === 'review-1.md')).toMatchObject({ candidate: 'cand-1', stale: true });
    expect(ev.find((x) => x.ref === 'vitest-1.json')).toMatchObject({ candidate: 'cand-1', stale: true });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toMatchObject({ decision: 'not-eligible', missing: ['test', 'review'] });
  });
  // V5-12 #207
  it('reassesses a speed assertion after a final candidate change instead of reusing it', async () => {
    const c = await planned(undefined, ['speed']);
    await addEvidence({ ...lib(c), kind: 'speed', ref: 'bench-before-after.json' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...lib(c), id: 'cand-final', version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toMatchObject({ decision: 'not-eligible', missing: ['speed'] });
    expect(explainMissing(plan(c), { version: '1.0.0' })).toEqual(['speed: bound to superseded candidate cand-1, current is cand-final']);
    await addEvidence({ ...lib(c), kind: 'speed', ref: 'bench-final.json' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
  });
});


// A result that ran on another candidate is recorded as a failure with both ids and the plan reports the candidate
// change as a mismatch to reconcile, so the result is never used as-is.
describe('mismatched candidate scope is reconciled before the result is used', () => {
  // V5-12 #77
  it('lifecycle-span result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('lifecycle-span');
  });
  // V5-12 #229
  it('bottleneck-profile result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('bottleneck-profile');
  });
  // V5-04 #168
  it('resource-pressure result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('resource-pressure');
  });
  // V5-04 #199
  it('test-suite runner result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('test-suite');
  });
  // V5-13 #77
  it('canonical-op result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('canonical-op');
  });
  // V5-13 #138
  it('regression-suite result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('regression-suite');
  });
  // V5-13 #199
  it('pack-install result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('pack-install');
  });
  // V5-13 #229
  it('consumer-proof result from another candidate is a failure with both ids and reconcile names the change', async () => {
    await mismatch('consumer-proof');
  });
});

describe('missing authentic observation stays visible with an exact prerequisite', () => {
  // V5-12 #250
  it('baseline identity: UNKNOWN result refused, closure names the exact prerequisite', async () => {
    await missingObservation('baseline identity', 'run the released comparator on the same host with the recorded config');
  });
  // V5-12 #273
  it('representative workflow: UNKNOWN result refused, closure names the exact prerequisite', async () => {
    await missingObservation('critical path', 'trace one ordinary task from command to integrated verification');
  });
  // V5-12 #296
  it('concurrency 1, 4 and 8: UNKNOWN result refused, closure names the exact prerequisite', async () => {
    await missingObservation('concurrency 1/4/8', 'a host that admits eight concurrent subagents');
  });
  // V5-04 #296
  it('work decomposition and readiness: UNKNOWN result refused, closure names the exact prerequisite', async () => {
    await missingObservation('readiness', 'a dependency graph with two independent ready tasks');
  });
  // V5-04 #319
  it('roles, lanes and assignment packets: UNKNOWN result refused, closure names the exact prerequisite', async () => {
    await missingObservation('lane assignment', 'a recorded dispatch with lane and tier set');
  });
  // V5-04 #459
  it('gives the exact next safe condition in the rendered next step when a prerequisite blocks final verification', async () => {
    const c = await missingObservation('final verification', 'npm registry reachable for post-publish verify');
    expect(renderPlan(plan(c))).toMatch(/- next \(blocked\): blocked: OBS needs npm registry reachable for post-publish verify/);
  });
});

