// V5-04 / V5-12 / V5-13 wave 8: what invalidates verified evidence (candidate, requirement revision, environment file
// content), unaffected verified work staying usable, unchanged evidence reused without a rerun, changes between a
// decision and its execution, handoff of a verified result or exact prerequisite, captured error/wait/recovery status
// and an inapplicable case recorded with its scope condition.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, publishDecision, setPlanBlocker,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { dispatchStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordDelayStart, recordDelayEnd, summarizeMissionDelays } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const check = (c) => closureCheck({ ...lib(c), sessionKey: c.sessionKey });
async function planned(gates = ['test']) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'verify' }], releaseGates: gates });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
// One requirement per text, each with a task on its own file, verified with the file hash bound to the evidence.
async function verifiedReqs(c, specs) {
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
async function invalidators(area) {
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
describe('what invalidates verified evidence after a candidate, requirement or environment change', () => {
  // V5-12 #76
  it('time sink trace: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('timesink'); });
  // V5-13 #76
  it('duplicate vs unique distinction: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('dup'); });
  // V5-13 #137
  it('removal equivalence proof: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('removal'); });
  // V5-13 #198
  it('no stale active copies: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('copies'); });
  // V5-13 #228
  it('final quality: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('quality'); });
  // V5-04 #198
  it('constrained RAM cases: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('ram'); });
});

// A material input change (edited paths) invalidates only the tasks that touch it; the other verified work stays
// verified and its requirement stays satisfied.
async function unaffected(area) {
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
describe('valid unaffected state remains usable when a material input changes', () => {
  // V5-12 #251
  it('comparator input change keeps the unrelated verified task verified', async () => { await unaffected('comparator'); });
  // V5-12 #274
  it('dependency graph input change keeps the unrelated verified task verified', async () => { await unaffected('graph'); });
  // V5-04 #251
  it('host limit input change keeps the unrelated verified task verified', async () => { await unaffected('limits'); });
  // V5-04 #320
  it('routing input change keeps the unrelated verified task verified', async () => { await unaffected('routing'); });
});

// Unchanged evidence is reused: the same result twice credits once, the bound file still matches so closure stays
// satisfied, and plan evidence on the same candidate keeps the gate met without a rerun.
async function reuse(area) {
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
describe('unchanged evidence is reused instead of rerun', () => {
  // V5-12 #158
  it('profiled boundary: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('profiled'); });
  // V5-12 #219
  it('integrated candidate: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('integrated'); });
  // V5-13 #97
  it('retained implementation: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('retained'); });
  // V5-13 #188
  it('build and pack: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('pack'); });
  // V5-04 #97
  it('ready queue: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('queue'); });
  // V5-04 #188
  it('result aggregation: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('aggregate'); });
});

// Decided on one input, executed on another: the job started for cand-1 becomes stale when the candidate changes before
// it ends, its success cannot satisfy the gate, and a later admission sees the reduced capability (cap) in force then.
async function changedBetween(area) {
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
describe('input or capability changes between decision and execution', () => {
  // V5-12 #50
  it('comparator workload: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('comparator'); });
  // V5-12 #233
  it('scoped engineering decision: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('bottleneck'); });
  // V5-04 #50
  it('worker launcher: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('launcher'); });
  // V5-04 #111
  it('director routing: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('director'); });
  // V5-04 #172
  it('resource pressure: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('pressure'); });
});

// Handoff to the next caller: either the verified results that establish the requirement (closure audit), or the exact
// outstanding prerequisite (plan blocker with its resume condition) when it is not yet verified.
async function handoff(area) {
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
describe('hands off a verified result or the precise outstanding prerequisite', () => {
  // V5-12 #78
  it('lifecycle spans: hands off verified results or the exact prerequisite', async () => { await handoff('lifecycle'); });
  // V5-12 #230
  it('engineering decision: hands off verified results or the exact prerequisite', async () => { await handoff('decision'); });
  // V5-13 #139
  it('existing suites: hands off verified results or the exact prerequisite', async () => { await handoff('suites'); });
  // V5-13 #200
  it('build and pack: hands off verified results or the exact prerequisite', async () => { await handoff('pack'); });
  // V5-13 #230
  it('npm consumer scope: hands off verified results or the exact prerequisite', async () => { await handoff('consumer'); });
  // V5-04 #78
  it('worker ledger: hands off verified results or the exact prerequisite', async () => { await handoff('ledger'); });
  // V5-04 #108
  it('director handoff: hands off verified results or the exact prerequisite', async () => { await handoff('director'); });
  // V5-04 #169
  it('resource pressure: hands off verified results or the exact prerequisite', async () => { await handoff('pressure'); });
  // V5-04 #200
  it('result aggregation: hands off verified results or the exact prerequisite', async () => { await handoff('aggregate'); });
});

// A job that cannot pass keeps its actual error text, the wait it hit is a measured interval with its reason, and the
// next step names the recovery for that job.
async function errorWait(area) {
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
describe('actual error, wait or recovery status when the passing outcome is not reached', () => {
  // V5-04 #311
  it('assignment packets: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('assign'); });
  // V5-04 #334
  it('worktree isolation: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('worktree'); });
  // V5-04 #357
  it('integration order: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('integrate'); });
  // V5-04 #380
  it('heavy-job budgeting: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('heavy'); });
});

// An inapplicable case is recorded as a cancelled requirement whose reason states the scope condition; closure reports
// it with that reason and does not demand evidence for it; a cancel without a reason is refused.
async function inapplicable(area, condition) {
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
describe('a genuinely inapplicable case is recorded with its actual scope condition', () => {
  // V5-12 #420
  it('proof parity: inapplicable case recorded with its scope condition', async () => { await inapplicable('parity', 'no released predecessor exists for this new command'); });
  // V5-04 #328
  it('worktree isolation: inapplicable case recorded with its scope condition', async () => { await inapplicable('worktree', 'single read-only task touches no files'); });
  // V5-04 #351
  it('shared contracts: inapplicable case recorded with its scope condition', async () => { await inapplicable('contracts', 'change has no cross-lane contract'); });
  // V5-04 #374
  it('heavy-job budgeting: inapplicable case recorded with its scope condition', async () => { await inapplicable('heavy', 'no heavy command in the task'); });
  // V5-04 #397
  it('sequential batching: inapplicable case recorded with its scope condition', async () => { await inapplicable('batching', 'only two targeted test files run'); });
  // V5-04 #420
  it('STOP and takeover: inapplicable case recorded with its scope condition', async () => { await inapplicable('takeover', 'single session, no controller lease held'); });
});
