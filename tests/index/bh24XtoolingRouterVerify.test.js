// @test-size medium
// The skill-router hook's verification commands follow the same test-script rules as verification-plan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const TEMPLATE = fileURLToPath(new URL('../../template_project/.claude', import.meta.url));
const made = [];
afterAll(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

function route(testScript) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'bh24-xt-route-'));
  made.push(dir);
  fs.cpSync(TEMPLATE, path.join(dir, '.claude'), { recursive: true });
  const files = {
    'package.json': JSON.stringify({ name: 'x', scripts: { test: testScript } }),
    'tools/calc.py': 'def add(a, b):\n    return a + b\n',
    'tools/test_calc.py': 'from calc import add\n\ndef test_add():\n    assert add(1, 2) == 3\n',
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  const env = { ...process.env, HOME: dir, CODEX_HOME: path.join(dir, '.ch'), CLAUDE_PROJECT_DIR: dir, UKIT_CODEX_PLUGIN: 'off', UKIT_HOOK_DEADLINE_MS: '30000' };
  spawnSync(process.execPath, ['.claude/ukit/index/refresh-index.mjs'], { cwd: dir, env, timeout: 60000 });
  spawnSync(path.join(dir, '.claude/hooks/skill-router.sh'), [], {
    cwd: dir, env, timeout: 60000,
    input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'tools/calc.py'), old_string: 'a + b', new_string: 'b + a' }, prompt: 'fix the security bug in tools/calc.py add()' }),
  });
  return JSON.parse(fs.readFileSync(path.join(dir, '.claude/ukit/skill-router-state.json'), 'utf8')).routeSummary;
}

describe.skipIf(process.platform === 'win32')('router verification commands', () => {
  it.each([
    ['vitest run'],
    ['npm run test --workspaces'],
  ])('does not append a Python test to "%s"', (script) => {
    const summary = route(script);
    expect(summary.primaryCommands).toEqual(['npm test']);
    expect(summary.fallbackCommands).toEqual([]);
  });
});
