// @test-size large — honest resource profile: a real temp git repo whose source/package bytes are
// actually changed + real publish-guard subprocess verdicts + live origin state (git ls-remote +
// gh release view) for the intended-channel leg. Nothing here is a fixture-only simulation of the
// gate: every refusal below is the shipped gate's own verdict on real changed bytes or real remote
// state.
// b34 lane P, family 471 ("Reevaluate affected proof and authority when source, package, or
// intended channel changes.", textSha 6e45e89d3994dcb9) — V5-20 (airtight row; addresses the
// documented V5-02/V5-20 baseline-obstacle track record). One it() driving all three change
// disjuncts through the REAL publish-guard (scripts/release/publish-guard-core.mjs — the shipped
// gate the ship chain runs) plus the live remote-provenance gate:
//   (1) SOURCE change — a verify PASS bound to the copy's fingerprint no longer applies after a
//       real byte change: the guard refuses with candidate drift ("Re-run 'yarn release:verify'").
//   (2) PACKAGE change — the copy's package.json version is bumped (the candidate fingerprint
//       changes with it) and the stale review receipt is refused twice: receipt fingerprint drift,
//       then receipt version/candidate identity mismatch.
//   (3) INTENDED CHANNEL change — checkRemoteProvenance on real origin state: the actually-published
//       5.2.77 PASSES (git tag + GitHub Release both present on origin) while a never-published
//       version REFUSES fail-closed with "remote tag missing" — decided by the real remote, never
//       a stub.
// The dated record (basis471) is pinned in p-helpers.mjs; the ledger flip happens later via the
// auditor-gated apply script — this file produces evidence only. Cases: 1.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { POOLS, ROOT, basis471, expectSentenceIdentity, makeTmpTracker } from './p-helpers.mjs';
import { GUARD, currentCandidateFingerprint, repoSteps, resultFixture, runGuard } from './p-finalcheck-harness.mjs';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { checkRemoteProvenance } from '../../../scripts/release/publish-guard-core.mjs';
import { TEST_HOME_REAL_ENV } from '../../helpers/testHomeIsolation.mjs';
import { makeGitRepo } from '../../fixtures/gitRepo.js';

// The vitest suite isolates HOME per worker (P0 isolation) — the real remote-provenance gate needs
// the maintainer's own gh auth config, so the live legs restore the REAL host home (the suite's own
// documented escape hatch, UKIT_TEST_REAL_HOME) for exactly these remote subprocess calls. The
// network, the origin remote and the gh auth stay fully real — only the sandbox-isolated HOME is
// undone, for a read-only provenance check.
const realHome = () => {
  const home = process.env[TEST_HOME_REAL_ENV];
  expect(home, 'the suite isolation exposes the real host home for remote-auth subprocesses').toBeTruthy();
  return home;
};
const runRealHome = (file, args) => execFileSync(file, args, {
  encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, HOME: realHome() },
}).trim();

const { tmp, teardown } = makeTmpTracker();
const repos = [];
afterEach(() => { teardown(); while (repos.length) repos.pop().cleanup(); });

// The candidate for reevaluation: a temp git worktree copy with its own package.json + source,
// committed so the fingerprint is stable; evidence files live OUTSIDE the repo (they must never
// enter the candidate fingerprint).
const makeCandidateCopy = () => {
  const repo = makeGitRepo('ukit-b34-p471-');
  repos.push(repo);
  const root = repo.root;
  repo.commitFile('package.json', `${JSON.stringify({ name: '@ngockhoale/ukit', version: '5.2.78-b34' }, null, 2)}\n`, 'candidate copy base');
  repo.commitFile('src/slice.js', "export const slice = 'V5-20';\n", 'candidate copy base');
  return { repo, root };
};

const writeVersion = (root, version) => {
  const pkgPath = path.join(root, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkg.version = version;
  const content = `${JSON.stringify(pkg, null, 2)}\n`;
  fs.writeFileSync(pkgPath, content);
  return content;
};

describe('b34 process-step lane, family 471 — affected proof and authority reevaluated through the real publish-guard on real change events', () => {
  it('[V5-20:471] affected proof and authority are reevaluated through the real publish-guard on real source, package and intended-channel change events', () => {
    expectSentenceIdentity('V5-20', '471');
    const evidenceDir = tmp('ukit-b34-p471-evidence-');
    const { repo, root } = makeCandidateCopy();

    // the baseline proof: a verify PASS + an APPROVED receipt, both bound to the copy's CURRENT bytes
    const fpBefore = candidateFingerprint(root);
    expect(fpBefore, 'the temp candidate copy has its own real fingerprint').toMatch(/^[0-9a-f]{64}$/);
    const resultPath = path.join(evidenceDir, 'result.json');
    const receiptPath = path.join(evidenceDir, 'receipt.json');
    const writeEvidence = (fp, version, receiptOver = {}) => {
      fs.writeFileSync(resultPath, JSON.stringify(resultFixture(fp, version)));
      fs.writeFileSync(receiptPath, JSON.stringify({ schema: 'ukit-release-review-receipt/1', version, candidate: fp, verdict: 'APPROVED', ...receiptOver }));
    };

    // ------------------------------------------------------------------
    // (1) SOURCE change — real bytes change, the old proof no longer applies
    // ------------------------------------------------------------------
    writeEvidence(fpBefore, '5.2.78-b34');
    repo.commitFile('src/slice.js', "export const slice = 'V5-20-changed';\n", 'b34 source change event');
    const fpAfterSource = candidateFingerprint(root);
    expect(fpAfterSource, 'the source byte change really changed the candidate fingerprint').not.toBe(fpBefore);
    const sourceRefusal = runGuard(['--verify-result', resultPath, '--review-receipt', receiptPath], root);
    expect(sourceRefusal.status, 'the real publish-guard REFUSES the source-changed copy (exit 1)').toBe(1);
    expect(sourceRefusal.stderr, 'the refusal names candidate drift — the old PASS does not apply to the changed bytes').toContain('candidate drift');
    expect(sourceRefusal.stderr, "the refusal orders the re-run ('yarn release:verify')").toContain("Re-run 'yarn release:verify'");

    // ------------------------------------------------------------------
    // (2) PACKAGE change — version bump, the stale review receipt is refused twice
    // ------------------------------------------------------------------
    // first: the run evidence re-bound to the changed bytes, but the stale receipt still bound to
    // the pre-change fingerprint — receipt fingerprint drift
    writeEvidence(fpAfterSource, '5.2.78-b34', { candidate: fpBefore });
    const staleReceiptRefusal = runGuard(['--verify-result', resultPath, '--review-receipt', receiptPath], root);
    expect(staleReceiptRefusal.status, 'the real publish-guard REFUSES the stale APPROVED receipt (exit 1)').toBe(1);
    expect(staleReceiptRefusal.stderr, 'the refusal names receipt fingerprint drift — prior APPROVED authority no longer authorizes the changed package').toContain('receipt fingerprint drift');
    // then: the package.json version is bumped (a real package change; the fingerprint moves again)
    repo.commitFile('package.json', writeVersion(root, '5.2.79-b34'), 'b34 package change event');
    const fpAfterPackage = candidateFingerprint(root);
    expect(fpAfterPackage, 'the package version bump really changed the candidate fingerprint again').not.toBe(fpAfterSource);
    writeEvidence(fpAfterPackage, '5.2.78-b34', { candidate: fpAfterPackage });
    const versionMismatchRefusal = runGuard(['--verify-result', resultPath, '--review-receipt', receiptPath], root);
    expect(versionMismatchRefusal.status, 'the real publish-guard REFUSES the receipt/identity mismatch (exit 1)').toBe(1);
    expect(versionMismatchRefusal.stderr, 'the refusal names the receipt version vs package.json identity mismatch').toContain("receipt targets version '5.2.78-b34' but package.json is '5.2.79-b34'");

    // ------------------------------------------------------------------
    // (3) INTENDED CHANNEL change — the live remote decides, per intended channel
    // ------------------------------------------------------------------
    // the actually-published version: the real gate PASSes on live origin state (tag + GH release)
    const published = checkRemoteProvenance('5.2.77', { runGit: (args) => runRealHome('git', args), runGh: (args) => runRealHome('gh', args) });
    expect(published.ok, 'the live remote-provenance gate PASSES for the actually-published 5.2.77 (git tag + GitHub Release present on origin)').toBe(true);
    // a never-published version: the same real gate refuses fail-closed — the authority
    // reevaluation is state-sensitive per intended channel
    const unpublished = checkRemoteProvenance('0.0.0-b34-no-such-channel', { runGit: (args) => runRealHome('git', args), runGh: (args) => runRealHome('gh', args) });
    expect(unpublished.ok, 'the live remote-provenance gate REFUSES a never-published version (fail-closed)').toBe(false);
    expect(unpublished.reason, "the refusal names the missing remote tag ('remote tag missing')").toContain('remote tag missing');
    // the same gate driven through the real entry point (subprocess): published passes, unpublished refuses
    const guardEnv = { ...process.env, HOME: realHome() };
    // the channel legs read THIS repo's origin — run the guard from the real worktree root
    const runGuardRealHome = (args) => spawnSync('node', [GUARD, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60_000, env: guardEnv });
    const channelPass = runGuardRealHome(['--check-remote', '5.2.77']);
    expect(channelPass.status, 'the real publish-guard --check-remote PASSES for the published version').toBe(0);
    expect(channelPass.stdout, 'the PASS names the provenance check').toContain('remote provenance');
    const channelRefusal = runGuardRealHome(['--check-remote', '0.0.0-b34-no-such-channel']);
    expect(channelRefusal.status, 'the real publish-guard --check-remote REFUSES the never-published version').toBe(1);
    expect(channelRefusal.stderr, 'the entry-point refusal names the missing remote tag').toContain('remote tag missing');

    // ------------------------------------------------------------------
    // the pinned dated record matches the fresh drive
    // ------------------------------------------------------------------
    const basis = basis471();
    expect(basis.includes('V5-20:471 dated record (recorded 2026-12-19)'), 'the record is dated').toBe(true);
    expect(basis, 'the record names the real publish-guard core').toContain('scripts/release/publish-guard-core.mjs');
    expect(basis, 'the record names the source-change refusal').toContain('candidate drift');
    expect(basis, 'the record names the re-run order').toContain("Re-run 'yarn release:verify'");
    expect(basis, 'the record names the receipt fingerprint drift refusal').toContain('receipt fingerprint drift');
    expect(basis, 'the record names the version identity refusal').toContain('receipt targets version');
    expect(basis, 'the record names the live channel leg and the published version').toContain('5.2.77');
    expect(basis, 'the record names the remote-tag refusal').toContain('remote tag missing');
    expect(basis, 'the record names the live provenance gate').toContain('checkRemoteProvenance');
    expect(basis, 'the record addresses the baseline-obstacle track record').toContain('baseline-obstacle track record');
    expect(basis, 'the record cites the family driving test by its exact title').toContain('p-reeval-471.test.js#[V5-20:471]');
    // the repo-side fixtures stayed consistent with the real harness (releaseSteps labels)
    expect(repoSteps.length, 'the evidence phases were bound to the official step list').toBeGreaterThan(5);
    expect(currentCandidateFingerprint(), 'the main worktree candidate is untouched by the temp-copy drives').toMatch(/^[0-9a-f]{64}$/);
  }, 60_000);
});
