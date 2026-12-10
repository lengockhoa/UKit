import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, recordRelease, intendMutation, confirmMutation,
  grantRelease, setPlanBlocker, clearPlanBlocker, readPlan, nextStep, publishDecision, explainMissing,
  guardCommand, reconcile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const GATES = ['release-verify', 'review', 'release-grant'];
async function planned(ctx, milestones = [{ id: 'A', title: 'build' }, { id: 'B', title: 'review' }, { id: 'C', title: 'docs' }]) {
  expect((await setPlan({ ...ctx, objective: 'ship v5', milestones, releaseGates: GATES })).ok).toBe(true);
  await setCandidate({ ...ctx, id: 'cand-1', version: '5.0.0' });
}
async function allGates(ctx, version = '5.0.0') {
  await addEvidence({ ...ctx, kind: 'release-verify', ref: 'result.json' });
  await addEvidence({ ...ctx, kind: 'review', ref: 'receipt.json' });
  await grantRelease({ ...ctx, version });
}
const plan = (ctx, now) => readPlan(ctx.projectRoot, ctx.missionId, now === undefined ? {} : { now });

describe('task state keeps outcomes distinct', () => {
  // V5-11 #453
  // V5-13 #453
  it('active, failed, waiting, blocked and verified outcomes each fold to a different state and next step', async () => {
    const ctx = await setup();
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'j-run', kind: 'review', deadlineMs: 60_000 });
    let st = plan(ctx);
    expect(st.jobs.find((j) => j.jobId === 'j-run').status).toBe('running');
    expect(nextStep(st).kind).toBe('await-job');
    await endJob({ ...ctx, jobId: 'j-run', outcome: 'failure' });
    st = plan(ctx);
    expect(st.jobs.find((j) => j.jobId === 'j-run').status).toBe('failure');
    expect(nextStep(st).kind).toBe('recover-job');
    // deadline passed without an end: derived timeout, not success and not failure
    await startJob({ ...ctx, jobId: 'j-late', kind: 'verify', deadlineMs: 1000, now: 1000 });
    const late = plan(ctx, 10_000).jobs.find((j) => j.jobId === 'j-late');
    expect(late.status).toBe('timeout');
    expect(late.derived).toBe('deadline-passed');
    await setPlanBlocker({ ...ctx, id: 'b1', cause: 'npm token missing', prerequisite: 'owner logs in to npm' });
    expect(nextStep(plan(ctx)).kind).toBe('blocked');
    // published but not verified differs from verified
    await recordRelease({ ...ctx, version: '5.0.0' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...ctx, version: '5.0.0', verifiedRef: 'post-publish.json' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('already-published');
  });
});

describe('job identity and late terminal proof', () => {
  // V5-11 #103
  it('preserves job identity: a reused job id is refused and ending one job leaves the other running', async () => {
    const ctx = await setup();
    await planned(ctx);
    expect((await startJob({ ...ctx, jobId: 'j1', kind: 'review', key: 'a' })).ok).toBe(true);
    expect((await startJob({ ...ctx, jobId: 'j1', kind: 'verify' })).reason).toBe('duplicate-job-id');
    expect((await startJob({ ...ctx, jobId: 'j2', kind: 'review', key: 'b', hostId: 'host-77' })).ok).toBe(true);
    await endJob({ ...ctx, jobId: 'j1', outcome: 'success', ref: 'r1' });
    const st = plan(ctx);
    expect(st.jobs.find((j) => j.jobId === 'j1')).toMatchObject({ status: 'success', ref: 'r1', kind: 'review' });
    expect(st.jobs.find((j) => j.jobId === 'j2')).toMatchObject({ status: 'running', hostId: 'host-77' });
  });

  // V5-11 #106
  it('a late duplicate terminal result is not applied twice and a same-identity job is not started again while running', async () => {
    const ctx = await setup();
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'j1', kind: 'review' });
    expect((await startJob({ ...ctx, jobId: 'j1b', kind: 'review' })).reason).toBe('already-running');
    expect((await endJob({ ...ctx, jobId: 'j1', outcome: 'success', ref: 'first' })).duplicate).toBeUndefined();
    const replay = await endJob({ ...ctx, jobId: 'j1', outcome: 'success', ref: 'late' });
    expect(replay.duplicate).toBe(true);
    const conflict = await endJob({ ...ctx, jobId: 'j1', outcome: 'failure' });
    expect(conflict.conflict).toMatchObject({ recorded: 'success', received: 'failure' });
    const j = plan(ctx).jobs.filter((x) => x.jobId === 'j1');
    expect(j).toHaveLength(1);
    expect(j[0]).toMatchObject({ status: 'success', ref: 'first' });
  });

  // V5-11 #104
  it('reconciles recorded running activity against the live host after the candidate changes', async () => {
    const ctx = await setup();
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'j-gone', kind: 'review', hostId: 'pid-1' });
    await startJob({ ...ctx, jobId: 'j-live', kind: 'verify', hostId: 'pid-2' });
    const r = reconcile(plan(ctx), { candidate: 'cand-2', liveJobIds: ['pid-2'] });
    expect(r.mismatches.some((m) => /candidate changed/.test(m))).toBe(true);
    expect(r.mismatches.some((m) => /job j-gone .*not live/.test(m))).toBe(true);
    expect(r.mismatches.some((m) => /j-live/.test(m))).toBe(false);
    await setCandidate({ ...ctx, id: 'cand-2', version: '5.0.0' });
    expect(plan(ctx).jobs.every((j) => j.stale)).toBe(true);
  });
});

describe('uncertain operations are reconciled before repeating', () => {
  // V5-11 #452
  // V5-13 #452
  it('an intent without receipt blocks a repeat until confirmed against the destination, and a done effect is never replayed', async () => {
    const ctx = await setup();
    await planned(ctx);
    expect((await intendMutation({ ...ctx, id: 'tag-5.0.0', action: 'git tag v5.0.0', target: 'origin', head: 'aaaaaaaa1' })).ok).toBe(true);
    expect(nextStep(plan(ctx))).toMatchObject({ kind: 'reconcile-mutation' });
    expect((await intendMutation({ ...ctx, id: 'tag-5.0.0', action: 'git tag v5.0.0' })).reason).toBe('unreconciled-intent');
    const rc = reconcile(plan(ctx), { head: 'bbbbbbbb2' });
    expect(rc.mismatches[0]).toMatch(/HEAD moved/);
    expect(rc.actions[0]).toMatch(/never replay blindly/);
    expect((await confirmMutation({ ...ctx, id: 'tag-5.0.0', outcome: 'success', ref: 'git ls-remote' })).ok).toBe(true);
    expect((await intendMutation({ ...ctx, id: 'tag-5.0.0', action: 'git tag v5.0.0' })).reason).toBe('already-done');
    expect((await confirmMutation({ ...ctx, id: 'tag-5.0.0', outcome: 'absent' })).reason).toBe('already-success');
    expect((await confirmMutation({ ...ctx, id: 'never-intended', outcome: 'success' })).reason).toBe('unknown-mutation');
  });
});

describe('independent work and blockers', () => {
  // V5-11 #13
  // V5-11 #454
  // V5-13 #13
  // V5-13 #454
  it('while a reviewer job gates one milestone, an independent earlier milestone is offered as ready', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship', releaseGates: GATES, milestones: [{ id: 'A', title: 'docs' }, { id: 'B', title: 'review' }, { id: 'C', title: 'publish', after: ['B'] }] });
    await startJob({ ...ctx, jobId: 'rev', kind: 'review', blocks: 'B' });
    const ns = nextStep(plan(ctx));
    expect(ns.kind).toBe('await-job');
    expect(ns.ready).toEqual({ milestone: 'A', action: 'Start A: docs' });
    // a job that names no milestone blocks everything: no ready work offered
    const ctx2 = await setup('s2');
    await setPlan({ ...ctx2, objective: 'ship', milestones: [{ id: 'A', title: 'docs' }] });
    await startJob({ ...ctx2, jobId: 'rev', kind: 'review' });
    expect(nextStep(plan(ctx2)).ready).toBeUndefined();
  });

  // V5-11 #459
  // V5-11 #497
  // V5-13 #459
  // V5-13 #497
  it('a genuine blocker reports its exact cause and resume prerequisite, and clearing it resumes the plan', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setPlanBlocker({ ...ctx, id: 'npm-auth', cause: 'npm whoami fails: not logged in', prerequisite: 'owner runs npm login' });
    await setPlanBlocker({ ...ctx, id: 'b-only', cause: 'reviewer quota', prerequisite: 'quota reset', milestone: 'B' });
    const ns = nextStep(plan(ctx));
    expect(ns.kind).toBe('blocked');
    expect(ns.blockers).toEqual([expect.objectContaining({ id: 'npm-auth', cause: 'npm whoami fails: not logged in', prerequisite: 'owner runs npm login' })]);
    await clearPlanBlocker({ ...ctx, id: 'npm-auth' });
    const after = nextStep(plan(ctx));
    expect(after).toMatchObject({ kind: 'milestone', milestone: 'A' });
  });
});

describe('release authority is bound to the exact candidate and version', () => {
  // V5-11 #472
  // V5-13 #472
  it('publish is allowed only once every prerequisite is recorded on the current candidate', async () => {
    const ctx = await setup();
    await planned(ctx);
    let st = plan(ctx);
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'release-gate' });
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'result.json' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'receipt.json' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    await grantRelease({ ...ctx, version: '5.0.0' });
    st = plan(ctx);
    expect(publishDecision(st, { version: '5.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    expect(guardCommand('npm publish --access public', { st }).allowed).toBe(true);
  });

  // V5-11 #469
  // V5-13 #469
  it('an existing grant is reused while action and version match, and does not cover a different version', async () => {
    const ctx = await setup();
    await planned(ctx);
    await allGates(ctx);
    const st = plan(ctx);
    expect(publishDecision(st, { version: '5.0.0' }).decision).toBe('eligible');
    expect(publishDecision(st, { version: '5.0.0' }).decision).toBe('eligible');
    expect(publishDecision(st, { version: '5.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st, { version: '5.0.1' })).toEqual(['release-grant: granted for publish@5.0.0, not publish@5.0.1']);
  });

  // V5-11 #471
  // V5-13 #471
  it('a source change to a new candidate makes prior proof and grant stale and names what must be redone', async () => {
    const ctx = await setup();
    await planned(ctx);
    await allGates(ctx);
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...ctx, id: 'cand-2', version: '5.0.0' });
    const st = plan(ctx);
    expect(st.evidence.every((e) => e.stale)).toBe(true);
    expect(publishDecision(st, { version: '5.0.0' })).toEqual({ decision: 'not-eligible', missing: GATES });
    const why = explainMissing(st, { version: '5.0.0' });
    expect(why).toHaveLength(3);
    for (const line of why) expect(line).toMatch(/bound to superseded candidate cand-1, current is cand-2/);
  });
});
