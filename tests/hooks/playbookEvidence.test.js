import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';
import {
  buildPlaybookTrace,
  formatPlaybookTrace,
  playbookTraceMissingSteps,
  playbookStatus,
  evaluateCompletion,
  recordExecutionReceipt,
  readExecutionLedger,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Playbook execution trace: playbook progress must be OBSERVABLE from the
// receipt stream the hooks already record — no LLM call, no new store. The
// trace is bounded and deterministic; the only hard gate stays the existing
// bug-fix floor (everything else is advisory at Stop).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');
const lockScript = path.join(repoRoot, 'template_project/.claude/ukit/runtime/async-lock.mjs');

const srcReceipt = (over = {}) => ({
  ts: 1000,
  kind: 'source',
  success: true,
  toolName: 'Read',
  file: 'src/a.js',
  ...over,
});

describe('buildPlaybookTrace derives steps from a receipt sequence (no LLM)', () => {
  it('read playbook -> grep -> failing test -> write -> passing test completes every bug-fix step', () => {
    const ledger = {
      startedAt: 900,
      playbookId: 'bug-fix',
      playbookReason: 'fix-loop-escalation',
      taskType: 'non-trivial',
      receipts: [
        srcReceipt({ toolName: 'Read', file: 'playbooks/bug-fix.md', ts: 1 }),
        srcReceipt({ toolName: 'Grep', file: 'src/pay.ts', ts: 2 }),
        srcReceipt({ kind: 'verification', toolName: 'Bash', success: false, command: 'yarn test pay', ts: 3 }),
        srcReceipt({ kind: 'write', toolName: 'Edit', file: 'src/pay.ts', ts: 4 }),
        srcReceipt({ kind: 'verification', toolName: 'Bash', success: true, command: 'yarn test pay', ts: 5 }),
      ],
    };

    const trace = buildPlaybookTrace(ledger, 'bug-fix');
    expect(trace.playbookId).toBe('bug-fix');
    expect(trace.loaded).toBe(true); // the playbook Read is observed
    expect(trace.reason).toBe('fix-loop-escalation');
    expect(trace.selectedAt).toBe(900);
    expect(trace.requiredSteps).toEqual(['reproduce', 'locate', 'fix', 'verify']);
    expect(trace.stepsDone.map((step) => step.id)).toEqual(['reproduce', 'locate', 'fix', 'verify']);
    expect(trace.stepsDone.find((step) => step.id === 'reproduce').evidence).toBe('yarn test pay');
    expect(trace.stepsDone.find((step) => step.id === 'locate').evidence).toBe('src/pay.ts');
    expect(trace.stepsDone.find((step) => step.id === 'fix').evidence).toBe('src/pay.ts');
    expect(trace.verification).toBe('passed');
    expect(trace.outputs).toEqual(['src/pay.ts']);
    expect(trace.stepsSkipped).toEqual([]);
    expect(playbookTraceMissingSteps(trace)).toEqual([]);
    expect(formatPlaybookTrace(trace)).toBe('playbook bug-fix: 4/4 steps');
  });

  it('the playbook Read loads the trace but never satisfies locate/analog-search', () => {
    const trace = buildPlaybookTrace({
      startedAt: 1,
      playbookId: 'feature-implementation',
      taskType: 'non-trivial',
      receipts: [
        srcReceipt({ toolName: 'Read', file: 'playbooks/feature-implementation.md', ts: 1 }),
        srcReceipt({ kind: 'write', toolName: 'Edit', file: 'src/c.ts', ts: 2 }),
      ],
    }, 'feature-implementation');

    expect(trace.loaded).toBe(true);
    expect(playbookTraceMissingSteps(trace)).toEqual(['analog-search', 'verify']);
  });

  it('a passing verification before the first write is not the verify step', () => {
    const trace = buildPlaybookTrace({
      startedAt: 1,
      playbookId: 'feature-implementation',
      taskType: 'non-trivial',
      receipts: [
        srcReceipt({ kind: 'verification', toolName: 'Bash', success: true, command: 'vitest run', ts: 1 }),
        srcReceipt({ kind: 'write', toolName: 'Edit', file: 'src/c.ts', ts: 2 }),
      ],
    }, 'feature-implementation');

    expect(trace.stepsDone.map((step) => step.id)).toEqual(['implement']);
    expect(trace.verification).toBe('pending');
  });
});

describe('skipped steps carry a justification on proportionate routes', () => {
  const baseLedger = {
    startedAt: 900,
    playbookId: 'feature-implementation',
    receipts: [
      srcReceipt({ kind: 'write', toolName: 'Edit', file: 'src/b.ts', ts: 1 }),
      srcReceipt({ kind: 'verification', toolName: 'Bash', success: true, command: 'vitest run', ts: 2 }),
    ],
  };

  it('simple taskType marks the non-essential step skipped with the proportionate justification', () => {
    const trace = buildPlaybookTrace({ ...baseLedger, taskType: 'simple' }, 'feature-implementation');

    expect(trace.stepsSkipped).toEqual([
      { id: 'analog-search', justification: 'proportionate: simple task' },
    ]);
    expect(trace.stepsDone.map((step) => step.id)).toEqual(['implement', 'verify']);
    expect(playbookTraceMissingSteps(trace)).toEqual([]);
    expect(formatPlaybookTrace(trace)).toBe('playbook feature-implementation: 2/3 steps');
  });

  it('trivial taskType skips the same way; non-trivial keeps the step required', () => {
    const trivial = buildPlaybookTrace({ ...baseLedger, taskType: 'trivial' }, 'feature-implementation');
    expect(trivial.stepsSkipped.map((step) => step.id)).toEqual(['analog-search']);
    expect(playbookTraceMissingSteps(trivial)).toEqual([]);

    const strict = buildPlaybookTrace({ ...baseLedger, taskType: 'non-trivial' }, 'feature-implementation');
    expect(strict.stepsSkipped).toEqual([]);
    expect(playbookTraceMissingSteps(strict)).toEqual(['analog-search']);
  });
});

describe('missing steps are reported by the summary line', () => {
  it('a missing verify step shows in the formatted trace', () => {
    const trace = buildPlaybookTrace({
      startedAt: 1,
      playbookId: 'feature-implementation',
      taskType: 'non-trivial',
      receipts: [
        srcReceipt({ toolName: 'Grep', file: 'src/analog.ts', ts: 1 }),
        srcReceipt({ kind: 'write', toolName: 'Edit', file: 'src/c.ts', ts: 2 }),
      ],
    }, 'feature-implementation');

    expect(playbookTraceMissingSteps(trace)).toEqual(['verify']);
    expect(trace.verification).toBe('pending');
    expect(formatPlaybookTrace(trace)).toBe('playbook feature-implementation: 2/3 steps, missing: verify');
  });

  it('an unknown playbook keeps bookkeeping but invents no requirements', () => {
    const trace = buildPlaybookTrace({
      startedAt: 1,
      playbookId: 'investigation',
      receipts: [srcReceipt({ ts: 1 })],
    }, 'investigation');

    expect(trace.requiredSteps).toEqual([]);
    expect(trace.stepsDone).toEqual([]);
    expect(trace.verification).toBe('n/a');
    expect(formatPlaybookTrace(trace)).toBe('playbook investigation: 0/0 steps');
  });
});

describe('greeting / no-playbook routes have no requirements', () => {
  it('the null-playbook trace is the not-applicable shape', () => {
    expect(buildPlaybookTrace({}, null)).toEqual({
      playbookId: null,
      reason: 'not-applicable',
      selectedAt: null,
      requiredSteps: [],
      stepsDone: [],
      stepsSkipped: [],
      outputs: [],
      verification: 'n/a',
      loaded: false,
    });
    expect(formatPlaybookTrace(buildPlaybookTrace({}, null))).toBeNull();
  });

  it('an informational stop completes with no advisory', () => {
    const result = evaluateCompletion({
      state: { routeSummary: { executionMode: 'informational' } },
      ledger: { writeAttempted: true },
    });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.playbookAdvisory).toBeUndefined();
  });
});

describe('trace arrays are bounded', () => {
  it('outputs cap at 8 written targets regardless of receipt count', () => {
    const receipts = Array.from({ length: 12 }, (_, index) => srcReceipt({
      kind: 'write',
      toolName: 'Edit',
      file: `src/file-${index}.ts`,
      ts: index + 1,
    }));
    const trace = buildPlaybookTrace({
      startedAt: 1,
      playbookId: 'migration',
      taskType: 'non-trivial',
      receipts,
    }, 'migration');

    expect(trace.outputs).toHaveLength(8);
    expect(trace.outputs[0]).toBe('src/file-0.ts');
    expect(trace.outputs[7]).toBe('src/file-7.ts');
  });

  it('step evidence strings are truncated to the bounded length', () => {
    const longCommand = `vitest run ${'x'.repeat(300)}`;
    const trace = buildPlaybookTrace({
      startedAt: 1,
      playbookId: 'bug-fix',
      taskType: 'non-trivial',
      receipts: [srcReceipt({
        kind: 'verification',
        toolName: 'Bash',
        success: false,
        command: longCommand,
        ts: 1,
      })],
    }, 'bug-fix');

    const reproduce = trace.stepsDone.find((step) => step.id === 'reproduce');
    expect(reproduce.evidence).toHaveLength(200);
    expect(trace.verification).toBe('failed');
  });
});

// --- live ledger: receipts recorded through the real hook path ----------------

describe('playbook trace on the real (locked) ledger', () => {
  const FEATURE_ROUTE = {
    requestKey: 'req-1',
    routingContext: { lastExplicitUserPromptText: 'implement the export button' },
    routeSummary: {
      executionMode: 'local-build',
      taskType: 'non-trivial',
      playbookId: 'feature-implementation',
      playbookReason: 'task-type-match',
      executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
    },
  };
  const stateFor = (sessionId) => ({ ...FEATURE_ROUTE, sessionId });

  let root;

  const seedRouteState = (sessionId) => {
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(stateFor(sessionId)),
    );
  };
  const record = (sessionId, toolName, toolInput, toolOutput = { output: 'done' }) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: toolName,
      session_id: sessionId,
      tool_input: toolInput,
      tool_output: toolOutput,
    },
    harness: 'claude-code',
  });
  const recordEdit = (sessionId, file) => record(sessionId, 'Edit', { file_path: file });
  const recordRead = (sessionId, file) => record(sessionId, 'Read', { file_path: file });
  const recordTest = (sessionId, command, exitCode = 0) => record(sessionId, 'Bash', { command }, { output: exitCode === 0 ? 'pass' : 'fail', exitCode });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-playbook-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('receipts persist playbookId, the route reason, taskType and the derived trace', async () => {
    seedRouteState('sess-live');
    await recordRead('sess-live', path.join(root, 'playbooks', 'feature-implementation.md'));
    await recordEdit('sess-live', 'src/export.tsx');
    await recordTest('sess-live', 'yarn vitest run src/export', 0);

    const ledger = await readExecutionLedger(root, { session_id: 'sess-live' });
    expect(ledger.playbookId).toBe('feature-implementation');
    expect(ledger.playbookReason).toBe('task-type-match');
    expect(ledger.taskType).toBe('non-trivial');
    expect(ledger.playbookTrace.loaded).toBe(true);
    expect(ledger.playbookTrace.stepsDone.map((step) => step.id)).toEqual(['implement', 'verify']);
    expect(ledger.playbookTrace.outputs).toEqual(['src/export.tsx']);
    expect(ledger.playbookTrace.verification).toBe('passed');

    const status = await playbookStatus(root, { session_id: 'sess-live' });
    expect(status.playbookId).toBe('feature-implementation');
    expect(status.playbookReason).toBe('task-type-match');
    expect(status.summary).toBe('playbook feature-implementation: 2/3 steps, missing: analog-search');
  });

  it('another session’s receipts never satisfy this session’s steps', async () => {
    seedRouteState('sess-a');
    await recordEdit('sess-a', 'src/a.ts');
    await recordTest('sess-a', 'yarn vitest run src/a', 0);

    seedRouteState('sess-b');
    await recordEdit('sess-b', 'src/b.ts');
    await recordTest('sess-b', 'yarn vitest run src/b', 0);

    const ledgerA = await readExecutionLedger(root, { session_id: 'sess-a' });
    expect(ledgerA.playbookTrace.outputs).toEqual(['src/a.ts']);
    expect(
      ledgerA.playbookTrace.stepsDone.find((step) => step.id === 'verify').evidence,
    ).toBe('yarn vitest run src/a');

    // A stop on session A: contract satisfied (complete release) but the trace
    // advisory still lists the playbook steps neither session B nor A covered.
    const result = evaluateCompletion({ state: stateFor('sess-a'), ledger: ledgerA, cwd: root });
    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
    expect(result.missingEvidence).toEqual([]);
    expect(result.playbookAdvisory).toBe(
      'UKit playbook note: playbook feature-implementation: 2/3 steps, missing: analog-search (advisory).',
    );
  });

  it('steps already derived stay done after the 24-receipt window evicts their receipts (no false analog-search/verify note)', async () => {
    seedRouteState('sess-evict');
    await recordRead('sess-evict', 'src/analog.ts');
    await recordEdit('sess-evict', 'src/a.ts');
    await recordTest('sess-evict', 'yarn vitest run src/a', 0);
    for (let i = 0; i < 30; i += 1) await recordRead('sess-evict', `src/more-${i}.ts`);

    const ledger = await readExecutionLedger(root, { session_id: 'sess-evict' });
    expect(ledger.receipts.some((r) => r.kind === 'write')).toBe(false);
    expect(ledger.playbookTrace.stepsDone.map((step) => step.id).sort()).toEqual(['analog-search', 'implement', 'verify']);
    expect(ledger.playbookTrace.verification).toBe('passed');
  });

  it('a trace with every step done releases with no advisory', async () => {
    seedRouteState('sess-full');
    await recordRead('sess-full', 'src/analog.ts');
    await recordEdit('sess-full', 'src/a.ts');
    await recordTest('sess-full', 'yarn vitest run src/a', 0);

    const ledger = await readExecutionLedger(root, { session_id: 'sess-full' });
    const result = evaluateCompletion({ state: stateFor('sess-full'), ledger, cwd: root });

    expect(result.complete).toBe(true);
    expect(result.playbookAdvisory).toBeUndefined();
  });

  it('the bug-fix hard gate is unchanged and gets no advisory', () => {
    const state = {
      requestKey: 'req-bug',
      routingContext: { lastExplicitUserPromptText: 'fix the pay bug' },
      routeSummary: {
        executionMode: 'local-fix',
        playbookId: 'bug-fix',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
    };
    const ledger = {
      requestKey: 'req-bug',
      playbookId: 'bug-fix',
      writeAttempted: true,
      writeSucceeded: true,
      verificationAttempted: true,
      verificationSucceeded: true,
      receipts: [
        srcReceipt({ kind: 'write', toolName: 'Edit', file: 'src/pay.ts', ts: 1 }),
        srcReceipt({ kind: 'verification', toolName: 'Bash', success: true, command: 'yarn test', ts: 2 }),
      ],
    };

    const result = evaluateCompletion({ state, ledger });

    // The floor still blocks green-without-repro (hard gate), never the advisory.
    expect(result.continue).toBe(true);
    expect(result.outcome).toBe('blocked');
    expect(result.missingEvidence).toEqual(['repro-before', 'repro-after', 'root-cause']);
    expect(result.playbookAdvisory).toBeUndefined();
  });

  it('a READ_ONLY contract never demands the bug-fix repro/root-cause floor', () => {
    const state = {
      requestKey: 'req-ro',
      routingContext: { lastExplicitUserPromptText: 'relay the layout answer' },
      routeSummary: {
        executionMode: 'informational',
        playbookId: 'bug-fix',
        executionContract: { taskKind: 'READ_ONLY', completionEvidence: ['verification-evidence'] },
      },
    };
    const ledger = { requestKey: 'req-ro', playbookId: 'bug-fix', receipts: [] };
    const result = evaluateCompletion({ state, ledger });
    expect(result.missingEvidence || []).not.toContain('repro-before');
    expect(result.missingEvidence || []).not.toContain('root-cause');
  });

  it('the advisory rides the notify release without changing its decision', () => {
    const state = {
      requestKey: 'req-review',
      routingContext: { lastExplicitUserPromptText: 'review the export button' },
      routeSummary: {
        executionMode: 'review',
        playbookId: 'feature-implementation',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
    };
    const ledger = {
      requestKey: 'req-review',
      playbookId: 'feature-implementation',
      writeAttempted: true,
      writeSucceeded: true,
      receipts: [srcReceipt({ kind: 'write', toolName: 'Edit', file: 'src/a.ts', ts: 1 })],
    };

    const result = evaluateCompletion({ state, ledger });

    expect(result.continue).toBe(false);
    expect(result.notify).toBe(true);
    expect(result.missingEvidence).toEqual(['verification-evidence']);
    expect(result.playbookAdvisory).toBe(
      'UKit playbook note: playbook feature-implementation: 1/3 steps, missing: analog-search, verify (advisory).',
    );
  });
});

// --- CLI: --playbook-status reporting path and the one-line stop advisory -----

describe('playbook trace CLI reporting', () => {
  let root;

  const runLedger = (flag, payload) => execFileSync(
    process.execPath,
    [path.join(root, 'runtime', 'execution-ledger.mjs'), flag],
    {
      input: JSON.stringify(payload),
      cwd: root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HARNESS: 'claude-code' },
      encoding: 'utf8',
    },
  );
  const recordViaCli = (payload) => runLedger('--record', payload);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-playbook-cli-'));
    fs.mkdirSync(path.join(root, 'runtime'), { recursive: true });
    copyModuleClosureSync(ledgerScript, path.join(root, 'runtime', 'execution-ledger.mjs'));
    for (const dep of ['cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs']) fs.copyFileSync(path.join(path.dirname(ledgerScript), dep), path.join(root, 'runtime', dep));
    fs.copyFileSync(lockScript, path.join(root, 'runtime', 'async-lock.mjs'));
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        requestKey: 'req-cli',
        sessionId: 'sess-cli',
        routingContext: { lastExplicitUserPromptText: 'implement the export button' },
        routeSummary: {
          executionMode: 'local-build',
          taskType: 'non-trivial',
          playbookId: 'feature-implementation',
          playbookReason: 'task-type-match',
          executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
        },
      }),
    );
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('--playbook-status reports the routed playbook trace and summary', () => {
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      session_id: 'sess-cli',
      tool_input: { file_path: path.join(root, 'playbooks', 'feature-implementation.md') },
      tool_output: { output: 'read' },
    });
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: 'sess-cli',
      tool_input: { file_path: 'src/export.tsx' },
      tool_output: { output: 'done' },
    });
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: 'sess-cli',
      tool_input: { command: 'yarn vitest run src/export' },
      tool_output: { output: 'pass', exitCode: 0 },
    });

    const status = JSON.parse(runLedger('--playbook-status', { session_id: 'sess-cli' }));
    expect(status.playbookId).toBe('feature-implementation');
    expect(status.playbookReason).toBe('task-type-match');
    expect(status.trace.loaded).toBe(true);
    expect(status.trace.outputs).toEqual(['src/export.tsx']);
    expect(status.summary).toBe('playbook feature-implementation: 2/3 steps, missing: analog-search');
  });

  it('--evaluate-stop emits the missing-steps advisory as one systemMessage line, never a block', () => {
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: 'sess-cli',
      tool_input: { file_path: 'src/export.tsx' },
      tool_output: { output: 'done' },
    });
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: 'sess-cli',
      tool_input: { command: 'yarn vitest run src/export' },
      tool_output: { output: 'pass', exitCode: 0 },
    });

    const stdout = runLedger('--evaluate-stop', { session_id: 'sess-cli' });
    const lines = stdout.split('\n').filter((line) => line.trim());
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.decision).toBeUndefined();
    expect(parsed.systemMessage).toBe(
      'UKit playbook note: playbook feature-implementation: 2/3 steps, missing: analog-search (advisory).',
    );
  });

  it('--evaluate-stop emits the playbook note at most once per task', () => {
    recordViaCli({ hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: 'sess-cli', tool_input: { file_path: 'src/export.tsx' }, tool_output: { output: 'done' } });
    recordViaCli({ hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: 'sess-cli', tool_input: { command: 'yarn vitest run src/export' }, tool_output: { output: 'pass', exitCode: 0 } });
    const first = runLedger('--evaluate-stop', { session_id: 'sess-cli' });
    expect(first).toContain('UKit playbook note');
    const second = runLedger('--evaluate-stop', { session_id: 'sess-cli' });
    expect(second).not.toContain('UKit playbook note');
  });

  it('a trace with every step done keeps the silent-success stop', () => {
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      session_id: 'sess-cli',
      tool_input: { file_path: 'src/analog.ts' },
      tool_output: { output: 'read' },
    });
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: 'sess-cli',
      tool_input: { file_path: 'src/export.tsx' },
      tool_output: { output: 'done' },
    });
    recordViaCli({
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: 'sess-cli',
      tool_input: { command: 'yarn vitest run src/export' },
      tool_output: { output: 'pass', exitCode: 0 },
    });

    const stdout = runLedger('--evaluate-stop', { session_id: 'sess-cli' });
    expect(stdout.trim()).toBe('');
  });
});
