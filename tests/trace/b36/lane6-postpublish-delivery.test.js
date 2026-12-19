// @test-size medium — honest resource profile: this file drives real child processes (the real
// delivery-scope generator twice per case plus one read-only `npm view` registry probe) — b34
// m-measured-* convention: real child processes are integration-shaped, never unit-small
// Batch-36 lane 6 — the 6 POST-PUBLISH delivery rows (V5-04/V5-11/V5-13/V5-16 461/462 class).
// The 5.2.79 publish exists, so these rows are unblocked: the delivery-scope determination is
// generated against the REAL published candidate — the newest COMPLETE publish decision record
// (schema ukit-release-publish-decision/1, dryRun === false), version and candidate taken from
// the record (never assumed) — with the npm registry tie confirmed read-only.
import { describe, expect, it } from 'vitest';
import {
  deliveryScopeDrive, expectGapTie, ledgerRow, sentenceOf, sha16,
} from './lane6-helpers.mjs';

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-36 lane 6 — post-publish delivery rows (delivery scope determined against the real published candidate)', () => {
  it('V5-04:461 — "Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '461');
    expectGapTie('V5-04', '461', 'V5-04:461 gap names the publish-bound delivery determination the drive records');
    const d = await deliveryScopeDrive();
    expect(d.kind).toBe('delivery-scope-determination-record');
    expect(d.source).toBe('publish-decision-record');
    expect(d.recordFile).toContain('publish-');
    expect(d.candidateRecords).toBeGreaterThan(0);
    // Both determinations run against the real published candidate from the record.
    expect(d.version).toBeTruthy();
    expect(d.candidate).toMatch(/^[0-9a-f]{16,64}$/);
    expect(d.carried.integrationTask).toBeTruthy();
    expect(d.final.integrationTask).toBe(d.carried.integrationTask);
    // The V5-04 slice is determined in both variants.
    const carriedSlice = d.carried.slices.find((s) => s.workstream === 'V5-04');
    const finalSlice = d.final.slices.find((s) => s.workstream === 'V5-04');
    expect(carriedSlice.determination).toBe('carried-forward');
    expect(finalSlice.determination).toBe('carried-forward');
    // The registry tie: the published npm latest equals the record version.
    expect(d.registry.source).toContain('npm registry');
    expect(d.registry.version).toBe(d.version);
  });

  it('V5-04:462 — "Carry current candidate and proof forward to the v5 release when related required work is still being integrated."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '462');
    expectGapTie('V5-04', '462', 'V5-04:462 gap names the publish-bound delivery determination the drive records');
    const d = await deliveryScopeDrive();
    // Current candidate carried forward: the slice binds the record candidate.
    const slice = d.carried.slices.find((s) => s.workstream === 'V5-04');
    expect(slice.version).toBe(d.version);
    expect(slice.candidate).toBe(d.candidate);
    // And its proof forward: the b34 evidence item and driving test are carried in the slice.
    expect(slice.evidence.batch).toBe('b34');
    expect(slice.evidence.item).toBe('V5-04:461');
    expect(slice.evidence.drivingTest).toBeTruthy();
    // The related work is still integrating, so the default carries every slice forward.
    expect(d.carried.counts.carriedForward).toBe(20);
    expect(d.carried.counts.finalDelivery).toBe(0);
    // The publish gate requires regenerating this record against the published candidate at flip.
    expect(d.carried.publishGate.required).toBe(true);
  });

  it('V5-11:461 — "Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-11', '461');
    expectGapTie('V5-11', '461', 'V5-11:461 gap names the real release cycle the post-publish drive binds');
    const d = await deliveryScopeDrive();
    const slice = d.carried.slices.find((s) => s.workstream === 'V5-11');
    expect(slice.determination).toBe('carried-forward');
    expect(slice.candidate).toBe(d.candidate);
    expect(slice.evidence.item).toBe('V5-11:461');
    // And the final variant still determines the slice against the same record candidate.
    const finalSlice = d.final.slices.find((s) => s.workstream === 'V5-11');
    expect(finalSlice.determination).toBe('carried-forward');
    expect(finalSlice.candidate).toBe(d.candidate);
    expect(d.final.counts.total).toBe(20);
  });

  it('V5-13:461 — "Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-13', '461');
    expectGapTie('V5-13', '461', 'V5-13:461 gap names the real release cycle the post-publish drive binds');
    const d = await deliveryScopeDrive();
    const slice = d.carried.slices.find((s) => s.workstream === 'V5-13');
    expect(slice.determination).toBe('carried-forward');
    expect(slice.version).toBe(d.version);
    expect(slice.evidence.item).toBe('V5-13:461');
    const finalSlice = d.final.slices.find((s) => s.workstream === 'V5-13');
    expect(finalSlice.determination).toBe('carried-forward');
    expect(finalSlice.candidate).toBe(d.candidate);
    expect(d.registry.version).toBe(d.version);
  });

  it('V5-16:461 — "Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-16', '461');
    expectGapTie('V5-16', '461', 'V5-16:461 gap names the per-slice delivery artifact the drive records');
    const d = await deliveryScopeDrive();
    // Default variant: still part of the open v5 integration task.
    expect(d.carried.slices.find((s) => s.workstream === 'V5-16').determination).toBe('carried-forward');
    // Final variant: the V5-16 slice IS the final authorized delivery scope.
    const v516 = d.final.slices.find((s) => s.workstream === 'V5-16');
    expect(v516.determination).toBe('final-delivery');
    expect(v516.reason).toContain('V5-16');
    expect(d.final.counts.finalDelivery).toBe(1);
    expect(d.final.counts.carriedForward).toBe(19);
  });

  it('V5-16:462 — "Carry current candidate and proof forward to the v5 release when related required work is still being integrated."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-16', '462');
    expectGapTie('V5-16', '462', 'V5-16:462 gap names the per-slice delivery artifact the drive records');
    const d = await deliveryScopeDrive();
    // Carried forward in the default variant with the current candidate and proof.
    const carriedSlice = d.carried.slices.find((s) => s.workstream === 'V5-16');
    expect(carriedSlice.candidate).toBe(d.candidate);
    expect(carriedSlice.evidence.batch).toBe('b34');
    expect(carriedSlice.evidence.item).toBe('V5-16:461');
    expect(carriedSlice.evidence.drivingTest).toBeTruthy();
    // Delivered in the final variant against the same published candidate; every other slice
    // stays carried-forward into the open v5 integration.
    const finalSlice = d.final.slices.find((s) => s.workstream === 'V5-16');
    expect(finalSlice.candidate).toBe(d.candidate);
    expect(d.final.slices.filter((s) => s.workstream !== 'V5-16').every((s) => s.determination === 'carried-forward' && /open v5 integration task/.test(s.reason))).toBe(true);
    expect(d.final.publishGate.note).toContain('regenerate this record against the published candidate at flip time');
  });
});
