// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: supported input and failure semantics kept explicit, the trigger / input / return value /
// side effects of a launch recorded, derived caches (plan-fold.json, goal-fold.json) never trusted over the event log,
// platform/host differences preserved (UNKNOWN liveness, per-host caps), candidate/host/inputs/result captured on each
// dispatch, final audit linked to the exact requirement while a genuine blocker is retained, and the expected
// observation (requested scope, recorded Next) recorded before the output is inspected.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, linkedAudit, expectedFirst } from './w81SemanticsHarness.js';

afterEach(cleanRoots);

describe('results link to the exact requirement and genuine dependencies are retained', () => {
  // V5-12 #395
  it('repeatable comparisons', async () => { await linkedAudit('comparison'); });
  // V5-12 #418
  it('quality and delivery scope match', async () => { await linkedAudit('scope match'); });
  // V5-04 #349
  it('one canonical shared update then dependent work', async () => { await linkedAudit('shared update'); });
  // V5-04 #395
  it('required cases under constrained RAM', async () => { await linkedAudit('constrained RAM'); });
  // V5-04 #418
  it('stale scheduling cannot overcount', async () => { await linkedAudit('stale scheduling'); });
});


describe('the expected observation is recorded before the output is inspected', () => {
  // V5-12 #414
  it('proof parity and final delivery time', async () => { await expectedFirst('parity suite'); });
  // V5-04 #368
  it('heavy-job budgeting', async () => { await expectedFirst('heavy budget run'); });
  // V5-04 #391
  it('sequential batching and aggregate proof', async () => { await expectedFirst('batch 1-3'); });
  // V5-04 #414
  it('STOP, failure and controlled takeover', async () => { await expectedFirst('takeover check'); });
});

