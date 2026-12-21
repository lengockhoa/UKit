// @test-size medium — 8 driving cases over one shared measured drive (integration budget 20)
import { afterAll, describe, it } from 'vitest';
import {
  expectGapTie, expectRowIdentity, isSaneMs, nativeReplacementDrive, teardownLane5Drives, title,
} from './helpers-lane5.js';

const drive = nativeReplacementDrive();
let driveRecord = null;
const record = async () => { driveRecord ??= await drive; return driveRecord; };

afterAll(() => { teardownLane5Drives(); });

describe('V5-13 native replacement measured (173-180)', () => {
  it(title('173', 'reassess on caller-scope expansion — 12→24 files re-measured per side'), { timeout: 300_000 }, async () => {
    const id = '173';
    expectRowIdentity(id, title('173', 'reassess on caller-scope expansion — 12→24 files re-measured per side'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const r = rec.reassessment;
    // trigger + authority + supported behavior
    if (r.trigger !== 'affected caller scope expanded: 12 -> 24 files (re-measured per side in child processes)') throw new Error(`173 trigger: ${r.trigger}`);
    if (r.callersBefore !== 12 || r.callersAfter !== 24) throw new Error(`173 caller scope: ${r.callersBefore} -> ${r.callersAfter}`);
    if (r.ownerAuthority !== 'unchanged — template_project/.claude/ukit/index/lib/native.mjs runNativeOp stays the canonical owner') throw new Error(`173 authority: ${r.ownerAuthority}`);
    if (!r.reassessed || r.decisionAfter !== r.decisionAfterRecomputed) throw new Error('173 decision was not re-derived from the new measured totals');
    // every sample is a real bounded measured number from a child process
    for (const side of ['js', 'native']) {
      for (const scope of ['before', 'after']) {
        if (!r.measuredSamples[scope][side].length) throw new Error(`173 no ${side} samples at ${scope}`);
        for (const ms of r.measuredSamples[scope][side]) if (!isSaneMs(ms)) throw new Error(`173 unreal measured sample: ${ms}`);
      }
    }
  });

  it(title('174', 'smallest config-only change wins; broad unmeasured rewrite refused'), { timeout: 300_000 }, async () => {
    const id = '174';
    expectRowIdentity(id, title('174', 'smallest config-only change wins; broad unmeasured rewrite refused'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const s = rec.smallestChange;
    if (s.filesTouched !== 0 || s.codeRewrites !== 0) throw new Error(`174 smallest change is not config-only: ${s.filesTouched} files, ${s.codeRewrites} rewrites`);
    if (s.choice.chosen !== 'smallest-config-only-native-batch') throw new Error(`174 chose: ${s.choice.chosen}`);
    const broad = s.choice.rows.find((row) => row.name === 'broad-tree-rewrite-restrip');
    if (!broad || broad.eligible !== false) throw new Error('174 broad rewrite was not refused');
    if (!broad.why.includes('end-to-end proof missing') || !broad.why.includes('total elapsed time not measured')) throw new Error(`174 refusal reasons: ${broad.why.join('; ')}`);
    if (s.gate.noBaseline.allowed !== false || s.gate.noBottleneck.allowed !== false || s.gate.allowed.allowed !== true) throw new Error('174 optimizationGate teeth wrong');
    if (s.contractOk !== s.acceptanceContract.files) throw new Error(`174 acceptance contract on real tree: ${s.contractOk}/${s.acceptanceContract.files}`);
    for (const ms of s.measured.samplesMs) if (!isSaneMs(ms)) throw new Error(`174 unreal measured sample: ${ms}`);
  });

  it(title('175', 'all diagnostics linked to the canonical evidence producer'), { timeout: 300_000 }, async () => {
    const id = '175';
    expectRowIdentity(id, title('175', 'all diagnostics linked to the canonical evidence producer'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const p = rec.producerRecord;
    if (!p.producer.includes('scripts/bench/speed-compare.mjs') || !p.producer.includes('comparisonRecord')) throw new Error(`175 producer is not the canonical producer: ${p.producer}`);
    if (p.allLinked !== true) throw new Error(`175 unlinked observations: ${p.linkedObservations.join(', ')}`);
    if (p.foreignObservation.linked !== false) throw new Error('175 foreign observation was not refused by the linkage check');
    if (!p.linkedObservations.length) throw new Error('175 no linked observations recorded');
    if (p.nativeDiagnostic === null || typeof p.nativeDiagnostic !== 'object') throw new Error('175 no native diagnostic status');
  });

  it(title('176', 'fresh session reproduces every recorded digest from the package alone'), { timeout: 300_000 }, async () => {
    const id = '176';
    expectRowIdentity(id, title('176', 'fresh session reproduces every recorded digest from the package alone'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const c = rec.continuation;
    if (!c.packageFields.includes('commit') || !c.packageFields.includes('outputs') || !c.packageFields.includes('workload') || !c.packageFields.includes('install')) throw new Error(`176 package fields: ${c.packageFields.join(', ')}`);
    if (c.freshSession.backendOk !== true) throw new Error('176 fresh session did not resolve the backend');
    if (c.freshSession.covered !== 24) throw new Error(`176 fresh session covered ${c.freshSession.covered} slots, want 24`);
    if (c.digestsMatch !== true) throw new Error('176 fresh session digests did not match the recorded outputs');
    if (!isSaneMs(c.freshSession.elapsedMs)) throw new Error(`176 unreal continuation time: ${c.freshSession.elapsedMs}`);
  });

  it(title('177', 'ready condition from observable policy, source, and execution state'), { timeout: 300_000 }, async () => {
    const id = '177';
    expectRowIdentity(id, title('177', 'ready condition from observable policy, source, and execution state'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const r = rec.readiness;
    if (r.ready !== true) throw new Error('177 ready condition did not hold');
    if (r.policy.disabledProbe.ok !== false || r.policy.disabledProbe.reason !== 'disabled') throw new Error(`177 policy probe: ${JSON.stringify(r.policy.disabledProbe)}`);
    if (r.source.checksumVerified !== true) throw new Error('177 source state: binary checksum not verified against the real manifest');
    if (r.executionState.backendOk !== true || r.executionState.backendSource !== 'installed') throw new Error(`177 execution state: ${r.executionState.backendSource}`);
    if (!r.executionState.capabilities.includes('hash') || !r.executionState.capabilities.includes('strip')) throw new Error(`177 capabilities: ${JSON.stringify(r.executionState.capabilities)}`);
    if (r.executionState.realOpCovered !== 4) throw new Error(`177 execution probe covered ${r.executionState.realOpCovered}`);
    if (process.platform === 'darwin' || process.platform === 'linux') {
      const t = r.executionState.timeProbe;
      if (!t || !Number.isFinite(t.peakRssKb) || t.peakRssKb <= 0) throw new Error('177 no real parsed RSS sample');
    }
  });

  it(title('178', 'copies/settings dependency checked with mutation and setting teeth'), { timeout: 300_000 }, async () => {
    const id = '178';
    expectRowIdentity(id, title('178', 'copies/settings dependency checked with mutation and setting teeth'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const d = rec.dependencyCheck;
    if (d.copiesValidUnderCandidate !== true) throw new Error('178 generated copies were not valid under the candidate');
    if (d.checkedRels !== 6) throw new Error(`178 checked ${d.checkedRels} copy rels`);
    if (d.settingsDependency.behaviorAtTightSetting === 'all-slots-string') throw new Error('178 maxBytes 64 did not flip candidate behavior');
    if (d.staleDetection.detected !== true) throw new Error(`178 stale copy not detected after code mutation of ${d.staleDetection.mutatedRel}`);
  });

  it(title('179', 'exact recovery/fallback verified on a real material failure'), { timeout: 300_000 }, async () => {
    const id = '179';
    expectRowIdentity(id, title('179', 'exact recovery/fallback verified on a real material failure'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const r = rec.recovery;
    if (r.materialFailure.backendReason !== 'disabled' || r.materialFailure.nativeAnswer !== 'null') throw new Error(`179 material failure: ${JSON.stringify(r.materialFailure)}`);
    if (r.fallback.slotsCompleted !== r.fallback.of) throw new Error(`179 fallback completed ${r.fallback.slotsCompleted}/${r.fallback.of}`);
    if (r.recoveryVerified !== true) throw new Error('179 recovery condition was not really verified');
    if (r.order.join('|') !== 'fail-observed (exact reason: disabled)|fallback-completed (JS reference, every slot)|recovery-verified (real native outputs again)') throw new Error(`179 order: ${r.order.join(' | ')}`);
  });

  it(title('180', 'supported input + failure semantics preserved by the improvement'), { timeout: 300_000 }, async () => {
    const id = '180';
    expectRowIdentity(id, title('180', 'supported input + failure semantics preserved by the improvement'), 'b40 lane5');
    expectGapTie(id, 'b40 lane5');
    const rec = await record();
    const s = rec.semantics;
    if (s.supportedInput.nativeMatchesJs !== true) throw new Error('180 supported inputs diverge from the JS reference');
    if (s.tooLarge.agreed !== true || s.tooLarge.jsDecides !== true) throw new Error('180 too-large semantics broken');
    if (s.missing.nativeLeftOut !== true || s.missing.jsDecision === 'fabricated') throw new Error('180 missing-input semantics broken');
    if (s.disabled.nativeAnswer !== 'null') throw new Error('180 disabled semantics broken');
    if (!isSaneMs(s.improvementMeasured.totalMs)) throw new Error(`180 unreal measured total: ${s.improvementMeasured.totalMs}`);
    if (s.improvementMeasured.gate !== 'measured') throw new Error('180 improvement gate not measured');
  });
});
