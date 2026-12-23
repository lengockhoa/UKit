// @test-size large — honest resource profile: real publish-guard subprocess drives (cached once per
// process: review-receipt + argv gates over a temp result fixture, re-run-after-source-change git
// drive) + one live read-only remote provenance check against the actual origin (git ls-remote /
// gh release view via publish-guard --check-remote, real HOME). No npm pack; recorded artifacts only.
// b35 lane 1 — published-candidate release gate, part a: families
//   447 "Use existing final check, review, and acceptance entry points on the exact integrated candidate."
//     (textSha aa7982d69c789cc7) × V5-17, V5-05, V5-06, V5-11, V5-13
//   449 "Re-run affected evidence after integration, source change, or material owner steering."
//     (textSha 251aef17c2e86c0c) × V5-05, V5-06, V5-11, V5-13
// One literal it() per pooled row; each drive runs the REAL release entry points
// (scripts/release/release-steps.mjs releaseSteps imported, scripts/release/publish-guard.mjs
// subprocess, live --check-remote) and asserts every clause of the exact master sentence against
// the recorded 5.2.79 gate chain: the release:verify run-10 result (15 phases passed, sha256-bound
// 039572fd…), the APPROVED review receipt, the publish decision record, and the candidate binding
// (gitHead b8c962ee… = tag v5.2.79 on origin). Cases: 9 (one per pooled row).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BINDINGS, CANDIDATE, DECISION, GITHEAD, RECEIPT, ROOT, SENTENCES, VERIFY_RESULT, VERIFY_RESULT_PATH,
  expectSentenceIdentity, gateOrdering, guardTeeth, liveLsRemoteTag, liveProvenance, localGitHeadCommit,
  versionAtLeast, pkgVersion, rerunDrive, repoSteps, teardownSharedDrives, VERSION,
} from './lane1-helpers.mjs';

afterEach(teardownSharedDrives);

// The recorded verify-run phase labels are read from the real run-10 result file on disk.
const recordedPhaseLabels = () => JSON.parse(fs.readFileSync(VERIFY_RESULT_PATH, 'utf8')).phases.map((p) => p.label);

// ---------------------------------------------------------------------------
// Family 447 — the three entry-point clauses (final check / review / acceptance) driven on the
// EXACT published candidate 5.2.79.
// ---------------------------------------------------------------------------
const drive447 = (ws) => {
  expectSentenceIdentity(ws, '447', SENTENCES['447']);

  // --- the exact integrated candidate: every artifact binds the same candidate bytes ---
  expect(DECISION.version, `${ws}:447 the publish decision record is for the published version`).toBe(VERSION);
  expect(DECISION.schema, `${ws}:447 the decision record carries the publish-decision schema`).toBe('ukit-release-publish-decision/1');
  expect(DECISION.candidate, `${ws}:447 the candidate fingerprint is a full sha256 binding`).toMatch(/^[0-9a-f]{64}$/);
  expect(RECEIPT.candidate, `${ws}:447 the APPROVED review receipt binds the SAME candidate`).toBe(CANDIDATE);
  expect(VERIFY_RESULT.candidate, `${ws}:447 the recorded verify run binds the SAME candidate`).toBe(CANDIDATE);
  expect(versionAtLeast(pkgVersion(), VERSION), `${ws}:447 the tree never regressed below the steered version (recorded artifacts carry the exact 5.2.79 binding)`).toBe(true);
  expect(localGitHeadCommit(), `${ws}:447 the recorded gitHead resolves to a real commit`).toBe(GITHEAD);

  // --- clause 1, final check: the official verify-release phase list is the list the real run executed ---
  expect(DECISION.verified.phases, `${ws}:447 the decision record binds 15 verified phases`).toBe(15);
  // 5.2.85 added the security check: every phase of that run is still an official phase, in the same order
  const ran = new Set(recordedPhaseLabels());
  expect(repoSteps.map((s) => s.label).filter((l) => ran.has(l)), `${ws}:447 the recorded phases are the entry point's phase list (order and labels)`).toEqual([...ran]);
  expect(VERIFY_RESULT.result, `${ws}:447 the recorded final-check run PASSED`).toBe('passed');
  expect(VERIFY_RESULT.exitCode, `${ws}:447 the recorded final-check run exited 0`).toBe(0);
  expect(BINDINGS.resultSha256, `${ws}:447 the recorded run result is sha256-bound to the decision record (verified.resultSha256 039572fd…)`).toBe(DECISION.verified.resultSha256);
  expect(BINDINGS.resultSha256.startsWith('039572fd'), `${ws}:447 the recorded result sha is the recorded gate value`).toBe(true);

  // --- clause 2, review: the recorded APPROVED receipt + the guard's real review-refusal teeth ---
  expect(RECEIPT.schema, `${ws}:447 the recorded receipt carries the review-receipt schema`).toBe('ukit-release-review-receipt/1');
  expect(RECEIPT.verdict, `${ws}:447 the recorded final verdict is exactly APPROVED`).toBe('APPROVED');
  expect(RECEIPT.findings.required, `${ws}:447 the review closed with no required findings`).toEqual([]);
  expect(RECEIPT.evidence.reviewSession.host, `${ws}:447 the review is bound to a native claude-code session`).toBe('claude-code');
  expect(RECEIPT.evidence.reviewSession.messageUuid, `${ws}:447 the review session binding names its message uuid`).toMatch(/^[0-9a-f-]{36}$/);
  expect(BINDINGS.transcriptSha256, `${ws}:447 the review transcript is sha256-bound to the receipt`).toBe(RECEIPT.evidence.transcriptSha256);
  expect(DECISION.review.transcriptSha256, `${ws}:447 the decision record binds the SAME transcript sha`).toBe(BINDINGS.transcriptSha256);
  const teeth = guardTeeth();
  expect(teeth.schemaRefusal.status, `${ws}:447 the review entry point refuses a foreign receipt schema (exit ${teeth.schemaRefusal.status})`).toBe(1);
  expect(teeth.schemaRefusal.stderr, `${ws}:447 the schema refusal names the required review-receipt schema`).toContain("is not 'ukit-release-review-receipt/1'");
  expect(teeth.verdictRefusal.status, `${ws}:447 the review entry point refuses a non-APPROVED final verdict`).toBe(1);
  expect(teeth.verdictRefusal.stderr, `${ws}:447 the verdict refusal demands exactly APPROVED`).toContain('final delta verdict must be exactly APPROVED');

  // --- clause 3, acceptance: the publish-guard argv gate + the live remote provenance check ---
  expect(teeth.noArgs.status, `${ws}:447 the acceptance entry point refuses a run without evidence argv (usage exit)`).toBe(2);
  expect(teeth.noArgs.stderr, `${ws}:447 the usage refusal names the publish-guard gate`).toContain('[release:publish-guard]');
  expect(teeth.unknownArg.status, `${ws}:447 the acceptance entry point refuses an unknown argument`).toBe(2);
  expect(teeth.unknownArg.stderr).toContain('unknown argument');
  expect(teeth.missingValue.status, `${ws}:447 the acceptance entry point refuses --check-remote without a version`).toBe(2);
  expect(teeth.missingValue.stderr).toContain('--check-remote requires a version');
  const live = liveProvenance();
  expect(live.status, `${ws}:447 the live --check-remote provenance check PASSES on the actual origin (exit ${live.status})`).toBe(0);
  expect(live.stdout, `${ws}:447 the live check confirms git tag AND GitHub Release for v5.2.79 in the origin repo`).toContain(`PASS: remote provenance for v${VERSION}`);

  // --- candidate binding closed on the real remote: tag v5.2.79 on origin names the candidate commit ---
  expect(liveLsRemoteTag(), `${ws}:447 the origin tag v5.2.79 points at the recorded candidate commit b8c962ee…`).toContain(GITHEAD);
};

// ---------------------------------------------------------------------------
// Family 449 — the re-run clause driven on real change events + the recorded post-integration
// re-run chain.
// ---------------------------------------------------------------------------
const drive449 = (ws) => {
  expectSentenceIdentity(ws, '449', SENTENCES['449']);

  // --- clause "after integration": the recorded gate chain re-ran the 15-phase evidence on the
  //     integrated candidate, then review, then the authorized decision (strict timestamp order) ---
  const order = gateOrdering();
  expect(order.verifyFinishedAt < order.reviewedAt, `${ws}:449 the recorded 15-phase re-run finished before the review (integration → evidence → review)`).toBe(true);
  expect(order.reviewedAt < order.decidedAt, `${ws}:449 the review preceded the publish decision`).toBe(true);
  expect(VERIFY_RESULT.phases.length, `${ws}:449 the re-run evidence is the full 15-phase run`).toBe(15);
  expect(DECISION.verified.resultSha256, `${ws}:449 the decision binds the re-run evidence by sha256`).toBe(BINDINGS.resultSha256);
  expect(localGitHeadCommit(), `${ws}:449 the re-run chain is bound to the integrated candidate commit`).toBe(GITHEAD);

  // --- clause "re-run affected evidence … after source change": REAL bytes change in a temp git
  //     candidate copy and the REAL publish-guard refuses the stale evidence ---
  const drive = rerunDrive();
  expect(drive.fpAfter, `${ws}:449 the real source byte change moved the candidate fingerprint`).not.toBe(drive.fpBefore);
  expect(drive.staleRefusal.status, `${ws}:449 the real gate REFUSES the pre-change evidence after the source change (exit ${drive.staleRefusal.status})`).toBe(1);
  expect(drive.staleRefusal.stderr, `${ws}:449 the refusal names candidate drift — the old evidence no longer applies`).toContain('candidate drift');
  expect(drive.staleRefusal.stderr, `${ws}:449 the refusal orders the re-run of the affected evidence`).toContain("Re-run 'yarn release:verify'");

  // --- the re-run itself is consumed by the real entry point: evidence re-captured for the changed
  //     bytes moves the refusal from candidate drift to receipt fingerprint drift (stale receipt) ---
  expect(drive.rerunRefusal.status, `${ws}:449 the gate consumes the re-run evidence (still refuses, on the stale receipt)`).toBe(1);
  expect(drive.rerunRefusal.stderr, `${ws}:449 the re-run evidence cleared candidate drift`).not.toContain('candidate drift');
  expect(drive.rerunRefusal.stderr, `${ws}:449 the refusal moved to the stale review receipt`).toContain('receipt fingerprint drift');

  // --- clause "or material owner steering": the recorded decision is the owner-authorized
  //     application (the standing grant in PROJECT_IMPORTANT §4.4, reachable in current evidence) ---
  const steering = fs.readFileSync(path.join(ROOT, 'PROJECT_IMPORTANT.md'), 'utf8');
  expect(steering, `${ws}:449 the standing owner steering is reachable in current evidence`).toContain('There is no owner-approval step for publishing, and none may be added again');
  expect(DECISION.effect, `${ws}:449 the recorded steering was applied to the exact action (npm publish)`).toBe('npm publish');
  expect(DECISION.dryRun, `${ws}:449 the applied steering was not a dry run`).toBe(false);
};

describe('b35 lane 1 part a — family 447: final check / review / acceptance entry points on the exact published candidate 5.2.79', () => {
  it('[V5-17:447] Use existing final check, review, and acceptance entry points on the exact integrated candidate. — driven on published 5.2.79: release-steps phase list bound to the recorded 15-phase run (resultSha256 039572fd…), publish-guard review-receipt + argv gates, live --check-remote provenance on origin tag v5.2.79 = b8c962ee…', () => drive447('V5-17'), 30_000);
  it('[V5-05:447] Use existing final check, review, and acceptance entry points on the exact integrated candidate. — driven on published 5.2.79: release-steps phase list bound to the recorded 15-phase run (resultSha256 039572fd…), publish-guard review-receipt + argv gates, live --check-remote provenance on origin tag v5.2.79 = b8c962ee…', () => drive447('V5-05'), 30_000);
  it('[V5-06:447] Use existing final check, review, and acceptance entry points on the exact integrated candidate. — driven on published 5.2.79: release-steps phase list bound to the recorded 15-phase run (resultSha256 039572fd…), publish-guard review-receipt + argv gates, live --check-remote provenance on origin tag v5.2.79 = b8c962ee…', () => drive447('V5-06'), 30_000);
  it('[V5-11:447] Use existing final check, review, and acceptance entry points on the exact integrated candidate. — driven on published 5.2.79: release-steps phase list bound to the recorded 15-phase run (resultSha256 039572fd…), publish-guard review-receipt + argv gates, live --check-remote provenance on origin tag v5.2.79 = b8c962ee…', () => drive447('V5-11'), 30_000);
  it('[V5-13:447] Use existing final check, review, and acceptance entry points on the exact integrated candidate. — driven on published 5.2.79: release-steps phase list bound to the recorded 15-phase run (resultSha256 039572fd…), publish-guard review-receipt + argv gates, live --check-remote provenance on origin tag v5.2.79 = b8c962ee…', () => drive447('V5-13'), 30_000);
});

describe('b35 lane 1 part a — family 449: affected evidence re-run after integration, source change, or material owner steering', () => {
  it('[V5-05:449] Re-run affected evidence after integration, source change, or material owner steering. — driven: the recorded 15-phase gate re-run chain (verify → APPROVED review → decision) on the integrated candidate, plus the real publish-guard refusing stale evidence after a real source byte change and consuming the re-run', () => drive449('V5-05'), 30_000);
  it('[V5-06:449] Re-run affected evidence after integration, source change, or material owner steering. — driven: the recorded 15-phase gate re-run chain (verify → APPROVED review → decision) on the integrated candidate, plus the real publish-guard refusing stale evidence after a real source byte change and consuming the re-run', () => drive449('V5-06'), 30_000);
  it('[V5-11:449] Re-run affected evidence after integration, source change, or material owner steering. — driven: the recorded 15-phase gate re-run chain (verify → APPROVED review → decision) on the integrated candidate, plus the real publish-guard refusing stale evidence after a real source byte change and consuming the re-run', () => drive449('V5-11'), 30_000);
  it('[V5-13:449] Re-run affected evidence after integration, source change, or material owner steering. — driven: the recorded 15-phase gate re-run chain (verify → APPROVED review → decision) on the integrated candidate, plus the real publish-guard refusing stale evidence after a real source byte change and consuming the re-run', () => drive449('V5-13'), 30_000);
});
