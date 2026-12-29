import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

let proj;
beforeAll(() => { proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-printers-')); });
afterAll(() => { fs.rmSync(proj, { recursive: true, force: true }); });

const verdict = async (command) => (await runHook({
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } },
  projectRoot: proj,
  env: { PROJECT_ROOT: proj, CLAUDE_PROJECT_DIR: proj },
})).code;

describe('sensitive-data-guard: jq and git printing a secret file', () => {
  it.each([
    'jq . credentials.json',
    'jq -r .private_key config/service-account.json',
    'git show HEAD:.env',
    'git -C app show main:config/credentials.json',
    'git cat-file -p HEAD:.env',
  ])('blocks %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });

  it.each([
    'jq .env package.json',
    'jq -r ".scripts" package.json',
    'git show HEAD:.env.example',
    'git show HEAD:src/env.ts',
    'git log --format=%h:%s',
  ])('allows %s', async (command) => {
    expect(await verdict(command)).toBe(0);
  });
});
