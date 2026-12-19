// @test-size medium — honest resource profile: real subprocess drives of BOTH release entry points
// (the delivery-scope generator; scripts/release/publish-guard.mjs with candidate-bound evidence
// fixtures over temp dirs) + in-process reads of the recorded release artifacts.
//
// b35 lane 2, families 469 + 470 (pool-plan §Lane 2):
//   469 ×2  V5-01:469, V5-16:469 — "Reuse existing valid authority while the exact action and its
//           recorded scope still match." (textSha 6acfeef28e331b88)
//   470 ×2  V5-01:470, V5-16:470 — "Finish independently authorized preparation and verification
//           while genuinely missing approval is pending." (textSha 14ea518f70e14d8a)
//
// 469 clause coverage per row:
//   Reuse existing valid authority  — the standing authority is RECORDED and candidate-bound:
//                                     the independent APPROVED review receipt and the verification
//                                     PASS, both on the exact published candidate;
//   the exact action                — the publish decision records the exact action (npm publish,
//                                     dryRun false, channel latest, tag v5.2.78);
//   its recorded scope still match  — the real generator REUSES that exact authority identity
//                                     (every record entry binds the same version + candidate, and a
//                                     second reuse run is deterministic), and a scope that does not
//                                     match is REFUSED by the real subprocess (exit 2).
//
// 470 clause coverage per row (CONDITIONAL — pool-plan risk note 1, asserted honestly):
//   Finish independently authorized preparation and verification — the recorded gate ordering
//                                     proves preparation (verification finishedAt) and the
//                                     independent review (reviewedAt, distinct reviewer/executor
//                                     models, zero required findings) were FINISHED before the
//                                     publish decision landed;
//   while genuinely missing approval is pending — the approval teeth are real, driven through the
//                                     REAL publish-guard subprocess: a receipt whose verdict is
//                                     REVIEW_PENDING (candidate-bound fixture) is REFUSED with
//                                     "final delta verdict must be exactly APPROVED" — a pending
//                                     approval never gates a publish. The "genuinely missing"
//                                     qualifier is asserted from the recorded ordering, not from a
//                                     live pending-approval event; the auditor may keep these rows
//                                     partial.
// Cases: 5 (1 shared authority-chain case + 4 per-row cases).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { releaseSteps as repoSteps } from '../../../scripts/release/release-steps.mjs';
import {
  PUBLISHED_CANDIDATE, PUBLISHED_VERSION, ROOT, SENTENCES,
  expectSentenceIdentity, generatorRecord, makeTmpTracker, publishDecision, reviewReceipt, runGenerator,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const GUARD = path.join(ROOT, 'scripts/release/publish-guard.mjs');

// A result.json fixture the guard accepts structurally (b34 p-finalcheck-harness pattern): result
// 'passed', exit 0, the official step list bound to the CURRENT candidate fingerprint at drive time.
const resultFixture = (fp, version) => ({
  result: 'passed',
  exitCode: 0,
  candidate: fp,
  version,
  startedAt: new Date(Date.now() - 60_000).toISOString(),
  finishedAt: new Date().toISOString(),
  phases: repoSteps.map((s) => ({
    label: s.label,
    nativeExitCode: 0,
    terminationReason: 'native-exit',
    signal: null,
    candidateBefore: fp,
    candidateAfter: fp,
  })),
});

describe('b35 lane 2, families 469 + 470 — reuse of valid authority, and preparation/verification finished while approval was pending', () => {
  it('469/470 recorded authority chain: the APPROVED receipt and the verification PASS bind the exact published candidate and precede the publish decision', () => {
    const decision = publishDecision();
    const receipt = reviewReceipt();
    expect(receipt.schema, 'the standing review authority is a review receipt').toBe('ukit-release-review-receipt/1');
    expect(receipt.verdict, 'the standing review authority is APPROVED').toBe('APPROVED');
    expect(receipt.candidate, 'the review authority binds the exact published candidate').toBe(PUBLISHED_CANDIDATE);
    expect(decision.verified.result, 'the standing verification authority is a PASS').toBe('passed');
    expect(decision.verified.candidate, 'the verification authority binds the exact published candidate').toBe(PUBLISHED_CANDIDATE);
    // independent review: reviewer and executor are distinct models, zero required findings
    expect(receipt.reviewer.model).not.toBe(receipt.reviewer.executorModel);
    expect(receipt.findings.required, 'zero unresolved required findings').toEqual([]);
    // gate order on the recorded timestamps: verify → review → decision
    expect(Date.parse(decision.verified.finishedAt)).toBeLessThan(Date.parse(receipt.reviewedAt));
    expect(Date.parse(receipt.reviewedAt)).toBeLessThan(Date.parse(decision.decidedAt));
  });

  const drive469 = (ws) => {
    expectSentenceIdentity(ws, '469');
    expect(expect.getState().currentTestName, `${ws}:469 the it() title carries the exact master sentence`).toContain(SENTENCES['469']);
    const decision = publishDecision();
    // (a) the exact action is recorded: a real npm publish of the published version to latest.
    expect(decision.effect, `${ws}:469 the exact action is recorded`).toBe('npm publish');
    expect(decision.dryRun, `${ws}:469 the action was really executed`).toBe(false);
    expect(decision.channel, `${ws}:469 the recorded scope names the channel`).toBe('latest');
    expect(decision.version, `${ws}:469 the recorded scope names the published version`).toBe(PUBLISHED_VERSION);
    expect(decision.source.tags, `${ws}:469 the recorded scope names the release tag`).toContain(`v${PUBLISHED_VERSION}`);
    // (b) existing valid authority is REUSED: the real generator subprocess re-binds the exact
    //     same authority identity (version + candidate) in every entry of its record.
    const record = generatorRecord(tmp);
    expect(record.version, `${ws}:469 the reused authority carries the same version`).toBe(decision.version);
    expect(record.candidate, `${ws}:469 the reused authority carries the same candidate fingerprint`).toBe(decision.candidate);
    for (const e of record.slices) {
      expect(e.version, `${ws}:469 every entry reuses the recorded version scope`).toBe(decision.version);
      expect(e.candidate, `${ws}:469 every entry reuses the recorded candidate scope`).toBe(decision.candidate);
    }
    // (c) the scope STILL matches: a second reuse run against the same authority is deterministic —
    //     identical scope (byte-identical record modulo the determination timestamp).
    const again = generatorRecord(tmp);
    const strip = (r) => JSON.stringify({ ...r, determinedAt: '<ts>' });
    expect(strip(again), `${ws}:469 the reuse is deterministic — the recorded scope still matches`).toBe(strip(record));
    // (d) a scope that does NOT match is refused by the real subprocess — reuse never silently
    //     records a foreign scope (exit 2, loud REFUSED).
    const foreign = runGenerator(['--version', 'not-a-published-version', '--candidate', PUBLISHED_CANDIDATE]);
    expect(foreign.status, `${ws}:469 a foreign version scope refuses with exit 2`).toBe(2);
    expect(foreign.stderr, `${ws}:469 the refusal is loud`).toContain('REFUSED');
    // (e) the per-slice artifact: this workstream's entry is present and candidate-bound.
    const entry = record.slices.find((e) => e.workstream === ws);
    expect(entry, `${ws}:469 the record carries this workstream's slice entry`).toBeTruthy();
    expect(entry.candidate, `${ws}:469 the slice entry binds the reused authority`).toBe(PUBLISHED_CANDIDATE);
  };

  const drive470 = (ws) => {
    expectSentenceIdentity(ws, '470');
    expect(expect.getState().currentTestName, `${ws}:470 the it() title carries the exact master sentence`).toContain(SENTENCES['470']);
    const decision = publishDecision();
    const receipt = reviewReceipt();
    // (a) preparation and verification were independently FINISHED first: the recorded gate
    //     ordering is verify (04:16) → review (04:20) → publish decision (04:24).
    const finishedAt = Date.parse(decision.verified.finishedAt);
    const reviewedAt = Date.parse(receipt.reviewedAt);
    const decidedAt = Date.parse(decision.decidedAt);
    expect(finishedAt, `${ws}:470 the preparation/verification finished before the review`).toBeLessThan(reviewedAt);
    expect(reviewedAt, `${ws}:470 the independent review finished before the publish decision`).toBeLessThan(decidedAt);
    expect(decision.verified.result, `${ws}:470 the finished preparation/verification is a PASS`).toBe('passed');
    expect(decision.verified.exitCode, `${ws}:470 the finished verification exited 0`).toBe(0);
    // (b) independently authorized: a distinct reviewer model, zero required findings.
    expect(receipt.reviewer.model, `${ws}:470 the review is independent of the executor`).not.toBe(receipt.reviewer.executorModel);
    expect(receipt.findings.required, `${ws}:470 the review leaves zero required findings`).toEqual([]);
    // (c) while genuinely missing approval is pending: the approval teeth are REAL — the shipped
    //     publish-guard subprocess REFUSES a candidate-bound receipt whose verdict is
    //     REVIEW_PENDING ("final delta verdict must be exactly APPROVED"), so a pending approval
    //     never gates the publish.
    const fp = candidateFingerprint(ROOT);
    const dir = tmp('ukit-b35-l2-470-');
    const resultPath = path.join(dir, 'result.json');
    const receiptPath = path.join(dir, 'receipt-pending.json');
    // The fixture binds the guard's version gate to the CURRENT package.json (the recorded
    // PUBLISHED_VERSION stays the history binding above; after the 5.2.79 bump the guard's
    // candidate-identity check would refuse on version mismatch before the approval teeth —
    // dynamic binding keeps the refusal landing on the exactly-APPROVED gate this row asserts).
    const guardVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    fs.writeFileSync(resultPath, JSON.stringify(resultFixture(fp, guardVersion)));
    fs.writeFileSync(receiptPath, JSON.stringify({
      schema: 'ukit-release-review-receipt/1',
      version: guardVersion,
      candidate: fp,
      verdict: 'REVIEW_PENDING',
      reviewer: { model: 'reviewer-x', executorModel: 'executor-y' },
      reviewedAt: new Date().toISOString(),
      findings: { required: [] },
      evidence: { transcript: path.join(dir, 'transcript.txt'), transcriptSha256: '0'.repeat(64) },
    }));
    const guard = spawnSync('node', [GUARD, '--verify-result', resultPath, '--review-receipt', receiptPath], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 });
    expect(guard.status, `${ws}:470 the publish guard refuses a pending-approval receipt`).not.toBe(0);
    expect(String(guard.stderr), `${ws}:470 the refusal names the exactly-APPROVED gate`).toContain('final delta verdict must be exactly APPROVED');
    expect(String(guard.stderr), `${ws}:470 the refusal is a loud REFUSED`).toContain('REFUSED');
    // (d) the delivery-scope record keeps the same gate: publishGate.required = true.
    const record = generatorRecord(tmp);
    expect(record.publishGate.required, `${ws}:470 the delivery-scope record keeps the publish gate required`).toBe(true);
    const entry = record.slices.find((e) => e.workstream === ws);
    expect(entry, `${ws}:470 the record carries this workstream's slice entry`).toBeTruthy();
    expect(entry.candidate, `${ws}:470 the slice entry binds the published candidate`).toBe(PUBLISHED_CANDIDATE);
  };

  it('[V5-01:469] "Reuse existing valid authority while the exact action and its recorded scope still match." — driven through the real delivery-scope generator reusing the recorded 5.2.78 publish authority', () => drive469('V5-01'), 60_000);
  it('[V5-16:469] "Reuse existing valid authority while the exact action and its recorded scope still match." — driven through the real delivery-scope generator reusing the recorded 5.2.78 publish authority', () => drive469('V5-16'), 60_000);
  it('[V5-01:470] "Finish independently authorized preparation and verification while genuinely missing approval is pending." — recorded gate ordering + the real publish-guard approval teeth (CONDITIONAL, pool-plan risk note 1)', () => drive470('V5-01'), 180_000);
  it('[V5-16:470] "Finish independently authorized preparation and verification while genuinely missing approval is pending." — recorded gate ordering + the real publish-guard approval teeth (CONDITIONAL, pool-plan risk note 1)', () => drive470('V5-16'), 180_000);
});
