import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

let proj;
beforeAll(() => { proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-gitreads-')); });
afterAll(() => { fs.rmSync(proj, { recursive: true, force: true }); });

const verdict = async (command) => (await runHook({
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } },
  projectRoot: proj,
  env: { PROJECT_ROOT: proj, CLAUDE_PROJECT_DIR: proj },
})).code;

describe('sensitive-data-guard: git printing a secret file', () => {
  it.each([
    'git show HEAD:.env',
    'git -C app show main:config/credentials.json',
    'git cat-file -p HEAD:.env',
    'git show :.env',
    'git show :0:.env',
    'git --git-dir .git show HEAD:.env',
    'git show HEAD -- .env',
    'git diff -- .env',
    'git diff HEAD~1 .env',
    'git log -p -- .env',
    'git log -p .env',
    'git log --patch -n 3 config/credentials.json',
    'git diff HEAD:.env HEAD~1:.env',
    'git diff HEAD:.env',
  ])('blocks %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });

  it.each([
    'git show HEAD:.env.example',
    'git show HEAD:src/env.ts',
    'git log --format=%h:%s',
    'git cat-file -e HEAD:.env',
    'git cat-file -s HEAD:.env',
    'git show --stat HEAD -- .env',
    'git show HEAD -- .env.example',
    'git show :/fix',
    'git diff --stat -- .env',
    'git diff HEAD~1 -- src/env.ts',
    'git log --oneline -- .env',
    'git log -p -S API_KEY',
    'git log -p --grep .env',
    'git log -p src/env.ts',
    'git log --oneline .env',
    'git diff HEAD:.env.example',
  ])('allows %s', async (command) => {
    expect(await verdict(command)).toBe(0);
  });
});
