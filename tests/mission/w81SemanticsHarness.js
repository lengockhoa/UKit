// V5-04 / V5-12 / V5-13 wave 8: supported input and failure semantics kept explicit, the trigger / input / return value /
// side effects of a launch recorded, derived caches (plan-fold.json, goal-fold.json) never trusted over the event log,
// platform/host differences preserved (UNKNOWN liveness, per-host caps), candidate/host/inputs/result captured on each
// dispatch, final audit linked to the exact requirement while a genuine blocker is retained, and the expected
// observation (requested scope, recorded Next) recorded before the output is inspected.
// Shared helpers for the w81Semantics*.test.js parts.
import fs from 'node:fs';
import path from 'node:path';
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
import { expect } from 'vitest';

export { fs, path, cleanRoots, setup, loadGraph, persistGraph, setPlan, setCandidate, startJob, endJob, intendMutation, confirmMutation, setNext, setPlanBlocker, readPlan, foldPlan, _planFoldFile, recordPrompt, readEvents, appendEvent, closureCheck, dispatchStart, dispatchEnd, goalStatus, _foldFullForTest, resolveEffectiveCap, processIdentity, processLiveness, psProbe };

export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export const start = (c, toolUseId, more = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId, description: toolUseId, ...more });
export const events = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);

// Unsupported input is refused with a named reason and leaves no event; a replay is idempotent; a conflicting receipt is
// refused; a receipt with no recorded intent is an error, never a fabricated success.
export async function inputFailure() {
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
// The trigger (tool-use id + description), the input representation (cleaned file list, lane), the return value and the
// side effects (one dispatch event, and for a background launch one plan job) are all recorded as they happened.
export async function triggerRecord() {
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
// Generated copies (plan-fold.json, goal-fold.json) depend on the event log, never the other way round: a corrupt or
// foreign cache is rebuilt to equal a full fold, and older events missing newer fields still fold (result 'unknown').
export const strip = (s) => { const { ownerStop, ...rest } = s; return JSON.parse(JSON.stringify(rest)); };
export async function derivedCopies() {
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
// Platform and host differences: a probe that cannot tell (win32, failed ps) is UNKNOWN, never alive or dead; a reused
// pid is distinguished by its start time; each host keeps its own lower subagent limit.
export function platformDiffs() {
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
// The dispatch record captures the candidate it worked on, the host engine and worktree, its inputs, and the terminal
// result reported by its end.
export async function captured(status) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
  await setCandidate({ ...lib(c), id: 'cand-7', version: '2.0.0' });
  await start(c, 'cap-1', { worktree: '/w/wt1', files: ['src/x.js'], taskId: 'T-1', taskRevision: 3 });
  await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'cap-1', status, force: true });
  const d = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0];
  expect(d).toMatchObject({ toolUseId: 'cap-1', candidate: 'cand-7', host: 'codex', worktree: '/w/wt1', files: ['src/x.js'], taskId: 'T-1', taskRevision: 3, status });
  expect(Number.isFinite(d.endedAt)).toBe(true);
}
// The final audit links each result to the exact requirement it establishes; a requirement without proof has no
// results, and a genuine remaining dependency is retained as a blocker with its prerequisite.
export async function linkedAudit(area) {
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
// The expected observation is recorded first: the requested scope at job start (a success reporting another scope is a
// failure with both), and the recorded Next before the verified step that the trace links to it.
export async function expectedFirst(requested) {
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
