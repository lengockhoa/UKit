// @test-size medium — honest resource profile: every case drives the REAL generator entry point
// (scripts/release/delivery-scope-determination.mjs) as a subprocess against the ALREADY-PUBLISHED
// 5.2.78 candidate; everything else in-process over temp dirs.
//
// b35 lane 2, family 461 rows part B (pool-plan §Lane 2): V5-15:461, V5-18:461, V5-19:461 —
// "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5
// integration task or is the final authorized delivery scope." (textSha f8605e2fb4f6ed1a).
// Same two-phase gate, clause coverage and gap cures as part A (lane2-delivery-scope-461-a.test.js
// header): the generator contract itself is asserted once there; here every row drives its own
// slice entry both ways (carried-forward default + owner --final flip) through the real subprocess,
// asserts the candidate-binding fields in every entry, the evidence pointers, publishGate.required
// and the four real registry-consumer records for the delivery step.
// Cases: 3 per-row cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PUBLISHED_CANDIDATE, PUBLISHED_VERSION, ROOT, SENTENCES,
  expectConsumerEvidenceSet, expectSentenceIdentity, finalGeneratorRecord, generatorRecord, makeTmpTracker, publishDecision,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

describe('b35 lane 2, family 461 part B — the recorded delivery-scope determination tied to the published candidate (V5-15, V5-18, V5-19)', () => {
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
    // (b) still part of the open v5 integration task: the default determination is recorded
    //     carried-forward and its reason names the open v5 integration task.
    expect(['carried-forward', 'final-delivery'], `${ws}:461 the recorded determination is one of the two scopes`).toContain(entry.determination);
    expect(entry.determination, `${ws}:461 the verified slice is recorded as still part of the open v5 integration task (default)`).toBe('carried-forward');
    expect(entry.reason, `${ws}:461 the recorded reason names the open v5 integration task`).toContain('open v5 integration task');
    // (c) or is the final authorized delivery scope: the owner --final flag flips the SAME slice
    //     through the REAL subprocess — both horns of the disjunction are drivable, not prose.
    const finalRecord = finalGeneratorRecord(tmp, ws);
    const finalEntry = finalRecord.slices.find((e) => e.workstream === ws);
    expect(finalEntry.determination, `${ws}:461 the owner final flag records the slice as the final authorized delivery scope`).toBe('final-delivery');
    expect(finalEntry.reason, `${ws}:461 the final reason names the final authorized delivery scope`).toContain('final authorized delivery scope');
    expect(finalRecord.counts.finalDelivery).toBe(1);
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
    // (f) the gap's cure — installed-consumer/registry evidence for this delivery step is RECORDED:
    //     the four real 5.2.78 consumer records (upgrade 5.2.77→5.2.78 + fresh, simple + spaced).
    expectConsumerEvidenceSet(`${ws}:461`);
  };

  it('[V5-15:461] "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive461('V5-15'), 60_000);
  it('[V5-18:461] "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive461('V5-18'), 60_000);
  it('[V5-19:461] "[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope." — driven through the real delivery-scope generator on the published 5.2.78 candidate', () => drive461('V5-19'), 60_000);
});
