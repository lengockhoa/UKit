// @test-size medium — honest resource profile: every row case drives the REAL generator entry point
// (scripts/release/delivery-scope-determination.mjs) as a subprocess against the ALREADY-PUBLISHED
// 5.2.78 candidate; the shared case reads the recorded release artifacts in-process.
//
// b35 lane 2, family 462 rows (pool-plan §Lane 2): V5-01:462, V5-12:462, V5-14:462, V5-15:462,
// V5-18:462, V5-19:462 — "Carry current candidate and proof forward to the v5 release when related
// required work is still being integrated." (textSha cb840ff2c5a5d109, re-verified against the
// ledger at write time).
//
// Clause coverage per row (every clause of the exact master sentence):
//   Carry current candidate forward  — the publish decision, the review receipt and the generator
//                                      record all bind the SAME candidate fingerprint b3409efe…,
//                                      and EVERY record entry carries it;
//   and proof forward                — the proof travels with it: verification passed (15 phases,
//                                      resultSha256), the independent APPROVED receipt, and the
//                                      evidence pointer in every record entry;
//   to the v5 release                — the recorded release action is real (npm publish, dryRun
//                                      false, channel latest, tag v5.2.78) and the registry
//                                      consumer records show the release delivered (5.2.77 → 5.2.78);
//   when related required work is still being integrated — the default determination stays
//                                      carried-forward into the open v5 integration task (nothing
//                                      is declared final while integration continues) and the
//                                      publish gate stays required on the record.
// Two-phase gate (same as :461): green NOW against 5.2.78; rows flip post-publish via
// publishGate.required.
// Cases: 7 (1 recorded-release-chain case + 6 per-row cases).
import { afterEach, describe, expect, it } from 'vitest';
import {
  PUBLISHED_CANDIDATE, PUBLISHED_VERSION, SENTENCES,
  consumerEvidenceDocs, expectConsumerRecordContract, expectSentenceIdentity, generatorRecord,
  makeTmpTracker, publishDecision, reviewReceipt,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

describe('b35 lane 2, family 462 — the current candidate and proof carried forward to the v5 release', () => {
  it('462 recorded release chain: verification, review and publish decision bind the same candidate, in gate order, and the registry carries the release', () => {
    const decision = publishDecision();
    const receipt = reviewReceipt();
    expect(decision.schema, 'the publish decision declares the publish-decision schema').toBe('ukit-release-publish-decision/1');
    expect(receipt.schema, 'the review receipt declares the review-receipt schema').toBe('ukit-release-review-receipt/1');
    // one candidate across the whole chain — the "current candidate" carried forward
    expect(decision.candidate).toBe(PUBLISHED_CANDIDATE);
    expect(receipt.candidate).toBe(PUBLISHED_CANDIDATE);
    expect(decision.verified.candidate).toBe(PUBLISHED_CANDIDATE);
    // the proof carried forward: verification + independent review
    expect(decision.verified.result, 'the verification proof is a PASS').toBe('passed');
    expect(decision.verified.phases, 'the verification proof covers the 15 official phases').toBe(15);
    expect(decision.verified.resultSha256, 'the verification proof is sha256-bound').toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.verdict, 'the independent review proof is APPROVED').toBe('APPROVED');
    expect(receipt.evidence.transcriptSha256, 'the review transcript is sha256-bound').toMatch(/^[0-9a-f]{64}$/);
    // gate ordering on the recorded timestamps: verify finished → review finished → decision
    const finishedAt = Date.parse(decision.verified.finishedAt);
    const reviewedAt = Date.parse(receipt.reviewedAt);
    const decidedAt = Date.parse(decision.decidedAt);
    expect(finishedAt, 'verification finished before the review').toBeLessThan(reviewedAt);
    expect(reviewedAt, 'the review finished before the publish decision').toBeLessThan(decidedAt);
    // the release action itself: npm publish of 5.2.78 to the latest channel, tagged
    expect(decision.effect).toBe('npm publish');
    expect(decision.dryRun, 'the release was a real publish, not a dry run').toBe(false);
    expect(decision.channel).toBe('latest');
    expect(decision.source.tags, 'the release carries the v5.2.78 tag').toContain('v5.2.78');
    // the registry carries the release: all four real consumer records passed on darwin-arm64
    for (const { doc, mode, layout, file } of consumerEvidenceDocs()) {
      expectConsumerRecordContract(doc, `462 chain ${file}`, { layout, mode });
    }
  });

  const drive462 = (ws) => {
    expectSentenceIdentity(ws, '462');
    expect(expect.getState().currentTestName, `${ws}:462 the it() title carries the exact master sentence`).toContain(SENTENCES['462']);
    const decision = publishDecision();
    const receipt = reviewReceipt();
    // (a) carry current candidate forward: the generator record re-binds the SAME candidate the
    //     publish decision + review receipt recorded, in EVERY entry.
    const record = generatorRecord(tmp);
    expect(record.version, `${ws}:462 the record carries the published version forward`).toBe(PUBLISHED_VERSION);
    expect(record.candidate, `${ws}:462 the record carries the current candidate fingerprint forward`).toBe(PUBLISHED_CANDIDATE);
    expect(record.candidate, `${ws}:462 the record candidate is the publish decision's candidate`).toBe(decision.candidate);
    expect(record.candidate, `${ws}:462 the record candidate is the review receipt's candidate`).toBe(receipt.candidate);
    for (const e of record.slices) {
      expect(e.candidate, `${ws}:462 every entry carries the candidate forward`).toBe(PUBLISHED_CANDIDATE);
      expect(e.version, `${ws}:462 every entry carries the version forward`).toBe(PUBLISHED_VERSION);
    }
    // (b) and proof forward: the proof chain (verified PASS + APPROVED receipt) is recorded and the
    //     record's evidence pointer resolves in every entry.
    expect(decision.verified.result).toBe('passed');
    expect(receipt.verdict).toBe('APPROVED');
    for (const e of record.slices) {
      expect(e.evidence.closure, `${ws}:462 every entry carries the proof pointer forward`).toBeTruthy();
    }
    // (c) to the v5 release: the recorded action is a real npm publish to the latest channel and
    //     the registry consumer records show it delivered (5.2.77 → 5.2.78).
    expect(decision.effect).toBe('npm publish');
    expect(decision.dryRun).toBe(false);
    expect(decision.channel).toBe('latest');
    for (const { doc, layout, file } of consumerEvidenceDocs().filter((d) => d.mode === 'upgrade')) {
      expectConsumerRecordContract(doc, `${ws}:462 ${file}`, { layout, mode: 'upgrade' });
    }
    // (d) when related required work is still being integrated: the slice stays carried-forward
    //     into the open v5 integration task and the publish gate stays required on the record.
    const entry = record.slices.find((e) => e.workstream === ws);
    expect(entry, `${ws}:462 the record carries this workstream's slice entry`).toBeTruthy();
    expect(entry.determination, `${ws}:462 the slice is carried forward while integration continues`).toBe('carried-forward');
    expect(entry.reason, `${ws}:462 the reason names the open v5 integration task`).toContain('open v5 integration task');
    expect(record.counts.finalDelivery, `${ws}:462 nothing is declared final delivery while related work is still being integrated`).toBe(0);
    expect(record.publishGate.required, `${ws}:462 the publish gate stays required on the record`).toBe(true);
  };

  it('[V5-01:462] "Carry current candidate and proof forward to the v5 release when related required work is still being integrated." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive462('V5-01'), 60_000);
  it('[V5-12:462] "Carry current candidate and proof forward to the v5 release when related required work is still being integrated." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive462('V5-12'), 60_000);
  it('[V5-14:462] "Carry current candidate and proof forward to the v5 release when related required work is still being integrated." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive462('V5-14'), 60_000);
  it('[V5-15:462] "Carry current candidate and proof forward to the v5 release when related required work is still being integrated." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive462('V5-15'), 60_000);
  it('[V5-18:462] "Carry current candidate and proof forward to the v5 release when related required work is still being integrated." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive462('V5-18'), 60_000);
  it('[V5-19:462] "Carry current candidate and proof forward to the v5 release when related required work is still being integrated." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive462('V5-19'), 60_000);
});
