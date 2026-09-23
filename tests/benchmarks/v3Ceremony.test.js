import { describe, it, expect } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { V3_ROUTE_CORPUS } from '../fixtures/v3RouteCorpus.js';

// TASK-007 / SPEC FR-008 — the ceremony-delta harness is a measurement tool:
// it must always exit 0 and emit a parseable report (JSON default, --tsv for
// tab-separated). These tests spawn the real script end to end.
const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(repoRoot, 'scripts', 'bench', 'v3-ceremony.mjs');

async function runHarness(args = []) {
  const { stdout } = await execFileAsync('node', [SCRIPT, ...args], {
    cwd: repoRoot,
    timeout: 120_000,
  });
  return stdout;
}

describe('v3-ceremony harness (SPEC FR-008)', () => {
  it('runs and emits a JSON report with cases[] and summary.delta', async () => {
    const stdout = await runHarness();
    const report = JSON.parse(stdout);

    expect(Array.isArray(report.cases)).toBe(true);
    expect(report.cases.length).toBe(V3_ROUTE_CORPUS.length);
    expect(report.summary).toBeTypeOf('object');
    expect(report.summary.delta).toBeTypeOf('object');
  });

  it('measures a non-zero Fast Path delta on eligible cases', async () => {
    const report = JSON.parse(await runHarness());

    expect(report.summary.delta.fastPathEligibleCount).toBeGreaterThan(0);
    const eligible = report.cases.filter((entry) => entry.fastPathOn?.eligible === true);
    expect(eligible.length).toBe(report.summary.delta.fastPathEligibleCount);
    for (const entry of eligible) {
      expect(entry.fastPathOn.suppressed.length, entry.name).toBeGreaterThan(0);
    }
  });

  it('--tsv emits a tab-separated table with a header row', async () => {
    const stdout = await runHarness(['--tsv']);
    const lines = stdout.trim().split('\n');

    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(line).toContain('\t');
    }
    expect(lines[0].split('\t')).toContain('name');
  });

  it('keeps unroutable cases as rows and still exits 0', async () => {
    // The corpus carries targets absent from the seeded fixture
    // (src/index/taskRouting.js, CHANGELOG.md) — degraded input must not crash
    // the harness or drop the row.
    const report = JSON.parse(await runHarness());

    for (const entry of report.cases) {
      expect(entry.error ?? null, entry.name).toBeNull();
      expect(entry.fastPathOff, entry.name).toBeTypeOf('object');
      expect(entry.fastPathOn, entry.name).toBeTypeOf('object');
    }
    const absentTargetRows = report.cases.filter(
      (entry) => entry.targetFile === 'src/index/taskRouting.js' || entry.targetFile === 'CHANGELOG.md',
    );
    expect(absentTargetRows.length).toBe(2);
  });
});
