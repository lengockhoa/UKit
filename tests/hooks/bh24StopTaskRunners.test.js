import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readExecutionLedger, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
let n = 0;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-tool-')));
  execFileSync('git', ['init', '-q'], { cwd: root });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

// The verdict kind recorded for one clean foreground run, or null when the command is not taken for a verifier.
async function kindOf(command, stdout = '# pass 3\n# fail 0\n') {
  const session = `bh24-${n += 1}`;
  const payload = {
    hook_event_name: 'PostToolUse', session_id: session, tool_name: 'Bash', tool_use_id: `t-${n}`,
    tool_input: { command }, tool_response: { stdout, stderr: '', interrupted: false },
  };
  await recordExecutionReceipt({ projectRoot: root, payload, toolName: 'Bash', harness: 'claude-code' });
  const ledger = await readExecutionLedger(root, payload);
  return (ledger?.receipts || []).find((r) => r.kind === 'verification')?.verdict?.kind ?? null;
}

describe('task runners, browser runners and environment wrappers', () => {
  it.each([
    'playwright test', 'yarn playwright test', 'npx cypress run', 'ng test --watch=false', 'turbo run test lint', 'nx test app',
    'nx run app:test', 'nx run-many -t lint test', 'node --run test', 'npm run test-unit', 'yarn test-e2e',
    'cross-env CI=1 jest', 'xvfb-run -a npm test', 'nice -n 10 npm test',
  ])('%s', async (command) => {
    expect(await kindOf(command)).toBe('test-verified');
  });

  it.each([
    'playwright test --list', 'npx playwright test --ui', 'cypress open', 'nx graph', 'nx affected -t test',
    'turbo test --dry=json', 'nx run app:serve', 'npm run test-data-seed', 'node --run dev', 'cross-env A=1 node server.js',
  ])('%s runs no tests', async (command) => {
    expect(await kindOf(command)).toBeNull();
  });
});

describe('--if-present with no such script', () => {
  it.each(['npm test --if-present', 'pnpm run --if-present test', 'CI=1 npm test --if-present', 'cd . && npm test --if-present'])('%s ran nothing', async (command) => {
    fs.writeFileSync(path.join(root, 'package.json'), '{"scripts":{"build":"tsc"}}');
    expect(await kindOf(command)).toBeNull();
  });

  it('counts when the script exists', async () => {
    fs.writeFileSync(path.join(root, 'package.json'), '{"scripts":{"test":"node --test"}}');
    expect(await kindOf('npm test --if-present')).toBe('test-verified');
  });
});

describe('a test run aimed at another project', () => {
  let other;
  beforeEach(() => {
    other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-other-')));
    execFileSync('git', ['init', '-q'], { cwd: other });
    fs.writeFileSync(path.join(other, 'Makefile'), 'test:\n');
    fs.mkdirSync(path.join(root, 'pkg'));
  });
  afterEach(() => { fs.rmSync(other, { recursive: true, force: true }); });

  it.each(['npm --prefix O test', 'yarn --cwd O test', 'pnpm -C O test', 'make -C O test', '(cd O && npm test)', 'pushd O && npm test', 'true && cd O && npm test'])('%s proves nothing here', async (command) => {
    expect(await kindOf(command.replace('O', other))).toBeNull();
  });

  it.each(['cd pkg && npm test', 'npm --prefix pkg test', 'npm test'])('%s is this project', async (command) => {
    expect(await kindOf(command)).toBe('test-verified');
  });

  it.each([
    'npm test > O/o.log 2>&1', 'npm test > /dev/null', 'npm test < /dev/null', '(cd O && git status) && npm test',
    'pushd O; git log -1; popd; npm test', 'ROOT=R; cd "$ROOT" && npm test', 'env X=1 /usr/bin/env npm test',
  ])('%s is still this project', async (command) => {
    expect(await kindOf(command.replaceAll('O', other).replace('R', root))).toBe('test-verified');
  });

  it('takes a linked worktree for this project', async () => {
    const wt = `${root}-wt`;
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: root });
    execFileSync('git', ['worktree', 'add', '-q', wt], { cwd: root });
    try {
      expect(await kindOf(`npm --prefix ${wt} test`)).toBe('test-verified');
    } finally { fs.rmSync(wt, { recursive: true, force: true }); }
  });
});
