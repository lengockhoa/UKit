// @test-size large — honest resource profile: every measured comparison runs inside dedicated
// child processes (one per sample side, side selected only by env — a process-lifetime maxRSS
// cannot be split between two sides of one process), the real shipped comparator gates assemble
// the records, and the suite rows drive the REAL test-batches runner over 3 tiny real repo test
// files. All numbers come from the real runs; structural assertions only, never invented values.
// Temp fixture state is torn down in finally after every sample.
//
// b37 lane 6, measured rows (pool-plan §Lane 6), V5-13 part of the lane6-measured file split
// (the 10 V5-12 rows live in lane6-measured-v512.test.js), file split per /b37/lane6-rows.json refs:
//   V5-13:148 — exact recovery/fallback conditions for a material failure of test resource
//     controls.
//   V5-13:153 — the REAL test-batches runner: equivalent full suite with lower overhead or
//     sound resource use as observable proof for this workstream on the affected candidate.
// One literal it() per ledger row. Cases: 2.
import { afterAll, describe, expect, it } from 'vitest';
import {
  expectGapTie, expectRowIdentity, resourceControlsDrive, suiteDrive, teardownLane6Drives,
} from './lane6-helpers.mjs';

afterAll(teardownLane6Drives);

const IDENTITY_LABEL = 'b37 lane-6 measured row identity';

const drive153 = async () => {
  const drive = await suiteDrive();
  expect(drive.kind).toBe('measured-comparison-record');
  expect(drive.files, 'the full suite is established on both sides (all pinned files, no dropped coverage)').toHaveLength(3);
  expect(drive.counts.baseline.reported).toBe(drive.counts.candidate.reported);
  expect(drive.counts.candidate.failed).toBe(0);
  expect(drive.repeatedWork.status, 'the lower-overhead proof is measured (subprocess counts)').toBe('measured');
  expect(drive.repeatedWork.verdict).toBe('less-duplicate-work');
  expect(drive.repeatedWork.rows.some((r) => r.op === 'vitestSubprocesses' && r.baseline === 3 && r.candidate === 1), `the measured subprocess row records 3 vs 1 (${JSON.stringify(drive.repeatedWork.rows)})`).toBe(true);
  expect(drive.resource.status, 'sound resource use is measured, never asserted').toBe('measured');
  expect(drive.record.complete, 'the observable proof is a complete comparison record').toBe(true);
  expect(drive.memory.availableMb, 'the real available memory is recorded beside the run').toBeGreaterThan(0);
  expect(drive.variability.every(({ v }) => v.n === 2 && ['stable', 'noisy'].includes(v.status)), 'suite timing variability recorded honestly (n=2, named status)').toBe(true);
};

// ---------------------------------------------------------------------------
// V5-13:148 — exact recovery/fallback conditions for a material failure of test resource
// controls.
// ---------------------------------------------------------------------------
const drive148 = async () => {
  const drive = await resourceControlsDrive();
  expect(drive.kind).toBe('resource-controls-record');
  expect(drive.live.peakRssBytes, 'the live resource capture is a real positive measurement').toBeGreaterThan(0);
  expect(drive.refusals.missingFieldsMsg, 'the material failure (missing resourceUsage fields) refuses with the EXACT shipped condition').toBe('process.resourceUsage() fields missing');
  expect(drive.refusals.negativeMsg, 'a negative resource field refuses with the EXACT shipped condition').toBe('resource field peakRssBytes must be a measured non-negative number');
  expect(drive.refusals.openClaim.status, 'an uncaptured resource claim stays open, never 0').toBe('open');
  expect(drive.refusals.openClaim.prerequisite, 'the open claim carries its exact named prerequisite').toBe('capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides');
  expect(drive.memory.availableMb, 'the real memory probe is measured').toBeGreaterThan(0);
  expect(drive.memory.exhausted.ok, 'the bounded wait falls back to ok:false after exhausting its bound (never fakes ok)').toBe(false);
  expect(drive.memory.exhausted.waitedMs, 'the fallback reports its measured wait (bounded, >= maxWaitMs)').toBeGreaterThanOrEqual(30);
  expect(drive.memory.exhausted.freeMb, 'the fallback reports the real last reading').toBe(10);
  expect(drive.memory.sufficient.ok, 'a sufficient reading passes immediately with ok:true').toBe(true);
  expect(drive.memory.noGate, 'no configured gate returns the trivial ok fallback').toMatchObject({ ok: true, waitedMs: 0 });
  expect(drive.memory.missingRss, 'a time stderr without the RSS marker falls back to null').toBe(true);
};

describe('b37 lane 6 — V5-13 suite + resource-control rows (the real test-batches runner and its resource gates)', () => {
  it('[V5-13:148] Keep an exact recovery or fallback condition for a material failure of test resource controls. — driven: the real shipped gates — a live process.resourceUsage() capture, the exact refusal conditions (missing usage fields; negative resource field; uncaptured claim stays open with its named prerequisite), the real memory probe, and the bounded waitForMemory fallback (ok:false after the bound, measured wait, real last reading; trivial ok when no gate; null RSS parse fallback)', { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-13', '148', '[V5-13:148] Keep an exact recovery or fallback condition for a material failure of test resource controls.', IDENTITY_LABEL);
    expectGapTie('V5-13', '148', IDENTITY_LABEL);
    await drive148();
  });

  it('[V5-13:153] Establish equivalent full suite with lower overhead or sound resource use as observable proof for this workstream on the candidate it affects. — driven: the same real runner comparison as observable proof — equivalent full suite (same files, same reported count, zero failures), the measured 3-vs-1 subprocess row (less-duplicate-work), the measured resource gate, a complete comparator record, the real available memory, and honest n=2 variability', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-13', '153', '[V5-13:153] Establish equivalent full suite with lower overhead or sound resource use as observable proof for this workstream on the candidate it affects.', IDENTITY_LABEL);
    expectGapTie('V5-13', '153', IDENTITY_LABEL);
    await drive153();
  });
});
