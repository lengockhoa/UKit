// @test-serial: it compares measured times
// @test-size medium
// Batch 41 lane 7, file A — V5-02 auto-Goal activation at first dispatch (rows 222/225/227/228/235).
// Each row drives the REAL mission goal runtime in its own child process (temp project root +
// temp HOME), then asserts every clause of the master sentence on the measured/recorded output.
// Runs under the plain node test runner (node --test); not vitest.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, rowTitle, assertSentence, teardownLane7Drives, writeArtifact,
  goalActivationDrive, WL_GOAL_COLD,
} from './helpers-lane7.js';

describe('b41 lane7 V5-02 auto-Goal activation (file A)', () => {
  afterEach(teardownLane7Drives);

  it(rowTitle('V5-02:222', SENTENCES['V5-02:222'], 'driven: dispatchStart auto-activation measured twice on equivalent workload records; the comparator returns a measured verdict and refuses the cache-state-mismatched pair'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:222', SENTENCES['V5-02:222']);
    const d = goalActivationDrive();
    // equivalent actual obligations and workload: both records carry the same workload object
    assert.equal(d.workloadEquivalent, true);
    assert.equal(d.records.current.workload.command, WL_GOAL_COLD.command);
    assert.deepEqual(d.records.current.workload, d.records.candidate.workload);
    // the measured verdict on the current vs candidate cold paths
    const cmp = d.comparison;
    assert.ok(['faster', 'slower', 'equal'].includes(cmp.verdict), `expected a measured verdict, got ${cmp.verdict}`);
    assert.equal(typeof cmp.deltaPct, 'number');
    assert.ok(Number.isFinite(cmp.baselineMs) && cmp.baselineMs > 0, `baselineMs ${cmp.baselineMs}`);
    assert.ok(Number.isFinite(cmp.candidateMs) && cmp.candidateMs > 0, `candidateMs ${cmp.candidateMs}`);
    assert.ok(cmp.baselineRef && cmp.candidateRef);
    // the comparator still refuses the pair whose cache state differs
    assert.equal(d.coldWarmFair.fair, false);
    assert.ok(d.coldWarmFair.reasons.includes('cache state differs (cold vs warm)'));
    writeArtifact('lane7-goal-activation.json', {
      comparison: cmp, coldWarmFair: d.coldWarmFair, medians: d.medians,
      capacity: d.capacity, clock: d.clock, reproduction: d.reproduction,
    });
  });

  it(rowTitle('V5-02:225', SENTENCES['V5-02:225'], 'driven: the owner work order binds the activated goal, advisor work and the bash job attach to it without activating, the manual close keeps its contract and the warm dispatch re-activates'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:225', SENTENCES['V5-02:225']);
    const { s0 } = goalActivationDrive().samples;
    // manual owner Goal route: the goal binds to the recorded owner work order
    assert.equal(s0.first.ok, true);
    assert.equal(s0.first.activated, true);
    assert.equal(s0.first.promptId, s0.ownerPrompt.promptId);
    assert.equal(s0.ownerPrompt.origin, 'user');
    assert.equal(s0.first.jobStarted, true);
    // a joining dispatch reuses the open goal without a second activation
    assert.equal(s0.second.ok, true);
    assert.equal(s0.second.activated, false);
    assert.equal(s0.second.goalId, s0.first.goalId);
    // the advisor route attaches work to the existing goal and never activates one
    assert.equal(s0.advisor.ok, true);
    assert.equal(s0.advisor.goalId, s0.first.goalId);
    assert.equal(s0.advisor.skipped, null);
    assert.equal(s0.counts.goalWork, 1);
    // the bash job route attaches its job to the same goal
    assert.equal(s0.job.ok, true);
    assert.equal(s0.job.goalId, s0.first.goalId);
    assert.equal(s0.counts.goalJob, 1);
    // exactly two activations across the whole lifecycle: the cold first dispatch and the warm one
    assert.equal(s0.counts.goalActivate, 2);
    // the manual owner close keeps its contract; the next dispatch re-activates on a new goal
    assert.equal(s0.closed.ok, true);
    assert.equal(s0.warm.ok, true);
    assert.equal(s0.warm.activated, true);
    assert.equal(s0.distinctGoalIds.length, 2);
    assert.match(s0.during.render, /^goal G-[0-9a-f]+ \(from P-1\): 2 dispatch\(es\)/);
  });

  it(rowTitle('V5-02:227', SENTENCES['V5-02:227'], 'driven: recorded goal.support deep-equals goalSupport computed from the same observed probe for claude (no probe), codex (verified native probe) and an unobserved engine'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:227', SENTENCES['V5-02:227']);
    const d = goalActivationDrive();
    const s0 = d.samples.s0;
    const codex = d.samples.supportCodex;
    const unknown = d.samples.supportUnknown;
    // the recorded support is exactly what was observed — nothing more is claimed
    assert.deepEqual(codex.activateEvent.support, codex.support);
    assert.deepEqual(s0.activateEvent.support, s0.supportNoProbe);
    // claude with no probe: ukit-continuation at the dispatchStart operation, fallback named
    assert.equal(s0.activateEvent.support.host, 'claude');
    assert.equal(s0.activateEvent.support.mode, 'ukit-continuation');
    assert.equal(s0.activateEvent.support.operation, 'dispatchStart');
    assert.equal(s0.activateEvent.support.fallbackReason, 'native-goal-not-probed');
    assert.equal(s0.activateEvent.support.continuationOwner, 'ukit-executor');
    assert.equal(s0.activateEvent.support.adapterVersion, 2);
    assert.ok(Array.isArray(s0.activateEvent.support.limits) && s0.activateEvent.support.limits.length === 3);
    // codex with a verified native probe: native mode at the probed operation, host-native owner
    assert.equal(codex.activateEvent.support.host, 'codex');
    assert.equal(codex.activateEvent.support.mode, 'native');
    assert.equal(codex.activateEvent.support.operation, 'b41-native-goal-probe');
    assert.equal(codex.activateEvent.support.continuationOwner, 'host-native-goal');
    assert.equal(codex.activateEvent.support.fallbackReason, undefined);
    // an engine never observed: host stays unknown, nothing claimed beyond that
    assert.equal(unknown.activateEvent.support.host, 'unknown');
    assert.equal(unknown.activateEvent.support.mode, 'ukit-continuation');
    assert.equal(unknown.activateEvent.support.operation, 'dispatchStart');
  });

  it(rowTitle('V5-02:228', SENTENCES['V5-02:228'], 'driven: capacity changes + cache-state refusal + a Date.now-vs-performance.now clock cross-check + a tolerance reproduce run confirm what can invalidate comparable delivery time'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:228', SENTENCES['V5-02:228']);
    const d = goalActivationDrive();
    const { s0 } = d.samples;
    // authentic lifecycle evidence: the goal.activate event timestamp against the measured span
    assert.ok(Number.isFinite(s0.activateEventTs) && Number.isFinite(s0.wallStartMs));
    assert.ok(Number.isFinite(s0.activatedMs) && s0.activatedMs > 0);
    assert.equal(d.clock.agree, true, JSON.stringify(d.clock));
    assert.ok(Number.isFinite(d.clock.diffMs));
    // environment change: cache state moved cold → warm and the comparator names it
    assert.equal(d.capacity.changed, true);
    assert.ok(d.capacity.changes.some((c) => c.what === 'cache-state'));
    assert.equal(d.coldWarmFair.fair, false);
    assert.ok(d.coldWarmFair.reasons.includes('cache state differs (cold vs warm)'));
    // candidate change: an identical rerun must reproduce inside the tolerance, or name the deviation
    const rep = d.reproduction;
    assert.equal(typeof rep.devPct, 'number');
    assert.ok(rep.devPct >= 0);
    assert.ok(rep.reproduced === true || (typeof rep.reason === 'string' && rep.reason.length > 0), JSON.stringify(rep));
  });

  it(rowTitle('V5-02:235', SENTENCES['V5-02:235'], 'driven: the smallest scope is the one goal-less dispatchStart that auto-activates — advisor/job calls and the join dispatch produce zero extra activations and the record carries the minimal check set'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:235', SENTENCES['V5-02:235']);
    const d = goalActivationDrive();
    const { s0 } = d.samples;
    // the driven surface is exactly the goal runtime module
    assert.equal(s0.surface, 'template_project/.claude/ukit/runtime/mission/goal.mjs');
    // exactly the two goal-less dispatchStart calls auto-activate; nothing else did
    assert.equal(s0.first.activated, true);
    assert.equal(s0.warm.activated, true);
    assert.equal(s0.second.activated, false);
    assert.equal(s0.counts.goalActivate, 2);
    assert.equal(s0.counts.dispatch, 3);
    assert.equal(s0.counts.dispatchEnd, 2);
    // advisor + job routes attach to the existing goal instead of widening the change
    assert.equal(s0.advisor.goalId, s0.first.goalId);
    assert.equal(s0.job.goalId, s0.first.goalId);
    // the measured record keeps the smallest actual scope: 3 obligations, 2 checks, 1 sample
    assert.equal(d.records.current.workload.outputObligations.length, 3);
    assert.equal(d.records.current.selectedChecks.length, 2);
    assert.equal(d.variabilityCurrent.n, 1);
    assert.ok(WL_GOAL_COLD.inputFixture.includes('one recorded owner work-order prompt'));
    assert.ok(Number.isFinite(s0.activatedMs) && s0.activatedMs > 0);
  });
});
