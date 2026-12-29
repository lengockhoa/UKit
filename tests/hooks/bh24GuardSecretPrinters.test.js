// @test-serial compares real wall times: the release suite runs it alone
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

describe('sensitive-data-guard: jq and yq printing a secret file', () => {
  it.each([
    'jq . credentials.json',
    'jq -r .private_key config/service-account.json',
    'jq -r .a < credentials.json',
    'jq -n --slurpfile c credentials.json .',
    'jq -n --rawfile e .env .',
    'jq -r --arg n x . secrets.json',
    'yq eval . secrets.yaml',
    'yq secrets.yaml',
    'echo $(jq -r .a secrets.json)',
    'T=$(jq -r .env.ANTHROPIC_AUTH_TOKEN ~/.claude/settings.json); echo "${#T}"',
    'T=$(yq .env.API_TOKEN config.yml)',
  ])('blocks %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });

  it.each([
    'jq .env package.json',
    'jq -r ".scripts" package.json',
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
  ])('allows %s', async (command) => {
    expect(await verdict(command)).toBe(0);
  });
});

describe('sensitive-data-guard: redirects in a long command', () => {
  it('reads a 100 KB run of digits in linear time', async () => {
    const started = Date.now();
    expect(await verdict(`echo ${'1'.repeat(100000)} > out.txt`)).toBe(0);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it.each([
    'jq . 2>/dev/null credentials.json',
    'jq .a 0<secrets.json',
    'jq . &>out credentials.json',
  ])('still sees the file around a redirect in %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });
});
