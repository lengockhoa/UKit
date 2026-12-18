// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: what invalidates verified evidence (candidate, requirement revision, environment file
// content), unaffected verified work staying usable, unchanged evidence reused without a rerun, changes between a
// decision and its execution, handoff of a verified result or exact prerequisite, captured error/wait/recovery status
// and an inapplicable case recorded with its scope condition.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, invalidators, unaffected, reuse } from './w81InvalidationHarness.js';

afterEach(cleanRoots);

describe('what invalidates verified evidence after a candidate, requirement or environment change', () => {
  // V5-12 #76
  it('time sink trace: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('timesink'); });
  // V5-13 #76
  it('duplicate vs unique distinction: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('dup'); });
  // V5-13 #137
  it('removal equivalence proof: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('removal'); });
  // V5-13 #198
  it('no stale active copies: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('copies'); });
  // V5-13 #228
  it('final quality: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('quality'); });
  // V5-04 #198
  it('constrained RAM cases: a new candidate, a task revision and an edited bound file each invalidate', async () => { await invalidators('ram'); });
});


describe('valid unaffected state remains usable when a material input changes', () => {
  // V5-12 #251
  it('comparator input change keeps the unrelated verified task verified', async () => { await unaffected('comparator'); });
  // V5-12 #274
  it('dependency graph input change keeps the unrelated verified task verified', async () => { await unaffected('graph'); });
  // V5-04 #251
  it('host limit input change keeps the unrelated verified task verified', async () => { await unaffected('limits'); });
  // V5-04 #320
  it('routing input change keeps the unrelated verified task verified', async () => { await unaffected('routing'); });
});


describe('unchanged evidence is reused instead of rerun', () => {
  // V5-12 #158
  it('profiled boundary: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('profiled'); });
  // V5-12 #219
  it('integrated candidate: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('integrated'); });
  // V5-13 #97
  it('retained implementation: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('retained'); });
  // V5-13 #188
  it('build and pack: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('pack'); });
  // V5-04 #97
  it('ready queue: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('queue'); });
  // V5-04 #188
  it('result aggregation: unchanged evidence stays satisfied and the gate stays met', async () => { await reuse('aggregate'); });
});

