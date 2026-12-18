// V5-04 / V5-12 / V5-13 wave 8: where required validation sits before a downstream effect (command gate), which running
// dispatch owns a file or heavy slot, scope controls that serialize concurrent writers, behaviour after a stop + resume,
// dependents verified before the integrated result is accepted, dispatches checked against the current accepted task
// revision, and the observable ready condition (dependencies, blockers, cap, heavy budget).
// Shared helpers for the w81Ownership*.test.js parts.
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, readPlan, guardCommand } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  dispatchStart, dispatchEnd, stopGoal, resumeGoal, staleDispatches, goalStatus, jobStart,
} from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { expect } from 'vitest';

export { cleanRoots, setup, loadGraph, persistGraph, setPlan, setCandidate, addEvidence, readPlan, guardCommand, recordPrompt, readEvents, dispatchStart, dispatchEnd, stopGoal, resumeGoal, staleDispatches, goalStatus, jobStart };

export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export const start = (c, toolUseId, more = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId, description: toolUseId, ...more });
export const end = (c, toolUseId, status = 'completed') => dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId, status, force: true });
export const endEvent = (c, toolUseId) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === toolUseId);

// The publish command is validated at the command gate, before the registry effect: refused with the exact missing
// gates while they are unmet on the current candidate, allowed once all are recorded.
export async function gateBeforeEffect(gates) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }], releaseGates: gates });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  expect(guardCommand('npm publish --access public', { st: plan(c) })).toEqual({ allowed: false, kind: 'publish', reason: 'release-gate', decision: 'not-eligible', missing: gates });
  for (const k of gates.slice(0, -1)) await addEvidence({ ...lib(c), kind: k, ref: `${k}.json` });
  expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, missing: gates.slice(-1) });
  await addEvidence({ ...lib(c), kind: gates.at(-1), ref: 'last.json' });
  expect(guardCommand('npm publish', { st: plan(c) })).toEqual({ allowed: true, kind: 'publish' });
  expect(guardCommand('git push origin main', { st: plan(c), stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
}
// One running dispatch owns a file for writing; an overlapping launch is denied naming that owner, and the denial is
// recorded with the owner and file so the effect is attributable.
export async function ownerOf(file) {
  const c = await setup();
  await start(c, 'owner-1', { files: [file, 'src/other.js'] });
  const r = await start(c, 'second-1', { files: [file] });
  expect(r).toMatchObject({ fileConflict: true, owner: 'owner-1', file, jobStarted: false, jobReason: 'file-conflict' });
  expect(endEvent(c, 'second-1').data).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'owner-1', file });
  expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['owner-1']);
}
// Scope controls: writers to the same file are serialized (second admitted only after the owner ends) while a writer to
// a disjoint file runs concurrently.
export async function serialized(shared, disjoint) {
  const c = await setup();
  await start(c, 'w1', { files: [shared] });
  expect((await start(c, 'w2', { files: [disjoint] })).fileConflict).toBeUndefined();
  expect((await start(c, 'w3', { files: [shared] })).fileConflict).toBe(true);
  await end(c, 'w1');
  const again = await start(c, 'w4', { files: [shared] });
  expect(again.fileConflict).toBeUndefined();
  expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort()).toEqual(['w2', 'w4']);
}
// After an owner stop and the supported resume: the stop-requested dispatch is settled as killed (frees its slot),
// background job starts refused while stopped are accepted again.
export async function afterResume(cap) {
  const c = await setup();
  await start(c, 'r1', { cap });
  expect(await start(c, 'r2', { cap })).toMatchObject({ overCap: true, running: 1, cap });
  await stopGoal({ ...lib(c), sessionKey: c.sessionKey });
  expect(await jobStart({ ...lib(c), sessionKey: c.sessionKey, taskId: 'bash-1', command: 'node x.js' })).toEqual({ ok: true, skipped: 'goal-stopped' });
  expect(await resumeGoal({ ...lib(c), sessionKey: c.sessionKey })).toEqual({ ok: true, resumed: true });
  const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
  expect(g.stopped).toBeNull();
  expect(g.dispatches.find((d) => d.toolUseId === 'r1').status).toBe('killed');
  expect((await start(c, 'r3', { cap })).overCap).toBeUndefined();
  expect(await jobStart({ ...lib(c), sessionKey: c.sessionKey, taskId: 'bash-2', command: 'node x.js' })).toMatchObject({ ok: true, goalId: g.goalId });
  return c;
}
// A changed task with a dependent: the integrated result is not complete until the dependent is verified too.
export async function dependentsVerified(area) {
  const c = await setup();
  const g = await loadGraph(c);
  const p1 = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: `${area} change` });
  const r1 = g.addRequirement({ promptId: p1.prompt.promptId, text: `${area} change` });
  const r2 = g.addRequirement({ promptId: p1.prompt.promptId, text: `${area} dependent` });
  const base = g.addTask({ reqIds: [r1.id], title: 'change', paths: ['src/base.js'] });
  const dep = g.addTask({ reqIds: [r2.id], title: 'dependent', paths: ['src/dep.js'] });
  g.addEdge({ from: dep.id, to: base.id, type: 'DEPENDS_ON' });
  const a1 = g.addAc({ taskId: base.id, reqId: r1.id });
  const a2 = g.addAc({ taskId: dep.id, reqId: r2.id });
  expect(g.readySet().map((t) => t.id)).toEqual([base.id]);
  g.recordEvidence(a1.id, { kind: 'test', ref: 'base#t' });
  expect(g.isComplete()).toEqual({ complete: false, missing: [r2.id] });
  expect(g.readySet().map((t) => t.id)).toEqual([dep.id]);
  g.recordEvidence(a2.id, { kind: 'test', ref: 'dep#t' });
  expect(g.isComplete()).toEqual({ complete: true, missing: [] });
  // A later change to the base invalidates it; the integrated result is incomplete again until reverified.
  expect(g.invalidateByPaths(['src/base.js'])).toEqual([base.id]);
  expect(g.isComplete().missing).toEqual([r1.id]);
  await persistGraph(g, c);
}
// A running dispatch launched under an older task revision is flagged against the current accepted revision; one on the
// current revision is not.
export async function currentRevision(area) {
  const c = await setup();
  const g = await loadGraph(c);
  const p = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: area });
  const rq = g.addRequirement({ promptId: p.prompt.promptId, text: area });
  const t = g.addTask({ reqIds: [rq.id], title: area, paths: ['src/a.js'] });
  await start(c, 'old', { taskId: t.id, taskRevision: 1 });
  expect(staleDispatches(g, goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches)).toEqual([]);
  g.apply('task.revise', { id: t.id, key: 'steer', promptId: 'P-2', reqIds: [rq.id] });
  await persistGraph(g, c);
  await start(c, 'new', { taskId: t.id, taskRevision: 2 });
  const g2 = await loadGraph(c);
  expect(staleDispatches(g2, goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches)).toEqual([{ toolUseId: 'old', taskId: t.id, launchedRevision: 1, currentRevision: 2 }]);
}
// The ready condition is observable state: unmet DEPENDS_ON, an unverified BLOCKS source and a task blocker all keep a
// task out of the ready set; clearing each makes it ready.
export async function readyCondition() {
  const c = await setup();
  const g = await loadGraph(c);
  const p = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'ready' });
  const rq = g.addRequirement({ promptId: p.prompt.promptId, text: 'ready' });
  const a = g.addTask({ reqIds: [rq.id], title: 'a', paths: ['src/a'] });
  const b = g.addTask({ reqIds: [rq.id], title: 'b', paths: ['src/b'] });
  const x = g.addTask({ reqIds: [rq.id], title: 'x', paths: ['src/x'] });
  const y = g.addTask({ reqIds: [rq.id], title: 'y', paths: ['src/y'] });
  g.addEdge({ from: b.id, to: a.id, type: 'DEPENDS_ON' });
  g.addEdge({ from: a.id, to: x.id, type: 'BLOCKS' });
  g.setBlocker(y.id, { code: 'needs-creds', reason: 'token' });
  expect(g.readySet().map((t) => t.id)).toEqual([a.id]);
  const acA = g.addAc({ taskId: a.id, reqId: rq.id });
  g.recordEvidence(acA.id, { kind: 'test', ref: 'a#t' });
  expect(g.readySet().map((t) => t.id)).toEqual([b.id, x.id]);
  g.clearBlocker(y.id);
  expect(g.readySet().map((t) => t.id)).toEqual([b.id, x.id, y.id]);
}
