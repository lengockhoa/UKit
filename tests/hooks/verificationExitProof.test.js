import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// A2 exit-proof contract: a verification receipt may be journaled as PASSING only when the
// runner's own exit status is the command's exit status. Authoritative shapes: a plain
// runner, `cd repo; runner` (runner last), a terminal runner in a full `&&` chain (`&&`
// short-circuits on failure, so the final exit still reflects the runner), a pipe behind
// `set -o pipefail` ENABLED BEFORE the pipe, `exit ${PIPESTATUS[…]}` immediately after the
// pipe, and a runner in the LAST pipe stage. Shapes that overwrite or swallow the runner's
// status — a non-final pipe stage, a trailing `||`/`&` consumer, a backgrounded
// runner, a `sh -c` wrapper or loop around a masked runner, a bare `pipefail`/`PIPESTATUS`
// MENTION (`echo pipefail`) — are UNPROVEN (`success:false` + `exitStatusUnproven:true`),
// never a silent pass. An interrupted transport (Claude tool_response `interrupted:true`)
// is a failure, not a pass.

const SESSION = 'sess-exit-proof';

async function record(root, command, responseShape = { output: 'out', exitCode: 0 }, extraPayload = {}) {
  await recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: SESSION,
      tool_input: { command },
      tool_output: responseShape,
      ...extraPayload,
    },
    harness: 'claude-code',
  });
  const ledgerPath = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`);
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const receipt = [...ledger.receipts].reverse().find((r) => r.kind === 'verification');
  expect(receipt, `no verification receipt for: ${command}`).toBeTruthy();
  return receipt;
}

describe('verification exit-proof: authoritative runner status stays a pass', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-exit-proof-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    ['plain runner', 'npx vitest run tests/foo.test.js', { output: 'out', exitCode: 0 }],
    ['loop keyword as a runner argument is not a loop', 'npx vitest run -t case tests/foo.test.js', { output: 'out', exitCode: 0 }],
    ['loop keyword as a pytest argument', 'pytest -k while', { output: 'out', exitCode: 0 }],
    ['cd then runner with ;', 'cd /repo; npx vitest run tests/foo.test.js', { output: 'out', exitCode: 0 }],
    ['cd then runner with &&', 'cd /repo && npx vitest run tests/foo.test.js', { output: 'out', exitCode: 0 }],
    ['terminal runner in a full && chain', 'yarn build && npx vitest run tests/foo.test.js', { output: 'out', exitCode: 0 }],
    ['&& after the runner preserves failure visibility', 'npx vitest run tests/foo.test.js && echo ok', { output: 'out', exitCode: 0 }],
    ['real pipefail enabled before the pipe', 'set -o pipefail; npx vitest run tests/foo.test.js 2>&1 | tail -20', { output: 'out', exitCode: 0 }],
    ['exact immediate PIPESTATUS exit', 'npx vitest run tests/foo.test.js | tail; exit ${PIPESTATUS[0]}', { output: 'out', exitCode: 0 }],
    ['runner in the last pipe stage', 'echo x | npx vitest run --stdin', { output: 'out', exitCode: 0 }],
    ['wrapper with a plain inner script', "bash -lc 'npx vitest run tests/foo.test.js'", { output: 'out', exitCode: 0 }],
    ['tool_response exitCode shape', 'npx vitest run tests/foo.test.js', { stdout: 'out', stderr: '', exitCode: 0 }],
    ['omp details shape', 'npx vitest run tests/foo.test.js', { output: 'out', details: { exitCode: 0 } }],
  ])('%s', async (_name, command, shape) => {
    const receipt = await record(root, command, shape);
    expect(receipt.success).toBe(true);
    expect(receipt.exitStatusUnproven).toBeUndefined();
  });

  it('Claude tool_response without an exit code but interrupted:false stays a pass', async () => {
    const receipt = await record(root, 'npx vitest run tests/foo.test.js', { stdout: 'ok', stderr: '', interrupted: false });
    expect(receipt.success).toBe(true);
  });
});

describe('verification exit-proof: unproven shapes are never journaled as passes', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-exit-proof-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  const expectUnproven = async (command, shape = { output: 'out', exitCode: 0 }, extraPayload = {}) => {
    const receipt = await record(root, command, shape, extraPayload);
    expect(receipt.success, `expected UNPROVEN, got pass: ${command}`).toBe(false);
    expect(receipt.exitStatusUnproven, `expected unproven marker: ${command}`).toBe(true);
  };

  it.each([
    ['non-final pipe stage (existing mask)', 'npx vitest run tests/foo.test.js 2>&1 | tail -20'],
    ['bare pipefail MENTION before a masked pipe', 'echo pipefail; npx vitest run tests/foo.test.js | tail -5'],
    ['bare PIPESTATUS MENTION before a masked pipe', 'echo PIPESTATUS >/dev/null && npx vitest run tests/foo.test.js | tail -5'],
    ['pipefail enabled AFTER the pipe does not rescue it', 'npx vitest run tests/foo.test.js | tail -5; set -o pipefail'],
    ['quoted pipefail prose is not an enablement', 'git commit -m "set -o pipefail" && npx vitest run tests/foo.test.js | tail -5'],
    ['printed exit code is not propagated', 'yarn release:verify; echo "exit=$?"'],
    ['subshell status replaced by consumer', '(npx vitest run tests/a.test.js); echo done'],
    ['arbitrary sequential consumer', 'npx vitest run tests/foo.test.js; printf done'],
    ['exit 0 replaces the runner status', 'npx vitest run tests/foo.test.js; exit 0'],
    ['true replaces the runner status', 'npx vitest run tests/foo.test.js; true'],
    ['leading ! inverts the runner status', '! npx vitest run tests/foo.test.js'],
    ['trailing || swallows the failure', 'npx vitest run tests/foo.test.js || true'],
    ['backgrounded runner with a trailing consumer', 'npx vitest run tests/foo.test.js & echo done'],
    ['trailing background &', 'npx vitest run tests/foo.test.js &'],
    ['&& then || still swallows', 'npx vitest run tests/foo.test.js && echo ok || echo failed'],
    ['loop body with || masks the runner', 'for f in one two; do npx vitest run $f || true; done'],
    ['plain loop body is not proven either', 'for f in one two; do npx vitest run $f; done'],
    ['loop trailed by a consumer', 'for f in one two; do npx vitest run $f; done; echo finished'],
    ['wrapper hides a masked inner pipe', "bash -c 'npx vitest run tests/foo.test.js | tail -1'"],
    ['nested wrapper still hides the mask', 'bash -c "bash -c \'npx vitest run tests/foo.test.js | tail -1\'"'],
    ['coprocess cannot prove runner completion', 'coproc npx vitest run tests/foo.test.js'],
    ['detached session cannot prove runner completion', 'setsid npx vitest run tests/foo.test.js'],
    ['subshell pipeline', '(npx vitest run tests/foo.test.js) | cat'],
    ['conditional may skip runner', 'if false; then npx vitest run tests/foo.test.js; fi'],
    ['brace group masks earlier runner', '{ npx vitest run tests/foo.test.js; true; }'],
    ['substitution exit is echo exit', 'echo $(npx vitest run tests/foo.test.js)'],
    ['double quoted substitution', 'echo "$(npx vitest run tests/foo.test.js)"'],
    ['subshell sequential failure masked inside pipefail', 'set -o pipefail; (npx vitest run tests/foo.test.js; true) | cat'],
  ])('%s', async (_name, command) => {
    await expectUnproven(command);
  });

  // Command-word classification: a `[`/`test` expression runs no verifier, so it mints no verification
  // receipt at all (stricter than an unproven one). Either way it can never be a pass.
  it.each([
    ['test expression is not a runner', '[[ vitest == vitest ]]'],
    ['single bracket test is not a runner', '[ vitest = vitest ]'],
    ['test builtin is not a runner', 'test vitest = vitest'],
  ])('%s', async (_name, command) => {
    await record(root, command).then(
      (receipt) => { expect(receipt.success).toBe(false); },
      () => { /* no verification receipt: not evidence */ },
    );
  });

  it('unproven classification holds across payload shapes (exit_code / tool_response / omp details)', async () => {
    await expectUnproven('npx vitest run tests/foo.test.js || echo done', { output: 'out', exit_code: 0 });
    await expectUnproven('npx vitest run tests/foo.test.js || echo done', { stdout: 'out', stderr: '', exitCode: 0 });
    await expectUnproven('npx vitest run tests/foo.test.js || echo done', { output: 'out', details: { exitCode: 0 } });
  });

  it('unproven receipts carry their own verdict kind — never failed, never satisfying', async () => {
    const receipt = await record(root, 'npx vitest run tests/foo.test.js || echo done');
    expect(receipt.verdict.kind).toBe('unproven');
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
  });
});

describe('verification exit-proof: timeout/cancel markers are failures, not passes', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-exit-proof-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('interrupted:true on the Claude tool_response is a failure even with no exit code', async () => {
    const receipt = await record(root, 'npx vitest run tests/foo.test.js', { stdout: 'partial', stderr: 'timed out', interrupted: true });
    expect(receipt.success).toBe(false);
  });

  it('interrupted:true on the payload is a failure', async () => {
    const receipt = await record(root, 'npx vitest run tests/foo.test.js', { output: 'partial' }, { interrupted: true });
    expect(receipt.success).toBe(false);
  });
});

describe('F-4: malformed native verification payloads fail closed', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-exit-malformed-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    ['non-numeric exit_code string', { exit_code: 'abc', stdout: 'ok' }],
    ['null exit_code', { exit_code: null, stdout: 'ok' }],
    ['null exitCode', { exitCode: null, output: 'ok' }],
    ['boolean exitCode false (coerces to 0)', { exitCode: false, output: 'ok' }],
    ['empty-string exitCode', { exitCode: '', output: 'ok' }],
    ['array result container', [0]],
    ['null result container', null],
  ])('%s never mints a passing verification receipt', async (_name, shape) => {
    const receipt = await record(root, 'npx vitest run tests/foo.test.js', shape);
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
    expect(receipt.verdict?.kind).not.toBe('test-verified');
  });

  it('controls: exit 0 passes, non-zero fails (not unproven), numeric string accepted', async () => {
    const ok = await record(root, 'npx vitest run tests/foo.test.js', { exitCode: 0, output: 'ok' });
    expect(ok.success).toBe(true);
    const str = await record(root, 'npx vitest run tests/foo.test.js', { exit_code: '0', stdout: 'ok' });
    expect(str.success).toBe(true);
    const bad = await record(root, 'npx vitest run tests/foo.test.js', { exitCode: 1, output: 'fail' });
    expect(bad.success).toBe(false);
    expect(bad.exitStatusUnproven).toBeUndefined();
  });
});

// UKit v4 D1: the runner's real exit status survives supported wrappers; printed text alone never proves it.
describe('D1: runner exit status through pipefail + echo $? wrappers', () => {
  let root;
  beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-d1-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const PIPE = 'set -o pipefail; npx vitest run tests/foo.test.js 2>&1 | tail -5; echo "EXIT=$?"';

  it('pipefail pipeline + echo $? = 0 is a proven pass', async () => {
    const r = await record(root, PIPE, { output: 'ok\nEXIT=0', exitCode: 0 });
    expect(r.success).toBe(true);
  });
  it('pipefail pipeline + echo $? = 1 is a failure with the runner status, even though the shell exited 0', async () => {
    const r = await record(root, PIPE, { output: 'boom\nEXIT=1', exitCode: 0 });
    expect(r.success).toBe(false);
    expect(r.exitCode).toBe(1);
  });
  it('without pipefail, echo $? after a pipe reports tail — still unproven', async () => {
    const r = await record(root, 'npx vitest run tests/foo.test.js | tail -5; echo "EXIT=$?"', { output: 'EXIT=0', exitCode: 0 });
    expect(r.success).toBe(false);
    expect(r.exitStatusUnproven).toBe(true);
  });
  it('a literal printed EXIT=0 (no status reference) is not proof', async () => {
    const r = await record(root, 'npx vitest run tests/foo.test.js | tail -5; echo EXIT=0', { output: 'EXIT=0', exitCode: 0 });
    expect(r.success).toBe(false);
  });
});
