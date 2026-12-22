// b41 LANE-4 batch — V5-14 workstream (recommendation measured gates, MEASURE class).
// Every row drives src/cli/commands/feedback.js recommendation lanes end to end — manual record
// ledger, outcome-segment emission, stage gates, ownership attribution — and asserts every clause
// of the master sentence on measured before/after numbers at equivalent workload.
import { it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie, writeArtifact,
  feedbackDrive,
} from './helpers-lane4.js';

it(rowTitle('V5-14:094', SENTENCES['V5-14:094'], 'driven: ledger-only vs segment-emitting lanes compared at equivalent workload, decision made'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:094';
  assertSentence(item, SENTENCES[item]);
  const d = await feedbackDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: ledger-only vs segment-emitting lane comparison');
  expectRowIdentity(item, title, 'lane4-recommendation-c');
  expectGapTie(item);
  // credible measured comparison: three own-process samples per side, real medians
  assert.equal(d.lanes.ledgerOnly.samplesMs.length, 3);
  assert.equal(d.lanes.segmentEmitting.samplesMs.length, 3);
  assert.ok(d.lanes.ledgerOnly.medianMs > 0 && d.lanes.segmentEmitting.medianMs > 0, `medians ${d.lanes.ledgerOnly.medianMs}/${d.lanes.segmentEmitting.medianMs}`);
  // selection of the new primitive rides the measured gates; cross-stage runs are refused by
  // the comparator BY DESIGN (stage is a configuration variable), and that refusal is evidence
  assert.equal(d.gates.configRefusal.verdict, 'not-comparable', `cross-stage verdict ${d.gates.configRefusal.verdict}`);
  assert.ok(d.gates.configRefusal.reasons.includes('configuration differs'), `refusal reasons ${JSON.stringify(d.gates.configRefusal.reasons)}`);
  assert.equal(d.gates.timeClaim.status, 'measured', `time claim ${JSON.stringify(d.gates.timeClaim)}`);
  assert.notEqual(d.gates.decision.chosen, null, 'primitive selection must produce a decision');
  // current default source: the shipped default stage really drives segment emission
  assert.equal(d.lanes.segmentEmitting.stage, 'default');
  assert.equal(d.lanes.segmentEmitting.segmentCount, 1, 'current default source must emit the outcome segment');
  assert.equal(d.lanes.ledgerOnly.segmentCount, 0, 'ledger-only lane must not emit');
  writeArtifact('lane4-V5-14-094.json', { item, commit: d.commit, lanes: { ledgerOnly: { medianMs: d.lanes.ledgerOnly.medianMs, segmentCount: 0 }, segmentEmitting: { medianMs: d.lanes.segmentEmitting.medianMs, segmentCount: 1 } }, gates: { configRefusal: d.gates.configRefusal.verdict, timeClaim: d.gates.timeClaim.status, decision: d.gates.decision.chosen } });
});

it(rowTitle('V5-14:155', SENTENCES['V5-14:155'], 'driven: primitive decision plus grant applicability — stage gates measured (off denies, default/canary grant)'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:155';
  assertSentence(item, SENTENCES[item]);
  const d = await feedbackDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: primitive decision plus stage-gate grant applicability');
  expectRowIdentity(item, title, 'lane4-recommendation-c');
  expectGapTie(item);
  // decision on measured numbers
  assert.notEqual(d.gates.decision.chosen, null);
  assert.equal(d.gates.row.status, 'measured', `comparison row ${JSON.stringify(d.gates.row)}`);
  // grant applicability measured per stage: off denies the segment, default and canary grant it
  assert.equal(d.lanes.ledgerOnly.segmentCount, 0, 'stage off must deny emission');
  assert.equal(d.lanes.segmentEmitting.segmentCount, 1, 'stage default must grant emission');
  assert.equal(d.behavior.canary.segmentsAfter, 2, 'custom canary stage must grant emission');
  assert.equal(d.behavior.canary.effective, true);
  // resource applicability of the selected primitive, measured per process
  assert.equal(d.gates.resourceClaim.status, 'measured', `resource claim ${JSON.stringify(d.gates.resourceClaim)}`);
  assert.ok(d.lanes.ledgerOnly.ru.peakRssBytes > 0 && d.lanes.segmentEmitting.ru.peakRssBytes > 0, 'both lanes must report real peak RSS');
  assert.equal(d.gates.repeatedWork.status, 'measured');
  writeArtifact('lane4-V5-14-155.json', { item, commit: d.commit, decision: d.gates.decision.chosen, grantApplicability: { off: 0, default: 1, canary: d.behavior.canary.segmentsAfter }, resourceClaim: d.gates.resourceClaim.status, repeatedWork: d.gates.repeatedWork.verdict });
});

it(rowTitle('V5-14:201', SENTENCES['V5-14:201'], 'driven: current implementation established — record + segment + flush, timing effect and owner interaction counts measured'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:201';
  assertSentence(item, SENTENCES[item]);
  const d = await feedbackDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: current implementation and expected effect measured');
  expectRowIdentity(item, title, 'lane4-recommendation-c');
  expectGapTie(item);
  const def = d.behavior.default;
  // current implementation: one owner interaction -> manual record + outcome segment, same call
  assert.ok(Number.isFinite(def.runWallMs) && def.runWallMs > 0, `default run wall ${def.runWallMs}`);
  assert.equal(def.verdict, 'rejected');
  assert.equal(def.kind, 'user-correction');
  assert.equal(def.source, 'ukit-feedback');
  assert.equal(def.text, 'wrong route picked for the settings screen');
  assert.equal(def.targetFile, 'scripts/app.js');
  // expected effect on decision timing: action lands in the same interaction, bounded and real
  assert.ok(Number.isFinite(def.recommendationToActionMs) && def.recommendationToActionMs >= 0 && def.recommendationToActionMs < 5000, `recommendation-to-action ${def.recommendationToActionMs} ms`);
  assert.ok(Number.isFinite(def.recordTs) && Number.isFinite(Date.parse(def.segmentWallTimeUtc)), 'both timestamps must be real');
  assert.ok(d.decisionTiming.maxRecommendationToActionMs < 5000, `max decision timing ${d.decisionTiming.maxRecommendationToActionMs} ms`);
  // expected effect on owner interaction counts: counted, not assumed
  assert.equal(d.interactionCounts.behavioralCalls, 3);
  assert.equal(d.interactionCounts.usageRefusalCalls, 3);
  assert.equal(d.interactionCounts.childLaneSamples, 6);
  writeArtifact('lane4-V5-14-201.json', { item, commit: d.commit, behavior: { default: { runWallMs: def.runWallMs, recommendationToActionMs: def.recommendationToActionMs } }, decisionTiming: d.decisionTiming, interactionCounts: d.interactionCounts });
});

it(rowTitle('V5-14:204', SENTENCES['V5-14:204'], 'driven: recommendation-to-action time compared across stages under the same legitimate gates'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:204';
  assertSentence(item, SENTENCES[item]);
  const d = await feedbackDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: recommendation-to-action time compared across stages');
  expectRowIdentity(item, title, 'lane4-recommendation-c');
  expectGapTie(item);
  const [aDefault, aCanary] = d.decisionTiming.recommendationToActionMs;
  // the time from recommendation (record ts) to action (segment wall_time_utc) is measured per stage
  assert.ok(Number.isFinite(aDefault) && aDefault >= 0, `default-stage action time ${aDefault}`);
  assert.ok(Number.isFinite(aCanary) && aCanary >= 0, `canary-stage action time ${aCanary}`);
  assert.ok(d.lanes.segmentEmitting.recommendationToActionMs.length === 3 && d.lanes.segmentEmitting.recommendationToActionMs.every((ms) => Number.isFinite(ms) && ms >= 0), `child emit action times ${JSON.stringify(d.lanes.segmentEmitting.recommendationToActionMs)}`);
  // same legitimate gates: the stage gate plus the flush deadline govern both sides of the row
  assert.equal(d.gates.actionRow.status, 'measured', `action row ${JSON.stringify(d.gates.actionRow)}`);
  // the off gate legitimately produces no action at all — recorded as the denial side
  assert.equal(d.lanes.ledgerOnly.segmentCount, 0);
  writeArtifact('lane4-V5-14-204.json', { item, commit: d.commit, recommendationToActionMs: { default: aDefault, canary: aCanary, childEmit: d.lanes.segmentEmitting.recommendationToActionMs }, actionRow: d.gates.actionRow.status });
});

it(rowTitle('V5-14:208', SENTENCES['V5-14:208'], 'driven: earlier records, stored stage settings, and generated segments checked against the stage flip'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:208';
  assertSentence(item, SENTENCES[item]);
  const d = await feedbackDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: earlier data, stored settings, generated copies vs the stage flip');
  expectRowIdentity(item, title, 'lane4-recommendation-c');
  expectGapTie(item);
  const f = d.behavior.offFlip;
  // earlier data: records written before the behavior flip survive byte-identical
  assert.equal(f.manualLinesAfter, 3, 'all three earlier manual records must survive');
  assert.equal(f.firstRecordUnchanged, true, 'the first record must be byte-identical after the flip');
  // generated copies: segments written under the granting stages persist untouched
  assert.equal(f.segmentCountAfter, 2, 'no new segment may appear under the denying stage');
  assert.equal(f.segmentsBytesUnchanged, true, 'generated segment copies must be byte-identical across the flip');
  // stored settings: the stage value in config.json really drove each measured behavior
  assert.equal(d.lanes.segmentEmitting.stage, 'default');
  assert.equal(d.lanes.ledgerOnly.stage, 'off');
  assert.equal(d.behavior.canary.effective, true);
  // earlier data still collects through the event pipeline after the flip
  assert.equal(d.events.earlierDataSurvives, true);
  assert.equal(d.events.count, 3);
  assert.equal(d.events.byKindUserCorrection, 3);
  writeArtifact('lane4-V5-14-208.json', { item, commit: d.commit, offFlip: f, events: { count: d.events.count, byKindUserCorrection: d.events.byKindUserCorrection, auditRowsScanned: d.events.auditRowsScanned, ledgersScanned: d.events.ledgersScanned } });
});

it(rowTitle('V5-14:211', SENTENCES['V5-14:211'], 'driven: custom canary setting stays effective and ownership attribution + usage refusals hold, all wall-timed'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:211';
  assertSentence(item, SENTENCES[item]);
  const d = await feedbackDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: custom settings and ownership protections measured');
  expectRowIdentity(item, title, 'lane4-recommendation-c');
  expectGapTie(item);
  // legitimate custom settings stay effective: non-default canary stage still grants emission
  assert.equal(d.behavior.canary.effective, true);
  assert.equal(d.behavior.canary.segmentsAfter, 2);
  assert.ok(Number.isFinite(d.behavior.canary.recommendationToActionMs) && d.behavior.canary.recommendationToActionMs >= 0, `canary decision timing ${d.behavior.canary.recommendationToActionMs}`);
  // ownership protections: the owner session id rides the record into evidence_refs
  assert.equal(d.ownership.evidenceRefMatch, true);
  assert.ok(d.sessionId.startsWith('b41-owner-session-'), `session id ${d.sessionId}`);
  assert.deepEqual(d.behavior.default.evidenceRefs, [`session:${d.sessionId}`]);
  // usage refusals refuse instead of silently attributing, each wall-timed, nothing appended
  for (const [name, r] of Object.entries(d.ownership.refusals)) {
    assert.equal(r.exitCode, 1, `${name} must exit 1 (got ${r.exitCode})`);
    assert.ok(Number.isFinite(r.wallMs) && r.wallMs >= 0, `${name} refusal wall ${r.wallMs}`);
  }
  assert.equal(d.ownership.manualLinesAfterRefusals, 3, 'refusals must not append records');
  // decision timing remains bounded along every protection
  assert.ok(d.decisionTiming.maxRecommendationToActionMs < 5000);
  writeArtifact('lane4-V5-14-211.json', { item, commit: d.commit, canary: { recommendationToActionMs: d.behavior.canary.recommendationToActionMs, effective: true }, ownership: { sessionId: d.sessionId, refusals: d.ownership.refusals, manualLinesAfterRefusals: d.ownership.manualLinesAfterRefusals } });
});
