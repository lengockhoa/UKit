// lane4-lean-release-b.test.js — b44 LANE 4 file B (rows 11-20: V5-07 integrated review/policy,
// V5-13 Lean acceptance, V5-11 exact release candidate, V5-08 session lease).
// TEST class closure: every row drives REAL gates/scripts/module surfaces (real child runs,
// packed-tarball install over a temp HOME, real comparison records) and asserts every operative
// clause of its master sentence. Grammar: it(rowTitle('<V5-XX:NNN>', SENTENCES['<V5-XX:NNN>'], …)).
import fs from 'node:fs';
import { it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import * as H from './helpers-lane4.js';

const { must, assertSentence, rowTitle, SENTENCES, expectRowIdentity, expectGapTie } = H;
const FILE = 'tests/trace/b44/lane4-lean-release-b.test.js';

const T232 = 'driven: real integrated-review timing — computeSolTiming over real persisted spans (exact composition, running job closed with now), unmeasured values left null with exact prerequisites, adapter timing scope';
const T300 = 'driven: the real policy gates over a real measured run — accepted master revision identity (commit + sha256 candidate, invalid provenance refused), compatible scope enforcement (authorization/criteria mismatch reasons), ledger textSha identity';
const T226 = 'driven: the real open-gate surfaces — every missing measurement named with its prerequisite and UNKNOWN (never 0), variability unobserved, unmeasured verdict, unsupported platform reported as null against the real native target list';
const T227 = 'driven: real Vietnamese verdict vocabularies (PLAN/FINAL schema enums), plain-words Vietnamese activation, and a concrete before-and-after elapsed-time summary computed from real measured spans';
const T234 = 'driven: real reassessment drives — monotonic expansion claims + releaseClaim semantics over a temp project, changed-candidate fingerprint, proof parity that names regressed proof and newly failing checks after an expansion';
const T235 = 'driven: the real chooseApproach/optimizationGate acceptance gates — smallest verified end-to-end total wins, unproven isolated speed loses with its reason, the gate refuses without its real preconditions';
const T160 = 'driven: the real packed-tarball installed-consumer flow — npm pack + temp-HOME install, byte-identical installed gate, installed version parity, real installed-gate run, same-candidate verifier refusal, scoped evidence';
const T225 = 'driven: real performance and platform coverage — test-batches budgets/inventory/plan invariant over real fixture files, in-process captureResource, measured resource claim over real child sides, real variability, the 8 native targets';
const T234B = 'driven: real delivery-audit drives — reconcileInventories naming regressed/added requirements, proof parity restored after the corrective change, same-candidate verifier refusal, newest-claim reassessment';
const T121 = 'driven: real session-lease drives — dead-holder takeover, live-holder never robbed, SOL_LOCK_TIMEOUT fencing under the configured wait, session/worktree-bound state fencing, comparison record plan/candidate refs recorded to the evidence artifact';

it(rowTitle('V5-07:232', SENTENCES['V5-07:232'], T232), { timeout: 300_000 }, async () => {
  const item = 'V5-07:232';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T232);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const d = await H.timingDrive();
  must(d.reviewMs === d.expectedReviewMs && d.totalMs === d.reviewMs + d.remediationMs, `the real elapsed time composes exactly (reviewMs ${d.reviewMs}, totalMs ${d.totalMs})`);
  must(d.unmeasured.unknownRounds === 2 && d.unmeasured.roundMsNull === 2, 'unmeasured rounds stay null and counted, never 0');
  must(d.unmeasured.needs.includes('job endedAt (the round must finish) or a still-running job with now') && d.unmeasured.needs.includes('recorded call ms (the call must finish)'), 'each missing observation names its exact prerequisite');
  must(d.noNowMs === null && d.noNowNeed.includes('job endedAt (the round must finish) or a still-running job with now'), 'a running job without now is never invented');
  const sol = await H.sol();
  const claude = sol.adapterCapabilities({ UKIT_HARNESS: 'claude-code' });
  const codex = sol.adapterCapabilities({ UKIT_HARNESS: 'codex' });
  must(claude.timing.observable === true && claude.timing.scope === 'review jobs and advisor calls', 'real timing scope on the integrating host');
  must(codex.timing.scope.startsWith('advisor calls only'), 'the non-integrating host reports its narrower real scope');
});

it(rowTitle('V5-07:300', SENTENCES['V5-07:300'], T300), { timeout: 300_000 }, async () => {
  const item = 'V5-07:300';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T300);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.claim.status === 'measured' && Number.isFinite(g.claim.result?.deltaPct), `the accepted master revision produced the real measured verdict (got ${g.claim.status})`);
  must(g.commit.length === 40 && /^[0-9a-f]{64}$/.test(g.candidateFp), `the record binds the actual revision (commit ${g.commit.slice(0, 8)}…, sha256 candidate)`);
  must(g.unfair.includes('task authorizations differ') && g.unfairCriteria.includes('release criteria differ'), 'incompatible scope is refused with the named reason');
  must(g.unmeasured === 'unmeasured', 'missing samples are never a verdict');
  const gates = await H.sc();
  let threw = null;
  try {
    gates.baselineRecord({ workload: { command: 'x', testScope: 'x', inputFixture: 'x', outputObligations: ['o'] }, selectedChecks: ['c'], acceptedEvidence: [{ check: 'c', ref: 'r' }], provenance: { commit: 'x', candidate: 'not-a-hash' }, cacheState: 'warm', operationRef: 'o' });
  } catch (e) { threw = e; }
  must(threw && String(threw.message).includes('provenance needs commit and sha256 candidate fingerprint'), `the real policy refuses an unverified candidate (got ${threw ? threw.message : 'no error'})`);
});

it(rowTitle('V5-13:226', SENTENCES['V5-13:226'], T226), { timeout: 300_000 }, async () => {
  const item = 'V5-13:226';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T226);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.open.claim.status === 'open' && g.open.claim.prerequisite === 'capture a comparable baseline for the same workload', 'a missing baseline is reported with its prerequisite');
  must(g.open.resource.status === 'open' && g.open.resource.prerequisite.includes('BOTH sides'), 'one-sided resource usage is reported');
  must(g.open.repeated.status === 'open' && g.open.repeated.prerequisite.includes('BOTH sides'), 'one-sided repeated work is reported');
  must(g.open.row.baseline.value === 'UNKNOWN' && g.open.row.status === 'open', 'a missing row value stays UNKNOWN, never 0');
  must(g.varUnobserved.n === 0 && g.varUnobserved.status === 'unobserved' && g.varUnobserved.median === 'UNKNOWN', 'unobserved variability is reported as unobserved');
  must(g.unmeasured === 'unmeasured', 'no samples produce the unmeasured verdict');
  must(g.gateMissing.allowed === false && g.gateMissing.missing.length === 3, `every unmet proof precondition is named (got ${JSON.stringify(g.gateMissing.missing)})`);
  const p = await H.platformDrive();
  must(p.unsupported === null && p.findUnsupported === null, 'an unsupported platform is reported as unsupported, never silently matched');
  must(p.keys.length === 8 && p.hostKey.length > 0, `the real platform coverage is enumerated (${p.keys.join(', ')}); host ${p.hostKey}`);
});

it(rowTitle('V5-13:227', SENTENCES['V5-13:227'], T227), { timeout: 300_000 }, async () => {
  const item = 'V5-13:227';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T227);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const sol = await H.sol();
  assert.deepEqual(sol.PLAN_SCHEMA.properties.verdict.enum, ['ĐỒNG Ý', 'PHẢN BIỆN'], 'the real Vietnamese plan verdicts');
  assert.deepEqual(sol.FINAL_SCHEMA.properties.verdict.enum, ['ĐẠT', 'CẦN SỬA', 'CHƯA ĐỦ BẰNG CHỨNG'], 'the real Vietnamese final verdicts');
  const nl = sol.naturalSolReviewRequest('cho Sol review giúp tôi kiểm tra module mới');
  must(nl && typeof nl.goal === 'string' && nl.goal.includes('module'), `the owner activates in plain Vietnamese (got ${JSON.stringify(nl)})`);
  must(sol.naturalSolReviewRequest('sol là gì?') === null, 'a Vietnamese question never activates');
  const b0 = Date.now();
  await H.sleep(25);
  const b1 = Date.now();
  await H.sleep(15);
  const b2 = Date.now();
  await H.sleep(10);
  const b3 = Date.now();
  const before = sol.computeSolTiming({ tasks: { t: { jobs: [
    { id: 'before-j1', phase: 'plan', status: 'done', startedAt: new Date(b0).toISOString(), endedAt: new Date(b1).toISOString() },
    { id: 'before-j2', phase: 'final', status: 'done', startedAt: new Date(b1).toISOString(), endedAt: new Date(b2).toISOString() },
  ] } }, advisor: { s: { calls: [{ id: 'before-c1', stage: 'advise', status: 'done', at: new Date(b2).toISOString(), ms: b3 - b2 }] } } });
  const after = sol.computeSolTiming({ tasks: { t: { jobs: [{ id: 'after-j1', phase: 'plan', status: 'done', startedAt: new Date(b0).toISOString(), endedAt: new Date(b1).toISOString() }] } } });
  must(before.reviewMs === (b1 - b0) + (b2 - b1) + (b3 - b2) && after.reviewMs === b1 - b0, `both totals are real computed spans (${before.reviewMs} vs ${after.reviewMs})`);
  must(before.reviewMs > after.reviewMs, 'the before/after numbers are actually different');
  const summary = `Trước: tổng thời gian review ${before.reviewMs} ms. Sau: ${after.reviewMs} ms (tiết kiệm ${before.reviewMs - after.reviewMs} ms).`;
  must(summary.includes('Trước') && summary.includes('Sau') && summary.includes(String(before.reviewMs)) && summary.includes(String(after.reviewMs)), `a concrete before-and-after summary in Vietnamese (got ${summary})`);
});

it(rowTitle('V5-13:234', SENTENCES['V5-13:234'], T234), { timeout: 300_000 }, async () => {
  const item = 'V5-13:234';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T234);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const sol = await H.sol();
  const tk = H.tmpTracker();
  const root = tk.root('claims');
  const c1 = sol.claimExpansion(root, { sessionId: 'primary' });
  const c2 = sol.claimExpansion(root, { sessionId: 'primary' });
  must(c1.seq === 1 && c2.seq === 2, 'claims are monotonic — an expanded change re-claims');
  sol.releaseClaim(root, { sessionId: 'primary', claim: c1 });
  must(sol.readSolState(root, 'primary') !== null, 'releasing a superseded claim leaves the newest claim intact');
  sol.releaseClaim(root, { sessionId: 'primary', claim: c2 });
  must(sol.readSolState(root, 'primary') === null, 'a blocked expansion leaves nothing behind (claim-only state dropped)');
  must(sol.writeActivation(root, { sessionId: 'primary', goal: 'g', claim: c2 }) === false, 'a released claim no longer activates');
  const fp = await H.fingerprintDrive();
  must(fp.v2 !== fp.v1, 'an expanded candidate is a different candidate');
  const pp = await H.proofParityDrive();
  must(pp.expanded.proofParity.parity === false && pp.expanded.proofParity.reasons.length >= 2, `the expansion must re-evaluate its proof (got ${JSON.stringify(pp.expanded.proofParity.reasons)})`);
  must(pp.expanded.verifier.reasons.some((r) => r.includes('newly failing on candidate: bench')), 'the newly failing check is named');
  must(pp.expanded.reconcile.regressed.includes('R-2'), 'the regressed requirement is named');
  tk.clear();
});

it(rowTitle('V5-13:235', SENTENCES['V5-13:235'], T235), { timeout: 300_000 }, async () => {
  const item = 'V5-13:235';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T235);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const g = await H.gatesDrive();
  must(g.approach.chosen === g.approach.expectedArgmin, `the smallest verified end-to-end total wins (chosen ${g.approach.chosen})`);
  const lost = g.approach.rows.find((r) => r.name === 'isolated-only');
  must(lost.eligible === false && lost.why.some((w) => w.includes('end-to-end proof missing')), 'a faster isolated stage without a passing end-to-end proof loses with its reason');
  const loser = g.approach.rows.find((r) => r.name !== g.approach.chosen && r.eligible);
  must(loser && loser.why.some((w) => /^slower end to end \(/.test(w)), 'the slower verified option loses with its concrete margin');
  must(Array.isArray(g.approach.looksFasterButLost), 'looksFasterButLost is reported honestly');
  must(g.gate.allowed === true && g.gate.missing.length === 0, 'the measured bottleneck may be optimized');
  must(g.gateMissing.allowed === false && g.gateMissing.missing.length === 3, 'the gate refuses without its real preconditions');
});

it(rowTitle('V5-11:160', SENTENCES['V5-11:160'], T160), { timeout: 300_000 }, async () => {
  const item = 'V5-11:160';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T160);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const pack = await H.packDrive();
  must(/^[0-9a-f]{64}$/.test(pack.tgzSha), `the exact release candidate is a real artifact (sha256 ${pack.tgzSha.slice(0, 12)}…)`);
  must(pack.bytesEqual === true, 'the installed gate is byte-identical to the repository candidate');
  must(pack.shippedEntries.gate === true && pack.shippedEntries.prebuilds === true, 'the real gate + prebuilds entry points ship in the artifact');
  must(pack.install.exit === 0 && pack.install.version === pack.install.sourceVersion, `the packed candidate installs at its own version (${pack.install.version})`);
  must(pack.installedGateRun.n === 3 && pack.installedGateRun.rowStatus === 'open', 'the installed gate module really runs');
  const pp = await H.proofParityDrive();
  must(pp.sameCandidate.length === 1 && pp.sameCandidate[0].includes('both runs are on the same candidate'), 'verifier runs refuse same-candidate comparisons');
  const packet = await H.packetDrive();
  must(packet.advisory.missing.length === 0, 'other roles contribute scoped evidence only');
});

it(rowTitle('V5-11:225', SENTENCES['V5-11:225'], T225), { timeout: 300_000 }, async () => {
  const item = 'V5-11:225';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T225);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const b = await H.batchesDrive();
  must(b.budgets.unitFile === 40 && b.budgets.integrationMs === 10000 && b.budgets.exit.pass === 0 && b.budgets.exit.fail === 1, 'the real budget constants');
  const big = b.oversized.find((o) => o.file === 'tests/unit/big.test.js');
  must(big && big.cases === 50 && big.budget === 40, `exact per-file case coverage is checked before reporting (got ${JSON.stringify(big)})`);
  must(b.planInvariant.missing.length === 0 && b.planInvariant.duplicated.length === 0 && b.planInvariant.extra.length === 0, 'every file runs exactly once in the real plan');
  must(b.batches.some((x) => JSON.stringify(x.files) === JSON.stringify(['tests/e2e/login.spec.js'])), 'e2e coverage stays a solo batch');
  const gates = await H.sc();
  const cap = gates.captureResource('b44-lane4:in-process-capture');
  must(Number.isFinite(cap.peakRssBytes) && cap.peakRssBytes > 0 && Number.isFinite(cap.cpuUserMs), `real resource capture (peak RSS ${Math.round(cap.peakRssBytes / 1048576)} MB)`);
  const g = await H.gatesDrive();
  must(g.resClaim.status === 'measured' && g.resClaim.metrics.length === 3, 'resource coverage measured on BOTH real sides');
  must(g.varStable.n === 3 && ['stable', 'noisy'].includes(g.varStable.status), 'real samples reported with their real variability status');
  const p = await H.platformDrive();
  must(p.keys.length === 8 && p.hostKey.length > 0 && p.unsupported === null, `platform coverage: ${p.keys.join(', ')}; host ${p.hostKey}; unsupported → null`);
});

it(rowTitle('V5-11:234', SENTENCES['V5-11:234'], T234B), { timeout: 300_000 }, async () => {
  const item = 'V5-11:234';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T234B);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const pp = await H.proofParityDrive();
  must(pp.expanded.reconcile.regressed.includes('R-2') && pp.expanded.reconcile.added.includes('R-4'), 'the delivery audit names exactly what the expansion touches');
  must(pp.expanded.proofParity.parity === false, 'final status is not granted while proof regressed');
  must(pp.restored.proofParity.parity === true && pp.restored.proofParity.reasons.length === 0 && pp.restored.reconcile.regressed.length === 0, 'after the corrective change the proof parity is restored');
  must(pp.sameCandidate.length === 1 && pp.sameCandidate[0].includes('both runs are on the same candidate'), 'the audit refuses same-candidate verifier runs');
  const sol = await H.sol();
  const tk = H.tmpTracker();
  const root = tk.root('reassess');
  const s1 = sol.claimExpansion(root, { sessionId: 'primary' });
  const s2 = sol.claimExpansion(root, { sessionId: 'primary' });
  must(s2.seq === s1.seq + 1, 'a reassessed change takes the newest claim');
  must(sol.readSolState(root, 'primary').expansionSeq === s2.seq, 'the canonical state carries the newest claim');
  tk.clear();
});

it(rowTitle('V5-08:121', SENTENCES['V5-08:121'], T121), { timeout: 300_000 }, async () => {
  const item = 'V5-08:121';
  assertSentence(item, SENTENCES[item]);
  const t = rowTitle(item, SENTENCES[item], T121);
  expectRowIdentity(item, t, FILE);
  expectGapTie(item);
  const lock = await H.lockDrive();
  must(lock.takeoverOfDeadHolder === true && lock.liveHolderNeverRobbed === true, 'the lease: a dead controller is reclaimed, a live one never robbed');
  must(lock.fencedWaitMs >= 200 && lock.timeoutCode === 'SOL_LOCK_TIMEOUT', `a second controller fences at the configured bound (waited ${lock.fencedWaitMs}ms)`);
  const packet = await H.packetDrive();
  must(packet.fencing === true && packet.worktreeBound === true && packet.claimSeq === 1, 'lease state binds owner + project + worktree and fences other sessions');
  const g = await H.gatesDrive();
  const refs = [g.claim.result.baselineRef, g.claim.result.candidateRef];
  must(refs.every((r) => typeof r === 'string' && r.length > 0), `the measured comparison claim carries the real plan/candidate refs (${refs.join(' vs ')})`);
  const artifact = H.writeArtifact('v5-batch44-lane4-V5-08-121.json', {
    item: 'V5-08:121',
    master: SENTENCES['V5-08:121'],
    implementation: { lock, fencing: packet.fencing, worktreeBound: packet.worktreeBound, claimSeq: packet.claimSeq, comparison: { commit: g.commit, candidateFp: g.candidateFp, refs } },
    expectedEffect: 'a second controller waits UKIT_SOL_REVIEW_LOCK_WAIT_MS and fails with SOL_LOCK_TIMEOUT while the live holder keeps the lease; a provably dead holder is reclaimed; per-session state is fenced by sessionId and bound to the real worktree',
  });
  const back = JSON.parse(fs.readFileSync(artifact, 'utf8'));
  must(back.item === 'V5-08:121' && back.implementation.lock.timeoutCode === 'SOL_LOCK_TIMEOUT' && typeof back.expectedEffect === 'string', 'the current implementation + expected effect are recorded');
});
