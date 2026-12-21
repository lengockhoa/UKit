// Batch-41 lane 5, file B of 3 — V5-13 (single workstream): measured comparator gates over the
// real old-vs-new runs. Rows here: 254 identity/revision/scope · 255 dependents verified ·
// 256 discriminating refusals · 257 intended vs observed counts · 258 no logs/plans/predictions ·
// 259 live vs controlled replay · 260 time/resource vs the equivalent workload.
// Driving grammar: EXACTLY ONE it(title('NNN', SENTENCES['NNN'], 'driven: …')) per row — 7 here,
// 20 across the three lane files. Numbers come from helpers-lane5.js (per-side child processes,
// shipped speed-compare + native-parity + test-batches gates).
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import {
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  isSaneMs,
  lane5Record,
  teardownLane5Drives,
  title,
} from './helpers-lane5.js';

const T = {
  '254': title('254', SENTENCES['254'], 'driven: bind the real accepted master revision, the existing evidence ref, the named source scope and the host-compatible artifact scope'),
  '255': title('255', SENTENCES['255'], 'driven: verify the JS-reference consumer, the shipped comparePair and the fresh-session digest consumer before accepting the integrated record'),
  '256': title('256', SENTENCES['256'], 'driven: fire all eight discriminating refusals against partially-implemented inputs and require every one to name its exact condition'),
  '257': title('257', SENTENCES['257'], 'driven: compare the driver-counted strip calls (24 per-file vs 1 batch) against the intended effect and require identical outputs despite the different call shapes'),
  '258': title('258', SENTENCES['258'], 'driven: refuse predictions, unsupported reruns, out-of-scope runs and fingerprint-less verifier runs while the accepted verdict rests only on real measured samples'),
  '259': title('259', SENTENCES['259'], 'driven: separate the real live run from the byte-identical controlled replay, force a fresh live run on changed input, and evaluate the shipped bench-reuse gate on real numbers'),
  '260': title('260', SENTENCES['260'], 'driven: compare old vs new elapsed time, peak RSS and CPU time on the identical representative workload through the fair-comparison, speed, resource and record gates'),
};

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b41 lane5 B — V5-13 measured gates (identity, dependents, refusals, counts, honesty, replay, tradeoff)', () => {
    after(() => { teardownLane5Drives(); });

    it(T['254'], { timeout: 300_000 }, async () => {
      assertSentence('254', SENTENCES['254']);
      const rec = await lane5Record();
      assertRowIdentity('254', T['254'], 'lane5-b/254');
      const id = rec.identity;
      if (!/^[0-9a-f]{40}$/.test(id.commit) || id.commit !== rec.commit) throw new Error(`accepted master revision not bound to the real commit: ${JSON.stringify(id.commit)}`);
      if (id.commitIsHex40 !== true) throw new Error('commit identity flag wrong');
      if (id.evidenceRef !== 'tests/trace/b41/helpers-lane5.js' || id.evidenceRefExists !== true) throw new Error(`evidence ref missing or nonexistent: ${JSON.stringify(id.evidenceRef)}`);
      if (id.sourceScopeNamesBoth !== true || !id.sourceScope.includes('stripCommentsStringAware') || !id.sourceScope.includes('nativeStripFiles')) throw new Error(`source scope does not name both implementations: ${JSON.stringify(id.sourceScope)}`);
      const art = id.artifactScope;
      if (art.matchesHost !== true || art.platform !== `${process.platform}-${process.arch}`) throw new Error(`artifact scope not compatible with this host: ${JSON.stringify(art)}`);
      if (art.matchesLoader !== true || art.protocol !== 1) throw new Error(`artifact protocol does not match the loader: ${JSON.stringify(art)}`);
      if (!art.binaryName) throw new Error('artifact binary name missing');
    });

    it(T['255'], { timeout: 300_000 }, async () => {
      assertSentence('255', SENTENCES['255']);
      const rec = await lane5Record();
      assertRowIdentity('255', T['255'], 'lane5-b/255');
      const dep = rec.dependents;
      if (dep.jsReferenceConsumer.perFileMatches !== dep.jsReferenceConsumer.of || dep.jsReferenceConsumer.of !== 8) throw new Error(`JS-reference consumer dependent not verified on every file: ${JSON.stringify(dep.jsReferenceConsumer)}`);
      if (dep.nativeParityComparePair.identical !== true) throw new Error(`shipped comparePair dependent not verified: ${JSON.stringify(dep.nativeParityComparePair)}`);
      if (dep.continuationConsumer.digestsMatch !== true || dep.continuationConsumer.covered !== 8) throw new Error(`fresh-session consumer dependent not verified: ${JSON.stringify(dep.continuationConsumer)}`);
      if (dep.verifiedBeforeAccept !== true) throw new Error('dependents not marked verified before acceptance');
      if (rec.record.complete !== true) throw new Error('the integrated result was accepted while the comparison record is incomplete');
    });

    it(T['256'], { timeout: 300_000 }, async () => {
      assertSentence('256', SENTENCES['256']);
      const rec = await lane5Record();
      assertRowIdentity('256', T['256'], 'lane5-b/256');
      const dis = rec.discriminating;
      if (dis.allFired !== true) throw new Error(`not every discriminating condition fired: ${JSON.stringify(dis.refusals.filter((r) => !r.fired))}`);
      if (!Array.isArray(dis.refusals) || dis.refusals.length < 8) throw new Error(`discriminating refusal set incomplete (${dis.refusals && dis.refusals.length})`);
      for (const r of dis.refusals) {
        if (r.fired !== true) throw new Error(`refusal "${r.probe}" did not fire`);
        if (!r.why || typeof r.why !== 'string' || r.why.length < 10) throw new Error(`refusal "${r.probe}" names no exact condition (${JSON.stringify(r.why)})`);
      }
      const probes = dis.refusals.map((r) => r.probe).join('|');
      for (const wanted of ['single-sample baseline', 'unobserved bottleneck', 'broad unmeasured rewrite', 'verifier run without candidate fingerprint', 'same-candidate verifier pair', 'out-of-scope workload run', 'empty-samples timing claim', 'deletion candidates without evidence']) {
        if (!probes.includes(wanted)) throw new Error(`discriminating probe missing: ${wanted} (have ${probes})`);
      }
    });

    it(T['257'], { timeout: 300_000 }, async () => {
      assertSentence('257', SENTENCES['257']);
      const rec = await lane5Record();
      assertRowIdentity('257', T['257'], 'lane5-b/257');
      const jc = rec.bench.js.counts;
      const nc = rec.bench.native.counts;
      if (jc.stripCalls !== rec.bench.files || jc.passes !== 2 || jc.files !== rec.bench.files) throw new Error(`observed OLD-side counts wrong: ${JSON.stringify(jc)}`);
      if (nc.stripCalls !== 1 || nc.boundaryCrossings !== 1 || nc.files !== rec.bench.files) throw new Error(`observed NEW-side counts wrong: ${JSON.stringify(nc)}`);
      if (jc.stripCalls === nc.stripCalls) throw new Error('call shapes are identical — the intended-vs-observed comparison has no discriminating power');
      if (rec.bench.fingerprintEqual !== true) throw new Error('outputs diverged across the different call shapes — duplication changed the side effects');
      if (rec.bench.js.covered !== undefined) { /* covered lives on the child, folded into counts.files */ }
      if (nc.files !== jc.files) throw new Error('covered file counts differ between sides');
    });

    it(T['258'], { timeout: 300_000 }, async () => {
      assertSentence('258', SENTENCES['258']);
      const rec = await lane5Record();
      assertRowIdentity('258', T['258'], 'lane5-b/258');
      const og = rec.openGates;
      if (og.predictedClaimPrerequisite !== 'missing timing samples') throw new Error(`a prediction with empty samples was not kept open: ${JSON.stringify(og.predictedClaimPrerequisite)}`);
      if (!og.reproducedMissing || og.reproducedMissing.reproduced !== false) throw new Error(`an unsupported rerun was not refused: ${JSON.stringify(og.reproducedMissing)}`);
      if (!Array.isArray(og.partitionExcluded) || og.partitionExcluded.length !== 1 || !og.partitionExcluded[0].rationale.includes('materially different workload')) throw new Error(`an out-of-scope run was not excluded: ${JSON.stringify(og.partitionExcluded)}`);
      if (!Array.isArray(og.verifierNoFpReasons) || !og.verifierNoFpReasons.includes('baseline verifier run has no candidate fingerprint')) throw new Error(`a fingerprint-less verifier log was not refused: ${JSON.stringify(og.verifierNoFpReasons)}`);
      // the accepted verdict rests only on real measured samples, not on logs or plans
      for (const side of ['js', 'native']) {
        const s = rec.bench[side].samplesMs;
        if (!Array.isArray(s) || s.length !== 2) throw new Error(`${side} side has no real sample set (${JSON.stringify(s)})`);
        if (!s.every((v) => isSaneMs(v))) throw new Error(`${side} samples are not real bounded measurements: ${JSON.stringify(s)}`);
      }
      if (rec.record.complete !== true || rec.timeGate.status !== 'measured') throw new Error(`the accepted verdict is not backed by measured gates (${rec.timeGate.status})`);
    });

    it(T['259'], { timeout: 300_000 }, async () => {
      assertSentence('259', SENTENCES['259']);
      const rec = await lane5Record();
      assertRowIdentity('259', T['259'], 'lane5-b/259');
      const lv = rec.liveVsReplay;
      if (lv.liveRun.reused !== false) throw new Error('the live observation was not a real fresh run');
      if (!isSaneMs(lv.liveRun.elapsedMs)) throw new Error(`live run carries no real bounded measured time: ${JSON.stringify(lv.liveRun.elapsedMs)}`);
      if (!lv.liveRun.operationRef || !lv.liveRun.fingerprint) throw new Error(`live run missing its operationRef/fingerprint: ${JSON.stringify(lv.liveRun)}`);
      if (lv.replay.reused !== true || lv.replay.byteIdentical !== true || lv.replay.runCount !== 1) throw new Error(`controlled replay not distinguished from live: ${JSON.stringify(lv.replay)}`);
      if (lv.changedRun.reused !== false || lv.changedRun.operationRef === lv.liveRun.operationRef) throw new Error('changed evidence did not force a fresh live run under a fresh operationRef');
      if (!/no comparable measurement/.test(lv.gateUnmeasuredReason)) throw new Error(`shipped reuse gate did not refuse unmeasured inputs: ${JSON.stringify(lv.gateUnmeasuredReason)}`);
      const g = lv.gateReal;
      if (!(g.bestBatchMs > 0 && g.bestReuseMs > 0)) throw new Error(`reuse gate consumed no real numbers: ${JSON.stringify(g)}`);
      if (g.persistentReuse !== (g.bestReuseMs < g.bestBatchMs * 0.8)) throw new Error(`persistentReuse does not follow the recorded numbers (${g.bestReuseMs} vs ${g.bestBatchMs})`);
    });

    it(T['260'], { timeout: 300_000 }, async () => {
      assertSentence('260', SENTENCES['260']);
      const rec = await lane5Record();
      assertRowIdentity('260', T['260'], 'lane5-b/260');
      if (rec.fairness.fair !== true) throw new Error(`comparison not fair on the equivalent representative workload: ${JSON.stringify(rec.fairness.reasons)}`);
      const js = rec.bench.js;
      const nat = rec.bench.native;
      if (!isSaneMs(js.medianMs) || !isSaneMs(nat.medianMs)) throw new Error(`medians not real bounded measurements: ${JSON.stringify({ js: js.medianMs, native: nat.medianMs })}`);
      if (Math.abs(rec.bench.ratio - js.medianMs / nat.medianMs) > 0.005) throw new Error(`recorded ratio does not follow the measured medians (${rec.bench.ratio} vs ${js.medianMs}/${nat.medianMs})`);
      const tg = rec.timeGate;
      if (tg.status !== 'measured' || !Number.isFinite(tg.result.deltaPct) || !tg.result.verdict) throw new Error(`elapsed-time gate not measured: ${JSON.stringify(tg)}`);
      const rg = rec.resourceGate;
      if (rg.status !== 'measured') throw new Error(`resource gate not measured: ${JSON.stringify(rg)}`);
      for (const side of ['js', 'native']) {
        const r = rec.bench[side].resource;
        if (!(r.peakRssBytes > 0) || !(r.cpuUserMs >= 0) || !(r.cpuSystemMs >= 0) || !r.operationRef) throw new Error(`${side} resource record incomplete: ${JSON.stringify(r)}`);
      }
      if (rec.record.complete !== true) throw new Error('the tradeoff comparison record is not complete');
      if (!Number.isFinite(rec.bench.deltaPct)) throw new Error(`recorded deltaPct not a real number: ${JSON.stringify(rec.bench.deltaPct)}`);
    });
  });
}
