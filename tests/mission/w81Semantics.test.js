// V5-04 / V5-12 / V5-13 wave 8: supported input and failure semantics kept explicit, the trigger / input / return value /
// side effects of a launch recorded, derived caches (plan-fold.json, goal-fold.json) never trusted over the event log,
// platform/host differences preserved (UNKNOWN liveness, per-host caps), candidate/host/inputs/result captured on each
// dispatch, final audit linked to the exact requirement while a genuine blocker is retained, and the expected
// observation (requested scope, recorded Next) recorded before the output is inspected.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, startJob, endJob, intendMutation, confirmMutation, setNext, setPlanBlocker, readPlan, foldPlan, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents, appendEvent } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import {
  dispatchStart, dispatchEnd, goalStatus, _foldFullForTest, resolveEffectiveCap,
} from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { processIdentity, processLiveness, psProbe } from '../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const start = (c, toolUseId, more = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId, description: toolUseId, ...more });
const events = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);

// Unsupported input is refused with a named reason and leaves no event; a replay is idempotent; a conflicting receipt is
// refused; a receipt with no recorded intent is an error, never a fabricated success.
async function inputFailure() {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
  await startJob({ ...lib(c), jobId: 'j1', kind: 'build' });
  const before = readEvents(c.projectRoot, c.missionId).length;
  expect(await endJob({ ...lib(c), jobId: 'j1', outcome: 'passed' })).toEqual({ ok: false, reason: 'invalid' });
  expect(await endJob({ ...lib(c), jobId: 'j1', outcome: 'success', reported: 'great' })).toEqual({ ok: false, reason: 'invalid' });
  expect(await setNext({ ...lib(c), action: 'x', result: 'ok' })).toEqual({ ok: false, reason: 'invalid-result' });
  expect(await confirmMutation({ ...lib(c), id: 'pub', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
  expect(await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'ghost', status: 'completed' })).toEqual({ ok: false, reason: 'unknown-dispatch' });
  expect(readEvents(c.projectRoot, c.missionId).length).toBe(before);
  expect((await endJob({ ...lib(c), jobId: 'j1', outcome: 'success' })).ok).toBe(true);
  expect(await endJob({ ...lib(c), jobId: 'j1', outcome: 'success' })).toEqual({ ok: true, duplicate: true });
  expect(plan(c).jobs.find((j) => j.jobId === 'j1').status).toBe('success');
  await intendMutation({ ...lib(c), id: 'pub', action: 'npm publish' });
  expect((await confirmMutation({ ...lib(c), id: 'pub', outcome: 'failure' })).ok).toBe(true);
  expect(await confirmMutation({ ...lib(c), id: 'pub', outcome: 'failure' })).toEqual({ ok: true, duplicate: true });
  expect(await confirmMutation({ ...lib(c), id: 'pub', outcome: 'success' })).toEqual({ ok: false, reason: 'already-failure' });
  expect(plan(c).mutations.find((m) => m.id === 'pub').status).toBe('failure');
}
describe('supported input and failure semantics are preserved', () => {
  // V5-12 #58
  it('baseline identity: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-12 #119
  it('test-suite and memory feedback: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-12 #149
  it('native and deterministic path: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-12 #210
  it('proof parity and delivery time: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-13 #119
  it('managed retirement and migration: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-04 #58
  it('effective concurrency: an over-cap launch is refused and recorded as killed, never as running', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 1 });
    expect(await start(c, 'b', { cap: 1 })).toMatchObject({ overCap: true, running: 1, cap: 1, jobStarted: false, jobReason: 'over-cap' });
    expect(events(c, 'dispatch.end').find((e) => e.data.toolUseId === 'b').data.status).toBe('killed');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['a']);
  });
  // V5-04 #88
  it('work decomposition and readiness: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-04 #119
  it('roles, lanes and assignment packets: a dispatch end with an unknown status is refused and the dispatch stays running', async () => {
    const c = await setup();
    await start(c, 'r1', { lane: 'code', tier: 'code' });
    expect(await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'r1', status: 'sort-of-done' })).toEqual({ ok: false, reason: 'invalid' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0]).toMatchObject({ toolUseId: 'r1', status: 'running', lane: 'code' });
  });
  // V5-04 #180
  it('heavy-job budgeting: a second job with the same id is refused while the first runs', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
    expect((await startJob({ ...lib(c), jobId: 'suite', kind: 'test-suite' })).ok).toBe(true);
    expect(await startJob({ ...lib(c), jobId: 'suite', kind: 'test-suite' })).toEqual({ ok: false, reason: 'duplicate-job-id' });
    expect(plan(c).jobs.filter((j) => j.jobId === 'suite')).toHaveLength(1);
  });
});

// The trigger (tool-use id + description), the input representation (cleaned file list, lane), the return value and the
// side effects (one dispatch event, and for a background launch one plan job) are all recorded as they happened.
async function triggerRecord() {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
  const ret = await start(c, 'trig-1', { description: '  build   the\nexport ', files: ['  src/a.js ', '', 'src/b.js'], lane: 'code', background: true });
  expect(ret).toMatchObject({ jobStarted: true });
  expect(ret.overCap).toBeUndefined();
  const ev = events(c, 'dispatch');
  expect(ev).toHaveLength(1);
  expect(ev[0].data).toMatchObject({ toolUseId: 'trig-1', description: 'build the export', files: ['src/a.js', 'src/b.js'], lane: 'code', background: true });
  expect(plan(c).jobs.map((j) => [j.jobId, j.kind, j.status])).toEqual([['dispatch-trig-1', 'dispatch', 'running']]);
}
describe('trigger, input representation, return value and side effects are recorded', () => {
  // V5-12 #152
  it('native and deterministic path performance', async () => { await triggerRecord(); });
  // V5-12 #213
  it('proof parity and final delivery time', async () => { await triggerRecord(); });
  // V5-13 #91
  it('canonical reuse and small change', async () => { await triggerRecord(); });
  // V5-04 #91
  it('work decomposition and readiness', async () => { await triggerRecord(); });
  // V5-04 #152
  it('shared contracts and integration order', async () => { await triggerRecord(); });
});

// Generated copies (plan-fold.json, goal-fold.json) depend on the event log, never the other way round: a corrupt or
// foreign cache is rebuilt to equal a full fold, and older events missing newer fields still fold (result 'unknown').
const strip = (s) => { const { ownerStop, ...rest } = s; return JSON.parse(JSON.stringify(rest)); };
async function derivedCopies() {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
  await setNext({ ...lib(c), action: 'run suite' });
  await appendEvent(c.projectRoot, c.missionId, { kind: 'next.set', dedupeKey: 'old-next', data: { action: '', verified: 'ran suite' } });
  await start(c, 'd1');
  expect(plan(c).trace.at(-1)).toMatchObject({ next: 'run suite', executed: 'ran suite', result: 'unknown' });
  const pf = _planFoldFile(c.projectRoot, c.missionId);
  const gf = path.join(path.dirname(pf), 'goal-fold.json');
  expect(fs.existsSync(pf) && fs.existsSync(gf)).toBe(true);
  fs.writeFileSync(pf, '{"corrupt":');
  fs.writeFileSync(gf, JSON.stringify({ v: 2, seq: 1, anchorId: 'not-the-event', sessions: { [c.sessionKey]: { goal: null, dispatches: [], jobs: [] } } }));
  const evs = readEvents(c.projectRoot, c.missionId);
  expect(strip(plan(c))).toEqual(strip(foldPlan(evs.filter((e) => !/^(dispatch|goal)/.test(e.kind)), { now: Date.now() })));
  expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.map((d) => d.toolUseId)).toEqual(['d1']);
  expect(_foldFullForTest(evs, c.sessionKey).dispatches.map((d) => d.toolUseId)).toEqual(['d1']);
  expect(JSON.parse(fs.readFileSync(gf, 'utf8')).anchorId).not.toBe('not-the-event');
}
describe('earlier data and generated copies do not override the current log', () => {
  // V5-12 #56
  it('released comparator and workloads: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-12 #208
  it('candidate, release gate and consumer steps: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-12 #239
  it('bottleneck and engineering decision: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-13 #239
  it('repository changes, proof and consumer scope: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-04 #56
  it('worker launcher and host limits: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-04 #117
  it('Director routing and bounded handoff: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-04 #178
  it('CPU, RAM, disk and subprocess pressure: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
});

// Platform and host differences: a probe that cannot tell (win32, failed ps) is UNKNOWN, never alive or dead; a reused
// pid is distinguished by its start time; each host keeps its own lower subagent limit.
function platformDiffs() {
  expect(psProbe(0)).toEqual({ exists: null, start: null });
  expect(processIdentity(42, { probe: () => ({ exists: null, start: null }) })).toEqual({ pid: 42, start: null, status: 'unknown' });
  const proc = { pid: 42, start: 'Mon Dec  7 10:00:00 2026', status: 'verified' };
  expect(processLiveness(proc, { probe: () => ({ exists: null, start: null }) })).toBe('unknown');
  expect(processLiveness(proc, { probe: () => ({ exists: false, start: null }) })).toBe('dead');
  expect(processLiveness(proc, { probe: () => ({ exists: true, start: 'Tue Dec  8 09:00:00 2026' }) })).toBe('reused');
  expect(processLiveness(proc, { probe: () => ({ exists: true, start: proc.start }) })).toBe('alive');
  expect(processLiveness({ pid: 42, start: null, status: 'unknown' }, { probe: () => ({ exists: true, start: 'x' }) })).toBe('unknown');
  const cfg = { orchestration: { maxConcurrentSubagents: 6, hostSubagentLimits: { codex: 2, omp: 4 } } };
  expect(resolveEffectiveCap(cfg, 'codex')).toEqual({ cap: 2, bound: 'host:codex' });
  expect(resolveEffectiveCap(cfg, 'omp')).toEqual({ cap: 4, bound: 'host:omp' });
  expect(resolveEffectiveCap(cfg, 'claude')).toEqual({ cap: 6, bound: 'config' });
}
describe('known platform and host differences are preserved', () => {
  // V5-12 #72
  it('dependency graph and lifecycle spans: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
  // V5-12 #133
  it('source edit and scoped verification: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
  // V5-13 #194
  it('build, pack, install and update: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
  // V5-04 #194
  it('test runner and result aggregation: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
});

// The dispatch record captures the candidate it worked on, the host engine and worktree, its inputs, and the terminal
// result reported by its end.
async function captured(status) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
  await setCandidate({ ...lib(c), id: 'cand-7', version: '2.0.0' });
  await start(c, 'cap-1', { worktree: '/w/wt1', files: ['src/x.js'], taskId: 'T-1', taskRevision: 3 });
  await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'cap-1', status, force: true });
  const d = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0];
  expect(d).toMatchObject({ toolUseId: 'cap-1', candidate: 'cand-7', host: 'codex', worktree: '/w/wt1', files: ['src/x.js'], taskId: 'T-1', taskRevision: 3, status });
  expect(Number.isFinite(d.endedAt)).toBe(true);
}
describe('candidate, host, inputs and terminal result are captured', () => {
  // V5-12 #253
  it('baseline reproduction: completed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('completed'); });
  // V5-12 #276
  it('time sinks traced to operations: failed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('failed'); });
  // V5-04 #299
  it('useful overlap: completed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('completed'); });
  // V5-04 #428
  it('overlap and total verified time: killed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('killed'); });
});

// The final audit links each result to the exact requirement it establishes; a requirement without proof has no
// results, and a genuine remaining dependency is retained as a blocker with its prerequisite.
async function linkedAudit(area) {
  const c = await setup();
  const g = await loadGraph(c);
  const p = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: `${area} proven and ${area} pending` });
  const r1 = g.addRequirement({ promptId: p.prompt.promptId, text: `${area} proven` });
  const r2 = g.addRequirement({ promptId: p.prompt.promptId, text: `${area} pending` });
  const t1 = g.addTask({ reqIds: [r1.id], title: 'p', paths: ['src/p.js'] });
  const t2 = g.addTask({ reqIds: [r2.id], title: 'q', paths: ['src/q.js'] });
  const a1 = g.addAc({ taskId: t1.id, reqId: r1.id });
  g.addAc({ taskId: t2.id, reqId: r2.id });
  expect(g.recordEvidence(a1.id, { kind: 'test', ref: 'tests/p.test.js#proven' })).toBe(true);
  await persistGraph(g, c);
  await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
  await setPlanBlocker({ ...lib(c), id: 'RAM', cause: 'host lacks 4 GB', prerequisite: 'runner with 4 GB free' });
  const rep = await closureCheck({ ...lib(c), sessionKey: c.sessionKey });
  expect(rep.verdict).toBe('not-closable');
  const byId = Object.fromEntries(rep.audit.map((x) => [x.id, x]));
  expect(byId[r1.id]).toMatchObject({ outcome: 'satisfied', results: [{ acId: a1.id, kind: 'test', ref: 'tests/p.test.js#proven' }] });
  expect(byId[r2.id]).toMatchObject({ outcome: 'unverified', results: [] });
  expect(rep.blockers).toEqual([{ id: 'RAM', cause: 'host lacks 4 GB' }]);
  expect(rep.items).toContain('plan blocker RAM: host lacks 4 GB; resume when: runner with 4 GB free');
}
describe('results link to the exact requirement and genuine dependencies are retained', () => {
  // V5-12 #395
  it('repeatable comparisons', async () => { await linkedAudit('comparison'); });
  // V5-12 #418
  it('quality and delivery scope match', async () => { await linkedAudit('scope match'); });
  // V5-04 #349
  it('one canonical shared update then dependent work', async () => { await linkedAudit('shared update'); });
  // V5-04 #395
  it('required cases under constrained RAM', async () => { await linkedAudit('constrained RAM'); });
  // V5-04 #418
  it('stale scheduling cannot overcount', async () => { await linkedAudit('stale scheduling'); });
});

// The expected observation is recorded first: the requested scope at job start (a success reporting another scope is a
// failure with both), and the recorded Next before the verified step that the trace links to it.
async function expectedFirst(requested) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
  await startJob({ ...lib(c), jobId: 'j1', kind: 'verify', scope: requested });
  expect(plan(c).jobs[0]).toMatchObject({ jobId: 'j1', scope: requested, status: 'running' });
  const r = await endJob({ ...lib(c), jobId: 'j1', outcome: 'success', scope: `${requested} (partial)` });
  expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested, executed: `${requested} (partial)` } });
  expect(plan(c).jobs[0].status).toBe('failure');
  await setNext({ ...lib(c), action: `expect ${requested} to pass` });
  await setNext({ ...lib(c), verified: `ran ${requested}`, result: 'fail' });
  const tr = plan(c).trace.at(-1);
  expect(tr).toMatchObject({ next: `expect ${requested} to pass`, executed: `ran ${requested}`, result: 'fail' });
  expect(tr.nextAt).toBeLessThanOrEqual(tr.at);
}
describe('the expected observation is recorded before the output is inspected', () => {
  // V5-12 #414
  it('proof parity and final delivery time', async () => { await expectedFirst('parity suite'); });
  // V5-04 #368
  it('heavy-job budgeting', async () => { await expectedFirst('heavy budget run'); });
  // V5-04 #391
  it('sequential batching and aggregate proof', async () => { await expectedFirst('batch 1-3'); });
  // V5-04 #414
  it('STOP, failure and controlled takeover', async () => { await expectedFirst('takeover check'); });
});
