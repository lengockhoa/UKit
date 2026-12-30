import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, recordRelease, recordDecision, grantRelease, setNext,
  setPlanBlocker, readPlan, nextStep, publishDecision, explainMissing, guardCommand, reconcile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

// Release-candidate task state: who produced each result, which candidate it is bound to, what the next caller
// receives, and what changes when the candidate moves between a decision and its execution.
afterEach(cleanRoots);

const GATES = ['release-verify', 'review', 'release-grant'];
const plan = (ctx, now) => readPlan(ctx.projectRoot, ctx.missionId, now === undefined ? {} : { now });
async function planned(ctx, cand = 'cand-1') {
  expect((await setPlan({ ...ctx, objective: 'ship v5', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'release' }], releaseGates: GATES })).ok).toBe(true);
  expect((await setCandidate({ ...ctx, id: cand, version: '5.0.0' })).ok).toBe(true);
}
async function allGates(ctx, cand) {
  await addEvidence({ ...ctx, kind: 'release-verify', ref: 'result.json', candidate: cand });
  await addEvidence({ ...ctx, kind: 'review', ref: 'receipt.json', candidate: cand });
  await grantRelease({ ...ctx, version: '5.0.0', candidate: cand, by: 'owner' });
}
const bare = (ctx) => ({ projectRoot: ctx.projectRoot, missionId: ctx.missionId });

describe('work stays attributable to its controller and operation', () => {
  // V5-11 #151
  // V5-11 #60
  it('evidence written under a controller lease keeps the session and generation that produced it across a takeover', async () => {
    const ctx = await setup('sA');
    await planned(ctx);
    const t0 = Date.now();
    const a = await acquireController({ ...bare(ctx), sessionKey: 'sA', ttlMs: 1000, now: t0 });
    expect(a.generation).toBe(1);
    await addEvidence({ ...bare(ctx), sessionKey: 'sA', kind: 'release-verify', ref: 'verify-A', candidate: 'cand-1' });
    const b = await acquireController({ ...bare(ctx), sessionKey: 'sB', ttlMs: 60_000, now: t0 + 5000 });
    expect(b).toMatchObject({ ok: true, generation: 2, tookOver: true });
    await addEvidence({ ...bare(ctx), sessionKey: 'sB', kind: 'review', ref: 'review-B', candidate: 'cand-1' });
    const ev = plan(ctx).evidence;
    expect(ev.find((x) => x.ref === 'verify-A').by).toEqual({ session: 'sA', generation: 1 });
    expect(ev.find((x) => x.ref === 'review-B').by).toEqual({ session: 'sB', generation: 2 });
  });

  // V5-11 #151
  it('a superseded controller can no longer add work to the candidate once another session holds the lease', async () => {
    const ctx = await setup('sA');
    await planned(ctx);
    await acquireController({ ...bare(ctx), sessionKey: 'sB', ttlMs: 60_000 });
    const r = await addEvidence({ ...bare(ctx), sessionKey: 'sA', kind: 'review', ref: 'late-A', candidate: 'cand-1' });
    expect(r).toMatchObject({ ok: false, reason: 'controller-held' });
    expect(plan(ctx).evidence.some((x) => x.ref === 'late-A')).toBe(false);
  });

  // V5-11 #100
  // V5-11 #130
  it('evidence and jobs keep distinct source, host and artifact references instead of merging them by kind', async () => {
    const ctx = await setup();
    await planned(ctx);
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'packed:ukit-5.0.0.tgz', summary: 'packed artifact', candidate: 'cand-1' });
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'source:git-abc123', summary: 'source tree', candidate: 'cand-1' });
    await startJob({ ...ctx, jobId: 'j-mac', kind: 'consumer', key: 'darwin', hostId: 'pid:111', candidate: 'cand-1' });
    await startJob({ ...ctx, jobId: 'j-lin', kind: 'consumer', key: 'linux', hostId: 'pid:222', candidate: 'cand-1' });
    const st = plan(ctx);
    expect(st.evidence.filter((x) => x.kind === 'release-verify').map((x) => x.ref)).toEqual(['packed:ukit-5.0.0.tgz', 'source:git-abc123']);
    expect(st.jobs.map((j) => [j.jobId, j.key, j.hostId])).toEqual([['j-mac', 'darwin', 'pid:111'], ['j-lin', 'linux', 'pid:222']]);
  });
});

describe('decisions and results are bound to the candidate they were made on', () => {
  // V5-11 #93
  it('a release grant made on one candidate no longer authorizes publish after the candidate changes, and the reason names the old candidate', async () => {
    const ctx = await setup();
    await planned(ctx);
    await allGates(ctx, 'cand-1');
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...ctx, id: 'cand-2', version: '5.0.0' });
    const st = plan(ctx);
    expect(publishDecision(st, { version: '5.0.0' })).toEqual({ decision: 'not-eligible', missing: GATES });
    expect(explainMissing(st, { version: '5.0.0' })).toContain('release-grant: bound to superseded candidate cand-1, current is cand-2');
  });

  // V5-11 #93
  it('a grant for another version on the same candidate does not authorize this version', async () => {
    const ctx = await setup();
    await planned(ctx);
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'r', candidate: 'cand-1' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'v', candidate: 'cand-1' });
    await grantRelease({ ...ctx, version: '4.9.9', candidate: 'cand-1' });
    const st = plan(ctx);
    expect(publishDecision(st, { version: '5.0.0' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st, { version: '5.0.0' })).toEqual(['release-grant: granted for publish@4.9.9, not publish@5.0.0']);
  });

  // V5-11 #448
  // V5-13 #448
  it('a review run on an earlier worker candidate keeps that candidate as its scope and is marked stale, not dropped or relabelled', async () => {
    const ctx = await setup();
    await planned(ctx, 'worker-cand-1');
    await addEvidence({ ...ctx, kind: 'review', ref: 'review-on-w1', ok: true });
    await setCandidate({ ...ctx, id: 'integrated-cand-2', version: '5.0.0' });
    const r = plan(ctx).evidence.find((x) => x.ref === 'review-on-w1');
    expect(r).toMatchObject({ candidate: 'worker-cand-1', stale: true });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).missing).toContain('review');
  });

  // V5-11 #462
  // V5-13 #462
  it('a plan revision during integration carries the current candidate, its proof and the old candidate history forward', async () => {
    const ctx = await setup();
    await planned(ctx, 'cand-1');
    await setCandidate({ ...ctx, id: 'cand-2', version: '5.0.0' });
    await allGates(ctx, 'cand-2');
    await setPlan({ ...ctx, objective: 'ship v5 with integrated worker results', milestones: [{ id: 'A', title: 'build' }, { id: 'C', title: 'integrate' }, { id: 'B', title: 'release' }], releaseGates: GATES });
    const st = plan(ctx);
    expect(st.revision).toBe(2);
    expect(st.candidate.id).toBe('cand-2');
    expect(st.candidates.map((c) => c.id)).toEqual(['cand-1']);
    expect(publishDecision(st, { version: '5.0.0' }).decision).toBe('eligible');
  });

  // V5-11 #462
  it('a release recorded without an explicit candidate is bound to the current candidate', async () => {
    const ctx = await setup();
    await planned(ctx, 'cand-7');
    await recordRelease({ ...ctx, version: '5.0.0', gitHead: 'abc', integrity: 'sha512-x' });
    expect(plan(ctx).releases[0]).toMatchObject({ version: '5.0.0', candidate: 'cand-7', gitHead: 'abc', integrity: 'sha512-x' });
  });
});

describe('ready condition, change between decision and execution, and recovery', () => {
  // V5-11 #116
  // V5-11 #238
  it('publish is ready only with every gate on the current candidate, no STOP and no prior release of the version', async () => {
    const ctx = await setup();
    await planned(ctx);
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'r', candidate: 'cand-1' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'v', ok: false, candidate: 'cand-1' });
    await grantRelease({ ...ctx, version: '5.0.0', candidate: 'cand-1' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' })).toEqual({ decision: 'not-eligible', missing: ['review'] });
    await addEvidence({ ...ctx, kind: 'review', ref: 'v2', candidate: 'cand-1' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('eligible');
    expect(publishDecision(plan(ctx), { version: '5.0.0', registryVersion: '5.0.0' }).decision).toBe('published-unverified');
    await feed(ctx, 'STOP', { ownerStop: true });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('stopped');
  });

  // V5-11 #111
  // V5-11 #50
  // V5-13 #233
  it('a candidate change after an eligible decision refuses the publish command and reconcile names the change', async () => {
    const ctx = await setup();
    await planned(ctx);
    await allGates(ctx, 'cand-1');
    expect(guardCommand('npm publish', { st: plan(ctx) }).allowed).toBe(true);
    const drift = reconcile(plan(ctx), { candidate: 'cand-2' });
    expect(drift.mismatches[0]).toBe('candidate changed (cand-1 -> cand-2)');
    await setCandidate({ ...ctx, id: 'cand-2', version: '5.0.0' });
    expect(guardCommand('npm publish', { st: plan(ctx) })).toMatchObject({ allowed: false, reason: 'release-gate', decision: 'not-eligible' });
  });

  // V5-11 #240
  it('a publish that reached the registry without post-publish verification is recovered by verification, never by republishing', async () => {
    const ctx = await setup();
    await planned(ctx);
    const st = plan(ctx);
    const r = reconcile(st, { version: '5.0.0', registryVersion: '5.0.0' });
    expect(r.actions).toContain('ukit mission plan release 5.0.0 --verified-ref <post-publish evidence> after post-publish verification; never republish');
    await recordRelease({ ...ctx, version: '5.0.0', gitHead: 'abc' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    await recordRelease({ ...ctx, version: '5.0.0', verifiedRef: 'verify-release --post-publish' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' })).toEqual({ decision: 'already-published', missing: [] });
  });

  // V5-11 #108
  // V5-11 #139
  it('the next caller receives either the verified step and its result or the precise outstanding prerequisite', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'run consumer smoke', verified: 'pack candidate', result: 'ok' });
    let st = plan(ctx);
    expect(nextStep(st)).toEqual({ kind: 'action', action: 'run consumer smoke' });
    expect(st.lastVerified.action).toBe('pack candidate');
    await setPlanBlocker({ ...ctx, id: 'npm-auth', cause: 'npm token expired', prerequisite: 'owner runs npm login' });
    st = plan(ctx);
    const n = nextStep(st);
    expect(n.kind).toBe('blocked');
    expect(n.blockers[0]).toMatchObject({ id: 'npm-auth', cause: 'npm token expired', prerequisite: 'owner runs npm login' });
  });

  // V5-11 #115
  // V5-11 #237
  it('another session reading the same mission continues from the recorded candidate, running job, decision and STOP', async () => {
    const ctx = await setup('s1');
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'verify-1', kind: 'release-verify', hostId: 'pid:4242', blocks: 'B' });
    await recordDecision({ ...ctx, id: 'D1', decision: 'ship on latest', scope: 'V5-11' });
    const other = { projectRoot: ctx.projectRoot, missionId: ctx.missionId };
    let st = readPlan(other.projectRoot, other.missionId);
    expect(st.candidate).toMatchObject({ id: 'cand-1', version: '5.0.0' });
    expect(nextStep(st)).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'verify-1', hostId: 'pid:4242', blocks: 'B' }] });
    expect(st.decisions[0]).toMatchObject({ id: 'D1', decision: 'ship on latest', scope: 'V5-11' });
    await endJob({ ...ctx, jobId: 'verify-1', outcome: 'success', ref: 'result.json' });
    await feed(ctx, 'STOP', { ownerStop: true });
    st = readPlan(other.projectRoot, other.missionId);
    expect(nextStep(st).kind).toBe('stopped');
  });

  // V5-11 #98
  it('a plan revision keeps recorded decisions with their requirement scope', async () => {
    const ctx = await setup();
    await planned(ctx);
    await recordDecision({ ...ctx, id: 'D-journal', decision: 'rollback restores snapshot before prune', scope: 'V5-11 journal' });
    await setPlan({ ...ctx, objective: 'ship v5 (revised checkpoints)', milestones: [{ id: 'A', title: 'build' }] });
    expect(plan(ctx).decisions).toEqual([expect.objectContaining({ id: 'D-journal', scope: 'V5-11 journal', rejected: false })]);
  });
});
