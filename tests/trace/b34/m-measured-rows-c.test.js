// @test-size small
// Lane M (batch 34, measured-comparison lane) — per-row evidence cases for the family 456 rows
// (8 rows: V5-04/07/08/09/10/14/15/17). One LITERAL single-quoted/double-quoted it() per row
// (byte-exact titles — the lane never writes backtick titles, so the m-rows refs cite them
// mechanically) pinning the row's identity: the ledger row exists with the family's
// master-sentence textSha (identity by textSha, never by row id alone), the row's OWN recorded gap
// names the proof shape the shared real drive records for it (flip-safe: asserted only while the
// row is partial — a flipped row carries its tie in the committed closure record), and the shared
// drive content covers EVERY clause of the master sentence "Measure time, resource effects,
// context volume, or duplicate work when relevant to this change." (assertFamilyClauses over the
// real drive: elapsed samples/totals, per-side peak RSS + CPU time, measured context volume (input
// fixture bytes + generated index bytes per side), and the duplicate-work counters through the
// batch-34 repeated-work gate).
//
// These cases produce the evidence; row closure happens ONLY later via the auditor-gated apply
// script — this file does not flip the ledger and never claims a closure.
import { describe, expect, it } from 'vitest';
import {
  MEASURED_SENTENCES, assertFamilyClauses, expectGapTie,
  ledgerRow, measuredComparisonContent, sha16,
} from './m-measured-helpers.mjs';

const ID = '456';
const SENT = MEASURED_SENTENCES[ID];
const TIE = {
  'V5-04': 'no recorded evidence artifact yet',
  'V5-07': 'no measurement of resource, context volume or duplicate work',
  'V5-08': 'No measurement of time, resource, context volume or duplicate work for recovery',
  'V5-09': 'no measurement of STOP-guard time/resource effect',
  'V5-10': 'no measurement for closure checks',
  'V5-14': 'no measured before/after run at equivalent workload',
  'V5-15': 'no measured before/after run at equivalent workload',
  'V5-17': 'measurement record of time/resource/context effects',
};
// the shared real drive, memoized once per process (the per-row it()s await the same drive)
let cache = null;
const drive = async () => (cache ??= await measuredComparisonContent());
const evidenceRow = async (w) => {
  const row = ledgerRow(w, ID);
  expect(sha16(SENT), `${w}:${ID} sentence identity by textSha`).toBe(row.textSha);
  expectGapTie(w, ID, TIE[w], `${w}:${ID} ledger gap names its proof shape`);
  return assertFamilyClauses(ID, await drive(), `${w}:${ID}`);
};

describe('b34 lane M — family 456 per-row evidence (measured-comparison, 8 rows)', () => {
  it("[V5-04:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-04');
  }, 120_000);
  it("[V5-07:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-07');
  }, 120_000);
  it("[V5-08:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-08');
  }, 120_000);
  it("[V5-09:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-09');
  }, 120_000);
  it("[V5-10:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-10');
  }, 120_000);
  it("[V5-14:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-14');
  }, 120_000);
  it("[V5-15:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-15');
  }, 120_000);
  it("[V5-17:456] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (time, resource effects, context volume, duplicate work) is covered by the measured content", async () => {
    await evidenceRow('V5-17');
  }, 120_000);
});
