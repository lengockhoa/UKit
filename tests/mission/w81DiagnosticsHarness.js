// V5-04 / V5-12 wave 8: user-facing diagnostics usable from the ordinary CLI (the Codex path), plans/logs/notes never
// standing in for evidence, reported effects compared field by field against an equivalent workload (no estimate for an
// unrecorded side), explicit platform/mode/config coverage boundaries, and preserved behaviour kept in verification.
// Shared helpers for the w81Diagnostics*.test.js parts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
import { expect } from 'vitest';

export { fs, os, path, cleanRoots, setup, loadGraph, persistGraph, setPlan, setCandidate, addEvidence, updateMilestone, setNext, readPlan, publishDecision, closureCheck, recordPrompt, dispatchStart, dispatchEnd, scheduleEvidence, continuationEfficiency, compareEfficiency, runMission };

export const tmp = [];
export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export const start = (c, toolUseId, more = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId, description: toolUseId, ...more });

export function cli() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-diag-')); tmp.push(root);
  const lines = [];
  const run = async (...argv) => { lines.length = 0; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };
  return { root, run };
}

// A plan milestone marked done, a recorded "verified" next step, a failed evidence entry and an UNKNOWN log line are not
// accepted in place of the required evidence.
export async function notInPlaceOf(kind) {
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
// Two runs of the same workload (same prompt, same dispatch pattern) are compared field by field; a value one side did
// not record yields a null delta, never an estimate.
export async function equivalentRun(dupes) {
  const c = await setup();
  await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'same workload' });
  for (let i = 0; i <= dupes; i += 1) {
    await start(c, `w${i}`, { taskId: 'T-1', taskRevision: 1 });
    await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: `w${i}`, status: 'completed', force: true });
  }
  return continuationEfficiency(lib(c));
}
export async function compareEquivalent() {
  const base = await equivalentRun(2);
  const cand = await equivalentRun(0);
  const cmp = compareEfficiency(base, cand);
  expect(cmp.baseline).toMatchObject({ turns: 1, duplicateDispatches: 2, latencySamples: 2 });
  expect(cmp.candidate).toMatchObject({ turns: 1, duplicateDispatches: 0, latencySamples: 0, medianLatencyMs: null });
  expect(cmp.delta).toMatchObject({ turns: 0, duplicateDispatches: -2, latencySamples: -2, medianLatencyMs: null, turnsToCompletion: null });
}
// The evidence names which caps and host bound were in force; when they were not recorded the gap is listed as UNKNOWN.
export async function coverageBounds() {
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
// Verifying a new change re-checks the earlier verified behaviour too: when an older requirement's bound file changes,
// closure is not closable even though the new requirement is verified.
export async function preserved(area) {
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
