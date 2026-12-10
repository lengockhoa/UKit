// V5-04 / V5-12 / V5-13 wave 8: distinct task outcomes, candidate-scoped results that must be reconciled before use,
// missing observations kept visible with an exact prerequisite, intended vs observed effect counts, ready work while a
// job runs, effects held open until observed, and receipt/result/scope reconciliation before finalizing.
// Shared helpers for the w81PlanStates*.test.js parts.
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, confirmMutation, setPlanBlocker,
  readPlan, nextStep, reconcile, renderPlan, publishDecision, explainMissing, recordRelease,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { continuationEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { expect } from 'vitest';

export { cleanRoots, setup, loadGraph, persistGraph, setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, confirmMutation, setPlanBlocker, readPlan, nextStep, reconcile, renderPlan, publishDecision, explainMissing, recordRelease, closureCheck, recordPrompt, readEvents, continuationEfficiency, dispatchStart, dispatchEnd };

export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
export async function planned(milestones = [{ id: 'A', title: 'build' }, { id: 'B', title: 'verify' }], gates = ['test', 'review']) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones, releaseGates: gates });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
export async function graphWithTask(c, text = 'implement the feature') {
  const r = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  return { g, rq, t, ac };
}
export const check = (c) => closureCheck({ ...lib(c), sessionKey: c.sessionKey });

export async function mismatch(kind) {
  const c = await planned();
  await startJob({ ...lib(c), jobId: `j-${kind}`, kind });
  const r = await endJob({ ...lib(c), jobId: `j-${kind}`, outcome: 'success', ref: 'ok', candidate: 'cand-0' });
  expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-0' } });
  const job = plan(c).jobs.find((j) => j.jobId === `j-${kind}`);
  expect(job.status).toBe('failure');
  expect(job.candidateMismatch).toEqual({ requested: 'cand-1', executed: 'cand-0' });
  const rec = reconcile(plan(c), { candidate: 'cand-0' });
  expect(rec.mismatches).toEqual(['candidate changed (cand-1 -> cand-0)']);
  expect(rec.actions[0]).toMatch(/become stale; rerun required verification\/review/);
}

// A missing authentic observation: the 'UNKNOWN' result is refused as evidence, the AC stays unverified and the plan
// blocker carries the exact prerequisite into the closure report and the next step.
export async function missingObservation(area, prerequisite) {
  const c = await planned();
  const { g, ac } = await graphWithTask(c, `measure ${area}`);
  expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'UNKNOWN: no live run' })).toBe(false);
  expect(g.lastRejection).toBe('unavailable-evidence');
  expect(g.state.acs[ac.id].status).not.toBe('verified');
  await persistGraph(g, c);
  await setPlanBlocker({ ...lib(c), id: 'OBS', cause: `no authentic ${area} observation`, prerequisite });
  const cl = await check(c);
  expect(cl.verdict).toBe('not-closable');
  expect(cl.items).toContain(`plan blocker OBS: no authentic ${area} observation; resume when: ${prerequisite}`);
  expect(cl.items.some((i) => /no verified AC evidence/.test(i))).toBe(true);
  expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'OBS', prerequisite }] });
  return c;
}
// The receipt's executed scope is compared with the requested scope before the job is finalized as a success.
export async function scopeCheck(kind, requested, executed) {
  const c = await planned();
  await startJob({ ...lib(c), jobId: 'j1', kind, scope: requested });
  const r = await endJob({ ...lib(c), jobId: 'j1', outcome: 'success', ref: 'receipt', scope: executed });
  expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested, executed } });
  const st = plan(c);
  expect(st.jobs[0].status).toBe('failure');
  expect(nextStep(st)).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
  await startJob({ ...lib(c), jobId: 'j2', kind, scope: requested });
  await endJob({ ...lib(c), jobId: 'j2', outcome: 'success', ref: 'receipt' });
  expect(plan(c).jobs[1]).toMatchObject({ status: 'success', executedScope: 'unknown' }); // no reported scope: not claimed as the requested one
}
