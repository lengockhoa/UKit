// @test-size medium — honest resource profile: the shipping cases drive real measurement flows
// that spawn child processes per sample (b34 m-measured-* convention — real child processes are
// integration-shaped, never unit)
// Batch-35 lane 3 — the 094 rows (credible measured comparison when selecting a new primitive)
// and the comparator SHIPPING proof. The new primitive shipped in this lane is the measured-
// comparison comparator itself in the packed layout (scripts/bench/speed-compare.mjs, import-
// standalone after its speed-evidence.mjs dependency was inlined): the 094 rows need a recorded
// "benchmark comparison record justifying any new primitive", and the driving test here records
// exactly that — through the REAL release-flow measurement and through the comparator's real
// gates executed FROM THE PACKED ARTIFACT.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { getPackedFiles } from '../../helpers/packageArtifactFixture.mjs';
import {
  ROOT, expectGapTie, ledgerRow, releaseFlowDrive, sha16, sentenceOf,
} from './lane3-helpers.mjs';

const execFileAsync = promisify(execFile);

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-35 lane 3 — 094 family (credible measured comparison for a new primitive) + comparator shipping', () => {
  it('V5-17:094 — "Use a credible measured comparison when selecting a new primitive for supersession, source version, and owner direction."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-17', '094');
    expectGapTie('V5-17', '094', 'V5-17:094 gap needs a benchmark comparison record for the new primitive');
    const flow = await releaseFlowDrive();
    // The recorded benchmark comparison record justifying the new single-pass flow primitive:
    expect(flow.kind).toBe('measured-comparison-record');
    expect(flow.record.complete).toBe(true);
    // supersession: the baseline (per-check re-read flow) is measured being superseded by the
    // candidate (single-pass) with a real repeated-work verdict, not an opinion.
    expect(flow.workload.command).toContain('per-check re-read');
    expect(flow.record.gates.repeatedWork.totals.baseline).toBeGreaterThan(flow.record.gates.repeatedWork.totals.candidate);
    expect(flow.record.gates.repeatedWork.verdict).toBe('less-duplicate-work');
    // source version: the generator records the real package version of the primitive.
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(flow.generator).toBe('scripts/bench/release-flow-measure.mjs');
    expect(flow.version).toBe(pkg.version);
    // owner direction: the decision and its gates are recorded with the artifact, on this host.
    expect(flow.decision).toBeTruthy();
    expect(flow.host.platform).toBe(process.platform);
    expect(flow.host.node).toBe(process.version);
    expect(flow.record.gates.elapsedTime.result.baselineRef).toBe('op:release-flow-baseline');
    expect(flow.record.gates.elapsedTime.result.candidateRef).toBe('op:release-flow-candidate');
  });

  it('V5-20:094 — "Use a credible measured comparison when selecting a new primitive for existing provider and logical intake operation."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-20', '094');
    expectGapTie('V5-20', '094', 'V5-20:094 gap needs a benchmark comparison record for the new primitive');
    const flow = await releaseFlowDrive();
    expect(flow.kind).toBe('measured-comparison-record');
    expect(flow.record.complete).toBe(true);
    // existing provider: the measurement runs on the existing node runtime of this host, not a
    // new provider — recorded in the artifact.
    expect(flow.host.platform).toBe(process.platform);
    expect(flow.host.arch).toBe(process.arch);
    // logical intake operation: the intake is the real ledger read/parse pipeline over the real
    // release artifacts, counted per operation on both sides.
    expect(flow.repeatedWork.baseline.counts.reads).toBeGreaterThan(0);
    expect(flow.repeatedWork.baseline.counts.parses).toBeGreaterThan(0);
    expect(flow.repeatedWork.candidate.counts.reads).toBeGreaterThan(0);
    expect(flow.repeatedWork.candidate.counts.parses).toBeGreaterThan(0);
    for (const op of flow.record.gates.repeatedWork.rows) {
      expect(['reads', 'parses']).toContain(op.op);
      expect(Number.isFinite(op.baseline) && Number.isFinite(op.candidate)).toBe(true);
    }
    expect(flow.acceptance.check).toBe('release-closure-summary-equivalence');
    expect(flow.acceptance.equal).toBe(true);
  });

  it('the measured-comparison comparator ships in the npm pack (ordered reinclusion, approved)', { timeout: 300_000 }, async () => {
    // The pack listing contains the comparator — the lane-3 cure — and no longer carries the
    // inlined dependency.
    const [meta] = await getPackedFiles({ dryRun: true });
    const names = meta.files.map((f) => f.path);
    expect(names).toContain('scripts/bench/speed-compare.mjs');
    expect(names).not.toContain('scripts/bench/speed-evidence.mjs');
    // The reinclusion is approved in the pack-artifact governance test with the shipped-runtime
    // import justification, and the comparator is a listed pack file (ordered reinclusion after
    // the `!scripts/bench/**` blanket negation in package.json).
    const governance = fs.readFileSync(path.join(ROOT, 'tests/integration/packageArtifact.test.js'), 'utf8');
    expect(governance).toContain("'scripts/bench/speed-compare.mjs'");
    expect(governance).toMatch(/APPROVED_PACK_REINCLUSIONS/);
    expect(governance).toMatch(/measured-comparison claim gates/);
    expect(governance).toMatch(/import-standalone in the packed layout/);
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const idxNegation = pkg.files.indexOf('!scripts/bench/**');
    const idxComparator = pkg.files.indexOf('scripts/bench/speed-compare.mjs');
    expect(idxNegation).toBeGreaterThanOrEqual(0);
    expect(idxComparator).toBeGreaterThan(idxNegation);
    // The packed comparator is import-standalone: it carries no relative import of the inlined
    // dependency.
    const comparator = fs.readFileSync(path.join(ROOT, 'scripts/bench/speed-compare.mjs'), 'utf8');
    expect(comparator).not.toMatch(/from\s+'\.\//);
    expect(comparator.length).toBeLessThan(22_000);
  });

  it('the comparator loads from the PACKED layout and runs its real gates there', { timeout: 300_000 }, async () => {
    // Real pack + tarball extraction into a temp dir, then drive the extracted module — the
    // proof that the shipped file is loadable in the packed layout (the b34 withdrawal cause).
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b35-pack-'));
    try {
      const packDir = path.join(base, 'pack');
      fs.mkdirSync(packDir);
      const [meta] = await getPackedFiles({ dryRun: false, packDestination: packDir });
      const tarball = path.join(packDir, meta.filename);
      expect(fs.existsSync(tarball)).toBe(true);
      const extractDir = path.join(base, 'extract');
      fs.mkdirSync(extractDir);
      await execFileAsync('tar', ['-xzf', tarball, '-C', extractDir]);
      const packedComparator = path.join(extractDir, 'package', 'scripts', 'bench', 'speed-compare.mjs');
      expect(fs.existsSync(packedComparator)).toBe(true);
      const mod = await import(new URL(`file://${packedComparator}`));

      // The shipped module's real gates run IN THE PACKED LAYOUT over a real measured workload:
      // two real runs of a deterministic hashing workload over a real repo file, timed now.
      const target = path.join(ROOT, 'package.json');
      const runOnce = () => {
        const t0 = performance.now();
        let acc = '';
        for (let i = 0; i < 60; i++) acc = createHash('sha256').update(fs.readFileSync(target)).update(String(i)).digest('hex');
        return { ms: performance.now() - t0, digest: acc };
      };
      const workload = { command: 'real in-process hashing workload measured now', testScope: 'packed-layout gate drive', inputFixture: 'package.json x60', outputObligations: ['real elapsed'] };
      expect(() => mod.validateWorkload(workload)).not.toThrow();
      const digestOf = (runs) => createHash('sha256').update(runs.map((r) => r.digest).join(',')).digest('hex');
      const rec = (side, runs) => mod.baselineRecord({
        workload: { ...workload },
        selectedChecks: ['packed-layout-real-workload'],
        acceptedEvidence: [{ check: 'packed-layout-real-workload', ref: 'tests/trace/b35/lane3-094-shipping.test.js' }],
        provenance: { commit: 'packed-layout', candidate: digestOf(runs) },
        cacheState: 'warm',
        host: { platform: process.platform, arch: process.arch, node: process.version },
        config: { driver: 'packed-layout gate drive' },
        samplesMs: runs.map((r) => r.ms),
        operationRef: `op:packed-layout-${side}`,
      });
      const baselineRuns = Array.from({ length: 3 }, runOnce);
      const candidateRuns = Array.from({ length: 3 }, runOnce);
      const baseRec = rec('baseline', baselineRuns);
      const candRec = rec('candidate', candidateRuns);
      const fair = mod.fairComparison(baseRec, candRec);
      expect(fair.fair, `packed-layout comparison is fair: ${fair.fair ? '' : fair.reasons.join('; ')}`).toBe(true);
      const time = mod.speedClaim({ claim: 'the packed-layout workload is not slower', baseline: baseRec, candidate: candRec });
      expect(time.status).toBe('measured');
      expect(time.result.baselineMs).toBeGreaterThan(0);
      expect(time.result.candidateMs).toBeGreaterThan(0);
      const repeatedWork = mod.repeatedWorkClaim({
        claim: 'no duplicate work', baseline: mod.repeatedWorkRecord({ counts: { reads: 3, parses: 3 }, operationRef: 'op:packed-layout-baseline' }),
        candidate: mod.repeatedWorkRecord({ counts: { reads: 3, parses: 3 }, operationRef: 'op:packed-layout-candidate' }),
      });
      expect(repeatedWork.status).toBe('measured');
      const resource = mod.resourceClaim({
        claim: 'no more resource usage', baseline: mod.resourceRecord({ peakRssBytes: process.memoryUsage.rss(), cpuUserMs: 1, cpuSystemMs: 1, operationRef: 'op:packed-layout-baseline' }),
        candidate: mod.resourceRecord({ peakRssBytes: process.memoryUsage.rss(), cpuUserMs: 1, cpuSystemMs: 1, operationRef: 'op:packed-layout-candidate' }),
      });
      expect(resource.status).toBe('measured');
      const record = mod.comparisonRecord({ time, resource, repeatedWork });
      expect(record.complete).toBe(true);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});
