// Batch-46 lane 5, file B of 2 — class=measure, V5-12 workstream sweep. Rows 11-20 of the batch
// rows (lane5-rows.json): V5-12:143/147/181/185/202/206/221/222/224/283. Every driving it() below
// waits on the memoized lane5Record() (or minutesRecord() for the minutes-scale row) built by
// helpers-lane5.js from REAL measured drives — real child-process boundary stages over a 2MB
// payload, real read-once/double-read variant children over a 3.2MB fixture (with a jittered
// noisy variant), real environment/variability captures, real outcome phases through the real
// post-edit-verify Safe Patch surface, real tar packaging, real optimization-gate and
// chooseApproach selections, a real minutes-scale pytest run of the shipped test-batches runner,
// and the shipped scripts/bench/speed-compare.mjs gates over those samples — and asserts the
// measured outcomes its master sentence names, then persists the row evidence artifact. Numbers
// come from the real runs; gates/bounds only, never an invented metric.
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import {
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  isSaneMs,
  lane5Record,
  minutesRecord,
  must,
  persistRowEvidence,
  rowTitle,
  teardownLane5Drives,
} from './helpers-lane5.js';

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b46 lane5 B — V5-12 velocity artifacts 143-283 (measured)', () => {
    after(() => { teardownLane5Drives(); });

    it(rowTitle('V5-12:143', SENTENCES['V5-12:143'], 'driven: measure the real child-process boundary stages separately — startup (spawn→ready), serialization of the 2MB payload, boundary transit (write-end→child read-done), parsing inside the child, and the data volume carried — each from real timestamps and the child receipt'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:143', SENTENCES['V5-12:143']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:143', t.name, 'V5-12:143');
      const s = rec.boundary.stages;
      must(s.startupMs > 0 && isSaneMs(s.startupMs), `startup is measured from the real spawn→ready window (${s.startupMs}ms)`);
      must(s.serializeMs > 0, `serialization is measured on the real payload (${s.serializeMs}ms)`);
      must(Number.isFinite(s.transitMs) && s.transitMs >= 0, `boundary transit is measured (${s.transitMs}ms)`);
      must(s.parseMs > 0 && isSaneMs(s.parseMs), `parsing is measured inside the child (${s.parseMs}ms)`);
      must(s.dataVolumeBytes === rec.boundary.fixture.payloadBytes && s.dataVolumeBytes > 1_000_000, `the data volume is the real payload size (${s.dataVolumeBytes} bytes)`);
      const p = persistRowEvidence('V5-12:143', { stages: s, fixture: rec.boundary.fixture, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:147', SENTENCES['V5-12:147'], 'driven: compare memory, latency and throughput only where material — at the 3.2MB workload the real fair comparison completes all three gates (time, resource-usage, repeated-work) with measured MB/s throughput, while the same variants at a sub-threshold workload are recorded as non-material and not claimed'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:147', SENTENCES['V5-12:147']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:147', t.name, 'V5-12:147');
      const m = rec.materiality;
      must(m.materialCase.isMaterial === true && m.materialCase.dataVolumeBytes > 3_000_000, `the 3.2MB workload is material (${m.materialCase.dataVolumeBytes} bytes ≥ ${m.materialCase.thresholdBytes})`);
      must(m.materialCase.fair.fair === true, `the material comparison is fair (${JSON.stringify(m.materialCase.fair.reasons)})`);
      must(m.materialCase.timeGate.status === 'measured' && m.materialCase.resourceGate.status === 'measured' && m.comparisonRecord.complete === true, `memory, latency and throughput are compared through the measured gates (time ${m.materialCase.timeGate.status}, resource ${m.materialCase.resourceGate.status}, record complete ${m.comparisonRecord.complete})`);
      must(Number.isFinite(m.materialCase.throughput.v0MBps) && Number.isFinite(m.materialCase.throughput.v1MBps), `throughput is measured on both sides (${m.materialCase.throughput.v0MBps}/${m.materialCase.throughput.v1MBps} MB/s)`);
      must(m.nonMaterialCase.isMaterial === false && m.nonMaterialCase.recorded.claimed === false, `the sub-threshold workload is recorded as non-material and not claimed (${m.nonMaterialCase.dataVolumeBytes} bytes, claimed ${m.nonMaterialCase.recorded.claimed})`);
      const p = persistRowEvidence('V5-12:147', { materiality: m, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:181', SENTENCES['V5-12:181'], 'driven: establish the measurement-hygiene baseline — the record carries the plan (variability/rec counters/capacityChanges as the current implementation with expected effect), the real candidate sha256 of the shipped speed-compare entry, and the contract artifacts: real sample count and spread, real duplicate-operation counters from child receipts, and the observed environment including a real burn-child free-memory shift and the cold→warm cache-state change'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:181', SENTENCES['V5-12:181']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:181', t.name, 'V5-12:181');
      const h = rec.hygiene;
      must(String(h.plan.currentImplementation).includes('variability()') && h.plan.expectedEffect.length > 20, `the plan records the hygiene implementation and expected effect (${h.plan.currentImplementation.slice(0, 60)}…)`);
      must(h.candidate.sha256 === rec.entries.speedEntrySha256 && h.candidate.sha256.length === 64, `the candidate is the real speed-compare entry sha256 (${h.candidate.sha256.slice(0, 12)}…)`);
      must(h.contract.sampleCount === 3 && Number.isFinite(h.contract.spreadPct), `benchmark samples are recorded (n=${h.contract.sampleCount}, spread ${h.contract.spreadPct}%)`);
      must(h.contract.counters.fileReads === rec.change.fixture.files && h.contract.counters.parses === rec.change.fixture.files, `the read-once counters are real run totals, one read and one parse per file (${JSON.stringify(h.contract.counters)} over ${rec.change.fixture.files} files)`);
      must(h.contract.environment.coldWarmChange.changed === true && Number.isFinite(h.contract.environment.freeMbDropDuringBurnMb), `the observed environment is recorded including the real burn-child shift (${h.contract.environment.freeMbDropDuringBurnMb}MB free-memory drop)`);
      must(h.contract.baselineRecord.cacheState === 'cold' && Array.isArray(h.contract.baselineRecord.samplesMs), `the baseline record flows through the shipped gate (${JSON.stringify(h.contract.baselineRecord.samplesMs)})`);
      const p = persistRowEvidence('V5-12:181', { hygiene: { plan: h.plan, candidate: h.candidate, contract: h.contract }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:185', SENTENCES['V5-12:185'], 'driven: record sample count, spread and environmental changes that affect conclusions — the stable variant is measured with n=3 and its real spread, the jittered variant is measured noisy with its spread and its improvement left unclaimed, and the cold→warm cache-state change is recorded through the real capacityChanges gate'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:185', SENTENCES['V5-12:185']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:185', t.name, 'V5-12:185');
      const v = rec.change.variability;
      const h = rec.hygiene.contract.environment;
      must(v.v1.n === 3 && Number.isFinite(v.v1.spreadPct) && isSaneMs(v.v1.median), `the stable variant records sample count, median and spread (n=${v.v1.n}, median ${v.v1.median}ms, spread ${v.v1.spreadPct}%)`);
      must(v.v3.status === 'noisy' && Number.isFinite(v.v3.spreadPct), `the jittered variant is measured noisy with its real spread (${v.v3.spreadPct}%)`);
      must(rec.change.smallestWithStrongest.noisyVariant.claimed === false, `the noisy variant's improvement is not claimed (${JSON.stringify(rec.change.smallestWithStrongest.noisyVariant)})`);
      must(h.coldWarmChange.changed === true && h.coldWarmChange.changes.some((c) => c.what === 'cache-state'), `the environmental change that affects conclusions is recorded (${JSON.stringify(h.coldWarmChange.changes)})`);
      must(h.ramChangeDuringBurn && Array.isArray(h.ramChangeDuringBurn.changes) && Number.isFinite(h.freeMbDropDuringBurnMb), `the observed environment shifts during the run are recorded (burn free-Mb delta ${h.freeMbDropDuringBurnMb}MB)`);
      const p = persistRowEvidence('V5-12:185', { variability: v, environment: { coldWarmChange: h.coldWarmChange, freeMbDropDuringBurnMb: h.freeMbDropDuringBurnMb, before: h.before, after: h.after }, noisyVariant: rec.change.smallestWithStrongest.noisyVariant, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:202', SENTENCES['V5-12:202'], 'driven: include review, integration, reruns and the consumer check in the total outcome time — each phase is a real measured duration (Safe Patch review of the edit, the failing integration check, the green rerun, the consumer child import) and the total is compared against the rerun phase in a real measured comparisonRow with proof parity holding across the fix'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:202', SENTENCES['V5-12:202']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:202', t.name, 'V5-12:202');
      const o = rec.outcome;
      must(o.phases.review.scriptMs > 0 && o.phases.review.apiMs > 0 && o.phases.review.scriptStatus === 'ok', `the review phase is measured through the real Safe Patch surface (${o.phases.review.scriptMs}ms script, ${o.phases.review.apiMs}ms api, ${o.phases.review.scriptStatus})`);
      must(o.phases.integration.wallMs > 0 && o.phases.rerun.wallMs > 0 && o.phases.consumer.wallMs > 0, `integration, rerun and consumer phases are real measured durations (${o.phases.integration.wallMs}/${o.phases.rerun.wallMs}/${o.phases.consumer.wallMs}ms)`);
      must(isSaneMs(o.totalOutcomeMs, 300_000) && o.totalOutcomeMs > o.phases.rerun.wallMs, `the total outcome time includes every phase (${o.totalOutcomeMs}ms)`);
      must(o.row.status === 'measured' && o.row.candidate.value === o.totalOutcomeMs, `the outcome total is compared in a real measured row (${JSON.stringify({ status: o.row.status, candidate: o.row.candidate.value })})`);
      must(o.parity.parity === true, `proof parity holds across the real fix (${JSON.stringify(o.parity.reasons)})`);
      const p = persistRowEvidence('V5-12:202', { phases: o.phases, totalOutcomeMs: o.totalOutcomeMs, row: o.row, parity: o.parity, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:206', SENTENCES['V5-12:206'], 'driven: measure the impacted package step for real (tar -czf over a package fixture, listing verified) and keep the registry step honest — it sits outside this offline comparison scope, so its gate stays open with the named prerequisite instead of an invented number'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:206', SENTENCES['V5-12:206']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:206', t.name, 'V5-12:206');
      const pk = rec.packaging;
      must(pk.packageStep.measured === true && isSaneMs(pk.packageStep.wallMs, 60_000) && pk.packageStep.tarballBytes > 0, `the package step is real and measured (${pk.packageStep.wallMs}ms, ${pk.packageStep.tarballBytes} bytes)`);
      must(pk.packageStep.containsPackageJson === true && pk.packageStep.entries.length >= 3, `the package step covers the real package contents (${pk.packageStep.entries.length} entries incl. package.json)`);
      must(pk.registryStep.inComparisonScope === false, 'the registry step is recorded as out of comparison scope for this offline flow');
      must(pk.registryStep.gate.status === 'open' && String(pk.registryStep.gate.prerequisite || '').includes('capture a comparable baseline'), `the registry gate stays open with its prerequisite (${JSON.stringify(pk.registryStep.gate.prerequisite)})`);
      const p = persistRowEvidence('V5-12:206', { packaging: pk, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:221', SENTENCES['V5-12:221'], 'driven: establish the optimization-choice baseline — the observed bottleneck is the read stage on the real child trace (readMs vs workMs), the shipped optimizationGate allows the observed stage and refuses the unobserved one, chooseApproach holds the measured choice, and the owner report is tied to real receipts on disk'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:221', SENTENCES['V5-12:221']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:221', t.name, 'V5-12:221');
      const op = rec.optim;
      must(String(op.plan.currentImplementation).includes('optimizationGate') && op.plan.expectedEffect.length > 20, `the plan records the optimization implementation and expected effect (${op.plan.currentImplementation.slice(0, 60)}…)`);
      must(op.bottleneckObserved.observedOnTrace === true && op.bottleneckObserved.readMs > 0, `the bottleneck is observed on the real task trace (read ${op.bottleneckObserved.readMs}ms vs work ${op.bottleneckObserved.workMs}ms)`);
      must(op.gates.positive.allowed === true && op.gates.negative.allowed === false, `the gate allows the observed bottleneck and refuses the unobserved one (${JSON.stringify({ read: op.gates.positive.allowed, network: op.gates.negative.allowed })})`);
      must(op.choice.chosen === 'v1-read-once', `the scoped engineering decision holds the measured choice (${op.choice.chosen})`);
      must(op.ownerReport.evidenceRefs.every((x) => fs.existsSync(x)) && op.ownerReport.measuredBenefitPct > 0, `the owner report is tied to real receipts (${op.ownerReport.evidenceRefs.length} receipts, benefit ${op.ownerReport.measuredBenefitPct}%)`);
      const p = persistRowEvidence('V5-12:221', { optim: { plan: op.plan, bottleneckObserved: op.bottleneckObserved, gates: op.gates, choice: { chosen: op.choice.chosen }, ownerReport: op.ownerReport }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:222', SENTENCES['V5-12:222'], 'driven: select the smallest eligible change with the strongest measured benefit — three real variant sources over the 3.2MB fixture (v0 double-read, v1 read-once 3-line diff, v2 decode+map bigger diff), change sizes measured as real LCS line diffs, chooseApproach picks the winner, the shipped repeated-work gate shows v1 removes more duplicate work than v2, and the noisy v3 variant stays indicative-only'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:222', SENTENCES['V5-12:222']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:222', t.name, 'V5-12:222');
      const ch = rec.change;
      must(ch.changeSizes.v1ChangedLines >= 1 && ch.changeSizes.v2ChangedLines > ch.changeSizes.v1ChangedLines, `the change sizes are real line diffs (v1 ${ch.changeSizes.v1ChangedLines} < v2 ${ch.changeSizes.v2ChangedLines} changed lines)`);
      must(ch.samples.v0.length === 3 && ch.samples.v1.length === 3 && ch.samples.v2.length === 3, `every variant is backed by real measured samples (${JSON.stringify({ v0: ch.samples.v0.length, v1: ch.samples.v1.length, v2: ch.samples.v2.length })})`);
      must(ch.choice.chosen === 'v1-read-once', `the measured selection picks the smallest change (${ch.choice.chosen})`);
      must(ch.smallestWithStrongest.benefitPctV1 > ch.smallestWithStrongest.benefitPctV2 && ch.smallestWithStrongest.benefitPctV1 > 0, `the smallest change also carries the strongest measured benefit (v1 ${ch.smallestWithStrongest.benefitPctV1}% > v2 ${ch.smallestWithStrongest.benefitPctV2}%)`);
      must(ch.repeatedWork.v1.status === 'measured' && ch.repeatedWork.v1.verdict === 'less-duplicate-work' && ch.repeatedWork.v1.totals.candidate < ch.repeatedWork.v2.totals.candidate, `the shipped gate shows v1 removes more duplicate work (${ch.repeatedWork.v1.totals.candidate} < ${ch.repeatedWork.v2.totals.candidate})`);
      must(ch.variability.v3.status === 'noisy' && ch.smallestWithStrongest.noisyVariant.claimed === false, `the noisy variant stays indicative-only (${ch.variability.v3.status}, claimed ${ch.smallestWithStrongest.noisyVariant.claimed})`);
      const p = persistRowEvidence('V5-12:222', { change: ch, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:224', SENTENCES['V5-12:224'], 'driven: give a practical minutes-scale outcome — a real 20-file pytest project (one 3.4s sleep test per file) run through the shipped test-batches runner at 1 worker / batchFiles 4 measures a wall time over one minute with a PASS verdict and a clean guarded fixture'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:224', SENTENCES['V5-12:224']);
      const m = await minutesRecord();
      assertRowIdentity('V5-12:224', t.name, 'V5-12:224');
      must(m.fixture.files === 20 && m.fixture.batches === 5, `the minutes-scale workload is real (${m.fixture.files} files, ${m.fixture.batches} batches)`);
      must(m.verdict === 'PASS', `the run verdict is PASS (got ${m.verdict})`);
      must(m.minutesScale.exceedsOneMinute === true && m.minutesScale.wallMinutes >= 1, `the measured outcome is minutes-scale (wall ${m.minutesScale.wallMinutes} min, runner ${m.minutesScale.runnerMinutes} min)`);
      must(isSaneMs(m.wallMs, 300_000) && m.wallMs >= 60_000, `the wall time is a real measured duration (${m.wallMs}ms)`);
      must(m.guardClean === true, 'the guarded fixture is unchanged after the minutes-scale run');
      const p = persistRowEvidence('V5-12:224', { minutes: m, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:283', SENTENCES['V5-12:283'], 'driven: compare actual active intervals against critical-path execution from real child timestamps — the overlapped variants six real children yield measured spawn/close intervals with peak concurrency and an active-interval union, and a real dependent chain (child B consumes child A receipt) is measured longer than two independent parallel children through comparisonRow'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:283', SENTENCES['V5-12:283']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:283', t.name, 'V5-12:283');
      const cp = rec.criticalPath;
      const ov = rec.dispatch.variants.overlapped;
      must(ov.peak > 1 && ov.activeUnionMs > 0 && ov.childSumMs > ov.wallMs, `the actual active intervals are measured (${ov.peak}-way peak, ${ov.activeUnionMs}ms union vs ${ov.childSumMs}ms child sum over ${ov.wallMs}ms wall)`);
      must(String(cp.intervalSource).includes('real child spawnAt/closeAt'), `the intervals come from real child timestamps (${cp.intervalSource})`);
      must(cp.chain.depBytes > 0 && cp.chainMs > 0 && cp.parallelMs > 0, `the dependent chain really consumes its predecessor's output (${cp.chain.depBytes} bytes; chain ${cp.chainMs}ms vs parallel ${cp.parallelMs}ms)`);
      must(cp.chainMs > cp.parallelMs, `critical-path execution is measured longer than the independent parallel execution (${cp.chainMs}ms > ${cp.parallelMs}ms)`);
      must(cp.comparisonRow.status === 'measured' && String(cp.comparisonRow.candidate.operationRef).includes('depends on'), `the active-interval vs critical-path comparison is a real measured row (${JSON.stringify(cp.comparisonRow.status)})`);
      const p = persistRowEvidence('V5-12:283', { criticalPath: cp, overlapped: ov, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });
  });
}
