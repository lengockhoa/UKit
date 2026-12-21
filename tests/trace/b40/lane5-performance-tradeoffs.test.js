// @test-size medium — 12 driving cases over one shared measured drive (integration budget 20)
import { afterAll, describe, it } from 'vitest';
import {
  expectGapTie, expectRowIdentity, isSaneMs, teardownLane5Drives, title, tradeoffsDrive,
} from './helpers-lane5.js';

const drive = tradeoffsDrive();
let driveRecord = null;
const record = async () => { driveRecord ??= await drive; return driveRecord; };

afterAll(() => { teardownLane5Drives(); });

describe('V5-13 performance tradeoffs measured (208-220)', () => {
  it(title('208', 'generated copies + settings dependency checked with mutation teeth'), { timeout: 300_000 }, async () => {
    const id = '208';
    expectRowIdentity(id, title('208', 'generated copies + settings dependency checked with mutation teeth'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const d = rec.dependencyCheck;
    if (d.copiesValidUnderCandidate !== true) throw new Error('208 generated copies were not valid under the candidate');
    if (d.checkedRels !== 8) throw new Error(`208 checked ${d.checkedRels} copy rels`);
    if (d.settingsDependency.behaviorAtTightSetting === 'all-slots-string') throw new Error('208 maxBytes 64 did not flip candidate behavior');
    if (d.staleDetection.detected !== true) throw new Error(`208 stale copy not detected after code mutation of ${d.staleDetection.mutatedRel}`);
  });

  it(title('209', 'exact recovery/fallback verified on a real material failure'), { timeout: 300_000 }, async () => {
    const id = '209';
    expectRowIdentity(id, title('209', 'exact recovery/fallback verified on a real material failure'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const r = rec.recovery;
    if (r.materialFailure.backendReason !== 'disabled' || r.materialFailure.nativeAnswer !== 'null') throw new Error(`209 material failure: ${JSON.stringify(r.materialFailure)}`);
    if (r.fallback.slotsCompleted !== r.fallback.of) throw new Error(`209 fallback completed ${r.fallback.slotsCompleted}/${r.fallback.of}`);
    if (!isSaneMs(r.fallback.measuredMs)) throw new Error(`209 unreal fallback time: ${r.fallback.measuredMs}`);
    if (r.recoveryVerified !== true) throw new Error('209 recovery condition was not really verified');
    if (r.order.join('|') !== 'fail-observed (exact reason: disabled)|fallback-completed (real measured run)|recovery-verified (real native outputs)') throw new Error(`209 order: ${r.order.join(' | ')}`);
  });

  it(title('210', 'supported input + failure semantics preserved by the improvement'), { timeout: 300_000 }, async () => {
    const id = '210';
    expectRowIdentity(id, title('210', 'supported input + failure semantics preserved by the improvement'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const s = rec.semantics;
    if (s.supportedInput.nativeMatchesJs !== true) throw new Error('210 supported inputs diverge from the JS reference');
    if (s.tooLarge.nativeLeftOut !== true || s.tooLarge.jsReferenceDecides !== true) throw new Error('210 too-large semantics broken');
    if (s.missing.nativeLeftOut !== true) throw new Error('210 missing-input semantics broken');
    if (s.disabled.nativeAnswer !== 'null') throw new Error('210 disabled semantics broken');
    if (!isSaneMs(s.improvementMeasured.totalMs)) throw new Error(`210 unreal measured total: ${s.improvementMeasured.totalMs}`);
    for (const ms of s.improvementMeasured.samplesMs) if (!isSaneMs(ms)) throw new Error(`210 unreal sample: ${ms}`);
  });

  it(title('211', 'custom maxBytes honored + ownership protections hold along the cleanup'), { timeout: 300_000 }, async () => {
    const id = '211';
    expectRowIdentity(id, title('211', 'custom maxBytes honored + ownership protections hold along the cleanup'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const c = rec.customSettings;
    if (c.honored !== true) throw new Error(`211 custom maxBytes ${c.customMaxBytes} not honored (too-large slot did not map null)`);
    if (c.authorizedStripped !== 8) throw new Error(`211 authorized files stripped: ${c.authorizedStripped}`);
    if (c.outsideScopeWrites !== 0) throw new Error(`211 ownership broken: ${c.outsideScopeWrites} outside-scope writes`);
  });

  it(title('212', 'scoped work attributable to its original controller and operation'), { timeout: 300_000 }, async () => {
    const id = '212';
    expectRowIdentity(id, title('212', 'scoped work attributable to its original controller and operation'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const a = rec.attribution;
    if (a.controllers.length !== 2) throw new Error(`212 ${a.controllers.length} controllers recorded`);
    const [c1, c2] = a.controllers;
    if (c1.operationRef === c2.operationRef) throw new Error('212 the two controllers share one operationRef');
    for (const c of a.controllers) {
      if (!Number.isFinite(c.peakRssBytes) || c.peakRssBytes <= 0) throw new Error(`212 unreal resource usage for ${c.controller}`);
      if (!c.counts || c.counts.stripCalls == null || c.counts.files == null) throw new Error(`212 no real strip counts for ${c.controller}`);
    }
    if (a.claimRefs.baselineRef !== c1.operationRef || a.claimRefs.candidateRef !== c2.operationRef) throw new Error('212 attribution rows do not carry each controller own operationRef');
    if (a.claimRefs.verdict == null) throw new Error('212 no measured verdict');
  });

  it(title('213', 'four-field record from one real applied scoped cleanup'), { timeout: 300_000 }, async () => {
    const id = '213';
    expectRowIdentity(id, title('213', 'four-field record from one real applied scoped cleanup'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const f = rec.fourField;
    if (!f.trigger.chosen) throw new Error('213 trigger does not name the recorded selection');
    if (f.trigger.operationRef !== 'b40-lane5-performance-tradeoffs:op:apply-cleanup') throw new Error(`213 trigger ref: ${f.trigger.operationRef}`);
    if (f.input.rels.length !== 6) throw new Error(`213 input rels: ${f.input.rels.length}`);
    if (f.returnValue.slotsStripped !== 6) throw new Error(`213 return value: ${f.returnValue.slotsStripped} slots`);
    if (!isSaneMs(f.returnValue.measuredMs)) throw new Error(`213 unreal measured strip time: ${f.returnValue.measuredMs}`);
    if (!Number.isFinite(f.returnValue.capture.peakRssBytes) || f.returnValue.capture.peakRssBytes <= 0) throw new Error('213 return value carries no real resource usage');
    if (f.sideEffects.authorizedFilesWritten !== 6 || f.sideEffects.outsideScopeWrites !== 0) throw new Error(`213 side effects: ${JSON.stringify(f.sideEffects)}`);
  });

  it(title('215', 'decisions bound to current candidate — changed candidate re-measured'), { timeout: 300_000 }, async () => {
    const id = '215';
    expectRowIdentity(id, title('215', 'decisions bound to current candidate — changed candidate re-measured'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const b = rec.candidateBinding;
    if (b.fpA === b.fpB) throw new Error('215 candidate fingerprints identical');
    if (b.recARef === b.recBRef) throw new Error('215 decision records share one operationRef');
    if (!isSaneMs(b.changedCandidateMeasuredMs)) throw new Error(`215 changed candidate carries no real sample: ${b.changedCandidateMeasuredMs}`);
    if (!b.verifierNoFpReasons.includes('baseline verifier run has no candidate fingerprint')) throw new Error(`215 verifier refusal: ${b.verifierNoFpReasons.join('; ')}`);
    if (!b.sameCandidateReasons.includes('both runs are on the same candidate')) throw new Error(`215 same-candidate refusal: ${b.sameCandidateReasons.join('; ')}`);
    if (b.partitionExcluded.length !== 1 || !/materially different workload/.test(b.partitionExcluded[0].rationale)) throw new Error('215 out-of-scope run was not excluded');
  });

  it(title('216', 'credible measured comparison selects the primitive (real decider)'), { timeout: 300_000 }, async () => {
    const id = '216';
    expectRowIdentity(id, title('216', 'credible measured comparison selects the primitive (real decider)'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const s = rec.selection;
    const expected = s.totalsMs.native < s.totalsMs.js ? 'native-batch' : 'js-reference-per-file';
    if (s.choice.chosen !== expected) throw new Error(`216 selection ${s.choice.chosen} does not follow the measured totals ${JSON.stringify(s.totalsMs)}`);
    const broad = s.choice.rows.find((row) => row.name === 'broad-unmeasured-rewrite');
    if (!broad || broad.eligible !== false || !broad.why.includes('end-to-end proof missing')) throw new Error(`216 broad rewrite not refused: ${broad && broad.why}`);
    if (s.record.complete !== true) throw new Error('216 comparison record incomplete');
    if (s.parityDecision.decision !== (s.measuredRatio >= 2 ? 'consider-native' : 'keep-js')) throw new Error(`216 shipped decider vs measured ratio ${s.measuredRatio}: ${s.parityDecision.decision}`);
    for (const ms of [s.totalsMs.js, s.totalsMs.native]) if (!isSaneMs(ms)) throw new Error(`216 unreal measured total: ${ms}`);
  });

  it(title('217', 'installed-adapter status ledger: executed, shipped, and unobservable parts'), { timeout: 300_000 }, async () => {
    const id = '217';
    expectRowIdentity(id, title('217', 'installed-adapter status ledger: executed, shipped, and unobservable parts'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const entries = rec.installedAdapter;
    if (entries.length !== 4) throw new Error(`217 ${entries.length} status entries, want 4`);
    const executed = entries.filter((e) => e.status === 'executed-in-installed-copy');
    if (executed.length !== 3) throw new Error(`217 executed entries: ${executed.map((e) => e.name).join(', ')}`);
    if (!executed.every((e) => e.evidence && Object.keys(e.evidence).length > 0)) throw new Error('217 an executed entry carries no real evidence');
    const maintainer = entries.find((e) => e.name.startsWith('maintainer batch runner'));
    if (maintainer.status !== 'not-shipped-in-installed-package' || !/maintainer-tree only/.test(maintainer.reason)) throw new Error(`217 unobservable part status: ${maintainer.status} — ${maintainer.reason}`);
    const cleanup = executed.find((e) => e.name.startsWith('scoped cleanup op'));
    if (!cleanup || cleanup.evidence.covered !== 2) throw new Error(`217 installed cleanup op did not really strip: ${JSON.stringify(cleanup && cleanup.evidence)}`);
  });

  it(title('218', 'validation placement: mint-time refusals before any downstream effect'), { timeout: 300_000 }, async () => {
    const id = '218';
    expectRowIdentity(id, title('218', 'validation placement: mint-time refusals before any downstream effect'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const v = rec.validationPlacement;
    if (v.refusalWorkload !== 'workload command required') throw new Error(`218 workload refusal: ${v.refusalWorkload}`);
    if (v.refusalProvenance !== 'provenance needs commit and sha256 candidate fingerprint') throw new Error(`218 provenance refusal: ${v.refusalProvenance}`);
    if (v.refusalUnselected !== 'accepted evidence for unselected check(s): contributor-side-channel') throw new Error(`218 unselected refusal: ${v.refusalUnselected}`);
    if (v.validClaimStatus !== 'measured') throw new Error('218 a fully validated record failed to flow downstream');
    if (!/resource usage not measured on every side: cpuSystemMs/.test(v.lateClaimPrerequisite)) throw new Error(`218 late-shape prerequisite: ${v.lateClaimPrerequisite}`);
    if (v.order[0] !== 'baselineRecord (validation at mint)') throw new Error(`218 order: ${v.order.join(' | ')}`);
  });

  it(title('219', 'unchanged evidence reused byte-identical; changed evidence re-measured'), { timeout: 300_000 }, async () => {
    const id = '219';
    expectRowIdentity(id, title('219', 'unchanged evidence reused byte-identical; changed evidence re-measured'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const u = rec.reuse;
    if (u.runCount !== 2) throw new Error(`219 run count: ${u.runCount} (want 1 real run + 1 changed-input run)`);
    if (u.reusedIdentical !== true) throw new Error('219 reused record differs from the first measurement');
    if (!isSaneMs(u.firstRun.elapsedMs)) throw new Error(`219 unreal measured run time: ${u.firstRun.elapsedMs}`);
    if (u.changedRunOperationRef === u.firstRun.operationRef) throw new Error('219 changed evidence did not take a fresh operationRef');
    if (!/no comparable measurement/.test(u.gateUnmeasuredReason)) throw new Error(`219 shipped gate did not refuse unmeasured input: ${u.gateUnmeasuredReason}`);
    if (!(u.gateReal.bestBatchMs > 0) || !(u.gateReal.bestReuseMs > 0)) throw new Error(`219 shipped gate consumed unreal numbers: ${JSON.stringify({ bestBatchMs: u.gateReal.bestBatchMs, bestReuseMs: u.gateReal.bestReuseMs })}`);
    // order-independence: persistent reuse only when the recorded run is actually the faster option
    if (u.gateReal.persistentReuse !== (u.gateReal.bestReuseMs < u.gateReal.bestBatchMs * 0.8)) throw new Error(`219 persistentReuse ${u.gateReal.persistentReuse} does not follow the real numbers (${u.gateReal.bestReuseMs} vs ${u.gateReal.bestBatchMs})`);
  });

  it(title('220', 'requirement + scope references retained across a real cleanup change'), { timeout: 300_000 }, async () => {
    const id = '220';
    expectRowIdentity(id, title('220', 'requirement + scope references retained across a real cleanup change'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const r = rec.requirementScope;
    if (!r.requirementRef.includes('V5-13:220')) throw new Error(`220 requirement ref: ${r.requirementRef}`);
    if (!r.scopeRef.includes('stripCommentsStringAware') || !r.scopeRef.includes('nativeStripFiles')) throw new Error(`220 scope ref: ${r.scopeRef}`);
    if (r.variantA.files === r.variantB.files) throw new Error('220 the cleanup change was not real (same file count)');
    for (const ms of r.variantB.samplesMs) if (!isSaneMs(ms)) throw new Error(`220 unreal changed-cleanup sample: ${ms}`);
    if (!r.variantA.samplesMs.length) throw new Error('220 variant A carries no measured samples');
  });
});
