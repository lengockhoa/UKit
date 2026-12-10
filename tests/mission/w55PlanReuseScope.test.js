// V5-12 (faster verified completion): the mission plan reuses still-valid proof and authority, refuses duplicate work,
// keeps scope and candidate binding, and names the exact outstanding prerequisite. Deterministic behaviour only.
import fs from 'node:fs';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import {
  setPlan, updateMilestone, setCandidate, addEvidence, startJob, endJob, recordRelease, setNext,
  setPlanBlocker, clearPlanBlocker, intendMutation, confirmMutation, grantRelease,
  readPlan, nextStep, publishDecision, explainMissing, reconcile, guardCommand, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const MS = [
  { id: 'A', title: 'implement' },
  { id: 'B', title: 'verify', after: ['A'] },
];
async function planned(sessionKey = 's1') {
  const ctx = await setup(sessionKey);
  expect((await setPlan({ ...ctx, objective: 'ship 1.0.0', milestones: MS, releaseGates: ['release-verify', 'review', 'release-grant'] })).ok).toBe(true);
  await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
  return ctx;
}
const st = (ctx, opts) => readPlan(ctx.projectRoot, ctx.missionId, opts);
async function fullGates(ctx, candidate) {
  await addEvidence({ ...ctx, kind: 'release-verify', ref: 'verify.json', candidate });
  await addEvidence({ ...ctx, kind: 'review', ref: 'review.json', candidate });
  await grantRelease({ ...ctx, version: '1.0.0', candidate });
}

describe('V5-12 outcome distinctness and exact prerequisites', () => {
  // V5-12 #453
  it('active, failed, waiting, blocked and verified outcomes stay distinct in the task state', async () => {
    const ctx = await planned();
    const t0 = 2_000_000;
    await startJob({ ...ctx, jobId: 'j-active', kind: 'test', key: 'unit', blocks: 'B', deadlineMs: 60_000, now: t0 });
    expect(nextStep(st(ctx, { now: t0 + 1 })).kind).toBe('await-job'); // active
    await endJob({ ...ctx, jobId: 'j-active', outcome: 'failure', ref: 'out.log' });
    let s = st(ctx);
    expect(s.jobs[0].status).toBe('failure');
    expect(nextStep(s)).toMatchObject({ kind: 'recover-job', strategy: 'retry' }); // failed, not verified
    await startJob({ ...ctx, jobId: 'j-wait', kind: 'test', key: 'unit', deadlineMs: 1000, now: t0 });
    s = st(ctx, { now: t0 + 5000 });
    expect(s.jobs.find((j) => j.jobId === 'j-wait')).toMatchObject({ status: 'timeout', derived: 'deadline-passed' }); // waiting past deadline
    expect(nextStep(s).kind).toBe('reconcile-job');
    await endJob({ ...ctx, jobId: 'j-wait', outcome: 'success', ref: 'ok.log' });
    await setPlanBlocker({ ...ctx, id: 'b1', cause: 'registry unreachable', prerequisite: 'restore network to registry' });
    expect(nextStep(st(ctx)).kind).toBe('blocked'); // blocked
    await clearPlanBlocker({ ...ctx, id: 'b1' });
    await updateMilestone({ ...ctx, id: 'A', status: 'done' });
    await updateMilestone({ ...ctx, id: 'B', status: 'done' });
    s = st(ctx);
    expect(s.complete).toBe(true);
    expect(nextStep(s).kind).toBe('complete'); // verified
  });

  // V5-12 #459
  // V5-12 #78
  // V5-12 #139
  // V5-12 #230
  it('a genuine outstanding prerequisite is handed to the next caller with its exact cause and condition', async () => {
    const ctx = await planned();
    await setPlanBlocker({ ...ctx, id: 'npm-auth', cause: 'npm token expired', prerequisite: 'owner runs npm login' });
    const n = nextStep(st(ctx));
    expect(n.kind).toBe('blocked');
    expect(n.blockers).toEqual([expect.objectContaining({ id: 'npm-auth', cause: 'npm token expired', prerequisite: 'owner runs npm login' })]);
    await clearPlanBlocker({ ...ctx, id: 'npm-auth' });
    expect(nextStep(st(ctx))).toMatchObject({ kind: 'milestone', milestone: 'A' });
  });

  // V5-12 #250
  // V5-12 #273
  // V5-12 #269
  it('a missing authoritative observation is never recorded as a pass', async () => {
    const ctx = await planned();
    await startJob({ ...ctx, jobId: 'scoped', kind: 'test', scope: 'tests/a.test.js', deadlineMs: 60_000 });
    await endJob({ ...ctx, jobId: 'scoped', outcome: 'success', ref: 'r.json' }); // no executed scope reported
    expect(st(ctx).jobs[0].executedScope).toBe('unknown');
    const t0 = 3_000_000;
    await startJob({ ...ctx, jobId: 'silent', kind: 'review', deadlineMs: 1000, now: t0 });
    expect(st(ctx, { now: t0 + 2000 }).jobs.find((j) => j.jobId === 'silent').status).toBe('timeout'); // silence is not success
    await recordRelease({ ...ctx, version: '1.0.0' });
    expect(publishDecision(st(ctx), { version: '1.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
  });
});

describe('V5-12 reuse of valid proof and authority', () => {
  // V5-12 #469
  // V5-12 #166
  it('valid evidence and a matching grant are reused while action, version and candidate still match', async () => {
    const ctx = await planned();
    await fullGates(ctx);
    expect(publishDecision(st(ctx), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    // reused, not re-asked: a second read with no new evidence stays eligible
    expect(publishDecision(st(ctx), { version: '1.0.0' }).decision).toBe('eligible');
    // a grant for another version is not reused for this one
    expect(publishDecision(st(ctx), { version: '1.0.1' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st(ctx), { version: '1.0.1' })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.1']);
  });

  // V5-12 #215
  // V5-12 #233
  // V5-12 #50
  it('decisions bound to a candidate stop counting once the candidate changes between decision and execution', async () => {
    const ctx = await planned();
    await fullGates(ctx);
    await setCandidate({ ...ctx, id: 'cand-2', version: '1.0.0' });
    const s = st(ctx);
    expect(s.evidence.every((e) => e.stale)).toBe(true);
    expect(publishDecision(s, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review', 'release-grant'] });
    expect(explainMissing(s, { version: '1.0.0' })[0]).toMatch(/^release-verify: bound to superseded candidate cand-1, current is cand-2$/);
  });

  // V5-12 #448
  it('a result produced on an earlier worker candidate keeps that candidate as its scope', async () => {
    const ctx = await planned();
    await addEvidence({ ...ctx, kind: 'test', ref: 'early.json' });
    await startJob({ ...ctx, jobId: 'rev-early', kind: 'review', deadlineMs: 60_000 });
    await setCandidate({ ...ctx, id: 'cand-2' });
    await addEvidence({ ...ctx, kind: 'test', ref: 'late.json' });
    const s = st(ctx);
    expect(s.evidence.map((e) => [e.ref, e.candidate, e.stale])).toEqual([['early.json', 'cand-1', true], ['late.json', 'cand-2', false]]);
    expect(s.jobs[0]).toMatchObject({ jobId: 'rev-early', candidate: 'cand-1', stale: true });
    expect(nextStep(s).kind).not.toBe('await-job'); // a job for the old candidate does not hold up the new one
  });

  // V5-12 #168
  // V5-12 #229
  // V5-12 #138
  it('a mismatched candidate or live-job identity is reported as a reconcile condition before use', async () => {
    const ctx = await planned();
    await startJob({ ...ctx, jobId: 'bg-1', kind: 'review', hostId: 'host-42', deadlineMs: 60_000 });
    const r = reconcile(st(ctx), { candidate: 'cand-9', liveJobIds: [] });
    expect(r.mismatches).toEqual(['candidate changed (cand-1 -> cand-9)', 'job bg-1 (review) recorded running but not live in this host']);
    expect(r.actions[0]).toMatch(/rerun required verification\/review/);
    expect(reconcile(st(ctx), { candidate: 'cand-1', liveJobIds: ['host-42'] }).mismatches).toEqual([]);
  });
});

describe('V5-12 duplicate and repeated work', () => {
  // V5-12 #163
  // V5-12 #265
  // V5-12 #284
  it('a repeated job start, a replayed result and a conflicting replay add no new work', async () => {
    const ctx = await planned();
    expect((await startJob({ ...ctx, jobId: 'rv-1', kind: 'review', deadlineMs: 60_000 })).ok).toBe(true);
    expect((await startJob({ ...ctx, jobId: 'rv-2', kind: 'review' })).reason).toBe('already-running');
    expect((await startJob({ ...ctx, jobId: 'rv-1', kind: 'review' })).reason).toBe('duplicate-job-id');
    await endJob({ ...ctx, jobId: 'rv-1', outcome: 'success', ref: 'a.json' });
    expect(await endJob({ ...ctx, jobId: 'rv-1', outcome: 'success', ref: 'a.json' })).toEqual({ ok: true, duplicate: true });
    const c = await endJob({ ...ctx, jobId: 'rv-1', outcome: 'failure', ref: 'b.json' });
    expect(c.conflict).toEqual({ recorded: 'success', received: 'failure', ref: 'b.json' });
    const s = st(ctx);
    expect(s.jobs).toHaveLength(1);
    expect(s.jobs[0].status).toBe('success'); // conflict kept as provenance, never applied
    expect(s.jobs[0].conflicts).toHaveLength(1);
  });

  // V5-12 #257
  // V5-12 #280
  // V5-12 #409
  it('intended and observed side effects are compared: an unreceipted intent is reconciled, a done one never replayed', async () => {
    const ctx = await planned();
    await intendMutation({ ...ctx, id: 'pub-1', action: 'npm publish 1.0.0', target: 'registry', head: 'aaaaaaaa' });
    expect(nextStep(st(ctx))).toMatchObject({ kind: 'reconcile-mutation' });
    expect((await intendMutation({ ...ctx, id: 'pub-1', action: 'npm publish 1.0.0' })).reason).toBe('unreconciled-intent');
    expect(reconcile(st(ctx), { head: 'bbbbbbbb' }).mismatches[0]).toMatch(/HEAD moved since the intent .*it probably happened/);
    await confirmMutation({ ...ctx, id: 'pub-1', outcome: 'success', ref: 'npm view' });
    expect((await intendMutation({ ...ctx, id: 'pub-1', action: 'npm publish 1.0.0' })).reason).toBe('already-done');
    expect(await confirmMutation({ ...ctx, id: 'pub-1', outcome: 'success' })).toEqual({ ok: true, duplicate: true });
    expect(st(ctx).mutations).toHaveLength(1);
  });

  // V5-12 #8
  it('the canonical job identity is kept across retry and recovery: attempts count against the same key and candidate', async () => {
    const ctx = await planned();
    const a1 = await startJob({ ...ctx, jobId: 'rev-a1', kind: 'review', key: 'goal-1', owner: 'reviewer', deadlineMs: 60_000 });
    expect(a1.attempt).toBe(1);
    await endJob({ ...ctx, jobId: 'rev-a1', outcome: 'failure' });
    const a2 = await startJob({ ...ctx, jobId: 'rev-a2', kind: 'review', key: 'goal-1', deadlineMs: 60_000 });
    expect(a2.attempt).toBe(2);
    await endJob({ ...ctx, jobId: 'rev-a2', outcome: 'failure' });
    expect(nextStep(st(ctx))).toMatchObject({ kind: 'recover-job', job: { key: 'goal-1' }, strategy: 'reassign' });
    // another goal key is a separate identity and starts at attempt 1
    expect((await startJob({ ...ctx, jobId: 'rev-b1', kind: 'review', key: 'goal-2', deadlineMs: 60_000 })).attempt).toBe(1);
    const s = st(ctx);
    expect(s.jobs.filter((j) => j.key === 'goal-1').map((j) => j.candidate)).toEqual(['cand-1', 'cand-1']);
    expect(s.jobs[0].owner).toBe('reviewer');
  });
});

describe('V5-12 scope, authority and resume', () => {
  // V5-12 #98
  // V5-12 #425
  // V5-12 #159
  it('a success that ran a different scope than requested is recorded as a failure with both scopes', async () => {
    const ctx = await planned();
    await startJob({ ...ctx, jobId: 't1', kind: 'test', scope: 'tests/a.test.js', deadlineMs: 60_000 });
    const r = await endJob({ ...ctx, jobId: 't1', outcome: 'success', scope: 'tests/b.test.js' });
    expect(r.outcome).toBe('failure');
    expect(st(ctx).jobs[0]).toMatchObject({ status: 'failure', scopeMismatch: { requested: 'tests/a.test.js', executed: 'tests/b.test.js' } });
    await startJob({ ...ctx, jobId: 't2', kind: 'test', key: 'k2', scope: 'tests/a.test.js', deadlineMs: 60_000 });
    await endJob({ ...ctx, jobId: 't2', outcome: 'success', scope: 'tests/a.test.js' });
    expect(st(ctx).jobs[1]).toMatchObject({ status: 'success', executedScope: 'tests/a.test.js' });
  });

  // V5-12 #165
  // V5-12 #367
  // V5-12 #204
  it('authority and review checks stay effective: publish is refused until gates are met and an owner STOP refuses side effects', async () => {
    const ctx = await planned();
    const g = guardCommand('npm publish --access public', { st: st(ctx) });
    expect(g).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-verify', 'review', 'release-grant'] });
    await fullGates(ctx);
    expect(guardCommand('npm publish --access public', { st: st(ctx) }).allowed).toBe(true);
    await feed(ctx, 'STOP', { ownerStop: true });
    expect(guardCommand('git commit -m x', { st: st(ctx) })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect((await startJob({ ...ctx, jobId: 'late', kind: 'test' })).reason).toBe('owner-stop');
    expect(publishDecision(st(ctx), { version: '1.0.0' }).decision).toBe('stopped');
  });

  // V5-12 #366
  // V5-12 #14
  it('while a job gates one milestone, an independent milestone is offered as eligible progress', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'o', milestones: [{ id: 'A', title: 'docs' }, { id: 'B', title: 'build' }, { id: 'C', title: 'publish', after: ['B'] }] });
    await startJob({ ...ctx, jobId: 'b-job', kind: 'build', blocks: 'B', deadlineMs: 60_000 });
    let n = nextStep(st(ctx));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toEqual({ milestone: 'A', action: 'Start A: docs' });
    await updateMilestone({ ...ctx, id: 'A', status: 'done' });
    n = nextStep(st(ctx));
    expect(n.ready).toBeUndefined(); // C depends on B, so nothing independent remains
  });

  // V5-12 #252
  // V5-12 #275
  it('after resume from disk (cache removed) the same state, evidence binding and next step are restored', async () => {
    const ctx = await planned();
    await addEvidence({ ...ctx, kind: 'review', ref: 'rv.json' });
    await setNext({ ...ctx, action: 'run release verify' });
    const before = st(ctx);
    fs.rmSync(_planFoldFile(ctx.projectRoot, ctx.missionId), { force: true });
    const after = st(ctx);
    expect(after.candidate.id).toBe('cand-1');
    expect(after.evidence.map((e) => [e.kind, e.candidate, e.stale])).toEqual(before.evidence.map((e) => [e.kind, e.candidate, e.stale]));
    expect(nextStep(after)).toEqual({ kind: 'action', action: 'run release verify' });
  });

  // V5-12 #212
  it('evidence keeps the producing session so prior controller results stay attributable', async () => {
    const ctx = await planned('ctl-A');
    await addEvidence({ ...ctx, kind: 'test', ref: 'a.json' });
    await addEvidence({ ...ctx, sessionKey: 'ctl-B', kind: 'test', ref: 'b.json' });
    const s = st(ctx);
    expect(s.evidence.map((e) => [e.ref, e.by?.session])).toEqual([['a.json', 'ctl-A'], ['b.json', 'ctl-B']]);
  });
});
