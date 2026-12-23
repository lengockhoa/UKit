// V5-04: where each assignment is (queued, reserved, active, cancelling, terminal) and admission under measured memory pressure.
// Every state is produced by the shipped hook entry (dispatchStep) and read back from the shipped schedule evidence.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd, dispatchStart, goalStatus, resolveCriticalFreeMb, resumeGoal, stopGoal } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence, scheduleReport } from '../../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { validateRuntimeConfig } from '../../../src/core/runtimeConfig.js';

let root;
const roots = [];
const setup = (orchestration = {}) => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-states-')); roots.push(root);
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ orchestration: { criticalFreeMb: 0, ...orchestration } }));
};
const call = (id, brief, over = {}) => dispatchStep({ projectRoot: root, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', session_id: 's1', tool_use_id: id, tool_input: { description: id, prompt: brief, subagent_type: 'general-purpose', ...over } } });
const post = (id, response) => dispatchStep({ projectRoot: root, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', session_id: 's1', tool_use_id: id, tool_input: {}, tool_response: response } });
const mid = () => fs.readdirSync(path.join(root, '.ukit/storage/mission')).find((x) => x.startsWith('M-'));
const evidence = () => scheduleEvidence({ projectRoot: root, missionId: mid() });
const row = (id) => evidence().dispatchRows.find((r) => r.toolUseId === id);
const end = (id) => dispatchEnd({ projectRoot: root, missionId: mid(), toolUseId: id, sessionKey: 's1', force: true });
afterAll(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

describe('V5-04:045 every assignment has one place, taken from what the host and the owner did', () => {
  beforeAll(async () => {
    setup({ maxConcurrentSubagents: 2 });
    await call('a1', 'Write src/a1.js');
    await call('b1', 'Write src/b1.js', { run_in_background: true });
  });

  it('V5-04:045 a foreground worker is active; a background one is reserved until the host confirms its launch', async () => {
    expect([row('a1').state, row('b1').state]).toEqual(['active', 'reserved']);
    await post('b1', { isAsync: true, status: 'async_launched' });
    await post('b1', { isAsync: true, status: 'async_launched' });
    expect([row('b1').state, row('b1').outcome]).toEqual(['active', 'running-or-unrecorded-end']);
    expect(evidence().states).toEqual({ queued: 0, reserved: 0, active: 2, cancelling: 0, terminal: 0 });
  });

  it('V5-04:045 an assignment refused for a full cap is queued, holds no slot, and is terminal once admitted under a new id', async () => {
    const refused = await call('c1', 'Write src/c1.js');
    expect(refused.verdict.permissionDecision).toBe('deny');
    expect(row('c1')).toMatchObject({ state: 'queued', outcome: 'denied', denial: { reason: 'over-cap' } });
    expect(goalStatus(root, mid(), 's1').dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['a1', 'b1']);
    await end('a1');
    expect(row('a1').state).toBe('terminal');
    expect((await call('c2', 'Write src/c1.js')).verdict?.permissionDecision).not.toBe('deny');
    expect(row('c1')).toMatchObject({ state: 'terminal', admittedAs: 'c2' });
    expect(row('c1').queuedMs).toBe(row('c2').startedAt - row('c1').startedAt);
  });

  it('V5-04:045 an owner STOP turns running work into cancelling until its end is recorded, and resume settles it', async () => {
    await stopGoal({ projectRoot: root, missionId: mid(), sessionKey: 's1' });
    expect([row('b1').state, row('c2').state, row('a1').state]).toEqual(['cancelling', 'cancelling', 'terminal']);
    await end('c2');
    expect([row('b1').state, row('c2').state]).toEqual(['cancelling', 'terminal']);
    await resumeGoal({ projectRoot: root, missionId: mid(), sessionKey: 's1' });
    expect(evidence().states).toEqual({ queued: 0, reserved: 0, active: 0, cancelling: 0, terminal: 4 });
  });
});

describe('V5-04:166 admission follows measured memory and the configured capacity', () => {
  const start = (id, mb, over = {}) => dispatchStart({ projectRoot: root, missionId: mid(), sessionKey: 's1', toolUseId: id, description: id, cap: 8, capBound: 'max', criticalFreeMb: 200, memoryProbe: async () => mb, ...over });

  it('V5-04:166 low memory narrows eight slots to one, recovery opens them again, an unknown reading never refuses', async () => {
    setup(); await call('m0', 'Write src/m0.js'); await end('m0');
    const low = []; for (const i of [1, 2, 3]) low.push(await start(`low${i}`, 150));
    expect(low.map((r) => Boolean(r.memoryPressure))).toEqual([false, true, true]);
    expect(low[1]).toMatchObject({ availableMb: 150, criticalFreeMb: 200, running: 1, jobReason: 'memory-pressure' });
    const back = []; for (const i of [1, 2, 3, 4, 5, 6, 7, 8]) back.push(await start(`ok${i}`, 200));
    expect(back.map((r) => Boolean(r.memoryPressure))).toEqual(Array(8).fill(false));
    expect(back.map((r) => Boolean(r.overCap))).toEqual([...Array(7).fill(false), true]);
    await end('ok1');
    expect((await start('unk', null)).memoryPressure).toBeUndefined();
    const rep = scheduleReport({ projectRoot: root, missionId: mid() });
    expect(rep.denied.byReason).toEqual({ 'memory-pressure': 2, 'over-cap': 1 });
    expect(row('low2')).toMatchObject({ state: 'queued', denial: { reason: 'memory-pressure', availableMb: 150, criticalFreeMb: 200 } });
  });

  it('V5-04:166 the real machine reading reaches the hook refusal, which asks nothing of the owner; work already running is kept', async () => {
    setup({ criticalFreeMb: 1_000_000_000 });
    expect((await call('r1', 'Write src/r1.js')).verdict?.permissionDecision).not.toBe('deny');
    const second = await call('r2', 'Write src/r2.js');
    expect(second.verdict.permissionDecision).toBe('deny');
    expect(second.availableMb).toBeGreaterThan(0);
    expect(second.verdict.permissionDecisionReason).toBe(`Memory is low (${second.availableMb} MB available, limit 1000000000 MB) and 1 job(s) are running: only one runs at a time until memory recovers. Wait for one to finish, then start this again with a new id, or do it inline. No owner action is needed.`);
    expect(row('r1').state).toBe('active');
    await end('r1');
    expect((await call('r3', 'Write src/r2.js')).verdict?.permissionDecision).not.toBe('deny');
    expect(row('r2').admittedAs).toBe('r3');
  });

  it('V5-04:166 a lowered host limit applies at the next admission without restarting anything', async () => {
    setup(); const cfg = (o) => fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ orchestration: { criticalFreeMb: 0, ...o } }));
    for (const i of [1, 2, 3]) await call(`h${i}`, `Write src/h${i}.js`);
    cfg({ hostSubagentLimits: { claude: 3 } });
    expect((await call('h4', 'Write src/h4.js')).verdict.permissionDecisionReason).toContain('3 subagents already running');
    cfg({ hostSubagentLimits: { claude: 4 } });
    expect((await call('h5', 'Write src/h4.js')).verdict?.permissionDecision).not.toBe('deny');
    expect(row('h1').state).toBe('active');
  });

  it('V5-04:166 the threshold is 200 MB by default, can be switched off, and a bad value is reported', () => {
    expect([resolveCriticalFreeMb(null), resolveCriticalFreeMb({ orchestration: { criticalFreeMb: 0 } }), resolveCriticalFreeMb({ orchestration: { criticalFreeMb: 900 } }), resolveCriticalFreeMb({ orchestration: { criticalFreeMb: 'x' } })]).toEqual([200, 0, 900, 200]);
    const errs = (v) => validateRuntimeConfig({ orchestration: { criticalFreeMb: v } }).errors.filter((e) => /criticalFreeMb/.test(e));
    expect([errs(0), errs(500)]).toEqual([[], []]);
    expect(errs(-1)).toHaveLength(1);
  });
});
