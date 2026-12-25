// @test-size medium
// @test-serial compares real wall times: the release suite runs it alone (scripts/release/core-plan.mjs)
// Batch-40 lane 7, file A — incremental-vs-full bounded overhead (087/299) and index-primitive
// drives through the REAL computeImpact twin (094/155/269/276/278/349/351). Every driving case
// reads its numbers from a real drive executed by tests/trace/b40/helpers-lane7.js.
import { describe, expect, it, afterAll } from 'vitest';
import {
  expectGapTie, expectRowIdentity, idxMeasuredDrive, impactPrimitiveDrive, teardownLane7Drives, title, WALL_NOISE,
} from './helpers-lane7.js';

describe('b40 lane 7 / file A — incremental-vs-full overhead + index primitives (V5-18:087 299 094 155 269 276 278 349 351)', () => {
  afterAll(teardownLane7Drives);

  it(title('087', 'real buildCodeIndex incremental-vs-full drive records a bounded measured overhead'), { timeout: 300_000 }, async () => {
    expectRowIdentity('087', title('087'), 'case 087');
    expectGapTie('087', 'case 087');
    const d = await idxMeasuredDrive();
    // The gap names "the test asserts no overhead bound" — the closure is the real measured bound.
    expect(d.record.boundRow.status).toBe('measured');
    expect(d.medians.incremental).toBeGreaterThan(0);
    expect(d.medians.full).toBeGreaterThan(0);
    expect(d.medians.coldFull).toBeGreaterThan(0);
    expect(d.medians.incremental).toBeLessThanOrEqual(d.medians.full * WALL_NOISE);
    expect(d.medians.incremental).toBeLessThan(d.medians.coldFull);
    expect(d.largeMedians.incremental).toBeLessThanOrEqual(d.largeMedians.full * WALL_NOISE);
    expect(d.record.time.status).toBe('measured');
    expect(d.record.fair.fair).toBe(true);
    // Both sides are real runs of the same builder (never a mocked timing table).
    expect(d.treeRels).toBeGreaterThan(60);
    expect(d.samplesMs.incremental.length).toBe(2);
    expect(d.variability.full).toBeDefined();
  });

  it(title('299', 'real incremental update drive captures candidate/host/environment/inputs/terminal result with no stale hits and no unrelated global rebuild'), { timeout: 300_000 }, async () => {
    expectRowIdentity('299', title('299'), 'case 299');
    expectGapTie('299', 'case 299');
    const d = await idxMeasuredDrive();
    const c = d.captured;
    expect(c.candidate).toHaveLength(64);
    expect(c.host.platform).toBe(process.platform);
    expect(c.environment.nativeBackend).toContain('UKIT_NATIVE_BIN=');
    expect(c.inputs.changedPaths).toEqual(['src/gen/f00.js', 'src/gen/f01.js']);
    expect(c.terminalResult.mode).toBe('incremental');
    expect(c.terminalResult.exitOk).toBe(true);
    expect(d.staleHits).toEqual([]);
    expect(d.unrelatedChanges).toEqual([]);
    expect(c.terminalResult.staleHits).toBe(0);
    expect(c.terminalResult.unrelatedChangedEntries).toBe(0);
    expect(d.counts.incremental.discoveryRuns).toBe(0);
    expect(d.counts.incremental.changedHints).toBe(2);
    expect(d.counts.incremental.buildInvocations).toBe(1);
  });

  it(title('094', 'real checkpointed-vs-stateless primitive drive selects edit/rename/delete/invalidation from measured rows'), { timeout: 300_000 }, async () => {
    expectRowIdentity('094', title('094'), 'case 094');
    expectGapTie('094', 'case 094');
    const d = await impactPrimitiveDrive();
    const rows = d.primitiveDecision.measuredRows;
    for (const k of ['verificationUnits', 'cacheHits', 'elapsedMs']) {
      expect(rows[k].status, `row ${k}`).toBe('measured');
      expect(rows[k].baseline.value, `row ${k} baseline`).not.toBe('UNKNOWN');
      expect(rows[k].candidate.value, `row ${k} candidate`).not.toBe('UNKNOWN');
    }
    expect(rows.verificationUnits.candidate.value).toBe(1);
    expect(rows.verificationUnits.baseline.value).toBe(d.totalImpactTests);
    expect(rows.cacheHits.candidate.value).toBeGreaterThan(0);
    expect(rows.cacheHits.baseline.value).toBe(0);
    expect(d.primitiveDecision.selectedBasedOnMeasuredUnits).toBe(true);
    expect(d.primitiveDecision.selected).toBe('checkpointed-incremental-invalidation');
    // The timing-based pick is recorded for transparency (both options measured end to end);
    // the selection itself follows the deterministic measured unit counters.
    expect(d.primitiveDecision.chooseApproachEligibility.every(Boolean)).toBe(true);
    expect(['checkpointed-incremental-invalidation', 'stateless-full-recompute']).toContain(d.primitiveDecision.timingPick);
    // All four primitive op classes were really measured against real disk state.
    expect(d.primitiveDecision.opClasses.edit.modified).toEqual(['src/lib/core.js']);
    expect(d.primitiveDecision.opClasses.leafEdit.affectedTests).toEqual(['tests/gen/f07.test.js']);
    expect(d.primitiveDecision.opClasses.rename.renamed.length).toBeGreaterThan(0);
    expect(d.primitiveDecision.opClasses.delete.deleted).toEqual(['src/feature/feat-b.js']);
    expect(d.editCore.fanOut).toBe(d.totalImpactTests + 44); // 42 tests + core/util/feat-a/feat-b + 40 gen sources
    expect(d.editCore.affectedTests).toBe(d.totalImpactTests);
  });

  it(title('155', 'real primitive drive measures snapshot-boundary, parser-version and writer-ownership invalidation'), { timeout: 300_000 }, async () => {
    expectRowIdentity('155', title('155'), 'case 155');
    expectGapTie('155', 'case 155');
    const d = await impactPrimitiveDrive();
    const inv = d.invalidation;
    expect(inv.snapshotBoundary.ms).toBeGreaterThan(0);
    // The measured primitive comparison for the snapshot/writer handling is on the record.
    expect(d.primitiveDecision.measuredRows.elapsedMs.status).toBe('measured');
    expect(d.snapCaptured.terminalResult.stateSnapshotId).toBe('snap-live');
    // Shipped contract: parser/policy version changes invalidate the checkpoint; snapshotId is
    // per-request identity (echoed on the result), so a snapshotId-only change reuses the
    // project checkpoint warm — the recorded shipped behavior, not an assumed cold.
    expect(d.invalidation.parserVersionBoundary.forcedCold).toBe(true);
    expect(d.invalidation.parserVersionBoundary.reason).toBe('cold-reason:version-changed');
    expect(d.invalidation.parserVersionBoundary.rewarmed).toBe(true);
    expect(d.invalidation.parserVersionBoundary.rewarmCacheHits).toBeGreaterThan(0);
    expect(d.invalidation.snapshotBoundary.stateEchoed).toBe('snap-other');
    expect(d.invalidation.snapshotBoundary.reusedWarm).toBe(true);
    expect(d.invalidation.snapshotBoundary.contractScope).toContain('snapshotId is per-request identity');
    expect(d.invalidation.writerOwnership.concurrentRuns).toBe(2);
    expect(d.invalidation.writerOwnership.bothOk).toBe(true);
    expect(d.invalidation.writerOwnership.finalConsistent).toBe(true);
  });

  it(title('269', 'the worktree-identity effect stays OPEN until the authoritative observation, then closes measured'), { timeout: 300_000 }, async () => {
    expectRowIdentity('269', title('269'), 'case 269');
    expectGapTie('269', 'case 269');
    const d = await impactPrimitiveDrive();
    // Before observation: open, UNKNOWN, refused by the shipped gate — never a fabricated number.
    expect(d.openClaim.rowStatus).toBe('open');
    expect(d.openClaim.claimStatus).toBe('open');
    expect(d.openClaim.prerequisite).toMatch(/missing timing samples|unmeasured/);
    // Authoritative observation on two real worktree roots with identical content.
    expect(d.authoritative.worktrees.length).toBe(2);
    expect(d.authoritative.resultsIdenticalForIdenticalContent).toBe(true);
    expect(d.authoritative.snapshotIdEchoedPerRequest).toBe(true);
    expect(d.authoritative.worktreePathLeakedIntoResult).toBe(false);
    expect(d.authoritative.measuredMs.rootA).toBeGreaterThan(0);
    expect(d.authoritative.measuredMs.rootB).toBeGreaterThan(0);
    expect(d.observedRowStatus).toBe('measured');
  });

  it(title('276', 'the real edit drive captures the four fields with the result pointing at the live snapshot'), { timeout: 300_000 }, async () => {
    expectRowIdentity('276', title('276'), 'case 276');
    expectGapTie('276', 'case 276');
    const d = await impactPrimitiveDrive();
    const c = d.snapCaptured;
    expect(c.candidate).toHaveLength(64);
    expect(c.host.platform).toBe(process.platform);
    expect(c.environment.producer).toContain('lib/impact.mjs');
    expect(c.inputs.snapshotId).toBe('snap-live');
    expect(c.terminalResult.ok).toBe(true);
    expect(c.terminalResult.modified).toEqual(['src/lib/core.js']);
    expect(c.terminalResult.stateSnapshotId).toBe('snap-live');
    expect(c.terminalResult.persisted).toBe(true);
    expect(c.terminalResult.ms).toBeGreaterThan(0);
    // A different snapshot identity stamps its own identity on its result (shipped contract:
    // snapshotId is per-request identity; the checkpoint scope is project + parser/policy).
    expect(d.invalidation.snapshotBoundary.stateEchoed).toBe('snap-other');
  });

  it(title('278', 'affected dependents verify before acceptance, and a doctored plan is refused'), { timeout: 300_000 }, async () => {
    expectRowIdentity('278', title('278'), 'case 278');
    expectGapTie('278', 'case 278');
    const d = await impactPrimitiveDrive();
    expect(d.acceptance.accepted).toBe(true);
    expect(d.acceptance.refused).toBe(true);
    expect(d.acceptance.refusalReason).toContain('affected dependents not verified');
    // The accepting plan pointed at the live snapshot and really covered the dependent test.
    expect(d.primitiveDecision.opClasses.leafEdit.affectedTests).toEqual(['tests/gen/f07.test.js']);
    expect(d.primitiveDecision.opClasses.leafEdit.cacheHits).toBeGreaterThan(0);
  });

  it(title('349', 'concurrent impact operations stay scoped and consistent, linked to the exact requirement with genuine dependencies'), { timeout: 300_000 }, async () => {
    expectRowIdentity('349', title('349'), 'case 349');
    expectGapTie('349', 'case 349');
    const d = await impactPrimitiveDrive();
    expect(d.concurrent.a.ok).toBe(true);
    expect(d.concurrent.b.ok).toBe(true);
    expect(d.concurrent.final.modified).toBe(0);
    expect(d.concurrent.final.cacheHits).toBeGreaterThan(0);
    expect(d.requirementLink.requirementId).toBe('V5-18:349');
    expect(d.requirementLink.linkedOnRecord).toBe(true);
    expect(d.requirementLink.remainingDependencies.length).toBeGreaterThan(0);
    expect(d.requirementLink.remainingDependencies.every((dep) => dep.genuine && dep.evidence.length > 0)).toBe(true);
    expect(d.dependencyFreeClaimRefused).toBe(true);
  });

  it(title('351', 'the genuinely inapplicable concurrent read/write case is recorded with its real scope condition'), { timeout: 300_000 }, async () => {
    expectRowIdentity('351', title('351'), 'case 351');
    expectGapTie('351', 'case 351');
    const d = await impactPrimitiveDrive();
    expect(d.warmUnchanged.changes.modified.length).toBe(0);
    expect(d.warmUnchanged.changes.new.length).toBe(0);
    expect(d.warmUnchanged.changes.deleted.length).toBe(0);
    expect(d.warmUnchanged.cacheHits).toBe(d.treeRels);
    expect(d.warmUnchanged.affectedTests).toBe(0);
    expect(d.inapplicable.applicable).toBe(false);
    expect(d.inapplicable.scopeCondition).toContain('seeds.size === 0');
    expect(d.inapplicable.evidence.cacheHits).toBe(d.treeRels);
    expect(d.unchangedOpenRowStatus).toBe('open');
    expect(d.inapplicable.gateTooth.openRow).toBe('open');
  });
});
