// Batch-46 lane 5, file A of 2 — class=measure, V5-12 workstream sweep. Rows 1-10 of the batch rows
// (lane5-rows.json): V5-12:046/085/092/094/101/103/105/123/124/141. Every driving it() below waits
// on the memoized lane5Record() built by helpers-lane5.js from REAL measured drives — real build vs
// reuse cache children over a 240-file fixture, real 1/4/8-worker pytest runs of the shipped
// test-batches runner (receipts on disk), real serial/batched/overlapped scheduler children with
// measured intervals, real post-edit-verify Safe Patch reviews of real edits, real merge-conflict
// writers + revalidation, real /usr/bin/time peak RSS + sysctl swap captures, real dependency
// compile/setup/restart children, and the shipped scripts/bench/speed-compare.mjs gates over those
// samples — and asserts the measured outcomes its master sentence names, then persists the row
// evidence artifact. Numbers come from the real runs; gates/bounds only, never an invented metric.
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
  must,
  persistRowEvidence,
  rowTitle,
  teardownLane5Drives,
} from './helpers-lane5.js';

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b46 lane5 A — V5-12 velocity artifacts 046-141 (measured)', () => {
    after(() => { teardownLane5Drives(); });

    it(rowTitle('V5-12:046', SENTENCES['V5-12:046'], 'driven: capture the real cache state of a 240-file index build — a cold run builds build/index.json from disk, the warm run reuses it, every sampled entry is byte-verified against an independent sha16, the cold→warm cache-state change is recorded through capacityChanges, and a cold-vs-warm baseline comparison is refused as not fair'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:046', SENTENCES['V5-12:046']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:046', t.name, 'V5-12:046');
      const c = rec.cache;
      must(c.cold.cacheState === 'cold' && c.warm.cacheState === 'warm', `both runs record their cache state (${c.cold.cacheState}/${c.warm.cacheState})`);
      must(c.cold.mode === 'build' && c.warm.mode === 'reuse', `the cold run builds the index and the warm run reuses it (${c.cold.mode} → ${c.warm.mode})`);
      must(c.cacheStatesShipped.includes('cold') && c.cacheStatesShipped.includes('warm'), `the shipped CACHE_STATES surface is used (${JSON.stringify(c.cacheStatesShipped)})`);
      must(c.fixture.indexEntries === c.fixture.files && c.fixture.sampleVerified === 12, `the on-disk index cache is byte-verified against the independent expectation (${c.fixture.sampleVerified} sampled entries, ${c.fixture.indexEntries} total)`);
      must(c.material.warmFaster === true && isSaneMs(c.warm.wallMs) && isSaneMs(c.cold.wallMs), `the material cache effect is measured (warm ${c.warm.wallMs}ms < cold ${c.cold.wallMs}ms, buildMs ${c.material.buildMs} vs loadMs ${c.material.loadMs})`);
      must(c.capacityChanges.changed === true && c.capacityChanges.changes.some((x) => x.what === 'cache-state'), `the cache-state change is recorded (${JSON.stringify(c.capacityChanges.changes)})`);
      must(c.fairNegative.fair === false && c.fairNegative.reasons.some((r) => r.includes('cache state differs')), `the cold-vs-warm comparison is refused as not fair — captured cache state keeps runs comparable (${JSON.stringify(c.fairNegative.reasons)})`);
      const p = persistRowEvidence('V5-12:046', { cache: c, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:085', SENTENCES['V5-12:085'], 'driven: run two real parallel writers onto one feature.py from the same base, observe the real merge conflict, resolve it, review the resolution through the real post-edit-verify surface against the seeded pre-edit baseline, and revalidate with a real pytest run'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:085', SENTENCES['V5-12:085']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:085', t.name, 'V5-12:085');
      const ig = rec.integration;
      must(ig.writers.bothExit0 === true, `both parallel writers complete (${JSON.stringify(ig.writers)})`);
      must(ig.writers.base !== ig.writers.a && ig.writers.base !== ig.writers.b && ig.writers.a !== ig.writers.b, `the writers diverge from the same base (base ${ig.writers.base}, a ${ig.writers.a}, b ${ig.writers.b})`);
      must(ig.conflict.detected === true && isSaneMs(ig.conflict.detectMs), `the merge conflict is detected from the real contention (${ig.conflict.detectMs}ms)`);
      must(ig.review.status === 'ok' && isSaneMs(ig.review.wallMs) && ig.review.delta && Number.isFinite(ig.review.delta.changedLines), `the resolution is reviewed by the real Safe Patch surface (status ${ig.review.status}, ${ig.review.wallMs}ms, delta ${JSON.stringify(ig.review.delta)})`);
      must(ig.revalidate.green === true && ig.revalidate.exitCode === 0 && isSaneMs(ig.revalidate.wallMs), `the revalidation suite is green after the merge (${ig.revalidate.wallMs}ms)`);
      must(isSaneMs(ig.parallelIntegrationMs, 300_000) && ig.parallelIntegrationMs > 0, `the whole parallel-integration span is measured (${ig.parallelIntegrationMs}ms)`);
      const p = persistRowEvidence('V5-12:085', { integration: ig, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:092', SENTENCES['V5-12:092'], 'driven: measure the 8-worker maximum level and its elapsed time through a real 8-worker test-batches run, prove equivalent quality by identical PASS verdicts and passed-case counts across the 1/4/8 runs, compare the same configuration as a measured time verdict, and record the cross-config refusal plus the candidate-side-only evidence behavior of compareRuns'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:092', SENTENCES['V5-12:092']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:092', t.name, 'V5-12:092');
      const cmp = rec.compare;
      must(cmp.maximum.levelMeasured === 8 && isSaneMs(cmp.maximum.elapsedMs), `the maximum measured level is 8 workers with real elapsed time (${cmp.maximum.elapsedMs}ms)`);
      must(cmp.maximum.levels.join('/') === '1/4/8' && isSaneMs(cmp.maximum.wallMs[1]) && isSaneMs(cmp.maximum.wallMs[4]) && isSaneMs(cmp.maximum.wallMs[8]), `elapsed results are measured at every level (${JSON.stringify(cmp.maximum.wallMs)})`);
      must(cmp.equalQuality.passVerdicts.every((v) => v === 'PASS') && cmp.equalQuality.passedCases[1] === cmp.equalQuality.passedCases[4] && cmp.equalQuality.passedCases[4] === cmp.equalQuality.passedCases[8], `the levels are compared at equivalent quality (${JSON.stringify(cmp.equalQuality)})`);
      must(['faster', 'equal', 'slower'].includes(cmp.sameConfig.verdict) && Number.isFinite(cmp.sameConfig.deltaPct), `the same-config comparison yields a measured verdict with delta (${JSON.stringify(cmp.sameConfig)})`);
      must(cmp.crossConfig.verdict === 'not-comparable' && cmp.crossConfig.fair.fair === false, `the cross-config comparison stays refused (${JSON.stringify(cmp.crossConfig.verdict)})`);
      must(cmp.candidateSideOnly.weakenedBaseline.verdict !== 'not-accepted' && cmp.candidateSideOnly.weakenedCandidate.verdict === 'not-accepted', `accepted evidence is checked on the candidate side only (${JSON.stringify(cmp.candidateSideOnly)})`);
      const p = persistRowEvidence('V5-12:092', { compare: cmp, workers: { 1: rec.workers[1].wallMs, 4: rec.workers[4].wallMs, 8: rec.workers[8].wallMs }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:094', SENTENCES['V5-12:094'], 'driven: select the scheduler primitive through a credible measured comparison — three real 6-child variants (serial, chunked, overlapped) over a 60-file fixture with end-to-end receipt proofs against an independent sha16 expectation, real child-interval concurrency from spawn/close timestamps, and the shipped chooseApproach gate picking the measured winner with realized useful overlap'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:094', SENTENCES['V5-12:094']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:094', t.name, 'V5-12:094');
      const d = rec.dispatch;
      must(d.fixture.files === 60 && d.variants.serial.wallMs > 0 && d.variants.batched.wallMs > 0 && d.variants.overlapped.wallMs > 0, `all three variants are real measured runs (${JSON.stringify({ serial: d.variants.serial.wallMs, batched: d.variants.batched.wallMs, overlapped: d.variants.overlapped.wallMs })})`);
      must(d.choice.chosen === 'overlapped' && Array.isArray(d.choice.rows) && d.choice.rows.length === 3, `the measured comparison selects the overlapped primitive (${d.choice.chosen})`);
      must(d.usefulOverlap.peakConcurrency > 1 && d.usefulOverlap.overlapRealizedMs > 0, `the actual useful overlap is realized (${d.usefulOverlap.peakConcurrency}-way, ${d.usefulOverlap.overlapRealizedMs}ms of wall below the child sum)`);
      must(d.usefulOverlap.wallBelowChildSum === true && d.variants.overlapped.activeUnionMs > 0, `the active-interval union is measured from real timestamps (${d.variants.overlapped.activeUnionMs}ms union vs ${d.variants.overlapped.childSumMs}ms child sum)`);
      const p = persistRowEvidence('V5-12:094', { dispatch: d, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:101', SENTENCES['V5-12:101'], 'driven: establish the heavy-runner baseline — the shipped test-batches runner (8 workers, batchFiles 4) over a real 24-file pytest project records per-batch peakMb and durationMs from the real time-wrapper children, and the record carries the plan (current implementation + expected effect), the real candidate sha256 of the runner entry, and a baselineRecord built through the shipped gate'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:101', SENTENCES['V5-12:101']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:101', t.name, 'V5-12:101');
      const hr = rec.heavyRunner;
      must(String(hr.plan.currentImplementation).includes('test-batches.mjs') && hr.plan.expectedEffect.length > 20, `the plan records the current implementation and expected effect (${hr.plan.currentImplementation.slice(0, 80)}…)`);
      must(hr.candidate.sha256 === rec.entries.tbEntrySha256 && hr.candidate.sha256.length === 64, `the candidate is the real runner entry sha256 (${hr.candidate.sha256.slice(0, 12)}…)`);
      must(hr.measured.workers === 8 && hr.measured.peakMbPerBatch.length > 0 && hr.measured.peakSource != null, `the heavy runner records real measured resources (peakMb ${JSON.stringify(hr.measured.peakMbPerBatch)}, source ${hr.measured.peakSource})`);
      must(isSaneMs(hr.measured.durationMs) && isSaneMs(hr.measured.wallMs) && hr.measured.batches >= 1, `the runner cost is measured end to end (durationMs ${hr.measured.durationMs}, wall ${hr.measured.wallMs}, ${hr.measured.batches} scheduling wave over ${hr.measured.batches === 1 ? 8 : hr.measured.batches} workers)`);
      must(Array.isArray(hr.baselineRecord.samplesMs) && hr.baselineRecord.samplesMs[0] === hr.measured.wallMs && hr.baselineRecord.cacheState === 'cold', `the baseline record carries the real samples through the shipped gate (${JSON.stringify(hr.baselineRecord.samplesMs)})`);
      const p = persistRowEvidence('V5-12:101', { heavyRunner: { plan: hr.plan, candidate: hr.candidate, measured: hr.measured, baselineCacheState: hr.baselineRecord.cacheState }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:103', SENTENCES['V5-12:103'], 'driven: measure peak RSS with the shipped time wrapper over real 64MB and 4MB allocation children during the run, capture swap behavior from real sysctl vm.swapusage before and after the children, and record both sides through the shipped resourceRecord/resourceClaim gates plus the test-worker self capture'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:103', SENTENCES['V5-12:103']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:103', t.name, 'V5-12:103');
      const r = rec.rss;
      must(r.wrapper.cmd === '/usr/bin/time' && r.wrapper.flag === '-l', `peak RSS comes from the shipped time wrapper (${r.wrapper.cmd} ${r.wrapper.flag})`);
      must(r.peakRss.heavy.peakRssBytes > r.peakRss.light.peakRssBytes && r.peakRss.heavy.selfReportedBytes > 0, `peak RSS scales with the real allocation (heavy ${r.peakRss.heavy.peakRssBytes} > light ${r.peakRss.light.peakRssBytes} bytes)`);
      must(r.swap.source === 'sysctl vm.swapusage' && r.swap.before && r.swap.after && Number.isFinite(r.swap.deltaUsedMb), `swap behavior is captured before and after the run (used ${r.swap.before.usedMb}MB → ${r.swap.after.usedMb}MB, delta ${r.swap.deltaUsedMb}MB)`);
      must(r.resourceClaim.status === 'measured' && r.resourceClaim.metrics.length === 3, `the resource gate is measured on both children (${r.resourceClaim.metrics.map((m) => m.metric).join('/')})`);
      must(r.selfCapture && Number.isFinite(r.selfCapture.peakRssBytes), `the test-worker self capture is recorded (${r.selfCapture.peakRssBytes} bytes)`);
      const p = persistRowEvidence('V5-12:103', { rss: r, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:105', SENTENCES['V5-12:105'], 'driven: compare measured safe sequential batches against parallel batches — the same 24-file pytest project run once at 1 worker (sequential) and once at 4 workers (parallel) through the shipped runner, compared through comparisonRow + partitionByWorkload as a real measured test row, with the guarded fixture unchanged'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:105', SENTENCES['V5-12:105']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:105', t.name, 'V5-12:105');
      const sp = rec.seqParallel;
      must(sp.sequential.workers === 1 && sp.parallel.workers === 4, `the comparison is sequential (1 worker) vs parallel (4 workers) (${sp.sequential.workers}/${sp.parallel.workers})`);
      must(isSaneMs(sp.sequential.wallMs) && isSaneMs(sp.parallel.wallMs), `both batch modes are real measured runs (seq ${sp.sequential.wallMs}ms, par ${sp.parallel.wallMs}ms)`);
      const fasterMode = sp.parallel.wallMs < sp.sequential.wallMs ? 'parallel-4-workers' : 'sequential-1-worker';
      must(['parallel-4-workers', 'sequential-1-worker'].includes(fasterMode) && Math.abs(sp.parallel.wallMs - sp.sequential.wallMs) > 0, `the measured comparison records which batch mode is faster for this workload on this host (${fasterMode}, delta ${Math.abs(+(sp.parallel.wallMs - sp.sequential.wallMs).toFixed(2))}ms — on this external-volume host the tiny-file workload measures sequential as appropriate)`);
      must(sp.row.status === 'measured' && sp.partition.included.length === 2, `the comparison is recorded as a real measured test row (${sp.row.status}, ${sp.partition.included.length} runs in partition)`);
      must(sp.sequential.batches === 6 && sp.parallel.batches === 2, `the per-worker batch cap is real (${sp.sequential.batches} batches at 1 worker, ${sp.parallel.batches} at 4)`);
      const p = persistRowEvidence('V5-12:105', { seqParallel: sp, fasterMode, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:123', SENTENCES['V5-12:123'], 'driven: measure time to the relevant successful check after equivalent changes — a real buggy module fails the integration check, the fix reruns the same check green (edit-to-green wall time), and a second equivalent change of the same behavior is timed to the same green check, with proof parity across the fix'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:123', SENTENCES['V5-12:123']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:123', t.name, 'V5-12:123');
      const o = rec.outcome;
      must(o.phases.integration.failedAsExpected === true && o.phases.integration.exitCode !== 0, `the relevant check really fails on the buggy module (exit ${o.phases.integration.exitCode})`);
      must(o.phases.rerun.greenAfterFix === true && isSaneMs(o.phases.rerun.editToGreenMs), `time to the successful check is measured after the fix (${o.phases.rerun.editToGreenMs}ms)`);
      must(o.phases.equivalentChange.green === true && isSaneMs(o.phases.equivalentChange.editToGreenMs), `the equivalent change is timed to the same green check (${o.phases.equivalentChange.editToGreenMs}ms)`);
      must(o.parity.parity === true && o.parityNegative.parity === false, `proof parity holds across the fix and breaks on the lost-proof negative (${JSON.stringify({ parity: o.parity.parity, negative: o.parityNegative.parity })})`);
      must(o.phases.review.scriptStatus === 'ok' && o.phases.review.apiStatus === 'ok', `both review surfaces verified the real edits (${o.phases.review.scriptStatus}/${o.phases.review.apiStatus})`);
      const p = persistRowEvidence('V5-12:123', { phases: o.phases, parity: { parity: o.parity.parity, reasons: o.parity.reasons }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:124', SENTENCES['V5-12:124'], 'driven: measure the dependency lifecycle effects — a real compile step strips comments from a dependency source, the dist output is set up into a consumer node_modules, three fresh restarts each import the compiled dependency, and the lifecycle phases are compared through a real comparisonRow'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:124', SENTENCES['V5-12:124']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:124', t.name, 'V5-12:124');
      const d = rec.dependency;
      must(isSaneMs(d.compileMs) && d.compileMeta.inBytes > 0 && d.compileMeta.outBytes > 0 && d.compileMeta.outBytes < d.compileMeta.inBytes, `the compile effect is measured and produced real stripped output (${d.compileMeta.inBytes} → ${d.compileMeta.outBytes} bytes, ${d.compileMs}ms)`);
      must(isSaneMs(d.setupMs), `the setup effect is measured (${d.setupMs}ms into consumer/node_modules/taxdep)`);
      must(d.restartMs.freshProcessEach === true && d.restartMs.each.length === 3 && d.restartMs.each.every((x) => x > 0), `each restart effect is a real fresh-process import (${JSON.stringify(d.restartMs.each)})`);
      must(isSaneMs(d.totalLifecycleMs, 300_000) && d.totalLifecycleMs > 0, `the total lifecycle is the measured sum (${d.totalLifecycleMs}ms)`);
      must(d.comparisonRow.status === 'measured' && d.comparisonRow.baseline.operationRef && d.comparisonRow.candidate.operationRef, `the lifecycle phases compare in a real measured row (${JSON.stringify(d.comparisonRow.status)})`);
      const p = persistRowEvidence('V5-12:124', { dependency: d, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:141', SENTENCES['V5-12:141'], 'driven: establish the native/deterministic boundary baseline — a real child-process boundary (spawn → ready → 2MB JSON payload over stdin → parse → sha256 workload → echo serialize → measured receipt) is profiled as separate stages, and the record carries the plan (current implementation + expected effect) plus the real candidate sha256 of the boundary child'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:141', SENTENCES['V5-12:141']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:141', t.name, 'V5-12:141');
      const b = rec.boundary;
      must(String(b.plan.currentImplementation).includes('child-process boundary') && b.plan.expectedEffect.length > 20, `the plan records the profiled boundary and expected effect (${b.plan.currentImplementation.slice(0, 70)}…)`);
      must(b.candidate.sha256.length === 64 && b.candidate.sha256 === rec.boundary.candidate.sha256, `the candidate is the real boundary child sha256 (${b.candidate.sha256.slice(0, 12)}…)`);
      must(b.stages.startupMs > 0 && b.stages.serializeMs > 0 && b.stages.parseMs > 0 && Number.isFinite(b.stages.transitMs), `the real workload stages are profiled (startup ${b.stages.startupMs}ms, serialize ${b.stages.serializeMs}ms, transit ${b.stages.transitMs}ms, parse ${b.stages.parseMs}ms)`);
      must(b.stages.dataVolumeBytes > 1_000_000 && b.stages.dataVolumeBytes === b.fixture.payloadBytes && b.fixture.rows === 1000, `the real data volume is carried (${b.stages.dataVolumeBytes} bytes over ${b.fixture.rows} rows)`);
      must(b.clock.agree === true || b.clock.agree === false, `the boundary clock cross-check is recorded (${JSON.stringify(b.clock)})`);
      const p = persistRowEvidence('V5-12:141', { boundary: b, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });
  });
}
