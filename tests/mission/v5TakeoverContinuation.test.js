// V5-08 121-127: session takeover is generation-fenced; a stale controller cannot schedule or write, other sessions keep
// read-only observation, active operations are reconciled before new effects, and the new controller restores the exact
// eligible continuation action from recorded state alone.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { acquireController, controllerStatus } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, setCandidate, updateMilestone, startJob, endJob, intendMutation, confirmMutation, readPlan, nextStep } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const TTL = 60_000;
// Writes use the real clock; B takes over at a future instant past A's last renewal, so its lease stays active now.
const LATER = () => Date.now() + 2 * TTL;
const MS = [{ id: 'M1', title: 'first' }, { id: 'M2', title: 'second' }];

async function takenOver() {
  const c = await setup('A');
  const b = (sessionKey, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey, ...extra });
  const g1 = await acquireController({ ...b('A'), ttlMs: TTL });
  await setPlan({ ...b('A', { controllerGeneration: g1.generation }), objective: 'ship it', milestones: MS });
  await updateMilestone({ ...b('A', { controllerGeneration: 1 }), id: 'M1', status: 'in_progress' });
  await setCandidate({ ...b('A', { controllerGeneration: 1 }), id: 'c1' });
  return { c, b, g1 };
}

describe('takeover and fencing (V5-08 121-127)', () => {
  it('takeover only after expiry; the old controller is fenced out of every plan write and job start', async () => {
    const { b } = await takenOver();
    const early = await acquireController({ ...b('B'), ttlMs: TTL });
    expect(early).toMatchObject({ ok: false, reason: 'controller-held' });
    const took = await acquireController({ ...b('B'), ttlMs: TTL, now: LATER() });
    expect(took).toMatchObject({ ok: true, generation: 2, tookOver: true });
    // the previous controller still believes it holds generation 1
    const stale = { controllerGeneration: 1 };
    for (const r of [
      await updateMilestone({ ...b('A', stale), id: 'M1', status: 'done' }),
      await startJob({ ...b('A', stale), jobId: 'j1', kind: 'tests', candidate: 'c1' }),
      await intendMutation({ ...b('A', stale), id: 'm1', action: 'git commit' }),
    ]) expect(r).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect((await startJob({ ...b('B', { controllerGeneration: 2 }), jobId: 'j2', kind: 'tests', candidate: 'c1' })).ok).toBe(true);
  });

  it('a non-controller session keeps read-only observation of plan, lease and restore text', async () => {
    const { c, b } = await takenOver();
    // A is the active controller; B is another legitimate session that only observes.
    expect(controllerStatus(c.projectRoot, c.missionId, {})).toMatchObject({ owner: 'A', active: true });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.milestones.find((m) => m.id === 'M1').status).toBe('in_progress');
    const { text } = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B' });
    expect(text).toContain('M1');
    // ...while its writes are refused and change nothing
    const before = JSON.stringify(readPlan(c.projectRoot, c.missionId).milestones);
    expect(await updateMilestone({ ...b('B'), id: 'M1', status: 'done' })).toMatchObject({ ok: false, controllerHeld: true });
    expect(JSON.stringify(readPlan(c.projectRoot, c.missionId).milestones)).toBe(before);
  });

  it('active operations are visible to the new controller and block new effects until reconciled', async () => {
    const { c, b } = await takenOver();
    await intendMutation({ ...b('A', { controllerGeneration: 1 }), id: 'push1', action: 'git push', target: 'origin' });
    await acquireController({ ...b('B'), ttlMs: TTL, now: LATER() });
    // before any new effect, the next step is to reconcile the in-flight intent, not to start fresh work
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'push1' }] });
    expect(await intendMutation({ ...b('B', { controllerGeneration: 2 }), id: 'push1', action: 'git push' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    expect((await confirmMutation({ ...b('B', { controllerGeneration: 2 }), id: 'push1', outcome: 'success', ref: 'observed on remote' })).ok).toBe(true);
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).not.toBe('reconcile-mutation');
  });

  it('the new controller restores the exact eligible continuation from recorded state', async () => {
    const { c, b } = await takenOver();
    await acquireController({ ...b('B'), ttlMs: TTL, now: LATER() });
    const step = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(step).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Continue M1: first' });
    const { text } = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B' });
    expect(text).toContain('Continue M1: first');
    // finishing M1 under the new controller moves the exact next action on
    await updateMilestone({ ...b('B', { controllerGeneration: 2 }), id: 'M1', status: 'done' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual({ kind: 'milestone', milestone: 'M2', action: 'Start M2: second' });
  });

  it('a running job started by the previous controller is awaited, never relaunched, by the new one', async () => {
    const { c, b } = await takenOver();
    await startJob({ ...b('A', { controllerGeneration: 1 }), jobId: 'jA', kind: 'tests', candidate: 'c1', hostId: 'host-9' });
    await acquireController({ ...b('B'), ttlMs: TTL, now: LATER() });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'jA', hostId: 'host-9' }] });
    expect(await startJob({ ...b('B', { controllerGeneration: 2 }), jobId: 'jB', kind: 'tests', candidate: 'c1' })).toMatchObject({ ok: false, reason: 'already-running' });
    await endJob({ ...b('B', { controllerGeneration: 2 }), jobId: 'jA', outcome: 'success', ref: 'ok' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('milestone');
  });
});
