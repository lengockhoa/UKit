import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { evaluateCompletion, recordExecutionReceipt, readExecutionLedger, readResumeIntent, writeResumeIntent, verdictCurrent } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

// Mirror of the ledger's evidencePromptKey(): the logical request identity is the prompt
// text hash, not the per-tool-call requestKey.
function promptKeyOf(text) {
  return `prompt-${crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 20)}`;
}

// Regression guard for a silent no-op that survived the whole unit suite: the CLI main-guard
// compared fileURLToPath(import.meta.url) against path.resolve(process.argv[1]). When the
// project sits under a symlinked root -- macOS /tmp -> /private/tmp, or any symlinked work
// directory -- import.meta.url resolves to the real path while argv[1] keeps the symlinked
// spelling, so the guard never matched and `--record` / `--evaluate-stop` did nothing at all.
// Receipts were never written and the completion gate never blocked, with exit code 0
// throughout. Only a scratch install under /tmp caught it.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');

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
  copyModuleClosureSync(ledgerScript, path.join(realRoot, 'runtime/execution-ledger.mjs'));
  for (const dep of ['cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs']) fs.copyFileSync(path.join(path.dirname(ledgerScript), dep), path.join(realRoot, 'runtime', dep));
  // execution-ledger imports its lock/journal siblings — ship the trio like installs do.
  fs.copyFileSync(
    path.join(repoRoot, 'template_project/.claude/ukit/runtime/token-utils.mjs'),
    path.join(realRoot, 'runtime/token-utils.mjs'),
  );
  fs.copyFileSync(
    path.join(repoRoot, 'template_project/.claude/ukit/runtime/async-lock.mjs'),
    path.join(realRoot, 'runtime/async-lock.mjs'),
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

  it('keeps blocking the recovery stop while evidence is missing', () => {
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

    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toContain('write-evidence');
    expect(parsed.systemMessage).toBeUndefined();
  });

  it('bounds the reentrant recovery loop: blocks through the cap, then releases with a visible cap reason', () => {
    const decisions = [];
    for (let attempt = 0; attempt < 9; attempt += 1) {
      decisions.push(JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
        hook_event_name: 'Stop',
        session_id: 'sess-reentrant-cap',
        stop_hook_active: true,
      })));
    }

    expect(decisions.slice(0, 7).every((decision) => decision.decision === 'block')).toBe(true);
    for (const decision of decisions.slice(7)) {
      expect(decision.decision).toBeUndefined();
      expect(decision.systemMessage).toContain('continuation cap reached');
    }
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

    // C15: an invisible blocker must not loop (no continue) but must not be silent either —
    // notify routes it through the CLI's loud systemMessage release.
    expect(result.continue).toBe(false);
    expect(result.notify).toBe(true);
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

  it('allows a completed map-impact analysis to end visibly without inventing an edit', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-impact-clean',
        routeSummary: {
          executionMode: 'map-impact',
          executionContract: {
            completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
          },
        },
      }),
    );
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-impact-clean.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify({
      requestKey: 'req-impact-clean',
      sourceSucceeded: true,
    }));

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-impact-clean',
    });

    const parsed = JSON.parse(stdout);
    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toContain('impact analysis ended without a mutation');
  });

  it('keeps a map-impact route blocked while its analysis evidence is still missing', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-impact-pending',
        routeSummary: {
          executionMode: 'map-impact',
          executionContract: {
            completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
          },
        },
      }),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-impact-pending',
    });

    expect(JSON.parse(stdout)).toMatchObject({ decision: 'block' });
  });

  it('keeps a map-impact route gated once it has attempted a mutation', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-impact-edited',
        routeSummary: {
          executionMode: 'map-impact',
          executionContract: {
            completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
          },
        },
      }),
    );
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-impact-edited.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(ledgerFile, JSON.stringify({
      requestKey: 'req-impact-edited',
      sourceSucceeded: true,
      writeAttempted: true,
      writeSucceeded: false,
    }));

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-impact-edited',
    });

    expect(JSON.parse(stdout)).toMatchObject({ decision: 'block' });
  });

  // TASK-C85-019 fix B: the find-cause release valve was gated on
  // `policyMode === 'recommend-only'`, but policyMode derives from the
  // verification recommendation — any route that resolved targeted commands
  // lands on auto-run-* and the valve never fires in a real project. The
  // contract semantic is completionRule: a find-cause turn that produced no
  // mutation and no failed verification ends clean regardless of policyMode.
  it('releases a clean find-cause audit even when the route resolved an auto-run verification policy', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-clean-audit-autorun',
        routingContext: { lastExplicitUserPromptText: 'advise on this error only, do not change code' },
        routeSummary: {
          executionMode: 'find-cause',
          policyMode: 'auto-run-targeted',
          executionContract: {
            completionRule: 'never-claim-fixed-without-write-and-verification',
            completionEvidence: ['write-evidence', 'verification-evidence'],
          },
        },
      }),
    );

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-clean-audit-autorun',
    });

    const parsed = JSON.parse(stdout);
    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toContain('investigation ended without a mutation');
  });

  // TASK-C85-019 fix C: a mutating-mode route released by a no-mutation valve is
  // the anomaly signal for misrouted turns — log one bounded gate-release row to
  // decisions.tsv carrying mode + missing evidence so the incidents are
  // measurable. The row is also written when UKIT_GATE_DEBUG=1 is set.
  it('appends a bounded gate-release row to decisions.tsv when a mutating-mode route is released by a no-mutation valve', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-gate-release-row',
        routingContext: { lastExplicitUserPromptText: 'advise on this error only, do not change code' },
        routeSummary: {
          executionMode: 'find-cause',
          executionContract: {
            completionRule: 'never-claim-fixed-without-write-and-verification',
            completionEvidence: ['write-evidence', 'verification-evidence'],
          },
        },
      }),
    );

    runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-gate-release-row',
    });

    const tsvPath = path.join(realRoot, '.ukit/storage/decisions.tsv');
    expect(fs.existsSync(tsvPath)).toBe(true);
    const rows = fs.readFileSync(tsvPath, 'utf8').trim().split('\n');
    const gateRows = rows.filter((row) => row.includes('gate-release'));
    expect(gateRows.length).toBe(1);
    expect(gateRows[0]).toContain('find-cause');
    expect(gateRows[0]).toContain('write-evidence');
  });

  it('emits the gate-release anomaly line on stderr under UKIT_GATE_DEBUG=1', () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-gate-debug',
        sessionId: 'sess-gate-debug',
        routeSummary: {
          executionMode: 'find-cause',
          executionContract: {
            completionRule: 'never-claim-fixed-without-write-and-verification',
            completionEvidence: ['write-evidence', 'verification-evidence'],
          },
        },
      }),
    );

    const result = spawnSync(
      process.execPath,
      [path.join(linkedRoot, 'runtime/execution-ledger.mjs'), '--evaluate-stop'],
      {
        input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'sess-gate-debug' }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: linkedRoot, UKIT_HARNESS: 'claude-code', UKIT_GATE_DEBUG: '1' },
        encoding: 'utf8',
      },
    );

    expect(result.stderr).toContain('gate-release');
    expect(result.stderr).toContain('find-cause');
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
  it('informational side-question carrying a previous contract releases silently (C21 follow-up)', () => {
    // Regression: a no-route informational prompt ("còn task nào dang dở không") carries
    // the previous prompt's routeSummary + contract forward (skill-router no-route
    // branch), but the prompt re-key empties the effective ledger — so the gate
    // unconditionally blocked the question turn demanding write+verification evidence.
    const state = {
      requestKey: 'route-v3:previous-task',
      routeSummary: {
        executionMode: 'find-cause',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
      routingContext: { executionMode: 'informational' },
    };

    const result = evaluateCompletion({ state, ledger: {} });

    expect(result.continue).toBe(false);
    expect(result.notify).toBe(false);
    expect(result.missingEvidence).toEqual([]);
  });

  it('fully-routed informational prompt releases silently instead of the loud no-evidence path', () => {
    const state = {
      routeSummary: { executionMode: 'informational', executionContract: null },
    };

    const result = evaluateCompletion({ state, ledger: {} });

    expect(result.continue).toBe(false);
    expect(result.notify).toBe(false);
  });

  it('a real work contract is still enforced right after an informational release', () => {
    // The carried routeSummary survives on disk; a subsequent work prompt must still be
    // gated — the informational release must not disarm the gate for real work.
    const state = {
      requestKey: 'r1',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
      routingContext: {},
    };

    const result = evaluateCompletion({ state, ledger: {} });

    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('write-evidence');
  });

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

// --- Continuation budget identity: the prompt, not the per-tool-call requestKey --------------
// The router re-keys requestKey on every Edit/Write (targetFile is part of the key), so a
// single logical request spans several requestKeys. Budgeting continuations on requestKey
// reset the count on every re-key: the cap became unreachable and the Stop gate looped
// forever on harnesses without a stop_hook_active valve (omp).

describe('continuation budget survives intra-request re-keys', () => {
  const PROMPT = 'fix the verification gate freeze';
  const LOCAL_FIX_STATE = (requestKey) => ({
    requestKey,
    source: 'skill-router',
    routingContext: { lastExplicitUserPromptText: PROMPT },
    routeSummary: {
      line: 'task=local-fix',
      executionMode: 'local-fix',
      executionContract: { completionEvidence: ['verification-evidence'] },
    },
  });

  it('--evaluate-stop keeps counting toward the cap across a re-key (omp reentrant shape)', () => {
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-rekey.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({ ...LOCAL_FIX_STATE('req-k2'), sessionId: 'sess-rekey' }),
    );
    fs.writeFileSync(ledgerFile, JSON.stringify({
      requestKey: 'req-k1',
      promptKey: promptKeyOf(PROMPT),
      continuationCount: 3,
      continuationRequestKey: 'req-k1',
      notified: false,
      verificationAttempted: true,
      verificationSucceeded: false,
      verificationFailed: true,
    }));

    // No stop_hook_active: omp's reentrant Stop shape.
    const parsed = JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-rekey',
    }));

    expect(parsed.decision).toBe('block');
    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(ledger.continuationCount).toBe(4);
    expect(ledger.continuationRequestKey).toBe('req-k2');
  });

  it('a receipt recorded after a re-key carries the budget and the notified flag', async () => {
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-carry.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({ ...LOCAL_FIX_STATE('req-k2'), sessionId: 'sess-carry' }),
    );
    fs.writeFileSync(ledgerFile, JSON.stringify({
      requestKey: 'req-k1',
      promptKey: promptKeyOf(PROMPT),
      continuationCount: 5,
      continuationRequestKey: 'req-k1',
      notified: true,
      writeSucceeded: true,
    }));

    await recordExecutionReceipt({
      projectRoot: realRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        session_id: 'sess-carry',
        tool_input: { command: 'yarn test' },
        tool_output: { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    });

    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(ledger.requestKey).toBe('req-k2');
    expect(ledger.promptKey).toBe(promptKeyOf(PROMPT));
    expect(ledger.continuationCount).toBe(5);
    expect(ledger.continuationRequestKey).toBe('req-k1');
    expect(ledger.notified).toBe(true);
  });

  it('a re-keyed request at the cap still emits the one final notice', () => {
    const result = evaluateCompletion({
      state: LOCAL_FIX_STATE('req-k2'),
      ledger: {
        requestKey: 'req-k1',
        promptKey: promptKeyOf(PROMPT),
        continuationCount: 6,
        notified: false,
        verificationFailed: true,
      },
    });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBe(true);
  });

  it('a re-keyed request past the final notice stays released instead of refiring it', () => {
    const result = evaluateCompletion({
      state: LOCAL_FIX_STATE('req-k2'),
      ledger: {
        requestKey: 'req-k1',
        promptKey: promptKeyOf(PROMPT),
        continuationCount: 6,
        notified: true,
        verificationFailed: true,
      },
    });

    expect(result.continue).toBe(false);
    expect(result.capped).toBe(true);
    expect(result.finalNotice).toBeFalsy();
  });

  it('a genuinely different prompt still starts from a fresh budget', () => {
    const result = evaluateCompletion({
      state: LOCAL_FIX_STATE('req-k2'),
      ledger: {
        requestKey: 'req-k1',
        promptKey: promptKeyOf('an entirely different user prompt'),
        continuationCount: 6,
        notified: true,
        verificationFailed: true,
      },
    });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBeFalsy();
    expect(result.capped).toBeFalsy();
  });
});

// --- Receipt recording must never destroy banked evidence ------------------------------------
// The shared route-state slot is single-owner: a parallel subagent re-stamps it, and the
// main session's next PostToolUse then reads routeState = null. Rebuilding the ledger from
// a blank there erased every receipt the request had already produced, so the completion
// gate re-demanded all evidence mid-run. Parallel receipts also raced each other's
// read-modify-write, silently dropping receipts.

describe('receipt recording preserves banked evidence under state loss and concurrency', () => {
  it('does not blank an existing ledger when the route state is missing or foreign-owned', async () => {
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-keep.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    // Route state slot owned by a parallel subagent's session.
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({ sessionId: 'sess-other', requestKey: 'req-other' }),
    );
    fs.writeFileSync(ledgerFile, JSON.stringify({
      requestKey: 'req-live',
      promptKey: promptKeyOf('fix the freeze'),
      sourceSucceeded: true,
      writeSucceeded: true,
      verificationAttempted: true,
      verificationSucceeded: false,
      continuationCount: 2,
      continuationRequestKey: 'req-live',
      receipts: [{ ts: 1, kind: 'write', success: true }],
    }));

    await recordExecutionReceipt({
      projectRoot: realRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        session_id: 'sess-keep',
        tool_input: { command: 'yarn test' },
        tool_output: { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    });

    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(ledger.requestKey).toBe('req-live');
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.continuationCount).toBe(2);
    expect(ledger.receipts).toHaveLength(2);
    expect(ledger.verificationSucceeded).toBe(true);
  });

  it('concurrent receipts do not drop each other', async () => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-race',
        requestKey: 'req-race',
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      }),
    );

    const records = Array.from({ length: 10 }, (_, index) => recordExecutionReceipt({
      projectRoot: realRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: index % 2 === 0 ? 'Edit' : 'Bash',
        session_id: 'sess-race',
        tool_input: index % 2 === 0
          ? { file_path: `src/file-${index}.js` }
          : { command: `yarn test file-${index}` },
        tool_output: index % 2 === 0
          ? { output: 'done' }
          : { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    }));
    await Promise.all(records);

    const ledger = JSON.parse(
      fs.readFileSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-race.json'), 'utf8'),
    );
    expect(ledger.receipts).toHaveLength(10);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.verificationSucceeded).toBe(true);
  });
});

// --- Verification-loop blocker: the vibecode exit path ----------------------------------------
// Vibecode autonomy bypasses the continuation cap and every reentrant valve, so a route
// whose verification keeps failing identically had NO exit: the Stop gate blocked forever.
// Two adjacent identical failed verification receipts (no edit attempt between them) are a
// loop, not progress — record a visible blocker and let the run end with a named reason.

describe('verification-loop blocker', () => {
  const seedState = (overrides = {}) => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-vl',
        requestKey: 'req-vl',
        routingContext: { lastExplicitUserPromptText: 'fix the failing gate end to end' },
        routeSummary: {
          executionMode: 'local-fix',
          autonomyLevel: 'vibecode',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
          preferredOrder: ['yarn test'],
        },
        ...overrides,
      }),
    );
  };
  const recordVerification = async (command, exitCode) => recordExecutionReceipt({
    projectRoot: realRoot,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: 'sess-vl',
      tool_input: { command },
      tool_output: { output: 'failed', exitCode },
    },
    harness: 'claude-code',
  });
  const recordEdit = async () => recordExecutionReceipt({
    projectRoot: realRoot,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: 'sess-vl',
      tool_input: { file_path: 'src/a.js' },
      tool_output: { output: 'done' },
    },
    harness: 'claude-code',
  });
  const readLedger = () => JSON.parse(
    fs.readFileSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-vl.json'), 'utf8'),
  );

  it('records a visible blocker after two adjacent identical failed verifications', async () => {
    seedState();
    await recordVerification('yarn test', 1);
    expect(readLedger().blocker).toBeNull();

    await recordVerification('yarn test', 1);
    const ledger = readLedger();
    expect(ledger.blocker?.kind).toBe('verification-loop');
    expect(ledger.blocker?.visible).toBe(true);
    expect(ledger.blocker?.detail).toContain('yarn test');

    const evaluation = evaluateCompletion({ state: JSON.parse(fs.readFileSync(path.join(realRoot, '.claude/ukit/skill-router-state.json'), 'utf8')), ledger });
    expect(evaluation.continue).toBe(false);
    expect(evaluation.notify).toBe(true);
    expect(evaluation.reason).toContain('this is a loop, not progress');
  });

  it('an edit attempt between the failures resets the adjacent streak', async () => {
    seedState();
    await recordVerification('yarn test', 1);
    await recordEdit();
    await recordVerification('yarn test', 1);
    expect(readLedger().blocker).toBeNull();
  });

  it('a successful verification resets the failure tracking for that command', async () => {
    seedState();
    await recordVerification('yarn test', 1);
    await recordVerification('yarn test', 0);
    await recordVerification('yarn test', 1);
    expect(readLedger().blocker).toBeNull();
  });

  it('vibecode records a blocker after the same verification failed repeatedly across edits', async () => {
    seedState();
    for (let round = 0; round < 3; round += 1) {
      await recordEdit();
      await recordVerification('yarn test', 1);
      expect(readLedger().blocker).toBeNull();
    }
    await recordEdit();
    await recordVerification('yarn test', 1);
    expect(readLedger().blocker?.kind).toBe('verification-loop');
  });

  it('non-vibecode routes only block on the adjacent streak, not the cumulative count', async () => {
    seedState({ routeSummary: {
      executionMode: 'local-fix',
      executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      preferredOrder: ['yarn test'],
    } });
    for (let round = 0; round < 4; round += 1) {
      await recordEdit();
      await recordVerification('yarn test', 1);
    }
    expect(readLedger().blocker).toBeNull();
  });

  it('the blocker and its streak survive an intra-request re-key', async () => {
    seedState();
    await recordVerification('yarn test', 1);
    await recordVerification('yarn test', 1);
    expect(readLedger().blocker?.kind).toBe('verification-loop');

    seedState({ requestKey: 'req-vl-rekeyed' });
    await recordEdit();

    const ledger = readLedger();
    expect(ledger.requestKey).toBe('req-vl-rekeyed');
    expect(ledger.blocker?.kind).toBe('verification-loop');
  });

  it('a genuinely new prompt starts with no blocker', async () => {
    seedState();
    await recordVerification('yarn test', 1);
    await recordVerification('yarn test', 1);
    expect(readLedger().blocker?.kind).toBe('verification-loop');

    seedState({
      requestKey: 'req-new',
      routingContext: { lastExplicitUserPromptText: 'a completely different task' },
    });
    await recordEdit();

    expect(readLedger().blocker).toBeNull();
  });
});

// The fd digit of a redirection (`2>&1`) used to leak into the loop fingerprint
// (`…tests/a.test.js 2`), so a masked-exit-0 rerun (`… 2>&1 | tail`) was counted as a
// DEFINITE failure, minted a sticky verification-loop blocker, and a later valid pass of
// the same check — a different spelled command over the same identity — cleared neither
// the counts nor the blocker. Contract under test:
//   * a redirection's IO number is stripped from the loop identity only when it is an
//     actual unquoted IO number (whole trailing word adjacent to the operator); quoted
//     and ordinary numeric arguments keep their digits;
//   * an UNPROVEN verification (masked wrapper exit 0) is neither pass nor definite
//     failure — no counts, no streak, no blocker, no `verificationFailed`, and the
//     verdict kind is `unproven`, never `failed`, and never a satisfying kind;
//   * a valid, newer pass of the SAME check clears its OWN verification-loop blocker on
//     this task's ledger — never unrelated command evidence, never a foreign task;
//   * a definite failure still blocks exactly as before.

describe('verification-loop blocker: fd-digit identity, unproven runs, self-clearing pass', () => {
  const seedState = (overrides = {}) => {
    fs.writeFileSync(
      path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({
        sessionId: 'sess-vl2',
        requestKey: 'req-vl2',
        routingContext: { lastExplicitUserPromptText: 'fix the failing gate end to end' },
        routeSummary: {
          executionMode: 'local-fix',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
          preferredOrder: ['yarn test'],
        },
        ...overrides,
      }),
    );
  };
  const recordVerification = async (command, exitCode) => recordExecutionReceipt({
    projectRoot: realRoot,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: 'sess-vl2',
      tool_input: { command },
      tool_output: { output: 'out', exitCode },
    },
    harness: 'claude-code',
  });
  const readLedger = () => JSON.parse(
    fs.readFileSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-vl2.json'), 'utf8'),
  );
  const lastVerification = () => [...readLedger().receipts].reverse().find((r) => r.kind === 'verification');

  it('a redirect fd digit never pollutes the loop fingerprint, and a valid pass of the same check clears its own blocker', async () => {
    seedState();
    await recordVerification('npx vitest run tests/a.test.js > /tmp/vl-out 2>&1', 1);
    await recordVerification('npx vitest run tests/a.test.js > /tmp/vl-out 2>&1', 1);
    const blocked = readLedger();
    expect(blocked.blocker?.kind).toBe('verification-loop');
    // The IO numbers of `> … 2>&1` are stream plumbing, not command words.
    expect(blocked.blocker?.command).toBe('npx vitest run tests/a.test.js');

    await recordVerification('npx vitest run tests/a.test.js', 0);
    const cleared = readLedger();
    expect(cleared.blocker).toBeNull();
    expect(cleared.failedVerificationStreak).toBeNull();
    expect(cleared.verificationFailureCounts['npx vitest run tests/a.test.js']).toBeUndefined();
  });

  it('an ordinary numeric argument separated by whitespace keeps its digit in the loop identity', async () => {
    seedState();
    await recordVerification('npx vitest run tests/a.test.js --testTimeout 2 > /tmp/vl-out', 1);
    await recordVerification('npx vitest run tests/a.test.js --testTimeout 2 > /tmp/vl-out', 1);
    const ledger = readLedger();
    expect(ledger.blocker?.kind).toBe('verification-loop');
    expect(ledger.blocker?.command).toBe('npx vitest run tests/a.test.js --testTimeout 2');
  });

  it('a quoted numeric argument keeps its digit in the loop identity', async () => {
    seedState();
    await recordVerification('npx vitest run tests/a.test.js -t "2" > /tmp/vl-out', 1);
    await recordVerification('npx vitest run tests/a.test.js -t "2" > /tmp/vl-out', 1);
    const ledger = readLedger();
    expect(ledger.blocker?.kind).toBe('verification-loop');
    expect(ledger.blocker?.command).toBe('npx vitest run tests/a.test.js -t "2"');
  });

  it('an unproven (masked exit 0) verification is neither pass nor failure: no counts, no streak, no blocker', async () => {
    seedState();
    await recordVerification('npx vitest run tests/a.test.js 2>&1 | tail -3', 0);
    await recordVerification('npx vitest run tests/a.test.js 2>&1 | tail -3', 0);
    const ledger = readLedger();
    expect(ledger.blocker).toBeNull();
    expect(ledger.failedVerificationStreak).toBeFalsy();
    // No failure was ever recorded, so no per-command count may exist.
    expect(ledger.verificationFailureCounts || {}).toEqual({});
    expect(ledger.verificationFailed).toBe(false);
    // Still never a pass — fail-closed acceptance is untouched.
    expect(ledger.verificationSucceeded).toBe(false);
    const unproven = lastVerification();
    expect(unproven.success).toBe(false);
    expect(unproven.exitStatusUnproven).toBe(true);
    expect(unproven.verdict.kind).toBe('unproven');
    expect(['test-verified', 'live-verified']).not.toContain(unproven.verdict.kind);
  });

  it('a definite failure still blocks; an unproven rerun of the same check neither clears nor grows the streak', async () => {
    seedState();
    await recordVerification('npx vitest run tests/a.test.js', 1);
    await recordVerification('npx vitest run tests/a.test.js', 1);
    expect(readLedger().blocker?.kind).toBe('verification-loop');

    // Same check through a masked pipe: proves nothing in either direction.
    await recordVerification('npx vitest run tests/a.test.js 2>&1 | tail -3', 0);
    const ledger = readLedger();
    expect(ledger.blocker?.kind).toBe('verification-loop');
    expect(ledger.failedVerificationStreak?.count).toBe(2);
    expect(ledger.verificationFailureCounts['npx vitest run tests/a.test.js']).toBe(2);
  });

  it('unrelated command evidence never clears another check\'s verification-loop blocker', async () => {
    seedState();
    await recordVerification('npx vitest run tests/a.test.js', 1);
    await recordVerification('npx vitest run tests/a.test.js', 1);
    expect(readLedger().blocker?.kind).toBe('verification-loop');

    await recordVerification('yarn lint', 0);
    expect(readLedger().blocker?.kind).toBe('verification-loop');
  });

  it('a different task instance starts a fresh ledger — a foreign task never inherits the blocker', async () => {
    seedState({ taskInstanceId: 'task-a' });
    await recordVerification('npx vitest run tests/a.test.js', 1);
    await recordVerification('npx vitest run tests/a.test.js', 1);
    expect(readLedger().blocker?.kind).toBe('verification-loop');

    seedState({ taskInstanceId: 'task-b' });
    await recordVerification('npx vitest run tests/a.test.js', 0);
    const ledger = readLedger();
    expect(ledger.taskInstanceId).toBe('task-b');
    expect(ledger.blocker).toBeNull();
  });
});

// --- Lock waits must fit inside the hook-chain child budget ------------------------------------
// hook-chain-runner.mjs gives every script a 4s child budget and omp blocks Edit|Write when
// a chain script is killed. A ledger lock wait longer than that budget got the recording
// hook killed mid-chain — the receipt lost AND the edit blocked. Under a contended (but
// fresh, un-reclaimable) lock the ledger must give up quickly and fail open instead.

describe('ledger lock waits stay under the hook child budget', () => {
  it('journals evidence fail-closed inside 4s when the lock is held, then reconciles on the next acquired lock', async () => {
    fs.writeFileSync(path.join(realRoot, '.claude/ukit/skill-router-state.json'),
      JSON.stringify({ ...ROUTE_STATE, sessionId: 'sess-lock', taskInstanceId: 'lock-instance' }));
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-lock.json');
    fs.mkdirSync(path.dirname(ledgerFile), { recursive: true });
    // Simulate a live holder: a fresh lock directory that is far from stale.
    fs.mkdirSync(`${ledgerFile}.lock`, { recursive: true });

    const startedAt = Date.now();
    const result = await recordExecutionReceipt({
      projectRoot: realRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Edit',
        session_id: 'sess-lock',
        tool_input: { file_path: 'src/a.js' },
        tool_output: { output: 'done' },
      },
      harness: 'claude-code',
    });
    const elapsedMs = Date.now() - startedAt;

    // TASK-027: an expired lock wait never mutates the main ledger unlocked — the
    // receipt is journaled instead and the wait stays far inside the hook child budget.
    expect(elapsedMs).toBeLessThan(4000);
    expect(result.journaled).toBe(true);
    expect(result.committed).toBeFalsy();
    expect(fs.existsSync(ledgerFile)).toBe(false);

    // Release; the next acquired lock reconciles the journaled evidence.
    fs.rmSync(`${ledgerFile}.lock`, { recursive: true, force: true });
    const drained = await recordExecutionReceipt({
      projectRoot: realRoot,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        session_id: 'sess-lock',
        tool_input: { command: 'yarn test' },
        tool_output: { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    });
    expect(drained.committed).toBe(true);

    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(ledger.receipts).toHaveLength(2);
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

  it('treats a successful piped verification command (pipefail) as targeted', async () => {
    const routeState = {
      ...ROUTED_VERIFY_STATE,
      sessionId: 'sess-wsc-pipe',
      requestKey: 'req-wsc-pipe',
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
        session_id: 'sess-wsc-pipe',
        tool_input: {
          command: "set -o pipefail && node .claude/ukit/index/route-task.mjs 'verify release' --session-id sess-wsc-pipe && yarn test 2>&1 | tail -6",
        },
        tool_output: { output: 'pass', exitCode: 0 },
      },
      harness: 'claude-code',
    });

    const ledger = JSON.parse(
      fs.readFileSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-wsc-pipe.json'), 'utf8'),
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
    [
      'a pipeline into a shell sink',
      'yarn test 2>&1 | sh',
      ['yarn test'],
    ],
    [
      'a verification command only in a later pipe segment',
      'cat results.txt | yarn test',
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
      copyModuleClosureSync(ledgerScript, path.join(root, 'runtime/execution-ledger.mjs'));
      for (const dep of ['cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs']) fs.copyFileSync(path.join(path.dirname(ledgerScript), dep), path.join(root, 'runtime', dep));
      fs.copyFileSync(
        path.join(repoRoot, 'template_project/.claude/ukit/runtime/token-utils.mjs'),
        path.join(root, 'runtime/token-utils.mjs'),
      );
      fs.copyFileSync(
        path.join(repoRoot, 'template_project/.claude/ukit/runtime/async-lock.mjs'),
        path.join(root, 'runtime/async-lock.mjs'),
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
      copyModuleClosureSync(ledgerScript, path.join(root, 'runtime/execution-ledger.mjs'));
      for (const dep of ['cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs']) fs.copyFileSync(path.join(path.dirname(ledgerScript), dep), path.join(root, 'runtime', dep));
      fs.copyFileSync(
        path.join(repoRoot, 'template_project/.claude/ukit/runtime/token-utils.mjs'),
        path.join(root, 'runtime/token-utils.mjs'),
      );
      fs.copyFileSync(
        path.join(repoRoot, 'template_project/.claude/ukit/runtime/async-lock.mjs'),
        path.join(root, 'runtime/async-lock.mjs'),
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

// --- C15 (TASK-022): close the silent-stop class ----------------------------------------------
// Every `--evaluate-stop` of a routed session must end in exactly one of: block-with-reason
// (bounded), a loud systemMessage release, or silent success (all completion evidence
// satisfied — or a never-routed session, which has nothing to report). The four silent paths
// this pins: the no-else dispatch default, the invisible-blocker return, the empty-evidence
// return, and the malformed-stdin crash. A clean stop must stay silent (no over-blocking).

describe('C15 never-silent evaluated stop', () => {
  const seedLedger = (sessionId, value) => {
    const file = path.join(realRoot, `.ukit/storage/cache/exec-ledger/${sessionId}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value));
  };
  const seedRoute = (value) => fs.writeFileSync(
    path.join(realRoot, '.claude/ukit/skill-router-state.json'),
    JSON.stringify(value),
  );
  const crashOnce = () => spawnSync(
    process.execPath,
    [path.join(linkedRoot, 'runtime/execution-ledger.mjs'), '--evaluate-stop'],
    {
      input: 'not-json{',
      cwd: linkedRoot,
      env: { ...process.env, CLAUDE_PROJECT_DIR: linkedRoot, UKIT_HARNESS: 'claude-code' },
      encoding: 'utf8',
    },
  );

  it('--evaluate-stop with an invisible blocker emits a loud release instead of silence', () => {
    seedRoute({
      sessionId: 'sess-invisible-blocker',
      requestKey: 'req-ib',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    });
    seedLedger('sess-invisible-blocker', {
      requestKey: 'req-ib',
      blocker: { kind: 'permission-denied', detail: 'write denied' },
    });

    const parsed = JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-invisible-blocker',
    }));

    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toContain('write denied');
  });

  it('--evaluate-stop with no completionEvidence on the route ends loud instead of silent', () => {
    seedRoute({
      sessionId: 'sess-no-evidence',
      requestKey: 'req-ne',
      routeSummary: { executionMode: 'local-fix', executionContract: {} },
    });

    const parsed = JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-no-evidence',
    }));

    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toContain('no completion evidence');
    expect(parsed.systemMessage).toMatch(/new message/);
  });

  it('malformed stdin blocks with the crash reason instead of exiting silently', () => {
    const result = crashOnce();

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.decision).toBe('block');
    expect(parsed.reason).toMatch(/Unexpected token|not valid JSON/);
  });

  it('crash counter bounds the crash blocks, then releases loud; a clean evaluate resets it', () => {
    const blocks = [];
    let release = null;
    // Derive the threshold from behavior (crash-loop until the message changes) rather than
    // importing the internal const, so the test cannot silently agree with a wrong value.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const result = crashOnce();
      expect(result.status).toBe(0);
      const parsed = JSON.parse(result.stdout);
      if (parsed.decision === 'block') {
        blocks.push(parsed);
        continue;
      }
      release = parsed;
      break;
    }

    expect(blocks.length).toBeGreaterThan(0);
    expect(release).not.toBeNull();
    expect(release.decision).toBeUndefined();
    expect(release.systemMessage).toMatch(/Unexpected token|not valid JSON/);
    expect(release.systemMessage).toContain('ukit install');

    // A valid evaluate-stop run resets the counter...
    runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-crash-reset',
    });

    // ...so the next crash blocks again instead of releasing immediately.
    const afterReset = JSON.parse(crashOnce().stdout);
    expect(afterReset.decision).toBe('block');
  });

  it('an unwritable crash counter releases loud instead of blocking forever (F-3)', () => {
    // F-3: when the gate-crash counter write fails, the old code emitted an
    // unconditional decision:block — the count was lost, MAX_GATE_CRASHES was
    // unreachable, and every malformed payload bounced the stop forever. The counter
    // exists to break the infinite bounce; losing it must fail OPEN (loud release).
    const counterDir = path.join(realRoot, '.ukit/storage/cache');
    fs.mkdirSync(counterDir, { recursive: true });
    // A regular file where the exec-ledger directory must be: mkdir inside
    // writeJsonAtomic fails ENOTDIR → the counter write cannot land.
    fs.writeFileSync(path.join(counterDir, 'exec-ledger'), 'not a directory');

    const result = crashOnce();

    expect(result.status).toBe(0);
    const parsed = JSON.parse(result.stdout);
    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toBeTruthy();
    expect(parsed.systemMessage).toMatch(/ukit install|completion gate/i);
  });

  it('a clean stop with all evidence stays silent', () => {
    for (const payload of [
      { tool_name: 'Edit', tool_input: { file_path: 'src/a.js' }, tool_output: { output: 'done' } },
      { tool_name: 'Bash', tool_input: { command: 'yarn test' }, tool_output: { output: 'pass', exitCode: 0 } },
    ]) {
      runLedger(linkedRoot, '--record', {
        hook_event_name: 'PostToolUse',
        session_id: 'sess-clean-c15',
        ...payload,
      });
    }

    const stdout = runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'sess-clean-c15',
    });

    expect(stdout.trim()).toBe('');
  });

  it('session_id mismatch releases loud, not silent', () => {
    seedRoute({
      sessionId: 'other-session',
      requestKey: 'req-other',
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence'] },
      },
    });
    seedLedger('mine', {
      requestKey: 'req-mine',
      writeSucceeded: true,
      receipts: [{ ts: 1, kind: 'write', success: true }],
    });

    const parsed = JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
      hook_event_name: 'Stop',
      session_id: 'mine',
    }));

    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toMatch(/route state .* lost/i);
  });
});

// --- TASK-026: vibecode liveness circuit breaker ----------------------------------------------
// Vibecode bypasses MAX_CONTINUATIONS (H18: counts 0..100 all continued), and its only
// previous exit was the verification-loop blocker — an evidence-free Stop loop (no receipts
// at all) blocked FOREVER. The breaker bounds consecutive progress-free continuations with
// the same two-phase release as the ordinary cap: one final notice, then a loud capped stop
// that still names the missing evidence. It never fabricates completion.

describe('vibecode liveness circuit breaker (CLI end to end)', () => {
  const seedVibecodeRoute = (sessionId, requestKey) => fs.writeFileSync(
    path.join(realRoot, '.claude/ukit/skill-router-state.json'),
    JSON.stringify({
      sessionId,
      requestKey,
      routeSummary: {
        autonomyLevel: 'vibecode',
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
    }),
  );

  it('an evidence-free vibecode loop gets the final notice, then a loud capped release', () => {
    seedVibecodeRoute('sess-vibe-breaker', 'req-vibe-breaker');

    const decisions = [];
    for (let attempt = 0; attempt < 24; attempt += 1) {
      decisions.push(JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
        hook_event_name: 'Stop',
        session_id: 'sess-vibe-breaker',
      })));
    }

    // 22 bounded blocks (recovery attempts + the single final notice), all silent to the user.
    expect(decisions.slice(0, 22).every((decision) => decision.decision === 'block')).toBe(true);
    expect(decisions[21].reason).toContain('no new verifiable progress');
    expect(decisions[21].reason).toContain('Tell the user');

    // Then the loud release — user-visible, never a fabricated completion, never silence.
    for (const decision of decisions.slice(22)) {
      expect(decision.decision).toBeUndefined();
      expect(decision.systemMessage).toContain('no new verifiable progress');
      expect(decision.systemMessage).toContain('write-evidence');
    }
  });

  it('genuine write progress between stops keeps the breaker at zero', () => {
    seedVibecodeRoute('sess-vibe-progress', 'req-vibe-progress');
    const ledgerFile = path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-vibe-progress.json');

    for (let round = 0; round < 4; round += 1) {
      runLedger(linkedRoot, '--record', {
        hook_event_name: 'PostToolUse',
        session_id: 'sess-vibe-progress',
        tool_name: 'Edit',
        tool_input: { file_path: `src/progress-${round}.js` },
        tool_output: { output: 'done' },
      });
      const parsed = JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
        hook_event_name: 'Stop',
        session_id: 'sess-vibe-progress',
      }));
      expect(parsed.decision).toBe('block');
    }

    const ledger = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    expect(ledger.continuationCount).toBe(4);
    expect(ledger.noProgressCount).toBe(0);
  });

  // FIX ROUND 1 (critical, end to end): a stuck vibecode loop rewriting >MAX_RECEIPTS
  // distinct targets in rotation used to move the digest on every continuation (the
  // evidence set was recomputed from the recency-bounded receipt window), so the counter
  // stayed at 0 and the breaker NEVER fired. The gate must still release loudly.
  it('a rotating replay loop across more than MAX_RECEIPTS targets still trips the breaker', () => {
    seedVibecodeRoute('sess-vibe-rotate', 'req-vibe-rotate');

    const targets = Array.from({ length: 26 }, (_, i) => `src/rotate-${i}.js`);
    for (const file of targets) {
      runLedger(linkedRoot, '--record', {
        hook_event_name: 'PostToolUse',
        session_id: 'sess-vibe-rotate',
        tool_name: 'Edit',
        tool_input: { file_path: file },
        tool_output: { output: 'done' },
      });
    }

    // 24 stops, each rewriting ONE already-banked target and walking the full rotation —
    // a replay loop with zero new verifiable progress, which must be bounded.
    const decisions = [];
    for (let round = 0; round < 24; round += 1) {
      runLedger(linkedRoot, '--record', {
        hook_event_name: 'PostToolUse',
        session_id: 'sess-vibe-rotate',
        tool_name: 'Edit',
        tool_input: { file_path: targets[round % targets.length] },
        tool_output: { output: 'done' },
      });
      decisions.push(JSON.parse(runLedger(linkedRoot, '--evaluate-stop', {
        hook_event_name: 'Stop',
        session_id: 'sess-vibe-rotate',
      })));
    }

    // The first stop never counts as no-progress, so the counter reaches the cap on the
    // 21st stop: final-notice block, then the loud release — never unbounded, never silent.
    expect(decisions.slice(0, 21).every((decision) => decision.decision === 'block')).toBe(true);
    expect(decisions[21].decision).toBe('block');
    expect(decisions[21].reason).toContain('no new verifiable progress');
    expect(decisions[21].reason).toContain('Tell the user');
    expect(decisions.slice(22).every((decision) => decision.decision === undefined)).toBe(true);
    expect(decisions[22].systemMessage).toContain('no new verifiable progress');
    // Never fabricates completion: the release still names the evidence actually missing
    // (the writes succeeded — the loop is stuck because no verification ever ran).
    expect(decisions[22].systemMessage).toContain('missing evidence: verification-evidence');
    // ...and it STAYS released: a rotation of already-banked targets never re-opens it.
    expect(decisions[23].systemMessage).toContain('no new verifiable progress');
  });
});

// SPEC-typed-verdicts §4: verdict write/read, patch-id currency, check-only rejection,
// and the stale/check-only recovery instructions — additive on top of the boolean path.
describe('typed verdicts + patch-id currency', () => {
  const VERIFY_STATE = {
    requestKey: 'req-verdict',
    source: 'skill-router',
    routeSummary: {
      executionMode: 'local-fix',
      executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      completionState: { missingEvidence: ['write-evidence', 'verification-evidence'] },
    },
  };

  const recordVerification = (projectRoot, command, verdict) => recordExecutionReceipt({
    projectRoot,
    payload: {
      hook_event_name: 'PostToolUse',
      session_id: 'sess-verdict',
      tool_name: 'Bash',
      tool_input: { command },
      tool_response: { exitCode: 0 },
      ...(verdict ? { verdict } : {}),
    },
    toolName: 'Bash',
  });

  it('a verification receipt writes a typed verdict record on the ledger entry', async () => {
    const repo = makeGitRepo();
    try {
      repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      await recordVerification(repo.root, 'yarn test tests/app.test.js');
      const ledger = await readExecutionLedger(repo.root, { session_id: 'sess-verdict' });
      expect(ledger.verdict).toBeTruthy();
      expect(ledger.verdict.kind).toBe('test-verified');
      expect(ledger.verdict.headSha).toBe(repo.head());
      expect(ledger.verdict.verifier).toBe('self');
      expect(ledger.verdict.evidence).toContain('yarn test');
      expect(ledger.verdict.ts).toBeTruthy();
      // The receipt carries the verdict too (journaled replays need no git).
      expect(ledger.receipts.at(-1).verdict.kind).toBe('test-verified');
    } finally {
      repo.cleanup();
    }
  });

  it('a lint-only command mints a check-only verdict', async () => {
    const repo = makeGitRepo();
    try {
      repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      await recordVerification(repo.root, 'yarn lint');
      const ledger = await readExecutionLedger(repo.root, { session_id: 'sess-verdict' });
      expect(ledger.verdict.kind).toBe('check-only');
    } finally {
      repo.cleanup();
    }
  });

  it('verdictCurrent: current at the recorded SHA, stale after a content change', () => {
    const repo = makeGitRepo();
    try {
      const base = repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      const verdictSha = repo.commitFile('src/app.js', 'export const a = 2;\n', 'work');
      const verdict = {
        kind: 'test-verified',
        headSha: verdictSha,
        baseSha: base,
        patchId: repo.patchIdOf(base, verdictSha),
      };
      expect(verdictCurrent(verdict, { cwd: repo.root })).toMatchObject({ status: 'current', current: true });

      repo.commitFile('src/app.js', 'export const a = 3;\n', 'content change');
      expect(verdictCurrent(verdict, { cwd: repo.root })).toMatchObject({ status: 'stale', current: false });
    } finally {
      repo.cleanup();
    }
  });

  it('verdictCurrent: current after a pure rebase (same patch-id, new SHA)', () => {
    const repo = makeGitRepo();
    try {
      const base = repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      const verdictSha = repo.commitFile('src/app.js', 'export const a = 2;\n', 'work');
      const verdict = {
        kind: 'test-verified',
        headSha: verdictSha,
        baseSha: base,
        patchId: repo.patchIdOf(base, verdictSha),
      };
      // Amend the commit — new SHA, identical tree diff → same patch-id.
      repo.git(['commit', '-q', '--amend', '-m', 'work (reworded)', '--no-edit']);
      expect(repo.head()).not.toBe(verdictSha);
      expect(verdictCurrent(verdict, { cwd: repo.root })).toMatchObject({ status: 'current', current: true });
    } finally {
      repo.cleanup();
    }
  });

  it('verdictCurrent: stale-but-recoverable after a tests/docs-only diff', () => {
    const repo = makeGitRepo();
    try {
      const base = repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      const verdictSha = repo.commitFile('src/app.js', 'export const a = 2;\n', 'work');
      const verdict = {
        kind: 'test-verified',
        headSha: verdictSha,
        baseSha: base,
        patchId: repo.patchIdOf(base, verdictSha),
      };
      repo.commitFile('tests/app.test.js', 'test("a", () => {});\n', 'add test');
      repo.commitFile('docs/NOTE.md', '# note\n', 'add doc');
      expect(verdictCurrent(verdict, { cwd: repo.root }))
        .toMatchObject({ status: 'stale-recoverable', current: false });
    } finally {
      repo.cleanup();
    }
  });

  it('verdictCurrent is null-safe: no verdict, no git, no sha data', () => {
    expect(verdictCurrent(null, { cwd: realRoot })).toMatchObject({ current: false });
    // realRoot is not a git repo → untracked, never invents staleness.
    expect(verdictCurrent({ kind: 'test-verified', headSha: 'abc' }, { cwd: realRoot }))
      .toMatchObject({ status: 'untracked', current: true });
    expect(verdictCurrent({ kind: 'test-verified' }, { cwd: realRoot }))
      .toMatchObject({ status: 'untracked', current: true });
  });

  it('a current test-verified verdict satisfies verification-evidence', () => {
    const repo = makeGitRepo();
    try {
      repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      const ledger = {
        requestKey: 'req-verdict',
        writeSucceeded: true,
        verificationSucceeded: true,
        verdict: { kind: 'test-verified', headSha: repo.head(), ts: new Date().toISOString() },
      };
      const result = evaluateCompletion({ state: VERIFY_STATE, ledger, cwd: repo.root });
      expect(result.missingEvidence).toEqual([]);
      expect(result.complete).toBe(true);
    } finally {
      repo.cleanup();
    }
  });

  it('a stale verdict blocks with the stale-specific recovery instruction', () => {
    const repo = makeGitRepo();
    try {
      const verdictSha = repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      repo.commitFile('src/app.js', 'export const a = 2;\n', 'content change');
      const ledger = {
        requestKey: 'req-verdict',
        writeSucceeded: true,
        verificationSucceeded: true,
        verdict: { kind: 'test-verified', headSha: verdictSha, ts: new Date().toISOString() },
      };
      const result = evaluateCompletion({ state: VERIFY_STATE, ledger, cwd: repo.root });
      expect(result.continue).toBe(true);
      expect(result.missingEvidence).toContain('verification-evidence');
      expect(result.reason).toContain('Verification verdict is stale');
      expect(result.reason).toContain('Re-run the routed verification at current head');
      expect(result.reason).not.toContain('Run the routed targeted verification now');
    } finally {
      repo.cleanup();
    }
  });

  it('#7/#13: a current check-only verdict satisfies verification-evidence when the project declares no test command', () => {
    const repo = makeGitRepo();
    try {
      repo.commitFile('package.json', JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1', build: 'tsc' } }), 'init');
      repo.commitFile('src/app.js', 'export const a = 1;\n', 'src');
      const ledger = {
        requestKey: 'req-verdict',
        writeSucceeded: true,
        verificationSucceeded: true,
        verdict: { kind: 'check-only', headSha: repo.head(), ts: new Date().toISOString() },
      };
      const result = evaluateCompletion({ state: VERIFY_STATE, ledger, cwd: repo.root });
      expect(result.missingEvidence).toEqual([]);
      expect(result.complete).toBe(true);
    } finally {
      repo.cleanup();
    }
  });

  it.each([
    ['package.json test script', 'package.json', JSON.stringify({ scripts: { 'test:unit': 'vitest run' } })],
    ['pytest config', 'pyproject.toml', '[tool.pytest.ini_options]\n'],
    ['tests/ directory', 'tests/a.test.js', 'test("a", () => {});\n'],
    ['go module', 'go.mod', 'module x\n'],
  ])('#7/#13: a declared test surface (%s) keeps check-only non-satisfying', (_label, file, content) => {
    const repo = makeGitRepo();
    try {
      repo.commitFile(file, content, 'surface');
      const ledger = {
        requestKey: 'req-verdict',
        writeSucceeded: true,
        verificationSucceeded: true,
        verdict: { kind: 'check-only', headSha: repo.head(), ts: new Date().toISOString() },
      };
      const result = evaluateCompletion({ state: VERIFY_STATE, ledger, cwd: repo.root });
      expect(result.missingEvidence).toContain('verification-evidence');
    } finally {
      repo.cleanup();
    }
  });

  it('a check-only verdict cannot satisfy verification-evidence and names the missing surface', () => {
    const repo = makeGitRepo();
    try {
      repo.commitFile('package.json', JSON.stringify({ scripts: { test: 'vitest run' } }), 'manifest');
      repo.commitFile('src/app.js', 'export const a = 1;\n', 'init');
      const ledger = {
        requestKey: 'req-verdict',
        writeSucceeded: true,
        verificationSucceeded: true, // the lint run passed — still not enough
        verdict: { kind: 'check-only', headSha: repo.head(), ts: new Date().toISOString() },
      };
      const result = evaluateCompletion({ state: VERIFY_STATE, ledger, cwd: repo.root });
      expect(result.continue).toBe(true);
      expect(result.missingEvidence).toContain('verification-evidence');
      expect(result.reason).toContain('check-only does not satisfy this lane');
      expect(result.reason).toContain('verify on the real surface');
    } finally {
      repo.cleanup();
    }
  });

  it('no verdict record keeps the legacy boolean path unchanged', () => {
    const ledger = {
      requestKey: 'req-verdict',
      writeSucceeded: true,
      verificationSucceeded: true,
    };
    const result = evaluateCompletion({ state: VERIFY_STATE, ledger });
    expect(result.missingEvidence).toEqual([]);
    expect(result.complete).toBe(true);
  });
});

describe('appendDecision (v3 decision log)', () => {
  let tmp;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-decisions-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  it('writes header once and appends sanitized rows', async () => {
    const { appendDecision } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const r1 = await appendDecision(tmp, { phase: 'route', decision: 'chose shared-edit', why: 'mirror flagged', evidence: 'src/x.js:88', result: 'correct', now: Date.parse('2026-09-23T02:00:00Z') });
    expect(r1.appended).toBe(true);
    const r2 = await appendDecision(tmp, { phase: 'fix', decision: 'second\trow\nwith\rbreaks', now: Date.parse('2026-09-23T02:01:00Z') });
    expect(r2.appended).toBe(true);
    const lines = fs.readFileSync(r1.path, 'utf8').split('\n').filter(Boolean);
    expect(lines[0]).toBe('ts\tphase\tdecision\twhy\tevidence\tresult');
    expect(lines).toHaveLength(3);
    expect(lines[2]).not.toMatch(/\t.*\t.*\t.*\t.*\t.*\t/); // still 6 cols
    expect(lines[2].split('\t')).toHaveLength(6);
  });

  it('formula-guards cells starting with = + - @', async () => {
    const { appendDecision } = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const r = await appendDecision(tmp, { phase: 'p', decision: '=cmd|"/c calc"!A1', evidence: '-file.js', result: '@mention', why: '+plus' });
    const row = fs.readFileSync(r.path, 'utf8').split('\n')[1];
    const cells = row.split('\t');
    expect(cells[2]).toBe("'=cmd|\"/c calc\"!A1");
    expect(cells[3]).toBe("'+plus");
    expect(cells[4]).toBe("'-file.js");
    expect(cells[5]).toBe("'@mention");
  });

  it('rejects empty decision and exposes no update/delete API', async () => {
    const mod = await import('../../template_project/.claude/ukit/runtime/execution-ledger.mjs');
    const r = await mod.appendDecision(tmp, { phase: 'p' });
    expect(r.appended).toBe(false);
    expect(fs.existsSync(path.join(tmp, '.ukit', 'storage', 'decisions.tsv'))).toBe(false);
    expect(mod.updateDecision).toBeUndefined();
    expect(mod.deleteDecision).toBeUndefined();
  });
});
