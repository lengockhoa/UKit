import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../templates/.claude/ukit/runtime/execution-ledger.mjs';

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

    // Six recovery attempts, then one final notice announcing the capped stop, then silence.
    expect(decisions.filter((line) => line.includes('"decision":"block"')).length).toBe(7);
    expect(decisions.slice(7).every((line) => line === '')).toBe(true);
  });

  it('--evaluate-stop blocks on a map-impact route state', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-map',
        source: 'skill-router',
        routeSummary: {
          line: 'task=map-impact',
          executionMode: 'map-impact',
          executionContract: {
            completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
          },
        },
      }),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-map',
    });

    const parsed = JSON.parse(stdout);
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toBeTruthy();

    const ledger = JSON.parse(
      fs.readFileSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-map.json'), 'utf8'),
    );
    expect(ledger.continuationCount).toBe(1);
  });

  it('--evaluate-stop persists notified, so the notice does not refire', () => {
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-9.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(
      ledgerFile,
      JSON.stringify({ requestKey: 'req-1', continuationCount: 6, writeSucceeded: false }),
    );

    const firstStdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-9',
    });

    const firstParsed = JSON.parse(firstStdout);
    expect(firstParsed.decision).toBe('block');
    expect(firstParsed.reason).toContain('Tell the user');

    const firstLedger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(firstLedger.notified).toBe(true);
    expect(firstLedger.continuationCount).toBe(6);
    expect(firstLedger.requestKey).toBe('req-1');

    const secondStdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-9',
    });

    expect(secondStdout.trim()).toBe('');
    const secondLedger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(secondLedger.notified).toBe(true);
  });
});

describe('evaluateCompletion', () => {
  it('map-impact with no receipts asks for a continuation', () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'map-impact',
        executionContract: {
          completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
        },
      },
    };

    const result = evaluateCompletion({ state, ledger: {} });

    expect(result.continue).toBe(true);
    expect(result.reason).toContain('impact-evidence');
    expect(result.reason).toContain('write-evidence');
    expect(result.reason).toContain('verification-evidence');
  });

  it('map-impact with all three receipts stops cleanly', () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'map-impact',
        executionContract: {
          completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
        },
      },
    };
    const ledger = {
      requestKey: 'r1',
      sourceSucceeded: true,
      writeSucceeded: true,
      verificationSucceeded: true,
    };

    const result = evaluateCompletion({ state, ledger });

    expect(result.continue).toBe(false);
    expect(result.missingEvidence).toEqual([]);
    expect(result.finalNotice).toBeFalsy();
  });

  it('continuationCount exactly at MAX_CONTINUATIONS emits one final notice', () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', continuationCount: 6 };

    const result = evaluateCompletion({ state, ledger });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBe(true);
    expect(result.notify).toBe(true);
    expect(result.reason).toContain('write-evidence');
    expect(result.reason).toContain('Tell the user');
  });

  it('the final notice fires exactly once', () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', continuationCount: 6, notified: true };

    const result = evaluateCompletion({ state, ledger });

    expect(result.continue).toBe(false);
    expect(result.capped).toBe(true);
    expect(result.notify).toBe(true);
    expect(result.missingEvidence).toEqual(['write-evidence']);
    expect(result.finalNotice).toBeFalsy();
  });

  it('review-release is never force-continued but is no longer silent', () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'review-release',
        executionContract: { completionEvidence: ['verification-evidence'] },
      },
    };

    const result = evaluateCompletion({ state, ledger: {} });

    expect(result.continue).toBe(false);
    expect(result.finalNotice).toBeFalsy();
    expect(result.notify).toBe(true);
    expect(result.missingEvidence).toEqual(['verification-evidence']);
  });

  it('a ledger from a different request does not carry its cap over', () => {
    const state = {
      requestKey: 'r2',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', continuationCount: 6, notified: true };

    const result = evaluateCompletion({ state, ledger });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBeFalsy();
  });

  it('existing local-fix continuation behaviour is unchanged', () => {
    const result = evaluateCompletion({ state: ROUTE_STATE, ledger: {} });

    expect(result.continue).toBe(true);
    expect(result.reason).toContain('write-evidence');
  });
});
