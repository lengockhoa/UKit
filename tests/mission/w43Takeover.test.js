// V5-08 wave-4: controller lease takeover - prerequisites, ownership of effects, caller compatibility, invalidation, open effects.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { acquireController, controllerStatus, releaseController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, confirmMutation, readPlan, nextStep, publishDecision, explainMissing,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const TTL = 60_000;
const AFTER = T0 + 3 * TTL;
const base = (c, sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
async function start() {
  const c = await setup('A');
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'M1', title: 'fix' }, { id: 'M2', title: 'ship' }] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
async function takenOver() {
  const c = await start();
  await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
  const d = await dispatchStart({ ...base(c, 'A'), toolUseId: 'dA', description: 'worker A', background: true, controllerGeneration: 1, now: T0 + 10 });
  expect(d.ok).toBe(true);
  expect(await acquireController({ ...base(c, 'B'), ttlMs: 1000 * TTL, now: AFTER })).toMatchObject({ ok: true, generation: 2, tookOver: true });
  return { c, goalA: d.goalId };
}

describe('prerequisites and ownership under a lease', () => {
  // V5-08 #131
  it('an unreceipted side effect of the prior controller must be reconciled before the new controller may repeat it', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL });
    await intendMutation({ ...base(c, 'A'), id: 'tag-1', action: 'git tag v1.0.0', head: 'h1' });
    await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: Date.now() + 2 * TTL });
    await acquireController({ ...base(c, 'B'), ttlMs: 1000 * TTL });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1', action: 'git tag v1.0.0' }] });
    expect(await intendMutation({ ...base(c, 'B'), id: 'tag-1', action: 'git tag v1.0.0' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    expect((await confirmMutation({ ...base(c, 'B'), id: 'tag-1', outcome: 'success', ref: 'tag exists' })).ok).toBe(true);
    expect(nextStep(plan(c)).kind).toBe('milestone');
  });

  // V5-08 #134
  it('the lease holder alone owns persistent plan effects; the other session is fenced and the record names the owner', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: 1000 * TTL });
    const before = readEvents(c.projectRoot, c.missionId).length;
    expect(await intendMutation({ ...base(c, 'B'), id: 'pub', action: 'npm publish' })).toMatchObject({ ok: false, controllerHeld: true, reason: 'controller-held' });
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(before);
    expect((await intendMutation({ ...base(c, 'A'), id: 'pub', action: 'npm publish' })).ok).toBe(true);
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ held: true, active: true, owner: 'A', generation: 1 });
  });

  // V5-08 #135
  it('existing callers keep working: without a lease no session is fenced, and internal writes without a session pass a held lease', async () => {
    const c = await start();
    expect((await startJob({ ...base(c, 'X'), jobId: 'j0', kind: 'k0' })).ok).toBe(true); // no lease: unfenced
    await acquireController({ ...base(c, 'A'), ttlMs: 1000 * TTL });
    expect((await startJob({ ...lib(c), jobId: 'j1', kind: 'k1' })).ok).toBe(true); // runtime-internal call (no sessionKey)
    expect(await startJob({ ...base(c, 'X'), jobId: 'j2', kind: 'k2' })).toMatchObject({ ok: false, controllerHeld: true });
    await releaseController({ ...base(c, 'A') });
    expect((await startJob({ ...base(c, 'X'), jobId: 'j3', kind: 'k3' })).ok).toBe(true); // released lease: next session takes it
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ owner: 'X', generation: 2 });
  });

  // V5-08 #60
  it('in-flight work launched by the prior controller stays attributed to its original session, goal and operation', async () => {
    const { c, goalA } = await takenOver();
    const j = plan(c).jobs.find((x) => x.jobId === 'dispatch-dA');
    expect(j).toMatchObject({ owner: goalA, hostId: 'dA', kind: 'dispatch', status: 'running' });
    const ev = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch');
    expect(ev).toMatchObject({ sessionKey: 'A', data: { toolUseId: 'dA', goalId: goalA } });
    expect(goalStatus(c.projectRoot, c.missionId, 'B')).toBeNull(); // B owns no goal until it dispatches itself
  });
});

describe('effects across a takeover', () => {
  // V5-08 #338
  it('a result claimed by the fenced prior controller leaves the effect open until the current controller observes it', async () => {
    const { c } = await takenOver();
    expect(await endJob({ ...base(c, 'A'), jobId: 'dispatch-dA', outcome: 'success', ref: 'claimed', controllerGeneration: 1 })).toMatchObject({ ok: false, controllerHeld: true });
    expect(plan(c).jobs.find((j) => j.jobId === 'dispatch-dA').status).toBe('running');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'dispatch-dA' }] });
    expect((await endJob({ ...base(c, 'B'), jobId: 'dispatch-dA', outcome: 'success', ref: 'observed by B', controllerGeneration: 2 })).ok).toBe(true);
    expect(plan(c).jobs.find((j) => j.jobId === 'dispatch-dA')).toMatchObject({ status: 'success', ref: 'observed by B' });
  });

  // V5-08 #335
  it('proof accepted under the prior controller is rechecked after a corrective change instead of being reused', async () => {
    const { c } = await takenOver();
    await addEvidence({ ...base(c, 'B'), kind: 'release-verify', ref: 'rv-1' });
    await addEvidence({ ...base(c, 'B'), kind: 'review', ref: 'APPROVED-1' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...base(c, 'B'), id: 'cand-2', version: '1.0.0' }); // corrective change
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect(explainMissing(plan(c), { version: '1.0.0' })[0]).toMatch(/release-verify: bound to superseded candidate cand-1, current is cand-2/);
    await addEvidence({ ...base(c, 'B'), kind: 'release-verify', ref: 'rv-2' });
    await addEvidence({ ...base(c, 'B'), kind: 'review', ref: 'APPROVED-2' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
  });

  // V5-08 #137 #337
  it('a candidate change after the resumer reconciled invalidates its scheduled job and its pending publish', async () => {
    const { c } = await takenOver();
    await endJob({ ...base(c, 'B'), jobId: 'dispatch-dA', outcome: 'success' });
    await startJob({ ...base(c, 'B'), jobId: 'rv-1', kind: 'review', blocks: 'M1' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'rv-1' }] });
    await setCandidate({ ...base(c, 'B'), id: 'cand-2', version: '1.0.0' });
    const st = plan(c);
    expect(st.jobs.find((j) => j.jobId === 'rv-1')).toMatchObject({ status: 'running', stale: true });
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'M1' }); // stale job no longer gates
    expect((await startJob({ ...base(c, 'B'), jobId: 'rv-2', kind: 'review', blocks: 'M1' })).ok).toBe(true); // new identity on cand-2
    expect(plan(c).jobs.find((j) => j.jobId === 'rv-2').candidate).toBe('cand-2');
  });

  // V5-08 #334
  it('the Codex CLI reports the exact refusal status and holder when a fenced session tries to write', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: 1000 * TTL });
    const lines = []; const prev = process.exitCode; process.exitCode = 0;
    await runMission({ projectRoot: c.projectRoot, argv: ['--session', 'B', 'controller', 'acquire'], log: (l) => lines.push(l), sessionKey: 'B' });
    const acquireCode = process.exitCode; process.exitCode = 0;
    await runMission({ projectRoot: c.projectRoot, argv: ['plan', 'job', 'start', 'jB', 'verify'], log: (l) => lines.push(l), sessionKey: 'B' });
    const jobCode = process.exitCode; process.exitCode = prev;
    expect(lines.join('\n')).toMatch(/controller acquire refused \(controller-held; held by A generation 1\)/);
    expect(lines.join('\n')).toMatch(/refused \(controller-held\): another session holds the controller lease/);
    expect([acquireCode, jobCode]).toEqual([1, 1]);
    expect(count(c, 'job.start')).toBe(0);
  });
});
