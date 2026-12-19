// @test-size medium
// Lane M (batch 34) — driving test for the V5-11:040 audited cure: the resource-usage and
// repeated-work claim gates in scripts/bench/speed-compare.mjs. Until batch 34 the comparator
// gated only elapsed time (speedClaim compares samplesMs); the audited gap demanded
// "a resource-usage claim and a repeated-work claim ... comparable-baseline gate in
// scripts/bench/speed-compare.mjs". This test drives the REAL comparator module (imported here —
// the shipped script, not a copy) over a REAL measured workload:
//
//   baseline side  — a child process that reads a set of real tracked repo files once per pass with
//                    no cache: every pass re-reads every file, so the redundant re-read count is
//                    real and > 0.
//   candidate side — the identical child driver with an in-memory cache: each file is read exactly
//                    once, the redundant re-read count is 0.
//
// Each sample is its own child process (per-side resource isolation: process-lifetime maxRSS cannot
// be split between two sides of one process); the child reports its own counts and its own
// process.resourceUsage(), the parent measures the wall time around the child. The three claim
// gates (speedClaim + resourceClaim + repeatedWorkClaim) compose into the real comparisonRecord,
// and the output record must carry every gate with real measured values — the honest verdicts
// (which side is slower, which side does more duplicate work) follow the recorded numbers, they
// are never assumed. The unit part proves the gates' refusal teeth: a missing resource field, an
// uncounted operation, a missing gate input, and the maxRSS kilobytes-to-bytes normalization.
//
// Cases: 6. No hardcoded ms anywhere — structural assertions only.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  baselineRecord, captureResource, comparisonRecord, fairComparison, repeatedWorkClaim,
  repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK = 'read-workload-complete';
const PASSES = 4;
const FILE_COUNT = 60;

// real tracked code files as the measured workload input (existence-filtered; a fresh clone works)
const workloadFiles = execFileSync('git', ['ls-files', '*.mjs', '*.js'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter((p) => p.startsWith('template_project/') && fs.existsSync(path.join(ROOT, p)))
  .slice(0, FILE_COUNT);
if (workloadFiles.length < 10) throw new Error('not enough tracked files for the measured read workload');

// The child driver: BOTH sides execute this identical script; the cache side is selected by env
// only. It reads real repo files, counts its own reads, and reports process.resourceUsage().
const readDriver = `
(async () => {
  const fs = require('node:fs');
  const files = JSON.parse(process.env.B34_FILES);
  const passes = ${PASSES};
  const cache = process.env.B34_CACHE === '1' ? new Map() : null;
  let reads = 0;
  for (let p = 0; p < passes; p++) {
    for (const f of files) {
      if (cache && cache.has(f)) continue;
      fs.readFileSync(f, 'utf8');
      reads++;
      if (cache) cache.set(f, true);
    }
  }
  process.stdout.write(JSON.stringify({ reads, distinctFiles: files.length, passes, resourceUsage: process.resourceUsage() }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

const runReadChild = (cached) => {
  const r = execFileSync(process.execPath, ['-e', readDriver], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, B34_CACHE: cached ? '1' : '0', B34_FILES: JSON.stringify(workloadFiles.map((p) => path.join(ROOT, p))) },
  });
  const out = JSON.parse(r);
  if (!out || !out.resourceUsage) throw new Error('the read child recorded no resource usage');
  return out;
};

// side fingerprints: sha256 over the actual measured side (the identical driver code + its cache
// mode), so every provenance carries a real sha256 fingerprint
const fp = (cached) => createHash('sha256').update(`${readDriver}:${cached ? 'cached' : 'uncached'}`).digest('hex');

const rec = (cached, samplesMs, opRef) => baselineRecord({
  workload: {
    command: `read ${workloadFiles.length} real tracked repo files x ${PASSES} passes (one child process per sample)`,
    testScope: 'template_project tracked code files (real repo tree)',
    inputFixture: `${workloadFiles.length} real tracked .mjs/.js files read as utf8`,
    outputObligations: [`every file read ${PASSES} times (candidate may serve repeats from its cache)`, 'redundant re-reads counted by the child itself', 'resource usage captured via process.resourceUsage() in the child'],
  },
  selectedChecks: [CHECK],
  acceptedEvidence: [{ check: CHECK, ref: 'tests/trace/b34/m-measured-comparator-gates.test.js' }],
  provenance: { commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), candidate: fp(cached) },
  cacheState: 'warm',
  host: { platform: process.platform, arch: process.arch, node: process.version },
  config: { fixture: 'real tracked repo files' },
  samplesMs,
  operationRef: opRef,
});

describe('b34 lane M — speed-compare claim gates (V5-11:040 cure) over the real read workload', () => {
  it('the real comparator records a complete comparison: elapsed time, resource usage and repeated work gates all measured over a real read workload', () => {
    const samples = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    for (let i = 0; i < 3; i++) {
      for (const [side, cached] of [['baseline', false], ['candidate', true]]) {
        const t0 = performance.now();
        const child = runReadChild(cached);
        samples[side].push(performance.now() - t0);
        children[side].push(child);
      }
    }
    const medianChild = (side) => {
      const idx = samples[side].map((v, i) => [v, i]).sort((a, b) => a[0] - b[0])[Math.floor(samples[side].length / 2)][1];
      return children[side][idx];
    };
    const baseChild = medianChild('baseline');
    const candChild = medianChild('candidate');

    // repeated work: the children counted their own reads — real redundant re-reads on the
    // uncached side, zero on the cached side, same counter keys
    expect(baseChild.reads, 'the uncached baseline re-read every file every pass').toBe(workloadFiles.length * PASSES);
    expect(candChild.reads, 'the cached candidate read each file exactly once').toBe(workloadFiles.length);
    const work = {
      baseline: repeatedWorkRecord({ counts: { redundantReReads: baseChild.reads - baseChild.distinctFiles, fileReads: baseChild.reads }, operationRef: 'op:baseline-read-uncached' }),
      candidate: repeatedWorkRecord({ counts: { redundantReReads: candChild.reads - candChild.distinctFiles, fileReads: candChild.reads }, operationRef: 'op:candidate-read-cached' }),
    };
    expect(work.baseline.counts.redundantReReads, 'the baseline did redundant re-reads').toBeGreaterThan(0);
    expect(work.candidate.counts.redundantReReads, 'the candidate did no redundant re-reads').toBe(0);

    // resource usage: per-side, captured in the child's own process via process.resourceUsage()
    const resource = {
      baseline: captureResource('op:baseline-read-uncached', { resourceUsage: baseChild.resourceUsage }),
      candidate: captureResource('op:candidate-read-cached', { resourceUsage: candChild.resourceUsage }),
    };
    expect(resource.baseline.peakRssBytes, 'a real baseline peak RSS').toBeGreaterThan(0);
    expect(resource.baseline.cpuUserMs, 'a real baseline CPU time').toBeGreaterThan(0);
    expect(resource.candidate.peakRssBytes, 'a real candidate peak RSS').toBeGreaterThan(0);

    // elapsed time: real samples on both sides through the established harness
    const baselineRec = rec(false, samples.baseline, 'op:baseline-read-uncached');
    const candidateRec = rec(true, samples.candidate, 'op:candidate-read-cached');
    expect(fairComparison(baselineRec, candidateRec).fair, 'the comparison is fair at the same workload').toBe(true);
    const claim = speedClaim({ claim: 'the cached reader is faster than the uncached reader at the same workload', baseline: baselineRec, candidate: candidateRec });
    expect(claim.status, 'the elapsed-time gate is measured').toBe('measured');
    expect(['faster', 'slower', 'equal'], 'a real measured verdict').toContain(claim.result.verdict);
    const expectFaster = claim.result.candidateMs < claim.result.baselineMs;
    expect(claim.result.verdict, 'the verdict matches the recorded medians').toBe(expectFaster ? 'faster' : claim.result.candidateMs > claim.result.baselineMs ? 'slower' : 'equal');

    // the three gates compose into the real comparison output record, complete
    const resourceResult = resourceClaim({ claim: 'resource usage at the same workload', baseline: resource.baseline, candidate: resource.candidate });
    const workResult = repeatedWorkClaim({ claim: 'duplicate work at the same workload', baseline: work.baseline, candidate: work.candidate });
    const record = comparisonRecord({ time: claim, resource: resourceResult, repeatedWork: workResult });
    expect(record.kind, 'the output record kind').toBe('measured-comparison-record');
    expect(Object.keys(record.gates).sort(), 'all three claim gates present in the output record').toEqual(['elapsedTime', 'repeatedWork', 'resourceUsage']);
    expect(record.complete, 'the comparison record is complete (no open gate hidden)').toBe(true);
    for (const name of ['elapsedTime', 'resourceUsage', 'repeatedWork']) {
      expect(record.gates[name].status, `${name} gate measured`).toBe('measured');
    }
    expect(record.gates.repeatedWork.verdict, 'the repeated-work verdict follows the recorded totals').toBe('less-duplicate-work');
    expect(record.gates.repeatedWork.totals.candidate, 'the candidate total is exactly its one read per file (no redundant re-reads)').toBe(workloadFiles.length);
    expect(record.gates.repeatedWork.totals.candidate, 'the candidate does strictly less duplicate work than the baseline').toBeLessThan(record.gates.repeatedWork.totals.baseline);
  }, 60_000);

  it('the resource gate refuses a side without a real measurement and the record refuses to hide an open gate', () => {
    const full = resourceRecord({ peakRssBytes: 1024 * 1024, cpuUserMs: 5, cpuSystemMs: 1, operationRef: 'op:x' });
    expect(resourceClaim({ claim: 'x', baseline: full, candidate: null }), 'no candidate measurement -> open with prerequisite').toMatchObject({ status: 'open', gate: 'resource-usage' });
    // a record-shaped side with an unmeasured field (built outside resourceRecord, which refuses
    // NaN itself) is named by the claim gate, never defaulted
    const half = { peakRssBytes: 1024 * 1024, cpuUserMs: Number.NaN, cpuSystemMs: 1, operationRef: 'op:y' };
    const r = resourceClaim({ claim: 'x', baseline: full, candidate: half });
    expect(r.status, 'an unmeasured field is named, never defaulted').toBe('open');
    expect(r.prerequisite).toContain('cpuUserMs');
    // the output record carries the open gate honestly
    const claim = { status: 'measured', result: { verdict: 'equal' } };
    const record = comparisonRecord({ time: claim, resource: r, repeatedWork: { status: 'measured', rows: [], totals: { baseline: 0, candidate: 0 }, verdict: 'equal' } });
    expect(record.complete, 'an open resource gate makes the record incomplete').toBe(false);
    expect(record.gates.resourceUsage.status).toBe('open');
    expect(record.gates.resourceUsage.prerequisite).toBeTruthy();
    expect(() => comparisonRecord({ time: claim, resource: r }), 'a missing gate input is a construction error, not a silent default').toThrow(/repeated-work gate/);
  });

  it('the repeated-work gate refuses sides that counted different operations', () => {
    const a = repeatedWorkRecord({ counts: { redundantReReads: 3, fileReads: 9 }, operationRef: 'op:a' });
    const b = repeatedWorkRecord({ counts: { redundantReReads: 0 }, operationRef: 'op:b' });
    const r = repeatedWorkClaim({ claim: 'x', baseline: a, candidate: b });
    expect(r.status).toBe('open');
    expect(r.prerequisite).toContain('fileReads');
    expect(repeatedWorkClaim({ claim: 'x', baseline: a, candidate: null }).prerequisite, 'no candidate counts -> open').toContain('BOTH sides');
  });

  it('resourceRecord refuses missing or negative resource fields (a missing measurement stays UNKNOWN, never 0)', () => {
    expect(() => resourceRecord({ peakRssBytes: -1, cpuUserMs: 1, cpuSystemMs: 1, operationRef: 'op:x' })).toThrow(/peakRssBytes/);
    expect(() => resourceRecord({ cpuUserMs: 1, cpuSystemMs: 1, operationRef: 'op:x' })).toThrow(/peakRssBytes/);
    expect(() => resourceRecord({ peakRssBytes: 1, cpuUserMs: 1, cpuSystemMs: 1 })).toThrow(/operationRef/);
    expect(() => captureResource('op:x', { resourceUsage: {} })).toThrow(/process\.resourceUsage/);
  });

  it('captureResource normalizes the process.resourceUsage() maxRSS kilobytes to bytes and microsecond CPU times to ms', () => {
    const ru = { maxRSS: 500_000, userCPUTime: 1_500_000, systemCPUTime: 250_000 };
    const r = captureResource('op:x', { resourceUsage: ru });
    expect(r.peakRssBytes, 'maxRSS kilobytes -> bytes').toBe(500_000 * 1024);
    expect(r.cpuUserMs, 'userCPUTime microseconds -> ms').toBe(1500);
    expect(r.cpuSystemMs, 'systemCPUTime microseconds -> ms').toBe(250);
    expect(r.kind).toBe('resource-usage');
    expect(r.operationRef).toBe('op:x');
  });

  it('the gates live in the real shipped comparator module (scripts/bench/speed-compare.mjs), not a copy', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/bench/speed-compare.mjs'), 'utf8');
    for (const name of ['resourceRecord', 'captureResource', 'resourceClaim', 'repeatedWorkRecord', 'repeatedWorkClaim', 'comparisonRecord']) {
      expect(src).toContain(`export function ${name}`);
    }
    // the comparator module imported by this test IS that file
    expect(path.resolve(import.meta.dirname, '../../../scripts/bench/speed-compare.mjs')).toBe(path.join(ROOT, 'scripts/bench/speed-compare.mjs'));
  });
});
