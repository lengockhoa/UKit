import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { budgetGuard, buildReport, DEFAULTS } from '../../template_project/.claude/ukit/index/ci-check.mjs';
import { estimateCases } from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { resolveCrossCheckDepth } from '../../template_project/.claude/ukit/index/cross-check-matrix.mjs';
import { resolveCrossCheckDepth as resolveCanonical } from '../../src/index/crossCheckMatrix.js';

const READY_GATE = path.resolve('template_project/.claude/ukit/index/ready-gate.mjs');

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r4-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function runGate(root) {
  try {
    return { code: 0, out: execFileSync('node', [READY_GATE, root], { encoding: 'utf8' }) };
  } catch (e) {
    return { code: e.status, out: String(e.stdout) };
  }
}

describe('ready-gate: INDEX row id casing', () => {
  test('lowercase INDEX id matches the normalised task file id', () => {
    fs.mkdirSync(path.join(tmp, 'tasks'));
    fs.writeFileSync(path.join(tmp, 'PLAN.md'), '# P\nPLAN_REVIEW: Approved by x\n');
    fs.writeFileSync(path.join(tmp, 'INDEX.md'), '| ID | Title | Status |\n|---|---|---|\n| task-001 | a | ready |\n');
    fs.writeFileSync(path.join(tmp, 'tasks', 'task-001.md'), '- Status: ready\n\n## Discussion\nValidator: ok 2026-01-01 ukit@1.0.0\n');
    const r = runGate(tmp);
    expect(r.out).toContain('READY_GATE: ok');
    expect(r.code).toBe(0);
  });
});

const wf = (runsOn, matrixLines) => `on:\n  workflow_dispatch:\njobs:\n  a:\n    runs-on: ${runsOn}\n    timeout-minutes: 10\n    strategy:\n${matrixLines}\n    steps:\n      - run: x\n`;

describe('ci-check budgetGuard matrix accounting', () => {
  test('inline flow matrix is not silently counted as one job', () => {
    const g = budgetGuard(wf('ubuntu-latest', '      matrix: { node: [1, 2, 3, 4, 5, 6, 7, 8, 9] }'), DEFAULTS);
    expect(g.ok).toBe(false);
  });
  test('a matrix.os dimension not used by runs-on still multiplies jobs', () => {
    const g = budgetGuard(wf('ubuntu-latest', '      matrix:\n        os: [a, b, c, d, e, f]'), DEFAULTS);
    expect(g.estimate.jobs).toBe(6); // > maxJobs (5)
    expect(g.ok).toBe(false);
  });
});

describe('ci-check buildReport multi-job platforms', () => {
  const steps = (fail) => ['checkout', 'setup-node', 'Native gates', 'Documentation registry', 'Artifact checks', 'npm pack dry-run', 'User layer safety']
    .map((name) => ({ name, status: 'completed', conclusion: fail && name === 'Native gates' ? 'failure' : 'success' }));
  const job = (name, id, fail) => ({ name, databaseId: id, status: 'completed', conclusion: fail ? 'failure' : 'success', steps: steps(fail) });
  test('a failing job is not hidden by a later passing job on the same OS', () => {
    const r = buildReport({
      status: 'completed', conclusion: 'failure',
      jobs: [job('ubuntu-latest (18)', 1, true), job('ubuntu-latest (20)', 2, false), job('windows-latest', 3, false), job('macos-latest', 4, false)],
    });
    expect(r.platforms.LINUX.verdict).toBe('FAIL');
    expect(r.verdict).toBe('FAIL');
  });
});

describe('test-batches estimateCases parametrize', () => {
  const py = (deco) => estimateCases(`${deco}\ndef test_x(a):\n    pass\n`, 'py');
  test('ids= kwarg does not inflate the count', () => {
    expect(py('@pytest.mark.parametrize("a", [1, 2, 3], ids=["x", "y", "z"])')).toBe(3);
  });
  test('multi-line decorator is counted', () => {
    expect(py('@pytest.mark.parametrize(\n    "a",\n    [1, 2, 3],\n)')).toBe(3);
  });
  test('tuple of values is counted', () => {
    expect(py('@pytest.mark.parametrize("a", (1, 2, 3))')).toBe(3);
  });
});

describe('cross-check overrides prototype keys', () => {
  for (const [label, fn] of [['mirror', resolveCrossCheckDepth], ['canonical', resolveCanonical]]) {
    test(`${label}: model "constructor" does not shadow the bare bound`, () => {
      const r = fn({ riskFloor: 'low', model: 'constructor', overrides: { depth: 'full', byModel: { other: { depth: 'light' } } } });
      expect(r.reasons.join('\n')).not.toMatch(/model "constructor"/);
    });
  }
});
