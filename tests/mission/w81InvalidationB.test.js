// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: what invalidates verified evidence (candidate, requirement revision, environment file
// content), unaffected verified work staying usable, unchanged evidence reused without a rerun, changes between a
// decision and its execution, handoff of a verified result or exact prerequisite, captured error/wait/recovery status
// and an inapplicable case recorded with its scope condition.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, changedBetween, handoff } from './w81InvalidationHarness.js';

afterEach(cleanRoots);

describe('input or capability changes between decision and execution', () => {
  // V5-12 #50
  it('comparator workload: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('comparator'); });
  // V5-12 #233
  it('scoped engineering decision: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('bottleneck'); });
  // V5-04 #50
  it('worker launcher: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('launcher'); });
  // V5-04 #111
  it('director routing: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('director'); });
  // V5-04 #172
  it('resource pressure: candidate change mid-run makes the result stale and a lower cap applies at admission', async () => { await changedBetween('pressure'); });
});


describe('hands off a verified result or the precise outstanding prerequisite', () => {
  // V5-12 #78
  it('lifecycle spans: hands off verified results or the exact prerequisite', async () => { await handoff('lifecycle'); });
  // V5-12 #230
  it('engineering decision: hands off verified results or the exact prerequisite', async () => { await handoff('decision'); });
  // V5-13 #139
  it('existing suites: hands off verified results or the exact prerequisite', async () => { await handoff('suites'); });
  // V5-13 #200
  it('build and pack: hands off verified results or the exact prerequisite', async () => { await handoff('pack'); });
  // V5-13 #230
  it('npm consumer scope: hands off verified results or the exact prerequisite', async () => { await handoff('consumer'); });
  // V5-04 #78
  it('worker ledger: hands off verified results or the exact prerequisite', async () => { await handoff('ledger'); });
  // V5-04 #108
  it('director handoff: hands off verified results or the exact prerequisite', async () => { await handoff('director'); });
  // V5-04 #169
  it('resource pressure: hands off verified results or the exact prerequisite', async () => { await handoff('pressure'); });
  // V5-04 #200
  it('result aggregation: hands off verified results or the exact prerequisite', async () => { await handoff('aggregate'); });
});

