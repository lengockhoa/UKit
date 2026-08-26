import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Regression guard for a silent no-op that survived the whole unit suite: the CLI main-guard
// compared fileURLToPath(import.meta.url) against path.resolve(process.argv[1]). When the
// project sits under a symlinked root -- macOS /tmp -> /private/tmp, or any symlinked work
// directory -- import.meta.url resolves to the real path while argv[1] keeps the symlinked
// spelling, so the guard never matched and `--record` / `--evaluate-stop` did nothing at all.
// Receipts were never written and the completion gate never blocked, with exit code 0
// throughout. Only a scratch install under /tmp caught it.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(repoRoot, 'templates/.claude/ukit/runtime/execution-ledger.mjs');

const ROUTE_STATE = {
  requestKey: 'req-1',
  source: 'skill-router',
  routeSummary: {
    line: 'task=local-fix',
    executionMode: 'local-fix',
    executionContract: {
      completionEvidence: ['write-evidence', 'verification-evidence'],
      modelTier: 'code',
    },
    completionState: { missingEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

let realRoot;
let linkedRoot;

function runLedger(cwd, flag, payload) {
  return execFileSync(process.execPath, [path.join(cwd, 'runtime/execution-ledger.mjs'), flag], {
    input: JSON.stringify(payload),
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, UKIT_HARNESS: 'claude-code' },
    encoding: 'utf8',
  });
}

function ledgerFiles(root) {
  const dir = path.join(root, '.ukit/storage/cache/exec-ledger');
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

beforeEach(() => {
  realRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-ledger-'));
  fs.mkdirSync(path.join(realRoot, 'runtime'), { recursive: true });
  fs.copyFileSync(ledgerScript, path.join(realRoot, 'runtime/execution-ledger.mjs'));
  fs.mkdirSync(path.join(realRoot, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(
    path.join(realRoot, '.claude/ukit/skill-router-state.json'),
    JSON.stringify(ROUTE_STATE),
  );

  // The symlinked spelling is what actually reproduced the bug.
  linkedRoot = `${realRoot}-link`;
  fs.symlinkSync(realRoot, linkedRoot, 'dir');
});

afterEach(() => {
  fs.rmSync(linkedRoot, { force: true });
  fs.rmSync(realRoot, { recursive: true, force: true });
});

describe('execution-ledger CLI runs under a symlinked project root', () => {
  it('writes a receipt when invoked through a symlinked path', () => {
    runLedger(linkedRoot, '--record', {
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      session_id: 'sess-1',
      tool_input: { file_path: 'src/a.js' },
      tool_output: { output: 'ok' },
    });

    expect(ledgerFiles(realRoot)).toEqual(['sess-1.json']);
  });

  it('blocks a premature stop when invoked through a symlinked path', () => {
    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-1',
    });

    expect(JSON.parse(stdout)).toMatchObject({ decision: 'block' });
  });

  it('allows the stop once write and verification receipts both succeed', () => {
    for (const payload of [
      { tool_name: 'Edit', tool_input: { file_path: 'src/a.js' }, tool_output: { output: 'done' } },
      {
        tool_name: 'Bash',
        tool_input: { command: 'yarn test' },
        tool_output: { output: 'all pass', exitCode: 0 },
      },
    ]) {
      runLedger(linkedRoot, '--record', {
        hook_event_name: 'PostToolUse',
        session_id: 'sess-1',
        ...payload,
      });
    }

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-1',
    });

    expect(stdout.trim()).toBe('');
  });

  it('stops re-blocking once the continuation cap is reached', () => {
    const decisions = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      decisions.push(
        runLedger(linkedRoot, '--evaluate-stop', {
          hook_event_name: 'Stop',
          session_id: 'sess-cap',
        }).trim(),
      );
    }

    // Six recovery attempts, then the gate gives up rather than looping forever.
    expect(decisions.filter((line) => line.includes('"decision":"block"')).length).toBe(6);
    expect(decisions.slice(6).every((line) => line === '')).toBe(true);
  });
});
