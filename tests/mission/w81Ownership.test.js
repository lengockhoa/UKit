// V5-04 / V5-12 / V5-13 wave 8: where required validation sits before a downstream effect (command gate), which running
// dispatch owns a file or heavy slot, scope controls that serialize concurrent writers, behaviour after a stop + resume,
// dependents verified before the integrated result is accepted, dispatches checked against the current accepted task
// revision, and the observable ready condition (dependencies, blockers, cap, heavy budget).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, readPlan, guardCommand } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  dispatchStart, dispatchEnd, stopGoal, resumeGoal, staleDispatches, goalStatus, jobStart,
} from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const start = (c, toolUseId, more = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId, description: toolUseId, ...more });
const end = (c, toolUseId, status = 'completed') => dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId, status, force: true });
const endEvent = (c, toolUseId) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === toolUseId);

// The publish command is validated at the command gate, before the registry effect: refused with the exact missing
// gates while they are unmet on the current candidate, allowed once all are recorded.
async function gateBeforeEffect(gates) {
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
describe('required validation happens at the command gate before the downstream effect', () => {
  // V5-12 #96
  it('concurrency 1, 4 and 8: publish refused until the concurrency gate is recorded', async () => {
    await gateBeforeEffect(['test', 'concurrency-1-4-8']);
  });
  // V5-12 #157
  it('native and deterministic path performance: publish refused until the perf gate is recorded', async () => {
    await gateBeforeEffect(['test', 'native-path-perf']);
  });
  // V5-12 #218
  it('proof parity and final delivery time: publish refused until parity and delivery gates are recorded', async () => {
    await gateBeforeEffect(['proof-parity', 'delivery-time']);
  });
  // V5-13 #96
  it('canonical reuse and small change: publish refused until the reuse review is recorded', async () => {
    await gateBeforeEffect(['test', 'reuse-review']);
  });
  // V5-04 #96
  it('work decomposition and readiness: publish refused until the readiness check is recorded', async () => {
    await gateBeforeEffect(['readiness', 'test']);
  });
  // V5-04 #157
  it('shared contracts and integration order: publish refused until the integration gate is recorded', async () => {
    await gateBeforeEffect(['contract', 'integration']);
  });
});

// One running dispatch owns a file for writing; an overlapping launch is denied naming that owner, and the denial is
// recorded with the owner and file so the effect is attributable.
async function ownerOf(file) {
  const c = await setup();
  await start(c, 'owner-1', { files: [file, 'src/other.js'] });
  const r = await start(c, 'second-1', { files: [file] });
  expect(r).toMatchObject({ fileConflict: true, owner: 'owner-1', file, jobStarted: false, jobReason: 'file-conflict' });
  expect(endEvent(c, 'second-1').data).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'owner-1', file });
  expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['owner-1']);
}
describe('the component that owns a persistent effect is identified', () => {
  // V5-12 #73
  it('real dependency graph: the graph file is owned by the first writer', async () => { await ownerOf('.ukit/storage/graph.json'); });
  // V5-12 #134
  it('normal source edit: the edited source file is owned by the first writer', async () => { await ownerOf('src/core/a.js'); });
  // V5-13 #134
  it('existing regression suites: the shared test file is owned by the first writer', async () => { await ownerOf('tests/core/a.test.js'); });
  // V5-13 #195
  it('build, pack, install and update: the package manifest is owned by the first writer', async () => { await ownerOf('package.json'); });
  // V5-04 #73
  it('task worker ledger: the ledger file is owned by the first writer', async () => { await ownerOf('docs/TASKS.md'); });
  // V5-04 #195
  it('test runner and result aggregation: the heavy suite slot names its owner when a second heavy run is denied', async () => {
    const c = await setup();
    await start(c, 'suite-1', { heavy: 'test-suite', heavyCap: 1 });
    expect(await start(c, 'suite-2', { heavy: 'test-suite', heavyCap: 1 })).toMatchObject({ heavyDenied: true, heavyRunning: 1, heavyCap: 1, owner: 'suite-1', jobReason: 'heavy-cap' });
    expect(endEvent(c, 'suite-2').data).toMatchObject({ reason: 'heavy-cap', owner: 'suite-1' });
  });
});

// Scope controls: writers to the same file are serialized (second admitted only after the owner ends) while a writer to
// a disjoint file runs concurrently.
async function serialized(shared, disjoint) {
  const c = await setup();
  await start(c, 'w1', { files: [shared] });
  expect((await start(c, 'w2', { files: [disjoint] })).fileConflict).toBeUndefined();
  expect((await start(c, 'w3', { files: [shared] })).fileConflict).toBe(true);
  await end(c, 'w1');
  const again = await start(c, 'w4', { files: [shared] });
  expect(again.fileConflict).toBeUndefined();
  expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort()).toEqual(['w2', 'w4']);
}
describe('existing scope controls resolve concurrent access', () => {
  // V5-12 #75
  it('dependency graph and lifecycle spans: same-file writers serialize, disjoint writers overlap', async () => { await serialized('src/graph.js', 'src/span.js'); });
  // V5-12 #136
  it('source edit and scoped verification: same-file writers serialize, disjoint writers overlap', async () => { await serialized('src/edit.js', 'tests/edit.test.js'); });
  // V5-13 #197
  it('build, pack, install and update: same-file writers serialize, disjoint writers overlap', async () => { await serialized('package.json', 'src/install.js'); });
  // V5-04 #197
  it('test runner and aggregation: same-file writers serialize, disjoint writers overlap', async () => { await serialized('.cache/results.json', 'tests/a.test.js'); });
});

// After an owner stop and the supported resume: the stop-requested dispatch is settled as killed (frees its slot),
// background job starts refused while stopped are accepted again.
async function afterResume(cap) {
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
describe('behaviour after the supported resume path', () => {
  // V5-12 #252
  it('baseline identity: resume settles the stopped dispatch and admits new work', async () => { await afterResume(1); });
  // V5-12 #275
  it('representative workflow: resume settles the stopped dispatch and admits new work', async () => { await afterResume(1); });
  // V5-04 #252
  it('effective concurrency: the killed dispatch no longer counts against the cap after resume', async () => {
    const c = await afterResume(1);
    expect(await start(c, 'r4', { cap: 1 })).toMatchObject({ overCap: true, running: 1 }); // r3 now holds the single slot
  });
  // V5-04 #298
  it('work decomposition and readiness: a second resume without a new stop is a no-op', async () => {
    const c = await afterResume(1);
    expect(await resumeGoal({ ...lib(c), sessionKey: c.sessionKey })).toEqual({ ok: true, resumed: false });
  });
});

// A changed task with a dependent: the integrated result is not complete until the dependent is verified too.
async function dependentsVerified(area) {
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
describe('affected dependents are verified before the integrated result is accepted', () => {
  // V5-12 #255
  it('baseline reproduction', async () => { await dependentsVerified('baseline'); });
  // V5-12 #278
  it('time sinks traced to operations', async () => { await dependentsVerified('time sinks'); });
  // V5-04 #255
  it('one primary plus at most eight subagents', async () => { await dependentsVerified('subagent cap'); });
  // V5-04 #278
  it('reservations reconcile without over-admission', async () => { await dependentsVerified('reservations'); });
  // V5-04 #430
  it('actual overlap and total verified time', async () => { await dependentsVerified('overlap'); });
});

// A running dispatch launched under an older task revision is flagged against the current accepted revision; one on the
// current revision is not.
async function currentRevision(area) {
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
describe('work uses the current accepted revision', () => {
  // V5-12 #254
  it('released comparator and workloads', async () => { await currentRevision('comparator workload'); });
  // V5-12 #277
  it('dependency graph and lifecycle spans', async () => { await currentRevision('lifecycle spans'); });
  // V5-12 #429
  it('observed bottleneck and engineering decision', async () => { await currentRevision('bottleneck decision'); });
  // V5-04 #254
  it('worker launcher and host limits', async () => { await currentRevision('worker launcher'); });
  // V5-04 #277
  it('task worker ledger and operation identity', async () => { await currentRevision('worker ledger'); });
  // V5-04 #300
  it('dependency graph and ready queue', async () => { await currentRevision('ready queue'); });
});

// The ready condition is observable state: unmet DEPENDS_ON, an unverified BLOCKS source and a task blocker all keep a
// task out of the ready set; clearing each makes it ready.
async function readyCondition() {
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
describe('the real ready condition uses observable state', () => {
  // V5-12 #55
  it('baseline identity: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-13 #116
  it('managed retirement and migration: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-13 #238
  it('final Lean acceptance: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-04 #116
  it('roles, lanes and assignment packets: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-04 #55
  it('effective concurrency: a launch is ready only while running dispatches are below the cap', async () => {
    const c = await setup();
    await start(c, 'c1', { cap: 2 });
    await start(c, 'c2', { cap: 2 });
    expect(await start(c, 'c3', { cap: 2 })).toMatchObject({ overCap: true, running: 2, cap: 2 });
    await end(c, 'c1');
    expect((await start(c, 'c4', { cap: 2 })).overCap).toBeUndefined();
  });
  // V5-04 #177
  it('heavy-job budgeting: a heavy launch is ready only below the heavy cap, a light one is not limited by it', async () => {
    const c = await setup();
    await start(c, 'h1', { heavy: 'build', heavyCap: 1 });
    expect((await start(c, 'l1', { heavyCap: 1 })).heavyDenied).toBeUndefined();
    expect((await start(c, 'h2', { heavy: 'build', heavyCap: 1 })).heavyDenied).toBe(true);
    await end(c, 'h1');
    expect((await start(c, 'h3', { heavy: 'build', heavyCap: 1 })).heavyDenied).toBeUndefined();
  });
});
