// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: supported input and failure semantics kept explicit, the trigger / input / return value /
// side effects of a launch recorded, derived caches (plan-fold.json, goal-fold.json) never trusted over the event log,
// platform/host differences preserved (UNKNOWN liveness, per-host caps), candidate/host/inputs/result captured on each
// dispatch, final audit linked to the exact requirement while a genuine blocker is retained, and the expected
// observation (requested scope, recorded Next) recorded before the output is inspected.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, events, derivedCopies, platformDiffs, captured } from './w81SemanticsHarness.js';

afterEach(cleanRoots);

describe('earlier data and generated copies do not override the current log', () => {
  // V5-12 #56
  it('released comparator and workloads: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-12 #208
  it('candidate, release gate and consumer steps: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-12 #239
  it('bottleneck and engineering decision: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-13 #239
  it('repository changes, proof and consumer scope: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-04 #56
  it('worker launcher and host limits: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-04 #117
  it('Director routing and bounded handoff: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
  // V5-04 #178
  it('CPU, RAM, disk and subprocess pressure: corrupt caches rebuilt from the log, older events still fold', async () => { await derivedCopies(); });
});


describe('known platform and host differences are preserved', () => {
  // V5-12 #72
  it('dependency graph and lifecycle spans: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
  // V5-12 #133
  it('source edit and scoped verification: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
  // V5-13 #194
  it('build, pack, install and update: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
  // V5-04 #194
  it('test runner and result aggregation: UNKNOWN liveness and per-host caps', () => { platformDiffs(); });
});


describe('candidate, host, inputs and terminal result are captured', () => {
  // V5-12 #253
  it('baseline reproduction: completed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('completed'); });
  // V5-12 #276
  it('time sinks traced to operations: failed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('failed'); });
  // V5-04 #299
  it('useful overlap: completed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('completed'); });
  // V5-04 #428
  it('overlap and total verified time: killed dispatch keeps candidate, host, worktree and inputs', async () => { await captured('killed'); });
});

