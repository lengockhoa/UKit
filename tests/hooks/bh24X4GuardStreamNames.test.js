// /dev/stderr stands for the stream of the command, whatever the hook process has as its own stderr (here a log file).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const HOOK = fileURLToPath(new URL('../../template_project/.claude/hooks/protect-files.mjs', import.meta.url));
let root;
let log;
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x4-streams-'));
  log = fs.openSync(path.join(root, 'stderr.log'), 'w');
});
afterAll(() => {
  fs.closeSync(log);
  fs.rmSync(root, { recursive: true, force: true });
});

const status = (command) => spawnSync(process.execPath, [HOOK], {
  input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: root, session_id: 's' }),
  env: { ...process.env, HOME: root, USERPROFILE: root, PROJECT_ROOT: root, CLAUDE_PROJECT_DIR: root },
  stdio: ['pipe', 'pipe', log],
  timeout: 20000,
}).status;

describe('file guard and the standard streams', () => {
  it.each(['echo "lỗi" > /dev/stderr', 'echo a | tee /dev/stderr', 'echo a > /dev/stdout'])('allows %s', (command) => {
    expect(status(command)).toBe(0);
  });
  it.each(['echo a > /dev/disk0', 'echo a > /dev/fd/../disk0'])('still refuses %s', (command) => {
    expect(status(command)).toBe(2);
  });
});
