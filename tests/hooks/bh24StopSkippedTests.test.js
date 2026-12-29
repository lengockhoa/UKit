import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readExecutionLedger, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
let n = 0;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-skip-')));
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

describe('a count that is not from tests this command ran', () => {
  const COUNT = 'OK (3 tests, 5 assertions)\n';
  const notRun = (...ids) => `100% tests passed, 0 tests failed out of 3\n\nThe following tests did not run:\n${ids.map((i) => `\t${i} - t${i} (Disabled)\n`).join('')}`;

  it.each([
    ['ctest', notRun(1, 2, 3)],
    ['swift test', '\t Executed 3 tests, with 3 tests skipped and 0 failures (0 unexpected) in 0.0 (0.0) seconds\n'],
    ['cat old.log; mvn -DskipTests package', 'Tests run: 3, Failures: 0, Errors: 0, Skipped: 0\nBUILD SUCCESS\n'],
    ['gradle build -x test && echo "OK (3 tests, 5 assertions)"', COUNT],
    ['gradle build --exclude-task test && cat o.log', COUNT],
  ])('%s proves nothing', async (command, out) => {
    expect(await kindOf(command, out)).not.toBe('test-verified');
  });

  it.each([
    ['ctest', notRun(3)],
    ['swift test', '\t Executed 3 tests, with 1 test skipped and 0 failures (0 unexpected) in 0.0 (0.0) seconds\n'],
    ['gradle build -x test && gradle test --info', COUNT],
    ['mvn -DskipTests install && mvn test', COUNT],
  ])('%s still counts', async (command, out) => {
    expect(await kindOf(command, out)).toBe('test-verified');
  });
});
