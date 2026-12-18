// A05 (V5-02): an unrelated active Goal coexists with a new, similar Goal. Dispatch ownership and completion
// evidence are per mission AND per session: nothing recorded for one may be read, ended or counted by the other.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { loadGraph, mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { ensureMission, readActive, readEvents, writeJsonAtomicFile } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let root;
let lines;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-a05-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

const hook = (sid, payload) => runHook({ projectRoot: root, deadlineMs: 3000, payload: { session_id: sid, ...payload } });
const prompt = (sid, text) => hook(sid, { hook_event_name: 'UserPromptSubmit', prompt: text });
const pre = (sid, id, desc = `work ${id}`) => hook(sid, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: desc, subagent_type: 'general' } });
const post = (sid, id) => hook(sid, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_response: 'ok' });
const cli = (sid, ...argv) => runMission({ projectRoot: root, argv: [...argv, '--session', sid], log: (l) => lines.push(l) });
const out = () => lines.join('\n');
const midOf = (sid) => readActive(root).sessions[sid].missionId;
// Make the NEXT session bind to a brand-new mission (the first session keeps its own).
const forkMission = () => { const a = readActive(root); a.activeMissionId = null; writeJsonAtomicFile(path.join(root, '.ukit', 'storage', 'mission', 'active.json'), a); };
const goalOf = (sid) => goalStatus(root, midOf(sid), sid);
const verifyAll = async (mid, ref) => mutateGraph({ projectRoot: root, missionId: mid }, (g) => { for (const id of Object.keys(g.state.acs)) g.recordEvidence(id, { kind: 'test', ref, missionId: mid }); return true; });

describe('A05 unrelated Goal coexistence (hook path)', () => {
  it('two missions: dispatch and evidence of A never count for B; A goal untouched', async () => {
    await prompt('sA', 'Add a CSV export to the reports page.');
    await pre('sA', 'toolu_1', 'Map the reports module');
    const goalA = goalOf('sA');
    const evBefore = readEvents(root, midOf('sA')).length;
    forkMission();
    await prompt('sB', 'Add a CSV export to the reports page.'); // similar text, unrelated work
    expect(midOf('sB')).not.toBe(midOf('sA'));
    await pre('sB', 'toolu_1', 'Map the reports module'); // same host id and brief
    const goalB = goalOf('sB');
    expect(goalB.goalId).not.toBe(goalA.goalId);
    expect(goalB.dispatches.map((d) => d.toolUseId)).toEqual(['toolu_1']);
    // A is unchanged: same goal, still one running dispatch, no event appended to mission A.
    expect(goalOf('sA')).toMatchObject({ goalId: goalA.goalId, stopped: null });
    expect(goalOf('sA').dispatches[0].status).toBe('running');
    expect(readEvents(root, midOf('sA')).length).toBe(evBefore);
    // Finishing B's dispatch does not end A's.
    await post('sB', 'toolu_1');
    expect(goalOf('sB').dispatches[0].status).toBe('completed');
    expect(goalOf('sA').dispatches[0].status).toBe('running');
    // Evidence: verify A's ACs, B stays unverified and restore/close-check for B show nothing of A.
    const a = midOf('sA'); const b = midOf('sB');
    await verifyAll(a, 'A-only-receipt');
    const ga = await loadGraph({ projectRoot: root, missionId: a });
    const acA = Object.keys(ga.state.acs)[0];
    expect(acA).toBeTruthy();
    const gb = await loadGraph({ projectRoot: root, missionId: b });
    expect(Object.values(gb.state.acs).flatMap((x) => x.evidence || []).some((e) => e.ref === 'A-only-receipt')).toBe(false);
    // A foreign receipt is refused outright.
    const r = await mutateGraph({ projectRoot: root, missionId: b }, (g) => Object.keys(g.state.acs).map((id) => g.recordEvidence(id, { kind: 'test', ref: 'x', missionId: a })), { shouldPersist: () => false });
    expect(r.value.every((v) => v === false)).toBe(true);
    const cb = await closureCheck({ projectRoot: root, missionId: b, sessionKey: 'sB' });
    expect(cb.verdict).toBe('not-closable');
    expect(JSON.stringify(cb)).not.toContain('A-only-receipt');
    const rs = await renderRestore({ projectRoot: root, missionId: b, sessionKey: 'sB', git: {} });
    expect(rs.text).not.toContain(goalA.goalId);
    expect(rs.text).not.toContain('A-only-receipt');
  });

  it('one mission, two sessions: same host tool id never merges or ends the other session dispatch', async () => {
    await prompt('sA', 'Fix the importer crash.');
    await pre('sA', 'dup', 'Investigate the importer');
    await prompt('sB', 'Fix the exporter crash.');
    expect(midOf('sB')).toBe(midOf('sA'));
    await pre('sB', 'dup', 'Investigate the exporter');
    const ga = goalOf('sA'); const gb = goalOf('sB');
    expect(gb?.dispatches.map((d) => d.toolUseId)).toEqual(['dup']); // B's start is recorded for B
    expect(gb.goalId).not.toBe(ga.goalId);
    await post('sB', 'dup');
    expect(goalOf('sA').dispatches[0].status).toBe('running'); // A's dispatch not ended by B
    expect(goalOf('sA').dispatches[0].description).toMatch(/importer/);
  });

  it('a session cannot end or close another session goal', async () => {
    await prompt('sA', 'Fix the importer crash.');
    await pre('sA', 'only-a');
    await prompt('sB', 'Fix the exporter crash.');
    await pre('sB', 'only-b');
    await post('sB', 'only-a'); // B reports a completion for A's id
    expect(goalOf('sA').dispatches[0].status).toBe('running');
    expect(goalOf('sB').dispatches.find((d) => d.toolUseId === 'only-b').status).toBe('running');
    expect(goalOf('sA').goalId).toBeTruthy();
  });
});

describe('A05 unrelated Goal coexistence (Codex CLI path)', () => {
  it('ukit mission capture/dispatch/close-check for session B never touches session A', async () => {
    await cli('cA', 'capture', 'Add a CSV export to the reports page.');
    await cli('cA', 'dispatch', 'start', 'a1', 'Map the reports module');
    const goalA = goalOf('cA');
    forkMission();
    await cli('cB', 'capture', 'Add a CSV export to the reports page.');
    lines = []; await cli('cB', 'dispatch', 'start', 'a1', 'Map the reports module');
    expect(out()).toMatch(/dispatch a1 on goal G-\w+ \(goal activated\)/);
    expect(goalOf('cB').goalId).not.toBe(goalA.goalId);
    lines = []; await cli('cB', 'dispatch', 'end', 'a1');
    expect(goalOf('cB').dispatches[0].status).toBe('completed');
    expect(goalOf('cA')).toMatchObject({ goalId: goalA.goalId });
    expect(goalOf('cA').dispatches[0].status).toBe('running');
    // verify under B; A's ACs stay unverified
    lines = []; await cli('cB', 'verify', 'all', 'test', 'b-receipt');
    const ga = await loadGraph({ projectRoot: root, missionId: midOf('cA') });
    expect(Object.values(ga.state.acs).every((x) => x.status !== 'verified')).toBe(true);
    lines = []; await cli('cA', 'close-check', '--json');
    expect(out()).not.toContain('b-receipt');
    expect(JSON.parse(out()).verdict).toBe('not-closable');
    expect(goalOf('cA').goalId).toBe(goalA.goalId);
  });

  it('CLI: one mission, two sessions, same dispatch id are independent', async () => {
    await cli('cA', 'capture', 'Fix the importer crash.');
    await cli('cA', 'dispatch', 'start', 'x1', 'Investigate importer');
    await cli('cB', 'capture', 'Fix the exporter crash.');
    lines = []; await cli('cB', 'dispatch', 'start', 'x1', 'Investigate exporter');
    expect(out()).toMatch(/dispatch x1 on goal/);
    expect(process.exitCode).toBe(0);
    expect(goalOf('cB').dispatches.map((d) => d.toolUseId)).toEqual(['x1']);
    lines = []; await cli('cB', 'dispatch', 'end', 'x1');
    expect(goalOf('cA').dispatches[0].status).toBe('running');
    expect(goalOf('cB').dispatches[0].status).toBe('completed');
  });
});
