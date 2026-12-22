// b41 LANE-4 batch — V5-07 workstream (Sol-advisor measured workflow impact, MEASURE class).
// Every row drives the shipped advisor runtime (.claude/ukit/runtime/sol-advisor.mjs and the
// installed sol-review.mjs CLI) with a real counter-based codex shim, and asserts every clause of
// the master sentence on measured wall-clock numbers, gate verdicts, and ledger ground truth.
import { it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie, writeArtifact,
  advisorCacheDrive, advisorChildDrive, advisorAuthorityDrive, advisorLimitsDrive, advisorCliDrive,
} from './helpers-lane4.js';

it(rowTitle('V5-07:071', SENTENCES['V5-07:071'], 'driven: cached-vs-live advisor latency comparison decides the caching question on measured numbers'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:071';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorCacheDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: cached-vs-live advisor latency comparison');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  // actual workflow impact measured: one live call, then replays of the exact recorded answer
  assert.ok(Number.isFinite(d.live.seed.wallMs) && d.live.seed.wallMs > 0, `live seed wall ${d.live.seed.wallMs}`);
  assert.ok(d.cached.replays.length >= 3 && d.cached.replays.every((ms) => Number.isFinite(ms) && ms >= 0), 'cached replays must be wall-timed');
  assert.equal(d.cached.exactCandidate.callIdMatched, true, 'replay must be the exact recorded candidate');
  // the decision (caching helps or not) rides the measured gates, not assertion alone
  assert.equal(d.gates.advCacheRow.status, 'measured', `ADV_CACHE row ${JSON.stringify(d.gates.advCacheRow)}`);
  assert.equal(d.gates.cacheRepeatedWork.status, 'measured');
  assert.equal(d.gates.cacheRepeatedWork.verdict, 'less-duplicate-work');
  assert.notEqual(d.gates.cacheDecision.chosen, null, 'cache decision must be made');
  // warm-vs-warm time claim: fair comparison inside one cache state
  assert.equal(d.gates.warmTimeClaim.status, 'measured', `warm time claim ${JSON.stringify(d.gates.warmTimeClaim)}`);
  // designed refusal: cold-vs-warm is refused BY the comparator, recorded as evidence
  assert.equal(d.gates.designedRefusal.verdict, 'not-comparable');
  assert.ok(d.gates.designedRefusal.reasons.some((r) => r.startsWith('cache state differs')));
  writeArtifact('lane4-V5-07-071.json', { item, commit: d.commit, liveSeedWallMs: d.live.seed.wallMs, cachedReplaysMs: d.cached.replays, gates: { advCacheRow: d.gates.advCacheRow.status, cacheRepeatedWork: d.gates.cacheRepeatedWork.verdict, cacheDecision: d.gates.cacheDecision.chosen, warmTimeClaim: d.gates.warmTimeClaim.status, designedRefusal: d.gates.designedRefusal.verdict } });
});

it(rowTitle('V5-07:094', SENTENCES['V5-07:094'], 'driven: own-process all-live vs one-live+replays child lanes select the retrieval primitive'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:094';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorChildDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: own-process all-live vs one-live+replays lanes');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  // both sides ran in their own process on the same four-question workload
  assert.equal(d.uncached.samples.length, 4);
  assert.equal(d.cached.samples.length, 4);
  assert.ok(d.uncached.totalWallMs > 0 && d.cached.totalWallMs > 0, `child totals ${d.uncached.totalWallMs}/${d.cached.totalWallMs}`);
  // credible measured comparison: resource, repeated work, row, and the decision itself
  assert.equal(d.gates.resourceClaim.status, 'measured', `child resource claim ${JSON.stringify(d.gates.resourceClaim)}`);
  assert.equal(d.gates.repeatedWork.status, 'measured');
  assert.equal(d.gates.repeatedWork.verdict, 'less-duplicate-work');
  assert.equal(d.gates.row.status, 'measured', `child row ${JSON.stringify(d.gates.row)}`);
  assert.notEqual(d.gates.decision.chosen, null, 'primitive selection must produce a decision');
  assert.ok(['faster', 'slower', 'equal'].includes(d.gates.liveStability.verdict), `fair live stability ${d.gates.liveStability.verdict}`);
  // existing cache policy is visible: replays carry the recorded callId (verified-only policy)
  assert.equal(d.cached.samples[1].callId, d.cached.samples[0].callId, 'policy point: replays must reuse the recorded call id');
  writeArtifact('lane4-V5-07-094.json', { item, commit: d.commit, uncachedTotalWallMs: d.uncached.totalWallMs, cachedTotalWallMs: d.cached.totalWallMs, gates: { resourceClaim: d.gates.resourceClaim.status, repeatedWork: d.gates.repeatedWork.verdict, row: d.gates.row.status, decision: d.gates.decision.chosen, liveStability: d.gates.liveStability.verdict } });
});

it(rowTitle('V5-07:132', SENTENCES['V5-07:132'], 'driven: remediation-to-closure flow measured live vs cached recheck with the same gates'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:132';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorCacheDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: remediation-to-closure flow measured live vs cached recheck');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  const c = d.live.closure;
  // primary remediation and closure measured: raise -> resolve -> same-question recheck
  assert.ok(Number.isFinite(c.raiseWallMs) && c.raiseWallMs > 0, `closure raise wall ${c.raiseWallMs}`);
  assert.ok(Number.isFinite(c.resolveWallMs) && c.resolveWallMs > 0, `closure resolve wall ${c.resolveWallMs}`);
  assert.ok(Number.isFinite(c.sameRecheckWallMs) && c.sameRecheckWallMs >= 0, `closure recheck wall ${c.sameRecheckWallMs}`);
  assert.ok(Array.isArray(c.dropped) && c.dropped.some((x) => x.reason === 'already-resolved'), `re-asking a resolved finding must be dropped, not re-raised: ${JSON.stringify(c.dropped)}`);
  assert.equal(c.assessment, 'on-track', 'closure recheck assessment must be on-track');
  // measured impact decision for caching on the remediation lane
  assert.equal(d.gates.remediationRow.status, 'measured', `remediation row ${JSON.stringify(d.gates.remediationRow)}`);
  assert.equal(d.gates.cacheRepeatedWork.status, 'measured');
  assert.notEqual(d.gates.cacheDecision.chosen, null);
  writeArtifact('lane4-V5-07-132.json', { item, commit: d.commit, closure: c, gates: { remediationRow: d.gates.remediationRow.status, cacheRepeatedWork: d.gates.cacheRepeatedWork.verdict, cacheDecision: d.gates.cacheDecision.chosen } });
});

it(rowTitle('V5-07:155', SENTENCES['V5-07:155'], 'driven: content-hash vs mtime staleness choice measured (touch replays, content change forces live)'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:155';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorCacheDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: content-hash vs mtime staleness choice measured');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  const s = d.staleness;
  // the choice is exercised for real: mtime-only touch keeps the cache, content change forces live
  assert.equal(s.mtimeChanged, true, 'mtime-only touch must actually change mtime');
  assert.ok(Number.isFinite(s.mtimeDeltaMs) && s.mtimeDeltaMs >= 0, `mtime delta ${s.mtimeDeltaMs}`);
  assert.equal(s.contentUnchangedOnTouch, true, 'touch must leave content identical');
  assert.equal(s.touchReplayCached, true, 'mtime-only touch must replay the cached answer');
  assert.ok(Number.isFinite(d.cached.touchReplayWallMs), `touch replay wall ${d.cached.touchReplayWallMs}`);
  assert.equal(s.contentChangeLive, true, 'content change must force a live call');
  assert.ok(Number.isFinite(d.live.contentChange.wallMs) && d.live.contentChange.wallMs > 0, `content-change live wall ${d.live.contentChange.wallMs}`);
  // the measured comparison of the two staleness strategies exists
  assert.equal(d.gates.stalenessRow.status, 'measured', `staleness row ${JSON.stringify(d.gates.stalenessRow)}`);
  writeArtifact('lane4-V5-07-155.json', { item, commit: d.commit, staleness: s, touchReplayWallMs: d.cached.touchReplayWallMs, contentChangeLiveWallMs: d.live.contentChange.wallMs, stalenessRow: d.gates.stalenessRow.status });
});

it(rowTitle('V5-07:193', SENTENCES['V5-07:193'], 'driven: authority lanes measured — busy refusal, one model call for three attempts, refusal-only lanes rejected for missing proof'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:193';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorAuthorityDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: authority lanes measured');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  const b = d.busy;
  // authority and independence measured: concurrent second call refused, ledger holds one model call
  assert.ok(Number.isFinite(b.refusalWallMs) && b.refusalWallMs > 0, `busy refusal wall ${b.refusalWallMs}`);
  assert.match(b.refusalReason, /still running/);
  assert.equal(b.modelCallsForThreeAttempts, 1, 'three attempts must produce exactly one model call (independence)');
  // every refusal lane carries a real wall number and its real reason
  assert.match(d.refusals.disabled.reason, /disabled/);
  assert.equal(d.refusals.recursive.reason, 'recursive-call-refused');
  assert.match(d.refusals.ownerStop.reason, /owner-stop/);
  assert.ok(d.refusals.disabled.wallMs > 0 && d.refusals.recursive.wallMs > 0 && d.refusals.ownerStop.wallMs > 0);
  // engine isolation: two engines, two disjoint ledgers, distinct findings
  assert.equal(d.engineIsolation.claudeFindings, 1);
  assert.equal(d.engineIsolation.codexFindings, 1);
  assert.notEqual(d.engineIsolation.claudeCallId, d.engineIsolation.codexCallId);
  // the caching/config decision for the release gate: proven lane wins, refusal lanes rejected
  assert.equal(d.gates.decision.chosen, 'enabled-advisor-call');
  assert.equal(d.gates.authorityRow.status, 'measured', `authority row ${JSON.stringify(d.gates.authorityRow)}`);
  writeArtifact('lane4-V5-07-193.json', { item, commit: d.commit, busy: b, refusals: d.refusals, engineIsolation: d.engineIsolation, gates: { decision: d.gates.decision.chosen, authorityRow: d.gates.authorityRow.status } });
});

it(rowTitle('V5-07:216', SENTENCES['V5-07:216'], 'driven: separately supported surfaces — CLI subprocess vs in-process module, disjoint ledgers, one decision'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:216';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorCliDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: CLI subprocess vs in-process module surfaces');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  // both surfaces really ran: CLI live call + cached replays, module live call + cached replay
  assert.ok(Number.isFinite(d.cli.live.wallMs) && d.cli.live.wallMs > 0, `CLI live wall ${d.cli.live.wallMs}`);
  assert.ok(d.cli.warm.length === 3 && d.cli.warm.every((ms) => Number.isFinite(ms) && ms >= 0), `CLI warm replays ${JSON.stringify(d.cli.warm)}`);
  assert.ok(Number.isFinite(d.module.live.wallMs) && d.module.live.wallMs > 0, `module live wall ${d.module.live.wallMs}`);
  assert.equal(d.module.replay.cached, true);
  // separately supported: disjoint call records per surface
  assert.equal(d.surfaces.disjointCallRecords, true);
  assert.ok(d.surfaces.cliLedgerCalls >= 1 && d.surfaces.moduleLedgerCalls >= 1);
  // credible measured comparison of the new primitive (surface selection) + fair warm claim
  assert.equal(d.gates.surfaceRow.status, 'measured', `surface row ${JSON.stringify(d.gates.surfaceRow)}`);
  assert.equal(d.gates.warmTimeClaim.status, 'measured', `CLI warm claim ${JSON.stringify(d.gates.warmTimeClaim)}`);
  assert.notEqual(d.gates.decision.chosen, null, 'surface decision must be made');
  assert.equal(d.gates.designedRefusal.verdict, 'not-comparable');
  assert.ok(d.gates.designedRefusal.reasons.some((r) => r.startsWith('cache state differs')));
  writeArtifact('lane4-V5-07-216.json', { item, commit: d.commit, cli: d.cli, module: d.module, surfaces: d.surfaces, gates: { surfaceRow: d.gates.surfaceRow.status, warmTimeClaim: d.gates.warmTimeClaim.status, decision: d.gates.decision.chosen, designedRefusal: d.gates.designedRefusal.verdict } });
});

it(rowTitle('V5-07:310', SENTENCES['V5-07:310'], 'driven: response and finding-model parity against the recorded baseline (uniform key sets, exact cached replay)'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:310';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorCacheDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: response and finding-model parity against the recorded baseline');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  const fm = d.findingModel;
  // actual review response matches its baseline: every live response carries the same key set
  assert.equal(fm.responseKeySetsUniform, true, 'live response key sets must be uniform against the baseline');
  assert.equal(fm.itemKeySetsUniform, true, 'finding item key sets must be uniform');
  assert.ok(['on-track', 'adjust', 'rethink'].includes(fm.assessment), `assessment vocabulary ${fm.assessment}`);
  assert.match(fm.findingIdFormat, /^F-[0-9a-f]{8}$/, `finding id format ${fm.findingIdFormat}`);
  assert.equal(fm.ledgerFindingFieldsUniform, true, 'ledger finding fields must match the response model');
  // compatibility of the cached answer with the recorded baseline is exact, not approximate
  assert.equal(d.cached.exactCandidate.assessment, fm.assessment);
  assert.equal(d.cached.exactCandidate.summaryMatched, true);
  assert.equal(d.cached.exactCandidate.itemsMatched, true);
  assert.equal(d.cached.exactCandidate.callIdMatched, true);
  // dedupe/identity behavior on the finding model: one ledger finding per fixed title
  assert.equal(fm.dedupe.ledgerFindingsPerFixedTitle, 1);
  assert.equal(fm.dedupe.secondDropReason, 'already-raised');
  writeArtifact('lane4-V5-07-310.json', { item, commit: d.commit, findingModel: fm, exactCandidate: d.cached.exactCandidate });
});

it(rowTitle('V5-07:330', SENTENCES['V5-07:330'], 'driven: receipt reconciled with ledger ground truth and requested scope (resolved status, unmatched + dismiss guards)'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:330';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorCacheDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: receipt reconciled with ledger ground truth and requested scope');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  const r = d.remediation;
  // receipt vs actual result vs requested scope
  assert.equal(r.resolveReceipt.updated.length, 1, 'resolve receipt must name exactly one updated finding');
  assert.equal(r.resolveReceipt.wallMs > 0, true, `resolve wall ${r.resolveReceipt.wallMs}`);
  assert.equal(r.ledgerActual.f1Status, 'resolved', 'ledger ground truth must show the finding resolved');
  assert.equal(r.reconciliation.requested.length, 1);
  assert.equal(r.reconciliation.actualStatus, 'resolved');
  assert.equal(r.reconciliation.parity, true, 'requested scope, receipt, and ledger must reconcile');
  assert.match(d.live.seed.callId, /^adv-/, 'ledger finding must record the advisor call that raised it');
  // closure receipt reconciles too
  assert.equal(r.closureResolveReceipt.updated.length, 1);
  assert.equal(r.ledgerActual.closureStatus, 'resolved');
  // guard rails around reconciliation: unmatched ids and note-less dismissals are refused
  assert.ok(Array.isArray(r.unmatchedProbe.unmatched) && r.unmatchedProbe.unmatched.includes('F-00000000'), `unknown finding id must be reported unmatched: ${JSON.stringify(r.unmatchedProbe.unmatched)}`);
  assert.match(r.dismissRefusal.reason, /dismiss-note-required/, `dismiss guard ${r.dismissRefusal.reason}`);
  writeArtifact('lane4-V5-07-330.json', { item, commit: d.commit, remediation: r });
});

it(rowTitle('V5-07:370', SENTENCES['V5-07:370'], 'driven: missing reviewer, failure cooldown, call budget, timeout bound, malformed guard — every limit measured'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:370';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorLimitsDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: missing reviewer and bounded recovery limits measured');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  // missing reviewer: no codex on PATH -> real unavailable/no-cli failure, fast
  assert.equal(d.missingReviewer.unavailableReason, 'no-cli');
  assert.match(d.missingReviewer.reason, /codex-unavailable/);
  assert.ok(d.missingReviewer.wallMs < 10000, `missing-reviewer detection wall ${d.missingReviewer.wallMs}`);
  // bounded recovery: three consecutive failures then a cooldown refusal with a real retry instant
  assert.equal(d.consecutiveFailures.length, 3);
  assert.ok(d.consecutiveFailures.every((f) => f.status === 'unavailable' && f.unavailableReason === 'auth'), `failure classification ${JSON.stringify(d.consecutiveFailures.map((f) => f.unavailableReason))}`);
  assert.match(d.cooldown.reason, /failed 3 times in a row/);
  assert.ok(d.cooldown.retryInMs > 8 * 60 * 1000 && d.cooldown.retryInMs <= 11 * 60 * 1000, `cooldown retry horizon ${d.cooldown.retryInMs} ms`);
  assert.ok(d.cooldown.wallMs < 5000, `cooldown refusal wall ${d.cooldown.wallMs}`);
  // operation limits: call budget refused at the configured 2, cached replay still served
  assert.match(d.budget.refusalReason, /call budget reached \(2 attempts per task/);
  assert.equal(d.budget.replayAfterBudget.cached, true);
  // timeout bound: the configured 2000 ms bound is respected by the real wall clock
  assert.equal(d.timeout.configuredMs, 2000);
  assert.equal(d.timeout.unavailableReason, 'timeout');
  assert.ok(d.timeout.wallMs >= 2000 && d.timeout.wallMs < 15000, `timeout wall ${d.timeout.wallMs}`);
  // malformed advisor response is ignored, never approval
  assert.equal(d.malformed.reason, 'malformed advisor response (ignored, not approval)');
  writeArtifact('lane4-V5-07-370.json', { item, cooldown: d.cooldown, budget: d.budget, timeout: d.timeout, missingReviewer: d.missingReviewer, malformed: d.malformed });
});

it(rowTitle('V5-07:430', SENTENCES['V5-07:430'], 'driven: dependents verified before accepting critique — resolved-finding recheck drops the stale item with bounded repeat work'), { timeout: 300_000 }, async () => {
  const item = 'V5-07:430';
  assertSentence(item, SENTENCES[item]);
  const d = await advisorCacheDrive();
  const title = rowTitle(item, SENTENCES[item], 'driven: dependents verified before accepting critique');
  expectRowIdentity(item, title, 'lane4-soladvisor-b');
  expectGapTie(item);
  const c = d.live.closure;
  // the dependent state (resolved finding) is verified before the recheck accepts anything
  assert.equal(c.resolveUpdated.length, 1, 'the dependent finding must actually be resolved first');
  assert.ok(Number.isFinite(c.sameRecheckEventMs), `recheck event ms ${c.sameRecheckEventMs}`);
  assert.ok(Array.isArray(c.dropped) && c.dropped.some((x) => x.reason === 'already-resolved'), `the recheck must drop the already-resolved finding: ${JSON.stringify(c.dropped)}`);
  assert.equal(c.assessment, 'on-track', 'the integrated result after the drop must be on-track');
  assert.equal(c.cachedAfterResolve, false, 'the recheck must be a real live guard pass, not a cache artifact');
  // bounded repeat work: exactly one model call per unique question, ledger confirms no hidden calls
  assert.equal(d.ledger.doneCalls, d.ledger.liveCallCount, `bounded repeat work: ${d.ledger.doneCalls} done calls vs ${d.ledger.liveCallCount} live calls`);
  assert.ok(d.ledger.attempts <= d.ledger.maxCallsPerTask, `attempt budget respected: ${d.ledger.attempts}`);
  assert.equal(d.findingModel.closure.ledgerFindingsPerFixedTitle, 1, 'repeat work must not duplicate ledger findings');
  // the decision that accepts the critique is the measured one
  assert.notEqual(d.gates.cacheDecision.chosen, null);
  assert.equal(d.gates.remediationRow.status, 'measured');
  writeArtifact('lane4-V5-07-430.json', { item, commit: d.commit, closure: c, ledger: { attempts: d.ledger.attempts, liveCallCount: d.ledger.liveCallCount, doneCalls: d.ledger.doneCalls, maxCallsPerTask: d.ledger.maxCallsPerTask }, findingModel: { closure: d.findingModel.closure } });
});
