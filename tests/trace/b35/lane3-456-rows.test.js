// @test-size small
// Batch-35 lane 3 — the 456 family (measure time, resource effects, context volume, duplicate
// work) driving tests, one literal it() per row. Every case: master-sentence identity
// (sha256 16-hex prefix === ledger textSha), flip-safe gap tie, and the REAL domain drive
// (tests/trace/b35/lane3-helpers.mjs). Real numbers only; structural assertions.
import { describe, expect, it } from 'vitest';
import {
  expectGapTie, ledgerRow, resumeDrive, sha16, sentenceOf, stopGuardDrive,
} from './lane3-helpers.mjs';

// One assertion block over the 456 sentence's four clause families, driven by a real record.
const expectMeasured = (label, content, { contextVolume = null } = {}) => {
  expect(content.kind).toBe('measured-comparison-record');
  // time
  const gates = content.record.gates;
  expect(gates.elapsedTime.status, `${label}: time is measured`).toBe('measured');
  const totals = content.totalsMs ?? { baseline: gates.elapsedTime.result.baselineMs, candidate: gates.elapsedTime.result.candidateMs };
  expect(totals.baseline, `${label}: real baseline elapsed`).toBeGreaterThan(0);
  expect(totals.candidate, `${label}: real candidate elapsed`).toBeGreaterThan(0);
  // resource effects
  expect(gates.resourceUsage.status, `${label}: resource effects are measured`).toBe('measured');
  expect(content.resource.candidate.peakRssBytes, `${label}: real candidate peak RSS`).toBeGreaterThan(0);
  expect(content.resource.candidate.cpuUserMs, `${label}: real candidate user CPU`).toBeGreaterThanOrEqual(0);
  // duplicate work
  expect(gates.repeatedWork.status, `${label}: duplicate work is measured`).toBe('measured');
  expect(content.repeatedWork.candidate.counts, `${label}: real duplicate-work counts`).toBeTruthy();
  // context volume
  const cv = contextVolume ?? content.contextVolume;
  expect(cv, `${label}: context volume is recorded`).toBeTruthy();
  // the comparison record itself is complete through the shipped gates
  expect(content.record.complete).toBe(true);
};

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-35 lane 3 — 456 family (measure time, resource effects, context volume, duplicate work)', () => {
  it('V5-08:456 — "Measure time, resource effects, context volume, or duplicate work when relevant to this change." (recovery)', { timeout: 180_000 }, async () => {
    assertRowIdentity('V5-08', '456');
    expectGapTie('V5-08', '456', 'V5-08:456 gap names the missing recovery measurement');
    const { content } = await resumeDrive();
    expectMeasured('V5-08:456', content);
    expect(content.domain).toBe('resume-recovery');
    expect(content.contextVolume.planStateBytes).toBeGreaterThan(0);
    expect(content.contextVolume.missionId).toMatch(/^M-/);
    expect(content.record.gates.elapsedTime.result.verdict).toBeTruthy();
  });

  it('V5-09:456 — "Measure time, resource effects, context volume, or duplicate work when relevant to this change." (STOP guard)', { timeout: 180_000 }, async () => {
    assertRowIdentity('V5-09', '456');
    expectGapTie('V5-09', '456', 'V5-09:456 gap names the missing STOP-guard measurement');
    const { content } = await stopGuardDrive();
    expectMeasured('V5-09:456', content);
    expect(content.domain).toBe('stop-guard-handling');
    expect(content.contextVolume).toBeTruthy();
    expect(content.acceptance.decision).toBe('deny');
    expect(content.record.gates.elapsedTime.result.verdict).toBeTruthy();
  });

});
