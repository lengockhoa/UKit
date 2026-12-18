// V5-03 Auto Decision: verification and release decisions on the mission plan. Approval and STOP are separate
// guards, proof is reused only inside the candidate scope, dispositions stay distinct, blockers name an exact
// prerequisite and failed verification jobs follow a bounded recovery that another session can resume.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, setPlanBlocker, clearPlanBlocker, startJob, endJob, recordRelease,
  updateMilestone, readPlan, nextStep, publishDecision, explainMissing, guardCommand, reconcile, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const GATES = ['release-verify', 'review', 'release-grant'];
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c, now) => readPlan(c.projectRoot, c.missionId, now ? { now } : undefined);
async function shipPlan(session = 'w53') {
  const c = await setup(session);
  await setPlan({ ...P(c), objective: 'ship 4.0.0', milestones: [{ id: 'impl', title: 'implement' }, { id: 'publish', title: 'publish' }], releaseGates: GATES });
  await setCandidate({ ...P(c), id: 'cand-a', version: '4.0.0' });
  return c;
}
async function gatesMet(c, cand = 'cand-a') {
  await addEvidence({ ...P(c), kind: 'release-verify', ref: 'rv', candidate: cand });
  await addEvidence({ ...P(c), kind: 'review', ref: 'rev', candidate: cand });
}

describe('V5-03 approval and STOP are independent guards on the same operation', () => {
  // V5-03 #64
  it('a publish needs both the grant and no STOP, and each guard refuses on its own', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    const cmd = 'npm publish --access public';
    // no STOP, grant missing -> refused by the release gate only
    const noGrant = guardCommand(cmd, { st: st(c) });
    expect(noGrant).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    await grantRelease({ ...P(c), version: '4.0.0' });
    expect(guardCommand(cmd, { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
    // grant present, STOP stands -> refused by STOP although the grant is still recorded
    await feed(c, 'STOP', { ownerStop: true });
    const stopped = st(c);
    expect(guardCommand(cmd, { st: stopped })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect(stopped.evidence.some((e) => e.kind === 'release-grant' && e.ref === 'publish@4.0.0' && !e.stale)).toBe(true);
    expect(publishDecision(stopped, { version: '4.0.0' }).decision).toBe('stopped');
  });

  // V5-03 #64
  it('a git commit is gated by STOP alone, never by the release grant', async () => {
    const c = await shipPlan();
    expect(guardCommand('git commit -m wip', { st: st(c) })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('git commit -m wip', { st: st(c), stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect(guardCommand('ls -la', { st: st(c), stop: true })).toEqual({ allowed: true, kind: null });
  });
});

describe('V5-03 proof reuse follows the candidate scope', () => {
  // V5-03 #162 #366
  it('one proof serves repeated decisions on the same candidate but not on another candidate', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    await grantRelease({ ...P(c), version: '4.0.0' });
    // the same recorded proof answers the publish gate, the guard and a second read without new evidence
    expect(publishDecision(st(c), { version: '4.0.0' }).decision).toBe('eligible');
    expect(guardCommand('yarn publish', { st: st(c) }).allowed).toBe(true);
    expect(publishDecision(st(c), { version: '4.0.0', requiredEvidence: ['release-verify'] }).decision).toBe('eligible');
    expect(st(c).evidence.filter((e) => e.kind === 'release-verify')).toHaveLength(1);
    // another candidate is outside its scope: nothing is reused
    await setCandidate({ ...P(c), id: 'cand-b', version: '4.0.0' });
    expect(publishDecision(st(c), { version: '4.0.0' })).toEqual({ decision: 'not-eligible', missing: GATES });
    expect(explainMissing(st(c), { version: '4.0.0' })[0]).toMatch(/release-verify: bound to superseded candidate cand-a, current is cand-b/);
  });

  // V5-03 #366 #162
  it('a grant scoped to one version is not reused for another version of the same candidate', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    await grantRelease({ ...P(c), version: '4.0.0' });
    expect(publishDecision(st(c), { version: '4.0.0' }).decision).toBe('eligible');
    const other = publishDecision(st(c), { version: '4.0.1' });
    expect(other).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st(c), { version: '4.0.1' })).toEqual(['release-grant: granted for publish@4.0.0, not publish@4.0.1']);
  });
});

describe('V5-03 distinct dispositions and the real ready condition', () => {
  // V5-03 #367 #177
  it('release dispositions move through not-eligible, eligible, published-unverified and already-published', async () => {
    const c = await shipPlan();
    expect(publishDecision(st(c), { version: '4.0.0' })).toEqual({ decision: 'not-eligible', missing: GATES });
    await gatesMet(c);
    expect(publishDecision(st(c), { version: '4.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    await grantRelease({ ...P(c), version: '4.0.0' });
    expect(publishDecision(st(c), { version: '4.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    // the registry serving it is not the same as a verified release
    expect(publishDecision(st(c), { version: '4.0.0', registryVersion: '4.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    await recordRelease({ ...P(c), version: '4.0.0', candidate: 'cand-a' });
    expect(publishDecision(st(c), { version: '4.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...P(c), version: '4.0.0', candidate: 'cand-a', verifiedRef: 'post-publish:ok' });
    expect(publishDecision(st(c), { version: '4.0.0' })).toEqual({ decision: 'already-published', missing: [] });
  });

  // V5-03 #177
  it('without a candidate the ready condition is never met even when every gate kind exists', async () => {
    const c = await setup('w53-nocand');
    await setPlan({ ...P(c), objective: 'x', milestones: [{ id: 'm', title: 'm' }], releaseGates: ['review'] });
    await addEvidence({ ...P(c), kind: 'review', ref: 'r', candidate: 'loose' });
    const d = publishDecision(st(c), { version: '1.0.0' });
    expect(d.decision).toBe('not-eligible');
    expect(d.missing).toEqual(['candidate', 'review']);
  });

  // V5-03 #453 #367
  it('running, failed, timed-out, cancelled and verified job outcomes stay distinct in the task state', async () => {
    const c = await shipPlan();
    const t0 = 1_000_000;
    await startJob({ ...P(c), jobId: 'j-run', kind: 'verify', key: 'a', now: t0, deadlineMs: 60_000 });
    await startJob({ ...P(c), jobId: 'j-fail', kind: 'verify', key: 'b', now: t0, deadlineMs: 60_000 });
    await startJob({ ...P(c), jobId: 'j-late', kind: 'verify', key: 'c', now: t0, deadlineMs: 1000 });
    await startJob({ ...P(c), jobId: 'j-cancel', kind: 'verify', key: 'd', now: t0, deadlineMs: 60_000 });
    await startJob({ ...P(c), jobId: 'j-ok', kind: 'verify', key: 'e', now: t0, deadlineMs: 60_000 });
    await endJob({ ...P(c), jobId: 'j-fail', outcome: 'failure', ref: 'log:fail' });
    await endJob({ ...P(c), jobId: 'j-cancel', outcome: 'cancelled', reported: 'success' });
    await endJob({ ...P(c), jobId: 'j-ok', outcome: 'success', ref: 'log:ok' });
    const s = st(c, t0 + 5000);
    const by = Object.fromEntries(s.jobs.map((j) => [j.jobId, j.status]));
    expect(by).toEqual({ 'j-run': 'running', 'j-fail': 'failure', 'j-late': 'timeout', 'j-cancel': 'cancelled', 'j-ok': 'success' });
    expect(s.jobs.find((j) => j.jobId === 'j-late').derived).toBe('deadline-passed');
    expect(s.jobs.find((j) => j.jobId === 'j-cancel').reported).toBe('success');
  });

  // V5-03 #453 #367
  it('a blocked milestone is reported as blocked, not as waiting or complete', async () => {
    const c = await shipPlan();
    await updateMilestone({ ...P(c), id: 'impl', status: 'done' });
    await updateMilestone({ ...P(c), id: 'publish', status: 'blocked', note: 'registry down' });
    const s = st(c);
    expect(s.complete).toBe(false);
    expect(nextStep(s).kind).toBe('blocked');
    await updateMilestone({ ...P(c), id: 'publish', status: 'done' });
    expect(nextStep(st(c)).kind).toBe('complete');
  });
});

describe('V5-03 exact prerequisites and resume triggers', () => {
  // V5-03 #459 #497
  it('a global blocker names its cause and prerequisite and stops progress until cleared', async () => {
    const c = await shipPlan();
    await setPlanBlocker({ ...P(c), id: 'npm-auth', cause: 'npm token expired', prerequisite: 'owner refreshes the npm token' });
    const n = nextStep(st(c));
    expect(n.kind).toBe('blocked');
    expect(n.blockers).toEqual([expect.objectContaining({ id: 'npm-auth', cause: 'npm token expired', prerequisite: 'owner refreshes the npm token' })]);
    await clearPlanBlocker({ ...P(c), id: 'npm-auth' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'impl' });
  });

  // V5-03 #497 #459
  it('a blocker scoped to one milestone parks only that milestone and keeps independent work moving', async () => {
    const c = await shipPlan();
    await setPlanBlocker({ ...P(c), id: 'b1', cause: 'fixture missing', prerequisite: 'add fixture data', milestone: 'impl' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'publish' });
    await updateMilestone({ ...P(c), id: 'publish', status: 'done' });
    const n = nextStep(st(c));
    expect(n.kind).toBe('blocked');
    expect(n.blockers[0]).toMatchObject({ id: 'b1', prerequisite: 'add fixture data', milestone: 'impl' });
  });

  // V5-03 #459
  it('an unmet gate names exactly which proof is missing and why', async () => {
    const c = await shipPlan();
    await addEvidence({ ...P(c), kind: 'review', ref: 'rev', candidate: 'cand-a' });
    expect(explainMissing(st(c), { version: '4.0.0' })).toEqual(['release-verify: none recorded', 'release-grant: none recorded']);
  });
});

describe('V5-03 recovery of a failed verification decision', () => {
  // V5-03 #179
  it('a failed verification job is retried, then reassigned, then escalated', async () => {
    const c = await shipPlan();
    const run = async (id) => { await startJob({ ...P(c), jobId: id, kind: 'verify' }); await endJob({ ...P(c), jobId: id, outcome: 'failure' }); };
    await run('v1');
    expect(nextStep(st(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry', job: { jobId: 'v1', status: 'failure' } });
    await run('v2');
    expect(nextStep(st(c)).strategy).toBe('reassign');
    await run('v3');
    expect(nextStep(st(c)).strategy).toBe('escalate');
    await startJob({ ...P(c), jobId: 'v4', kind: 'verify' });
    await endJob({ ...P(c), jobId: 'v4', outcome: 'success' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'impl' });
  });

  // V5-03 #179
  it('a verification job past its deadline is reconciled with its host before any retry', async () => {
    const c = await shipPlan();
    await startJob({ ...P(c), jobId: 'v1', kind: 'verify', hostId: 'host-77', now: 1000, deadlineMs: 1000 });
    expect(nextStep(st(c, 1500)).kind).toBe('await-job');
    expect(nextStep(st(c, 5000))).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'v1', hostId: 'host-77', status: 'timeout' } });
    expect(await startJob({ ...P(c), jobId: 'v2', kind: 'verify', now: 5000 })).toEqual({ ok: false, reason: 'unreconciled-timeout' });
  });
});

describe('V5-03 another authorized session continues from durable state', () => {
  // V5-03 #176
  it('a cold reader rebuilds the same decision state and sees the orphaned job to reconcile', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    await grantRelease({ ...P(c), version: '4.0.0' });
    await startJob({ ...P(c), jobId: 'v1', kind: 'verify', hostId: 'h-1' });
    const before = st(c);
    fs.rmSync(_planFoldFile(c.projectRoot, c.missionId), { force: true });
    const cold = st(c);
    expect(cold.candidate.id).toBe('cand-a');
    expect(cold.evidence.map((e) => e.kind)).toEqual(before.evidence.map((e) => e.kind));
    expect(publishDecision(cold, { version: '4.0.0' }).decision).toBe('eligible');
    expect(nextStep(cold).kind).toBe('await-job');
    const r = reconcile(cold, { liveJobIds: [] });
    expect(r.mismatches).toEqual(['job v1 (verify) recorded running but not live in this host']);
    expect(reconcile(cold, { liveJobIds: ['h-1'] }).mismatches).toEqual([]);
  });
});
