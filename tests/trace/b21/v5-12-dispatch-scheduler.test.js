// b21 lane 3: V5-12 / V5-07 scheduler items proved against the real mission-capture dispatch hook.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { selectRoleFlow } from '../../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const writeConfig = (c, cfg) => {
  const f = path.join(c.projectRoot, '.ukit', 'storage', 'config.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(cfg));
};
const hook = (c, payload, session = c.sessionKey) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: session, ...payload } });
const pre = (c, id, input = {}, extra = {}, session) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `map module ${id}`, subagent_type: 'general', run_in_background: false, ...input }, ...extra }, session);
const end = (c, id, session) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_response: { status: 'completed' } }, session);
const reason = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : null);
const admitted = (r) => r.stdout === '';
const startedIds = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').map((e) => e.data.toolUseId);

describe('V5-12 / V5-07 one primary integration owner, task-wide cap and lower host limits', () => {
  it('[V5-12:015] [V5-07:015] one controller session owns dispatch; the custom task cap is enforced; a lower host limit wins over the task cap; a higher host limit never raises it', async () => {
    const c = await setup('sA');
    writeConfig(c, { orchestration: { maxConcurrentSubagents: 4, hostSubagentLimits: { codex: 2, omp: 7 } } });

    // one primary integration owner: the role flow names a single Director that owns integration + canonical state
    const rf = selectRoleFlow({ newBehavior: true, testsChanged: true });
    expect(rf.director).toEqual({ role: 'Director', owns: ['integration', 'canonical-state'], integratesBefore: 'QC' });
    expect(rf.flow.filter((f) => f.status === 'run').map((f) => f.role)).not.toContain('Director');
    expect(rf.flow.find((f) => f.role === 'QC').target).toBe('integrated-candidate');

    // ...and at runtime only the controller session may dispatch: another session is denied and records nothing
    expect(admitted(await pre(c, 'a1', {}, {}, 'sA'))).toBe(true);
    expect((await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sA' })).ok).toBe(true);
    const other = await pre(c, 'b1', {}, {}, 'sB');
    expect(reason(other)).toMatch(/Another session holds the controller lease for this mission \(session sA, generation 1\): only it may dispatch/);
    expect(startedIds(c)).not.toContain('b1');

    // task-wide cap 4 (custom): a1 + 3 more run, the 5th is denied
    for (const id of ['a2', 'a3', 'a4']) expect(admitted(await pre(c, id, {}, {}, 'sA'))).toBe(true);
    const fifth = await pre(c, 'a5', {}, {}, 'sA');
    expect(reason(fifth)).toBe('4 subagents already running for this task; wait for one to finish or run it inline.');
    for (const id of ['a1', 'a2', 'a3', 'a4']) await end(c, id, 'sA');

    // codex host limit 2 is lower than the task cap 4: the third concurrent codex dispatch is denied naming the host limit
    expect(admitted(await pre(c, 'x1', {}, { ukit_harness: 'codex' }, 'sA'))).toBe(true);
    expect(admitted(await pre(c, 'x2', {}, { ukit_harness: 'codex' }, 'sA'))).toBe(true);
    expect(reason(await pre(c, 'x3', {}, { ukit_harness: 'codex' }, 'sA'))).toBe('2 subagents already running for this task (codex host limit); wait for one to finish or run it inline.');
    await end(c, 'x1', 'sA'); await end(c, 'x2', 'sA');

    // omp host limit 7 is higher than the task cap: the task cap 4 still governs
    for (const id of ['o1', 'o2', 'o3', 'o4']) expect(admitted(await pre(c, id, {}, { ukit_harness: 'omp' }, 'sA'))).toBe(true);
    expect(reason(await pre(c, 'o5', {}, { ukit_harness: 'omp' }, 'sA'))).toBe('4 subagents already running for this task; wait for one to finish or run it inline.');
  });
});

describe('V5-12:089 custom settings and ownership protections along the scheduler', () => {
  it('[V5-12:089] a custom task cap and same-file write ownership are both enforced by the dispatch scheduler while disjoint work still overlaps', async () => {
    const c = await setup();
    writeConfig(c, { orchestration: { maxConcurrentSubagents: 3 } });
    expect(admitted(await pre(c, 'w1', { files: ['src/a.js'], description: 'edit a' }))).toBe(true);
    // ownership: the same file cannot be written by a second running dispatch, naming the owner
    expect(reason(await pre(c, 'w2', { files: ['src/a.js'], description: 'edit a again' }))).toBe('File src/a.js is being written by running dispatch w1; wait for it to finish (edits to one file are serialized) or assign disjoint files.');
    // useful overlap: disjoint files run concurrently with w1
    expect(admitted(await pre(c, 'w3', { files: ['src/b.js'], description: 'edit b' }))).toBe(true);
    expect(admitted(await pre(c, 'w4', { files: ['src/c.js'], description: 'edit c' }))).toBe(true);
    // the custom cap (3, not the default 8) still applies to disjoint work
    expect(reason(await pre(c, 'w5', { files: ['src/d.js'], description: 'edit d' }))).toBe('3 subagents already running for this task; wait for one to finish or run it inline.');
    // the denied dispatches held no slot: ending w1 frees both the file and a cap slot
    await end(c, 'w1');
    expect(admitted(await pre(c, 'w6', { files: ['src/a.js'], description: 'edit a after w1' }))).toBe(true);
    expect(startedIds(c)).toEqual(expect.arrayContaining(['w1', 'w3', 'w4', 'w6']));
  });
});

describe('V5-07:014 parallel assignments where dependencies, write scopes and budgets allow', () => {
  it('[V5-07:014] independent roles overlap but dependent ones are ordered; disjoint write scopes overlap, shared ones and a second heavy job are serialized', async () => {
    // dependencies: without TDD the Tester has no dependency on Implement (they overlap); with TDD Implement waits for Tester
    const plain = selectRoleFlow({ testsChanged: true });
    expect(plain.flow.find((f) => f.role === 'Tester').after).toEqual([]);
    expect(plain.flow.find((f) => f.role === 'Implement').after).toEqual([]);
    const tdd = selectRoleFlow({ testsChanged: true, tdd: true });
    expect(tdd.flow.find((f) => f.role === 'Implement').after).toEqual(['Tester']);

    const c = await setup();
    // write scopes: disjoint files run at the same time
    expect(admitted(await pre(c, 'p1', { files: ['src/x.js'] }))).toBe(true);
    expect(admitted(await pre(c, 'p2', { files: ['src/y.js'] }))).toBe(true);
    const running = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').map((e) => e.data.toolUseId);
    expect(running).toEqual(expect.arrayContaining(['p1', 'p2']));
    // a shared write scope is not overlapped
    expect(reason(await pre(c, 'p3', { files: ['src/x.js'] }))).toMatch(/src\/x\.js is being written by running dispatch p1/);
    // resource budget: one heavy job at a time (default heavyJobCap 1); ordinary work still overlaps it
    expect(admitted(await pre(c, 'h1', { description: 'run yarn release:verify' }))).toBe(true);
    expect(reason(await pre(c, 'h2', { description: 'run the full test suite' }))).toMatch(/1 heavy job\(s\) already running \(heavyJobCap 1, owner dispatch h1\)/);
    expect(admitted(await pre(c, 'n1', { description: 'map the reports module' }))).toBe(true);
  });
});
