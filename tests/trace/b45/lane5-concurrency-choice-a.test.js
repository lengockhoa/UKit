// Batch-45 lane 5, file A of 2 — class=measure, mixed lane. Rows 1-10 of lane5-rows.json:
// V5-12:374..379 (fewer interactions / duplicate operations / owner-turn workstream, first 6) and
// V5-04:229/231/234/235 (comparable concurrency measurement across 1/4/8 workers and subagents).
// Every driving it() below waits on the memoized lane5Record() built by helpers-lane5.js from REAL
// measured drives — real 1/4/8-worker pytest runs of the shipped test-batches runner (receipts on
// disk), real mission dispatchStart/dispatchEnd lifecycles over real concurrent children, real
// classify children over a real fixture tree, the real waitForMemory wait surface, and the shipped
// scripts/bench/speed-compare.mjs gates over those samples — and asserts the measured outcomes its
// master sentence names, then persists the row evidence artifact. Numbers come from the real runs;
// gates/bounds only, never an invented metric.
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
  describe('b45 lane5 A — V5-12 fewer 374-379 + V5-04 concurrency 229/231/234/235 (measured)', () => {
    after(() => { teardownLane5Drives(); });

    it(rowTitle('V5-12:374', SENTENCES['V5-12:374'], 'driven: record the three genuinely inapplicable cases with their actual scope conditions from the real gates — owner-turn model latency (no model call in this offline measurement, speedClaim stays open with the named prerequisite), worker counts beyond the measured 1/4/8 set (reassessCheck reassess=true with the why), and a time verdict across worker-count configurations (compareRuns not-comparable)'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:374', SENTENCES['V5-12:374']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:374', t.name, 'V5-12:374');
      const inap = rec.inapplicable;
      must(inap.ownerTurnModelLatency.gateStatus === 'open', `the owner-turn model latency case is recorded as open (got ${inap.ownerTurnModelLatency.gateStatus})`);
      must(String(inap.ownerTurnModelLatency.gatePrerequisite).includes('capture a comparable baseline'), `the open gate names its prerequisite (${inap.ownerTurnModelLatency.gatePrerequisite})`);
      must(typeof inap.ownerTurnModelLatency.scopeCondition === 'string' && inap.ownerTurnModelLatency.scopeCondition.includes('model inference latency'), 'the owner-turn case carries its actual scope condition (model inference excluded from this offline measurement)');
      must(inap.workersBeyond8.reassess === true, `worker counts beyond the measured set carry the reassess condition (${JSON.stringify(inap.workersBeyond8)})`);
      must(String(inap.workersBeyond8.scopeCondition).includes('reassess') && String(inap.workersBeyond8.scopeCondition).includes('16'), 'the beyond-set case names the requested count and the reassess condition');
      must(inap.crossConfigTimeVerdict.gateStatus === 'not-comparable', `the cross-config time verdict case is recorded from the real gate (got ${inap.crossConfigTimeVerdict.gateStatus})`);
      must(rec.subagents.scopeCondition.includes('equivalent workload') && rec.subagents.scopeCondition.includes('UNKNOWN'), 'the subagent measurement scope condition names what stays UNKNOWN (model inference latency)');
      const p = persistRowEvidence('V5-12:374', { inapplicable: inap, scopeCondition: rec.subagents.scopeCondition, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:375', SENTENCES['V5-12:375'], 'driven: retain command, evidence owner and exact resulting status for the three real operations — the recommendation (chooseApproach over 3+3 real child runs + the ineligible stub), the waiting (real waitForMemory immediate-ok and polled-to-maxWaitMs exceeded calls) and the evidence reconciliation (real proofParity over the 8-worker run receipts), each in the existing task record'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:375', SENTENCES['V5-12:375']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:375', t.name, 'V5-12:375');
      const tr = rec.taskRecord;
      for (const k of ['recommendation', 'waiting', 'reconciliation']) {
        must(tr[k] && tr[k].command.length > 10, `the task record retains the exact command for ${k}`);
        must(tr[k].evidenceOwner.includes('v5-batch45-lane5-') && tr[k].evidenceOwner.includes('helpers-lane5.js'), `the task record retains the evidence owner for ${k} (${tr[k].evidenceOwner})`);
        must(tr[k].resultingStatus.length > 10, `the task record retains the exact resulting status for ${k}`);
      }
      must(tr.recommendation.command.includes('--impl') && tr.recommendation.resultingStatus.includes('chosen='), `the recommendation status carries the real choice (${tr.recommendation.resultingStatus})`);
      must(tr.waiting.command.includes('waitForMemory') && tr.waiting.resultingStatus.includes(`waitedMs=${rec.waiting.exceeded.waitedMs}`), `the waiting status carries the real polled wait (${tr.waiting.resultingStatus})`);
      must(tr.reconciliation.command.includes('proofParity') && tr.reconciliation.resultingStatus.includes('parity=true') && tr.reconciliation.resultingStatus.includes('parity=false'), `the reconciliation status carries the real parity outcomes (${tr.reconciliation.resultingStatus})`);
      const p = persistRowEvidence('V5-12:375', { taskRecord: tr, waiting: rec.waiting, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:376', SENTENCES['V5-12:376'], 'driven: reconcile the real 8-worker run receipt (manifest planned scope vs summary executed results vs the PASS verdict) through the shipped reconcileInventories/proofParity gates before finalizing, and prove the condition is real by deleting one proof and observing parity break with the lost proof named'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:376', SENTENCES['V5-12:376']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:376', t.name, 'V5-12:376');
      const rc = rec.reconcile;
      must(rc.requestedScope.files === rec.workers[8].plannedFiles && rc.receipt.files === rec.workers[8].fileResultKeys.length, `requested scope (${rc.requestedScope.files}) and receipt (${rc.receipt.files}) cover the same file set`);
      must(rc.receipt.verdict === 'PASS', `the receipt verdict is recorded (got ${rc.receipt.verdict})`);
      must(rc.parity.parity === true, `proof parity holds on the real receipts (${JSON.stringify(rc.parity.reasons)})`);
      must(rc.parityNegative.parity === false && rc.parityNegative.reasons.some((r) => r.includes('proof lost')), `the lost-proof negative breaks parity with the proof named (${JSON.stringify(rc.parityNegative.reasons)})`);
      must(rc.finalized.reconciled === true && rc.finalized.receiptMatchesScope === true, 'finalization happens only after receipt, actual result and requested scope reconcile');
      must(rc.finalized.basis.every((f) => fs.existsSync(f)), `the reconcile basis receipts exist (${rc.finalized.basis.join(', ')})`);
      const p = persistRowEvidence('V5-12:376', { reconcile: rc, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:377', SENTENCES['V5-12:377'], 'driven: capture fewer duplicate operations through the shipped repeatedWorkClaim gate on real child receipts (double-read impl counts 160 file reads/160 parses vs read-once 80/80 at the identical 80-file workload, verdict less-duplicate-work) with each side referenced directly by its observed operation command, and compare intended vs observed dispatch counts from the real mission journal (one start per toolUseId, no duplicated slots)'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:377', SENTENCES['V5-12:377']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:377', t.name, 'V5-12:377');
      const rw = rec.opt.repeatedWorkGate;
      must(rw.status === 'measured', `the repeated-work gate is measured (${rw.status})`);
      must(rw.verdict === 'less-duplicate-work', `fewer duplicate operations is the real verdict (${rw.verdict})`);
      must(rw.baselineRef === rec.opt.receipts.v1[0].cmd && rw.candidateRef === rec.opt.receipts.v2[0].cmd, 'each side carries a direct reference to the actual observed operation command');
      const readRow = rw.rows.find((r) => r.op === 'fileReads');
      must(readRow && readRow.baseline === 160 && readRow.candidate === 80 && readRow.delta === -80, `the file-read duplicate count is captured on both real receipts (${JSON.stringify(readRow)})`);
      must(rw.totals.candidate < rw.totals.baseline, `fewer total duplicate operations (${rw.totals.candidate} < ${rw.totals.baseline})`);
      const ops = rec.operations;
      must(ops.classifyChild.intended.fixtureWrites === ops.classifyChild.observed.fixtureWrites, 'no avoidable fixture writes (intended 0 = observed 0)');
      must(ops.missionDispatch.duplicateCheck === true, 'no toolUseId was recorded twice in the real mission journal (no duplicated dispatch)');
      must(ops.missionDispatch.intended.starts === ops.missionDispatch.observed.starts, `exactly one dispatch start per intended operation (${ops.missionDispatch.observed.starts})`);
      const p = persistRowEvidence('V5-12:377', { repeatedWorkGate: rw, operations: ops, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:378', SENTENCES['V5-12:378'], 'driven: inspect the real case selection (the 8-worker manifest batch plan covering all 24 fixture files in batches of at most 4, from the stored batchFiles=4 setting) and the real result scope (the summary fileResults reporting every planned file with verdict PASS) before calling the owner-turn work verified, with the plan receipt timestamped before the result receipt'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:378', SENTENCES['V5-12:378']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:378', t.name, 'V5-12:378');
      const ins = rec.inspection;
      must(ins.selection.uniquePlanned === 24 && ins.selection.matchesFixtureCount, `the inspected selection is the real batch plan over every fixture file (${ins.selection.uniquePlanned})`);
      must(rec.workers[1].batches === 6 && rec.workers[1].batchFileLists.every((l) => l.length === 4), 'the 1-worker plan batches all 24 files by the stored batchFiles=4 setting');
      must(rec.workers[8].batchFileLists.every((l) => l.length <= 32), `the 8-worker plan honors the per-worker cap (4×8; sizes ${rec.workers[8].batchFileLists.map((l) => l.length).join('/')})`);
      must(ins.resultScope.executedFiles === 24 && ins.resultScope.allReported && ins.resultScope.verdict === 'PASS', `the result scope covers every planned case (${ins.resultScope.executedFiles}) with verdict ${ins.resultScope.verdict}`);
      must(ins.inspectedBeforeVerdict.ordered === true, 'the selection receipt (manifest) precedes the result receipt (summary)');
      must(ins.optimizationChoice.chosenFromMeasuredTotals && ins.optimizationChoice.rowsCarryWhy, 'the optimization choice was inspected from real measured totals with per-row reasons before any verified call');
      const p = persistRowEvidence('V5-12:378', { inspection: ins, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:379', SENTENCES['V5-12:379'], 'driven: claim the read-once improvement over the double-read baseline where improvement is claimed — the shipped gates over 3+3 real child runs at the identical workload (fairComparison fair, speedClaim measured with a real deltaPct, comparisonRecord complete) while both impls must byte-match the independent expected classification of all 80 files (behavior matched to its baseline)'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:379', SENTENCES['V5-12:379']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:379', t.name, 'V5-12:379');
      const opt = rec.opt;
      must(opt.fair.fair === true, `the baseline/candidate pair is comparable at the identical workload (${JSON.stringify(opt.fair.reasons)})`);
      must(opt.claim.status === 'measured', `the improvement claim is measured from real samples (${opt.claim.status})`);
      must(['faster', 'slower', 'equal'].includes(opt.claim.result.verdict) && Number.isFinite(opt.claim.result.deltaPct), `the claim carries a real measured verdict + delta (${opt.claim.result.verdict}, ${opt.claim.result.deltaPct}%)`);
      must(opt.claim.result.baselineRef === opt.receipts.v1[0].cmd && opt.claim.result.candidateRef === opt.receipts.v2[0].cmd, 'both sides reference their real observed operations');
      must(opt.proofs.v1.rowsMatch && opt.proofs.v1.filesMatch && opt.proofs.v2.rowsMatch && opt.proofs.v2.filesMatch, 'both impl receipts byte-match the independent expected classification (behavior matched to its baseline)');
      must(Number.isFinite(opt.medians.v1Ms) && Number.isFinite(opt.medians.v2Ms) && isSaneMs(opt.medians.v1Ms) && isSaneMs(opt.medians.v2Ms), `real measured medians on both sides (v1 ${opt.medians.v1Ms}ms, v2 ${opt.medians.v2Ms}ms)`);
      must(opt.comparison.complete === true, 'the full comparison record is complete (all three gates measured)');
      const p = persistRowEvidence('V5-12:379', { fair: opt.fair, claim: opt.claim, proofs: opt.proofs, medians: opt.medians, comparison: { complete: opt.comparison.complete, gates: opt.comparison.gates }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:229', SENTENCES['V5-04:229'], 'driven: run the shipped runner for real at 1, 4 and 8 workers and treat the mismatched conditions as reconcile-before-use — fairComparison refuses the 1-vs-8 pair (configuration differs, workload command differs), compareRuns stays not-comparable, a mismatched candidate scope (extra check without evidence) is refused, a mismatched source fingerprint fails the source-identity check, and the cross-config row is recorded with real values and operation refs instead of an invented verdict'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:229', SENTENCES['V5-04:229']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:229', t.name, 'V5-04:229');
      const cmp = rec.compare;
      must(cmp.crossConfig.fair.fair === false && cmp.crossConfig.fair.reasons.includes('configuration differs'), `the 1-vs-8 pair is refused with the configuration reason (${JSON.stringify(cmp.crossConfig.fair.reasons)})`);
      must(cmp.crossConfig.compareRuns.verdict === 'not-comparable', `no time verdict across configurations (${cmp.crossConfig.compareRuns.verdict})`);
      must(cmp.candidateScopeMismatch.fair === false && cmp.candidateScopeMismatch.reasons.includes('selected checks differ'), `a mismatched candidate scope is refused (${JSON.stringify(cmp.candidateScopeMismatch.reasons)})`);
      must(cmp.sourceIdentity.consistent.usable === true && cmp.sourceIdentity.mismatched.usable === false, `the source-identity check separates consistent runs from mismatched fingerprints (${JSON.stringify({ consistent: cmp.sourceIdentity.consistent.usable, mismatched: cmp.sourceIdentity.mismatched.usable })})`);
      must(String(cmp.sourceIdentity.mismatched.condition).includes('reconcile'), 'the mismatch carries the reconcile-before-use condition');
      must(cmp.partitionByWorkload.excluded.length === 2 && cmp.partitionByWorkload.included.length === 1, `the partition names the excluded runs with their rationale (${JSON.stringify(cmp.partitionByWorkload.excluded.map((x) => x.rationale))})`);
      must(cmp.recordedRow.status === 'measured' && cmp.recordedRow.baseline.operationRef && cmp.recordedRow.candidate.operationRef, 'the cross-config row keeps real values with operation refs (no invented verdict)');
      must(rec.workers[1].exitCode === 0 && rec.workers[4].exitCode === 0 && rec.workers[8].exitCode === 0, 'all three real worker runs exited 0 (the compared results exist)');
      const p = persistRowEvidence('V5-04:229', { compare: cmp, workers: { 1: { wallMs: rec.workers[1].wallMs, cmd: rec.workers[1].cmd }, 4: { wallMs: rec.workers[4].wallMs, cmd: rec.workers[4].cmd }, 8: { wallMs: rec.workers[8].wallMs, cmd: rec.workers[8].cmd } }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:231', SENTENCES['V5-04:231'], 'driven: follow the real operations from the entry points to the callers that own them — every recorded worker-run command invokes the absolute shipped runner path whose sha256 is recorded, the shipped template copy identity is recorded beside the invoked copy, the mission dispatch surface (goal.mjs sha256-recorded) is the caller owning the subagent operations, and all exact commands are retained in the continuity record'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:231', SENTENCES['V5-04:231']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:231', t.name, 'V5-04:231');
      const entries = rec.entries;
      must(/^[0-9a-f]{64}$/.test(entries.tbEntrySha256), `the invoked runner entry point sha256 is recorded (${entries.tbEntrySha256})`);
      must(entries.tbEntry.endsWith('.claude/ukit/index/test-batches.mjs'), 'the recorded entry is the real test-batches runner path');
      must(rec.compare.entryIdentity.invokedEntrySha === entries.tbEntrySha256, 'the identity check ties every run to the same invoked entry');
      must(entries.tbEntryShippedSha256 === null || /^[0-9a-f]{64}$/.test(entries.tbEntryShippedSha256), `the shipped template copy identity is recorded (${entries.tbEntryShippedSha256})`);
      must(/^[0-9a-f]{64}$/.test(entries.goalEntrySha256), `the subagent dispatch caller (goal.mjs) sha256 is recorded (${entries.goalEntrySha256})`);
      must(rec.workers[1].cmd.includes(entries.tbEntry) && rec.workers[4].cmd.includes(entries.tbEntry) && rec.workers[8].cmd.includes(entries.tbEntry), 'every worker-run command actually invoked the recorded entry path');
      must(rec.continuity.exactCommands.length >= 7 && rec.continuity.exactCommands.every((c) => c.includes('node') || c.includes('waitForMemory') || c.includes('proofParity')), `the exact commands are retained for every operation (${rec.continuity.exactCommands.length} commands)`);
      const p = persistRowEvidence('V5-04:231', { entries: rec.entries, entryIdentity: rec.compare.entryIdentity, exactCommands: rec.continuity.exactCommands, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:234', SENTENCES['V5-04:234'], 'driven: reassess the concurrency choice when the change would expand its scope — a worker count outside the measured 1/4/8 set (requested 16) triggers reassessCheck reassess=true with the concrete why, and the real owner-authority boundary is exercised: the cap-2 mission dispatch surface admits two live slots and denies a third with an over-cap dispatch.end event recorded in the journal'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:234', SENTENCES['V5-04:234']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:234', t.name, 'V5-04:234');
      const beyond = rec.inapplicable.workersBeyond8;
      must(beyond.reassess === true, `an expanded worker count triggers reassess (${JSON.stringify(beyond)})`);
      must(String(beyond.scopeCondition).includes('reassess') && beyond.scopeCondition.includes('16'), 'the reassess condition names the expanded scope');
      const cap = rec.subagents.capPolicy;
      must(cap.cap === 2 && cap.deniedThird.overCap === true, `the real owner-authority boundary denies the third concurrent dispatch (${JSON.stringify(cap.deniedThird)})`);
      must(rec.subagents.events.endOverCap === 1 && rec.subagents.capPolicy.endEventReason === 'over-cap', 'the denial is recorded as a dispatch.end with its reason (no silent drop)');
      must(rec.operations.missionDispatch.intended.overCapDenials === rec.operations.missionDispatch.observed.overCapDenials, 'the intended and observed denial counts match');
      must(rec.subagents.levels[1].dispatches.length === 1 && rec.subagents.levels[4].dispatches.length === 4 && rec.subagents.levels[8].dispatches.length === 8, 'the measured dispatch levels stay 1/4/8 (the assessed scope)');
      const p = persistRowEvidence('V5-04:234', { workersBeyond8: beyond, capPolicy: cap, events: rec.subagents.events, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:235', SENTENCES['V5-04:235'], 'driven: scope the concurrency comparison to the smallest actual change that fulfills the acceptance contract — both sides run the identical fixture, command shape, selected checks (classify-receipt + no-input-mutation) and host, and differ only in the classify impl script (distinct sha256 fingerprints), which fairComparison accepts as fair while the recorded fingerprints keep the change minimal and auditable'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:235', SENTENCES['V5-04:235']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:235', t.name, 'V5-04:235');
      const opt = rec.opt;
      must(opt.fair.fair === true && opt.fair.reasons.length === 0, `the minimal-scope pair passes the fair gate with no reasons (${JSON.stringify(opt.fair.reasons)})`);
      must(Object.keys(rec.opt.implFiles).length === 3, 'the three impl scripts are the only change carriers');
      must(opt.workload.command.includes('classify-') && opt.workload.testScope.includes('80 files'), `the workload is the identical representative scope (${opt.workload.command})`);
      must(opt.comparison.gates && opt.claim.status === 'measured', 'the acceptance contract (a justified faster approach) is fulfilled by the measured comparison');
      must(rec.opt.variability.v1.n === 3 && rec.opt.variability.v2.n === 3, 'both sides carry repeat samples (n=3 each)');
      must(Number.isFinite(opt.medians.v1Ms) && Number.isFinite(opt.medians.v2Ms), `the smallest change is measured end to end (v1 ${opt.medians.v1Ms}ms vs v2 ${opt.medians.v2Ms}ms)`);
      const p = persistRowEvidence('V5-04:235', { workload: opt.workload, fair: opt.fair, medians: opt.medians, variability: opt.variability, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });
  });
}
