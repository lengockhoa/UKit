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
async function kindOf(command, stdout = 'ok\n') {
  const session = `bh24-${n += 1}`;
  const payload = {
    hook_event_name: 'PostToolUse', session_id: session, tool_name: 'Bash', tool_use_id: `t-${n}`,
    tool_input: { command }, tool_response: { stdout, stderr: '', interrupted: false },
  };
  await recordExecutionReceipt({ projectRoot: root, payload, toolName: 'Bash', harness: 'claude-code' });
  const ledger = await readExecutionLedger(root, payload);
  return (ledger?.receipts || []).find((r) => r.kind === 'verification')?.verdict?.kind ?? null;
}

describe('test runners of the other toolchains count as verification', () => {
  it.each([
    ['go test ./...', 'ok  \texample.com/a\t0.21s\n'],
    ['cargo test', 'test result: ok. 3 passed; 0 failed; 0 ignored\n'],
    ['python -m unittest discover', 'Ran 3 tests in 0.001s\n\nOK\n'],
    ['make test', '# pass 3\n# fail 0\n'],
    ['mvn clean verify', 'Tests run: 3, Failures: 0, Errors: 0, Skipped: 0\n'],
    ['dotnet test', 'Passed!  - Failed:     0, Passed:     3, Skipped:     0, Total:     3\n'],
    ['bundle exec rspec', '3 examples, 0 failures\n'],
    ['php artisan test', '  Tests:    3 passed (5 assertions)\n'],
    ['vendor/bin/phpunit', 'OK (3 tests, 5 assertions)\n'],
    ['npm t', '# pass 3\n'],
    ['npm.cmd test', '# pass 3\n'],
  ])('%s', async (command, stdout) => {
    expect(await kindOf(command, stdout)).toBe('test-verified');
  });

  it.each([
    ['mvn -DskipTests package', 'BUILD SUCCESS\n'], ['./gradlew build -x test', 'BUILD SUCCESSFUL in 1s\n'],
    ['bundle exec rspec', '0 examples, 0 failures\n'], ['bundle exec rspec', '2 examples, 0 failures, 2 pending\n'],
    ['dotnet test', 'No test is available in a.dll.\n'], ['make test', "make: Nothing to be done for 'test'.\n"],
    ['cargo test -- --list', '1 test, 0 benchmarks\n'], ['go test -list .', 'TestA\nok  \texample.com/a\t0.1s\n'], ['cargo build', 'Finished\n'],
    ['go test -run XXX -bench . ./...', 'ok  \tx/pkg\t1.2s\n'], ['go test -bench=. -run=^$ ./...', 'ok  \tx/pkg\t1.2s\n'],
  ])('%s ran no test', async (command, stdout) => {
    expect(await kindOf(command, stdout)).toBeNull();
  });
});

describe('asking a runner about itself verifies nothing', () => {
  it.each([
    'npx vitest --version', 'yarn vitest list', 'npm test -- --help', 'jest -v', 'npx jest --listTests',
    'pytest --collect-only', 'pytest -h', 'jest --clearCache', 'vitest init', 'eslint -h', 'tsc -h', 'tsc --version', 'eslint --help', 'cargo test --no-run', 'make -n test',
  ])('%s', async (command) => {
    expect(await kindOf(command)).toBeNull();
  });
});
