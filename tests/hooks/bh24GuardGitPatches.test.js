import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

let proj;
beforeAll(() => { proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-gitpatches-')); });
afterAll(() => { fs.rmSync(proj, { recursive: true, force: true }); });

const verdict = async (command) => (await runHook({
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } },
  projectRoot: proj,
  env: { PROJECT_ROOT: proj, CLAUDE_PROJECT_DIR: proj },
})).code;

describe('sensitive-data-guard: other git commands that print a secret file', () => {
  it.each([
    'git show .env',
    'git show HEAD .env',
    'git blame .env',
    'git blame -L 1,5 .env',
    'git annotate .env',
    'git stash show -p stash@{0} -- .env',
    'git archive HEAD .env',
    'git log -p --stat .env',
    'git log -5p .env',
    'git log -L 1,5:.env',
    'git log -L:fn:.env',
    'git diff --stat -p .env',
    'git diff -s -p .env',
    'git diff --stat --binary .env',
    'git diff -S -s -- .env',
    'git grep API_KEY -- .env',
    'git grep -e TOKEN .env',
    'git whatchanged -p .env',
    'git format-patch --stdout -1 HEAD -- .env',
  ])('blocks %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });

  it.each([
    'git show --stat .env',
    'git show -s HEAD .env',
    'git diff -s -- .env',
    'git show --name-only HEAD',
    'git blame .env.example',
    'git grep .env',
    'git grep -n .env src',
    'git grep -l TOKEN .env',
    'git grep -c TOKEN .env',
    'git whatchanged .env',
    'git format-patch -1 HEAD -- .env',
    'git stash show -p',
    'git log -L 1,5:src/a.js',
    'git archive -o out.tar HEAD src',
    'git log --stat -- .env',
    'git rm --cached .env',
    'git ls-files .env',
  ])('allows %s', async (command) => {
    expect(await verdict(command)).toBe(0);
  });
});
