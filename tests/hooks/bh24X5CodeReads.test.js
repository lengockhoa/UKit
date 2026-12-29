import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';

let proj;
beforeAll(() => { proj = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x5-codereads-')); });
afterAll(() => { fs.rmSync(proj, { recursive: true, force: true }); });

const verdict = async (command) => (await runHook({
  payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } },
  projectRoot: proj,
  env: { PROJECT_ROOT: proj, CLAUDE_PROJECT_DIR: proj },
})).code;

describe('sensitive-data-guard: code that reads a secret after a regex literal or inside eval/exec', () => {
  it.each([
    `node -e "const q=/'/; require('child_process').execSync('cat .env')"`,
    `node -e "eval(\\"require('child_process').execSync('cat .env')\\")"`,
    `node <<'JS'\nconst q=/'/; require('child_process').execSync('cat .env')\nJS`,
    `python3 -c "exec('import os; os.system(\\'cat .env\\')')"`,
    `python3 - <<'PY'\nexec("import os; os.system('cat .env')")\nPY`,
  ])('refuses %s', async (command) => {
    expect(await verdict(command)).toBe(2);
  });

  it.each([
    `python3 -c 'print(f"run cat .env to see")'`,
    `node -e "console.log('eval(cat .env)')"`,
    `node -e "const re=/it's/; console.log(re.test('its'))"`,
    `node -e "const a = 4 / 2; console.log(a, 'cat .env')"`,
  ])('allows %s', async (command) => {
    expect(await verdict(command)).toBe(0);
  });
});
