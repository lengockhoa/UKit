import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

let proj;
beforeAll(() => { proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-jqgit-')); });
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
    'jq -r .a < credentials.json',
    'jq -n --slurpfile c credentials.json .',
    'jq -n --rawfile e .env .',
    'jq -r --arg n x . secrets.json',
    'yq eval . secrets.yaml',
    'yq secrets.yaml',
    'echo $(jq -r .a secrets.json)',
    'T=$(jq -r .env.ANTHROPIC_AUTH_TOKEN ~/.claude/settings.json); echo "${#T}"',
    'T=$(yq .env.API_TOKEN config.yml)',
    'git show :.env',
    'git show :0:.env',
    'git --git-dir .git show HEAD:.env',
    'git show HEAD -- .env',
    'git diff -- .env',
    'git diff HEAD~1 .env',
    'git log -p -- .env',
  ])('blocks %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });

  it.each([
    'jq .env package.json',
    'jq -r ".scripts" package.json',
    'git show HEAD:.env.example',
    'git show HEAD:src/env.ts',
    'git log --format=%h:%s',
    'jq .key config.json',
    "jq -r '.[].key' data.json",
    'yq .tls.key values.yaml',
    "gh api repos/a/b | jq -r '.key'",
    'jq --arg file server.pem .name data.json',
    'jq -n --args .a server.key',
    "yq -i '.a=1' secrets.yaml",
    'jq . data.json > secrets.json',
    'echo $(jq -r .key config.json)',
    'V=$(jq -r .env.NODE_ENV settings.json)',
    'git cat-file -e HEAD:.env',
    'git cat-file -s HEAD:.env',
    'git show --stat HEAD -- .env',
    'git show HEAD -- .env.example',
    'git show :/fix',
    'git diff --stat -- .env',
    'git diff HEAD~1 -- src/env.ts',
    'git log --oneline -- .env',
  ])('allows %s', async (command) => {
    expect(await verdict(command)).toBe(0);
  });
});
