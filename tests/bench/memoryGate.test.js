// TASK-006 — G3 decision-gate tests (SPEC §5 FR-011/FR-012).
// Covers the decision-rule matrix: json default, sqlite only when all three
// conditions hold, speed-alone never forces sqlite, inconclusive → json with
// gaps recorded, spike-failed blocks sqlite, and ADR/verdict artifact shape.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GATE = path.join(REPO_ROOT, 'scripts/bench/memory-gate.mjs');

function tmpDir(prefix = 'ukit-gate-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function benchReport(overrides = {}) {
  return {
    schemaVersion: 1,
    complete: true,
    env: { sha: 'x', package: '3.0.8', node: 'v22', os: 'darwin', arch: 'arm64', fs: 'local' },
    corpus: { seed: 1, tier: 'medium', recordCount: 2000 },
    variants: {
      lexical: {
        verdict: 'measured',
        correctness: {
          precisionAt5: 0.95, recallAt5: 0.9, scopeLeakRate: 0,
          falseAuthorityRate: 0, staleHitRate: 0,
        },
        latency: { n: 90, p50: 2, p95: 5, p99: 9 },
        footprintBytes: 1000,
        notes: [],
      },
      inverted: {
        verdict: 'measured',
        correctness: {
          precisionAt5: 0.95, recallAt5: 0.9, scopeLeakRate: 0,
          falseAuthorityRate: 0, staleHitRate: 0,
        },
        latency: { n: 90, p50: 1, p95: 3, p99: 6 },
        footprintBytes: 1200,
        notes: [],
      },
      'sqlite-fts5': {
        verdict: 'measured',
        correctness: {
          precisionAt5: 0.95, recallAt5: 0.9, scopeLeakRate: 0,
          falseAuthorityRate: 0, staleHitRate: 0,
        },
        latency: { n: 90, p50: 1, p95: 4, p99: 7 },
        footprintBytes: 1500,
        notes: [],
      },
    },
    surfaces: { cli: { cold: { n: 10, p50: 60, p95: 80, p99: 95 }, warm: { n: 80, p50: 55, p95: 70, p99: 90 } } },
    writeBurst: { expected: 40, persisted: 40, lostUpdates: 0, verdict: 'not-reproduced' },
    verdicts: [],
    ...overrides,
  };
}

function spikeReport(cellOverrides = {}) {
  const cells = {};
  for (const name of [
    'node-sqlite-availability', 'open-create', 'wal-mode', 'busy-timeout',
    'concurrent-writers', 'backup', 'migration-roundtrip', 'footprint', 'license',
  ]) {
    cells[name] = { verdict: 'tested', detail: 'ok' };
  }
  Object.assign(cells, cellOverrides);
  return {
    env: { node: 'v22', os: 'darwin', arch: 'arm64', fs: 'local' },
    cells,
    summary: { tested: 9, unsupported: 0, failed: 0, total: 9 },
  };
}

function runGate(dir, bench, spike, extra = []) {
  const benchPath = path.join(dir, 'bench.json');
  const spikePath = path.join(dir, 'spike.json');
  const outPath = path.join(dir, 'g3-verdict.md');
  fs.writeFileSync(benchPath, JSON.stringify(bench));
  fs.writeFileSync(spikePath, JSON.stringify(spike));
  const result = spawnSync(process.execPath, [
    GATE, '--bench', benchPath, '--spike', spikePath, '--out', outPath, ...extra,
  ], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 30_000 });
  return { result, outPath, jsonPath: outPath.replace(/\.md$/i, '.json') };
}

describe('memory-gate G3 decision rule', () => {
  it('case 1 (happy): JSON passes all thresholds → decision json, rationale cites thresholds', () => {
    const dir = tmpDir();
    const { result, jsonPath } = runGate(dir, benchReport(), spikeReport());
    expect(result.status).toBe(0);
    const verdict = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(verdict.decision).toBe('json');
    expect(verdict.ruleVersion).toBe(1);
    expect(verdict.rationale.join(' ')).toMatch(/threshold|floor|budget/i);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 2 (sqlite path): JSON p95 over budget + clean spike + FTS gain → sqlite', () => {
    const dir = tmpDir();
    const bench = benchReport();
    bench.surfaces.cli.warm.p95 = 220; // > 150ms budget
    bench.variants['sqlite-fts5'].latency.p95 = 1; // meaningful latency gain vs lexical p95=5
    const { result, jsonPath } = runGate(dir, bench, spikeReport());
    expect(result.status).toBe(0);
    const verdict = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(verdict.decision).toBe('sqlite');
    const text = verdict.rationale.join(' ');
    expect(text).toMatch(/p95|latency|budget/i);   // condition (a)
    expect(text).toMatch(/spike|wal|backup|migration/i); // condition (b)
    expect(text).toMatch(/fts5|gain/i);            // condition (c)
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 3 (speed alone): JSON passes correctness; FTS faster → still json', () => {
    const dir = tmpDir();
    const bench = benchReport();
    bench.variants['sqlite-fts5'].latency.p95 = 1; // faster, but no threshold breach
    const { result, jsonPath } = runGate(dir, bench, spikeReport());
    expect(result.status).toBe(0);
    const verdict = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(verdict.decision).toBe('json');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 4 (inconclusive): UNKNOWN metrics / complete:false / missing spike cells → json + inconclusiveGap', () => {
    const dir = tmpDir();
    const bench = benchReport();
    bench.complete = false;
    bench.variants.lexical.correctness.precisionAt5 = 'UNKNOWN';
    delete bench.variants['sqlite-fts5'];
    const spike = spikeReport();
    delete spike.cells['wal-mode'];
    const { result, jsonPath } = runGate(dir, bench, spike);
    expect(result.status).toBe(0);
    const verdict = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(verdict.decision).toBe('json');
    expect(Array.isArray(verdict.inconclusiveGap)).toBe(true);
    expect(verdict.inconclusiveGap.length).toBeGreaterThan(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 5 (spike failed): JSON fails threshold but WAL cell failed → json (condition b unmet)', () => {
    const dir = tmpDir();
    const bench = benchReport();
    bench.surfaces.cli.warm.p95 = 300; // threshold breach present
    bench.variants['sqlite-fts5'].latency.p95 = 1;
    const spike = spikeReport({ 'wal-mode': { verdict: 'failed', detail: 'disk I/O error' } });
    const { result, jsonPath } = runGate(dir, bench, spike);
    expect(result.status).toBe(0);
    const verdict = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(verdict.decision).toBe('json');
    expect(verdict.rationale.join(' ')).toMatch(/wal-mode|failed|spike/i);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('case 6 (artifacts): ADR has Context/Options/Decision/Reversal-trigger; JSON has ruleVersion+evidence', () => {
    const dir = tmpDir();
    const { result, outPath, jsonPath } = runGate(dir, benchReport(), spikeReport());
    expect(result.status).toBe(0);
    const adr = fs.readFileSync(outPath, 'utf8');
    for (const section of ['Context', 'Options', 'Decision', 'Reversal trigger']) {
      expect(adr).toContain(section);
    }
    // FR-012 thresholds verbatim in the ADR.
    expect(adr).toContain('150ms');
    expect(adr).toContain('0.9');
    const verdict = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(verdict.ruleVersion).toBe(1);
    expect(verdict.evidence.benchRef).toBeDefined();
    expect(verdict.evidence.spikeRef).toBeDefined();
    expect(verdict.thresholds).toBeDefined();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
