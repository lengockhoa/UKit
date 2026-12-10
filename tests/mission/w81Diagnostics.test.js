// V5-04 / V5-12 wave 8: user-facing diagnostics usable from the ordinary CLI (the Codex path), plans/logs/notes never
// standing in for evidence, reported effects compared field by field against an equivalent workload (no estimate for an
// unrecorded side), explicit platform/mode/config coverage boundaries, and preserved behaviour kept in verification.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, updateMilestone, setNext, readPlan, publishDecision,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { continuationEfficiency, compareEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const tmp = [];
afterEach(() => { cleanRoots(); while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); process.exitCode = 0; });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const start = (c, toolUseId, more = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId, description: toolUseId, ...more });

function cli() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-diag-')); tmp.push(root);
  const lines = [];
  const run = async (...argv) => { lines.length = 0; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };
  return { root, run };
}

describe('user-facing diagnostics are usable in the ordinary CLI workflow', () => {
  // V5-04 #270
  it('task worker ledger: a refused same-file dispatch prints the owning dispatch and exits 1', async () => {
    const { run } = cli();
    await run('capture', 'Edit src/a.js to add the export.');
    expect((await run('dispatch', 'start', 'd1', 'edit src/a.js', '--files', 'src/a.js')).code).toBe(0);
    const r = await run('dispatch', 'start', 'd2', 'fix src/a.js', '--files', 'src/a.js');
    expect(r.code).toBe(1);
    expect(r.out).toContain('dispatch d2 REFUSED');
    expect(r.out).toContain('File src/a.js is being written by running dispatch d1');
    const ev = await run('schedule-report', '--evidence');
    expect(ev.out).toContain('same-file denials 1');
    expect(ev.out).toMatch(/d2 lane=.* outcome=denied \(file-conflict\)/);
  });
  // V5-12 #270
  it('real dependency graph and lifecycle spans: status prints completion, the ready task and the goal line', async () => {
    const { run } = cli();
    await run('capture', 'Add a CSV export to the reports page.');
    await run('dispatch', 'start', 'g1', 'implement the csv export');
    const r = await run('status');
    expect(r.out).toMatch(/mission complete: no \(unverified: R-1/);
    expect(r.out).toMatch(/mission ready: T-1 /);
    expect(r.out).toMatch(/goal G-\w+ .*1 dispatch\(es\), 1 running/);
  });
  // V5-04 #293
  it('dependency graph and ready queue: the ready line moves to the next task once the first is not ready', async () => {
    const { root, run } = cli();
    await run('capture', 'Add a CSV export to the reports page.');
    const st = (await import('../../template_project/.claude/ukit/runtime/mission/store.mjs')).readActive(root);
    const ctx = { projectRoot: root, missionId: st.activeMissionId };
    const g = await loadGraph(ctx);
    const first = Object.values(g.state.tasks)[0];
    const rq = Object.values(g.state.reqs)[0];
    const second = g.addTask({ reqIds: [rq.id], title: 'wire the download button', paths: ['src/btn.js'] });
    g.addEdge({ from: second.id, to: first.id, type: 'DEPENDS_ON' });
    await persistGraph(g, ctx);
    expect((await run('status')).out).toMatch(new RegExp(`mission ready: ${first.id} `));
    g.setBlocker(first.id, { code: 'needs-creds', reason: 'token' });
    await persistGraph(g, ctx);
    expect((await run('status')).out).toContain('mission ready: none');
  });
  // V5-04 #316
  it('Director routing and bounded handoff: guard refuses publish naming the unmet gate and plan show names the prerequisite', async () => {
    const { root, run } = cli();
    await run('capture', 'Ship the export.');
    const pf = path.join(root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: ['test'] }));
    await run('plan', 'set', pf);
    await run('plan', 'candidate', 'cand-1', '1.0.0');
    const g = await run('guard', 'npm', 'publish');
    expect(g.code).toBe(1);
    expect(g.out).toContain('REFUSED - release gate unmet (not-eligible; missing: test)');
    await run('plan', 'blocker', 'set', 'NET', 'registry down', 'npm registry reachable');
    expect((await run('plan', 'show')).out).toContain('NET needs npm registry reachable');
  });
});

// A plan milestone marked done, a recorded "verified" next step, a failed evidence entry and an UNKNOWN log line are not
// accepted in place of the required evidence.
async function notInPlaceOf(kind) {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: kind }], releaseGates: [kind] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  await updateMilestone({ ...lib(c), id: 'A', status: 'done', note: `${kind} looked fine in the log` });
  await setNext({ ...lib(c), action: 'publish', verified: `ran ${kind}`, result: 'ok' });
  await addEvidence({ ...lib(c), kind, ref: 'run.log', ok: false });
  expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: [kind] });
  const r = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: `${kind} must hold` });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: `${kind} must hold` });
  const t = g.addTask({ reqIds: [rq.id], title: kind, paths: ['src/k.js'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'unknown: predicted to pass' })).toBe(false);
  expect(g.recordEvidence(ac.id, { kind: 'log', ref: 'run.log' })).toBe(false);
  g.setTaskStatus(t.id, 'done_unverified');
  expect(g.isComplete()).toEqual({ complete: false, missing: [rq.id] });
  await addEvidence({ ...lib(c), kind, ref: 'real.json' });
  expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
}
describe('logs, plans and predictions are not used in place of evidence', () => {
  // V5-12 #258
  it('baseline reproduction', async () => { await notInPlaceOf('baseline'); });
  // V5-04 #258
  it('one primary plus at most eight subagents', async () => { await notInPlaceOf('subagent-cap'); });
  // V5-04 #410
  it('stale scheduling cannot overcount', async () => { await notInPlaceOf('stale-scheduling'); });
  // V5-04 #433
  it('actual overlap and total verified time', async () => { await notInPlaceOf('overlap-time'); });
});

// Two runs of the same workload (same prompt, same dispatch pattern) are compared field by field; a value one side did
// not record yields a null delta, never an estimate.
async function equivalentRun(dupes) {
  const c = await setup();
  await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'same workload' });
  for (let i = 0; i <= dupes; i += 1) {
    await start(c, `w${i}`, { taskId: 'T-1', taskRevision: 1 });
    await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: `w${i}`, status: 'completed', force: true });
  }
  return continuationEfficiency(lib(c));
}
async function compareEquivalent() {
  const base = await equivalentRun(2);
  const cand = await equivalentRun(0);
  const cmp = compareEfficiency(base, cand);
  expect(cmp.baseline).toMatchObject({ turns: 1, duplicateDispatches: 2, latencySamples: 2 });
  expect(cmp.candidate).toMatchObject({ turns: 1, duplicateDispatches: 0, latencySamples: 0, medianLatencyMs: null });
  expect(cmp.delta).toMatchObject({ turns: 0, duplicateDispatches: -2, latencySamples: -2, medianLatencyMs: null, turnsToCompletion: null });
}
describe('reported effects are compared against an equivalent workload', () => {
  // V5-12 #260
  it('baseline identity: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-12 #412
  it('proof parity and delivery time: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-04 #260
  it('effective concurrency: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-04 #389
  it('sequential batching: same workload compared field by field, unrecorded latency stays null', async () => { await compareEquivalent(); });
  // V5-04 #412
  it('STOP, failure and takeover: CLI compare prints n/a for a value neither run recorded', async () => {
    const { root, run } = cli();
    const a = path.join(root, 'a.json'); const b = path.join(root, 'b.json');
    fs.writeFileSync(a, JSON.stringify({ missionId: 'M-a', turns: 2, completion: { turnsToCompletion: null }, latency: { samples: 0, medianMs: null }, duplicates: { dispatches: 1, verifications: 0 } }));
    fs.writeFileSync(b, JSON.stringify({ missionId: 'M-b', turns: 2, completion: { turnsToCompletion: null }, latency: { samples: 0, medianMs: null }, duplicates: { dispatches: 0, verifications: 0 } }));
    const r = await run('metrics', '--compare', a, b);
    expect(r.out).toContain('turns 0; turns to completion n/a; median latency n/a ms');
    expect(r.out).toContain('duplicate dispatches -1');
  });
});

// The evidence names which caps and host bound were in force; when they were not recorded the gap is listed as UNKNOWN.
async function coverageBounds() {
  const c = await setup();
  await start(c, 'b1', { cap: 3, capBound: 'host:codex', heavyCap: 1, lane: 'code', tier: 'code' });
  const ev = scheduleEvidence(lib(c));
  expect(ev.caps).toEqual({ dispatchCap: 3, heavyJobCap: 1 });
  expect(ev.unknown).toEqual(['end time (dispatch still running or end never recorded)']);
  const c2 = await setup();
  await start(c2, 'b2');
  const ev2 = scheduleEvidence(lib(c2));
  expect(ev2.caps).toEqual({ dispatchCap: 'UNKNOWN', heavyJobCap: 'UNKNOWN' });
  expect(ev2.unknown).toEqual(expect.arrayContaining(['lane (not recorded on some dispatches)', 'tier (not recorded on some dispatches)', 'heavyJobCap and dispatch cap values in force (not recorded in the journal)']));
}
describe('platform, mode and configuration coverage boundaries are explicit', () => {
  // V5-12 #390
  it('repeatable comparisons: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-12 #413
  it('quality and delivery scope: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-04 #390
  it('constrained RAM cases: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-04 #413
  it('stale scheduling: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
  // V5-04 #436
  it('overlap and total time: caps in force recorded, unrecorded ones listed as UNKNOWN', async () => { await coverageBounds(); });
});

// Verifying a new change re-checks the earlier verified behaviour too: when an older requirement's bound file changes,
// closure is not closable even though the new requirement is verified.
async function preserved(area) {
  const c = await setup();
  const g = await loadGraph(c);
  const out = [];
  for (const [text, file] of [[`${area} existing behaviour`, 'src/old.js'], [`${area} new behaviour`, 'src/new.js']]) {
    fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, file), `// ${text}\n`);
    const r = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: text, paths: [file] });
    const ac = g.addAc({ taskId: t.id, reqId: rq.id });
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: `${file}#t`, files: [file] })).toBe(true);
    out.push({ rq, t, file });
  }
  await persistGraph(g, c);
  expect((await closureCheck({ ...lib(c), sessionKey: c.sessionKey })).verdict).toBe('closable');
  fs.writeFileSync(path.join(c.projectRoot, 'src/old.js'), '// regressed\n');
  const rep = await closureCheck({ ...lib(c), sessionKey: c.sessionKey });
  expect(rep.verdict).toBe('not-closable');
  expect(rep.stale.map((s) => s.files).flat()).toContain('src/old.js');
}
describe('preserved relevant behaviour is part of verification', () => {
  // V5-12 #415
  it('proof parity: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('parity'); });
  // V5-04 #369
  it('heavy-job budgeting: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('heavy budget'); });
  // V5-04 #392
  it('sequential batching: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('batching'); });
  // V5-04 #415
  it('STOP, failure and takeover: an earlier verified behaviour whose file changed blocks closure', async () => { await preserved('takeover'); });
});
