// Owner rule: deep-thinking / high-focus work stays on Opus (smart); when unsure between code and smart, choose smart.
// Routine everyday implementation stays on code. Unit table for the cue plus real dispatches for the tier.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setup, cleanRoots } from './_wp3-helpers.js';
import { dispatchStep, deepThinkingCue } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

let home; let oldHome;
beforeEach(() => { oldHome = process.env.HOME; home = fs.mkdtempSync(path.join(os.tmpdir(), 'deep-home-')); process.env.HOME = home; });
afterEach(() => {
  if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  fs.rmSync(home, { recursive: true, force: true }); cleanRoots();
});

async function dispatchOf(prompt) {
  const c = await setup();
  const payload = { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'd1', session_id: c.sessionKey, permission_mode: 'default', tool_input: { description: 'task', prompt, subagent_type: 'general-purpose' } };
  const r = await dispatchStep({ projectRoot: c.projectRoot, config: {}, payload });
  const d = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'd1').data;
  return { d, model: r.verdict?.updatedInput?.model };
}

describe('deep-thinking cue', () => {
  it.each([
    ['Find the root cause of the intermittent deadlock across the scheduler and worker modules', 'root cause'],
    ['Investigate why the memory usage keeps growing in the worker', 'memory/performance'],
    ['Plan the migration from REST to GraphQL', 'architecture'],
    ['Fix the race condition in src/queue.js', 'concurrency'],
    ['Decide the architecture tradeoff between a queue and polling', 'architecture'],
    ['Do a security audit of the login flow', 'security'],
    ['Track down the data corruption in the ledger export', 'data integrity'],
    ['Fix the memory leak in src/pool.js', 'memory/performance'],
  ])('%s -> smart cue', (text, cue) => {
    expect(deepThinkingCue(text)).toBe(cue);
  });

  it.each([
    'Fix the crash when config.json is empty in src/core/config.js and add a regression test',
    'Add pagination to the users API with tests',
    'Make the failing test tests/api/users.test.js pass',
    'Write unit tests for src/utils/date.js covering edge cases',
    'Rename the function parseConfig to loadConfig',
    'Do not diagnose anything; add a --json flag to the status command',
  ])('%s -> no cue', (text) => {
    expect(deepThinkingCue(text)).toBe('');
  });
});

describe('deep-thinking dispatch tier', () => {
  it.each([
    'Investigate why the memory usage keeps growing in the worker',
    'Plan the migration from REST to GraphQL',
    'Fix the race condition in src/queue.js',
    'Find the root cause of the intermittent deadlock across the scheduler and worker modules',
  ])('binds opus: %s', async (prompt) => {
    const { d, model } = await dispatchOf(prompt);
    expect(d).toMatchObject({ tier: 'smart', effort: 'high' });
    expect(model).toBe('opus');
  });

  it.each([
    'Fix the crash when config.json is empty in src/core/config.js and add a regression test',
    'Add pagination to the users API with tests',
  ])('stays sonnet: %s', async (prompt) => {
    const { d, model } = await dispatchOf(prompt);
    expect(d.tier).toBe('code');
    expect(model).toBe('sonnet');
  });
});
