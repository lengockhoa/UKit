// Continuation-efficiency metrics are derived from a (synthetic) mission journal; no numbers are estimated.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';
import { continuationEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { appendJsonlSync, ensureMission, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let root; let mid;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cont-')); mid = ensureMission({ projectRoot: root, sessionKey: 'codex' }).missionId; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

let seq = 0;
const ev = (kind, ts, data = {}, sessionKey = 'codex') => { seq += 1; appendJsonlSync(path.join(missionDir(root, mid), 'events'), { v: 1, seq, id: `e${seq}`, ts, missionId: mid, sessionKey, kind, data }); };
const prompt = (n, ts) => appendJsonlSync(path.join(missionDir(root, mid), 'journal'), { promptId: `P-${n}`, seq: n, ts, origin: 'user', text: 't' });
const disp = (ts, id, extra = {}, sk) => ev('dispatch', ts, { toolUseId: id, ...extra }, sk);
const end = (ts, id, sk) => ev('dispatch.end', ts, { toolUseId: id, status: 'completed' }, sk);
beforeEach(() => { seq = 0; });

describe('continuationEfficiency', () => {
  it('empty mission yields zeros and nulls, never invented values', () => {
    const r = continuationEfficiency({ projectRoot: root, missionId: mid });
    expect(r).toMatchObject({ turns: 0, completion: { closed: false, turnsToCompletion: null }, latency: { samples: 0, medianMs: null, maxMs: null }, duplicates: { dispatches: 0, verifications: 0 } });
  });
  it('turns to completion counts user prompts up to the verified close', () => {
    prompt(1, 1000); prompt(2, 2000); prompt(3, 9000);
    ev('goal.close', 5000, { goalId: 'G', reason: 'closure-verified' });
    expect(continuationEfficiency({ projectRoot: root, missionId: mid }).completion).toEqual({ closed: true, closedAt: 5000, turnsToCompletion: 2 });
    expect(continuationEfficiency({ projectRoot: root, missionId: mid }).turns).toBe(3);
  });
  it('a close for another reason is not completion', () => {
    prompt(1, 1000); ev('goal.close', 2000, { goalId: 'G', reason: 'abandoned' });
    expect(continuationEfficiency({ projectRoot: root, missionId: mid }).completion.closed).toBe(false);
  });
  it('latency = end of last running dispatch to next dispatch start; overlapping work is not idle', () => {
    disp(1000, 'a'); end(1500, 'a'); disp(1800, 'b'); // gap 300
    disp(1900, 'c'); end(2000, 'b'); // c still running: no idle
    end(2100, 'c'); disp(2600, 'd'); // gap 500
    const l = continuationEfficiency({ projectRoot: root, missionId: mid }).latency;
    expect(l).toMatchObject({ samples: 2, gaps: [300, 500], maxMs: 500, totalMs: 800, medianMs: 400 });
  });
  it('same tool id in two sessions are distinct dispatches', () => {
    disp(1000, 'x', {}, 'A'); disp(1100, 'x', {}, 'B'); end(1200, 'x', 'A'); end(1300, 'x', 'B'); disp(1400, 'y');
    expect(continuationEfficiency({ projectRoot: root, missionId: mid }).latency.gaps).toEqual([100]);
  });
  it('duplicate dispatches = same task+revision repeated; a new revision is not a duplicate', () => {
    disp(1000, 'a', { taskId: 'T-1', taskRevision: 1 }); disp(1100, 'b', { taskId: 'T-1', taskRevision: 1 }); disp(1200, 'c', { taskId: 'T-1', taskRevision: 2 });
    const d = continuationEfficiency({ projectRoot: root, missionId: mid }).duplicates;
    expect(d.dispatches).toBe(1);
    expect(d.items).toEqual([{ type: 'dispatch', key: 'T-1@r1', seq: 2 }]);
  });
  it('duplicate verifications = another evidence of same AC+kind at the same task revision', () => {
    ev('ac.add', 900, { ac: { id: 'AC-1', taskId: 'T-1' } });
    ev('ac.update', 1000, { id: 'AC-1', evidence: { kind: 'test', ref: 'r1' } });
    ev('ac.update', 1100, { id: 'AC-1', evidence: { kind: 'test', ref: 'r2' } });
    ev('task.revise', 1200, { id: 'T-1', key: 'k' });
    ev('ac.update', 1300, { id: 'AC-1', evidence: { kind: 'test', ref: 'r3' } });
    expect(continuationEfficiency({ projectRoot: root, missionId: mid }).duplicates.verifications).toBe(1);
  });
});

describe('ukit mission metrics (CLI)', () => {
  it('prints the derived values as JSON and text', async () => {
    prompt(1, 1000); disp(1000, 'a'); end(1500, 'a'); disp(1800, 'b');
    const lines = [];
    await runMission({ projectRoot: root, argv: ['metrics', '--json'], log: (l) => lines.push(l) });
    const j = JSON.parse(lines.join('\n'));
    expect(j).toMatchObject({ missionId: mid, turns: 1, latency: { samples: 1, gaps: [300] } });
    lines.length = 0;
    await runMission({ projectRoot: root, argv: ['metrics'], log: (l) => lines.push(l) });
    expect(lines.join('\n')).toMatch(/1 gap\(s\), median 300 ms/);
    lines.length = 0;
    await runMission({ projectRoot: root, argv: ['metrics', '--all', '--json'], log: (l) => lines.push(l) });
    expect(JSON.parse(lines.join('\n'))).toHaveLength(1);
  });
});
