// @test-serial
// lane4-measure-b.test.js — b42 LANE 4 (class=measure), rows 11-20 in lane order.
// Every driving it() runs the real entry points for its row (decision policy, post-edit cache
// states, test-batches history, decision-lease takeover, Vietnamese measured report).
import { it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, assertSentence, rowTitle, expectRowIdentity, expectGapTie, must, writeArtifact,
  feedbackDrive, decisionDrive, acceptLeaseDrive, postEditDrive, testBatchesDrive, vietnameseImpactReport,
} from './helpers-lane4.js';

const FILE = 'lane4-measure-b';
const art = (item, data) => writeArtifact(`v5-batch42-lane4-${String(item).replace(':', '-')}.json`, { item, file: FILE, ...data });

it(rowTitle('V5-14:379', SENTENCES['V5-14:379'], 'driven: task state, queue, and continuation owner matched to baseline via real decision-lease sequences'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:379';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: task state, queue, and continuation owner matched to baseline via real decision-lease sequences');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const a = await acceptLeaseDrive();
  const l = a.lease;
  must(l.granted === 5 && l.consumed === 5 && l.sixthThrows === true, `lease queue must be consumed exactly (granted ${l.granted}, consumed ${l.consumed}, sixth ${l.sixthThrows})`);
  must(l.inactiveThrows === true && l.invalidateCodes.includes('manual-override'), `invalidated lease must refuse and record the code: ${JSON.stringify(l.invalidateCodes)}`);
  must(l.seqParity.matched === true, `two independent lease sequences must match step by step: ${JSON.stringify(l.seqParity.trace)}`);
  must(a.epoch.nativeSafe.changeMode === 'native-cache-safe' && a.epoch.newEpoch.changeMode === 'new-epoch' && a.epoch.preLane.changeMode === 'pre-lane', `cache-epoch transitions must be real: ${JSON.stringify(a.epoch)}`);
  must(Number.isFinite(l.medianMs), 'lease timing must be real');
  must(a.takeover.fencingThrows === true, 'fencing refusal must be real');
  art(item, {
    master: SENTENCES[item], title, drive: 'real decision-lease: 5-grant sequence, exhaustion/invalidation TypeErrors, epoch transitions, 200-rep timing',
    lease: { granted: l.granted, consumed: l.consumed, sixthThrows: l.sixthThrows, inactiveThrows: l.inactiveThrows, invalidateCodes: l.invalidateCodes, matched: l.seqParity.matched, medianMs: l.medianMs, trace: l.seqParity.trace },
    epoch: a.epoch,
    environment: a.environment,
  });
});

it(rowTitle('V5-14:389', SENTENCES['V5-14:389'], 'driven: existing host policy behavior time+resource effect measured via real circuit-open vs working plane'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:389';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: existing host policy behavior time+resource effect measured via real circuit-open vs working plane');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const d = await decisionDrive();
  const g = d.gates;
  const p = d.policy;
  must(p.open.circuit === 'open' && p.closed.circuit === 'closed', `policy sides must be real: open ${p.open.circuit}, closed ${p.closed.circuit}`);
  must(p.open.circuitOpenCount >= 3, `typed circuit-open refusals must be observed: ${JSON.stringify(p.open.observed)}`);
  must(p.open.records[3].ms < p.open.records[0].ms, 'circuit-open refusals must be measurably faster than the first failed attempt');
  must(g.policyFair.fair === true, `policy comparison must be fair at equivalent workload: ${g.policyFair.reasons.join('; ')}`);
  must(['faster', 'slower', 'equal'].includes(g.policyCompare.verdict), `policy time gate not measured: ${JSON.stringify(g.policyCompare)}`);
  must(g.policyClaim.status === 'measured', `policy speedClaim open: ${g.policyClaim.prerequisite}`);
  must(g.policyResource.status === 'measured', `policy resource gate open: ${g.policyResource.prerequisite}`);
  must(g.policyRow.status === 'measured', `policy comparison row not measured: ${JSON.stringify(g.policyRow)}`);
  art(item, {
    master: SENTENCES[item], title, drive: 'real decision child sides (outage circuit vs working plane, own processes) + speed-compare gates',
    policy: { circuitOpenCount: p.open.circuitOpenCount, openMedianMs: p.open.medianMs, closedMedianMs: p.closed.medianMs, verdict: g.policyCompare.verdict, claimStatus: g.policyClaim.status, resourceStatus: g.policyResource.status, chosen: g.policyDecision.chosen },
    environment: d.environment,
  });
});

it(rowTitle('V5-14:407', SENTENCES['V5-14:407'], 'driven: Vietnamese measured-impact report generated from real feedback-lane numbers and real root scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:407';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: Vietnamese measured-impact report generated from real feedback-lane numbers and real root scope');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const fb = await feedbackDrive();
  const report = vietnameseImpactReport(fb);
  must(report.includes('BÁO CÁO TÁC ĐỘNG'), 'the report must be in Vietnamese');
  must(report.includes('Phạm vi thực'), 'the report must name its real scope');
  must(report.includes('Số liệu đo thực tế'), 'the report must present measured numbers as measured');
  must(report.includes(String(fb.lanes.ledgerOnly.medianMs)) && report.includes(String(fb.lanes.segmentEmitting.medianMs)), 'the real medians must appear verbatim in the report');
  must(report.includes('ms') && report.includes('chooseApproach'), 'timings and the measured decision must be reported');
  must(fb.roots.every((r) => r.includes('b42-lane4-')), 'the claimed scope must be the real temporary roots used by the runs');
  art(item, {
    master: SENTENCES[item], title, drive: 'vietnameseImpactReport over real feedback lanes',
    report, ledgerOnlyMedianMs: fb.lanes.ledgerOnly.medianMs, segmentEmittingMedianMs: fb.lanes.segmentEmitting.medianMs, chosen: fb.gates.laneDecision.chosen,
    environment: fb.environment,
  });
});

it(rowTitle('V5-14:412', SENTENCES['V5-14:412'], 'driven: scope/performance/evidence time+resource effect measured via real post-edit cold vs warm cache states'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:412';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: scope/performance/evidence time+resource effect measured via real post-edit cold vs warm cache states');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const pe = await postEditDrive();
  const g = pe.gates;
  must(g.designedRefusal.verdict === 'not-comparable' && g.designedRefusal.reasons.some((r) => String(r).startsWith('cache state differs')), `the cross-cache-state comparison must refuse by design: ${JSON.stringify(g.designedRefusal)}`);
  must(g.fairColdClaim.status === 'measured', `within-cache-state cold claim open: ${g.fairColdClaim.prerequisite}`);
  must(g.warmClaim.status === 'measured', `within-cache-state warm claim open: ${g.warmClaim.prerequisite}`);
  must(g.peResourceClaim.status === 'measured', `post-edit resource gate open: ${g.peResourceClaim.prerequisite}`);
  must(pe.cache.cold.length === 2 && pe.cache.warm.length === 2 && pe.cache.cold.every((c) => c.status === 'ok') && pe.cache.warm.every((c) => c.status === 'ok'), 'cache-lane runs must be real ok verifications');
  must(Number.isFinite(pe.cache.cold[0].wallMs) && Number.isFinite(pe.cache.warm[0].wallMs), 'cache-lane timings must be real');
  art(item, {
    master: SENTENCES[item], title, drive: 'real verifyPostEdit cold fresh roots vs warm re-used root; designed refusal + within-state claims + resource gate',
    cache: { cold: pe.cache.cold, warm: pe.cache.warm, designedRefusalVerdict: g.designedRefusal.verdict, fairColdClaim: g.fairColdClaim.status, warmClaim: g.warmClaim.status, resourceClaim: g.peResourceClaim.status, chosen: g.cacheDecision.chosen },
    environment: pe.environment,
  });
});

it(rowTitle('V5-14:419', SENTENCES['V5-14:419'], 'driven: decision timing and owner interaction counts checked across real contract variations of the decision client'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:419';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: decision timing and owner interaction counts checked across real contract variations of the decision client');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const d = await decisionDrive();
  const v = d.variation;
  must(v.stateTooLarge.fallbackCode === 'state-too-large' && v.noTransport.fallbackCode === 'no-transport' && v.disabled.fallbackCode === 'decision-plane-disabled', `capability variations must hit their contract codes: ${JSON.stringify(v)}`);
  must(v.decisionKeyUnconfigured.fallbackCode === 'decision-key-unconfigured' && v.emptyBatch.fallbackCode === 'empty-batch' && v.maxBatchQuestions.fallbackCode === 'max-batch-questions', `input variations must hit their contract codes: ${JSON.stringify(v)}`);
  must(Number.isFinite(v.timing.modelMedianMs) && Number.isFinite(v.timing.refusalMedianMs), 'variation timings must be real');
  must(v.gatewayTransports.refusalProbes === 0 && v.gatewayTransports.modelProbes === 7, `typed refusals must not reach the gateway: ${JSON.stringify(v.gatewayTransports)}`);
  must(d.parity.stall.questionCount === undefined && d.variation.timing.refusalSamples.length === 6, 'variation probe inventory must be complete');
  art(item, {
    master: SENTENCES[item], title, drive: 'real decision client variations: state-too-large, no-transport, disabled, endpoint-unconfigured, empty-batch, max-batch-questions; timing medians',
    variation: v,
    environment: d.environment,
  });
});

it(rowTitle('V5-08:071', SENTENCES['V5-08:071'], 'driven: authentic host job recovery measured on real node --test fail->fix->rerun plus real test-batches reuse decision'), { timeout: 300_000 }, async () => {
  const item = 'V5-08:071';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: authentic host job recovery measured on real node --test fail->fix->rerun plus real test-batches reuse decision');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const tb = await testBatchesDrive();
  const r = tb.recovery;
  must(r.failExit !== 0 && r.passExit === 0, `recovery must be a genuine failing run fixed to a real pass (${r.failExit} -> ${r.passExit})`);
  must(Number.isFinite(r.failWallMs) && Number.isFinite(r.passWallMs) && r.passWallMs > 0, 'recovery wall times must be real');
  must(r.batchMs.length === 3 && r.reuseMs.length === 3 && r.batchMs.every(Number.isFinite) && r.reuseMs.every(Number.isFinite), 'reuse-mode samples must be real');
  must(typeof r.reuseDecision.persistentReuse === 'boolean', `benchReuseDecision must decide: ${JSON.stringify(r.reuseDecision)}`);
  must(r.historyAfterPass.failed === false && Number.isFinite(r.historyAfterPass.ms), `history must record the recovered state: ${JSON.stringify(r.historyAfterPass)}`);
  must(tb.gates.recoveryClaim.status === 'measured', `recovery speedClaim open: ${tb.gates.recoveryClaim.prerequisite}`);
  must(tb.gates.recoveryRow.status === 'measured', `recovery comparison row not measured: ${JSON.stringify(tb.gates.recoveryRow)}`);
  must(tb.gates.recoveryDecision.chosen !== null, 'the workflow-impact decision must name the chosen mode');
  art(item, {
    master: SENTENCES[item], title, drive: 'real node --test recovery fixture + real benchReuseDecision/updateHistory; speed-compare gates',
    recovery: { failExit: r.failExit, passExit: r.passExit, failWallMs: r.failWallMs, passWallMs: r.passWallMs, batchMedianMs: r.batchMs.slice().sort()[1], reuseMedianMs: r.reuseMs.slice().sort()[1], persistentReuse: r.reuseDecision.persistentReuse, historyAfterPass: r.historyAfterPass, chosen: tb.gates.recoveryDecision.chosen },
    environment: tb.environment,
  });
});

it(rowTitle('V5-08:132', SENTENCES['V5-08:132'], 'driven: session takeover and fencing measured via real decision-lease held reuse vs re-decide continuations'), { timeout: 300_000 }, async () => {
  const item = 'V5-08:132';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: session takeover and fencing measured via real decision-lease held reuse vs re-decide continuations');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const a = await acceptLeaseDrive();
  const t = a.takeover;
  must(t.fencingThrows === true, 'fencing must refuse an invalidated lease for real');
  must(t.withLease.remoteDecisions === 0 && t.withoutLease.remoteDecisions === 5, `remote-decision counts must be measured (lease ${t.withLease.remoteDecisions}, no-lease ${t.withoutLease.remoteDecisions})`);
  must(t.repeatedWork.status === 'measured' && t.repeatedWork.verdict === 'less-duplicate-work', `takeover repeated-work gate broken: ${JSON.stringify(t.repeatedWork)}`);
  must(a.gates.takeoverRow.status === 'measured', `takeover comparison row not measured: ${JSON.stringify(a.gates.takeoverRow)}`);
  must(Number.isFinite(t.withLease.wallMs) && Number.isFinite(t.withoutLease.wallMs), 'takeover timings must be real');
  art(item, {
    master: SENTENCES[item], title, drive: 'real decision-lease takeover probe: five continuations with vs without the held lease + fencing refusal',
    takeover: { withLeaseRemote: t.withLease.remoteDecisions, withoutLeaseRemote: t.withoutLease.remoteDecisions, withLeaseWallMs: t.withLease.wallMs, withoutLeaseWallMs: t.withoutLease.wallMs, fencingThrows: t.fencingThrows, verdict: t.repeatedWork.verdict, chosen: a.gates.takeoverDecision.chosen },
    environment: a.environment,
  });
});

it(rowTitle('V5-08:155', SENTENCES['V5-08:155'], 'driven: new delta primitive selected via real verifyPostEdit lcs vs bounded-fallback measured comparison'), { timeout: 300_000 }, async () => {
  const item = 'V5-08:155';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: new delta primitive selected via real verifyPostEdit lcs vs bounded-fallback measured comparison');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const pe = await postEditDrive();
  const dp = pe.diffPrimitives;
  must(dp.lcs.algorithm === 'lcs' && dp.bounded.algorithm === 'bounded-fallback', `both delta primitives must run for real: ${dp.lcs.algorithm} vs ${dp.bounded.algorithm}`);
  must(dp.lcs.samples.length === 3 && dp.bounded.samples.length === 3 && dp.lcs.samples.every(Number.isFinite) && dp.bounded.samples.every(Number.isFinite), 'primitive samples must be real');
  must(pe.gates.diffFair.fair === true, `primitive comparison must be fair: ${pe.gates.diffFair.reasons.join('; ')}`);
  must(['faster', 'slower', 'equal'].includes(pe.gates.diffCompare.verdict), `primitive time gate not measured: ${JSON.stringify(pe.gates.diffCompare)}`);
  must(pe.gates.diffClaim.status === 'measured', `primitive speedClaim open: ${pe.gates.diffClaim.prerequisite}`);
  must(pe.gates.diffRow.status === 'measured', `primitive comparison row not measured: ${JSON.stringify(pe.gates.diffRow)}`);
  must(dp.decision.chosen !== null, 'the primitive must be selected from the measured rows');
  art(item, {
    master: SENTENCES[item], title, drive: 'real verifyPostEdit with default config vs deltaMaxDiffCells:1; speed-compare primitive selection gates',
    diffPrimitives: { lcsMedianMs: dp.lcs.medianMs, boundedMedianMs: dp.bounded.medianMs, verdict: pe.gates.diffCompare.verdict, claimStatus: pe.gates.diffClaim.status, chosen: dp.decision.chosen, rowStatus: pe.gates.diffRow.status },
    environment: pe.environment,
  });
});

it(rowTitle('V5-08:193', SENTENCES['V5-08:193'], 'driven: project identity and handoff isolation measured via real per-root recommendation records vs shared root'), { timeout: 300_000 }, async () => {
  const item = 'V5-08:193';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: project identity and handoff isolation measured via real per-root recommendation records vs shared root');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const fb = await feedbackDrive();
  const iso = fb.isolation;
  must(iso.rootA.events === 1 && iso.rootB.events === 1, `isolated project roots must expose only their own events (A ${iso.rootA.events}, B ${iso.rootB.events})`);
  must(iso.shared.events === 2 && iso.leakObserved === true, `the shared root must measurably leak across identities (${iso.shared.events} events)`);
  must(iso.rootA.kind === 'user-correction' && iso.rootA.source === 'manual', `isolated events must be real recommendation events: ${JSON.stringify(iso.rootA)}`);
  must(Number.isFinite(iso.rootA.medianMs) && Number.isFinite(iso.shared.medianMs), 'collectFeedbackEvents timings must be real');
  must(fb.gates.isolationDecision.chosen === 'isolated-per-root', `the isolation decision must pick the isolated lane: ${JSON.stringify(fb.gates.isolationDecision)}`);
  art(item, {
    master: SENTENCES[item], title, drive: 'real runFeedback per project root + collectFeedbackEvents; isolated roots vs shared root leak observation',
    isolation: { rootAEvents: iso.rootA.events, rootBEvents: iso.rootB.events, sharedEvents: iso.shared.events, leakObserved: iso.leakObserved, rootAMedianMs: iso.rootA.medianMs, sharedMedianMs: iso.shared.medianMs, chosen: fb.gates.isolationDecision.chosen },
    environment: fb.environment,
  });
});

it(rowTitle('V5-08:216', SENTENCES['V5-08:216'], 'driven: predecessor history migration selected via real test-batches readHistory/updateHistory merge vs rebuild'), { timeout: 300_000 }, async () => {
  const item = 'V5-08:216';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: predecessor history migration selected via real test-batches readHistory/updateHistory merge vs rebuild');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const tb = await testBatchesDrive();
  const m = tb.migration;
  must(m.predecessorPreserved === true, 'the merge migration must preserve the predecessor entries for real');
  must(m.schemaMigrated === true, `history must migrate to schema ${1}: ${JSON.stringify({ schema: m.schemaMigrated })}`);
  must(m.mergedFileCount >= 3, `merged history must contain predecessor + new entries (got ${m.mergedFileCount})`);
  must(m.mergeSamples.length === 20 && m.rebuildSamples.length === 20 && m.mergeSamples.every(Number.isFinite), 'migration samples must be real');
  must(tb.gates.migrationRow.status === 'measured', `migration comparison row not measured: ${JSON.stringify(tb.gates.migrationRow)}`);
  must(tb.gates.migrationDecision.chosen === 'merge-migration', `the migration decision must pick the predecessor-preserving merge: ${JSON.stringify(tb.gates.migrationDecision)}`);
  art(item, {
    master: SENTENCES[item], title, drive: 'real test-batches history: predecessor file -> readHistory -> updateHistory merge vs rebuild; 20-rep medians; chooseApproach',
    migration: { predecessorPreserved: m.predecessorPreserved, schemaMigrated: m.schemaMigrated, mergedFileCount: m.mergedFileCount, mergeMedianMs: m.mergeMedianMs, rebuildMedianMs: m.rebuildMedianMs, chosen: tb.gates.migrationDecision.chosen, rowStatus: tb.gates.migrationRow.status },
    environment: tb.environment,
  });
});
