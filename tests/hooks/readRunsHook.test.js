// The advice to give a long run of reads to a subagent, through the real recording hook (17 cases, integration).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/record-execution.mjs';

let root;
let transcript;
let n;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-read-runs-'));
  transcript = path.join(root, 'session.jsonl');
  n = 0;
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

/** One finished call; `request` is the model request it belongs to, a new one unless given. */
function call({ request, chars = 3_000, ...fields } = {}) {
  n += 1;
  const id = `call-${n}`;
  const message = { id: request ?? `request-${n}`, role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash' }] };
  fs.appendFileSync(transcript, `${JSON.stringify({ type: 'assistant', message })}\n`);
  return {
    hook_event_name: 'PostToolUse', session_id: 's1', transcript_path: transcript, tool_name: 'Bash', tool_use_id: id,
    tool_input: { command: 'cat SECRET-NAME.txt' }, tool_response: { stdout: 'S'.repeat(chars), stderr: '' }, ...fields,
  };
}
const send = async (payload) => (await runHook({ payload, projectRoot: root, env: {} })).stdout;
const told = (out) => out.includes('read-only subagent');
/** The numbers of the calls that got the advice. */
async function calls(count, make = () => ({})) {
  const found = [];
  for (let i = 1; i <= count; i += 1) if (told(await send(call(make(i))))) found.push(i);
  return found;
}
const prompt = (text, fields = {}) => send({ hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: text, ...fields });

describe('one line per run', () => {
  it('at the 8th request, as context for the model and nothing else', async () => {
    expect(await calls(7)).toEqual([]);
    const out = JSON.parse(await send(call()));
    expect(Object.keys(out)).toEqual(['hookSpecificOutput']);
    expect(Object.keys(out.hookSpecificOutput)).toEqual(['hookEventName', 'additionalContext']);
    expect(out.hookSpecificOutput.additionalContext).toContain('at most 2,000 tokens with file:line');
    expect(await calls(12)).toEqual([]);
  });
  it('omp gets plain text', async () => {
    await calls(7);
    expect(await send(call({ ukit_harness: 'omp' }))).toMatch(/^UKit: 8 or more requests/);
  });
  it('one JSON document when the step has another message too', async () => {
    fs.writeFileSync(path.join(root, 'a.txt'), 'x');
    const read = () => ({ tool_name: 'Read', tool_input: { file_path: 'a.txt' }, tool_response: { file: { content: 'x'.repeat(3_000) } } });
    await calls(7, read);
    const out = JSON.parse(await send(call(read())));
    expect(out.systemMessage).toContain('read 8x unchanged');
    expect(told(out.hookSpecificOutput.additionalContext)).toBe(true);
  });
  it.each([
    ['an edit', () => send(call({ tool_name: 'Edit', tool_input: { file_path: 'a' } }))],
    ['a delegation', () => send(call({ tool_name: 'Agent', tool_input: { prompt: 'x' } }))],
    ['a new owner message', () => prompt('next')],
  ])('%s starts over', async (_name, end) => {
    expect(await calls(6)).toEqual([]);
    await end();
    expect(await calls(9)).toEqual([8]);
  });
  it('a notification does not', async () => {
    await calls(6);
    await prompt('<task-notification>done</task-notification>');
    await prompt('done', { ukit_prompt_origin: 'system' });
    expect(await calls(3)).toEqual([2]);
  });
});

describe('silent', () => {
  it.each([
    ['for tiny commands', () => ({ chars: 300 })],
    ['while waiting for a job', () => ({ tool_input: { command: 'sleep 5; tail -3 log' } })],
    ['for parallel calls of one request', () => ({ request: 'same' })],
    ['in a subagent on Claude Code', () => ({ agent_id: 'a1' })],
    ['in a subagent on omp', () => ({ ukit_subagent_session: true })],
  ])('%s', async (_name, make) => expect(await calls(12, make)).toEqual([]));
  it('when switched off', async () => {
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ tokenPipeline: { delegationAdvice: false } }));
    expect(await calls(10)).toEqual([]);
  });
  it('after an owner message that wants no agents, until one asks for them', async () => {
    for (const text of ['Không dùng agent phụ nhé', 'tiếp tục', 'do it without subagents', 'tự làm, không giao việc cho ai']) {
      await prompt(text);
      expect(await calls(9)).toEqual([]);
    }
    await prompt('ok, use a subagent now');
    expect(await calls(9)).toEqual([8]);
  });
  it('not after a message where "agent" is about the code', async () => {
    await prompt('there is no agent field in this file, fix it');
    expect(await calls(9)).toEqual([8]);
  });
});

describe('state', () => {
  it('two sessions count alone; calls at the same time give one line; a failed call counts without one', async () => {
    expect(await calls(18, (i) => ({ session_id: i % 2 ? 's2' : 's3' }))).toEqual([15, 16]);
    await calls(6);
    expect(await calls(1, () => ({ hook_event_name: 'PostToolUseFailure', tool_response: undefined, error: 'S' }))).toEqual([]);
    const outs = await Promise.all(Array.from({ length: 5 }, () => call()).map(send));
    expect(outs.filter(told)).toHaveLength(1);
  });
  it('keeps no text of the conversation', async () => {
    await calls(3);
    const dir = path.join(root, '.ukit', 'storage', 'cache', 'read-runs');
    const files = fs.readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, files[0]), 'utf8')).toMatch(/^(?:read [0-9a-f]{12} [0-9a-f]{12} \d+ \d+\n){3}$/);
  });
});
