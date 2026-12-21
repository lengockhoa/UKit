// Batch-41 lane 5, file C of 3 — V5-13 (single workstream): behavior/parity distinctions and the
// remaining driving rows. Rows here: 261 duplicate-vs-unique parity distinctions ·
// 265 valid old state + rare config · 267 evidence before deletion candidates ·
// 268 re-evaluate distinctions on changed inputs · 269 claimed effects stay open until observed ·
// 270 user-facing result + supported diagnostics usable.
// Driving grammar: EXACTLY ONE it(title('NNN', SENTENCES['NNN'], 'driven: …')) per row — 6 here,
// 20 across the three lane files. 261 additionally drives the shipped native-parity harness
// directly (comparePair + decide) on classifications derived from the real measured bench.
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import {
  NATIVE_PARITY_URL,
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  isSaneMs,
  lane5Record,
  teardownLane5Drives,
  title,
} from './helpers-lane5.js';

const T = {
  '261': title('261', SENTENCES['261'], 'driven: drive the shipped comparePair + decide on duplicate and unique classifications derived from the measured bench and require the distinction to be exact'),
  '265': title('265', SENTENCES['265'], 'driven: exercise the valid old JS-reference path and the rare maxBytes-2048 + explicit UKIT_NATIVE=1 configuration and require the rare cap to be really honored'),
  '267': title('267', SENTENCES['267'], 'driven: capture digests/copies/counts first, mutate afterwards, and select deletion candidates only from the recorded evidence (zero candidates without it)'),
  '268': title('268', SENTENCES['268'], 'driven: re-measure the bench in a fresh child process after the material input change and recompute the duplicate/unique distinctions and the decision before integration'),
  '269': title('269', SENTENCES['269'], 'driven: keep prediction-only, unmeasured-metric and empty-rerun effects open with their exact prerequisites while the authoritative observed record is complete'),
  '270': title('270', SENTENCES['270'], 'driven: apply the cleanup to real files on disk and require the rewritten results, comparison record, manifest and continuation package to be readable and usable'),
};

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b41 lane5 C — V5-13 parity distinctions, rare config, evidence-first, re-evaluation, honesty, usability', () => {
    after(() => { teardownLane5Drives(); });

    it(T['261'], { timeout: 300_000 }, async () => {
      assertSentence('261', SENTENCES['261']);
      const rec = await lane5Record();
      assertRowIdentity('261', T['261'], 'lane5-c/261');
      const { comparePair, decide } = await import(NATIVE_PARITY_URL.href);
      const n = rec.bench.files;
      const classify = (stale) => ({ counts: { exactCorrect: n - stale.length }, missing: [], stale, misplaced: [] });
      const duplicate = comparePair(classify([]), classify([]));
      const unique = comparePair(classify([]), classify(['src/s000.js']));
      if (duplicate.identical !== true) throw new Error(`duplicate behavior not proven identical: ${JSON.stringify(duplicate)}`);
      if (unique.identical !== false) throw new Error(`unique behavior not proven distinct: ${JSON.stringify(unique)}`);
      if (duplicate.identical === unique.identical) throw new Error('the duplicate/unique distinction is not exact');
      if (rec.bench.fingerprintEqual !== true) throw new Error('the claimed support level (native batch parity with the JS reference) does not hold on the measured fingerprints');
      if (rec.reevaluation.fingerprintChanged !== true) throw new Error('the unique behavior after the material change is not recorded');
      const d = decide({ native: { status: 'measured', coldMs: { medianMs: rec.bench.native.medianMs }, jsColdMs: { medianMs: rec.bench.js.medianMs } }, parity: { identical: duplicate.identical } });
      if ((d.decision === 'consider-native') !== (rec.bench.ratio >= 2)) throw new Error(`the shipped decider does not follow the measured ratio (${rec.bench.ratio}x -> ${d.decision}: ${d.reason})`);
      const du = decide({ native: { status: 'measured', coldMs: { medianMs: rec.bench.native.medianMs }, jsColdMs: { medianMs: rec.bench.js.medianMs } }, parity: { identical: false } });
      if (du.decision !== 'keep-js') throw new Error(`the shipped decider accepted a non-identical claim: ${JSON.stringify(du)}`);
    });

    it(T['265'], { timeout: 300_000 }, async () => {
      assertSentence('265', SENTENCES['265']);
      const rec = await lane5Record();
      assertRowIdentity('265', T['265'], 'lane5-c/265');
      const rc = rec.rareConfig;
      const old = rc.oldState;
      if (!old.path.includes('stripCommentsStringAware')) throw new Error(`old state path not the JS-reference path: ${JSON.stringify(old)}`);
      if (old.valid !== true || old.files !== 4) throw new Error(`valid old state not really exercised: ${JSON.stringify(old)}`);
      if (!isSaneMs(old.measuredMs)) throw new Error(`old state carries no real bounded measured time: ${JSON.stringify(old.measuredMs)}`);
      const rare = rc.rare;
      if (!rare.name.includes('maxBytes 2048') || !rare.name.includes('UKIT_NATIVE=1')) throw new Error(`rare configuration not named: ${JSON.stringify(rare.name)}`);
      if (rare.honored !== true) throw new Error(`the rare maxBytes cap was not really honored (5000-byte slot not left out): ${JSON.stringify(rare)}`);
      if (rare.backendOk !== true) throw new Error('the rare configuration did not run through the enabled backend');
      if (rare.filesStripped !== 6) throw new Error(`rare config did not strip the small authorized files (${rare.filesStripped})`);
      if (!rec.evidenceFirst.tightSetting.includes('authoritative-stripped:0/6')) throw new Error(`the tight-cap behavior was not really observed: ${JSON.stringify(rec.evidenceFirst.tightSetting)}`);
    });

    it(T['267'], { timeout: 300_000 }, async () => {
      assertSentence('267', SENTENCES['267']);
      const rec = await lane5Record();
      assertRowIdentity('267', T['267'], 'lane5-c/267');
      const ef = rec.evidenceFirst;
      if (ef.evidenceCapturedBeforeSelection !== true) throw new Error('evidence was not established before selection');
      if (!Array.isArray(ef.order) || ef.order.length !== 4 || !ef.order[0].startsWith('evidence captured') || !ef.order[3].includes('candidates selected')) throw new Error(`the recorded order does not prove evidence-first: ${JSON.stringify(ef.order)}`);
      if (!Array.isArray(ef.candidatesFromEvidence) || ef.candidatesFromEvidence.length !== 1 || ef.candidatesFromEvidence[0] !== ef.mutatedCandidateRel) throw new Error(`deletion candidates do not come from the recorded evidence: ${JSON.stringify(ef.candidatesFromEvidence)}`);
      if (ef.refusalWithoutEvidence.selected !== 0) throw new Error('selection without evidence named candidates — refusal has no teeth');
      if (!ef.tightSetting.includes('authoritative-stripped:0/6')) throw new Error(`the tight-cap evidence observation missing: ${JSON.stringify(ef.tightSetting)}`);
    });

    it(T['268'], { timeout: 300_000 }, async () => {
      assertSentence('268', SENTENCES['268']);
      const rec = await lane5Record();
      assertRowIdentity('268', T['268'], 'lane5-c/268');
      const re = rec.reevaluation;
      if (!re.materialInputChange) throw new Error(`no material input change recorded: ${JSON.stringify(re)}`);
      if (re.fingerprintChanged !== true) throw new Error('the material input change did not propagate to the measured output fingerprint');
      if (!isSaneMs(re.reMeasuredChildMs)) throw new Error(`the changed-input re-measurement is not a real bounded child sample: ${JSON.stringify(re.reMeasuredChildMs)}`);
      if (re.duplicateStillIdentical !== true) throw new Error('the duplicate distinction did not re-derive identical on the re-run');
      if (re.uniqueDistinctionReevaluated !== true) throw new Error('the unique distinction was not re-evaluated on the changed inputs');
      if (!['consider-native', 'keep-js'].includes(re.decisionRecomputed) || !re.decisionReason) throw new Error(`the decision was not recomputed by the shipped rule: ${JSON.stringify(re)}`);
      if (re.beforeFinalIntegration !== true) throw new Error('re-evaluation not marked before final integration');
    });

    it(T['269'], { timeout: 300_000 }, async () => {
      assertSentence('269', SENTENCES['269']);
      const rec = await lane5Record();
      assertRowIdentity('269', T['269'], 'lane5-c/269');
      const og = rec.openGates;
      if (og.predictedClaimPrerequisite !== 'missing timing samples') throw new Error(`a claimed effect without samples was not kept open: ${JSON.stringify(og.predictedClaimPrerequisite)}`);
      if (og.openResourcePrerequisite !== 'resource usage not measured on every side: cpuSystemMs') throw new Error(`the unmeasured metric was not kept open: ${JSON.stringify(og.openResourcePrerequisite)}`);
      if (og.openTimePrerequisite !== 'capture a comparable baseline for the same workload') throw new Error(`the unbaselineable claim was not kept open: ${JSON.stringify(og.openTimePrerequisite)}`);
      if (!og.reproducedMissing || og.reproducedMissing.reproduced !== false) throw new Error(`an authoritative-less rerun was not refused: ${JSON.stringify(og.reproducedMissing)}`);
      // contrast: the authoritative observed result IS complete and rests on real samples
      if (og.incompleteRecord.complete !== false) throw new Error('a record with an open gate was recorded as complete');
      if (rec.record.complete !== true) throw new Error('the authoritative observed record is not complete');
      if (!rec.bench.js.samplesMs.every((v) => isSaneMs(v)) || !rec.bench.native.samplesMs.every((v) => isSaneMs(v))) throw new Error('the authoritative record does not rest on real bounded samples');
    });

    it(T['270'], { timeout: 300_000 }, async () => {
      assertSentence('270', SENTENCES['270']);
      const rec = await lane5Record();
      assertRowIdentity('270', T['270'], 'lane5-c/270');
      const uf = rec.userFacing;
      const ar = uf.appliedResult;
      if (ar.appliedWrites !== 6 || ar.files !== 6) throw new Error(`the cleanup was not applied to the real files: ${JSON.stringify(ar)}`);
      if (ar.codePreservedOnDisk !== true) throw new Error('the applied on-disk result is not usable (comments gone, code preserved required)');
      if (!isSaneMs(ar.measuredStripMs)) throw new Error(`the applied cleanup carries no real bounded measured time: ${JSON.stringify(ar.measuredStripMs)}`);
      const dg = uf.diagnosticsUsable;
      if (dg.recordComplete !== true || !dg.chosen || !dg.decision || dg.roundTripped !== true) throw new Error(`the comparison diagnostic is not usable: ${JSON.stringify(dg)}`);
      if (uf.manifestReadable !== true) throw new Error('the installed manifest diagnostic is not readable');
      if (uf.continuationPackageUsable !== true) throw new Error('the continuation package diagnostic is not usable in the normal workflow');
      if (rec.record.complete !== true) throw new Error('the user-facing record is not the completed measured record');
    });
  });
}
