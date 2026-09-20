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
