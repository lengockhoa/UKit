// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: distinct provenance per evidence record, explicit requirement and scope references kept
// across a change, dependencies that gate the intended effect, a cold continuation by another authorized session, and
// the canonical producer (job) that diagnostic observations stay linked to.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, producer } from './w81ProvenanceHarness.js';

afterEach(cleanRoots);

describe('canonical evidence producer keeps diagnostics linked to it', () => {
  // V5-12 #53
  it('baseline identity: job result, replay conflict and evidence stay linked to the producing job', async () => { await producer('baseline'); });
  // V5-12 #114
  it('memory feedback: job result, replay conflict and evidence stay linked to the producing job', async () => { await producer('memory'); });
  // V5-13 #114
  it('managed retirement: job result, replay conflict and evidence stay linked to the producing job', async () => { await producer('retire'); });
  // V5-13 #236
  it('final Lean acceptance: job result, replay conflict and evidence stay linked to the producing job', async () => { await producer('lean'); });
  // V5-04 #53
  it('effective concurrency: job result, replay conflict and evidence stay linked to the producing job', async () => { await producer('conc'); });
  // V5-04 #114
  it('assignment packets: job result, replay conflict and evidence stay linked to the producing job', async () => { await producer('packets'); });
  // V5-04 #175
  it('heavy-job budgeting: job result, replay conflict and evidence stay linked to the producing job', async () => { await producer('heavy'); });
});

