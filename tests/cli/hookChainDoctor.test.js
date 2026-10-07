import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { inspectHookChainHealth } from '../../src/core/hookChainDoctor.js';
import { runDoctor } from '../../src/cli/commands/doctor.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-hookchain-doctor-'));
  process.exitCode = undefined;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  process.exitCode = undefined;
});

async function writeTelemetryRows(rows, { session = 'sess-1' } = {}) {
  const dir = path.join(tmpDir, '.ukit', 'storage', 'cache', 'hook-latency');
  await fs.mkdir(dir, { recursive: true });
  const body = rows.map((row) => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n');
  await fs.writeFile(path.join(dir, `${session}.jsonl`), `${body}\n`);
  return dir;
}

// A `scripts[]` entry in the shape the runner emits (SPEC §7). `failClosed` is
// the additive flag TASK-001 added to the runner's rows; the doctor reads that
// flag and never re-derives the gate list.
function scriptEntry(overrides = {}) {
  return {
    scriptName: 'advisory.sh',
    code: 0,
    killed: false,
    failureKind: 'ok',
    elapsedMs: 5,
    failClosed: false,
    ...overrides,
  };
}
function chainRow(overrides = {}) {
  return {
    v: 1,
    ts: Date.now(),
    hook: 'hook-chain-runner',
    outcome: 'ok',
    budgetExhausted: false,
    scripts: [],
    ...overrides,
  };
}

describe('inspectHookChainHealth', () => {
  it('passes and reports counts when recent telemetry has only outcome:"ok" chain rows', async () => {
    await writeTelemetryRows([chainRow(), chainRow(), chainRow()]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(true);
    expect(result.severity).toBe('info');
    expect(result.counts.rowsScanned).toBe(3);
    expect(result.counts.ok).toBe(3);
  });

  it('passes (no warning) when the telemetry dir does not exist or is empty', async () => {
    const missing = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(missing.passed).toBe(true);
    expect(missing.detail).toMatch(/no telemetry/i);

    await writeTelemetryRows([], { session: 'empty' });
    const empty = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(empty.passed).toBe(true);
    expect(empty.detail).toMatch(/no telemetry/i);
  });

  it('warns when rows show timeout/budget-exhausted/output-overflow outcomes', async () => {
    await writeTelemetryRows([
      chainRow({ outcome: 'timeout' }),
      chainRow({ outcome: 'timeout' }),
      chainRow({ outcome: 'budget-exhausted' }),
      chainRow({ outcome: 'output-overflow' }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.detail).toMatch(/timeout/);
    expect(result.detail).toMatch(/budget-exhausted/);
    expect(result.detail).toMatch(/output-overflow/);
    expect(result.counts.timeout).toBe(2);
    expect(result.counts['budget-exhausted']).toBe(1);
    expect(result.remedy).toMatch(/hook-latency/);
  });

  it('skips malformed jsonl lines instead of failing', async () => {
    await writeTelemetryRows([
      chainRow({ outcome: 'timeout' }),
      'not-json{{{',
      '{"hook":"hook-chain-runner"',
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.counts.rowsScanned).toBe(2);
    expect(result.counts.timeout).toBe(1);
  });
});

// O6 (SPEC §FR-012) — the pre-change detail/remedy, quoted verbatim so the
// "unchanged wording" cases can prove nothing else moved.
const PRE_CHANGE_DETAIL = '2 chain row(s) scanned — fail-closed outcomes: timeout=1';
const PRE_CHANGE_REMEDY = 'Inspect recent rows in .ukit/storage/cache/hook-latency/ for the failing scriptName/failureKind and fix or widen the gate budget.';

describe('inspectHookChainHealth — fail-closed gate escalation (O6)', () => {
  it('escalates when a failure outcome lands on a scripts[] entry flagged failClosed', async () => {
    await writeTelemetryRows([
      chainRow({
        outcome: 'timeout',
        scripts: [scriptEntry({
          scriptName: 'protect-files.sh',
          code: 1,
          killed: true,
          failureKind: 'timeout',
          failClosed: true,
        })],
      }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    // Advisory posture is what keeps doctor's exit code unchanged.
    expect(result.remediationClass).toBe('advisory');
    // The escalation is additive: the base counts stay, and the gate is named
    // on top in both the detail the doctor prints and the remedy it asks for.
    expect(result.detail).toMatch(/protect-files\.sh/);
    expect(result.remedy).toMatch(/protect-files\.sh/);
    expect(result.detail).not.toBe(PRE_CHANGE_DETAIL);
    expect(result.detail).toContain(PRE_CHANGE_DETAIL);
  });

  it('keeps the pre-change wording when the failing chain has no fail-closed gate', async () => {
    await writeTelemetryRows([
      chainRow({
        outcome: 'timeout',
        scripts: [scriptEntry({
          scriptName: 'advisory.sh',
          code: 1,
          killed: true,
          failureKind: 'timeout',
          failClosed: false,
        })],
      }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.remediationClass).toBe('advisory');
    // Byte-for-byte the pre-change strings — the "no gate evidence" path must
    // not drift while escalation exists for the other path.
    expect(result.detail).toBe(PRE_CHANGE_DETAIL);
    expect(result.remedy).toBe(PRE_CHANGE_REMEDY);
  });

  it('escalates on budgetExhausted alone, with no per-script failureKind present', async () => {
    await writeTelemetryRows([
      // The runner marks budget exhaustion on the row; every entry that RAN is
      // clean, so nothing in scripts[] proves the failure — only the flag does.
      chainRow({
        outcome: 'budget-exhausted',
        budgetExhausted: true,
        scripts: [scriptEntry(), scriptEntry({ scriptName: 'other.sh' })],
      }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.remediationClass).toBe('advisory');
    // The escalation can only have come from the row's budgetExhausted flag —
    // every scripts[] entry in the fixture is clean, so no per-script evidence
    // exists. Wording stays distinct from the base one.
    expect(result.detail).not.toBe(PRE_CHANGE_DETAIL);
    expect(result.detail).toMatch(/budget/i);
    expect(result.remedy).toMatch(/UKIT_HOOK_CHAIN_BASE_MS/);
  });

  it('does not escalate when the gate itself ran fine and only an advisory failed', async () => {
    await writeTelemetryRows([
      chainRow({
        outcome: 'timeout',
        scripts: [
          // The gate passed — its presence in the chain is not the signal.
          scriptEntry({ scriptName: 'protect-files.sh', failClosed: true }),
          scriptEntry({
            scriptName: 'advisory.sh',
            code: 1,
            killed: true,
            failureKind: 'timeout',
            failClosed: false,
          }),
        ],
      }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.detail).toBe(PRE_CHANGE_DETAIL);
    expect(result.remedy).toBe(PRE_CHANGE_REMEDY);
  });

  it('does not escalate an all-ok chain row just because it carries a gate', async () => {
    // Case 3b: the runner ran the gate and it passed. `failClosed: true` on a
    // clean entry says nothing about failure, and an all-ok row is not even a
    // failure — the check must stay 'passed' and never reach the escalation
    // branch.
    await writeTelemetryRows([
      chainRow({
        scripts: [
          scriptEntry({ scriptName: 'protect-files.sh', failClosed: true }),
          scriptEntry({ scriptName: 'block-dangerous.sh', failClosed: true }),
        ],
      }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(true);
    expect(result.failed).toBe(false);
    expect(result.severity).toBe('info');
    expect(result.detail).toMatch(/all outcome:ok/);
    expect(result.detail).not.toMatch(/escalated/);
    expect(result.remedy).toBeUndefined();
  });

  it('returns a result object when a row has a missing or malformed scripts[]', async () => {
    const missing = chainRow({ outcome: 'timeout' });
    delete missing.scripts;
    await writeTelemetryRows([
      missing,
      chainRow({ outcome: 'timeout', scripts: 'not-an-array' }),
      chainRow({ outcome: 'error', scripts: [null, 'nope'] }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    // No throw, and no escalation: a row whose scripts[] cannot be read carries
    // no gate evidence, so it keeps the base wording rather than guessing.
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.detail).toBe('4 chain row(s) scanned — fail-closed outcomes: error=1, timeout=2');
    expect(result.counts.rowsScanned).toBe(4);
  });

  it('escalates a scripts-less row only on its own budget-exhausted outcome', async () => {
    const spent = chainRow({ outcome: 'budget-exhausted', budgetExhausted: true });
    delete spent.scripts;
    await writeTelemetryRows([spent, chainRow()]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.detail).toMatch(/budget/i);
    expect(result.detail).toMatch(/exhaust/i);
  });

  it('reports both signals when one row exhausted the budget and a gate also failed', async () => {
    // The runner records the unrun gate as an entry with failureKind
    // 'budget-exhausted', so this row carries both proofs at once. Neither may
    // be dropped: the gate names what broke, the budget names why.
    await writeTelemetryRows([
      chainRow({
        outcome: 'budget-exhausted',
        budgetExhausted: true,
        scripts: [
          scriptEntry({ scriptName: 'advisory.sh' }),
          scriptEntry({
            scriptName: 'context-hardcap-gate.sh',
            code: 1,
            killed: true,
            failureKind: 'budget-exhausted',
            failClosed: true,
            elapsedMs: 0,
          }),
        ],
      }),
      chainRow(),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.remediationClass).toBe('advisory');
    expect(result.detail).toMatch(/context-hardcap-gate\.sh/);
    expect(result.detail).toMatch(/exhausted the total budget/);
  });
});

describe('spawn-unavailable launch detection', () => {
  it('doctor win32: spawn-unavailable .sh rows produce the Windows remedy', async () => {
    await writeTelemetryRows([
      chainRow({
        outcome: 'spawn-unavailable',
        scripts: [scriptEntry({ scriptName: 'protect-files.sh', failureKind: 'spawn-unavailable', code: 0, failClosed: true, elapsedMs: 3 })],
      }),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir, platform: 'win32' });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.remediationClass).toBe('advisory');
    expect(result.detail).toContain('.sh hook(s) could not be launched: protect-files.sh');
    expect(result.remedy).toContain('UKIT_BASH_BIN');
    expect(result.remedy).toContain('Git for Windows');
    expect(result.detail).not.toContain('fail-closed gate(s) failed: protect-files.sh');
  });

  it('doctor non-win32: a fast .sh error is still a gate failure, not a launch failure', async () => {
    await writeTelemetryRows([
      chainRow({
        outcome: 'error',
        scripts: [scriptEntry({ scriptName: 'protect-files.sh', failureKind: 'error', code: 1, failClosed: true, elapsedMs: 3 })],
      }),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir, platform: 'darwin' });
    expect(result.detail).toContain('fail-closed gate(s) failed: protect-files.sh');
    expect(result.detail).not.toContain('could not be launched');
    expect(result.remedy).not.toContain('UKIT_BASH_BIN');
  });

  it('doctor win32: legacy error rows flag only under 10 ms', async () => {
    const entry = (elapsedMs) => scriptEntry({ scriptName: 'stale-spec-guard.sh', failureKind: 'error', failClosed: true, code: 1, elapsedMs });
    await writeTelemetryRows([chainRow({ outcome: 'error', scripts: [entry(9)] })]);
    const fast = await inspectHookChainHealth({ projectRoot: tmpDir, platform: 'win32' });
    expect(fast.detail).toContain('could not be launched: stale-spec-guard.sh');

    await writeTelemetryRows([chainRow({ outcome: 'error', scripts: [entry(10)] })]);
    const slow = await inspectHookChainHealth({ projectRoot: tmpDir, platform: 'win32' });
    expect(slow.passed).toBe(false);
    expect(slow.detail).not.toContain('could not be launched');
  });

  it('doctor: .mjs error steps are never launch failures', async () => {
    await writeTelemetryRows([
      chainRow({
        outcome: 'error',
        scripts: [scriptEntry({ scriptName: 'block-dangerous.mjs', failureKind: 'error', code: 1, failClosed: true, elapsedMs: 2 })],
      }),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir, platform: 'win32' });
    expect(result.detail).not.toContain('could not be launched');
  });

  it('doctor: launch failure inside an exit-code row is still reported', async () => {
    await writeTelemetryRows([
      chainRow({
        outcome: 'exit-code',
        scripts: [scriptEntry({ scriptName: 'protect-files.sh', failureKind: 'spawn-unavailable', failClosed: true, elapsedMs: 3 })],
      }),
    ]);
    const result = await inspectHookChainHealth({ projectRoot: tmpDir, platform: 'win32' });
    expect(result.passed).toBe(false);
    expect(result.severity).toBe('warning');
    expect(result.detail).toContain('could not be launched');
  });
});

describe('runDoctor hook-chain health line', () => {
  it('prints the hook-chain health check in doctor output', async () => {
    await writeTelemetryRows([chainRow()]);
    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => output.push(args.join(' ')));
    try {
      await runDoctor({
        packageRoot: PACKAGE_ROOT,
        projectRoot: tmpDir,
        argv: [],
        ompPath: '/nonexistent/omp-binary-for-tests',
      });
    } finally {
      logSpy.mockRestore();
    }
    const text = output.join('\n');
    expect(text).toContain('hook-chain health');
  });
});
