// @test-size medium
// Reason for size: drives the REAL dispatch admission chain (mission/goal.mjs dispatchStart +
// dispatchEnd, mission/controller.mjs controller leases) over four separate temp-root missions
// and the REAL route-task router (index/route-task.mjs, modeOnly) — integration-shaped per the
// batch convention (real child-process-free but multi-mission hook-chain drives).
// Lane 3 rows: V5-15:061, V5-15:074, V5-15:082.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expectGapTie, ledgerRow, routeTriageDrive, dispatchAdmissionDrive, sentenceOf, sha16 } from './lane3-helpers.mjs';

beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const assertRowIdentity = (ws, id) => {
  const sentence = sentenceOf(ws, id);
  const row = ledgerRow(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  expectGapTie(ws, id, `${ws}:${id} row identity`);
  return sentence;
};

describe('b36 lane 3 — dispatch admission and routing (V5-15:061/074/082)', () => {
  it('V5-15:061 — "[Implement Eligibility before speed] Establish the current implementation and expected effect of requirement, compatibility, and authority assessment." (admission gates in order)', { timeout: 120_000 }, async () => {
    assertRowIdentity('V5-15', '061');
    const d = await dispatchAdmissionDrive();
    // Requirement gate: without a mission there is nothing to admit — typed refusal first.
    expect(d.invalidNoMission.ok).toBe(false);
    expect(d.invalidNoMission.reason).toBe('invalid');
    // Authority gate: a foreign controller lease fences the dispatch; after the lease is
    // released the same dispatch is admitted.
    expect(d.lease.ok).toBe(true);
    expect(d.heldAttempt.ok).toBe(false);
    expect(d.heldAttempt.reason).toBe('controller-held');
    expect(d.heldAttempt.controllerHeld).toBe(true);
    expect(d.released.ok).toBe(true);
    expect(d.afterRelease.ok).toBe(true);
    expect(d.afterRelease.jobStarted).toBe(true);
    // Authority gate: a standing owner STOP refuses every new job start and records it.
    expect(d.stoppedAttempt.ownerStop).toBe(true);
    expect(d.stoppedAttempt.jobStarted).toBe(false);
    expect(d.stoppedAttempt.jobReason).toBe('owner-stop');
    expect(JSON.stringify(d.evB)).toContain('dispatch.end');
    expect(JSON.stringify(d.evB)).toContain('owner-stop');
    // Compatibility gate: no eligible worker route is recorded closed with its reason, never
    // silently dropped.
    expect(d.routeAttempt.jobStarted).toBe(false);
    expect(d.routeAttempt.jobReason).toBe('route-blocked');
    expect(d.routeAttempt.routeBlocked).toBeTruthy();
    expect(JSON.stringify(d.evC)).toContain('route-blocked');
    // Speed gate comes LAST: an eligible dispatch is admitted and actually activated.
    expect(d.first.ok).toBe(true);
    expect(d.first.jobStarted).toBe(true);
    expect(d.first.activated).toBe(true);
    expect(JSON.stringify(d.evD)).toContain('goal.activate');
    expect(JSON.stringify(d.evD)).toContain('ukit-continuation');
  });

  it('V5-15:074 — "Compare eligibility before speed with related behavior that its existing callers legitimately depend on." (cap slots for eligible callers only)', { timeout: 120_000 }, async () => {
    assertRowIdentity('V5-15', '074');
    const d = await dispatchAdmissionDrive();
    // Related behavior callers depend on: the cap never silently over-admits — the second
    // eligible dispatch is refused while the first still holds the slot.
    expect(d.first.jobStarted).toBe(true);
    expect(d.second.overCap).toBeTruthy();
    expect(d.second.jobStarted).toBe(false);
    // Eligibility before speed: ineligible dispatches (owner STOP, no route) never consume a
    // slot — they are refused before the speed gate is even reached.
    expect(d.stoppedAttempt.jobStarted).toBe(false);
    expect(d.routeAttempt.jobStarted).toBe(false);
    // And the slot is freed exactly by the real completion the caller reports (force settles a
    // finished background agent — the runtime's own settle path for a provably finished agent).
    expect(d.ended.ok).toBe(true);
    expect(d.ended.skipped).toBeUndefined();
    expect(d.third.ok).toBe(true);
    expect(d.third.jobStarted).toBe(true);
    expect(JSON.stringify(d.evD)).toContain('dispatch.end');
  });

  it('V5-15:082 — "Trace the real bottleneck or correctness defect." (real router triage)', { timeout: 120_000 }, async () => {
    assertRowIdentity('V5-15', '082');
    const d = await routeTriageDrive();
    // The defect prompt lands in the find-cause contract; contrast prompts land elsewhere —
    // the route is discriminative, not generic.
    expect(d.defect.summary.executionMode).toBe('find-cause');
    expect(d.refactor.summary.executionMode).toBe('shared-edit');
    expect(d.typo.summary.executionMode).toBe('local-build');
    expect(d.defect.summary.executionMode).not.toBe(d.refactor.summary.executionMode);
    expect(d.defect.summary.executionMode).not.toBe(d.typo.summary.executionMode);
    expect(Array.isArray(d.defect.summary.activeSkillIds)).toBe(true);
    // Determinism: the same prompt routes identically on the repeat run.
    expect(d.defectRepeat.summary.executionMode).toBe(d.defect.summary.executionMode);
    // Route meta accounting is explicit and bounded: deadline, budget, real elapsed time.
    expect(d.defect.meta.deadlineMs).toBe(3000);
    expect(d.defect.meta.cacheHit).toBe(false);
    expect(Number.isFinite(d.defect.meta.elapsedMs)).toBe(true);
    expect(typeof d.defect.meta.ioReads).toBe('number');
    expect(d.defect.meta.ioBudget).toBeGreaterThan(0);
  });
});
