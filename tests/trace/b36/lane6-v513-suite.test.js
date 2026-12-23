// @test-serial: it compares measured times
// @test-size large — honest resource profile: this file drives the REAL test-batches runner
// (runSuite spawns real vitest subprocesses per batch, measured >10 s/file wall — b34
// m-measured-* convention, integration-shaped, never unit)
// Batch-36 lane 6 — the V5-13 test-resource-control rows, cured by the REAL
// template_project/.claude/ukit/index/test-batches.mjs runSuite over real repo test files:
// baseline = one batch per file (3 real sequential vitest subprocesses), candidate = one batch
// (1 real vitest subprocess), 2 real samples per side, no weakened coverage.
import { describe, expect, it } from 'vitest';
import {
  SUITE_FILES, expectGapTie, ledgerRow, sentenceOf, sha16, suiteDrive,
} from './lane6-helpers.mjs';

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-36 lane 6 — V5-13 (measured test resource controls over the real runSuite runner)', () => {
  it('V5-13:141 — "Establish the current implementation and expected effect of actual runner, fixture allocation, and subprocess scheduling."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-13', '141');
    expectGapTie('V5-13', '141', 'V5-13:141 gap names the measured resource controls the drive records');
    const su = await suiteDrive();
    // Actual runner: the real shipped runSuite verdict is PASS on both sides.
    expect(su.verdicts.baseline).toBe('PASS');
    expect(su.verdicts.candidate).toBe('PASS');
    expect(su.files).toEqual(SUITE_FILES);
    expect(su.fixtureBytes).toBeGreaterThan(0);
    // Subprocess scheduling: real batches planned AND completed (3 per-file batches vs 1 batch).
    expect(su.batches.baseline.planned).toBe(3);
    expect(su.batches.baseline.completed).toBe(3);
    expect(su.batches.baseline.incomplete).toEqual([]);
    expect(su.batches.candidate.planned).toBe(1);
    expect(su.batches.candidate.completed).toBe(1);
    expect(su.batches.candidate.notRun).toEqual([]);
    // The real per-batch detail records each real child with its wall time and peak RSS.
    expect(su.batchDetail.baseline.length).toBe(3);
    expect(su.batchDetail.candidate.length).toBe(1);
    expect(su.batchDetail.baseline.every((d) => d.complete === true && d.durationMs > 0)).toBe(true);
    // Fixture allocation: the real runner reported the same real fixture on both sides.
    expect(su.record.complete).toBe(true);
    expect(su.record.gates.resourceUsage.status).toBe('measured');
    expect(su.record.gates.resourceUsage.baselineRef).toContain('op:suite-baseline');
    expect(su.record.gates.resourceUsage.candidateRef).toContain('op:suite-candidate');
    // Actual host memory measured by the shipped helper.
    expect(su.memory.availableMb).toBeGreaterThan(0);
  });

  it('V5-13:214 — "Establish shorter verified developer or suite time without weakened coverage as observable proof for this workstream on the candidate it affects."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-13', '214');
    expectGapTie('V5-13', '214', 'V5-13:214 gap names the measured resource controls the drive records');
    const su = await suiteDrive();
    // Shorter: the elapsed-time gate measured the candidate faster over real samples.
    expect(su.timeClaim.status).toBe('measured');
    expect(su.timeClaim.result.verdict).toBe('faster');
    expect(su.timeClaim.result.candidateMs).toBeLessThan(su.timeClaim.result.baselineMs);
    expect(su.totalsMs.candidate).toBeLessThan(su.totalsMs.baseline);
    // Without weakened coverage: the same files, the same reported case count, zero failures.
    expect(su.counts.baseline.passed).toBe(su.counts.candidate.passed);
    expect(su.counts.baseline.reported).toBe(su.counts.candidate.reported);
    expect(su.counts.baseline.failed).toBe(0);
    expect(su.counts.candidate.failed).toBe(0);
    // Observable proof through the shipped gates: fewer vitest subprocesses for the same work.
    expect(su.repeatedWork.status).toBe('measured');
    expect(su.repeatedWork.verdict).toBe('less-duplicate-work');
    expect(su.repeatedWork.rows.some((r) => r.op === 'vitestSubprocesses' && r.baseline === 3 && r.candidate === 1)).toBe(true);
    expect(su.record.gates.elapsedTime.result.verdict).toBe('faster');
  });
});
