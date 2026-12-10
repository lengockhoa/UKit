// V5-04 / V5-12 / V5-13 wave 8: decisions bound to task, requirement and candidate (stale after a candidate change),
// in-flight work attributable to its original controller generation, clear UNKNOWN status for what an adapter cannot
// observe, and an exact recovery ladder (retry -> reassign -> escalate) for a material job failure.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, recordDecision, readPlan, nextStep, renderPlan, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, goalStatus, jobStart, jobLiveness, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const tmp = [];
afterEach(() => { cleanRoots(); while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); process.exitCode = 0; });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
async function planned(gates = ['test']) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }], releaseGates: gates });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}

// A decision records the task, requirement and candidate it was made on; a later candidate marks it stale and the
// rendered plan asks to reassess it, while a decision made on the current candidate stays valid.
async function decisionBound(id, text) {
  const c = await planned();
  expect(await recordDecision({ ...lib(c), id, decision: text, taskId: 'T1', reqId: 'R1' })).toMatchObject({ ok: true });
  expect(plan(c).decisions.find((d) => d.id === id)).toMatchObject({ taskId: 'T1', reqId: 'R1', candidate: 'cand-1', stale: false });
  await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
  expect(plan(c).decisions.find((d) => d.id === id)).toMatchObject({ candidate: 'cand-1', stale: true });
  expect(renderPlan(plan(c))).toContain(`- decision ${id} (made on superseded candidate cand-1; reassess)`);
  await recordDecision({ ...lib(c), id, decision: `${text} (reassessed)`, taskId: 'T1', reqId: 'R1' });
  expect(plan(c).decisions.find((d) => d.id === id)).toMatchObject({ candidate: 'cand-2', stale: false });
  expect(renderPlan(plan(c))).not.toContain('made on superseded candidate');
}
describe('decisions are bound to task, requirement and candidate', () => {
  // V5-12 #93
  it('concurrency 1/4/8 decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('conc', 'use concurrency 4 for the default schedule');
  });
  // V5-12 #154
  it('native path performance decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('native', 'keep the deterministic native path for routing');
  });
  // V5-12 #215
  it('proof parity decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('parity', 'final delivery time measured on the same proof set');
  });
  // V5-13 #93
  it('canonical reuse decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('reuse', 'reuse the canonical helper instead of a new copy');
  });
  // V5-04 #154
  it('shared contract decision keeps task, requirement and candidate, also when recorded through the CLI', async () => {
    await decisionBound('contract', 'integrate the api contract before the ui lane');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-dec-')); tmp.push(root);
    const lines = []; const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
    await run('capture', 'Integrate the shared api contract.');
    const pf = path.join(root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'integrate', milestones: [{ id: 'A', title: 'contract' }] }));
    await run('plan', 'set', pf);
    await run('plan', 'candidate', 'cand-9', '2.0.0');
    await run('plan', 'decision', 'order', 'contract', 'first', '--task', 'T7', '--req', 'R3');
    expect(lines.join('\n')).toContain('decision order recorded');
    const st = readPlan(root, readActive(root).activeMissionId);
    expect(st.decisions.find((d) => d.id === 'order')).toMatchObject({ decision: 'contract first', taskId: 'T7', reqId: 'R3', candidate: 'cand-9', stale: false });
  });
});

// Work admitted under a controller lease keeps the generation that admitted it; after another session takes over,
// the old controller can no longer write and its earlier results stay attributed to it, not to the new controller.
async function attributable(op) {
  const c = await planned();
  const t0 = Date.now();
  expect(await acquireController({ ...lib(c), sessionKey: 's1', ttlMs: 60_000, now: t0 })).toMatchObject({ ok: true, generation: 1 });
  await addEvidence({ ...lib(c), kind: 'test', ref: `${op}-by-s1`, sessionKey: 's1' });
  await dispatchStart({ ...lib(c), sessionKey: 's1', engine: 'claude', toolUseId: `${op}-d1`, description: op });
  expect(await acquireController({ ...lib(c), sessionKey: 's2', ttlMs: 60_000, now: t0 + 61_000 })).toMatchObject({ ok: true, generation: 2, tookOver: true });
  expect(await addEvidence({ ...lib(c), kind: 'test', ref: `${op}-late-s1`, sessionKey: 's1' })).toMatchObject({ ok: false, controllerHeld: true });
  await addEvidence({ ...lib(c), kind: 'test', ref: `${op}-by-s2`, sessionKey: 's2' });
  const ev = plan(c).evidence;
  expect(ev.find((x) => x.ref === `${op}-by-s1`).by).toEqual({ session: 's1', generation: 1 });
  expect(ev.find((x) => x.ref === `${op}-by-s2`).by).toEqual({ session: 's2', generation: 2 });
  expect(ev.some((x) => x.ref === `${op}-late-s1`)).toBe(false);
  const d = goalStatus(c.projectRoot, c.missionId, 's1').dispatches.find((x) => x.toolUseId === `${op}-d1`);
  expect(d).toMatchObject({ controllerGeneration: 1, candidate: 'cand-1', description: op });
}
describe('in-flight work stays attributable to its original controller and operation', () => {
  // V5-12 #60
  it('baseline identity run keeps the admitting controller generation after a takeover', async () => { await attributable('baseline'); });
  // V5-12 #151
  it('native path benchmark keeps the admitting controller generation after a takeover', async () => { await attributable('native-bench'); });
  // V5-12 #212
  it('proof parity run keeps the admitting controller generation after a takeover', async () => { await attributable('parity'); });
  // V5-13 #90
  it('canonical reuse change keeps the admitting controller generation after a takeover', async () => { await attributable('reuse'); });
  // V5-04 #90
  it('readiness decomposition keeps the admitting controller generation after a takeover', async () => { await attributable('decompose'); });
  // V5-04 #151
  it('shared contract integration keeps the admitting controller generation after a takeover', async () => { await attributable('contract'); });
});

// What the adapter cannot observe is reported as UNKNOWN: a background process whose identity the host cannot read is
// never settled as dead or alive, and dispatch fields the host did not report are UNKNOWN in the schedule evidence.
async function unobservable(label) {
  const c = await setup();
  await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId: `${label}-d`, description: label });
  const blind = () => ({ exists: null, start: null });
  expect(await jobStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', taskId: `${label}-job`, command: 'yarn bench', pid: 4242, probe: blind })).toMatchObject({ ok: true, jobStarted: true });
  const row = jobLiveness({ ...lib(c), sessionKey: c.sessionKey, probe: blind }).find((j) => j.taskId === `${label}-job`);
  expect(row).toMatchObject({ status: 'running', liveness: 'unknown' });
  const rec = await reconcileJobs({ ...lib(c), sessionKey: c.sessionKey, probe: blind });
  expect(rec.find((j) => j.taskId === `${label}-job`)).toMatchObject({ liveness: 'unknown', settled: false });
  const sched = scheduleEvidence(lib(c));
  expect(sched.dispatchRows.find((r) => r.toolUseId === `${label}-d`)).toMatchObject({ lane: 'UNKNOWN', tier: 'UNKNOWN', endedAt: 'UNKNOWN' });
  expect(sched.unknown).toEqual(expect.arrayContaining(['lane (not recorded on some dispatches)', 'tier (not recorded on some dispatches)']));
}
describe('clear status for what an installed adapter cannot observe', () => {
  // V5-12 #95
  it('concurrency run: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('conc'); });
  // V5-12 #156
  it('native path run: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('native'); });
  // V5-12 #217
  it('final delivery timing: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('delivery'); });
  // V5-13 #95
  it('canonical reuse check: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('reuse'); });
  // V5-04 #95
  it('readiness work: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('ready'); });
  // V5-04 #156
  it('contract integration: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('contract'); });
});

// A material failure has an exact recovery ladder: retry while attempts remain, reassign at the attempt limit, then
// escalate; each rung is named in the next step and rendered plan.
async function recovery(kind) {
  const c = await planned();
  const fail = async (n) => { await startJob({ ...lib(c), jobId: `${kind}-${n}`, kind }); await endJob({ ...lib(c), jobId: `${kind}-${n}`, outcome: 'failure', ref: `exit 1 run ${n}` }); };
  await fail(1);
  expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry', job: { jobId: `${kind}-1`, status: 'failure' } });
  await fail(2);
  expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'reassign', job: { jobId: `${kind}-2` } });
  expect(renderPlan(plan(c))).toContain(`reassign ${kind} (${kind}-2 failure)`);
  await fail(3);
  expect(nextStep(plan(c)).strategy).toBe('escalate');
  expect(jobRecovery(plan(c), plan(c).jobs.at(-1))).toBe('escalate');
  await startJob({ ...lib(c), jobId: `${kind}-4`, kind });
  await endJob({ ...lib(c), jobId: `${kind}-4`, outcome: 'success', ref: 'ok' });
  expect(nextStep(plan(c)).kind).not.toBe('recover-job');
}
describe('exact recovery condition for a material failure', () => {
  // V5-12 #57
  it('baseline identity failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('baseline'); });
  // V5-13 #118
  it('managed retirement failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('retirement'); });
  // V5-13 #240
  it('final Lean acceptance failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('acceptance'); });
  // V5-04 #118
  it('assignment packet failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('assignment'); });
  // V5-04 #179
  it('heavy job failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('heavy-build'); });
});
