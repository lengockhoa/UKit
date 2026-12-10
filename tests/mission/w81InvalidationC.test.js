// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: what invalidates verified evidence (candidate, requirement revision, environment file
// content), unaffected verified work staying usable, unchanged evidence reused without a rerun, changes between a
// decision and its execution, handoff of a verified result or exact prerequisite, captured error/wait/recovery status
// and an inapplicable case recorded with its scope condition.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, errorWait, inapplicable } from './w81InvalidationHarness.js';

afterEach(cleanRoots);

describe('actual error, wait or recovery status when the passing outcome is not reached', () => {
  // V5-04 #311
  it('assignment packets: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('assign'); });
  // V5-04 #334
  it('worktree isolation: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('worktree'); });
  // V5-04 #357
  it('integration order: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('integrate'); });
  // V5-04 #380
  it('heavy-job budgeting: keeps the error text, the measured wait and the recovery step', async () => { await errorWait('heavy'); });
});


describe('a genuinely inapplicable case is recorded with its actual scope condition', () => {
  // V5-12 #420
  it('proof parity: inapplicable case recorded with its scope condition', async () => { await inapplicable('parity', 'no released predecessor exists for this new command'); });
  // V5-04 #328
  it('worktree isolation: inapplicable case recorded with its scope condition', async () => { await inapplicable('worktree', 'single read-only task touches no files'); });
  // V5-04 #351
  it('shared contracts: inapplicable case recorded with its scope condition', async () => { await inapplicable('contracts', 'change has no cross-lane contract'); });
  // V5-04 #374
  it('heavy-job budgeting: inapplicable case recorded with its scope condition', async () => { await inapplicable('heavy', 'no heavy command in the task'); });
  // V5-04 #397
  it('sequential batching: inapplicable case recorded with its scope condition', async () => { await inapplicable('batching', 'only two targeted test files run'); });
  // V5-04 #420
  it('STOP and takeover: inapplicable case recorded with its scope condition', async () => { await inapplicable('takeover', 'single session, no controller lease held'); });
});

