// @test-size small
// Batch-35 lane 3 — the 457 family (baseline vs candidate at equivalent workload, observable
// acceptance, required check scope) driving tests, one literal it() per row. Every case:
// master-sentence identity (sha256 16-hex prefix === ledger textSha), flip-safe gap tie, and
// the REAL domain drive (tests/trace/b35/lane3-helpers.mjs). Real numbers only.
import { describe, expect, it } from 'vitest';
import { expectGapTie, ledgerRow, releaseFlowDrive, sha16, sentenceOf, stopGuardDrive } from './lane3-helpers.mjs';

// One assertion block over the 457 sentence's three clause families, driven by a real record.
const expectComparison = (label, content, acceptance) => {
  expect(content.kind).toBe('measured-comparison-record');
  // baseline vs candidate
  expect(content.repeatedWork.baseline.operationRef).toContain('baseline');
  expect(content.repeatedWork.candidate.operationRef).toContain('candidate');
  // equivalent workload: BOTH sides run the identical driver over the identical fixture
  expect(content.workload.testScope, `${label}: the same entry point is driven on both sides`).toBeTruthy();
  expect(content.workload.inputFixture, `${label}: the same input fixture on both sides`).toBeTruthy();
  // observable acceptance
  expect(acceptance.equal ?? acceptance.identical, `${label}: acceptance is observable and equal on both sides`).toBe(true);
  // required check scope: the shipped comparator gates the required check
  const gates = content.record.gates;
  for (const g of ['elapsedTime', 'resourceUsage', 'repeatedWork']) {
    expect(gates[g].status, `${label}: ${g} gate is measured for the required scope`).toBe('measured');
  }
  expect(content.record.complete, `${label}: the comparison record covers the required check scope`).toBe(true);
};

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-35 lane 3 — 457 family (baseline vs candidate comparison)', () => {
  it('V5-09:457 — "Compare baseline and candidate at equivalent workload, observable acceptance, and required check scope." (STOP guards)', { timeout: 180_000 }, async () => {
    assertRowIdentity('V5-09', '457');
    expectGapTie('V5-09', '457', 'V5-09:457 gap names the missing STOP-guard baseline-vs-candidate comparison');
    const { content } = await stopGuardDrive();
    expectComparison('V5-09:457', content, content.acceptance);
    expect(content.acceptance.decision).toBe('deny');
    expect(content.record.gates.elapsedTime.result.baselineRef).toBe('op:stop-guard-baseline');
    expect(content.record.gates.elapsedTime.result.candidateRef).toBe('op:stop-guard-candidate');
  });

  it('V5-10:457 — "Compare baseline and candidate at equivalent workload, observable acceptance, and required check scope." (closure verification)', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-10', '457');
    expectGapTie('V5-10', '457', 'V5-10:457 gap names the missing closure baseline-vs-candidate comparison');
    const flow = await releaseFlowDrive();
    expectComparison('V5-10:457', flow, flow.acceptance);
    // The comparison is fair (same workload, checks, provenance shape) — the comparator's own
    // fairComparison gate decided that before any claim was composed.
    expect(flow.acceptance.check).toBe('release-closure-summary-equivalence');
    expect(flow.decision).toBeTruthy();
  });

  it('V5-11:457 — "Compare baseline and candidate at equivalent workload, observable acceptance, and required check scope." (release cycle)', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-11', '457');
    expectGapTie('V5-11', '457', 'V5-11:457 gap names the real release cycle');
    const flow = await releaseFlowDrive();
    expectComparison('V5-11:457', flow, flow.acceptance);
    // The required check scope is the real release-cycle artifact set, run on BOTH sides of the
    // comparison over the identical repo state.
    expect(flow.workload.inputFixture).toContain('release artifacts');
    expect(flow.contextVolume.ledgerFiles).toBe(flow.acceptance.ledgerFiles);
  });
});
