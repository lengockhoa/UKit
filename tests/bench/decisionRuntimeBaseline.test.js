// TASK-004 — DR-01b baseline runner smoke + report-schema tests.
// The smoke run uses `--runs 1` to stay fast; the `--runs 3` run is a
// Verification Command in the task file, not a test.
import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNNER = path.join(REPO_ROOT, 'scripts/bench/decision-runtime-baseline.mjs');
const CORPUS = path.join(REPO_ROOT, 'docs/AI_HANDOFF/benchmark/corpus.yaml');

function runRunner(args, { timeoutMs = 120_000 } = {}) {
  return spawnSync(process.execPath, [RUNNER, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
  });
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dr-baseline-test-'));
}

function writeCorpus(dir, name, content) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, content);
  return p;
}

const VALID_SCENARIO = `
  - id: sc-one
    class: short-known
    description: one step
    steps:
      - run: "node -e \\"process.exit(0)\\""
        expectExit: 0
    oracle:
      type: exit-code
      expect: 0
    eligibleTransitions: 1
    expectedExternalWakes: 0
`;

describe('decision-runtime-baseline runner', () => {
  let smokeReport;
  let smokeOut;

  beforeAll(() => {
    smokeOut = path.join(tmpDir(), 'report.json');
    const result = runRunner(['--corpus', CORPUS, '--runs', '1', '--out', smokeOut]);
    expect(result.status).toBe(0);
    smokeReport = JSON.parse(fs.readFileSync(smokeOut, 'utf8'));
  }, 120_000);

  it('--help exits 0', () => {
    const result = runRunner(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('--corpus');
  });

  it('smoke run (--runs 1) writes a schema-valid report', () => {
    expect(smokeReport.version).toBe(1);
    expect(smokeReport.runs).toBe(1);
    for (const field of ['sha', 'package', 'node', 'os', 'arch', 'fs']) {
      expect(smokeReport.env).toHaveProperty(field);
      expect(smokeReport.env[field]).not.toBe('');
    }
    expect(smokeReport.env.node).toBe(process.version);
    expect(smokeReport.env.os).toBe(process.platform);
    expect(smokeReport.env.arch).toBe(process.arch);

    expect(Array.isArray(smokeReport.scenarios)).toBe(true);
    expect(smokeReport.scenarios.length).toBe(6);
    const classes = new Set();
    for (const sc of smokeReport.scenarios) {
      for (const field of ['id', 'verdict', 'wallMs', 'wakes', 'eligible', 'quality', 'tokens']) {
        expect(sc).toHaveProperty(field);
      }
      classes.add(sc.class);
    }
    for (const cls of ['short-known', 'long-known', 'ambiguous-branch', 'false-completion', 'unsupported-host', 'crash-mid-operation']) {
      expect(classes.has(cls)).toBe(true);
    }

    for (const field of ['externalWakeRate', 'qualityScore', 'p50', 'p95']) {
      expect(smokeReport.summary).toHaveProperty(field);
    }
  });

  it('records the false-completion scenario as a quality failure, not a pass', () => {
    const sc = smokeReport.scenarios.find((s) => s.class === 'false-completion');
    expect(sc.verdict).toBe('fail');
    expect(sc.quality.forbiddenFailures).toBeGreaterThan(0);
  });

  it('corpus missing `version` exits 2, names the defect, writes no report', () => {
    const dir = tmpDir();
    const bad = writeCorpus(dir, 'no-version.yaml', `scenarios:${VALID_SCENARIO}`);
    const out = path.join(dir, 'report.json');
    const result = runRunner(['--corpus', bad, '--runs', '1', '--out', out]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/version/i);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('duplicate scenario id exits 2, names the defect, writes no report', () => {
    const dir = tmpDir();
    const bad = writeCorpus(dir, 'dup.yaml', `version: 1\nscenarios:${VALID_SCENARIO}${VALID_SCENARIO}`);
    const out = path.join(dir, 'report.json');
    const result = runRunner(['--corpus', bad, '--runs', '1', '--out', out]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/duplicate scenario id: sc-one/);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('missing required scenario field exits 2', () => {
    const dir = tmpDir();
    const bad = writeCorpus(dir, 'no-id.yaml', `version: 1\nscenarios:\n  - class: short-known\n    description: x\n    steps: []\n    oracle: {type: exit-code, expect: 0}\n    eligibleTransitions: 0\n    expectedExternalWakes: 0\n`);
    const out = path.join(dir, 'report.json');
    const result = runRunner(['--corpus', bad, '--runs', '1', '--out', out]);
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/id/);
    expect(fs.existsSync(out)).toBe(false);
  });

  it('provider token data unavailable → every scenario tokens is UNKNOWN', () => {
    for (const sc of smokeReport.scenarios) {
      expect(sc.tokens).toBe('UNKNOWN');
      expect(sc.tokens).not.toBe(0);
    }
  });
});
