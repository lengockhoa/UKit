// V5-19 wave-3: lifecycle state progression is traceable to candidate, controller and authority, and diagnosis
// reaches an exact cause and next action. Temp mission roots only; no network.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, publishDecision, explainMissing,
  reconcile, intendMutation, setPlanBlocker, setNext, guardCommand, grantRelease, standingOwnerStop, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController, releaseController, controllerStatus } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { summarizeDelays } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const ms = [{ id: 'A', title: 'build' }, { id: 'B', title: 'ship' }];
async function planned(extra = {}) {
  const c = await setup('S1');
  const ctx = { projectRoot: c.projectRoot, missionId: c.missionId };
  await setPlan({ ...ctx, objective: 'ship v1', milestones: ms, ...extra });
  return ctx;
}
const read = (ctx, now) => readPlan(ctx.projectRoot, ctx.missionId, now ? { now } : {});

describe('V5-19 job lifecycle is recorded with its evidence link', () => {
  // V5-19 #83 a job start records host id, gated milestone and deadline; its terminal state keeps the evidence ref
  it('start then end records running then success with the evidence ref', async () => {
    const ctx = await planned();
    const s = await startJob({ ...ctx, jobId: 'j1', kind: 'test', hostId: 'task-77', blocks: 'B', deadlineMs: 60_000, now: T0 });
    expect(s).toMatchObject({ ok: true, attempt: 1 });
    expect(read(ctx, T0 + 1).jobs[0]).toMatchObject({ jobId: 'j1', status: 'running', hostId: 'task-77', blocks: 'B', deadlineAt: T0 + 60_000 });
    await endJob({ ...ctx, jobId: 'j1', outcome: 'success', ref: 'logs/test-run.txt' });
    expect(read(ctx).jobs[0]).toMatchObject({ status: 'success', ref: 'logs/test-run.txt' });
  });

  // V5-19 #103 a replayed result that disagrees with the recorded outcome is preserved as a conflict, not applied
  it('a second disagreeing endJob reports the conflict and keeps the first outcome', async () => {
    const ctx = await planned();
    await startJob({ ...ctx, jobId: 'j1', kind: 'test' });
    await endJob({ ...ctx, jobId: 'j1', outcome: 'failure' });
    const r = await endJob({ ...ctx, jobId: 'j1', outcome: 'success' });
    expect(r).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'failure', received: 'success' } });
    expect(read(ctx).jobs[0].status).toBe('failure');
  });

  // V5-19 #205 a job past its deadline is reconciled by host id before any retry is suggested
  it('a silent job past its deadline yields reconcile-job with host id and refuses a duplicate start', async () => {
    const ctx = await planned();
    await startJob({ ...ctx, jobId: 'j1', kind: 'suite', hostId: 'bg-9', deadlineMs: 1000, now: T0 });
    const st = read(ctx, T0 + 5000);
    expect(st.jobs[0]).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(nextStep(st)).toEqual({ kind: 'reconcile-job', job: { jobId: 'j1', kind: 'suite', key: '', status: 'timeout', hostId: 'bg-9' } });
    expect((await startJob({ ...ctx, jobId: 'j2', kind: 'suite', now: T0 + 5000 })).reason).toBe('unreconciled-timeout');
  });

  // V5-19 #118 recovery after failures is bounded: retry, then reassign once, then escalate
  it('jobRecovery moves from retry to reassign to escalate as failures accumulate', async () => {
    const ctx = await planned({ maxJobAttempts: 2 });
    const strategies = [];
    for (const id of ['a', 'b', 'c']) {
      await startJob({ ...ctx, jobId: id, kind: 'build' });
      await endJob({ ...ctx, jobId: id, outcome: 'failure' });
      const st = read(ctx);
      strategies.push(jobRecovery(st, st.jobs.at(-1)));
    }
    expect(strategies).toEqual(['retry', 'reassign', 'escalate']);
  });

  // V5-19 #222 a job recorded running but not live in the host is reported as a mismatch with a concrete action
  it('reconcile flags a running job missing from the live host ids', async () => {
    const ctx = await planned();
    await startJob({ ...ctx, jobId: 'j1', kind: 'review', hostId: 'agent-1' });
    await startJob({ ...ctx, jobId: 'j2', kind: 'test', hostId: 'agent-2' });
    const r = reconcile(read(ctx), { liveJobIds: ['agent-2'] });
    expect(r.mismatches).toEqual(['job j1 (review) recorded running but not live in this host']);
    expect(r.actions[0]).toMatch(/^ukit mission plan job end j1 failure/);
  });
});

describe('V5-19 evidence is bound to the candidate it was produced on', () => {
  // V5-19 #64 #93 evidence carries the candidate current at record time and goes stale when the candidate changes
  it('a candidate change marks prior evidence stale and fresh evidence binds to the new candidate', async () => {
    const ctx = await planned();
    await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'review-1.json' });
    await setCandidate({ ...ctx, id: 'cand-2', version: '1.0.0' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'review-2.json' });
    const ev = read(ctx).evidence.map((e) => [e.ref, e.candidate, e.stale]);
    expect(ev).toEqual([['review-1.json', 'cand-1', true], ['review-2.json', 'cand-2', false]]);
  });

  // V5-19 #77 #138 #168 a caller reporting a different candidate gets a mismatch to reconcile, not silent reuse
  it('reconcile reports candidate drift and the evidence that becomes stale', async () => {
    const ctx = await planned();
    await setCandidate({ ...ctx, id: 'aaaaaaaaaaaa1111', version: '1.0.0' });
    const r = reconcile(read(ctx), { candidate: 'bbbbbbbbbbbb2222' });
    expect(r.mismatches).toEqual(['candidate changed (aaaaaaaaaaaa -> bbbbbbbbbbbb)']);
    expect(r.actions[0]).toContain('rerun required verification/review');
    expect(reconcile(read(ctx), { candidate: 'aaaaaaaaaaaa1111' }).mismatches).toEqual([]);
  });

  // V5-19 #85 #364 a review recorded on a superseded candidate no longer satisfies the publish gate and is named
  it('publish is not eligible on stale review evidence and the reason names the superseded candidate', async () => {
    const ctx = await planned();
    await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'r1' });
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'v1' });
    expect(publishDecision(read(ctx), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...ctx, id: 'cand-2', version: '1.0.0' });
    const st = read(ctx);
    expect(publishDecision(st, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect(explainMissing(st, { version: '1.0.0' })).toEqual([
      'release-verify: bound to superseded candidate cand-1, current is cand-2',
      'review: bound to superseded candidate cand-1, current is cand-2',
    ]);
  });
});

describe('V5-19 STOP, controller and authority trace', () => {
  // V5-19 #86 a STOP stays standing through a status question and is lifted only by a later work order
  it('standingOwnerStop survives a question and clears after a work order', () => {
    const stop = { promptId: 'P-1', origin: 'user', ownerStop: true, text: 'STOP' };
    const q = { promptId: 'P-2', origin: 'user', text: 'what is the status?' };
    const work = { promptId: 'P-3', origin: 'user', text: 'Continue the release and publish v1.0.0 now.' };
    expect(standingOwnerStop([stop, q])).toEqual({ promptId: 'P-1' });
    expect(standingOwnerStop([stop, q, work])).toBeNull();
    expect(standingOwnerStop([stop, { ...work, origin: 'system' }])).toEqual({ promptId: 'P-1' });
  });

  // V5-19 #90 #151 a foreign session is refused with the holder identity, so in-flight work stays attributable
  it('controller-held refusal names the owner and generation of the active controller', async () => {
    const ctx = await planned();
    await acquireController({ ...ctx, sessionKey: 'S1', ttlMs: 60_000, now: T0 });
    const r = await acquireController({ ...ctx, sessionKey: 'S2', ttlMs: 60_000, now: T0 + 1000 });
    expect(r).toMatchObject({ ok: false, reason: 'controller-held', holder: { owner: 'S1', generation: 1 } });
  });

  // V5-19 #183 a successor after expiry takes over with a bumped generation and the old controller is fenced
  it('takeover after expiry bumps the generation and the predecessor release is refused', async () => {
    const ctx = await planned();
    const a = await acquireController({ ...ctx, sessionKey: 'S1', ttlMs: 1000, now: T0 });
    const b = await acquireController({ ...ctx, sessionKey: 'S2', ttlMs: 60_000, now: T0 + 5000 });
    expect([a.generation, b]).toEqual([1, { ok: true, generation: 2, tookOver: true }]);
    expect(controllerStatus(ctx.projectRoot, ctx.missionId, { now: T0 + 6000 })).toMatchObject({ owner: 'S2', generation: 2, active: true });
    expect(await releaseController({ ...ctx, sessionKey: 'S1' })).toEqual({ ok: false, reason: 'not-holder' });
    expect(await acquireController({ ...ctx, sessionKey: 'S2', generation: 1, now: T0 + 7000 })).toMatchObject({ ok: false, reason: 'stale-generation' });
  });

  // V5-19 #185 a denied publish names the operation and the exact missing gates for the current candidate
  it('guardCommand refuses publish with the release-gate reason and the missing evidence kinds', async () => {
    const ctx = await planned();
    await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'r1' });
    const g = guardCommand('npm publish --access public', { st: read(ctx) });
    expect(g).toEqual({ allowed: false, kind: 'publish', reason: 'release-gate', decision: 'not-eligible', missing: ['release-verify'] });
    expect(guardCommand('git status', { st: read(ctx) })).toEqual({ allowed: true, kind: null });
  });

  // V5-19 #187 an advisory record is not a grant, and a grant for another version authorizes nothing here
  it('only a release-grant for this exact version satisfies the grant gate', async () => {
    const ctx = await planned({ releaseGates: ['release-grant'] });
    await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...ctx, kind: 'advice', ref: 'publish@1.0.0', summary: 'advisor recommends publishing' });
    expect(publishDecision(read(ctx), { version: '1.0.0' }).missing).toEqual(['release-grant']);
    await grantRelease({ ...ctx, action: 'publish', version: '1.0.1', by: 'owner' });
    expect(explainMissing(read(ctx), { version: '1.0.0' })).toEqual(['release-grant: granted for publish@1.0.1, not publish@1.0.0']);
    await grantRelease({ ...ctx, action: 'publish', version: '1.0.0', by: 'owner' });
    expect(publishDecision(read(ctx), { version: '1.0.0' }).decision).toBe('eligible');
  });

  // V5-19 #205 a side effect with an intent but no receipt is reconciled before any further step, never replayed
  it('an unreceipted mutation intent forces reconcile-mutation and a second intent is refused', async () => {
    const ctx = await planned();
    await intendMutation({ ...ctx, id: 'pub-1', action: 'npm publish', target: 'registry', head: 'abc12345' });
    expect(nextStep(read(ctx))).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'pub-1', action: 'npm publish', target: 'registry' }] });
    expect(await intendMutation({ ...ctx, id: 'pub-1', action: 'npm publish' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect(reconcile(read(ctx), { head: 'def67890' }).mismatches[0]).toContain('HEAD moved since the intent (abc12345 -> def67890): it probably happened');
  });
});

describe('V5-19 diagnosis reaches exact cause and next action', () => {
  // V5-19 #214 a milestone blocker names cause and prerequisite while independent work stays the next eligible action
  it('a blocker parks only its milestone and nextStep offers the independent one', async () => {
    const ctx = await planned();
    await setPlanBlocker({ ...ctx, id: 'runner', cause: 'no arm64 runner', prerequisite: 'GitHub arm64 runner', milestone: 'A' });
    const st = read(ctx);
    expect(st.blockers).toEqual([expect.objectContaining({ id: 'runner', cause: 'no arm64 runner', prerequisite: 'GitHub arm64 runner', milestone: 'A' })]);
    expect(nextStep(st)).toEqual({ kind: 'milestone', milestone: 'B', action: 'Start B: ship' });
  });

  // V5-19 #206 time to identify the cause is measured from failure to cause, unresolved stays UNKNOWN
  it('summarizeDelays measures failure to cause time and keeps an unresolved diagnosis UNKNOWN', () => {
    const ev = (seq, kind, id, ts, extra = {}) => ({ seq, kind, ts, data: { id, ...extra } });
    const s = summarizeDelays([
      ev(1, 'diagnosis.failure', 'd1', T0), ev(2, 'diagnosis.cause', 'd1', T0 + 4200),
      ev(3, 'diagnosis.failure', 'd2', T0 + 5000),
    ]);
    expect(s.diagnosis).toEqual({ items: [{ id: 'd1', ms: 4200 }, { id: 'd2', ms: null }], totalMs: 4200, unresolved: 1 });
    expect(summarizeDelays([ev(1, 'diagnosis.failure', 'd2', T0)]).diagnosis.totalMs).toBe('UNKNOWN');
  });

  // V5-19 #121 a wait without an observed end stays open with UNKNOWN duration, never counted as zero
  it('an open quota wait is UNKNOWN while a closed approval wait is measured', () => {
    const ev = (seq, kind, id, ts, extra = {}) => ({ seq, kind, ts, data: { id, ...extra } });
    const s = summarizeDelays([
      ev(1, 'delay.start', 'q', T0, { reason: 'quota' }),
      ev(2, 'delay.start', 'a', T0, { reason: 'approval' }), ev(3, 'delay.end', 'a', T0 + 900),
    ]);
    expect(s.openIntervals).toBe(1);
    expect(s.delayMs).toEqual({ total: 900, byReason: { quota: 'UNKNOWN', approval: 900 } });
    expect(s.intervals.find((i) => i.id === 'q')).toMatchObject({ endedAt: null, ms: null });
  });

  // V5-19 #107 real progress is preserved: each executed step links the Next it fulfilled and its result
  it('setNext with verified links the recorded Next to the executed step and keeps a failed result', async () => {
    const ctx = await planned();
    await setNext({ ...ctx, action: 'run unit tests' });
    await setNext({ ...ctx, verified: 'ran unit tests', result: 'fail', action: 'fix failing test' });
    await setNext({ ...ctx, verified: 'fixed failing test' });
    const t = read(ctx).trace.map((x) => [x.next, x.executed, x.result]);
    expect(t).toEqual([['run unit tests', 'ran unit tests', 'fail'], ['fix failing test', 'fixed failing test', 'ok']]);
    expect(await setNext({ ...ctx, action: 'x', result: 'ok' })).toEqual({ ok: false, reason: 'invalid-result' });
  });
});
