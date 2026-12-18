// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: decisions bound to task, requirement and candidate (stale after a candidate change),
// in-flight work attributable to its original controller generation, clear UNKNOWN status for what an adapter cannot
// observe, and an exact recovery ladder (retry -> reassign -> escalate) for a material job failure.
import { afterEach, describe, it } from 'vitest';
import { fs, path, cleanRoots, tmp, unobservable, recovery } from './w81DecisionBindingHarness.js';

afterEach(() => { cleanRoots(); while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); process.exitCode = 0; });

describe('clear status for what an installed adapter cannot observe', () => {
  // V5-12 #95
  it('concurrency run: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('conc'); });
  // V5-12 #156
  it('native path run: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('native'); });
  // V5-12 #217
  it('final delivery timing: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('delivery'); });
  // V5-13 #95
  it('canonical reuse check: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('reuse'); });
  // V5-04 #95
  it('readiness work: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('ready'); });
  // V5-04 #156
  it('contract integration: unreadable process identity stays UNKNOWN and unrecorded lane/tier are UNKNOWN', async () => { await unobservable('contract'); });
});


describe('exact recovery condition for a material failure', () => {
  // V5-12 #57
  it('baseline identity failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('baseline'); });
  // V5-13 #118
  it('managed retirement failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('retirement'); });
  // V5-13 #240
  it('final Lean acceptance failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('acceptance'); });
  // V5-04 #118
  it('assignment packet failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('assignment'); });
  // V5-04 #179
  it('heavy job failure: retry, then reassign at the attempt limit, then escalate', async () => { await recovery('heavy-build'); });
});

