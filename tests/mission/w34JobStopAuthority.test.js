import fs from 'node:fs';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, recordRelease, intendMutation, confirmMutation,
  grantRelease, readPlan, nextStep, publishDecision, explainMissing, guardCommand, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const GATES = ['release-verify', 'review', 'release-grant'];
async function planned(ctx) {
  expect((await setPlan({ ...ctx, objective: 'ship v5', milestones: [{ id: 'A', title: 'build' }], releaseGates: GATES, maxJobAttempts: 2 })).ok).toBe(true);
  await setCandidate({ ...ctx, id: 'cand-1', version: '5.0.0' });
}
const plan = (ctx, now) => readPlan(ctx.projectRoot, ctx.missionId, now === undefined ? {} : { now });

describe('task authority under the applicability rules', () => {
  // V5-11 #107
  it('a standing STOP is kept by a status question, lifted only by a later work order, and a valid grant still applies afterwards', async () => {
    const ctx = await setup();
    await planned(ctx);
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'v.json' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'r.json' });
    await grantRelease({ ...ctx, version: '5.0.0' });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('eligible');
    await feed(ctx, 'STOP', { ownerStop: true });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('stopped');
    expect(guardCommand('npm publish', { st: plan(ctx) })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    await feed(ctx, 'what is the status of the release?');
    expect((await startJob({ ...ctx, jobId: 'j1', kind: 'review' })).reason).toBe('owner-stop');
    await feed(ctx, 'continue the release now');
    expect(plan(ctx).ownerStop).toBeNull();
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).decision).toBe('eligible');
    expect(guardCommand('npm publish', { st: plan(ctx) })).toEqual({ allowed: true, kind: 'publish' });
    // the grant applies only to the version it names
    expect(publishDecision(plan(ctx), { version: '5.0.1' }).missing).toEqual(['release-grant']);
  });

  // V5-11 #224
  it('a missing grant stays an open obligation with an exact reason and the plan is never reported complete', async () => {
    const ctx = await setup();
    await planned(ctx);
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'v.json' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'r.json' });
    const st = plan(ctx);
    expect(publishDecision(st, { version: '5.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st, { version: '5.0.0' })).toEqual(['release-grant: none recorded']);
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    expect(nextStep(st).kind).not.toBe('complete');
    // a failed verification is not authority either
    await addEvidence({ ...ctx, kind: 'release-grant', ref: 'publish@5.0.0', ok: false });
    expect(publishDecision(plan(ctx), { version: '5.0.0' }).missing).toEqual(['release-grant']);
  });
});

describe('active jobs and STOP keep exact recovery and failure semantics', () => {
  // V5-11 #118
  it('each material failure maps to one exact next step: deadline reconcile, bounded retry, reassign, escalate, STOP wins', async () => {
    const ctx = await setup();
    await planned(ctx);
    const t0 = 2_000_000;
    await startJob({ ...ctx, jobId: 'v1', kind: 'verify', hostId: 'pid-9', deadlineMs: 1000, now: t0 });
    expect(nextStep(plan(ctx, t0 + 5000))).toEqual({ kind: 'reconcile-job', job: { jobId: 'v1', kind: 'verify', key: '', status: 'timeout', hostId: 'pid-9' } });
    expect((await startJob({ ...ctx, jobId: 'v1b', kind: 'verify', now: t0 + 5000 })).reason).toBe('unreconciled-timeout');
    await endJob({ ...ctx, jobId: 'v1', outcome: 'timeout' });
    expect(nextStep(plan(ctx))).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
    await startJob({ ...ctx, jobId: 'v2', kind: 'verify' });
    await endJob({ ...ctx, jobId: 'v2', outcome: 'failure' });
    expect(nextStep(plan(ctx))).toMatchObject({ kind: 'recover-job', strategy: 'reassign' });
    await startJob({ ...ctx, jobId: 'v3', kind: 'verify', owner: 'other' });
    await endJob({ ...ctx, jobId: 'v3', outcome: 'failure' });
    expect(nextStep(plan(ctx))).toMatchObject({ kind: 'recover-job', strategy: 'escalate' });
    await feed(ctx, 'STOP', { ownerStop: true });
    expect(nextStep(plan(ctx)).kind).toBe('stopped');
  });

  // V5-11 #119
  it('invalid input is refused without effect, a conflicting replay is reported, and a receipt without intent is an error', async () => {
    const ctx = await setup();
    await planned(ctx);
    expect(await startJob({ ...ctx, jobId: '', kind: 'review' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await endJob({ ...ctx, jobId: 'x', outcome: 'done' })).toEqual({ ok: false, reason: 'invalid' });
    expect(plan(ctx).jobs).toEqual([]);
    await startJob({ ...ctx, jobId: 'j', kind: 'review' });
    await endJob({ ...ctx, jobId: 'j', outcome: 'success', ref: 'ok.json' });
    expect(await endJob({ ...ctx, jobId: 'j', outcome: 'failure' })).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'success', received: 'failure' } });
    expect(plan(ctx).jobs.find((j) => j.jobId === 'j').status).toBe('success');
    expect(await confirmMutation({ ...ctx, id: 'never', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    expect(plan(ctx).mutations).toEqual([]);
  });
});

describe('absent effects and retry eligibility', () => {
  // V5-11 #385
  it('an absent expected publish is retry eligible, an unconfirmed one must be reconciled, a served one is never republished', async () => {
    const ctx = await setup();
    await planned(ctx);
    await intendMutation({ ...ctx, id: 'pub', action: 'npm publish', target: 'npm:@ngockhoale/ukit@5.0.0' });
    expect(await intendMutation({ ...ctx, id: 'pub', action: 'npm publish' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect(nextStep(plan(ctx)).kind).toBe('reconcile-mutation');
    await confirmMutation({ ...ctx, id: 'pub', outcome: 'absent', ref: 'npm view: 404' });
    expect(nextStep(plan(ctx)).kind).not.toBe('reconcile-mutation');
    expect((await intendMutation({ ...ctx, id: 'pub', action: 'npm publish' })).ok).toBe(true);
    await confirmMutation({ ...ctx, id: 'pub', outcome: 'success', ref: 'npm view: 5.0.0' });
    expect(await intendMutation({ ...ctx, id: 'pub', action: 'npm publish' })).toEqual({ ok: false, reason: 'already-done' });
    expect(publishDecision(plan(ctx), { version: '5.0.0', registryVersion: '5.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
  });
});

describe('job and control state survive a runtime update', () => {
  // V5-11 #490
  it('an older cached plan fold is rebuilt from the journal with the same jobs, releases and STOP', async () => {
    const ctx = await setup();
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'live', kind: 'review', hostId: 'task-1', deadlineMs: 3_600_000 });
    await recordRelease({ ...ctx, version: '4.9.0', verifiedRef: 'pp.json' });
    await feed(ctx, 'STOP', { ownerStop: true });
    const before = plan(ctx);
    const file = _planFoldFile(ctx.projectRoot, ctx.missionId);
    const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...snap, v: 1, state: { milestones: [], jobs: [] } }));
    const after = plan(ctx);
    expect(after.jobs.map((j) => [j.jobId, j.status, j.hostId])).toEqual([['live', 'running', 'task-1']]);
    expect(after.jobs).toEqual(before.jobs);
    expect(after.releases).toEqual(before.releases);
    expect(after.ownerStop).toEqual(before.ownerStop);
    expect(nextStep(after).kind).toBe('stopped');
  });
});
