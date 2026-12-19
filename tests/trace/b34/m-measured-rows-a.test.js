// @test-size small
// Lane M (batch 34, measured-comparison lane) — per-row evidence cases for the family 040 rows
// (14 rows: V5-01/03/05/06/07/08/09/10/11/14/15/17/18/19). One LITERAL single-quoted it() per row
// (byte-exact titles — the lane never writes backtick titles, so the m-rows refs cite them
// mechanically) pinning the row's identity: the ledger row exists with the family's
// master-sentence textSha (identity by textSha, never by row id alone), the row's OWN recorded gap
// names the proof shape the shared real drive records for it (flip-safe: asserted only while the
// row is partial — a flipped row carries its tie in the committed closure record), and the shared
// drive content covers EVERY clause of the master sentence "Capture a comparable baseline where
// elapsed time, resource usage, or repeated work are part of the claim." (assertFamilyClauses over
// the real drive: comparable baseline record + elapsed-time / resource-usage / repeated-work claim
// gates all measured in the real comparisonRecord produced by the batch-34 speed-compare.mjs
// cure).
//
// These cases produce the evidence; row closure happens ONLY later via the auditor-gated apply
// script — this file does not flip the ledger and never claims a closure. V5-11:040's row is the
// audited cure's own row: its gap names the missing gates, and the gates now exist and are driven
// by m-measured-comparator-gates.test.js.
import { describe, expect, it } from 'vitest';
import {
  MEASURED_SENTENCES, assertFamilyClauses, expectGapTie,
  ledgerRow, measuredComparisonContent, sha16,
} from './m-measured-helpers.mjs';

const ID = '040';
const SENT = MEASURED_SENTENCES[ID];
const TIE = {
  'V5-01': 'no recorded evidence artifact yet',
  'V5-03': 'no comparable before/after workload for decision-driven work',
  'V5-05': 'no recorded evidence artifact yet',
  'V5-06': 'Recorded baseline (failure reproduction or timing/resource measurement).',
  'V5-07': 'no baseline of elapsed time or repeated work for sol-review is captured or compared',
  'V5-08': 'No baseline of resume time, resource usage or repeated work exists',
  'V5-09': 'no comparable baseline measurement of elapsed time/resource/repeated work for STOP handling exists',
  'V5-10': 'no elapsed-time baseline for closure verification',
  'V5-11': 'resource-usage claim and a repeated-work claim have no comparable-baseline gate in scripts/bench/speed-compare.mjs',
  'V5-14': 'Recorded baseline (failure reproduction or timing/resource measurement).',
  'V5-15': 'Recorded baseline (failure reproduction or timing/resource measurement).',
  'V5-17': 'no pre-change baseline comparison artifact',
  'V5-18': 'stored baseline output (failure/gap or timing) linked to the task record',
  'V5-19': 'stored baseline output (failure/gap or timing) linked to the task record',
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

describe('b34 lane M — family 040 per-row evidence (measured-comparison, 14 rows)', () => {
  it("[V5-01:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-01');
  }, 120_000);
  it("[V5-03:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-03');
  }, 120_000);
  it("[V5-05:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-05');
  }, 120_000);
  it("[V5-06:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-06');
  }, 120_000);
  it("[V5-07:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-07');
  }, 120_000);
  it("[V5-08:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-08');
  }, 120_000);
  it("[V5-09:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-09');
  }, 120_000);
  it("[V5-10:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-10');
  }, 120_000);
  it("[V5-11:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-11');
  }, 120_000);
  it("[V5-14:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-14');
  }, 120_000);
  it("[V5-15:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-15');
  }, 120_000);
  it("[V5-17:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-17');
  }, 120_000);
  it("[V5-18:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-18');
  }, 120_000);
  it("[V5-19:040] measured-comparison evidence: the row's ledger gap is tied to the shared real drive, the master sentence's textSha matches the ledger, and every clause (comparable baseline with elapsed time, resource usage, repeated work) is covered by the measured content", async () => {
    await evidenceRow('V5-19');
  }, 120_000);
});
