// V5-08 wave-3: session takeover and fencing of the mission controller lease.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController, controllerStatus } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, goalStatus, jobStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import {
  setPlan, setCandidate, addEvidence, endJob, startJob, setPlanBlocker, readPlan, nextStep, reconcile, publishDecision,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const TTL = 60_000;
const AFTER = T0 + 3 * TTL; // well past the last heartbeat of the first controller
const base = (c, sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
async function start() {
  const c = await setup('A');
  await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: 'A', hook_event_name: 'UserPromptSubmit', prompt: 'Run the full test suite and fix failures.' } });
  await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'fix suite', scope: 'tests/** only', milestones: [{ id: 'M1', title: 'fix failures' }, { id: 'M2', title: 'ship' }] });
  await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-1', version: '1.0.0' });
  return c;
}
// A held the lease, then B took it over after expiry.
async function takenOver() {
  const c = await start();
  await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
  expect((await dispatchStart({ ...base(c, 'A'), toolUseId: 'dA', description: 'worker A', background: true, controllerGeneration: 1, now: T0 + 10 })).ok).toBe(true);
  expect(await acquireController({ ...base(c, 'B'), ttlMs: 10 * TTL, now: AFTER })).toMatchObject({ ok: true, generation: 2, tookOver: true });
  return c;
}

describe('takeover fencing', () => {
  // V5-08 #136
  it('concurrent acquisition is resolved by the lease lock: exactly one session wins', async () => {
    const c = await start();
    const res = await Promise.all(['A', 'B', 'C'].map((s) => acquireController({ ...base(c, s), ttlMs: TTL, now: T0 })));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect(res.filter((r) => !r.ok).every((r) => ['controller-held', 'busy'].includes(r.reason))).toBe(true);
    const winner = ['A', 'B', 'C'][res.findIndex((r) => r.ok)];
    expect(controllerStatus(c.projectRoot, c.missionId, { now: T0 })).toMatchObject({ owner: winner, generation: 1 });
  });

  // V5-08 #324
  it('a replayed dispatch and a replayed receipt from the prior controller are refused and write nothing', async () => {
    const c = await takenOver();
    const before = readEvents(c.projectRoot, c.missionId).length;
    expect(await dispatchStart({ ...base(c, 'A'), toolUseId: 'dA2', description: 'late', controllerGeneration: 1, now: AFTER + 5 })).toMatchObject({ ok: false, controllerHeld: true });
    expect(await addEvidence({ ...base(c, 'A'), kind: 'review', ref: 'APPROVED by old controller', controllerGeneration: 1 })).toMatchObject({ ok: false, controllerHeld: true });
    expect(await endJob({ ...base(c, 'A'), jobId: 'dispatch-dA', outcome: 'success', controllerGeneration: 1 })).toMatchObject({ ok: false, controllerHeld: true });
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(before);
  });

  // V5-08 #326
  it('job and worker counts after takeover: one worker, one job, no duplicate launch', async () => {
    const c = await takenOver();
    await jobStart({ ...base(c, 'A'), taskId: 'bqA', command: 'yarn test', controllerGeneration: 1, now: AFTER + 3 }); // refused
    await dispatchStart({ ...base(c, 'A'), toolUseId: 'dA', description: 'worker A', background: true, now: AFTER + 4 }); // prior controller replays its launch
    expect(count(c, 'dispatch')).toBe(1);
    expect(count(c, 'goal.job')).toBe(0);
    expect(readPlan(c.projectRoot, c.missionId).jobs.filter((j) => j.status === 'running').map((j) => j.jobId)).toEqual(['dispatch-dA']);
  });

  // V5-08 #367
  it('only eligible pending work starts under the current controller', async () => {
    const c = await takenOver();
    await endJob({ ...base(c, 'B'), jobId: 'dispatch-dA', outcome: 'success', ref: 'done' });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n).toMatchObject({ kind: 'milestone', milestone: 'M1' });
    expect((await dispatchStart({ ...base(c, 'A'), toolUseId: 'old-next', description: n.action, controllerGeneration: 1, now: AFTER + 6 })).ok).toBe(false);
    expect((await dispatchStart({ ...base(c, 'B'), toolUseId: 'new-next', description: n.action, controllerGeneration: 2, now: AFTER + 7 })).ok).toBe(true);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').map((e) => e.data.toolUseId)).toEqual(['dA', 'new-next']);
  });

  // V5-08 #126
  it('other sessions keep read-only observation while their writes are fenced', async () => {
    const c = await takenOver();
    expect(readPlan(c.projectRoot, c.missionId)).toMatchObject({ objective: 'fix suite' });
    expect(goalStatus(c.projectRoot, c.missionId, 'A').dispatches.map((d) => d.toolUseId)).toEqual(['dA']);
    expect(controllerStatus(c.projectRoot, c.missionId, { now: AFTER })).toMatchObject({ owner: 'B', generation: 2 });
    expect((await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A' })).openJobs.map((j) => j.id)).toEqual(['dA']);
    expect(controllerStatus(c.projectRoot, c.missionId, { now: AFTER })).toMatchObject({ owner: 'B', generation: 2 }); // reads took no lease
  });
});

describe('state across a controller change', () => {
  // V5-08 #128
  it('requirement and scope references are retained across the controller change', async () => {
    const c = await start();
    const g0 = await loadGraph(c);
    const reqIds = Object.keys(g0.state.reqs);
    expect(reqIds.length).toBeGreaterThan(0);
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: AFTER });
    expect(Object.keys((await loadGraph(c)).state.reqs)).toEqual(reqIds);
    expect(readPlan(c.projectRoot, c.missionId)).toMatchObject({ scope: 'tests/** only', candidate: { id: 'cand-1' } });
  });

  // V5-08 #130
  it('evidence keeps the producing session and controller generation as distinct provenance', async () => {
    const c = await start();
    // Real clock: the plan writes below renew the lease at Date.now().
    await acquireController({ ...base(c, 'A'), ttlMs: TTL });
    await addEvidence({ ...base(c, 'A'), kind: 'test', ref: 'run-A' });
    expect((await acquireController({ ...base(c, 'B'), ttlMs: 10 * TTL, now: Date.now() + 2 * TTL })).generation).toBe(2);
    await acquireController({ ...base(c, 'B'), ttlMs: 10 * TTL }); // B renews at the real clock
    await addEvidence({ ...base(c, 'B'), kind: 'test', ref: 'run-B' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev.find((e) => e.ref === 'run-A').by).toEqual({ session: 'A', generation: 1 });
    expect(ev.find((e) => e.ref === 'run-B').by).toEqual({ session: 'B', generation: 2 });
  });

  // V5-08 #138
  it('a result from a mismatched candidate is reconciled before use, not accepted', async () => {
    const c = await takenOver();
    await addEvidence({ ...base(c, 'B'), kind: 'release-verify', ref: 'rv-old', candidate: 'cand-0' });
    await addEvidence({ ...base(c, 'B'), kind: 'review', ref: 'APPROVED' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(reconcile(st, { candidate: 'cand-2' }).mismatches.join('\n')).toMatch(/candidate changed \(cand-1 -> cand-2\)/);
    expect(publishDecision(st, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify'] });
  });

  // V5-08 #139
  it('the next controller receives the precise outstanding prerequisite', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    await setPlanBlocker({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'NPM', cause: 'npm token missing', prerequisite: 'owner sets NPM token' });
    await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: AFTER });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'NPM', prerequisite: 'owner sets NPM token' }] });
  });

  // V5-08 #327
  it('a distinct project stays outside the lease scope', async () => {
    const c = await start();
    const other = await setup('A');
    await acquireController({ ...base(c, 'A'), ttlMs: 10 * TTL });
    expect(controllerStatus(other.projectRoot, other.missionId)).toEqual({ held: false, active: false });
    expect((await dispatchStart({ ...base(other, 'B'), toolUseId: 'x1', description: 'other project work' })).ok).toBe(true);
    expect((await startJob({ ...base(other, 'B'), jobId: 'j', kind: 'k' })).reason).not.toBe('controller-held');
  });
});
