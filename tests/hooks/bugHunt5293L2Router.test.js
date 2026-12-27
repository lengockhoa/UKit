import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const template = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude');
let root;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l2-router-'));
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

// Runs the real hook script in a disposable project and returns the route it stored.
function route(payload, { testScript = 'vitest run', file = '' } = {}) {
  const project = fs.mkdtempSync(path.join(root, 'p-'));
  fs.cpSync(template, path.join(project, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: testScript } }));
  if (file) {
    fs.mkdirSync(path.join(project, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), '');
  }
  spawnSync('bash', [path.join(project, '.claude/hooks/skill-router.sh')], {
    cwd: project,
    timeout: 25000,
    encoding: 'utf8',
    env: { ...process.env, HOME: root, USERPROFILE: root, CLAUDE_PROJECT_DIR: project, UKIT_HOOK_DEADLINE_MS: '20000' },
    input: JSON.stringify({ session_id: 's1', ...payload, ...(file ? { tool_input: { file_path: path.join(project, file) } } : {}) }),
  });
  return JSON.parse(fs.readFileSync(path.join(project, '.claude/ukit/skill-router-state.json'), 'utf8')).routeSummary;
}

describe('hook lane for decomposed Vietnamese', () => {
  it.each(['thêm nút xuất Excel', 'tại sao đăng nhập bị lỗi?'])('routes the NFD twin like NFC: %s', (prompt) => {
    const [nfc, nfd] = ['NFC', 'NFD'].map((form) => route({ hook_event_name: 'UserPromptSubmit', prompt: prompt.normalize(form) }));
    expect(nfd.executionMode).toBe(nfc.executionMode);
    expect(nfd.executionContract.completionEvidence).toEqual(nfc.executionContract.completionEvidence);
  }, 60000);
});

describe('hook verification commands', () => {
  const edit = { hook_event_name: 'PreToolUse', tool_name: 'Edit', prompt: 'fix the failing test and review it for bugs' };
  const commandsOf = (summary) => [...(summary.primaryCommands || []), ...(summary.fallbackCommands || [])];

  it('quotes a test path holding spaces and parentheses', () => {
    const summary = route(edit, { file: 'tests/my app (a b)/x.test.js' });
    expect(commandsOf(summary).join('\n')).toContain("'tests/my app (a b)/x.test.js'");
  }, 30000);

  it('leaves an ordinary Vietnamese test path unquoted', () => {
    const summary = route(edit, { file: 'tests/đăng-nhập/x.test.js' });
    expect(commandsOf(summary).join('\n')).toContain(' tests/đăng-nhập/x.test.js');
  }, 30000);

  it('does not recommend the npm init placeholder test script', () => {
    const summary = route(edit, { testScript: 'echo "Error: no test specified" && exit 1', file: 'tests/plain/x.test.js' });
    expect(commandsOf(summary).filter((command) => /\b(?:npm|yarn|pnpm|bun) (?:run )?test\b/.test(command))).toEqual([]);
  }, 30000);
});
