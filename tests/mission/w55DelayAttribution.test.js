// V5-12 (faster verified completion): waiting is attributed to its recorded cause, unobserved timing stays UNKNOWN,
// duplicate work is counted apart from useful progress, and comparisons use only recorded values. No timing claims.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { summarizeDelays, summarizeMissionDelays, recordDelayStart, recordDelayEnd } from '../../template_project/.claude/ukit/runtime/mission/delay.mjs';
import { continuationEfficiency, compareEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { scheduleReport, scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { appendJsonlSync, ensureMission, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
afterEach(() => { cleanRoots(); while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

const dev = (seq, kind, id, ts, extra = {}) => ({ seq, kind, ts, data: { id, ...extra } });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } });
const post = (c, id) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_response: { status: 'completed' } });

function journal() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w55-da-'));
  roots.push(root);
  const mid = ensureMission({ projectRoot: root, sessionKey: 'codex' }).missionId;
  let seq = 0;
  const ev = (kind, ts, data = {}) => { seq += 1; appendJsonlSync(path.join(missionDir(root, mid), 'events'), { v: 1, seq, id: `e${seq}`, ts, missionId: mid, sessionKey: 'codex', kind, data }); };
  const prompt = (n, ts) => appendJsonlSync(path.join(missionDir(root, mid), 'journal'), { promptId: `P-${n}`, seq: n, ts, origin: 'user', text: 't' });
  return { root, mid, ev, prompt, eff: () => continuationEfficiency({ projectRoot: root, missionId: mid }) };
}

describe('V5-12 waiting is attributed to its recorded cause', () => {
  // V5-12 #164
  // V5-12 #65
  it('quota and approval waits are totalled separately by their recorded cause', () => {
    const r = summarizeDelays([
      dev(1, 'delay.start', 'q1', 1000, { reason: 'quota' }), dev(2, 'delay.end', 'q1', 3000),
      dev(3, 'delay.start', 'a1', 4000, { reason: 'approval' }), dev(4, 'delay.end', 'a1', 4500),
      dev(5, 'delay.start', 'o1', 5000, { reason: 'other' }), dev(6, 'delay.end', 'o1', 5100),
    ]);
    expect(r.delayMs.byReason).toEqual({ quota: 2000, approval: 500, other: 100 });
    expect(r.intervals.map((i) => [i.id, i.reason])).toEqual([['q1', 'quota'], ['a1', 'approval'], ['o1', 'other']]);
  });

  // V5-12 #264
  // V5-12 #386
  it('a provider wait without a recorded end stays UNKNOWN and is counted as open, never as zero', async () => {
    const c = await setup();
    await recordDelayStart({ ...c, id: 'p1', reason: 'quota', note: 'rate limited' });
    await recordDelayStart({ ...c, id: 'a1', reason: 'approval' });
    await recordDelayEnd({ ...c, id: 'a1' });
    const r = summarizeMissionDelays(c.projectRoot, c.missionId);
    expect(r.openIntervals).toBe(1);
    expect(r.delayMs.byReason.quota).toBe('UNKNOWN');
    expect(r.intervals.find((i) => i.id === 'p1')).toMatchObject({ reason: 'quota', endedAt: null, ms: null });
    expect(Number.isInteger(r.delayMs.byReason.approval)).toBe(true);
    expect(summarizeDelays([]).delayMs.total).toBe('UNKNOWN');
  });

  // V5-12 #383
  it('interval timestamps and millisecond durations come from the same recorded clock', () => {
    const r = summarizeDelays([dev(2, 'delay.end', 'q', 1_700_000_004_250), dev(1, 'delay.start', 'q', 1_700_000_000_000, { reason: 'quota' })]);
    const [i] = r.intervals;
    expect(i.startedAt).toBe(new Date(1_700_000_000_000).toISOString());
    expect(i.endedAt).toBe(new Date(1_700_000_004_250).toISOString());
    expect(i.ms).toBe(Date.parse(i.endedAt) - Date.parse(i.startedAt));
    // an end recorded before its start is not a negative duration
    expect(summarizeDelays([dev(1, 'delay.start', 'x', 500, { reason: 'quota' }), dev(2, 'delay.end', 'x', 100)]).intervals[0].ms).toBeNull();
  });

  // V5-12 #164
  // V5-12 #90
  it('a dispatch denied for a busy resource is attributed to the owning dispatch and its reason', async () => {
    const c = await setup();
    await pre(c, 'own', { description: 'yarn build', run_in_background: false });
    await pre(c, 'late', { description: 'yarn build' });
    await post(c, 'own');
    const rep = scheduleReport(c);
    expect(rep.denied).toEqual({ total: 1, byReason: { 'heavy-cap': 1 } });
    expect(rep.waits.items).toEqual([expect.objectContaining({ toolUseId: 'late', owner: 'own', reason: 'heavy-cap' })]);
    expect(rep.waits.items[0].waitMs).toBeGreaterThanOrEqual(0);
  });
});

describe('V5-12 duplicate work is counted apart from progress', () => {
  // V5-12 #67
  // V5-12 #284
  // V5-12 #163
  it('a second dispatch for the same task revision is a duplicate; a revised task is new work', () => {
    const j = journal();
    j.ev('dispatch', 1000, { toolUseId: 'a', taskId: 'T1', taskRevision: 1 });
    j.ev('dispatch.end', 1100, { toolUseId: 'a', status: 'completed' });
    j.ev('dispatch', 1200, { toolUseId: 'b', taskId: 'T1', taskRevision: 1 });
    j.ev('dispatch.end', 1300, { toolUseId: 'b', status: 'completed' });
    j.ev('dispatch', 1400, { toolUseId: 'c', taskId: 'T1', taskRevision: 2 });
    const d = j.eff().duplicates;
    expect(d.dispatches).toBe(1);
    expect(d.items).toEqual([expect.objectContaining({ type: 'dispatch', key: 'T1@r1' })]);
  });

  // V5-12 #163
  // V5-12 #67
  it('the same acceptance evidence re-recorded at one task revision is a duplicate verification', () => {
    const j = journal();
    j.ev('ac.add', 1000, { ac: { id: 'AC-1', taskId: 'T1' } });
    j.ev('ac.update', 1100, { id: 'AC-1', evidence: { kind: 'test', ref: 'r1' } });
    j.ev('ac.update', 1200, { id: 'AC-1', evidence: { kind: 'test', ref: 'r2' } });
    j.ev('task.revise', 1300, { id: 'T1' });
    j.ev('ac.update', 1400, { id: 'AC-1', evidence: { kind: 'test', ref: 'r3' } });
    const d = j.eff().duplicates;
    expect(d.verifications).toBe(1);
    expect(d.items[0].key).toBe('AC-1|test@T1r1');
  });

  // V5-12 #365
  it('user interaction count and duplicate effects are read from the recorded journal', () => {
    const j = journal();
    j.prompt(1, 1000); j.prompt(2, 2000);
    j.ev('dispatch', 2100, { toolUseId: 'a', taskId: 'T', taskRevision: 1 });
    j.ev('dispatch', 2200, { toolUseId: 'b', taskId: 'T', taskRevision: 1 });
    j.ev('goal.close', 2500, { goalId: 'G', reason: 'closure-verified' });
    j.prompt(3, 3000);
    const e = j.eff();
    expect(e.turns).toBe(3);
    expect(e.completion).toEqual({ closed: true, closedAt: 2500, turnsToCompletion: 2 });
    expect(e.duplicates.dispatches).toBe(1);
  });
});

describe('V5-12 comparisons use recorded inputs only', () => {
  // V5-12 #187
  // V5-12 #386
  it('a side without a recorded value yields a null delta, never an estimate', () => {
    const a = journal(); a.prompt(1, 1000);
    const b = journal(); b.prompt(1, 1000); b.prompt(2, 2000); b.ev('goal.close', 2500, { goalId: 'G', reason: 'closure-verified' });
    const cmp = compareEfficiency(a.eff(), b.eff());
    expect(cmp.delta.turns).toBe(1);
    expect(cmp.delta.turnsToCompletion).toBeNull(); // baseline never closed
    expect(cmp.delta.medianLatencyMs).toBeNull(); // no idle gap observed on either side
    expect(cmp.baseline.closed).toBe(false);
    expect(cmp.candidate.closed).toBe(true);
  });

  // V5-12 #387
  it('the reported comparison is reproduced exactly from the same recorded journals', () => {
    const a = journal(); a.prompt(1, 1000);
    a.ev('dispatch', 1000, { toolUseId: 'x' }); a.ev('dispatch.end', 1500, { toolUseId: 'x' }); a.ev('dispatch', 1900, { toolUseId: 'y' });
    const b = journal(); b.prompt(1, 1000);
    b.ev('dispatch', 1000, { toolUseId: 'x' }); b.ev('dispatch.end', 1500, { toolUseId: 'x' }); b.ev('dispatch', 1600, { toolUseId: 'y' });
    const first = compareEfficiency(a.eff(), b.eff());
    expect(first.delta.medianLatencyMs).toBe(100 - 400);
    expect(compareEfficiency(a.eff(), b.eff())).toEqual(first);
  });
});

describe('V5-12 scheduling of parallel assignments', () => {
  // V5-12 #14
  // V5-12 #257
  it('independent work overlaps while a second heavy job and a same-file edit are refused with their owner', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'yarn build', files: ['src/f.js'] });
    await pre(c, 'n', { description: 'write notes' });
    await pre(c, 'b', { description: 'yarn build' });
    await pre(c, 'e', { description: 'edit f', files: ['src/f.js'] });
    const rep = scheduleReport(c);
    expect(rep.dispatches).toBe(4);
    expect(rep.admitted + rep.denied.total).toBe(rep.dispatches);
    expect(rep.peakConcurrency).toBe(2);
    expect(rep.denied.byReason).toEqual({ 'heavy-cap': 1, 'file-conflict': 1 });
    expect(rep.fileConflicts.items).toEqual([{ toolUseId: 'e', owner: 'a', file: 'src/f.js' }]);
  });

  // V5-12 #95
  it('parts the journal did not observe are listed as UNKNOWN with what is missing', async () => {
    const c = await setup();
    await pre(c, 'r', { description: 'normal' });
    const ev = scheduleEvidence(c);
    const r = ev.dispatchRows.find((x) => x.toolUseId === 'r');
    expect(r).toMatchObject({ endedAt: 'UNKNOWN', durationMs: 'UNKNOWN', outcome: 'running-or-unrecorded-end' });
    expect(ev.unknown).toContain('end time (dispatch still running or end never recorded)');
    expect(ev.queueWaits).toMatchObject({ samples: 0, totalMs: 'UNKNOWN', maxMs: 'UNKNOWN' });
  });
});
