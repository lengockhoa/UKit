// V5-04 / V5-12 / V5-13 wave 8: decisions bound to task, requirement and candidate (stale after a candidate change),
// in-flight work attributable to its original controller generation, clear UNKNOWN status for what an adapter cannot
// observe, and an exact recovery ladder (retry -> reassign -> escalate) for a material job failure.
// Shared helpers for the w81DecisionBinding*.test.js parts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, recordDecision, readPlan, nextStep, renderPlan, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, goalStatus, jobStart, jobLiveness, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { expect } from 'vitest';

export { fs, os, path, cleanRoots, setup, setPlan, setCandidate, addEvidence, startJob, endJob, recordDecision, readPlan, nextStep, renderPlan, jobRecovery, acquireController, dispatchStart, goalStatus, jobStart, jobLiveness, reconcileJobs, scheduleEvidence, readActive, runMission };

export const tmp = [];
export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export async function planned(gates = ['test']) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }], releaseGates: gates });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}

// A decision records the task, requirement and candidate it was made on; a later candidate marks it stale and the
// rendered plan asks to reassess it, while a decision made on the current candidate stays valid.
export async function decisionBound(id, text) {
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
// Work admitted under a controller lease keeps the generation that admitted it; after another session takes over,
// the old controller can no longer write and its earlier results stay attributed to it, not to the new controller.
export async function attributable(op) {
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
// What the adapter cannot observe is reported as UNKNOWN: a background process whose identity the host cannot read is
// never settled as dead or alive, and dispatch fields the host did not report are UNKNOWN in the schedule evidence.
export async function unobservable(label) {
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
// A material failure has an exact recovery ladder: retry while attempts remain, reassign at the attempt limit, then
// escalate; each rung is named in the next step and rendered plan.
export async function recovery(kind) {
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
