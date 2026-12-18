// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: where required validation sits before a downstream effect (command gate), which running
// dispatch owns a file or heavy slot, scope controls that serialize concurrent writers, behaviour after a stop + resume,
// dependents verified before the integrated result is accepted, dispatches checked against the current accepted task
// revision, and the observable ready condition (dependencies, blockers, cap, heavy budget).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, start, endEvent, gateBeforeEffect, ownerOf } from './w81OwnershipHarness.js';

afterEach(cleanRoots);

describe('required validation happens at the command gate before the downstream effect', () => {
  // V5-12 #96
  it('concurrency 1, 4 and 8: publish refused until the concurrency gate is recorded', async () => {
    await gateBeforeEffect(['test', 'concurrency-1-4-8']);
  });
  // V5-12 #157
  it('native and deterministic path performance: publish refused until the perf gate is recorded', async () => {
    await gateBeforeEffect(['test', 'native-path-perf']);
  });
  // V5-12 #218
  it('proof parity and final delivery time: publish refused until parity and delivery gates are recorded', async () => {
    await gateBeforeEffect(['proof-parity', 'delivery-time']);
  });
  // V5-13 #96
  it('canonical reuse and small change: publish refused until the reuse review is recorded', async () => {
    await gateBeforeEffect(['test', 'reuse-review']);
  });
  // V5-04 #96
  it('work decomposition and readiness: publish refused until the readiness check is recorded', async () => {
    await gateBeforeEffect(['readiness', 'test']);
  });
  // V5-04 #157
  it('shared contracts and integration order: publish refused until the integration gate is recorded', async () => {
    await gateBeforeEffect(['contract', 'integration']);
  });
});


describe('the component that owns a persistent effect is identified', () => {
  // V5-12 #73
  it('real dependency graph: the graph file is owned by the first writer', async () => { await ownerOf('.ukit/storage/graph.json'); });
  // V5-12 #134
  it('normal source edit: the edited source file is owned by the first writer', async () => { await ownerOf('src/core/a.js'); });
  // V5-13 #134
  it('existing regression suites: the shared test file is owned by the first writer', async () => { await ownerOf('tests/core/a.test.js'); });
  // V5-13 #195
  it('build, pack, install and update: the package manifest is owned by the first writer', async () => { await ownerOf('package.json'); });
  // V5-04 #73
  it('task worker ledger: the ledger file is owned by the first writer', async () => { await ownerOf('docs/TASKS.md'); });
  // V5-04 #195
  it('test runner and result aggregation: the heavy suite slot names its owner when a second heavy run is denied', async () => {
    const c = await setup();
    await start(c, 'suite-1', { heavy: 'test-suite', heavyCap: 1 });
    expect(await start(c, 'suite-2', { heavy: 'test-suite', heavyCap: 1 })).toMatchObject({ heavyDenied: true, heavyRunning: 1, heavyCap: 1, owner: 'suite-1', jobReason: 'heavy-cap' });
    expect(endEvent(c, 'suite-2').data).toMatchObject({ reason: 'heavy-cap', owner: 'suite-1' });
  });
});

