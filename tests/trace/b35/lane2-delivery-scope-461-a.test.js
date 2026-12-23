// @test-size medium — honest resource profile: every case drives the REAL generator entry point
// (scripts/release/delivery-scope-determination.mjs) as a subprocess against the ALREADY-PUBLISHED
// 5.2.78 candidate; everything else in-process over temp dirs.
//
// b35 lane 2, family 461 rows part A (pool-plan §Lane 2): V5-01:461, V5-12:461, V5-14:461 —
// "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5
// integration task or is the final authorized delivery scope." (textSha f8605e2fb4f6ed1a,
// re-verified against docs/release/v5-trace/V5-xx.json row textSha at write time).
//
// TWO-PHASE gate (same handling as batch-34's :461 rows): these tests run GREEN NOW against the
// published 5.2.78 candidate; the rows record keep-partial-with-gated-basis at pre-ship apply and
// flip post-publish, because publishGate.required = true binds every 461 closure to the batch's own
// published candidate (5.2.79) supplying the real published version + candidate fingerprint.
//
// Clause coverage per row (every clause of the exact master sentence):
//   [Applicable npm delivery]   — the record names @ngockhoale/ukit and the generator SHIPS in the
//                                 npm package (pack contents bound in lane2-pack-binding.test.js);
//   Determine whether …         — the determination is RECORDED per slice (a machine-checkable
//                                 ukit-delivery-scope-determination/1 entry, driven both ways);
//   still part of the open v5 integration task — the default determination is carried-forward and
//                                 the reason names the open v5 integration task;
//   or is the final authorized delivery scope  — the owner --final flag flips the SAME slice to
//                                 final-delivery with the final-authorized reason (real subprocess).
// Plus the gap cures: per-slice entry tied to the published version + candidate fingerprint in
// EVERY entry, evidence pointers, publishGate.required = true, and the 4 REAL registry-consumer
// records (5.2.77 → 5.2.78 upgrade + fresh modes, simple/spaced layouts).
// Cases: 4 (1 generator-contract case + 3 per-row cases).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PUBLISHED_CANDIDATE, PUBLISHED_VERSION, ROOT, SENTENCES,
  expectConsumerEvidenceSet, expectSentenceIdentity, finalGeneratorRecord, generatorRecord, makeTmpTracker,
  publishDecision, runGenerator,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

describe('b35 lane 2, family 461 part A — the recorded delivery-scope determination tied to the published candidate (V5-01, V5-12, V5-14)', () => {
  it('461 generator contract: the ukit-delivery-scope-determination/1 record carries one entry per V5 slice, publishGate.required = true, and refuses invalid scope input', () => {
    const record = generatorRecord(tmp);
    expect(record.schema, 'the record declares the delivery-scope schema').toBe('ukit-delivery-scope-determination/1');
    expect(record.package, 'the record names the npm-delivered package').toBe('@ngockhoale/ukit');
    expect(record.version, 'the record is tied to the published version').toBe(PUBLISHED_VERSION);
    expect(record.candidate, 'the record is tied to the published candidate fingerprint').toBe(PUBLISHED_CANDIDATE);
    expect(record.integrationTask, 'the determination names the open v5 integration task').toContain('open v5 integration');
    expect(record.slices, 'one entry per V5 workstream slice').toHaveLength(20);
    expect(record.counts, 'the counts reflect the carried-forward default').toEqual({ total: 20, carriedForward: 20, finalDelivery: 0 });
    expect(record.publishGate.required, 'publishGate.required is true — a 461 closure completes only on the batch real publish').toBe(true);
    expect(record.publishGate.note, 'the gate note names the apply/verify order').toContain('apply/verify order');
    // invalid scope input refuses — never a silently wrong record (real subprocess refusals)
    const badVersion = runGenerator(['--version', 'bogus', '--candidate', PUBLISHED_CANDIDATE]);
    expect(badVersion.status, 'a bogus version refuses with exit 2').toBe(2);
    expect(badVersion.stderr, 'the refusal is loud').toContain('REFUSED');
    const badCandidate = runGenerator(['--version', PUBLISHED_VERSION, '--candidate', 'nothex']);
    expect(badCandidate.status, 'a non-hex candidate refuses with exit 2').toBe(2);
    expect(badCandidate.stderr).toContain('REFUSED');
  });

  // Shared per-row drive: the real generator subprocess, driven BOTH ways (default carried-forward
  // and owner --final), asserting every clause of the exact master sentence for this slice.
  const drive461 = (ws) => {
    expectSentenceIdentity(ws, '461');
    expect(expect.getState().currentTestName, `${ws}:461 the it() title carries the exact master sentence`).toContain(SENTENCES['461']);
    const decision = publishDecision();
    // (a) [Applicable npm delivery]: the determination is recorded for the npm-delivered package
    //     and tied to the REAL published candidate (the one the publish decision recorded).
    const record = generatorRecord(tmp);
    expect(record.package).toBe('@ngockhoale/ukit');
    expect(record.version, `${ws}:461 the record is tied to the published version`).toBe(decision.version);
    expect(record.candidate, `${ws}:461 the record is tied to the published candidate fingerprint`).toBe(decision.candidate);
    const entry = record.slices.find((e) => e.workstream === ws);
    expect(entry, `${ws}:461 the record carries this workstream's slice entry`).toBeTruthy();
    // (b) Determine whether … still part of the open v5 integration task: the determination is
    //     RECORDED and its default scope is carried-forward into the open v5 integration task.
    expect(['carried-forward', 'final-delivery'], `${ws}:461 the recorded determination is one of the two scopes`).toContain(entry.determination);
    expect(entry.determination, `${ws}:461 the verified slice is recorded as still part of the open v5 integration task (default)`).toBe('carried-forward');
    expect(entry.reason, `${ws}:461 the recorded reason names the open v5 integration task`).toContain('open v5 integration task');
    // (c) or is the final authorized delivery scope: the owner --final flag flips the SAME slice
    //     through the REAL subprocess — both horns of the disjunction are drivable, not prose.
    const finalRecord = finalGeneratorRecord(tmp, ws);
    const finalEntry = finalRecord.slices.find((e) => e.workstream === ws);
    expect(finalEntry.determination, `${ws}:461 the owner final flag records the slice as the final authorized delivery scope`).toBe('final-delivery');
    expect(finalEntry.reason, `${ws}:461 the final reason names the final authorized delivery scope`).toContain('final authorized delivery scope');
    expect(finalRecord.counts.finalDelivery, `${ws}:461 exactly the flagged slice flipped`).toBe(1);
    expect(finalRecord.counts.carriedForward).toBe(19);
    // (d) candidate binding in EVERY entry + evidence pointers resolving to real files.
    for (const e of record.slices) {
      expect(e.version, `${ws}:461 every entry carries the published version`).toBe(PUBLISHED_VERSION);
      expect(e.candidate, `${ws}:461 every entry carries the candidate fingerprint`).toBe(PUBLISHED_CANDIDATE);
      expect(e.evidence.item, `${ws}:461 every entry names its 461 item`).toBe(`${e.workstream}:461`);
      expect(fs.existsSync(path.join(ROOT, e.evidence.closure)), `${ws}:461 every entry's evidence pointer resolves in the repo`).toBe(true);
      expect(fs.existsSync(path.join(ROOT, e.evidence.drivingTest)), `${ws}:461 every entry cites a real driving test`).toBe(true);
    }
    // (e) the publish gate stays required — the flip is the batch's real publish.
    expect(record.publishGate.required, `${ws}:461 publishGate.required = true on the record`).toBe(true);
    // (f) the gap's cure — registry/consumer evidence for this delivery step is RECORDED: the four
    //     real 5.2.78 consumer records (upgrade 5.2.77→5.2.78 + fresh, simple + spaced layouts).
    expectConsumerEvidenceSet(`${ws}:461`);
  };

  it('[V5-01:461] "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive461('V5-01'), 60_000);
  it('[V5-12:461] "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive461('V5-12'), 60_000);
  it('[V5-14:461] "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive461('V5-14'), 60_000);
});
