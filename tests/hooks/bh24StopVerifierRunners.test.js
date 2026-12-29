import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readExecutionLedger, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
let n = 0;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-verb-')));
  execFileSync('git', ['init', '-q'], { cwd: root });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

// The verdict kind recorded for one clean foreground run, or null when the command is not taken for a verifier.
async function kindOf(command) {
  const session = `bh24-${n += 1}`;
  const payload = {
    hook_event_name: 'PostToolUse', session_id: session, tool_name: 'Bash', tool_use_id: `t-${n}`,
    tool_input: { command }, tool_response: { stdout: 'ok\n', stderr: '', interrupted: false },
  };
  await recordExecutionReceipt({ projectRoot: root, payload, toolName: 'Bash', harness: 'claude-code' });
  const ledger = await readExecutionLedger(root, payload);
  return (ledger?.receipts || []).find((r) => r.kind === 'verification')?.verdict?.kind ?? null;
}

describe('test runners of the other toolchains count as verification', () => {
  it.each([
    'go test ./...', 'cargo test', 'cargo +nightly test -p demo', 'python -m unittest discover', 'make test', 'mvn clean verify',
    './gradlew :app:test', 'dotnet test', 'bundle exec rspec', 'php artisan test', 'vendor/bin/phpunit', 'npm t', 'npm.cmd test',
  ])('%s', async (command) => {
    expect(await kindOf(command)).toBe('test-verified');
  });

  it.each(['cargo check', 'go vet ./...', 'mvn test -DskipTests'])('%s is a check, not a test run', async (command) => {
    expect(await kindOf(command)).toBe('check-only');
  });
});

describe('asking a runner about itself verifies nothing', () => {
  it.each([
    'npx vitest --version', 'yarn vitest list', 'npm test -- --help', 'jest -v', 'npx jest --listTests',
    'pytest --collect-only', 'tsc --version', 'eslint --help', 'cargo test --no-run', 'make -n test',
  ])('%s', async (command) => {
    expect(await kindOf(command)).toBeNull();
  });
});
