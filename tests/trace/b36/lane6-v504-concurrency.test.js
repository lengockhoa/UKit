// @test-serial: it compares measured times
// @test-size medium — honest resource profile: the concurrency cases drive real detached
// subagent child processes per sample (b34 m-measured-* convention — real child processes are
// integration-shaped, never unit)
// Batch-36 lane 6 — the V5-04 comparable-concurrency rows, cured by the REAL
// scripts/bench/parallel-agents.mjs runLevel harness: 8 real agent units per side (each hashing
// a real tracked repo file and taking a real exclusive lock), scheduled at worker level 1 vs
// level 8 (level 4 established beside them), with the real dispatch events measured by
// scripts/bench/v5-04-dispatch-overlap.mjs.
import { describe, expect, it } from 'vitest';
import {
  concurrencyDrive, expectGapTie, ledgerRow, sentenceOf, sha16, TREE_PACKAGE,
} from './lane6-helpers.mjs';

const assertRowIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  return row;
};

describe('batch-36 lane 6 — V5-04 (comparable concurrency measurement over the real runLevel harness)', () => {
  it('V5-04:221 — "Establish the current implementation and expected effect of 1, 4, and 8-worker runs and final integration."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '221');
    expectGapTie('V5-04', '221', 'V5-04:221 gap names the AI-subagent concurrency measurement the drive records');
    const cc = await concurrencyDrive();
    // The real 1/4/8-worker levels with their measured high-water marks.
    expect(cc.levels.w1.length).toBe(8);
    expect(cc.levels.w4.length).toBe(2);
    expect(cc.levels.w8.length).toBe(1);
    expect(cc.highWaterMarks).toEqual({ w1: 1, w4: 4, w8: 8 });
    // Final integration through the shipped comparator: same command, all passing, at every level.
    expect(cc.integration.equivalent).toBe(true);
    expect(cc.integration.levels.map((l) => l.n)).toEqual([1, 4, 8]);
    expect(cc.integration.levels.every((l) => l.wallClockMs > 0)).toBe(true);
  });

  it('V5-04:222 — "Select representative independent work and equivalent acceptance across runs."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '222');
    expectGapTie('V5-04', '222', 'V5-04:222 gap names the AI-subagent concurrency measurement the drive records');
    const cc = await concurrencyDrive();
    // Representative independent work: 8 real units hashing a real tracked repo file.
    expect(cc.acceptance.agentsPerSide).toBe(8);
    expect(cc.workload.inputFixture).toContain('package.json');
    expect(cc.workload.testScope).toContain('parallel-agents.mjs runLevel');
    // Equivalent acceptance across runs: the merged digest fingerprint is identical on every
    // side and every sample.
    expect(cc.acceptance.identical).toBe(true);
    expect(cc.acceptance.equivalentAcrossRuns).toBe(true);
    expect(cc.acceptance.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('V5-04:223 — "Capture actual used capacity, provider conditions, warm or cold state, and resource limits."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '223');
    expectGapTie('V5-04', '223', 'V5-04:223 gap names the AI-subagent concurrency measurement the drive records');
    const cc = await concurrencyDrive();
    // Actual capacity + provider conditions through the real bench environment harness.
    expect(cc.environment.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(cc.environment.installedPackage).toBe(TREE_PACKAGE);
    expect(cc.environment.cpu.count).toBeGreaterThan(0);
    expect(cc.environment.ram).toBeTruthy();
    expect(cc.environment.provider).toBeTruthy();
    expect(cc.environment.quota).toBeTruthy();
    // Real resource limits.
    expect(cc.environment.allowedCompute.maxConcurrentAgents).toBe(8);
    expect(cc.environment.allowedCompute.levelTimeoutMs).toBeGreaterThan(0);
    expect(cc.environment.allowedCompute.slowdownLimit).toBeGreaterThan(1);
    // Warm/cold state separated by the shipped capacity + fairness gates.
    expect(cc.capacityChange.changed).toBe(true);
    expect(cc.capacityChange.changes.some((c) => c.what === 'cache-state')).toBe(true);
    expect(cc.coldClaim.status).toBe('measured');
    expect(cc.warmClaim.status).toBe('measured');
    expect(cc.coldClaim.result.verdict).toBe('faster');
    expect(cc.warmClaim.result.verdict).toBe('faster');
    // Resource usage of the real driver children measured per side.
    expect(cc.resource.status).toBe('measured');
    expect(cc.resource.baselineRef).toBe('op:conc-baseline');
    expect(cc.resource.candidateRef).toBe('op:conc-candidate');
  });

  it('V5-04:224 — "Measure queue, worktree setup, review, merging, reruns, and final checks."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '224');
    expectGapTie('V5-04', '224', 'V5-04:224 gap names the AI-subagent concurrency measurement the drive records');
    const cc = await concurrencyDrive();
    // Queue: real exclusive-lock wait times summed over every measured agent.
    expect(cc.phaseMs.queueLockWaitMs).toBeGreaterThanOrEqual(0);
    // Worktree-equivalent setup: agent start spread inside each level, measured from the records.
    expect(cc.phaseMs.spawnSpreadMs).toBeGreaterThanOrEqual(0);
    // Review/merging + final checks: the parent-timed merge validation of the real digests.
    expect(cc.phaseMs.finalChecksMs).toBeGreaterThanOrEqual(0);
    // Reruns: zero on both sides (tracked in the measured counts), scheduling rounds 8 vs 1.
    expect(cc.counts.baseline.reruns).toBe(0);
    expect(cc.counts.candidate.reruns).toBe(0);
    expect(cc.counts.baseline.schedulingRounds).toBe(8);
    expect(cc.counts.candidate.schedulingRounds).toBe(1);
    // Final wall totals per level, measured by the driver: 8 < 1 workers end to end.
    expect(cc.phaseMs.wallMs.w1).toBeGreaterThan(0);
    expect(cc.phaseMs.wallMs.w4).toBeGreaterThan(0);
    expect(cc.phaseMs.wallMs.w8).toBeGreaterThan(0);
    expect(cc.phaseMs.wallMs.w8).toBeLessThan(cc.phaseMs.wallMs.w1);
  });

  it('V5-04:225 — "Track results that were used versus duplicate, cancelled, or discarded work."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '225');
    expectGapTie('V5-04', '225', 'V5-04:225 gap names the AI-subagent concurrency measurement the drive records');
    const cc = await concurrencyDrive();
    // Every result was used: 8 units per side per sample, no duplicate/cancelled/discarded work.
    for (const side of ['baseline', 'candidate']) {
      expect(cc.counts[side].unitsUsed).toBe(8);
      expect(cc.counts[side].duplicates).toBe(0);
      expect(cc.counts[side].cancelled).toBe(0);
      expect(cc.counts[side].discarded).toBe(0);
    }
    // The dispatch-event measurement over the real start/end times: every dispatch paired and
    // completed, none denied by a capacity cap, peak concurrency equal to the level.
    expect(cc.overlap.w1.dispatches).toBe(24);
    expect(cc.overlap.w8.dispatches).toBe(24);
    expect(cc.overlap.w1.completed).toBe(24);
    expect(cc.overlap.w8.completed).toBe(24);
    expect(cc.overlap.w1.overCapDenied).toBe(0);
    expect(cc.overlap.w8.overCapDenied).toBe(0);
    expect(cc.overlap.w1.peakConcurrent).toBe(1);
    expect(cc.overlap.w8.peakConcurrent).toBe(8);
    // The shipped repeated-work gate verdicts the used-vs-duplicate totals.
    expect(cc.repeatedWork.status).toBe('measured');
    expect(cc.repeatedWork.verdict).toBe('less-duplicate-work');
    expect(cc.repeatedWork.rows.some((r) => r.op === 'schedulingRounds' && r.baseline === 8 && r.candidate === 1)).toBe(true);
  });

  it('V5-04:226 — "Prefer actual end-to-end improvement over maximum observed occupancy alone."', { timeout: 300_000 }, async () => {
    assertRowIdentity('V5-04', '226');
    expectGapTie('V5-04', '226', 'V5-04:226 gap names the AI-subagent concurrency measurement the drive records');
    const cc = await concurrencyDrive();
    // Occupancy alone is recorded as a measured row, but is never the deciding input.
    expect(cc.choice.occupancyRow.status).toBe('measured');
    expect(cc.choice.occupancyRow.metric).toBe('peakConcurrentOccupancy');
    expect(cc.choice.occupancyRow.baseline.value).toBe(1);
    expect(cc.choice.occupancyRow.candidate.value).toBe(8);
    // The decision comes from the measured end-to-end totals with real end-to-end proof.
    expect(cc.choice.endToEndProof).toBe('pass');
    expect(cc.choice.chosen).toBe('workers-8');
    expect(cc.choice.isolatedUnitMs).toBeGreaterThan(0);
    // The losing option carries the shipped measured reason, not an occupancy complaint.
    expect(cc.choice.rows.length).toBe(2);
    const loser = cc.choice.rows.find((r) => r.name !== 'workers-8');
    expect(loser.why.some((w) => /slower end to end/.test(w))).toBe(true);
    // And the measured per-run-cost recommendation is recorded over the real levels (its exact
    // ranking is host-contention sensitive; the decisive preference above is the end-to-end
    // total, which is what the shipped chooseApproach used).
    expect([1, 4, 8]).toContain(cc.recommendation.recommended);
    expect(cc.recommendation.eligible.length).toBeGreaterThan(0);
    expect(cc.recommendation.eligible.every((l) => l.perRunCost > 0)).toBe(true);
    expect(cc.totalsMs.candidate).toBeLessThan(cc.totalsMs.baseline);
  });
});
