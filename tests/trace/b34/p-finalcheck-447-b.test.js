// @test-size large — honest resource profile: one real `npm pack` of the exact current candidate
// (shared worker cache) + six real publish-guard subprocess drives per workstream.
// b34 lane P, family 447 ("Use existing final check, review, and acceptance entry points on the
// exact integrated candidate.", textSha aa7982d69c789cc7), part b: V5-09, V5-10 (poolable) and
// V5-14, V5-15 (unclear-but-pooled rows — the gap's own disjunct is "no installed-host OR
// packaged-entry run"; the packaged-entry half is driven here: a real npm pack tarball built in the
// test, unpacked, and its entry points invoked — the bar b33 lane I passed for 455; if the auditor
// rejects the packaged-entry reading, these two rows stay keep-partial, never flipped on this test
// alone). One shared harness (p-finalcheck-harness.mjs), one per-workstream it() per pooled row.
// Cases: 4 (one per pooled row).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ROOT, basis447, expectSentenceIdentity, makeTmpTracker,
} from './p-helpers.mjs';
import {
  GUARD, currentCandidateFingerprint, ensurePackagedCandidate, repoSteps, repoVersion, resultFixture, runGuard, sha256File,
} from './p-finalcheck-harness.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

describe('b34 process-step lane, family 447 part b — final check / review / acceptance entry points on the exact integrated candidate', () => {
  const drive447b = async (ws) => {
      expectSentenceIdentity(ws, '447');
      const version = repoVersion();
      const fp = currentCandidateFingerprint();
      const ctx = await ensurePackagedCandidate();

      // --- candidate binding: the EXACT integrated candidate bytes ---
      const pkgVersion = JSON.parse(fs.readFileSync(path.join(ctx.packagedRoot, 'package.json'), 'utf8')).version;
      expect(pkgVersion, `${ws}:447 the packaged artifact is the exact candidate: packaged package.json version equals the repo version`).toBe(version);
      expect(ctx.packagedFiles.length, `${ws}:447 the packaged tarball contents are hashed (b33 candidate-fingerprint pattern over sorted relative paths)`).toBeGreaterThan(500);
      expect(ctx.tarballSha, `${ws}:447 the real npm pack tarball is sha256-bound as the candidate artifact`).toMatch(/^[0-9a-f]{64}$/);
      expect(sha256File(path.join(ctx.packagedRoot, 'scripts', 'release', 'release-steps.mjs')),
        `${ws}:447 the packaged step-list module is the exact shipped bytes`).toBe(sha256File(path.join(ROOT, 'scripts', 'release', 'release-steps.mjs')));

      // --- clause 1, final check: the official verify-release phase list, imported from the
      //     PACKAGED entry point and bound to the repo step list ---
      expect(ctx.packagedSteps.map((s) => s.label), `${ws}:447 the packaged entry point exposes the official verify-release phase list`).toEqual(repoSteps.map((s) => s.label));
      expect(repoSteps.length, `${ws}:447 the official step list is non-empty and ordered`).toBeGreaterThan(5);

      // --- clause 2, review: the publish-guard review-receipt gates (real subprocess) ---
      const dir = tmp(`ukit-b34-p447-${ws.slice(4)}-`);
      const runFixture = path.join(dir, 'result.json');
      fs.writeFileSync(runFixture, JSON.stringify(resultFixture(fp, version)));
      const badSchema = path.join(dir, 'receipt-bad-schema.json');
      fs.writeFileSync(badSchema, JSON.stringify({ schema: 'my-own-attestation/1', version, candidate: fp, verdict: 'APPROVED' }));
      const schemaRefusal = runGuard(['--verify-result', runFixture, '--review-receipt', badSchema]);
      expect(schemaRefusal.status, `${ws}:447 the review entry point refuses a foreign receipt schema (exit ${schemaRefusal.status})`).toBe(1);
      expect(schemaRefusal.stderr, `${ws}:447 the schema refusal names the required review-receipt schema`).toContain("is not 'ukit-release-review-receipt/1'");
      const badVerdict = path.join(dir, 'receipt-bad-verdict.json');
      fs.writeFileSync(badVerdict, JSON.stringify({ schema: 'ukit-release-review-receipt/1', version, candidate: fp, verdict: 'CHANGES-REQUESTED' }));
      const verdictRefusal = runGuard(['--verify-result', runFixture, '--review-receipt', badVerdict]);
      expect(verdictRefusal.status, `${ws}:447 the review entry point refuses a non-APPROVED final verdict`).toBe(1);
      expect(verdictRefusal.stderr, `${ws}:447 the verdict refusal demands exactly APPROVED`).toContain('final delta verdict must be exactly APPROVED');

      // --- clause 3, acceptance: the publish-guard argv gate (real subprocess) ---
      const noArgs = runGuard([]);
      expect(noArgs.status, `${ws}:447 the acceptance entry point refuses a run without evidence argv (usage exit)`).toBe(2);
      expect(noArgs.stderr, `${ws}:447 the usage refusal names the publish-guard gate`).toContain('[release:publish-guard]');
      const unknownArg = runGuard(['--definitely-not-a-flag']);
      expect(unknownArg.status, `${ws}:447 the acceptance entry point refuses an unknown argument`).toBe(2);
      expect(unknownArg.stderr).toContain('unknown argument');
      const missingValue = runGuard(['--check-remote']);
      expect(missingValue.status, `${ws}:447 the acceptance entry point refuses --check-remote without a version`).toBe(2);
      expect(missingValue.stderr).toContain('--check-remote requires a version argument');

      // --- clause 3b, packaged installed copy: the acceptance gate fails closed off-repo ---
      //     This is the PACKAGED-ENTRY invocation for V5-14/V5-15: a real npm pack tarball, unpacked,
      //     and its publish-guard entry point invoked as an installed copy would invoke it — the
      //     PACKAGED wrapper is spawned (its sibling core is absent in the package).
      const packagedGuard = runGuard(['--verify-result', runFixture, '--review-receipt', badSchema], ctx.packagedRoot, 60_000,
        path.join(ctx.packagedRoot, 'scripts', 'release', 'publish-guard.mjs'));
      expect(packagedGuard.status, `${ws}:447 the packaged acceptance entry point fails closed in an installed copy`).toBe(1);
      expect(packagedGuard.stderr, `${ws}:447 the installed-copy refusal names the maintainer-only gate`).toContain('maintainer-only');

      // --- prepublishOnly wiring: the acceptance entry point is what npm publish actually runs ---
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
      expect(pkg.scripts.prepublishOnly, `${ws}:447 the wired acceptance entry point is the publish-guard`).toBe('node ./scripts/release/publish-guard.mjs');
      expect(GUARD.endsWith('scripts/release/publish-guard.mjs'), `${ws}:447 the driven guard is the wired one`).toBe(true);

      // --- the pinned per-workstream record (rows-file basis) carries the drive ---
      const basis = basis447(ws);
      expect(basis.includes(ws + ':447 dated record (recorded 2026-12-19)'), `${ws}:447 the record is dated`).toBe(true);
      expect(basis, `${ws}:447 the record names all three entry points`).toContain('final check, review and acceptance entry points');
      expect(basis, `${ws}:447 the record names the candidate binding`).toContain('sha256');
      if (ws === 'V5-14' || ws === 'V5-15') {
        expect(basis, `${ws}:447 the record names the packaged-entry disjunct the gap demands`).toContain('packaged-entry');
        expect(basis, `${ws}:447 the record names the real npm pack + unpacked-tarball entry-point invocation`).toContain('unpacked');
      }
      expect(basis, `${ws}:447 the record cites the family driving test by its exact title`).toContain(`p-finalcheck-447-b.test.js#[${ws}:447]`);
  };
  // literal per-row it() titles — the rows-file refs cite them byte-exact
  it('[V5-09:447] final check, review and acceptance entry points are driven on the exact integrated candidate: verify-release phase list, publish-guard argv + review-receipt gates, packaged tarball entry-point drive', () => drive447b('V5-09'), 30_000);
  it('[V5-10:447] final check, review and acceptance entry points are driven on the exact integrated candidate: verify-release phase list, publish-guard argv + review-receipt gates, packaged tarball entry-point drive', () => drive447b('V5-10'), 30_000);
  it('[V5-14:447] final check, review and acceptance entry points are driven on the exact integrated candidate: verify-release phase list, publish-guard argv + review-receipt gates, packaged tarball entry-point drive', () => drive447b('V5-14'), 30_000);
  it('[V5-15:447] final check, review and acceptance entry points are driven on the exact integrated candidate: verify-release phase list, publish-guard argv + review-receipt gates, packaged tarball entry-point drive', () => drive447b('V5-15'), 30_000);
});
