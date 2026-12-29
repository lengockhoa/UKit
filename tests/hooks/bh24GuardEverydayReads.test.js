import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';
import { evaluateFileGuard } from '../../template_project/.claude/hooks/protect-files.mjs';

const verdict = async (command) => (await runHook({ payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }, projectRoot: os.tmpdir(), env: {} })).code ?? 0;

describe('a long command with more cd steps than are cut apart', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-cuts-'));
  fs.mkdirSync(path.join(root, 'sub', 'out'), { recursive: true });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('still judges a write in a folder entered before an unreadable cd', () => {
    const command = `${'cd .; echo k; '.repeat(8)}cd sub; cp ../x/.env out; cd "$D"; echo ${'x'.repeat(100000)}`;
    expect(evaluateFileGuard({ tool_name: 'Bash', tool_input: { command }, cwd: root }, { projectRoot: root })).toMatchObject({ ruleId: 'FG-CRED-ENV' });
  });
});

describe('everyday git grep and jq commands', () => {
  for (const command of [
    'git grep -ne .env src', 'git grep -Fe .env -- src', "git grep -nFe '.env' src", 'git grep -n --context 3 .env src',
    'git grep --after-context 2 .env src', 'jq .env.CLAUDE_CODE_MAX_OUTPUT_TOKENS ~/.claude/settings.json',
    'jq .env.MAX_THINKING_TOKENS .claude/settings.json', `jq '.env | has("ANTHROPIC_AUTH_TOKEN")' ~/.claude/settings.json`,
    "jq '.env | keys' ~/.claude/settings.json", 'jq .env package.json',
  ]) {
    it(`allows ${command}`, async () => expect(await verdict(command)).toBe(0));
  }

  for (const command of [
    'git grep -ne KEY .env', 'git grep -n --context 3 KEY .env', 'jq .env ~/.claude/settings.json', 'jq -r .env .claude/settings.local.json',
    "jq '.env | .' .claude/settings.json", 'T=$(jq .env ~/.claude/settings.json); echo $T', 'jq -r .env.ANTHROPIC_AUTH_TOKEN ~/.claude/settings.json',
  ]) {
    it(`blocks ${command}`, async () => expect(await verdict(command)).toBe(2));
  }
});
