// @test-size small
// Lane M (batch 34, measured-comparison lane) — per-row evidence cases for the family 457 rows
// (10 rows: V5-02/03/04/07/08/09/10/14/15/17). One LITERAL single-quoted/double-quoted it() per
// row (byte-exact titles — the lane never writes backtick titles, so the m-rows refs cite them
// mechanically) pinning the row's identity: the ledger row exists with the family's
// master-sentence textSha (identity by textSha, never by row id alone), the row's OWN recorded gap
// names the proof shape the shared real drive records for it (flip-safe: asserted only while the
// row is partial — a flipped row carries its tie in the committed closure record), and the shared
// drive content covers EVERY clause of the master sentence "Compare baseline and candidate at
// equivalent workload, observable acceptance, and required check scope." (assertFamilyClauses over
// the real drive: baseline vs candidate of the real buildCodeIndex at identical
// workload/host/config, per-sample semantic-artifact acceptance, and the selected check scope with
// the accepted-evidence gate).
//
// These cases produce the evidence; row closure happens ONLY later via the auditor-gated apply
// script — this file does not flip the ledger and never claims a closure.
import { describe, expect, it } from 'vitest';
import {
  MEASURED_SENTENCES, assertFamilyClauses, expectGapTie,
  ledgerRow, measuredComparisonContent, sha16,
} from './m-measured-helpers.mjs';

const ID = '457';
const SENT = MEASURED_SENTENCES[ID];
const TIE = {
  'V5-02': 'no recorded evidence artifact yet',
  'V5-03': 'no baseline vs candidate comparison at equivalent workload',
  'V5-04': 'no recorded evidence artifact yet',
  'V5-07': 'No baseline-versus-candidate comparison at equivalent workload',
  'V5-08': 'No baseline-versus-candidate comparison at equivalent workload',
  'V5-09': 'no baseline-vs-candidate comparison at equivalent workload for STOP guards',
  'V5-10': 'no baseline versus candidate comparison for closure verification',
  'V5-14': 'no measured before/after run at equivalent workload',
  'V5-15': 'no measured before/after run at equivalent workload',
  'V5-17': 'comparison record (baseline vs candidate / intended vs observed) at equivalent workload',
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

describe('b34 lane M — family 457 per-row evidence (measured-comparison, 10 rows)', () => {
  it("[V5-02:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-02');
  }, 120_000);
  it("[V5-03:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-03');
  }, 120_000);
  it("[V5-04:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-04');
  }, 120_000);
  it("[V5-07:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-07');
  }, 120_000);
  it("[V5-08:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-08');
  }, 120_000);
  it("[V5-09:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-09');
  }, 120_000);
  it("[V5-10:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-10');
  }, 120_000);
  it("[V5-14:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-14');
  }, 120_000);
  it("[V5-15:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-15');
  }, 120_000);
  it("[V5-17:457] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (equivalent workload, observable acceptance, required check scope) is covered by the measured content", async () => {
    await evidenceRow('V5-17');
  }, 120_000);
});
