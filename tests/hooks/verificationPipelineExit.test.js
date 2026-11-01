import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Pipeline-exit contract: the exit code of a filter (tail/tee/head/grep/echo $?) is never the
// exit code of the verified program. A command carrying a UKIT_EVIDENCE attestation names its
// first stage as the verified program even when it is not a recognised runner, so the same
// masking rules apply. Output text is NEVER parsed for FAIL (spoofable): exit proof is the
// contract, and a missing/masked exit is recorded honestly as unproven — it never asks for docs.

const SESSION = 'sess-pipeline-exit';
const EV = 'UKIT_EVIDENCE="class=test;surface=cli"';
const FAIL_OUTPUT = 'validation FAIL: 3 checks failed';

async function record(root, command, response = { output: FAIL_OUTPUT, exitCode: 0 }, harness = 'claude-code', extraInput = {}) {
  await recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: SESSION,
      tool_input: { command, ...extraInput },
      tool_output: response,
    },
    harness,
  });
  const ledgerPath = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`);
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const receipt = [...ledger.receipts].reverse().find((r) => r.kind === 'verification');
  expect(receipt, `no verification receipt for: ${command}`).toBeTruthy();
  return { receipt, ledger };
}

describe('attested non-runner command: masked pipeline exit is unproven', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-pipeline-exit-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    ['pipe to tail then echo $?', `${EV} node validate.mjs | tail; echo $?`],
    ['pipe to tail only', `${EV} node validate.mjs | tail`],
    ['sequential echo EXIT=$?', `${EV} node validate.mjs; echo EXIT=$?`],
    ['tee then echo PIPESTATUS (not an exit)', `${EV} node validate.mjs | tee log; echo \${PIPESTATUS[0]}`],
    ['trailing || true', `${EV} node validate.mjs || true`],
    ['backgrounded', `${EV} node validate.mjs & echo started`],
    ['env prefix unquoted attestation', `UKIT_EVIDENCE=class=test node validate.mjs 2>&1 | grep -c ok; echo $?`],
  ])('%s', async (_name, command) => {
    const { receipt, ledger } = await record(root, command);
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
    expect(receipt.verdict?.kind).toBe('unproven');
    expect(ledger.verificationSucceeded).toBeFalsy();
    // Unproven is recorded honestly; no docs/write obligation is minted from it.
    expect(ledger.receipts.filter((r) => r.kind === 'write')).toEqual([]);
    expect(ledger.writeSucceeded).toBeFalsy();
  });

  it('missing native exit on an omp-shaped payload still reads as unproven when masked', async () => {
    const { receipt, ledger } = await record(root, `${EV} node validate.mjs | tail; echo $?`, { output: FAIL_OUTPUT }, 'omp');
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
    expect(receipt.verdict?.kind).toBe('unproven');
    expect(ledger.verificationSucceeded).toBeFalsy();
  });

  it('omp details-shaped payload without an exit code, masked => unproven', async () => {
    const { receipt } = await record(root, `${EV} node validate.mjs | tail; echo $?`, { output: FAIL_OUTPUT, details: {} }, 'omp');
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
  });

  it('output text is not parsed: a masked command with clean output is still unproven', async () => {
    const { receipt } = await record(root, `${EV} node validate.mjs | tail; echo $?`, { output: 'all checks PASS', exitCode: 0 });
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
  });
});

describe('attested non-runner command: authoritative exit stays a pass', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-pipeline-exit-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    ['plain attested command', `${EV} node validate.mjs`],
    ['&& after the program preserves failure', `${EV} node validate.mjs && echo ok`],
    ['exact immediate PIPESTATUS exit', `${EV} node validate.mjs | tail; exit \${PIPESTATUS[0]}`],
  ])('%s', async (_name, command) => {
    const { receipt } = await record(root, command, { output: 'ok', exitCode: 0 });
    expect(receipt.success).toBe(true);
    expect(receipt.exitStatusUnproven).toBeUndefined();
  });

  it.each([
    ['pipefail before the pipe', 'set -o pipefail; node validate.mjs | tail'],
    ['cd then program', 'cd /repo && node validate.mjs'],
    ['cd then program with ;', 'cd /repo; node validate.mjs'],
  ])('tool_input.evidence attestation: %s', async (_name, command) => {
    const { receipt } = await record(root, command, { output: 'ok', exitCode: 0 }, 'claude-code', { evidence: { class: 'test', surface: 'cli' } });
    expect(receipt.success).toBe(true);
    expect(receipt.exitStatusUnproven).toBeUndefined();
  });

  it('tool_input.evidence attestation without pipefail on a masked pipe is unproven', async () => {
    const { receipt } = await record(root, 'cd /repo; node validate.mjs | tail; echo $?', { output: FAIL_OUTPUT, exitCode: 0 }, 'claude-code', { evidence: { class: 'test', surface: 'cli' } });
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
    expect(receipt.verdict?.kind).toBe('unproven');
  });

  it('attested plain command with non-zero exit is a failure, not unproven', async () => {
    const { receipt } = await record(root, `${EV} node validate.mjs`, { output: FAIL_OUTPUT, exitCode: 1 });
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBeUndefined();
  });

  it('attested plain command with no native exit on Claude Code (clean result) stays a pass', async () => {
    const { receipt } = await record(root, `${EV} node validate.mjs`, { stdout: 'ok', stderr: '', interrupted: false });
    expect(receipt.success).toBe(true);
  });
});

describe('regressions: recognised runners and unattested commands', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-pipeline-exit-'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('recognised runner piped to tail then echo $? is still unproven', async () => {
    const { receipt } = await record(root, 'vitest run | tail; echo $?');
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
    expect(receipt.verdict?.kind).toBe('unproven');
  });

  it('attested recognised runner keeps its existing behaviour', async () => {
    const { receipt } = await record(root, `${EV} npx vitest run | tail; echo $?`);
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
  });

  it('unattested unrecognised command stays a non-verification receipt', async () => {
    await recordExecutionReceipt({
      projectRoot: root,
      payload: {
        hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SESSION,
        tool_input: { command: 'node validate.mjs | tail; echo $?' },
        tool_output: { output: FAIL_OUTPUT, exitCode: 0 },
      },
      harness: 'claude-code',
    });
    const ledgerPath = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`);
    const ledger = fs.existsSync(ledgerPath) ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) : { receipts: [] };
    expect(ledger.receipts.filter((r) => r.kind === 'verification')).toEqual([]);
    expect(ledger.verificationSucceeded).toBeFalsy();
  });
});
