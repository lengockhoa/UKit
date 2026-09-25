import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  runArm,
  deriveUsage,
  claudeCodeAdapter,
  ompAdapter,
  codexAdapter,
} from './solution-discipline/drivers.mjs';
import { validateRecord, aggregateRecords } from './solution-discipline/protocol.mjs';

// Offline fake-host failure-mode matrix (roadmap PT-05). Real child processes,
// short timeouts, temp workspace cleaned up. NO network / NO real host CLI.

const here = dirname(fileURLToPath(import.meta.url));
const fakeHost = (name) => join(here, 'solution-discipline', 'fake-hosts', name);

let workspaceDir;

beforeAll(() => {
  workspaceDir = mkdtempSync(join(tmpdir(), 'ukit-bench-drivers-'));
});

afterAll(() => {
  if (workspaceDir && existsSync(workspaceDir)) {
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

function runFakeHost(name, overrides = {}) {
  return runArm({
    command: [process.execPath],
    args: [fakeHost(name)],
    workspaceDir,
    timeoutMs: 1500,
    taskId: 'F01',
    arm: 'A',
    attempt: 0,
    ...overrides,
  });
}

describe('solution-discipline host driver (fake-host matrix)', () => {
  // Case 1 — happy: well-formed event stream -> protocol-conformant success record.
  it('resolves a well-formed run and keeps raw stdout (happy path)', async () => {
    const result = await runFakeHost('good.mjs');

    expect(result.record.outcome).toBe('success');
    expect(result.record.exitCode).toBe(0);

    const validation = validateRecord(result.record);
    expect(validation.ok).toBe(true);
    expect(validation.record.usage.buckets.total).toBe(21);

    // Raw output retained for forensics.
    expect(result.raw.stdout).toContain('"terminal"');
    expect(result.raw.stderr).toBe('');
    expect(result.raw.exitCode).toBe(0);
    expect(result.raw.terminalSeen).toBe(true);
  });

  // Case 2 — process failure: nonzero exit -> infrastructure-error, child reaped,
  // stderr retained, exactly one spawn (no silent retry).
  it('maps nonzero exit to infrastructure-error without retrying', async () => {
    const result = await runFakeHost('fail.mjs');

    expect(result.record.outcome).toBe('infrastructure-error');
    expect(result.record.exitCode).toBe(3);
    expect(validateRecord(result.record).ok).toBe(true);

    expect(result.raw.stderr).toContain('FAKE_FAIL_MARKER');
    expect(result.raw.spawnCount).toBe(1);
    expect(result.raw.timedOut).toBe(false);
    expect(result.raw.killed).toBe(false);
    expect(result.raw.retries).toBeUndefined();

    // Child exited and was reaped: its pid is no longer signalable.
    expect(result.raw.pid).toBeGreaterThan(0);
    expect(() => process.kill(result.raw.pid, 0)).toThrow();
  });

  // Case 3 — timeout: hung host killed at the deadline, partial output kept.
  it('kills and reaps a hung host at the deadline', async () => {
    const result = await runFakeHost('hang.mjs', { timeoutMs: 300 });

    expect(result.record.outcome).toBe('timeout');
    expect(result.raw.timedOut).toBe(true);
    expect(result.raw.killed).toBe(true);
    expect(result.raw.signal).toBe('SIGKILL');

    // Partial output before the hang is preserved.
    expect(result.raw.stdout).toContain('HANG_MARKER');

    // Reaped, no dangling handle.
    expect(result.raw.pid).toBeGreaterThan(0);
    expect(() => process.kill(result.raw.pid, 0)).toThrow();
  });

  // Case 4 — malformed data: a non-JSON line can never become a pass.
  it('flags a non-JSON line as invalid, never success', async () => {
    const result = await runFakeHost('garbage.mjs');

    expect(result.record.outcome).not.toBe('success');
    expect(validateRecord(result.record).ok).toBe(false);
    expect(result.valid).toBe(false);
    expect(result.raw.parseErrors.length).toBeGreaterThan(0);

    // The offending raw line is still readable.
    expect(result.raw.stdout).toContain('this is not json');
    expect(result.raw.exitCode).toBe(0);
  });

  // Case 5 — double count: per-turn deltas + final cumulative counted once.
  it('counts per-turn deltas plus cumulative summary exactly once', async () => {
    const result = await runFakeHost('double-usage.mjs');

    expect(result.record.outcome).toBe('success');
    expect(result.record.usageKind).toBe('cumulative');

    const agg = aggregateRecords([result.record]);
    expect(agg.usage.total).toBe(21); // cumulative authoritative
    expect(agg.usage.total).not.toBe(42); // naive delta+cumulative double count

    // Protocol inheritance is explicit: cumulative wins over summed deltas.
    const derived = deriveUsage([
      { kind: 'delta', usage: { input_tokens: 10, output_tokens: 2 } },
      { kind: 'delta', usage: { input_tokens: 8, output_tokens: 1 } },
      { kind: 'cumulative', usage: { input_tokens: 18, output_tokens: 3 } },
    ]);
    expect(derived.buckets.total).toBe(21);
  });

  // Case 6 — missing terminal: stream ends cleanly but run is incomplete.
  it('maps a missing terminal event to incomplete', async () => {
    const result = await runFakeHost('no-final.mjs');

    expect(result.record.outcome).toBe('incomplete');
    expect(result.raw.terminalSeen).toBe(false);
    expect(validateRecord(result.record).ok).toBe(true);
    expect(result.record.usage.buckets.total).toBe(5);
  });

  // Case 7 — argv safety: shell strings are rejected before any spawn.
  it('rejects shell-string commands and requires an argv array', () => {
    expect(() =>
      runArm({ command: 'echo hello', args: [], workspaceDir, timeoutMs: 200 }),
    ).toThrow(/argv|array|string/i);

    expect(() =>
      runArm({ command: [], args: [], workspaceDir, timeoutMs: 200 }),
    ).toThrow(/array|non-empty/i);

    expect(() =>
      runArm({ command: [process.execPath, 42], args: [], workspaceDir, timeoutMs: 200 }),
    ).toThrow(/string/i);
  });

  // Adapter honesty: claude/omp argv is --help-probed (flags verified this
  // cycle, event schema still unverified); codex stays honest-unprobed.
  it('ships adapters with --help-probed argv; codex remains unprobed', () => {
    for (const adapter of [claudeCodeAdapter, ompAdapter]) {
      expect(adapter.realCliVerified).toBe('help-probed');
      expect(Array.isArray(adapter.argvForRun({ prompt: 'p' }))).toBe(true);
    }
    expect(codexAdapter.realCliVerified).toBe(false);
    expect(() => codexAdapter.argvForRun()).toThrow(/unprobed/i);
  });
});
