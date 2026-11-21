import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateCompletion, readExecutionLedger, recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// R8-1 / R8-2 (3.5.22): a loop or test that finishes BEFORE the runner cannot mask it, and the suggested
// rerun only pairs pipefail with consumers that always exit 0 (grep exits 1 on no match).
const SESSION = 'sess-shell-prefix';
const PAYLOAD = { session_id: SESSION };
const STATE = {
  requestKey: 'req-shell-prefix',
  routingContext: { lastExplicitUserPromptText: 'fix the bug' },
  routeSummary: { executionMode: 'local-build', executionContract: { completionEvidence: ['verification-evidence'] } },
};

describe('R8-1/R8-2 verification shell prefix + rerun suggestion', () => {
  let root;
  const bash = async (command, exitCode = 0) => {
    await recordExecutionReceipt({
      projectRoot: root,
      payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SESSION, tool_input: { command }, tool_output: { output: 'ok', exitCode } },
      harness: 'claude-code',
    });
    const ledger = await readExecutionLedger(root, PAYLOAD);
    return ledger.receipts.filter((r) => r.kind === 'verification').at(-1);
  };
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-prefix-'));
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    'for f in a b; do cp s/$f d/$f; done; yarn vitest run t.js',
    '[ -d node_modules ] && yarn vitest run t.js',
  ])('R8-1: loop/test before the runner is proven: %s', async (cmd) => {
    const r = await bash(cmd, 0);
    expect(r.success).toBe(true);
    expect(r.exitStatusUnproven).toBeUndefined();
  });

  it.each([
    'for i in 1 2; do yarn vitest run t.js; done',
    'for f in a b; do cp s/$f d/$f; done; yarn vitest run t.js | tail -12',
    '[ -d node_modules ] && yarn vitest run t.js | tail -3',
    'yarn vitest run t.js; [ -d x ] && echo hi',
  ])('R8-1: masking is kept: %s', async (cmd) => {
    const r = await bash(cmd, 0);
    expect(r.success).toBe(false);
    expect(r.exitStatusUnproven).toBe(true);
  });

  const message = async (cmd) => {
    await bash(cmd, 0);
    return JSON.stringify(await evaluateCompletion({ state: STATE, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root }));
  };

  it('R8-2: grep consumer never gets a pipefail suggestion', async () => {
    const text = await message('yarn vitest run t.js 2>&1 | grep -E "Tests|FAIL"');
    expect(text).toMatch(/exit status is unproven/);
    expect(text).not.toMatch(/set -o pipefail;/);
  });

  it('R8-2: grep -v then tail gets no pipefail suggestion', async () => {
    const text = await message('yarn vitest run t.js 2>&1 | grep -v Warn | tail -5');
    expect(text).not.toMatch(/set -o pipefail;/);
  });

  it('R8-1: the masker is tail, not the leading loop (rerun keeps the loop and adds pipefail)', async () => {
    const text = await message('for f in a b; do cp s/$f d/$f; done; yarn vitest run t.js | tail -12');
    expect(text).toContain('set -o pipefail; for f in a b; do cp s/$f d/$f; done; yarn vitest run t.js | tail -12');
  });

  it('R8-2: tail alone still gets pipefail', async () => {
    const text = await message('yarn vitest run t.js 2>&1 | tail -5');
    expect(text).toMatch(/set -o pipefail; yarn vitest run t\.js 2>&1 \| tail -5/);
  });
});
