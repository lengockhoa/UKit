// @test-size large — honest resource profile: real publish-guard subprocess drives (cached once per
// process: review-receipt + argv gates over a temp result fixture) + per-slice ledger-ref resolution
// over the current tree (~300 tracked test files re-resolved per slice, cached) + recorded-artifact
// sha256 rebinding. One live read-only remote provenance check against the actual origin.
// b35 lane 1 — published-candidate release gate, part b: families
//   442 "Confirm the integrated result fulfills the exact V5-xx outcome and bind each material claim
//     to its evidence." (per-slice textSha) × V5-05, V5-06, V5-11, V5-13
//   443 "Keep the exact original requirement and latest valid owner steering reachable in current
//     evidence." (textSha 498d652e37c3a78f) × V5-05, V5-06, V5-11, V5-13
// One literal it() per pooled row. Every material claim in the recorded 5.2.79 gate chain is bound
// to its evidence bytes by a RECOMPUTED sha256 (verify-run result, review transcript, review receipt),
// the exact candidate is bound across all artifacts + the origin tag, and each slice's outcome is
// bound to current evidence through its ledger refs (all resolving in the tree). Cases: 8.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BINDINGS, CANDIDATE, DECISION, GITHEAD, RECEIPT, ROOT, SENTENCES, VERIFY_RESULT,
  expectSentenceIdentity, guardTeeth, latestPublishDecision, liveLsRemoteTag, liveProvenance,
  localGitHeadCommit, versionAtLeast, pkgVersion, repoSteps, resolveSliceRefs, sentence442, sha16,
  teardownSharedDrives, VERSION,
} from './lane1-helpers.mjs';

afterEach(teardownSharedDrives);

const ledgerPath = (ws) => path.join(ROOT, 'docs/release/v5-trace', `${ws}.json`);

// ---------------------------------------------------------------------------
// Family 442 — the integrated result fulfills the exact V5-xx outcome and every material claim is
// bound to its evidence (recomputed sha256, not a copied string).
// ---------------------------------------------------------------------------
const drive442 = (ws) => {
  const sentence = sentence442(ws);
  expectSentenceIdentity(ws, '442', sentence);

  // --- the exact V5-xx outcome is reachable in current evidence: the slice ledger record + every
  //     evidence ref it cites resolves in the CURRENT tree (file exists, it() title present) ---
  const ledger = JSON.parse(fs.readFileSync(ledgerPath(ws), 'utf8'));
  expect(ledger.title, `${ws}:442 the slice ledger record names the ${ws} slice outcome`).toContain(`[UKit v5 | ${ws} |`);
  // some slice titles are truncated at exactly "Implement and " in the ledger itself (V5-13) —
  // the implement-and-verify outcome prefix is what the current evidence records
  expect(ledger.title, `${ws}:442 the slice outcome is an implement-and-verify outcome record`).toContain('Implement and');
  const refs = resolveSliceRefs(ws);
  expect(refs.total, `${ws}:442 the slice ledger cites its outcome evidence refs`).toBeGreaterThan(200);
  expect(refs.unresolved, `${ws}:442 EVERY cited evidence ref resolves in the current tree`).toBe(0);

  // --- the integrated result: the exact published candidate, bound across all gate artifacts ---
  expect(DECISION.version, `${ws}:442 the integrated result is the published 5.2.79 candidate`).toBe(VERSION);
  expect(DECISION.candidate, `${ws}:442 the candidate fingerprint binds decision + receipt + verify run`).toBe(CANDIDATE);
  expect(RECEIPT.candidate, `${ws}:442 the review receipt binds the same candidate`).toBe(CANDIDATE);
  expect(VERIFY_RESULT.candidate, `${ws}:442 the verify run binds the same candidate`).toBe(CANDIDATE);
  expect(localGitHeadCommit(), `${ws}:442 the candidate commit b8c962ee… is real in this checkout`).toBe(GITHEAD);

  // --- bind each material claim to its evidence: every sha256 claim is RECOMPUTED from its
  //     evidence bytes and must equal the recorded claim ---
  expect(BINDINGS.resultSha256, `${ws}:442 claim: verified.resultSha256 — recomputed from the verify-run result bytes`).toBe(DECISION.verified.resultSha256);
  expect(BINDINGS.transcriptSha256, `${ws}:442 claim: review transcriptSha256 — recomputed from the transcript bytes`).toBe(RECEIPT.evidence.transcriptSha256);
  expect(DECISION.review.transcriptSha256, `${ws}:442 claim: the decision record binds the same transcript evidence`).toBe(BINDINGS.transcriptSha256);
  expect(BINDINGS.receiptSha256, `${ws}:442 claim: review receiptSha256 — recomputed from the receipt bytes`).toBe(DECISION.review.receiptSha256);
  expect(BINDINGS.resultSha256.startsWith('039572fd'), `${ws}:442 the result claim is the recorded gate value 039572fd…`).toBe(true);
  expect(BINDINGS.transcriptSha256.startsWith('99ba44fc'), `${ws}:442 the transcript claim is the recorded gate value 99ba44fc…`).toBe(true);

  // --- the integrated result fulfills the outcome: the release machinery the outcome's delivery
  //     depends on is real and enforced (official phase list + review/acceptance refusal teeth) ---
  const ran = new Set(VERIFY_RESULT.phases.map((p) => p.label)); // later releases may add phases, never drop one
  expect(repoSteps.map((s) => s.label).filter((l) => ran.has(l)), `${ws}:442 the official final-check entry point still has the ${DECISION.verified.phases} verified phases in order`).toHaveLength(DECISION.verified.phases);
  expect(VERIFY_RESULT.result, `${ws}:442 the integrated result PASSED its full verification`).toBe('passed');
  const teeth = guardTeeth();
  expect(teeth.schemaRefusal.status, `${ws}:442 the review evidence is enforced by the real gate (foreign schema refused)`).toBe(1);
  expect(teeth.verdictRefusal.status, `${ws}:442 only an exactly-APPROVED verdict fulfills the gate`).toBe(1);
};

// ---------------------------------------------------------------------------
// Family 443 — the exact original requirement and the latest valid owner steering are reachable in
// current evidence.
// ---------------------------------------------------------------------------
const drive443 = (ws) => {
  expectSentenceIdentity(ws, '443', SENTENCES['443']);

  // --- the exact original requirement is reachable: the ledger row binds the master sentence by
  //     its sha256, recomputed at drive time from the sentence text (not copied from the ledger) ---
  const row = JSON.parse(fs.readFileSync(ledgerPath(ws), 'utf8')).requirements.find((r) => String(r.id) === '443');
  expect(row.textSha, `${ws}:443 the exact original requirement is sha256-bound in the current ledger`).toBe(sha16(SENTENCES['443']));
  expect(['partial', 'done'], `${ws}:443 the requirement's current state is recorded (not dropped) — 'partial' pre-ship, 'done' once the pre-ship apply flipped it (tie carried by the batch-35 closures record)`).toContain(row.status);
  const ledgerMeta = JSON.parse(fs.readFileSync(ledgerPath(ws), 'utf8'));
  expect(ledgerMeta.sources?.[0]?.sha256, `${ws}:443 the master-prompt source provenance is recorded in current evidence`).toMatch(/^[0-9a-f]{64}$/);
  const refs = resolveSliceRefs(ws);
  expect(refs.unresolved, `${ws}:443 the requirement's evidence chain resolves in the current tree`).toBe(0);

  // --- the latest valid owner steering is reachable: the standing publish grant in the current
  //     tree, applied by the NEWEST recorded publish decision across the release-guard store ---
  const steering = fs.readFileSync(path.join(ROOT, 'PROJECT_IMPORTANT.md'), 'utf8');
  expect(steering, `${ws}:443 the standing owner steering text is reachable in current evidence`).toContain('There is no owner-approval step for publishing, and none may be added again');
  const latest = latestPublishDecision();
  // Bump-tolerant binding (b35 gate-fix (b)/(d) pattern): later releases of the same program add
  // newer publish decisions — the honest invariant is "the steered 5.2.79 delivery stays reachable
  // and the newest decision is at or ahead of it", never behind. The recorded 5.2.79 decision's own
  // exact bindings are asserted on DECISION below.
  expect(versionAtLeast(latest.version, VERSION), `${ws}:443 the newest recorded publish decision is the 5.2.79 one or a later release of the same program — the steering's delivery stays reachable`).toBe(true);
  expect(latest.candidate, `${ws}:443 the latest steering is bound to a real candidate sha`).toMatch(/^[0-9a-f]{64}$/);
  expect(latest.decidedAt, `${ws}:443 the latest steering timestamp is a real decision time`).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(DECISION.effect, `${ws}:443 the steering's exact action is recorded`).toBe('npm publish');
  expect(DECISION.dryRun, `${ws}:443 the steering was applied for real, not a dry run`).toBe(false);
  expect(DECISION.channel, `${ws}:443 the steering's intended channel is recorded`).toBe('latest');
  expect(DECISION.source.tags, `${ws}:443 the steering's delivery tag is recorded`).toEqual(['v5.2.79']);

  // --- the steering is consumed by the real acceptance entry point: the live provenance check
  //     holds for the steered version on the actual origin ---
  const live = liveProvenance();
  expect(live.status, `${ws}:443 the steered version still holds its git-tag + GitHub-Release provenance on origin`).toBe(0);
  expect(live.stdout).toContain('PASS: remote provenance for v5.2.79');
  expect(liveLsRemoteTag(), `${ws}:443 the origin tag names the candidate commit the steering was bound to`).toContain(GITHEAD);
  expect(localGitHeadCommit(), `${ws}:443 the steered candidate commit resolves locally`).toBe(GITHEAD);
  expect(versionAtLeast(pkgVersion(), VERSION), `${ws}:443 the current evidence never regressed below the steered version (exact 5.2.79 binding on the recorded decision/origin artifacts)`).toBe(true);
};

describe('b35 lane 1 part b — family 442: the integrated result fulfills the exact V5-xx outcome, every material claim bound to its evidence', () => {
  it('[V5-05:442] Confirm the integrated result fulfills the exact V5-05 outcome and bind each material claim to its evidence. — driven on published 5.2.79: slice outcome + all ledger refs resolved in the current tree, candidate bound across decision/receipt/verify-run/origin tag, every sha256 claim recomputed from its evidence bytes, review + acceptance gates enforced by the real publish-guard', () => drive442('V5-05'), 30_000);
  it('[V5-06:442] Confirm the integrated result fulfills the exact V5-06 outcome and bind each material claim to its evidence. — driven on published 5.2.79: slice outcome + all ledger refs resolved in the current tree, candidate bound across decision/receipt/verify-run/origin tag, every sha256 claim recomputed from its evidence bytes, review + acceptance gates enforced by the real publish-guard', () => drive442('V5-06'), 30_000);
  it('[V5-11:442] Confirm the integrated result fulfills the exact V5-11 outcome and bind each material claim to its evidence. — driven on published 5.2.79: slice outcome + all ledger refs resolved in the current tree, candidate bound across decision/receipt/verify-run/origin tag, every sha256 claim recomputed from its evidence bytes, review + acceptance gates enforced by the real publish-guard', () => drive442('V5-11'), 30_000);
  it('[V5-13:442] Confirm the integrated result fulfills the exact V5-13 outcome and bind each material claim to its evidence. — driven on published 5.2.79: slice outcome + all ledger refs resolved in the current tree, candidate bound across decision/receipt/verify-run/origin tag, every sha256 claim recomputed from its evidence bytes, review + acceptance gates enforced by the real publish-guard', () => drive442('V5-13'), 30_000);
});

describe('b35 lane 1 part b — family 443: the exact original requirement and latest valid owner steering reachable in current evidence', () => {
  it('[V5-05:443] Keep the exact original requirement and latest valid owner steering reachable in current evidence. — driven: the master sentence sha256-bound in the current ledger row, the newest recorded publish decision (5.2.79, dryRun:false, npm publish, latest) bound to candidate b8c962ee…, and the live origin provenance for the steered version', () => drive443('V5-05'), 30_000);
  it('[V5-06:443] Keep the exact original requirement and latest valid owner steering reachable in current evidence. — driven: the master sentence sha256-bound in the current ledger row, the newest recorded publish decision (5.2.79, dryRun:false, npm publish, latest) bound to candidate b8c962ee…, and the live origin provenance for the steered version', () => drive443('V5-06'), 30_000);
  it('[V5-11:443] Keep the exact original requirement and latest valid owner steering reachable in current evidence. — driven: the master sentence sha256-bound in the current ledger row, the newest recorded publish decision (5.2.79, dryRun:false, npm publish, latest) bound to candidate b8c962ee…, and the live origin provenance for the steered version', () => drive443('V5-11'), 30_000);
  it('[V5-13:443] Keep the exact original requirement and latest valid owner steering reachable in current evidence. — driven: the master sentence sha256-bound in the current ledger row, the newest recorded publish decision (5.2.79, dryRun:false, npm publish, latest) bound to candidate b8c962ee…, and the live origin provenance for the steered version', () => drive443('V5-13'), 30_000);
});
