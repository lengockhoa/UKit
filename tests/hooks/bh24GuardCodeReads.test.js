import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

let proj;
beforeAll(() => { proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-codereads-')); });
afterAll(() => { fs.rmSync(proj, { recursive: true, force: true }); });

const verdict = async (command) => (await runHook({
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } },
  projectRoot: proj,
  env: { PROJECT_ROOT: proj, CLAUDE_PROJECT_DIR: proj },
})).code;

describe('sensitive-data-guard: one-liners and jq filters that print a secret', () => {
  it.each([
    "python -c \"print(open('.env').read())\"",
    "python3 -c 'print(open(\".env\").read())'",
    "python3 -Ic \"import json;print(json.load(open('credentials.json')))\"",
    "python3.12 -c \"from pathlib import Path;print(Path('.env').read_text())\"",
    "node -e \"console.log(require('fs').readFileSync('.env','utf8'))\"",
    "node -p \"require('./credentials.json')\"",
    "node --eval \"require('fs').createReadStream('.env').pipe(process.stdout)\"",
    "python -c \"print(open(\\\".env\\\").read())\"",
    "jq -r .env.ANTHROPIC_AUTH_TOKEN ~/.claude/settings.json",
    "jq '.env[\"ANTHROPIC_AUTH_TOKEN\"]' ~/.claude/settings.json",
    "jq '.env | .API_KEY' .claude/settings.local.json",
    "echo $(jq -r '.env[\"API_KEY\"]' ~/.claude/settings.json)",
    "jq -r '.env | .AUTH_TOKEN' < ~/.claude/settings.json",
  ])('blocks %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });

  it.each([
    "python -c \"print(open('.env.example').read())\"",
    "python3 -c \"open('.env','w').write('A=1')\"",
    "python3 -c \"open('out.txt').read()\"",
    "python -c \"import os;print(os.path.exists('.env'))\"",
    "node -e \"require('fs').writeFileSync('.env','A=1')\"",
    "node -e \"console.log(require('./package.json').version)\"",
    "node -e \"require('dotenv').config()\"",
    "python3 script.py .env.example",
    "jq .env.NODE_ENV ~/.claude/settings.json",
    "jq '.env | keys' ~/.claude/settings.json",
    "jq .env.AUTH_URL config/app.json",
    "jq .permissions .claude/settings.json",
    "python3 -m json.tool package.json",
  ])('allows %s', async (command) => {
    expect(await verdict(command)).toBe(0);
  });
});
