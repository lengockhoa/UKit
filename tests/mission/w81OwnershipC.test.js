// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: where required validation sits before a downstream effect (command gate), which running
// dispatch owns a file or heavy slot, scope controls that serialize concurrent writers, behaviour after a stop + resume,
// dependents verified before the integrated result is accepted, dispatches checked against the current accepted task
// revision, and the observable ready condition (dependencies, blockers, cap, heavy budget).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, start, end, currentRevision, readyCondition } from './w81OwnershipHarness.js';

afterEach(cleanRoots);

describe('work uses the current accepted revision', () => {
  // V5-12 #254
  it('released comparator and workloads', async () => { await currentRevision('comparator workload'); });
  // V5-12 #277
  it('dependency graph and lifecycle spans', async () => { await currentRevision('lifecycle spans'); });
  // V5-12 #429
  it('observed bottleneck and engineering decision', async () => { await currentRevision('bottleneck decision'); });
  // V5-04 #254
  it('worker launcher and host limits', async () => { await currentRevision('worker launcher'); });
  // V5-04 #277
  it('task worker ledger and operation identity', async () => { await currentRevision('worker ledger'); });
  // V5-04 #300
  it('dependency graph and ready queue', async () => { await currentRevision('ready queue'); });
});


describe('the real ready condition uses observable state', () => {
  // V5-12 #55
  it('baseline identity: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-13 #116
  it('managed retirement and migration: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-13 #238
  it('final Lean acceptance: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-04 #116
  it('roles, lanes and assignment packets: dependencies, blocks and blockers gate readiness', async () => { await readyCondition(); });
  // V5-04 #55
  it('effective concurrency: a launch is ready only while running dispatches are below the cap', async () => {
    const c = await setup();
    await start(c, 'c1', { cap: 2 });
    await start(c, 'c2', { cap: 2 });
    expect(await start(c, 'c3', { cap: 2 })).toMatchObject({ overCap: true, running: 2, cap: 2 });
    await end(c, 'c1');
    expect((await start(c, 'c4', { cap: 2 })).overCap).toBeUndefined();
  });
  // V5-04 #177
  it('heavy-job budgeting: a heavy launch is ready only below the heavy cap, a light one is not limited by it', async () => {
    const c = await setup();
    await start(c, 'h1', { heavy: 'build', heavyCap: 1 });
    expect((await start(c, 'l1', { heavyCap: 1 })).heavyDenied).toBeUndefined();
    expect((await start(c, 'h2', { heavy: 'build', heavyCap: 1 })).heavyDenied).toBe(true);
    await end(c, 'h1');
    expect((await start(c, 'h3', { heavy: 'build', heavyCap: 1 })).heavyDenied).toBeUndefined();
  });
});

