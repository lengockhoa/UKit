// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: distinct provenance per evidence record, explicit requirement and scope references kept
// across a change, dependencies that gate the intended effect, a cold continuation by another authorized session, and
// the canonical producer (job) that diagnostic observations stay linked to.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, dependencies, continuation } from './w81ProvenanceHarness.js';

afterEach(cleanRoots);

describe('dependencies resolved before the intended effect', () => {
  // V5-12 #70
  it('lifecycle effect waits on its unverified dependency and an unreceipted intent', async () => { await dependencies('lifecycle'); });
  // V5-12 #131
  it('scoped verification effect waits on its unverified dependency and an unreceipted intent', async () => { await dependencies('scoped'); });
  // V5-13 #70
  it('canonical operation effect waits on its unverified dependency and an unreceipted intent', async () => { await dependencies('canonical'); });
  // V5-13 #131
  it('suite change effect waits on its unverified dependency and an unreceipted intent', async () => { await dependencies('suite'); });
  // V5-13 #192
  it('pack and install effect waits on its unverified dependency and an unreceipted intent', async () => { await dependencies('pack'); });
  // V5-04 #70
  it('worker ledger effect waits on its unverified dependency and an unreceipted intent', async () => { await dependencies('ledger'); });
  // V5-04 #192
  it('result aggregation effect waits on its unverified dependency and an unreceipted intent', async () => { await dependencies('aggregate'); });
});


describe('another authorized session continues from current state', () => {
  // V5-12 #54
  it('baseline identity: a cold reader sees the same next step and finishes the job after takeover', async () => { await continuation('baseline'); });
  // V5-12 #115
  it('memory feedback suite: a cold reader sees the same next step and finishes the job after takeover', async () => { await continuation('memory'); });
  // V5-13 #115
  it('managed retirement: a cold reader sees the same next step and finishes the job after takeover', async () => { await continuation('retire'); });
  // V5-13 #237
  it('final Lean acceptance: a cold reader sees the same next step and finishes the job after takeover', async () => { await continuation('lean'); });
  // V5-04 #54
  it('effective concurrency: a cold reader sees the same next step and finishes the job after takeover', async () => { await continuation('conc'); });
  // V5-04 #115
  it('assignment packets: a cold reader sees the same next step and finishes the job after takeover', async () => { await continuation('packets'); });
  // V5-04 #176
  it('heavy-job budgeting: a cold reader sees the same next step and finishes the job after takeover', async () => { await continuation('heavy'); });
});

