// V5-04 / V5-12 wave 8: continuation metrics count only work that actually ran. A dispatch the scheduler refused
// (over-cap, heavy-cap, file-conflict, owner-stop, route-blocked) is not duplicate work and does not make its admitted
// retry a duplicate; a background job (goal.job .. goal.job.end) is running work, so the wait for it is not an idle gap.
// Journals are written through the real runtime (dispatchStart/dispatchEnd/jobStart/jobEnd) or as synthetic recorded
// events where exact timestamps are the observation; the CLI `metrics` and `metrics --compare` read the same derivation.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { continuationEfficiency, compareEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { appendJsonlSync, ensureMission, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { dispatchStart, dispatchEnd, jobStart, jobEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); process.exitCode = 0; });

// Synthetic recorded journal: exact timestamps so the measured gaps are the observation.
function journal() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-met-')); roots.push(root);
  const mid = ensureMission({ projectRoot: root, sessionKey: 's' }).missionId;
  let seq = 0;
  const ev = (kind, ts, data, sessionKey = 's') => { seq += 1; appendJsonlSync(path.join(missionDir(root, mid), 'events'), { v: 1, seq, id: `e${seq}`, ts, missionId: mid, sessionKey, kind, data }); };
  const prompt = (n, ts) => appendJsonlSync(path.join(missionDir(root, mid), 'journal'), { promptId: `P-${n}`, seq: n, ts, origin: 'user', text: 't' });
  const disp = (id, t0, t1, data = {}, end = { status: 'completed' }) => { ev('dispatch', t0, { toolUseId: id, ...data }); if (t1 != null) ev('dispatch.end', t1, { toolUseId: id, ...end }); };
  return { root, mid, ev, prompt, disp, eff: () => continuationEfficiency({ projectRoot: root, missionId: mid }) };
}

// Real runtime journal (Codex engine): the scheduler itself records the refusal.
async function live(orchestration = { maxConcurrentSubagents: 1 }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-met-live-')); roots.push(root);
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ orchestration }));
  const sessionKey = 'codex';
  const mid = ensureMission({ projectRoot: root, sessionKey }).missionId;
  await recordPrompt({ projectRoot: root, missionId: mid, sessionKey, text: 'Add a CSV export to src/report.js.' });
  const ctx = { projectRoot: root, missionId: mid, sessionKey };
  const config = { orchestration };
  const start = (id, more = {}) => dispatchStart({ ...ctx, engine: 'codex', toolUseId: id, description: id, config, cap: orchestration.maxConcurrentSubagents, ...more });
  const end = (id, status = 'completed') => dispatchEnd({ ...ctx, toolUseId: id, status, force: true });
  return { root, mid, ctx, start, end, eff: () => continuationEfficiency({ projectRoot: root, missionId: mid }) };
}

const REASONS = ['over-cap', 'heavy-cap', 'file-conflict', 'owner-stop', 'route-blocked'];

describe('a refused dispatch is not duplicate work', () => {
  // V5-04 #58
  it('effective concurrency: an over-cap refusal and its admitted retry of the same task count zero duplicates', () => {
    const j = journal();
    j.disp('a', 1000, 1000, { taskId: 'T-1', taskRevision: 1 }, { status: 'killed', reason: 'over-cap' });
    j.disp('b', 1200, 1500, { taskId: 'T-1', taskRevision: 1 });
    expect(j.eff().duplicates).toEqual({ dispatches: 0, verifications: 0, items: [] });
  });
  // V5-04 #88
  it('work decomposition: two admitted runs of one task revision still count one duplicate after a refusal', () => {
    const j = journal();
    j.disp('a', 1000, 1000, { taskId: 'T-1', taskRevision: 1 }, { status: 'killed', reason: 'file-conflict', owner: 'x' });
    j.disp('b', 1200, 1500, { taskId: 'T-1', taskRevision: 1 });
    j.disp('c', 1600, 1900, { taskId: 'T-1', taskRevision: 1 });
    const d = j.eff().duplicates;
    expect(d.dispatches).toBe(1);
    expect(d.items).toEqual([{ type: 'dispatch', key: 'T-1@r1', seq: 5 }]);
  });
  // V5-04 #119
  it('roles and assignment packets: every scheduler refusal reason is excluded, a failed run is not', () => {
    for (const reason of REASONS) {
      const j = journal();
      j.disp('a', 1000, 1000, { taskId: 'T-1', taskRevision: 1 }, { status: 'killed', reason });
      j.disp('b', 1200, 1500, { taskId: 'T-1', taskRevision: 1 });
      expect(j.eff().duplicates.dispatches, reason).toBe(0);
    }
    const f = journal();
    f.disp('a', 1000, 1100, { taskId: 'T-1', taskRevision: 1 }, { status: 'failed' });
    f.disp('b', 1200, 1500, { taskId: 'T-1', taskRevision: 1 });
    expect(f.eff().duplicates.dispatches).toBe(1);
  });
  // V5-04 #180
  it('heavy-job budgeting: a real heavy-cap refusal recorded by dispatchStart is not reported as duplicate work', async () => {
    const l = await live({ maxConcurrentSubagents: 4, heavyJobCap: 1 });
    const heavy = { taskId: 'T-1', taskRevision: 1, heavyCap: 1 };
    expect((await l.start('h1', { description: 'run the full test suite', heavy: 'test-suite', ...heavy })).heavyDenied).toBeFalsy();
    expect((await l.start('h2', { description: 'run yarn build', heavy: 'build', ...heavy })).heavyDenied).toBe(true);
    await l.end('h1');
    expect((await l.start('h3', { description: 'run yarn build', heavy: 'build', ...heavy })).heavyDenied).toBeFalsy();
    const d = l.eff().duplicates;
    expect(d.dispatches).toBe(1);
    expect(d.items).toEqual([expect.objectContaining({ type: 'dispatch', key: 'T-1@r1' })]);
  });
  // V5-12 #58
  it('baseline identity: a refusal by another session does not hide a refusal-free id of the same name in this session', () => {
    const j = journal();
    j.ev('dispatch', 1000, { toolUseId: 'a', taskId: 'T-1', taskRevision: 1 }, 'other');
    j.ev('dispatch.end', 1000, { toolUseId: 'a', status: 'killed', reason: 'over-cap' }, 'other');
    j.disp('a', 1100, 1200, { taskId: 'T-1', taskRevision: 1 });
    j.disp('b', 1300, 1400, { taskId: 'T-1', taskRevision: 1 });
    expect(j.eff().duplicates.dispatches).toBe(1);
  });
});

describe('a background job is running work, not idle time', () => {
  // V5-12 #72
  it('dependency graph and lifecycle spans: the wait for a background job is not an idle gap; the gap after it is', () => {
    const j = journal();
    j.disp('a', 1000, 1500);
    j.ev('goal.job', 1500, { taskId: 'j1', kind: 'bash' });
    j.ev('goal.job.end', 5000, { taskId: 'j1', status: 'completed' });
    j.disp('b', 5100, 5300);
    expect(j.eff().latency).toMatchObject({ samples: 1, gaps: [100], maxMs: 100, totalMs: 100 });
  });
  // V5-04 #91
  it('work decomposition trigger and effect: without the job the same timestamps give one 3600 ms gap', () => {
    const j = journal();
    j.disp('a', 1000, 1500);
    j.disp('b', 5100, 5300);
    expect(j.eff().latency.gaps).toEqual([3600]);
  });
  // V5-12 #119
  it('test-suite feedback: a still-running background suite leaves no idle gap before the next dispatch', () => {
    const j = journal();
    j.disp('a', 1000, 1500);
    j.ev('goal.job', 1400, { taskId: 'suite', kind: 'bash' });
    j.disp('b', 9000, 9100);
    expect(j.eff().latency.samples).toBe(0);
  });
  // V5-12 #149
  it('native and deterministic path: a job ended in another session is keyed by session and does not end this one', () => {
    const j = journal();
    j.disp('a', 1000, 1500);
    j.ev('goal.job', 1400, { taskId: 'j1' });
    j.ev('goal.job.end', 2000, { taskId: 'j1', status: 'completed' }, 'other');
    j.disp('b', 3000, 3100);
    expect(j.eff().latency.samples).toBe(0);
  });
  // V5-12 #152
  it('trigger, input and effect: a real jobStart/jobEnd pair through the runtime removes the idle gap it covered', async () => {
    const l = await live({ maxConcurrentSubagents: 4 });
    await l.start('d1', { description: 'Edit src/a.js' });
    expect((await jobStart({ ...l.ctx, engine: 'codex', taskId: 'bg1', command: 'yarn test' })).ok).toBe(true);
    await l.end('d1');
    await new Promise((r) => setTimeout(r, 60));
    await jobEnd({ ...l.ctx, taskId: 'bg1', status: 'completed' });
    await l.start('d2', { description: 'Edit src/b.js' });
    const evs = fs.readFileSync(path.join(missionDir(l.root, l.mid), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((x) => JSON.parse(x));
    const jobEndTs = evs.find((e) => e.kind === 'goal.job.end').ts;
    const d2Ts = evs.filter((e) => e.kind === 'dispatch').pop().ts;
    const d1EndTs = evs.find((e) => e.kind === 'dispatch.end').ts;
    const lat = l.eff().latency;
    expect(lat.gaps).toEqual([d2Ts - jobEndTs]);
    // the span the job covered (d1 end -> job end) is not counted as idle
    expect(lat.gaps[0]).toBeLessThan(d2Ts - d1EndTs);
    expect(jobEndTs - d1EndTs).toBeGreaterThanOrEqual(50);
  });
  // V5-04 #194
  it('platform differences: an omp-style job id and a Claude task id are both counted while open', () => {
    const j = journal();
    j.disp('a', 1000, 1100);
    j.ev('goal.job', 1100, { taskId: 'bg_3' });
    j.ev('goal.job', 1100, { taskId: 'b7xk2' });
    j.ev('goal.job.end', 2000, { taskId: 'bg_3', status: 'completed' });
    j.disp('b', 2500, 2600);
    expect(j.eff().latency.samples).toBe(0);
    j.ev('goal.job.end', 2700, { taskId: 'b7xk2', status: 'completed' });
    j.disp('c', 2900, 3000);
    expect(j.eff().latency.gaps).toEqual([200]);
  });
});

describe('comparisons and the CLI read the corrected derivation', () => {
  // V5-12 #210
  it('proof parity: two equivalent runs differing only in a refused attempt compare with zero duplicate delta', () => {
    const a = journal(); a.prompt(1, 900);
    a.disp('x', 1000, 1500, { taskId: 'T-1', taskRevision: 1 });
    const b = journal(); b.prompt(1, 900);
    b.disp('w', 1000, 1000, { taskId: 'T-1', taskRevision: 1 }, { status: 'killed', reason: 'over-cap' });
    b.disp('x', 1000, 1500, { taskId: 'T-1', taskRevision: 1 });
    expect(compareEfficiency(a.eff(), b.eff()).delta).toMatchObject({ turns: 0, duplicateDispatches: 0 });
  });
  // V5-12 #213
  it('trigger, input and return value: CLI metrics --json reports the corrected duplicate and latency values', async () => {
    const j = journal(); j.prompt(1, 900);
    j.disp('a', 1000, 1000, { taskId: 'T-1', taskRevision: 1 }, { status: 'killed', reason: 'heavy-cap' });
    j.disp('b', 1100, 1500, { taskId: 'T-1', taskRevision: 1 });
    j.ev('goal.job', 1500, { taskId: 'j1' });
    j.ev('goal.job.end', 4000, { taskId: 'j1', status: 'completed' });
    j.disp('c', 4050, 4100);
    const lines = [];
    await runMission({ projectRoot: j.root, argv: ['metrics', '--json'], log: (l) => lines.push(l), sessionKey: 's' });
    const m = JSON.parse(lines.join('\n'));
    expect(m.duplicates.dispatches).toBe(0);
    expect(m.latency.gaps).toEqual([50]);
  });
  // V5-04 #368
  it('expected observation before output: the human CLI line prints 0 duplicates for a refusal and retry', async () => {
    const j = journal(); j.prompt(1, 900);
    j.disp('a', 1000, 1000, { taskId: 'T-1', taskRevision: 1 }, { status: 'killed', reason: 'over-cap' });
    j.disp('b', 1100, 1500, { taskId: 'T-1', taskRevision: 1 });
    const expected = 'duplicate work: 0 dispatch(es), 0 verification(s)';
    const lines = [];
    await runMission({ projectRoot: j.root, argv: ['metrics'], log: (l) => lines.push(l), sessionKey: 's' });
    expect(lines.join('\n')).toContain(expected);
  });
  // V5-04 #428
  it('overlap and total verified time: total latency excludes job time and keeps the real idle gaps only', () => {
    const j = journal();
    j.disp('a', 0, 100);
    j.ev('goal.job', 100, { taskId: 'j' });
    j.ev('goal.job.end', 10000, { taskId: 'j', status: 'failed' });
    j.disp('b', 10500, 10600);
    j.disp('c', 10900, 11000);
    expect(j.eff().latency).toMatchObject({ samples: 2, gaps: [500, 300], totalMs: 800, medianMs: 400, maxMs: 500 });
  });
  // V5-12 #276
  it('time sinks trace to operations: a refused dispatch does not open or close an idle span', () => {
    const j = journal();
    j.disp('a', 1000, 1500);
    j.disp('r', 1600, 1600, {}, { status: 'killed', reason: 'over-cap' });
    j.disp('b', 2000, 2100);
    expect(j.eff().latency).toMatchObject({ samples: 1, gaps: [500], totalMs: 500 });
  });
});
