// V5-03/V5-09: the prompt step that lifts an owner STOP can run out of time on a busy machine. The mission journal still
// holds the resume order, so the session's leftover STOP marker must not keep every tool refused; nothing else lifts it.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { ownerStopBlocksStart } from '../../../template_project/.omp/hooks/pre/ukit-bridge.js';

afterEach(cleanRoots);
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: 'A', hook_event_name: 'UserPromptSubmit', prompt } });
const marker = (c, ts = Date.now()) => {
  const dir = path.join(c.projectRoot, '.ukit', 'storage', 'cache', 'route-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'A.json'), JSON.stringify({ sessionId: 'A', taskInstanceId: 't', ownerControl: { kind: 'stop', sessionId: 'A', ts } }));
};
const claude = async (c) => (await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 'A', tool_name: 'Read' } })).stdout.includes('deny');
const both = async (c) => [await claude(c), await ownerStopBlocksStart(c.projectRoot, { sessionId: 'A' }, { sessionManager: { getSessionId: () => 'A' } })];
const stopped = async () => {
  const c = await setup('A');
  await say(c, 'implement the export feature in src/export.js');
  await say(c, 'stop');
  marker(c);
  await new Promise((r) => setTimeout(r, 5));
  return c;
};

describe('a leftover STOP marker follows the mission journal', () => {
  it('a later owner work order lifts it on Claude Code and omp', async () => {
    const c = await stopped();
    expect(await both(c)).toEqual([true, true]);
    await say(c, 'continue the export feature');
    expect(await both(c)).toEqual([false, false]);
  });
  it('a question, a prohibition or a bare ok does not lift it', async () => {
    const c = await stopped();
    for (const text of ['what is the status?', "don't publish anything", 'ok']) {
      await say(c, text);
      expect(await both(c), text).toEqual([true, true]);
    }
  });
  it('a STOP newer than the last work order stands', async () => {
    const c = await stopped();
    await say(c, 'continue the export feature');
    marker(c, Date.now() + 60_000);
    expect(await both(c)).toEqual([true, true]);
  });
  it('without a journaled STOP the marker stands', async () => {
    const c = await setup('A');
    marker(c, Date.now() - 60_000);
    expect(await both(c)).toEqual([true, true]);
    await say(c, 'implement the export feature in src/export.js');
    expect(await both(c)).toEqual([true, true]);
  });
  it('V5-03:077 an order whose source is not the owner, or which is older than the marker, is not used to lift it', async () => {
    const c = await stopped();
    await say(c, '<task-notification>\n<task-id>b1</task-id>\n<summary>continue the export feature</summary>\n</task-notification>');
    expect(await both(c)).toEqual([true, true]);
    await say(c, 'continue the export feature'); marker(c, Date.now() + 60_000); expect(await both(c)).toEqual([true, true]);
    marker(c, Date.now() - 60_000); expect(await both(c)).toEqual([false, false]);
  });
  it('V5-03:194 each host refuses in its own form: a permission answer on Claude Code, a block on omp, and no hook file for Codex', async () => {
    const c = await stopped(); const out = JSON.parse((await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 'A', tool_name: 'Bash' } })).stdout);
    expect(out.hookSpecificOutput).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny' }); expect(await ownerStopBlocksStart(c.projectRoot, { sessionId: 'A' }, {})).toBe(true);
    const root = new URL('../../../template_project/', import.meta.url); expect(fs.readFileSync(new URL('.claude/settings.json', root), 'utf8')).toContain('owner-stop-gate.mjs'); expect(fs.existsSync(new URL('.codex/hooks.json', root))).toBe(false);
  });
  it('V5-03:196 callers keep what they rely on: a stopped session can always end its turn, and another session is untouched', async () => {
    const c = await stopped(); const run = (payload) => gate({ projectRoot: c.projectRoot, env: {}, payload: { session_id: 'A', ...payload } });
    for (const hook_event_name of ['Stop', 'SubagentStop', 'PostToolUse', 'UserPromptSubmit']) expect(await run({ hook_event_name }), hook_event_name).toEqual({ code: 0, stdout: '', stderr: '' });
    expect((await run({ hook_event_name: 'PreToolUse', session_id: 'other', tool_name: 'Edit' })).stdout).toBe(''); expect((await run({ hook_event_name: 'PreToolUse', tool_name: 'Edit' })).code).toBe(0);
  });
});
