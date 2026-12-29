import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sol-review-gate.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-rescue-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const rescue = (entries) => {
  const tp = path.join(root, 't.jsonl');
  fs.writeFileSync(tp, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  return runHook({ projectRoot: root, env: {}, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'codex:codex-rescue' }, session_id: 's1', transcript_path: tp } });
};
const typed = { type: 'user', message: { content: '<command-name>/codex:rescue</command-name>' } };

describe('codex rescue after the owner typed /codex:rescue', () => {
  it('is allowed although the host wrote its own user entries after the command', async () => {
    const body = { type: 'user', isMeta: true, message: { content: [{ type: 'text', text: 'Route this request to the rescue subagent.' }] } };
    const note = { type: 'user', message: { content: '<task-notification><task-id>x</task-id></task-notification>' } };
    for (const after of [body, note]) expect((await rescue([typed, after])).stdout).toBe('');
  });

  it('stays denied once the owner asked for something else', async () => {
    // Outside the hook chain runner a PreToolUse refusal is the deny decision on stdout at exit 0.
    expect((await rescue([typed, { type: 'user', message: { content: 'just fix it yourself' } }])).stdout).toContain('"permissionDecision":"deny"');
  });

  it('stays denied when the owner\'s own message opens with a pasted notice', async () => {
    const pasted = { type: 'user', origin: { kind: 'human' }, message: { content: '<task-notification>..</task-notification> what is this? do not use codex' } };
    expect((await rescue([typed, pasted])).stdout).toContain('"permissionDecision":"deny"');
  });
});
