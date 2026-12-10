// V5-04 / V5-12 / V5-13 wave 8: distinct task outcomes, candidate-scoped results that must be reconciled before use,
// missing observations kept visible with an exact prerequisite, intended vs observed effect counts, ready work while a
// job runs, effects held open until observed, and receipt/result/scope reconciliation before finalizing.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, confirmMutation, setPlanBlocker,
  readPlan, nextStep, reconcile, renderPlan, publishDecision, explainMissing, recordRelease,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { continuationEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
async function planned(milestones = [{ id: 'A', title: 'build' }, { id: 'B', title: 'verify' }], gates = ['test', 'review']) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones, releaseGates: gates });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
async function graphWithTask(c, text = 'implement the feature') {
  const r = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  return { g, rq, t, ac };
}
const check = (c) => closureCheck({ ...lib(c), sessionKey: c.sessionKey });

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
async function mismatch(kind) {
  const c = await planned();
  await startJob({ ...lib(c), jobId: `j-${kind}`, kind });
  const r = await endJob({ ...lib(c), jobId: `j-${kind}`, outcome: 'success', ref: 'ok', candidate: 'cand-0' });
  expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-0' } });
  const job = plan(c).jobs.find((j) => j.jobId === `j-${kind}`);
  expect(job.status).toBe('failure');
  expect(job.candidateMismatch).toEqual({ requested: 'cand-1', executed: 'cand-0' });
  const rec = reconcile(plan(c), { candidate: 'cand-0' });
  expect(rec.mismatches).toEqual(['candidate changed (cand-1 -> cand-0)']);
  expect(rec.actions[0]).toMatch(/become stale; rerun required verification\/review/);
}

// A missing authentic observation: the 'UNKNOWN' result is refused as evidence, the AC stays unverified and the plan
// blocker carries the exact prerequisite into the closure report and the next step.
async function missingObservation(area, prerequisite) {
  const c = await planned();
  const { g, ac } = await graphWithTask(c, `measure ${area}`);
  expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'UNKNOWN: no live run' })).toBe(false);
  expect(g.lastRejection).toBe('unavailable-evidence');
  expect(g.state.acs[ac.id].status).not.toBe('verified');
  await persistGraph(g, c);
  await setPlanBlocker({ ...lib(c), id: 'OBS', cause: `no authentic ${area} observation`, prerequisite });
  const cl = await check(c);
  expect(cl.verdict).toBe('not-closable');
  expect(cl.items).toContain(`plan blocker OBS: no authentic ${area} observation; resume when: ${prerequisite}`);
  expect(cl.items.some((i) => /no verified AC evidence/.test(i))).toBe(true);
  expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'OBS', prerequisite }] });
  return c;
}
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

describe('intended vs observed operation counts', () => {
  // V5-12 #257
  it('counts a second dispatch of the same task revision as a duplicate against the one intended dispatch', async () => {
    const c = await setup();
    await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId: 'd1', description: 'baseline', taskId: 'T1', taskRevision: 1 });
    await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'd1', status: 'completed' });
    expect(continuationEfficiency(lib(c)).duplicates.dispatches).toBe(0);
    await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId: 'd2', description: 'baseline again', taskId: 'T1', taskRevision: 1 });
    const eff = continuationEfficiency(lib(c));
    expect(eff.duplicates.dispatches).toBe(1);
    expect(eff.duplicates.items).toEqual([expect.objectContaining({ type: 'dispatch', key: 'T1@r1' })]);
  });
  // V5-12 #280
  it('refuses to replay a side effect already receipted, keeping one intent and one receipt for one intended effect', async () => {
    const c = await planned();
    await intendMutation({ ...lib(c), id: 'tag', action: 'git tag v1.0.0', target: 'refs/tags/v1.0.0' });
    await confirmMutation({ ...lib(c), id: 'tag', outcome: 'success', ref: 'v1.0.0' });
    expect(await intendMutation({ ...lib(c), id: 'tag', action: 'git tag v1.0.0', target: 'refs/tags/v1.0.0' })).toMatchObject({ ok: false, reason: 'already-done' });
    expect(await confirmMutation({ ...lib(c), id: 'tag', outcome: 'success', ref: 'v1.0.0' })).toMatchObject({ ok: true, duplicate: true });
    expect([count(c, 'mutation.intent'), count(c, 'mutation.receipt')]).toEqual([1, 1]);
  });
  // V5-12 #409
  it('records one release for one publish even when the same release record is replayed', async () => {
    const c = await planned();
    await recordRelease({ ...lib(c), version: '1.0.0', verifiedRef: 'post.json' });
    expect(await recordRelease({ ...lib(c), version: '1.0.0', verifiedRef: 'post.json' })).toMatchObject({ ok: true, duplicate: true });
    expect(count(c, 'release.record')).toBe(1);
    expect(plan(c).releases).toHaveLength(1);
    expect(await startJob({ ...lib(c), jobId: 'final-verify', kind: 'release-verify' })).toMatchObject({ ok: true });
    expect(await startJob({ ...lib(c), jobId: 'final-verify', kind: 'release-verify' })).toMatchObject({ ok: false, reason: 'duplicate-job-id' });
    expect(count(c, 'job.start')).toBe(1);
  });
});

describe('ready work while a slot is busy or frees', () => {
  // V5-04 #86
  it('admits the next ready dispatch once a slot frees, after denying it at the cap', async () => {
    const c = await setup();
    const s = (id) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId: id, description: id, background: true, cap: 1 });
    expect((await s('w1')).overCap).toBeUndefined();
    expect(await s('w2')).toMatchObject({ overCap: true, running: 1, cap: 1 });
    await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'w1', status: 'completed', force: true }); // the task notification ends the background agent
    const again = await s('w3');
    expect(again.overCap).toBeUndefined();
    expect(again.jobStarted).toBe(true);
    const { g, rq, t } = await graphWithTask(c);
    const t2 = g.addTask({ reqIds: [rq.id], title: 'after', paths: ['src/z'] });
    g.addEdge({ from: t2.id, to: t.id, type: 'DEPENDS_ON' });
    expect(g.readySet().map((x) => x.id)).toEqual([t.id]); // only the compatible (dependency-free) task is selected
  });
  // V5-04 #287
  it('offers an independent milestone as useful work while a job runs instead of only waiting', async () => {
    const c = await planned([{ id: 'A', title: 'docs' }, { id: 'B', title: 'release verify' }]);
    await startJob({ ...lib(c), jobId: 'jB', kind: 'release-verify', blocks: 'B' });
    const n = nextStep(plan(c));
    expect(n).toMatchObject({ kind: 'await-job', ready: { milestone: 'A', action: 'Start A: docs' } });
    expect(renderPlan(plan(c))).toMatch(/await jB \(host notification\), then validate result; meanwhile Start A: docs/);
  });
});

describe('a claimed effect stays open until the authoritative result is observed', () => {
  // V5-12 #269
  it('a release claimed without post-publish verification stays published-unverified until the verified ref lands', async () => {
    const c = await planned();
    await recordRelease({ ...lib(c), version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    expect(renderPlan(plan(c))).toMatch(/post-publish UNVERIFIED/);
    await recordRelease({ ...lib(c), version: '1.0.0', verifiedRef: 'post.json' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('already-published');
  });
  // V5-04 #292
  it('a task marked done without evidence stays unverified and its requirement incomplete', async () => {
    const c = await setup();
    const { g, rq, t, ac } = await graphWithTask(c);
    g.setTaskStatus(t.id, 'done_unverified');
    expect(g.isComplete()).toEqual({ complete: false, missing: [rq.id] });
    g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#x' });
    expect(g.isComplete()).toEqual({ complete: true, missing: [] });
  });
  // V5-04 #315
  it('a dispatched background assignment holds the closure open until its end is recorded', async () => {
    const c = await setup();
    await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId: 'lane-1', description: 'code lane', background: true, lane: 'code' });
    expect((await check(c)).items).toContain('open job lane-1');
    await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'lane-1', status: 'completed', force: true });
    expect((await check(c)).items).not.toContain('open job lane-1');
  });
  // V5-04 #338
  it('a worktree merge with an intent but no receipt is reconciled before any other step', async () => {
    const c = await planned();
    await intendMutation({ ...lib(c), id: 'merge-wt', action: 'merge worktree wt-1', target: 'refs/heads/main' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'merge-wt' }] });
    await confirmMutation({ ...lib(c), id: 'merge-wt', outcome: 'success', ref: 'abc123' });
    expect(nextStep(plan(c)).kind).toBe('milestone');
  });
});

// The receipt's executed scope is compared with the requested scope before the job is finalized as a success.
async function scopeCheck(kind, requested, executed) {
  const c = await planned();
  await startJob({ ...lib(c), jobId: 'j1', kind, scope: requested });
  const r = await endJob({ ...lib(c), jobId: 'j1', outcome: 'success', ref: 'receipt', scope: executed });
  expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested, executed } });
  const st = plan(c);
  expect(st.jobs[0].status).toBe('failure');
  expect(nextStep(st)).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
  await startJob({ ...lib(c), jobId: 'j2', kind, scope: requested });
  await endJob({ ...lib(c), jobId: 'j2', outcome: 'success', ref: 'receipt' });
  expect(plan(c).jobs[1]).toMatchObject({ status: 'success', executedScope: 'unknown' }); // no reported scope: not claimed as the requested one
}
describe('receipt, actual result and requested scope reconcile before finalizing', () => {
  // V5-04 #330
  it('worktree isolation: a merge receipt for another worktree is recorded as a failure', async () => {
    await scopeCheck('worktree-merge', 'wt-1', 'wt-2');
  });
  // V5-04 #353
  it('shared contracts: a receipt for a different contract revision is recorded as a failure', async () => {
    await scopeCheck('contract-update', 'api-v2', 'api-v1');
  });
  // V5-04 #376
  it('heavy-job budgeting: a heavy run that executed a narrower scope is recorded as a failure', async () => {
    await scopeCheck('build', 'full build', 'partial build');
  });
  // V5-04 #399
  it('sequential batching: an aggregate receipt covering fewer batches is recorded as a failure', async () => {
    await scopeCheck('test-suite', 'batches 1-6', 'batches 1-4');
  });
});

