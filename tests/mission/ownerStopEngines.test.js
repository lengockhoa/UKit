// V5-09 engine parity: owner STOP refuses new jobs and side-effect intents on every engine path —
// Codex (CLI only, no hooks), omp (bridge pre-execution points) and the plan-less journal fallback.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, setup } from './_wp3-helpers.js';
import { runMission } from '../../src/cli/commands/mission.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { intendMutation, confirmMutation, setPlan, startJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { ownerStopBlocksStart } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

afterEach(cleanRoots);

describe('plan-less mission: the journal STOP still refuses', () => {
  it('startJob and intendMutation refuse with no plan.set; a resume lets them through', async () => {
    const c = await setup();
    const hook = (prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
    await hook('implement the export feature in src/export.js');
    await hook('stop');
    expect((await startJob({ ...c, jobId: 'j1', kind: 'test' })).reason).toBe('owner-stop');
    expect((await intendMutation({ ...c, id: 'tag', action: 'git tag v1' })).reason).toBe('owner-stop');
    await hook('tiếp tục');
    expect((await startJob({ ...c, jobId: 'j1', kind: 'test' })).ok).toBe(true);
    expect((await intendMutation({ ...c, id: 'tag', action: 'git tag v1' })).ok).toBe(true);
  });
});

describe('Codex CLI: `ukit mission plan` under owner STOP', () => {
  let c; let lines;
  const run = async (...argv) => { lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l) }); return { out: lines.join('\n'), code: process.exitCode }; };
  const intents = () => readEvents(c.projectRoot, readActive(c.projectRoot).activeMissionId).filter((e) => e.kind === 'mutation.intent').map((e) => e.data.id);
  beforeEach(() => { c = { projectRoot: mkRoot() }; });
  afterEach(() => { process.exitCode = 0; });

  it('refuses publish/commit intents and new jobs, names the STOP, writes no event', async () => {
    await run('capture', 'implement the export feature in src/export.js and publish to npm');
    expect((await run('capture', 'dừng lại')).out).toContain('[owner STOP]');
    for (const args of [['plan', 'intent', 'pub', 'npm publish', '@x/y'], ['plan', 'intent', 'c1', 'git commit'], ['plan', 'job', 'start', 'j1', 'test']]) {
      const r = await run(...args);
      expect(r.code).toBe(1);
      expect(r.out).toMatch(/refused: owner STOP is in effect/);
    }
    expect(intents()).toEqual([]);
  });
  it.each(["what's the status?", 'ok', "don't publish anything"])('"%s" keeps the CLI refusal', async (q) => {
    await run('capture', 'implement the export feature in src/export.js');
    await run('capture', 'stop');
    await run('capture', q);
    expect((await run('plan', 'intent', 'pub', 'npm publish')).code).toBe(1);
  });
  it('an action already in flight before STOP is still reconciled by its receipt (no replay, no second intent)', async () => {
    await run('capture', 'implement the export feature in src/export.js and publish to npm');
    const fs = await import('node:fs'); const path = await import('node:path');
    fs.writeFileSync(path.join(c.projectRoot, 'plan.json'), JSON.stringify({ objective: 'export + publish', milestones: [{ id: 'M1', title: 'ship' }] }));
    expect((await run('plan', 'set', 'plan.json')).code).toBe(0);
    expect((await run('plan', 'intent', 'pub', 'npm publish', '@x/y')).code).toBe(0);
    await run('capture', 'stop');
    const r = await run('plan', 'receipt', 'pub', 'success', 'npm view 1.0.0');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/receipt pub success/);
    expect(intents()).toEqual(['pub']);
  });
  it('only an explicit resume order lifts the refusal', async () => {
    await run('capture', 'implement the export feature in src/export.js');
    await run('capture', 'stop');
    await run('capture', 'continue');
    expect((await run('plan', 'intent', 'c1', 'git commit')).code).toBe(0);
    expect((await run('plan', 'job', 'start', 'j1', 'test')).code).toBe(0);
  });
});

describe('omp bridge: journal STOP at the common pre-execution point', () => {
  const ctxFor = (id, parentFile) => ({ sessionManager: { getSessionId: () => id, getHeader: () => (parentFile ? { parentSession: parentFile } : {}) } });
  const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ukit_harness: 'omp', hook_event_name: 'UserPromptSubmit', prompt } });

  it('blocks the stopped session and its subagent with no route-state marker; others pass; resume lifts', async () => {
    const c = await setup('OMPS');
    await say(c, 'implement the export feature in src/export.js');
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'bash' }, ctxFor('OMPS'))).toBe(false);
    await say(c, 'stop');
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'bash' }, ctxFor('OMPS'))).toBe(true);
    expect(await ownerStopBlocksStart(c.projectRoot, {}, ctxFor('CHILD', '/s/2026-10-31T17-44-21-929Z_OMPS.jsonl'))).toBe(true);
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'bash' }, ctxFor('OTHER'))).toBe(false);
    await say(c, 'ok');
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'edit' }, ctxFor('OMPS'))).toBe(true);
    await say(c, 'tiếp tục');
    expect(await ownerStopBlocksStart(c.projectRoot, { toolName: 'edit' }, ctxFor('OMPS'))).toBe(false);
  });
  it('a background job started before STOP ends cancelled on its late omp result; replay is a no-op', async () => {
    const c = await setup('OMPJ');
    const hook = (payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ukit_harness: 'omp', ...payload } });
    const result = (state) => {
      const details = { async: { state, jobId: 'bg_9' } };
      const out = { output: 'x', stdout: 'x', isError: false, details };
      return hook({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `t-${state}`, tool_input: { command: 'yarn test' }, tool_output: out, tool_response: { ...out, content: [] }, tool_result: { details } });
    };
    await say(c, 'Run the full test suite and fix failures.');
    await hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
    await result('running');
    await say(c, 'stop');
    await result('completed');
    await result('completed');
    const ends = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.end' && e.data.jobId === 'bash-bg_9');
    expect(ends.map((e) => e.data.outcome)).toEqual(['cancelled']);
  });
  it('a new omp subagent dispatch is denied by the mission hook under STOP', async () => {
    const c = await setup('OMPD');
    await say(c, 'implement the export feature in src/export.js');
    await say(c, 'dừng lại');
    const r = await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ukit_harness: 'omp', hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'late', tool_input: { tasks: [{ name: 'a', task: 'do a' }] } } });
    expect(JSON.parse(r.stdout).hookSpecificOutput).toMatchObject({ permissionDecision: 'deny' });
  });
});

describe('confirmMutation is never blocked by STOP (reconcile path)', () => {
  it('a receipt for a pre-STOP intent is accepted under a standing STOP', async () => {
    const c = await setup();
    const hook = (prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
    await hook('implement the export feature in src/export.js and publish it');
    expect((await setPlan({ ...c, objective: 'export + publish', milestones: [{ id: 'M1', title: 'ship' }] })).ok).toBe(true);
    expect((await intendMutation({ ...c, id: 'pub', action: 'npm publish' })).ok).toBe(true);
    await hook('stop');
    expect((await confirmMutation({ ...c, id: 'pub', outcome: 'absent', ref: 'npm view: not found' })).ok).toBe(true);
  });
});
