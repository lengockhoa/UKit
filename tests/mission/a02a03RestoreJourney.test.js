// V5-01 A02 (raw master recovery) + A03 (new owner steering while several children work): live journeys through the real
// hook entry points (UserPromptSubmit -> PreToolUse/PostToolUse Agent dispatch -> PreCompact -> SessionStart restore) and
// the Codex CLI path (`ukit mission capture/dispatch/checkpoint/restore`). 12 cases, app-heavy budget.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { preCompactStep, sessionRestoreStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus, staleDispatches } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { taskRevision } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const MASTER = [
  'Build the billing portal.',
  '1. Add an invoice list screen to the portal.',
  '2. Add a CSV export for invoices.',
  '3. Write the refund API endpoint.',
  '4. Update the docs page for billing.',
].join('\n');
const STEER = 'Update the CSV export for invoices to use semicolons.';
const hook = (c, p) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...p } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const spawn = (c, id, what, extra = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: what, subagent_type: 'general', ...extra } });
const finish = (c, id, status = 'completed') => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { status } });
const taskOf = async (c, re) => Object.values((await loadGraph(c)).state.tasks).find((t) => re.test(t.title));
const restore = async (c, sessionKey = c.sessionKey) => sessionRestoreStep({ projectRoot: c.projectRoot, payload: { session_id: sessionKey } });
const goal = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);

async function severalChildren(c) {
  await prompt(c, MASTER);
  const [inv, csv, api] = await Promise.all([/invoice list/i, /CSV export/i, /refund API/i].map((re) => taskOf(c, re)));
  await spawn(c, 'toolu_inv', 'Implement the invoice list screen', { task_id: inv.id });
  await spawn(c, 'toolu_csv', 'Implement the CSV export', { task_id: csv.id });
  await spawn(c, 'toolu_api', 'Implement the refund API endpoint', { task_id: api.id, run_in_background: true });
  await finish(c, 'toolu_inv');
  return { inv, csv, api };
}

describe('A02 hook path: compaction then restore with several active children', () => {
  it('restore lists every child dispatch with its state, task and next action', async () => {
    const c = await setup();
    const { csv, api } = await severalChildren(c);
    expect(goal(c).dispatches).toHaveLength(3);
    expect(await preCompactStep({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey } })).toContain('checkpoint #');
    const out = await restore(c);
    expect(out).toMatch(/CHILDREN \(3\):/);
    expect(out).toMatch(new RegExp(`toolu_csv \\[running\\] ${csv.id} r1: Implement the CSV export -> await its result`));
    expect(out).toMatch(new RegExp(`toolu_api \\[running, background\\] ${api.id} r1: Implement the refund API endpoint -> await its result`));
    expect(out).toMatch(/toolu_inv \[completed\].*-> integrate and verify its result/);
    expect(out).toContain('goal G-');
    expect(out).toContain('2 running');
  });
  it('a failed child is shown with a diagnose/escalate next action; a still-running one is not relaunched', async () => {
    const c = await setup();
    await severalChildren(c);
    await finish(c, 'toolu_csv', 'failed');
    const out = await restore(c);
    expect(out).toMatch(/toolu_csv \[failed\].*-> diagnose; retry or escalate once/);
    expect(out).toMatch(/toolu_api \[running, background\].*do not relaunch/);
    expect(out.indexOf('toolu_api')).toBeLessThan(out.indexOf('toolu_csv')); // running children first
  });
  it('the whole raw master, every requirement and the pending tasks survive compaction and a new restore', async () => {
    const c = await setup();
    await severalChildren(c);
    await preCompactStep({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey } });
    const out = await restore(c);
    expect(raw('P-1', c)).toBe(MASTER);
    for (const t of ['invoice list screen', 'CSV export for invoices', 'refund API endpoint', 'docs page for billing']) expect(out).toContain(t);
    expect(out).toMatch(/PENDING \(\d+ open tasks\)/);
  });
  it('more than eight dispatches: the child list is bounded and says how many are not shown', async () => {
    const c = await setup();
    await prompt(c, MASTER);
    for (let i = 0; i < 6; i += 1) await spawn(c, `toolu_x${i}`, `Check module ${i}`);
    for (let i = 0; i < 4; i += 1) await finish(c, `toolu_x${i}`);
    for (let i = 6; i < 10; i += 1) await spawn(c, `toolu_x${i}`, `Check module ${i}`);
    const out = await restore(c);
    expect(out).toMatch(/CHILDREN \(\d+\):/);
    expect(out).toMatch(/\+\d+ more dispatches/);
  });
  it('an unchanged second restore in the same session is deduplicated to a pointer', async () => {
    const c = await setup();
    await severalChildren(c);
    const first = await restore(c);
    expect(first).toContain('CHILDREN');
    expect(await restore(c)).toMatch(/context unchanged since last restore/);
  });
});

describe('A03 hook path: steering one branch while several children work', () => {
  it('only the affected task is revised; its running child is STALE, the others are not', async () => {
    const c = await setup();
    const { csv, inv, api } = await severalChildren(c);
    await prompt(c, STEER);
    const g = await loadGraph(c);
    expect(taskRevision(g.state.tasks[csv.id])).toBe(2);
    expect(taskRevision(g.state.tasks[api.id])).toBe(1);
    expect(taskRevision(g.state.tasks[inv.id])).toBe(1);
    expect(staleDispatches(g, goal(c).dispatches).map((d) => d.toolUseId)).toEqual(['toolu_csv']);
    const out = await restore(c);
    expect(out).toMatch(/STALE dispatch toolu_csv: launched under T-\d+ r1, task now r2/);
    expect(out).not.toMatch(/STALE dispatch toolu_api/);
  });
  it('the steering stays under the same Goal with provenance to the new prompt', async () => {
    const c = await setup();
    await severalChildren(c);
    const before = goal(c).goalId;
    await prompt(c, STEER);
    expect(goal(c).goalId).toBe(before);
    expect(goal(c).dispatches).toHaveLength(3);
    const rev = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'task.revise');
    expect(rev).toHaveLength(1);
    expect(JSON.stringify(rev[0].data)).toMatch(/P-2/);
  });
  it('a child launched after the steering carries the new revision and is not stale', async () => {
    const c = await setup();
    const { csv } = await severalChildren(c);
    await prompt(c, STEER);
    await spawn(c, 'toolu_csv2', 'Re-implement the CSV export with semicolons', { task_id: csv.id });
    const d = goal(c).dispatches.find((x) => x.toolUseId === 'toolu_csv2');
    expect(d).toMatchObject({ taskId: csv.id, taskRevision: 2 });
    expect(staleDispatches(await loadGraph(c), goal(c).dispatches).map((x) => x.toolUseId)).toEqual(['toolu_csv']);
  });
});

describe('A02/A03 Codex CLI path (no hooks)', () => {
  const cli = async (c, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, ...args], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };
  const key = 'codex-j1';
  const mk = async () => { const c = await setup(key); await cli(c, 'capture', MASTER); return c; };
  it('capture + dispatch start x3 + checkpoint, then restore from a NEW session shows every child', async () => {
    const c = await mk();
    await cli(c, 'dispatch', 'start', 'cx_inv', 'Implement the invoice list screen');
    await cli(c, 'dispatch', 'start', 'cx_csv', 'Implement the CSV export', '--task', 'T-3');
    await cli(c, 'dispatch', 'start', 'cx_api', 'Implement the refund API endpoint', '--background');
    await cli(c, 'dispatch', 'end', 'cx_inv', 'completed');
    await cli(c, 'checkpoint');
    const fresh = await cli({ ...c, sessionKey: 'codex-new-session' }, 'restore');
    expect(fresh.code).toBe(0);
    expect(fresh.out).toMatch(/CHILDREN \(3\):/);
    expect(fresh.out).toMatch(/cx_csv \[running\].*await its result/);
    expect(fresh.out).toMatch(/cx_api \[running, background\]/);
    expect(fresh.out).toMatch(/cx_inv \[completed\].*integrate and verify/);
    expect(fresh.out).toContain('refund API endpoint');
  });
  it('steering through `capture` marks the running child stale in the next restore', async () => {
    const c = await mk();
    await cli(c, 'dispatch', 'start', 'cx_csv', 'Implement the CSV export for invoices', '--task', 'T-3');
    await cli(c, 'capture', STEER);
    const out = await cli(c, 'restore');
    expect(out.out).toMatch(/STALE dispatch cx_csv: launched under T-3 r1, task now r2/);
    expect(out.out).toMatch(/cx_csv \[running\]/);
  });
  it('the raw master is recoverable verbatim in the new session', async () => {
    const c = await mk();
    await cli(c, 'checkpoint');
    const out = await cli({ ...c, sessionKey: 'codex-new-session' }, 'recall', 'refund');
    expect(out.out).toMatch(/refund/i);
    expect(raw('P-1', c)).toBe(MASTER);
  });
  it('restore output never leaks the project path of the temp root', async () => {
    const c = await mk();
    const out = await cli(c, 'restore');
    expect(out.out).not.toContain(fs.realpathSync(c.projectRoot));
  });
});
