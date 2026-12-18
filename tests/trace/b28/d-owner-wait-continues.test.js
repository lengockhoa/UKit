// @test-size small
// b28 lane D2 — while the honest owner-input wait (the granted escalation record, with its bounded attempt units,
// waiting on the owner's next input) is open, unaffected work continues: further emissions on the same route run on
// the escalated lane consuming lease units without re-asking, another route's work is never bound by that wait, and
// when the units run out the route lands on the named owner boundary (fix-loop-exhausted blocker). 1 case.
import { describe, expect, it } from 'vitest';
import { applyFixLoopEscalation } from '../../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';

// decision plane globally off: the deterministic escalation path, no gateway round.
const CFG = { routing: { escalation: { stage: 'default' } }, decisionPlane: { enabled: false } };
const summary = (fixLoopCount, executionMode = 'local-fix') => ({
  executionMode,
  historySignals: { priorAttemptCount: fixLoopCount, fixLoopCount, sameSymptomReask: true, correctionEvents: 0, degraded: false },
});

describe('unaffected work continues during the open owner-input wait', () => {
  it('[V5-03:187] the same route keeps running on the escalated lane while the wait is open, another route is untouched, and the exhausted wait ends on the named owner boundary', async () => {
    let clock = 1_000_000;
    const now = () => clock;
    // the owner-input wait opens: the loop escalates and the record carries the bounded attempt units.
    const routeA = summary(2);
    const granted = await applyFixLoopEscalation({ routeSummary: routeA, config: CFG, routeFingerprint: 'loop-A', now });
    expect(granted.action).toBe('escalate');
    expect(routeA.escalatedLane).toBe('find-cause');
    const lease = routeA.escalationLease;
    expect(lease).toMatchObject({ unit: 'generation', granted: 3, remaining: 3, baseLane: 'local-fix', toLane: 'find-cause' });

    // unaffected work continues: the next emission of the same loop (below the threshold again) is preserved on the
    // escalated lane — no re-ask, no revert — and consumes exactly one attempt unit.
    const nextA = summary(1);
    const preserved = await applyFixLoopEscalation({ routeSummary: nextA, config: CFG, previousRouteSummary: routeA, routeFingerprint: 'loop-A', now });
    expect(preserved.action).toBe('preserve');
    expect(nextA.escalatedLane).toBe('find-cause');
    expect(nextA.escalationLease.remaining).toBe(2);
    expect(nextA.escalatedRouteFingerprint).toBe('loop-A');

    // a different route is never bound by that wait: its own summary is cleared and stays on its base lane.
    const routeB = summary(0);
    const clearedB = await applyFixLoopEscalation({ routeSummary: routeB, config: CFG, previousRouteSummary: routeA, routeFingerprint: 'loop-B', now });
    expect(clearedB.action).toBe('clear');
    expect(routeB.escalatedLane).toBeUndefined();
    expect(routeB.escalationLease).toBeUndefined();
    expect(routeB.executionMode).toBe('local-fix');

    // the wait runs out of units: the continuation ends and the route lands on the named owner boundary.
    const thirdA = summary(1);
    await applyFixLoopEscalation({ routeSummary: thirdA, config: CFG, previousRouteSummary: nextA, routeFingerprint: 'loop-A', now });
    expect(thirdA.escalationLease.remaining).toBe(1);
    const fourthA = summary(2); // the same fingerprint still failing after the deep lane
    const blocked = await applyFixLoopEscalation({ routeSummary: fourthA, config: CFG, previousRouteSummary: thirdA, routeFingerprint: 'loop-A', now, appendReceipt: () => {} });
    expect(blocked.action).toBe('blocked');
    expect(fourthA.escalatedLane).toBe('blocked');
    expect(fourthA.escalateReason).toContain('fix-loop-exhausted');
    expect(fourthA.escalateReason).toContain('blocker=deeper-lane-still-failing');

    // expiry also ends the wait honestly: an aged-out lease no longer preserves the escalation.
    clock += 31 * 60 * 1000;
    const aged = summary(0);
    const cleared = await applyFixLoopEscalation({ routeSummary: aged, config: CFG, previousRouteSummary: thirdA, routeFingerprint: 'loop-A', now });
    expect(cleared.action).toBe('clear');
    expect(aged.escalatedLane).toBeUndefined();
  });
});
