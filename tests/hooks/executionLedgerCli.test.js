import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion, recordExecutionReceipt, readResumeIntent, writeResumeIntent } from '../../templates/.claude/ukit/runtime/execution-ledger.mjs';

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

function runLedger(cwd, flag, payload, { bindLegacyRouteState = true } = {}) {
  if (bindLegacyRouteState) {
    const statePath = path.join(cwd, '.claude/ukit/skill-router-state.json');
    if (payload.session_id || payload.sessionId) {
      try {
        const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
        if (state && !state.sessionId && !state.session_id) {
          state.sessionId = payload.session_id || payload.sessionId;
          fs.writeFileSync(statePath, JSON.stringify(state));
        }
      } catch {}
    }
  }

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
  // execution-ledger imports withFileLock from its sibling — ship the pair like installs do.
  fs.copyFileSync(
    path.join(repoRoot, 'templates/.claude/ukit/runtime/token-utils.mjs'),
    path.join(realRoot, 'runtime/token-utils.mjs'),
  );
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

  it('explicit vibecode continues beyond the normal continuation cap', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-vibecode-cap',
        requestKey: 'req-vibecode-cap',
        routeSummary: {
          autonomyLevel: 'vibecode',
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );

    const decisions = [];
    for (let attempt = 0; attempt < 10; attempt += 1) {
      decisions.push(JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
        hook_event_name: 'Stop',
        session_id: 'sess-vibecode-cap',
      })));
    }

    expect(decisions.every((decision) => decision.decision === 'block')).toBe(true);
    expect(decisions.every((decision) => decision.systemMessage === undefined)).toBe(true);
  });

  it('explicit vibecode keeps blocking an active Stop hook while evidence is missing', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-vibecode-reentrant',
        requestKey: 'req-vibecode-reentrant',
        routeSummary: {
          autonomyLevel: 'vibecode',
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      }),
    );

    const first = JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-vibecode-reentrant',
    }));
    expect(first.decision).toBe('block');

    const reentrant = JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-vibecode-reentrant',
      stop_hook_active: true,
    }));
    expect(reentrant.decision).toBe('block');
    expect(reentrant.systemMessage).toBeUndefined();
  });

  it('explicit vibecode stops cleanly after all required evidence arrives', () => {
    const state = {
      requestKey: 'req-vibecode-complete',
      routeSummary: {
        autonomyLevel: 'vibecode',
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
    };
    const result = evaluateCompletion({
      state,
      ledger: {
        requestKey: state.requestKey,
        writeSucceeded: true,
        verificationSucceeded: true,
      },
    });

    expect(result.continue).toBe(false);
    expect(result.missingEvidence).toEqual([]);
  });

  it('explicit vibecode stops immediately on a genuine blocker', () => {
    const result = evaluateCompletion({
      state: {
        requestKey: 'req-vibecode-blocked',
        routeSummary: {
          autonomyLevel: 'vibecode',
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence'] },
        },
      },
      ledger: {
        requestKey: 'req-vibecode-blocked',
        blocker: { kind: 'permission-denied', detail: 'write denied' },
      },
    });

    expect(result.continue).toBe(false);
    expect(result.notify).toBe(false);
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

  it('keeps targeted-verification evidence when the request re-keys mid-prompt', () => {
    // 2.3.0 tightened verification-evidence: when the route names verification commands,
    // only an on-plan receipt (targetedVerificationSucceeded) satisfies the gate. That
    // evidence is minted under one requestKey, and the router re-keys on the next tool
    // call — so the carry must preserve targetedVerificationSucceeded/sourceFiles too,
    // or the stricter gate re-blocks mid-request: the stall fixed above, amplified.
    const routeWithRoutedCommands = (requestKey) => ({
      requestKey,
      routingContext: { lastExplicitUserPromptText: 'fix the login bug' },
      routeSummary: {
        line: 'task=local-fix',
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        preferredOrder: ['yarn vitest run tests/a.test.js'],
      },
    });
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(routeWithRoutedCommands('req-targeted-1')),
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
        session_id: 'sess-targeted',
        ...payload,
      });
    }

    // Same prompt, new requestKey; recording one more receipt performs the carry.
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(routeWithRoutedCommands('req-targeted-2')),
    );
    runLedger(linkedRoot, '--record', {
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      session_id: 'sess-targeted',
      tool_input: { file_path: 'src/b.js' },
      tool_output: { output: 'read' },
    });

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-targeted',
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

  it('ignores a completion contract from another session but keeps same-session gating', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        ...ROUTE_STATE,
        sessionId: 'session-a',
      }),
    );

    const sameSession = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'session-a',
    });
    expect(JSON.parse(sameSession)).toMatchObject({ decision: 'block' });

    const differentSession = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'session-b',
    });
    expect(differentSession.trim()).toBe('');
  });

  it('ignores an unbound legacy route state for a session-aware stop', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(ROUTE_STATE),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'session-without-route',
    }, { bindLegacyRouteState: false });

    expect(stdout.trim()).toBe('');
  });

  it('allows a clean find-cause audit to end with a visible outcome instead of forcing a dishonest edit', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-clean-audit',
        routeSummary: {
          executionMode: 'find-cause',
          policyMode: 'recommend-only',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      }),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-clean-audit',
    });

    const parsed = JSON.parse(stdout);
    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toContain('investigation ended without a mutation');
    expect(parsed.systemMessage).toContain('clean audit is valid');
    expect(fs.existsSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-clean-audit.json'))).toBe(false);
  });

  it('keeps a find-cause route blocked after it sees a failed verification', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-debug-red-test',
        routeSummary: {
          executionMode: 'find-cause',
          policyMode: 'recommend-only',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      }),
    );
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-debug-red-test.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify({
      requestKey: 'req-debug-red-test',
      verificationAttempted: true,
      verificationFailed: true,
    }));

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-debug-red-test',
    });

    expect(JSON.parse(stdout)).toMatchObject({ decision: 'block' });
  });

  it('keeps a find-cause route blocked after it has attempted but not completed a mutation', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-partial-debug-fix',
        routeSummary: {
          executionMode: 'find-cause',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      }),
    );
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-partial-debug-fix.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify({
      requestKey: 'req-partial-debug-fix',
      writeAttempted: true,
      writeSucceeded: false,
    }));

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-partial-debug-fix',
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

  it('warns on stderr without blocking when a non-implement mode lacks evidence', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        ...ROUTE_STATE,
        routeSummary: {
          ...ROUTE_STATE.routeSummary,
          executionMode: 'review-release',
          executionContract: { completionEvidence: ['verification-evidence'] },
        },
      }),
    );

    const routeStatePath = path.join(realRoot, '.claude/ukit/skill-router-state.json');
    const routeState = JSON.parse(fs.readFileSync(routeStatePath, 'utf8'));
    routeState.sessionId = 'sess-notify';
    fs.writeFileSync(routeStatePath, JSON.stringify(routeState));

    const result = spawnSync(process.execPath, [path.join(linkedRoot, 'runtime/execution-ledger.mjs'), '--evaluate-stop'], {
      input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'sess-notify' }),
      cwd: linkedRoot,
      env: { ...process.env, CLAUDE_PROJECT_DIR: linkedRoot, UKIT_HARNESS: 'claude-code' },
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    // stderr alone never reaches the user in some harness surfaces — the notify path
    // must also emit a user-visible systemMessage (no-silent-stops contract, 2.3.1).
    expect(result.stderr).toContain('[ukit-completion]');
    expect(JSON.parse(result.stdout).systemMessage).toContain('verification-evidence');
    expect(JSON.parse(result.stdout).decision).toBeUndefined();
  });

  it('starts a fresh continuation budget when the ledger belongs to an earlier request', () => {
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-stale.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    // requestKey is null because receipts were recorded while shared state had been wiped
    // of its route; only continuationRequestKey remembers which request minted the budget.
    fs.writeFileSync(
      ledgerFile,
      JSON.stringify({
        requestKey: null,
        continuationRequestKey: 'req-0',
        continuationCount: 6,
        notified: false,
        writeSucceeded: false,
      }),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-stale',
    });

    const parsed = JSON.parse(stdout);
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toContain('completion gate');
    expect(parsed.reason).not.toContain('Tell the user');

    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(ledger.continuationCount).toBe(1);
    expect(ledger.continuationRequestKey).toBe('req-1');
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

// --- WS-C: target-aware impact evidence + routed verification receipts ----------------------

describe('WS-C target-aware evidence', () => {
  const TARGET_STATE = {
    requestKey: 'req-wsc',
    source: 'skill-router',
    routeSummary: {
      line: 'task=map-impact',
      executionMode: 'map-impact',
      executionContract: {
        completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
      },
      expectedSourceFiles: ['src/index/taskRouting.js', 'tests/core/diffPlan.test.js'],
    },
  };
  const ROUTED_VERIFY_STATE = {
    sessionId: 'sess-wsc',
    requestKey: 'req-wsc-verify',
    source: 'skill-router',
    routeSummary: {
      line: 'task=local-fix',
      executionMode: 'local-fix',
      executionContract: { completionEvidence: ['verification-evidence'] },
      preferredOrder: ['yarn vitest run tests/core/diffPlan.test.js'],
    },
  };

  it('a read of an unrelated file does NOT satisfy impact-evidence when the route names targets', () => {
    const ledger = {
      requestKey: 'req-wsc',
      sourceSucceeded: true,
      sourceFiles: ['docs/MEMORY.md'],
    };

    const result = evaluateCompletion({ state: TARGET_STATE, ledger });

    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('impact-evidence');
    expect(result.reason).toContain('routed target files');
    expect(result.reason).toContain('src/index/taskRouting.js');
  });

  it('a read that covers an expected file (relative or absolute) satisfies impact-evidence', () => {
    for (const readFile of ['src/index/taskRouting.js', '/abs/root/src/index/taskRouting.js']) {
      const ledger = {
        requestKey: 'req-wsc',
        sourceSucceeded: true,
        sourceFiles: [readFile],
      };

      const result = evaluateCompletion({ state: TARGET_STATE, ledger });

      expect(result.missingEvidence).not.toContain('impact-evidence');
    }
  });

  it('without expectedSourceFiles the route keeps the legacy any-read behaviour', () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'map-impact',
        executionContract: {
          completionEvidence: ['impact-evidence'],
        },
      },
    };
    const ledger = { requestKey: 'r1', sourceSucceeded: true, sourceFiles: ['docs/anything.md'] };

    const result = evaluateCompletion({ state, ledger });

    expect(result.missingEvidence).toEqual([]);
  });

  it('off-plan verification records as broad and does not satisfy verification-evidence', () => {
    const ledger = {
      requestKey: 'req-wsc-verify',
      verificationAttempted: true,
      verificationSucceeded: true,
      targetedVerificationSucceeded: false,
      receipts: [
        { ts: 1, kind: 'verification', success: true, command: 'yarn test', scope: 'broad' },
      ],
    };

    const result = evaluateCompletion({ state: ROUTED_VERIFY_STATE, ledger });

    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('verification-evidence');
    expect(result.reason).toContain('did not match the routed plan');
  });

  it('on-plan verification satisfies verification-evidence', () => {
    const ledger = {
      requestKey: 'req-wsc-verify',
      verificationAttempted: true,
      verificationSucceeded: true,
      targetedVerificationSucceeded: true,
      receipts: [
        {
          ts: 1,
          kind: 'verification',
          success: true,
          command: 'yarn vitest run tests/core/diffPlan.test.js',
          scope: 'targeted',
        },
      ],
    };

    const result = evaluateCompletion({ state: ROUTED_VERIFY_STATE, ledger });

    expect(result.missingEvidence).toEqual([]);
  });

  it('a route without verification commands keeps the legacy any-verification behaviour', () => {
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['verification-evidence'] },
      },
    };
    const ledger = { requestKey: 'r1', verificationSucceeded: true };

    const result = evaluateCompletion({ state, ledger });

    expect(result.missingEvidence).toEqual([]);
  });

  it('--record stores sourceFiles and marks an off-plan verification broad', async () => {
    const projectRoot = realRoot;
    fs.writeFileSync(
      path.join(projectRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(ROUTED_VERIFY_STATE),
    );

    await recordExecutionReceipt({
      projectRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Read',
        session_id: 'sess-wsc',
        tool_input: { file_path: `${projectRoot}/src/index/taskRouting.js` },
        tool_output: { output: 'ok' },
      },
      harness: 'claude-code',
    });
    await recordExecutionReceipt({
      projectRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        session_id: 'sess-wsc',
        tool_input: { command: 'yarn test' },
        tool_output: { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    });

    const ledger = JSON.parse(
      fs.readFileSync(path.join(projectRoot, '.ukit/storage/cache/exec-ledger/sess-wsc.json'), 'utf8'),
    );
    expect(ledger.sourceFiles).toEqual([`${projectRoot}/src/index/taskRouting.js`]);
    expect(ledger.receipts.find((r) => r.kind === 'verification').scope).toBe('broad');
    expect(ledger.targetedVerificationSucceeded).toBeUndefined();
  });

  it('treats a successful terminal verification command in an && chain as targeted', async () => {
    const routeState = {
      ...ROUTED_VERIFY_STATE,
      sessionId: 'sess-wsc-chain',
      requestKey: 'req-wsc-chain',
      routeSummary: {
        ...ROUTED_VERIFY_STATE.routeSummary,
        preferredOrder: ['yarn test'],
      },
    };
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(routeState),
    );

    await recordExecutionReceipt({
      projectRoot: realRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        session_id: 'sess-wsc-chain',
        tool_input: {
          command: "node .claude/ukit/index/route-task.mjs 'verify release' --session-id sess-wsc-chain && yarn test",
        },
        tool_output: { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    });

    const ledger = JSON.parse(
      fs.readFileSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-wsc-chain.json'), 'utf8'),
    );
    expect(ledger.receipts.find((receipt) => receipt.kind === 'verification')?.scope).toBe('targeted');
    expect(ledger.targetedVerificationSucceeded).toBe(true);
    expect(evaluateCompletion({ state: routeState, ledger }).missingEvidence).not.toContain('verification-evidence');
  });

  it.each([
    [
      'a broader test than the narrow routed command',
      'yarn test',
      ['yarn vitest run tests/core/diffPlan.test.js'],
    ],
    [
      'a quoted textual mention of a verification command',
      "printf '&& yarn test' && yarn lint",
      ['yarn test'],
    ],
    [
      'a fallback chain with ||',
      'node scripts/setup.mjs || yarn test',
      ['yarn test'],
    ],
    [
      'a semicolon chain',
      'node scripts/setup.mjs; yarn test',
      ['yarn test'],
    ],
    [
      'a piped command',
      'node scripts/setup.mjs | yarn test',
      ['yarn test'],
    ],
  ])('keeps %s broad', async (_caseName, command, preferredOrder) => {
    const sessionId = `sess-wsc-negative-${Math.random().toString(16).slice(2)}`;
    const routeState = {
      ...ROUTED_VERIFY_STATE,
      sessionId,
      requestKey: `req-${sessionId}`,
      routeSummary: {
        ...ROUTED_VERIFY_STATE.routeSummary,
        preferredOrder,
      },
    };
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify(routeState),
    );

    await recordExecutionReceipt({
      projectRoot: realRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        session_id: sessionId,
        tool_input: { command },
        tool_output: { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    });

    const ledger = JSON.parse(
      fs.readFileSync(path.join(realRoot, `.ukit/storage/cache/exec-ledger/${sessionId}.json`), 'utf8'),
    );
    expect(ledger.receipts.find((receipt) => receipt.kind === 'verification')?.scope).toBe('broad');
    expect(ledger.targetedVerificationSucceeded).toBeUndefined();
  });
});

// 2026-09-10 stall fix: the hard-cap gate writes a resume intent so a post-compact session
// can replay its continuation instruction. readResumeIntent used to demand requestKey
// equality on BOTH the route state and the ledger — but the router re-keys requestKey on
// every tool call, so the first post-block tool call killed the intent and the compacted
// session idled silently with no continuation instruction.
describe('resume intent identity', () => {
  it('survives a mid-request re-key (same prompt) and dies for a different prompt', async () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-resume-'));
    try {
      const sessionId = 'sess-resume-1';
      const promptText = 'fix the login bug now';
      const mkState = (requestKey, text = promptText) => ({
        sessionId,
        requestKey,
        source: 'skill-router',
        routingContext: { lastExplicitUserPromptText: text },
        routeSummary: {
          line: 'task=local-fix',
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      });
      const statePath = path.join(root, '.claude/ukit/skill-router-state.json');
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      fs.writeFileSync(statePath, JSON.stringify(mkState('req-1')));
      const payload = { session_id: sessionId, cwd: root };

      // Seed evidence: a write landed, verification has not → unfinished.
      await recordExecutionReceipt({
        projectRoot: root,
        payload: { ...payload, tool_input: { file_path: `${root}/src/app.js` } },
        toolName: 'Edit',
        harness: 'claude-code',
      });

      const intent = await writeResumeIntent(root, payload);
      expect(intent).toBeTruthy();

      // Post-compact reality: the next tool call re-keys state AND ledger.
      fs.writeFileSync(statePath, JSON.stringify(mkState('req-2')));
      await recordExecutionReceipt({
        projectRoot: root,
        payload: { ...payload, tool_input: { file_path: `${root}/docs/STATUS.md` } },
        toolName: 'Read',
        harness: 'claude-code',
      });

      const revived = await readResumeIntent(root, payload, { consume: true });
      expect(revived).toBeTruthy();

      // Cross-prompt leakage guard: an intent minted for prompt A must not revive once
      // the session moves to prompt B, even with evidence still unfinished.
      const intentA2 = await writeResumeIntent(root, payload);
      expect(intentA2).toBeTruthy();
      fs.writeFileSync(statePath, JSON.stringify(mkState('req-3', 'a totally different task')));
      await recordExecutionReceipt({
        projectRoot: root,
        payload: { ...payload, tool_input: { file_path: `${root}/README.md` } },
        toolName: 'Read',
        harness: 'claude-code',
      });
      expect(await readResumeIntent(root, payload)).toBeNull();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('--evaluate-stop reports lost route state instead of ending silently', () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-lostroute-'));
    try {
      fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
      fs.copyFileSync(ledgerScript, path.join(root, 'runtime/execution-ledger.mjs'));
      fs.copyFileSync(
        path.join(repoRoot, 'templates/.claude/ukit/runtime/token-utils.mjs'),
        path.join(root, 'runtime/token-utils.mjs'),
      );
      // NO skill-router-state.json at all: the router crashed/timed out before persisting.
      fs.mkdirSync(path.join(root, '.ukit/storage/cache/exec-ledger'), { recursive: true });
      fs.writeFileSync(
        path.join(root, '.ukit/storage/cache/exec-ledger/sess-lost.json'),
        JSON.stringify({
          version: 1,
          sessionKey: 'sess-lost',
          sessionId: 'sess-lost',
          requestKey: 'req-9',
          promptKey: null,
          sourceSucceeded: true,
          writeAttempted: true,
          receipts: [{ ts: Date.now(), toolName: 'Read', kind: 'source', success: true }],
        }),
      );
      const out = execFileSync(process.execPath, [path.join(root, 'runtime/execution-ledger.mjs'), '--evaluate-stop'], {
        input: JSON.stringify({ session_id: 'sess-lost' }),
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HARNESS: 'claude-code' },
        encoding: 'utf8',
      });
      const decision = JSON.parse(out.trim());
      expect(decision.systemMessage).toMatch(/route state .* lost/i);
      expect(decision.decision).toBeUndefined();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('--evaluate-stop stays silent for a session that was never routed', () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-neverrouted-'));
    try {
      fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
      fs.copyFileSync(ledgerScript, path.join(root, 'runtime/execution-ledger.mjs'));
      fs.copyFileSync(
        path.join(repoRoot, 'templates/.claude/ukit/runtime/token-utils.mjs'),
        path.join(root, 'runtime/token-utils.mjs'),
      );
      const out = execFileSync(process.execPath, [path.join(root, 'runtime/execution-ledger.mjs'), '--evaluate-stop'], {
        input: JSON.stringify({ session_id: 'sess-fresh' }),
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HARNESS: 'claude-code' },
        encoding: 'utf8',
      });
      expect(out.trim()).toBe('');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
