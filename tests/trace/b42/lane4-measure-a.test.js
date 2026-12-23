// @test-serial
// lane4-measure-a.test.js — b42 LANE 4 (class=measure), rows 1-10 in lane order.
// Every driving it() runs the real entry points for its row (feedback CLI, src/decision/*,
// npm pack installed copy, post-edit guards) and asserts the measured/logged outcomes.
import { it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, assertSentence, rowTitle, expectRowIdentity, expectGapTie, must, writeArtifact, gitCommit, HOST_ID,
  feedbackDrive, packDrive, decisionDrive, acceptLeaseDrive, postEditDrive,
} from './helpers-lane4.js';

const FILE = 'lane4-measure-a';
const art = (item, data) => writeArtifact(`v5-batch42-lane4-${String(item).replace(':', '-')}.json`, { item, file: FILE, ...data });

it(rowTitle('V5-14:216', SENTENCES['V5-14:216'], 'driven: npm-pack installed CLI copy vs worktree source + feedback lanes measured through speed-compare gates'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:216';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: npm-pack installed CLI copy vs worktree source + feedback lanes measured through speed-compare gates');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const pack = await packDrive();
  const fb = await feedbackDrive();
  must(pack.bytesEqual === true, 'installed copy must be byte-identical to source before comparing');
  must(pack.gates.fair.fair === true, `pack comparison must be fair: ${pack.gates.fair.reasons.join('; ')}`);
  must(['faster', 'slower', 'equal'].includes(pack.gates.compare.verdict), `installed-vs-source verdict must be measured: ${JSON.stringify(pack.gates.compare)}`);
  must(pack.gates.timeClaim.status === 'measured', `pack speedClaim open: ${pack.gates.timeClaim.prerequisite}`);
  must(pack.gates.comparisonRecord.complete === true, `pack comparisonRecord not complete: ${JSON.stringify(pack.gates.comparisonRecord.gates)}`);
  must(pack.gates.decision.chosen !== null, 'a primitive must be selected from the measured rows');
  must(fb.gates.fairClaim.status === 'measured', `feedback within-config claim open: ${fb.gates.fairClaim.prerequisite}`);
  must(Number.isFinite(pack.sourceWallMs) && Number.isFinite(pack.installedWallMs), 'pack wall times must be real numbers');
  art(item, {
    master: SENTENCES[item], title, drive: 'npm pack -> installed feedback.js vs source; feedback lanes; speed-compare gates',
    pack: { tgzName: pack.tgzName, sourceWallMs: pack.sourceWallMs, installedWallMs: pack.installedWallMs, verdict: pack.gates.compare.verdict, chosen: pack.gates.decision.chosen, comparisonRecordComplete: pack.gates.comparisonRecord.complete },
    feedback: { ledgerOnlyMedianMs: fb.lanes.ledgerOnly.medianMs, segmentEmittingMedianMs: fb.lanes.segmentEmitting.medianMs, fairClaimStatus: fb.gates.fairClaim.status },
    environment: pack.environment,
  });
});

it(rowTitle('V5-14:219', SENTENCES['V5-14:219'], 'driven: unchanged-evidence reuse on the real decision plane (createRuntimeDecider + speed-compare reuse gates)'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:219';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: unchanged-evidence reuse on the real decision plane (createRuntimeDecider + speed-compare reuse gates)');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const d = await decisionDrive();
  const r = d.reuse;
  must(r.fingerprintEqual === true, 'unchanged evidence must yield an identical request fingerprint');
  must(r.actionEqual === true, 'unchanged evidence must yield the identical action');
  must(r.modelCallsReAsk === 2 && r.modelCallsReuse === 1 && r.reusedDecisionEqual === true, `reuse must replay the recorded decision without re-asking: ${JSON.stringify({ re: r.modelCallsReAsk, reuse: r.modelCallsReuse })}`);
  must(r.repeatedWork.status === 'measured' && r.repeatedWork.verdict === 'less-duplicate-work', `reuse repeated-work gate broken: ${JSON.stringify(r.repeatedWork)}`);
  must(r.recordedReplay.reproduced === true, `unchanged-evidence re-run must reproduce (dev ${r.recordedReplay.devPct}%)`);
  must(r.changedHostRepro.reproduced === false, 'a foreign host must not reproduce the recorded run');
  must(r.partitionRecord.included === 1 && r.partitionRecord.excluded === 1, `unchanged-evidence partition must separate workloads: ${JSON.stringify(r.partitionRecord)}`);
  art(item, {
    master: SENTENCES[item], title, drive: 'real createRuntimeDecider reuse probe: fingerprints, transport counts, reproduce(), partitionByWorkload',
    reuse: { fingerprint: r.fingerprint, modelCallsReAsk: r.modelCallsReAsk, modelCallsReuse: r.modelCallsReuse, reproduced: r.recordedReplay.reproduced, devPct: r.recordedReplay.devPct, changedHostReproduced: r.changedHostRepro.reproduced, included: r.partitionRecord.included, excluded: r.partitionRecord.excluded, verdict: r.repeatedWork.verdict },
    environment: d.environment,
  });
});

it(rowTitle('V5-14:220', SENTENCES['V5-14:220'], 'driven: requirement/scope references retained through real recommendation records and speed-compare provenance'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:220';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: requirement/scope references retained through real recommendation records and speed-compare provenance');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const fb = await feedbackDrive();
  must(fb.segmentPayload.evidence_refs.length === 1 && fb.segmentPayload.evidence_refs[0] === `session:${fb.sessionId}`, `scope reference (owner session) must survive into the emitted segment: ${JSON.stringify(fb.segmentPayload.evidence_refs)}`);
  must(fb.segmentPayload.source === 'ukit-feedback' && fb.segmentPayload.semantic_name === 'outcome.observed', `segment identity references must be retained: ${JSON.stringify(fb.segmentPayload)}`);
  must(fb.lanes.segmentEmitting.manualRecord && fb.lanes.segmentEmitting.manualRecord.targetFile === 'scripts/bench/speed-compare.mjs', `explicit scope target must survive into the manual record: ${JSON.stringify(fb.lanes.segmentEmitting.manualRecord).slice(0, 200)}`);
  must(fb.roots.length >= 7, 'real scope roots must be enumerated');
  art(item, {
    master: SENTENCES[item], title, drive: 'real runFeedback records: session-scope evidence_refs, --target scope, per-root records',
    retained: { evidenceRefs: fb.segmentPayload.evidence_refs, source: fb.segmentPayload.source, semanticName: fb.segmentPayload.semantic_name, targetFile: fb.lanes.segmentEmitting.manualRecord.targetFile, roots: fb.roots.map((r) => r.split('/').pop()) },
    environment: fb.environment,
  });
});

it(rowTitle('V5-14:260', SENTENCES['V5-14:260'], 'driven: decision precedence time+resource effect measured on real createRuntimeDecider lanes at equivalent workload'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:260';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: decision precedence time+resource effect measured on real createRuntimeDecider lanes at equivalent workload');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const d = await decisionDrive();
  const g = d.gates;
  must(d.lanes.passthrough.clientCalls === 0 && d.lanes.model.clientCalls === d.lanes.model.n, 'precedence sides must be the real untouched lane vs the real gateway-decided lane');
  must(g.precedenceFair.fair === true, `precedence comparison must be fair at equivalent workload: ${g.precedenceFair.reasons.join('; ')}`);
  must(['faster', 'slower', 'equal'].includes(g.precedenceCompare.verdict), `precedence time gate not measured: ${JSON.stringify(g.precedenceCompare)}`);
  must(g.precedenceClaim.status === 'measured', `precedence speedClaim open: ${g.precedenceClaim.prerequisite}`);
  must(g.precedenceResource.status === 'measured', `precedence resource gate open: ${g.precedenceResource.prerequisite}`);
  must(g.precedenceRow.status === 'measured', `precedence comparison row not measured: ${JSON.stringify(g.precedenceRow)}`);
  must(Number.isFinite(d.lanes.passthrough.medianMs) && Number.isFinite(d.lanes.model.medianMs), 'precedence medians must be real numbers');
  art(item, {
    master: SENTENCES[item], title, drive: 'real decision child sides (passthrough vs model, own processes) + speed-compare time/resource gates',
    precedence: { passthroughMedianMs: d.lanes.passthrough.medianMs, modelMedianMs: d.lanes.model.medianMs, verdict: g.precedenceCompare.verdict, claimStatus: g.precedenceClaim.status, resourceStatus: g.precedenceResource.status, chosen: g.precedenceDecision.chosen },
    environment: d.environment,
  });
});

it(rowTitle('V5-14:267', SENTENCES['V5-14:267'], 'driven: A06 owner-intervention count measured on real decision-accept decideAcceptance outcomes'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:267';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: A06 owner-intervention count measured on real decision-accept decideAcceptance outcomes');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const a = await acceptLeaseDrive();
  must(a.a06.applied === true && a.a06.value === 'docs' && a.a06.reason === null, `A06 must auto-apply the model answer: ${JSON.stringify(a.a06)}`);
  must(a.a06.receipt.eligibility.source === 'model' && a.a06.receipt.eligibility.inCandidates === true, `A06 receipt must carry model eligibility: ${JSON.stringify(a.a06.receipt)}`);
  must(a.a06.interventionCount === 0 && a.a06.questionCount === 0, `A06 owner intervention count must be measured 0 (got ${a.a06.interventionCount}/${a.a06.questionCount})`);
  must(a.tieAsk.interventionCount === 1 && a.tieAsk.questionCount === 1, `the tie contrast must ask the owner exactly once (got ${a.tieAsk.interventionCount}/${a.tieAsk.questionCount})`);
  must(Number.isFinite(a.a06.medianMs), 'A06 timing must be real');
  art(item, {
    master: SENTENCES[item], title, drive: 'real decision-accept decideAcceptance: applied vs tie-ask, intervention/question counts, 200-rep timing',
    a06: { applied: a.a06.applied, value: a.a06.value, reason: a.a06.reason, interventionCount: a.a06.interventionCount, questionCount: a.a06.questionCount, medianMs: a.a06.medianMs, source: a.a06.receipt.eligibility.source },
    tieAsk: { applied: a.tieAsk.applied, reason: a.tieAsk.reason, interventionCount: a.tieAsk.interventionCount, questionCount: a.tieAsk.questionCount },
    environment: a.environment,
  });
});

it(rowTitle('V5-14:280', SENTENCES['V5-14:280'], 'driven: intended-vs-observed recommendation side effects measured on real runFeedback duplication probe'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:280';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: intended-vs-observed recommendation side effects measured on real runFeedback duplication probe');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const fb = await feedbackDrive();
  const dup = fb.duplication;
  must(dup.intended === 1 && dup.observed === 2, `duplication must be observed on real records (intended ${dup.intended}, observed ${dup.observed})`);
  must(dup.singleManual === 1 && dup.dupManual === 2 && dup.singleSegs === 1 && dup.dupSegs === 2, `side-effect counts must come from the real files: ${JSON.stringify(dup)}`);
  must(fb.gates.duplicationRepeatedWork.status === 'measured' && fb.gates.duplicationRepeatedWork.verdict === 'more-duplicate-work', `duplication repeated-work gate broken: ${JSON.stringify(fb.gates.duplicationRepeatedWork)}`);
  must(fb.gates.duplicationRow.status === 'measured', `duplication comparison row not measured: ${JSON.stringify(fb.gates.duplicationRow)}`);
  must(fb.gates.comparisonRecord.complete === true, `feedback comparisonRecord not complete: ${JSON.stringify(fb.gates.comparisonRecord.gates)}`);
  art(item, {
    master: SENTENCES[item], title, drive: 'real runFeedback single vs duplicated recording; repeatedWorkClaim + comparisonRow + comparisonRecord',
    duplication: { intended: dup.intended, observed: dup.observed, singleManual: dup.singleManual, dupManual: dup.dupManual, verdict: fb.gates.duplicationRepeatedWork.verdict, rowStatus: fb.gates.duplicationRow.status, comparisonRecordComplete: fb.gates.comparisonRecord.complete },
    environment: fb.environment,
  });
});

it(rowTitle('V5-14:307', SENTENCES['V5-14:307'], 'driven: question count, steps, and time captured from a real saved owner-preference case in decision-accept'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:307';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: question count, steps, and time captured from a real saved owner-preference case in decision-accept');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const a = await acceptLeaseDrive();
  must(a.policy.threshold === 0.8 && a.policy.preferences['route.intent-kind.v1'] === 'code', `the owner preference case must be a real saved preference: ${JSON.stringify(a.policy)}`);
  must(a.tieSaved.applied === true && a.tieSaved.reason === 'saved-preference' && a.tieSaved.value === 'code', `saved-preference case broken: ${JSON.stringify(a.tieSaved)}`);
  must(a.tieSaved.questionCount === 0 && a.tieSaved.interventionCount === 0, `the saved preference must answer without asking (got ${a.tieSaved.questionCount})`);
  must(Array.isArray(a.tieSaved.steps) && a.tieSaved.steps.length >= 5 && a.tieSaved.steps.some((s) => s.includes('saved-preference')), `steps must be captured: ${JSON.stringify(a.tieSaved.steps)}`);
  must(Array.isArray(a.tieAsk.steps) && a.tieAsk.questionCount === 1 && a.tieAsk.choice.kind === 'simple-choice', `the without-preference contrast must capture its question and steps: ${JSON.stringify(a.tieAsk)}`);
  must(Number.isFinite(a.tieSaved.medianMs) && Number.isFinite(a.tieAsk.medianMs) && Number.isFinite(a.a06.medianMs), 'case timings must be real');
  art(item, {
    master: SENTENCES[item], title, drive: 'real decision-accept: saved-preference tie case vs no-preference ask case; steps arrays; 200-rep medians',
    tieSaved: { applied: a.tieSaved.applied, reason: a.tieSaved.reason, value: a.tieSaved.value, questionCount: a.tieSaved.questionCount, medianMs: a.tieSaved.medianMs, steps: a.tieSaved.steps },
    tieAsk: { reason: a.tieAsk.reason, questionCount: a.tieAsk.questionCount, choiceKind: a.tieAsk.choice.kind, medianMs: a.tieAsk.medianMs, steps: a.tieAsk.steps },
    environment: a.environment,
  });
});

it(rowTitle('V5-14:310', SENTENCES['V5-14:310'], 'driven: host-choice/yes-or-no control behavior matched to fallback baseline on real runtime decider keys'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:310';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: host-choice/yes-or-no control behavior matched to fallback baseline on real runtime decider keys');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const d = await decisionDrive();
  const p = d.parity;
  must(p.stall.equal === true, `stall_action host choice must match its fallback baseline: ${JSON.stringify(p.stall)}`);
  must(p.wake.equal === true, `wake_needed host choice must match its fallback baseline: ${JSON.stringify(p.wake)}`);
  must(p.stall.modelInCandidates === true && p.stall.fallbackInCandidates === true && p.wake.modelInCandidates === true && p.wake.fallbackInCandidates === true, 'both sides must stay inside the registered candidate sets');
  must(p.stall.modelActionsStable && p.stall.fallbackActionsStable && p.wake.modelActionsStable && p.wake.fallbackActionsStable, 'each side must be behaviorally stable across reps');
  must(p.stallMismatch.bothInCandidates === true, `model-vs-fallback divergence must stay in candidates: ${JSON.stringify(p.stallMismatch)}`);
  must(Number.isFinite(p.stall.modelMedianMs) && Number.isFinite(p.stall.fallbackMedianMs), 'parity timings must be real');
  art(item, {
    master: SENTENCES[item], title, drive: 'real runtimeDecider parity probes: stall_action continue_observe, wake_needed escalate, divergence case',
    parity: { stall: { model: p.stall.modelAction, fallback: p.stall.fallbackAction, equal: p.stall.equal, modelMedianMs: p.stall.modelMedianMs, fallbackMedianMs: p.stall.fallbackMedianMs }, wake: { model: p.wake.modelAction, fallback: p.wake.fallbackAction, equal: p.wake.equal }, stallMismatch: p.stallMismatch },
    environment: d.environment,
  });
});

it(rowTitle('V5-14:333', SENTENCES['V5-14:333'], 'driven: existing operation guards matched to baseline via real verifyPostEdit ok/blocked/disabled/skipped runs'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:333';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: existing operation guards matched to baseline via real verifyPostEdit ok/blocked/disabled/skipped runs');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const pe = await postEditDrive();
  const g = pe.guards;
  must(g.ok.status === 'ok' && g.ok.delta.algorithm === 'lcs', `in-budget guard must verify ok with exact lcs: ${JSON.stringify(g.ok)}`);
  must(g.blocked.status === 'blocked' && /120|budget|delta|hunk|cell/i.test(g.blocked.message), `over-budget guard must block with the budget message: ${g.blocked.message}`);
  must(g.disabled.status === 'disabled' && g.skipped.status === 'skipped', `guard matrix must include disabled and skipped: ${JSON.stringify({ disabled: g.disabled.status, skipped: g.skipped.status })}`);
  must(pe.gates.guardRow.status === 'measured', `guard comparison row not measured: ${JSON.stringify(pe.gates.guardRow)}`);
  must(Number.isFinite(g.ok.wallMs) && Number.isFinite(g.blocked.wallMs), 'guard timings must be real');
  art(item, {
    master: SENTENCES[item], title, drive: 'real verifyPostEdit: ok(lcs) vs blocked(240-line overwrite) vs disabled vs skipped; comparisonRow',
    guards: { ok: { status: g.ok.status, delta: g.ok.delta, wallMs: g.ok.wallMs }, blocked: { status: g.blocked.status, message: g.blocked.message, wallMs: g.blocked.wallMs }, disabled: g.disabled.status, skipped: g.skipped.status, guardRowStatus: pe.gates.guardRow.status },
    environment: pe.environment,
  });
});

it(rowTitle('V5-14:356', SENTENCES['V5-14:356'], 'driven: decision and grant applicability matched to baseline via real decideAcceptance sequence parity'), { timeout: 300_000 }, async () => {
  const item = 'V5-14:356';
  assertSentence(item, SENTENCES[item]);
  const title = rowTitle(item, SENTENCES[item], 'driven: decision and grant applicability matched to baseline via real decideAcceptance sequence parity');
  expectRowIdentity(item, title, FILE);
  expectGapTie(item);
  const a = await acceptLeaseDrive();
  must(a.grantParity.matched === true, `grant applicability sequences must match: ${JSON.stringify({ a: a.grantParity.baseline, b: a.grantParity.candidate })}`);
  must(a.grantParity.baseline.length === 5, 'the parity sequence must cover applied/tie/saved/guard/disabled outcomes');
  must(a.refusals.every((r) => r.applied === false && r.value === 'code'), `every refusal must keep the deterministic baseline value: ${JSON.stringify(a.refusals)}`);
  must(a.gates.accRow.status === 'measured', `accept comparison row not measured: ${JSON.stringify(a.gates.accRow)}`);
  art(item, {
    master: SENTENCES[item], title, drive: 'real decideAcceptance grant sequences (two independent runs) + refusal baseline-value parity',
    grantParity: { matched: a.grantParity.matched, baseline: a.grantParity.baseline, candidate: a.grantParity.candidate },
    refusals: a.refusals,
    accRowStatus: a.gates.accRow.status,
    environment: a.environment,
  });
});
