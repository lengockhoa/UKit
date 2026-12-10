// V5-04 / V5-12 / V5-13 wave 8: what invalidates verified evidence (candidate, requirement revision, environment file
// content), unaffected verified work staying usable, unchanged evidence reused without a rerun, changes between a
// decision and its execution, handoff of a verified result or exact prerequisite, captured error/wait/recovery status
// and an inapplicable case recorded with its scope condition.
// Shared helpers for the w81Invalidation*.test.js parts.
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, publishDecision, setPlanBlocker,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { dispatchStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordDelayStart, recordDelayEnd, summarizeMissionDelays } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';
import { expect } from 'vitest';

export { fs, path, cleanRoots, setup, loadGraph, persistGraph, setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, publishDecision, setPlanBlocker, closureCheck, recordPrompt, dispatchStart, recordDelayStart, recordDelayEnd, summarizeMissionDelays };

export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export const check = (c) => closureCheck({ ...lib(c), sessionKey: c.sessionKey });
export async function planned(gates = ['test']) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'verify' }], releaseGates: gates });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
// One requirement per text, each with a task on its own file, verified with the file hash bound to the evidence.
export async function verifiedReqs(c, specs) {
  const g = await loadGraph(c);
  const out = [];
  for (const { text, file } of specs) {
    fs.mkdirSync(path.dirname(path.join(c.projectRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, file), `// ${text}\n`);
    const r = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: text, paths: [file] });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: `${file}#test`, files: [file] })).toBe(true);
    out.push({ rq, t, ac, file });
  }
  await persistGraph(g, c);
  return out;
}

// Three named invalidators: a new candidate (plan evidence stale), a requirement revision of the task
// (closure: revision-changed) and an environment change to a bound file (closure: stale with that file).
export async function invalidators(area) {
  const c = await planned();
  await addEvidence({ ...lib(c), kind: 'test', ref: `${area}.json` });
  expect(plan(c).evidence[0].stale).toBe(false);
  await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' });
  expect(plan(c).evidence[0]).toMatchObject({ stale: true, candidate: 'cand-1' });
  const [a, b] = await verifiedReqs(c, [{ text: `${area} rule one`, file: 'src/one.js' }, { text: `${area} rule two`, file: 'src/two.js' }]);
  expect((await check(c)).verdict).toBe('closable');
  const g = await loadGraph(c);
  g.apply('task.revise', { id: a.t.id, key: 'steer', promptId: 'P-9', reqIds: [] });
  await persistGraph(g, c);
  fs.writeFileSync(path.join(c.projectRoot, b.file), '// edited by the environment\n');
  const rep = await check(c);
  expect(rep.verdict).toBe('not-closable');
  expect(rep.stale).toEqual(expect.arrayContaining([{ id: a.rq.id, files: [], reason: 'revision-changed' }, { id: b.rq.id, files: [b.file] }]));
}
// A material input change (edited paths) invalidates only the tasks that touch it; the other verified work stays
// verified and its requirement stays satisfied.
export async function unaffected(area) {
  const c = await setup();
  const [a, b] = await verifiedReqs(c, [{ text: `${area} changed part`, file: 'src/changed.js' }, { text: `${area} untouched part`, file: 'lib/kept.js' }]);
  const g = await loadGraph(c);
  expect(g.invalidateByPaths(['src/changed.js'])).toEqual([a.t.id]);
  await persistGraph(g, c);
  const g2 = await loadGraph(c);
  expect(g2.state.tasks[b.t.id].status).toBe('verified');
  expect(g2.state.acs[b.ac.id].status).toBe('verified');
  expect(g2.state.tasks[a.t.id].status).toBe('invalidated');
  expect(g2.isComplete().missing).toEqual([a.rq.id]);
  expect((await check(c)).audit.find((x) => x.id === b.rq.id)).toMatchObject({ outcome: 'satisfied' });
}
// Unchanged evidence is reused: the same result twice credits once, the bound file still matches so closure stays
// satisfied, and plan evidence on the same candidate keeps the gate met without a rerun.
export async function reuse(area) {
  const c = await planned();
  const [a] = await verifiedReqs(c, [{ text: `${area} behaviour`, file: 'src/x.js' }]);
  const g = await loadGraph(c);
  expect(g.recordEvidence(a.ac.id, { kind: 'test', ref: 'src/x.js#test', files: ['src/x.js'] })).toBe(true);
  expect(g.state.acs[a.ac.id].evidence).toHaveLength(1);
  const rep = await check(c);
  expect(rep.verdict).toBe('closable');
  expect(rep.audit[0]).toMatchObject({ outcome: 'satisfied', results: [{ acId: a.ac.id, kind: 'test', ref: 'src/x.js#test' }] });
  await addEvidence({ ...lib(c), kind: 'test', ref: `${area}.json` });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' }); // same candidate re-declared: nothing changed
  expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
}
// Decided on one input, executed on another: the job started for cand-1 becomes stale when the candidate changes before
// it ends, its success cannot satisfy the gate, and a later admission sees the reduced capability (cap) in force then.
export async function changedBetween(area) {
  const c = await planned();
  await startJob({ ...lib(c), jobId: `${area}-j`, kind: 'test' });
  await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' });
  await endJob({ ...lib(c), jobId: `${area}-j`, outcome: 'success', ref: 'ok' });
  expect(plan(c).jobs[0]).toMatchObject({ candidate: 'cand-1', stale: true, status: 'success' });
  expect(nextStep(plan(c)).kind).toBe('milestone');
  const s = (id, cap) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId: id, description: id, background: true, cap });
  expect((await s(`${area}-1`, 2)).overCap).toBeUndefined();
  expect(await s(`${area}-2`, 1)).toMatchObject({ overCap: true, running: 1, cap: 1 });
}
// Handoff to the next caller: either the verified results that establish the requirement (closure audit), or the exact
// outstanding prerequisite (plan blocker with its resume condition) when it is not yet verified.
export async function handoff(area) {
  const c = await planned();
  const [a] = await verifiedReqs(c, [{ text: `${area} verified part`, file: 'src/v.js' }]);
  let rep = await check(c);
  expect(rep.audit).toEqual([{ id: a.rq.id, promptId: a.rq.promptId, outcome: 'satisfied', results: [{ acId: a.ac.id, kind: 'test', ref: 'src/v.js#test', taskRevision: 1 }] }]);
  await setPlanBlocker({ ...lib(c), id: 'PRE', cause: `${area} result not yet verified`, prerequisite: `${area} suite passes on cand-1` });
  rep = await check(c);
  expect(rep.verdict).toBe('not-closable');
  expect(rep.items).toContain(`plan blocker PRE: ${area} result not yet verified; resume when: ${area} suite passes on cand-1`);
  expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'PRE', prerequisite: `${area} suite passes on cand-1` }] });
}
// A job that cannot pass keeps its actual error text, the wait it hit is a measured interval with its reason, and the
// next step names the recovery for that job.
export async function errorWait(area) {
  const c = await planned();
  await recordDelayStart({ ...lib(c), id: `${area}-wait`, reason: 'approval', note: 'waiting for permission' });
  await startJob({ ...lib(c), jobId: `${area}-j`, kind: area });
  await endJob({ ...lib(c), jobId: `${area}-j`, outcome: 'failure', ref: 'Error: ENOMEM in worker 3' });
  await recordDelayEnd({ ...lib(c), id: `${area}-wait` });
  expect(plan(c).jobs[0]).toMatchObject({ status: 'failure', ref: 'Error: ENOMEM in worker 3' });
  const d = summarizeMissionDelays(c.projectRoot, c.missionId);
  expect(d.intervals).toEqual([expect.objectContaining({ id: `${area}-wait`, reason: 'approval' })]);
  expect(Number.isFinite(d.intervals[0].ms)).toBe(true);
  expect(d.openIntervals).toBe(0);
  expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry', job: { jobId: `${area}-j`, status: 'failure' } });
}
// An inapplicable case is recorded as a cancelled requirement whose reason states the scope condition; closure reports
// it with that reason and does not demand evidence for it; a cancel without a reason is refused.
export async function inapplicable(area, condition) {
  const c = await setup();
  const [a, b] = await verifiedReqs(c, [{ text: `${area} applicable part`, file: 'src/a.js' }, { text: `${area} other host part`, file: 'src/b.js' }]);
  const g = await loadGraph(c);
  const r = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: `${area} inapplicable part` });
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: `${area} inapplicable part` });
  g.addTask({ reqIds: [rq.id], title: 'n/a', paths: ['src/n.js'] });
  expect(g.cancelRequirement(rq.id, '')).toBe(false); // a reason (the scope condition) is required
  expect(g.cancelRequirement(rq.id, `inapplicable: ${condition}`)).toBe(true);
  await persistGraph(g, c);
  const rep = await check(c);
  expect(rep.cancelled).toEqual([{ id: rq.id, reason: `inapplicable: ${condition}` }]);
  expect(rep.verdict).toBe('closable');
  expect(rep.audit.map((x) => x.id)).toEqual([a.rq.id, b.rq.id]);
}
