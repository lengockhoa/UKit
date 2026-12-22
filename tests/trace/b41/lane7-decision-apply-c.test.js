// @test-size medium
// Batch 41 lane 7, file C — V5-03 Auto Decision application (rows 071/094/132/155/193/216/431).
// Each row drives the REAL decision modules (src/decision/accept.js, registry.js,
// runtimeDecide.js, lease.js and the comparator gates) in per-side child processes with a
// temp HOME, then asserts every clause of the master sentence on the measured/recorded output.
// Runs under the plain node test runner (node --test); not vitest.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, rowTitle, assertSentence, teardownLane7Drives, writeArtifact,
  decisionSidesDrive, decisionFactsDrive,
  leaseFreshComparison, deciderRegistryComparison, nodeRegistryComparison,
  staleValidationComparison, thresholdConfigComparison,
} from './helpers-lane7.js';

describe('b41 lane7 V5-03 Auto Decision application (file C)', () => {
  afterEach(teardownLane7Drives);

  it(rowTitle('V5-03:071', SENTENCES['V5-03:071'], 'driven: lease-reuse vs fresh decide measured at equivalent workload — the caching path makes zero gateway calls while the authority precedence ladder (guard, saved preference, calibration) is unchanged'), { timeout: 300_000 }, async () => {
    assertSentence('V5-03:071', SENTENCES['V5-03:071']);
    const lf = leaseFreshComparison();
    // actual workflow impact: a fair, measured comparison decides the caching question
    assert.equal(lf.fairness.fair, true);
    assert.equal(lf.time.status, 'measured');
    assert.ok(['faster', 'slower', 'equal'].includes(lf.time.result.verdict), JSON.stringify(lf.time));
    assert.ok(Number.isFinite(lf.medians.fresh) && lf.medians.fresh > 0);
    assert.ok(Number.isFinite(lf.medians.lease) && lf.medians.lease > 0);
    assert.equal(lf.record.complete, true);
    // the caching abstraction performs zero gateway calls while the lease holds
    const sides = decisionSidesDrive();
    assert.equal(sides.leaseReuse.counts.gatewayCalls, 0);
    assert.equal(sides.leaseReuse.counts.leaseConsumes, 400);
    assert.equal(sides.freshDecide.counts.gatewayCalls, 400);
    assert.equal(sides.freshDecide.counts.gatewayCalls, sides.freshDecide.counts.decideAcceptanceCalls);
    assert.equal(lf.repeatedWork.verdict, 'less-duplicate-work');
    assert.equal(lf.repeatedWork.rows.find((r) => r.op === 'gatewayCalls').candidate, 0);
    // authority precedence is identical on both paths (recorded receipts, not assumptions)
    const F = decisionFactsDrive();
    assert.equal(F.receipts.guardBlocked.reason, 'guard-blocked');
    assert.equal(F.receipts.guardBlocked.receipt.confidence, 0.9);
    assert.equal(F.receipts.equivalentOptions.reason, 'equivalent-options');
    assert.equal(F.receipts.savedPreference.applied, true);
    assert.equal(F.receipts.savedPreference.value, 'delivery');
    assert.equal(F.receipts.savedPreference.receipt.eligibility.source, 'saved-preference');
    assert.equal(F.receipts.uncalibrated.reason, 'uncalibrated');
    // the measured choice picks among eligible options on real end-to-end proofs
    assert.ok(['fresh-decide', 'lease-reuse'].includes(lf.choice.chosen));
    assert.equal(lf.choice.rows.every((r) => r.eligible === true), true);
    writeArtifact('lane7-lease-fresh.json', {
      fairness: lf.fairness, time: lf.time, medians: lf.medians,
      repeatedWork: lf.repeatedWork, choice: lf.choice,
    });
  });

  it(rowTitle('V5-03:094', SENTENCES['V5-03:094'], 'driven: composed vs isolated registry decide loops measured at equivalent workload, with the minimal scoped request shape and the entry-provided candidate options captured'), { timeout: 300_000 }, async () => {
    assertSentence('V5-03:094', SENTENCES['V5-03:094']);
    const dr = deciderRegistryComparison();
    // a credible measured comparison selects between the two registry primitives
    assert.equal(dr.fairness.fair, true);
    assert.equal(dr.time.status, 'measured');
    assert.ok(['faster', 'slower', 'equal'].includes(dr.time.result.verdict), JSON.stringify(dr.time));
    assert.ok(Number.isFinite(dr.medians.composed) && dr.medians.composed > 0);
    assert.ok(Number.isFinite(dr.medians.isolated) && dr.medians.isolated > 0);
    assert.equal(dr.record.complete, true);
    assert.equal(dr.choice.rows.length, 2);
    // scoped decision request: minimal state packet, one question, runtime boundary
    const F = decisionFactsDrive();
    assert.equal(F.scopedRequest.boundary, 'runtime');
    assert.deepEqual(F.scopedRequest.statePacketKeys, ['decisionKey', 'eventType', 'nodeId', 'planInstanceId', 'reason', 'stateVersion']);
    assert.equal(F.scopedRequest.questionCount, 1);
    // actual available options come from the registry entry
    assert.equal(dr.questions.composed.decisionKey, 'runtime.stall_action.v1');
    assert.deepEqual(dr.questions.composed.candidates, ['continue_observe', 'request_nudge', 'escalate']);
    // an unregistered key never reaches the transport — the recovery path stays conservative
    assert.equal(F.decisions.unregistered.code, 'invalid');
    assert.equal(F.decisions.unregistered.action, 'escalate');
    assert.equal(F.scopedRequest.callsBeforeUnregistered, 1);
    assert.equal(F.decisions.valid.decidedBy, 'model');
    assert.equal(F.decisions.valid.action, 'continue_observe');
  });

  it(rowTitle('V5-03:132', SENTENCES['V5-03:132'], 'driven: the intake decision re-serve comparison is measured, and the Playbook-routed apply-class entry applies the accepted answer with the real threshold and observed model recorded'), { timeout: 300_000 }, async () => {
    assertSentence('V5-03:132', SENTENCES['V5-03:132']);
    const lf = leaseFreshComparison();
    // actual workflow impact on intake: the measured comparison decides the change
    assert.equal(lf.fairness.fair, true);
    assert.equal(lf.time.status, 'measured');
    assert.ok(['faster', 'slower', 'equal'].includes(lf.time.result.verdict), JSON.stringify(lf.time));
    assert.equal(lf.record.complete, true);
    // intake + Playbook: the registry catalog marks route.intent-kind.v1 as the apply-class entry
    const F = decisionFactsDrive();
    assert.ok(F.registry.applyEntries.includes('route.intent-kind.v1'));
    assert.equal(F.registry.intent.applyClass, 'apply');
    assert.equal(F.registry.intent.rolloutStage, 'default');
    assert.equal(F.registry.intent.candidatePolicy, 'owner-shortlist');
    assert.equal(F.registry.valid, true);
    // the applied intake receipt records the real threshold, previous baseline and observed model
    assert.equal(F.receipts.modelApply.applied, true);
    assert.equal(F.receipts.modelApply.value, 'mutation');
    assert.equal(F.receipts.modelApply.receipt.threshold, 0.8);
    assert.equal(F.receipts.modelApply.receipt.previousValue, 'delivery');
    assert.equal(F.receipts.modelApply.receipt.appliedValue, 'mutation');
    assert.equal(F.receipts.modelApply.receipt.observedModel, 'gpt-6-luna');
    assert.equal(F.receipts.modelApply.receipt.contractVersion, '1.0.0');
    assert.equal(F.receipts.modelApply.receipt.eligibility.source, 'model');
  });

  it(rowTitle('V5-03:155', SENTENCES['V5-03:155'], 'driven: registry-candidate vs node-question-block decide loops measured at equivalent workload, both bounded shortlists captured, off-shortlist routing refused and unlike workloads excluded'), { timeout: 300_000 }, async () => {
    assertSentence('V5-03:155', SENTENCES['V5-03:155']);
    const nr = nodeRegistryComparison();
    // credible measured comparison for the ready-queue routing primitive
    assert.equal(nr.fairness.fair, true);
    assert.equal(nr.time.status, 'measured');
    assert.ok(['faster', 'slower', 'equal'].includes(nr.time.result.verdict), JSON.stringify(nr.time));
    assert.ok(Number.isFinite(nr.medians.registry) && nr.medians.registry > 0);
    assert.ok(Number.isFinite(nr.medians.node) && nr.medians.node > 0);
    assert.equal(nr.record.complete, true);
    // configured worker routing: the ready-queue node declares its own bounded outcome list while
    // the catalog source carries the entry's bounded list — same key, two sourcing primitives
    assert.equal(nr.questions.node.decisionKey, 'runtime.node_classify.v1');
    assert.equal(nr.questions.registry.decisionKey, 'runtime.node_classify.v1');
    assert.deepEqual(nr.questions.node.candidates, ['completed', 'failed', 'cancelled', 'escalate']);
    assert.deepEqual(nr.questions.registry.candidates, ['completed', 'failed', 'escalate']);
    for (const c of nr.questions.registry.candidates) {
      assert.ok(nr.questions.node.candidates.includes(c), `catalog candidate ${c} missing from the node list`);
    }
    // the delegation-role route applies the owner shortlist and refuses off-shortlist values
    const F = decisionFactsDrive();
    assert.equal(F.delegation.applyRetriever.applied, true);
    assert.equal(F.delegation.applyRetriever.value, 'retriever');
    assert.equal(F.delegation.refusedOffShortlist.reason, 'off-candidate');
    // materially different workloads are excluded from the comparison, not silently averaged
    assert.equal(nr.scope.included.length, 2);
    assert.equal(nr.scope.excluded.length, 1);
    assert.match(nr.scope.excluded[0].rationale, /materially different workload/);
    writeArtifact('lane7-node-registry.json', {
      fairness: nr.fairness, time: nr.time, medians: nr.medians,
      questions: nr.questions, scope: { included: nr.scope.included.length, excluded: nr.scope.excluded },
    });
  });

  it(rowTitle('V5-03:193', SENTENCES['V5-03:193'], 'driven: apply loops at configured threshold 0.8 vs 0.95 — the comparator refuses the config-differing pair with a named prerequisite while both sides stay measured, and guard/shadow precedence is untouched'), { timeout: 300_000 }, async () => {
    assertSentence('V5-03:193', SENTENCES['V5-03:193']);
    const tc = thresholdConfigComparison();
    // prompt/permission behavior changes through configuration: the gate refuses the unfair pair
    assert.equal(tc.fairness.fair, false);
    assert.ok(tc.fairness.reasons.includes('configuration differs'));
    assert.equal(tc.time.status, 'open');
    assert.equal(typeof tc.time.prerequisite === 'string' && tc.time.prerequisite.length > 0, true);
    // but both sides still carry real measured medians
    assert.ok(Number.isFinite(tc.medians.t080) && tc.medians.t080 > 0);
    assert.ok(Number.isFinite(tc.medians.t095) && tc.medians.t095 > 0);
    // the receipt names the real configured threshold on each side
    assert.equal(tc.receipts.t080.applied, true);
    assert.equal(tc.receipts.t080.threshold, 0.8);
    assert.equal(tc.receipts.t095.applied, false);
    assert.equal(tc.receipts.t095.reason, 'low-confidence');
    assert.equal(tc.receipts.t095.threshold, 0.95);
    assert.equal(tc.receipts.t095.confidence, 0.9);
    // authority precedence is unchanged by the configuration: guard and shadow stay decisive
    const F = decisionFactsDrive();
    assert.equal(F.receipts.guardBlocked.reason, 'guard-blocked');
    assert.equal(F.receipts.shadow.reason, 'accept-disabled');
    assert.equal(F.receipts.lowConfidence.reason, 'low-confidence');
    // the measured totals still let chooseApproach pick on real numbers
    assert.equal(tc.choice.rows.length, 2);
    assert.ok(['threshold-0.8', 'threshold-0.95'].includes(tc.choice.chosen));
    assert.equal(tc.counts.t080.applied, 400);
    assert.equal(tc.counts.t095.refused, 400);
    writeArtifact('lane7-threshold-config.json', {
      fairness: tc.fairness, time: tc.time, medians: tc.medians,
      receipts: tc.receipts, counts: tc.counts, choice: tc.choice,
    });
  });

  it(rowTitle('V5-03:216', SENTENCES['V5-03:216'], 'driven: lease-invalidation vs cache-epoch-close measured at equivalent workload, with the typed invalidation codes, unit contracts and the conservative runtime fallback paths recorded'), { timeout: 300_000 }, async () => {
    assertSentence('V5-03:216', SENTENCES['V5-03:216']);
    const sv = staleValidationComparison();
    // credible measured comparison between the stale-validation primitives
    assert.equal(sv.fairness.fair, true);
    assert.equal(sv.time.status, 'measured');
    assert.ok(['faster', 'slower', 'equal'].includes(sv.time.result.verdict), JSON.stringify(sv.time));
    assert.ok(Number.isFinite(sv.medians.invalidate) && sv.medians.invalidate > 0);
    assert.ok(Number.isFinite(sv.medians.epoch) && sv.medians.epoch > 0);
    assert.equal(sv.repeatedWork.verdict, 'equal');
    assert.equal(sv.record.complete, true);
    // stale decision validation: the typed invalidation trail
    const F = decisionFactsDrive();
    assert.equal(F.leaseUnits.invalidationCodesCount, 10);
    assert.equal(F.leaseUnits.codesIncludePhaseBoundary, true);
    assert.deepEqual(F.leaseUnits.invalidate.codes, ['new-input']);
    assert.equal(F.leaseUnits.invalidate.remaining, 0);
    assert.equal(F.leaseUnits.invalidate.activeAfter, false);
    assert.equal(F.leaseUnits.invalidate.idempotentSameCodes, true);
    assert.equal(F.leaseUnits.consumeInactiveThrew, 'TypeError');
    assert.equal(F.leaseUnits.consumeExhaustedThrew, 'TypeError');
    assert.equal(F.leaseUnits.unknownCodeThrew, 'TypeError');
    assert.equal(F.leaseUnits.badUnitThrew, 'TypeError');
    assert.equal(F.leaseUnits.boundedChoicesThrew, 'TypeError');
    // cache epochs: sensitive changes without proof close the epoch and require preflight
    assert.deepEqual(F.leaseUnits.epoch.modes, ['pre-lane', 'native-cache-safe', 'new-epoch']);
    assert.equal(F.leaseUnits.epoch.preLane.changeMode, 'pre-lane');
    assert.equal(F.leaseUnits.epoch.preLane.requiresPreflight, true);
    assert.equal(F.leaseUnits.epoch.insensitive.changeMode, 'native-cache-safe');
    assert.equal(F.leaseUnits.epoch.insensitive.requiresPreflight, false);
    assert.equal(F.leaseUnits.epoch.sensitiveWithProof.changeMode, 'native-cache-safe');
    assert.equal(F.leaseUnits.epoch.sensitiveWithProof.evidence, 'ev-1');
    assert.equal(F.leaseUnits.epoch.sensitiveWithoutProof.changeMode, 'new-epoch');
    assert.equal(F.leaseUnits.epoch.sensitiveWithoutProof.closedStatus, 'closed');
    assert.equal(F.leaseUnits.epoch.sensitiveWithoutProof.requiresPreflight, true);
    // existing recovery paths stay conservative per decision family
    assert.equal(F.decisions.timeout.code, 'timeout');
    assert.equal(F.decisions.timeout.action, 'continue_observe');
    assert.equal(F.decisions.safeRetryFallback.action, 'no_retry');
    assert.equal(F.decisions.wakeFallback.action, 'escalate');
    assert.equal(F.decisions.lowConfidence.code, 'low_confidence');
    assert.equal(F.vm.fallbackTimeout.fallbackCode, 'timeout');
    assert.equal(F.vm.malformedQuestion.fallbackCode, 'malformed-question');
    assert.equal(F.vm.unregisteredKey.fallbackCode, 'unregistered-key');
    assert.equal(F.vm.adapterFault.fallbackCode, 'adapter-error');
    assert.equal(F.vm.route.action, 'route');
    writeArtifact('lane7-stale-validation.json', {
      fairness: sv.fairness, time: sv.time, medians: sv.medians,
      repeatedWork: sv.repeatedWork, leaseUnits: F.leaseUnits,
    });
  });

  it(rowTitle('V5-03:431', SENTENCES['V5-03:431'], 'driven: the integrated comparison record completes all three gates; a gate-dropped record reports incomplete with a named prerequisite and unlike workloads are excluded — the discriminators fail under partial implementation'), { timeout: 300_000 }, async () => {
    assertSentence('V5-03:431', SENTENCES['V5-03:431']);
    const lf = leaseFreshComparison();
    // integrated measurement: all three gates measured and the record complete
    assert.equal(lf.record.kind, 'measured-comparison-record');
    assert.equal(lf.record.complete, true);
    assert.equal(lf.record.gates.elapsedTime.status, 'measured');
    assert.equal(lf.record.gates.resourceUsage.status, 'measured');
    assert.equal(lf.record.gates.repeatedWork.status, 'measured');
    // scope discriminator: dropping a gate yields an incomplete record, never a silent pass
    assert.equal(lf.partialRecord.complete, false);
    assert.notEqual(lf.partialRecord.gates.resourceUsage.status, 'measured');
    // workload-scope discriminator: unlike workloads are excluded with a rationale
    const nr = nodeRegistryComparison();
    assert.equal(nr.scope.excluded.length, 1);
    assert.match(nr.scope.excluded[0].rationale, /materially different workload/);
    assert.equal(nr.scope.included.length, 2);
    // a claim without a comparable baseline names its prerequisite instead of measuring air
    const F = decisionFactsDrive();
    assert.equal(F.registry.valid, true);
    assert.equal(F.registry.applyEntries.length, 1);
    assert.equal(F.registry.advisoryMissingReason.length, 0);
    // end-to-end proofs: the chosen approach requires eligible, measured options
    assert.equal(lf.choice.rows.length, 2);
    assert.equal(lf.choice.rows.every((r) => r.eligible === true), true);
    assert.ok(lf.choice.rows.every((r) => Number.isFinite(r.totalMs) && r.totalMs > 0));
    const dr = deciderRegistryComparison();
    assert.equal(dr.time.status, 'measured');
    assert.equal(dr.record.complete, true);
  });
});
