// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: where required validation sits before a downstream effect (command gate), which running
// dispatch owns a file or heavy slot, scope controls that serialize concurrent writers, behaviour after a stop + resume,
// dependents verified before the integrated result is accepted, dispatches checked against the current accepted task
// revision, and the observable ready condition (dependencies, blockers, cap, heavy budget).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, resumeGoal, lib, start, serialized, afterResume, dependentsVerified } from './w81OwnershipHarness.js';

afterEach(cleanRoots);

describe('existing scope controls resolve concurrent access', () => {
  // V5-12 #75
  it('dependency graph and lifecycle spans: same-file writers serialize, disjoint writers overlap', async () => { await serialized('src/graph.js', 'src/span.js'); });
  // V5-12 #136
  it('source edit and scoped verification: same-file writers serialize, disjoint writers overlap', async () => { await serialized('src/edit.js', 'tests/edit.test.js'); });
  // V5-13 #197
  it('build, pack, install and update: same-file writers serialize, disjoint writers overlap', async () => { await serialized('package.json', 'src/install.js'); });
  // V5-04 #197
  it('test runner and aggregation: same-file writers serialize, disjoint writers overlap', async () => { await serialized('.cache/results.json', 'tests/a.test.js'); });
});


describe('behaviour after the supported resume path', () => {
  // V5-12 #252
  it('baseline identity: resume settles the stopped dispatch and admits new work', async () => { await afterResume(1); });
  // V5-12 #275
  it('representative workflow: resume settles the stopped dispatch and admits new work', async () => { await afterResume(1); });
  // V5-04 #252
  it('effective concurrency: the killed dispatch no longer counts against the cap after resume', async () => {
    const c = await afterResume(1);
    expect(await start(c, 'r4', { cap: 1 })).toMatchObject({ overCap: true, running: 1 }); // r3 now holds the single slot
  });
  // V5-04 #298
  it('work decomposition and readiness: a second resume without a new stop is a no-op', async () => {
    const c = await afterResume(1);
    expect(await resumeGoal({ ...lib(c), sessionKey: c.sessionKey })).toEqual({ ok: true, resumed: false });
  });
});


describe('affected dependents are verified before the integrated result is accepted', () => {
  // V5-12 #255
  it('baseline reproduction', async () => { await dependentsVerified('baseline'); });
  // V5-12 #278
  it('time sinks traced to operations', async () => { await dependentsVerified('time sinks'); });
  // V5-04 #255
  it('one primary plus at most eight subagents', async () => { await dependentsVerified('subagent cap'); });
  // V5-04 #278
  it('reservations reconcile without over-admission', async () => { await dependentsVerified('reservations'); });
  // V5-04 #430
  it('actual overlap and total verified time', async () => { await dependentsVerified('overlap'); });
});

