// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: distinct task outcomes, candidate-scoped results that must be reconciled before use,
// missing observations kept visible with an exact prerequisite, intended vs observed effect counts, ready work while a
// job runs, effects held open until observed, and receipt/result/scope reconciliation before finalizing.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, startJob, intendMutation, confirmMutation, nextStep, reconcile, renderPlan, publishDecision, recordRelease, continuationEfficiency, dispatchStart, dispatchEnd, lib, plan, count, planned, graphWithTask, check, scopeCheck } from './w81PlanStatesHarness.js';

afterEach(cleanRoots);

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


