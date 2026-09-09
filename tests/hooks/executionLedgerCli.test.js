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

  it('does not show an unfinished-work message after recovery produced all evidence', () => {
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
        session_id: 'sess-recovered-stop',
        ...payload,
      });
    }

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-recovered-stop',
      stop_hook_active: true,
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

    // Six recovery attempts, then one final notice announcing the capped stop, then a
    // user-visible message instead of silence — a capped stop must never end silently.
    expect(decisions.filter((line) => line.includes('"decision":"block"')).length).toBe(7);
    const cappedOutputs = decisions.slice(7).filter((line) => line !== '');
    expect(cappedOutputs.length).toBe(decisions.length - 7);
    for (const line of cappedOutputs) {
      const parsed = JSON.parse(line);
      expect(parsed.decision).toBeUndefined();
      expect(parsed.systemMessage).toBeTruthy();
    }
  });

  it('does not re-block a stop that is already continuing from this hook', () => {
    const first = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-stop-hook-active',
    });
    expect(JSON.parse(first)).toMatchObject({ decision: 'block' });

    const second = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-stop-hook-active',
      stop_hook_active: true,
    });
    const parsed = JSON.parse(second);

    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toContain('stopped automatic recovery');
  });

  it('keeps completion evidence when the router re-keys the same request mid-turn', () => {
    // Realistic initial state: the UserPromptSubmit router already recorded the prompt
    // text (routingContext), the same way skill-router.sh writes it before any tool runs.
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        ...ROUTE_STATE,
        routingContext: { lastExplicitUserPromptText: 'fix the login bug' },
      }),
    );

    runLedger(linkedRoot, '--record', {
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: 'sess-churn',
      tool_input: { file_path: 'src/a.js' },
      tool_output: { output: 'done' },
    });

    // Same user request, but the PreToolUse router re-keyed it because the current
    // Bash command (verification) became part of requestKey. Evidence must survive.
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-1-verification-command',
        routingContext: { lastExplicitUserPromptText: 'fix the login bug' },
        routeSummary: {
          line: 'task=simple',
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      }),
    );

    runLedger(linkedRoot, '--record', {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: 'sess-churn',
      tool_input: { command: 'yarn vitest run tests/a.test.js' },
      tool_output: { output: 'all pass', exitCode: 0 },
    });

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-churn',
    });
    expect(stdout.trim()).toBe('');
  });

  it('keeps main-request evidence when a subagent edit re-routes to a different execution mode', () => {
    // Main request routed as shared-edit with the user prompt recorded.
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        ...ROUTE_STATE,
        routingContext: { lastExplicitUserPromptText: 'fix the login bug', taskType: 'non-trivial' },
      }),
    );
    for (const payload of [
      { tool_name: 'Edit', tool_input: { file_path: 'src/a.js' }, tool_output: { output: 'done' } },
      {
        tool_name: 'Bash',
        tool_input: { command: 'yarn vitest run tests/a.test.js' },
        tool_output: { output: 'all pass', exitCode: 0 },
      },
    ]) {
      runLedger(linkedRoot, '--record', {
        hook_event_name: 'PostToolUse',
        session_id: 'sess-subagent',
        ...payload,
      });
    }

    // A subagent's Edit fires PreToolUse skill-router, which re-keys the request AND can
    // re-classify the execution mode (here shared-edit -> tiny-fix) for the same prompt.
    // The main agent's evidence must survive that re-route.
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-subagent-edit',
        routingContext: { lastExplicitUserPromptText: 'fix the login bug', taskType: 'non-trivial' },
        routeSummary: {
          line: 'task=tiny',
          executionMode: 'tiny-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );
    runLedger(linkedRoot, '--record', {
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      session_id: 'sess-subagent',
      tool_input: { file_path: 'src/b.js' },
      tool_output: { output: 'read' },
    });

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-subagent',
    });
    expect(stdout.trim()).toBe('');
  });

  it('requires fresh evidence for a genuinely new user request', () => {
    runLedger(linkedRoot, '--record', {
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: 'sess-new-request',
      tool_input: { file_path: 'src/a.js' },
      tool_output: { output: 'done' },
    });

    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-2',
        routingContext: { lastExplicitUserPromptText: 'now rename the CLI flag' },
        routeSummary: {
          line: 'task=simple',
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-new-request',
    });
    expect(JSON.parse(stdout)).toMatchObject({ decision: 'block' });
  });

  it('shows the user a message when a non-gated mode stops with unfinished evidence', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-review',
        routeSummary: {
          executionMode: 'review-release',
          executionContract: { completionEvidence: ['verification-evidence'] },
        },
      }),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-review',
    });

    // review-release never force-continues, but the turn must not end silently:
    // the user has to see why UKit considers the work unfinished.
    const parsed = JSON.parse(stdout);
    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toContain('verification-evidence');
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

    const reentrantStdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-9',
      stop_hook_active: true,
    });

    const reentrant = JSON.parse(reentrantStdout);
    expect(reentrant.decision).toBeUndefined();
    expect(reentrant.systemMessage).toContain('continuation cap reached');

    const secondStdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-9',
    });

    // The capped stop repeats its reason to the user instead of ending silently.
    const secondParsed = JSON.parse(secondStdout);
    expect(secondParsed.decision).toBeUndefined();
    expect(secondParsed.systemMessage).toContain('continuation cap reached');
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
