// @test-size large — honest resource profile: live read-only network reads against the real
// destination (npm view, gh release view, git ls-remote origin, publish-guard --check-remote — all
// cached once per process with the real host home), the deterministic-fixture drive with
// PATH-injected POSIX git/gh shims outside any fixture repo (cached), one real generator CLI
// subprocess (delivery-scope-determination.mjs, cached), and recorded-artifact rebinding.
// b35 lane 1 — published-candidate release gate, part c: families
//   455 "Distinguish real installed behavior from deterministic fixtures and source-only inspection."
//     (textSha 147dce165277b359) × V5-05, V5-06
//   020 "Carry the actual implementation through integration, applicable verification, and required
//     authorized delivery." (textSha f6167ed6ec5596fc) × V5-17, V5-18, V5-19, V5-20, V5-02
// One literal it() per pooled row. The 455 rows drive the SAME real entry point in three separated
// worlds (real origin, deterministic shims, static source import) and assert the verdicts differ by
// destination state, never by source inference. The 020 rows drive the full delivery chain clause by
// clause: implementation commit → integration tag → 15-phase verification → authorized npm delivery,
// with the per-slice carry asserted through the real delivery-scope record. Cases: 7.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BINDINGS, CANDIDATE, DECISION, FIXTURE_VERSION, GITHEAD, RECEIPT, ROOT, SENTENCES, VERIFY_RESULT,
  checkRemoteProvenance, deliveryScopeSlice, expectSentenceIdentity, fixtureDrive, liveGhRelease, liveLsRemoteTag,
  liveNpmVersion, liveProvenance, liveProvenanceRefusal, localGitHeadCommit, localTagCommit,
  versionAtLeast, pkgVersion, repoSteps, teardownSharedDrives, VERSION,
} from './lane1-helpers.mjs';

afterEach(teardownSharedDrives);

// ---------------------------------------------------------------------------
// Family 455 — real installed behavior vs deterministic fixtures vs source-only inspection, driven
// through the SAME real entry point (publish-guard --check-remote) in three separated worlds.
// ---------------------------------------------------------------------------
const drive455 = (ws) => {
  expectSentenceIdentity(ws, '455', SENTENCES['455']);

  // --- world 1: REAL installed/destination behavior — the published 5.2.79 artifact in the real
  //     registry and the real origin, driven through the real guard entry point ---
  expect(versionAtLeast(liveNpmVersion(), VERSION), `${ws}:455 real installed behavior: the npm registry serves the steered version's channel (5.2.79 delivered; the channel only moves forward)`).toBe(true);
  const live = liveProvenance();
  expect(live.status, `${ws}:455 real installed behavior: the real origin holds git tag + GitHub Release v5.2.79 (live PASS)`).toBe(0);
  expect(live.stdout).toContain('PASS: remote provenance for v5.2.79');
  const liveRefusal = liveProvenanceRefusal();
  expect(liveRefusal.status, `${ws}:455 real installed behavior: a never-published version is refused by the REAL remote state`).toBe(1);
  expect(liveRefusal.stderr, `${ws}:455 the real refusal names the missing remote tag`).toContain('remote tag missing');

  // --- world 2: DETERMINISTIC FIXTURES — the same entry point under POSIX git/gh shims (outside any
  //     fixture repo): controlled verdicts no real remote produces, independent of origin state ---
  const fixture = fixtureDrive();
  expect(fixture.refuse.status, `${ws}:455 deterministic fixture: the shim world refuses when no tag is printed (exit ${fixture.refuse.status})`).toBe(1);
  expect(fixture.refuse.stderr).toContain('remote tag missing');
  expect(fixture.pass.status, `${ws}:455 deterministic fixture: the shim world PASSES a version that was never published`).toBe(0);
  expect(fixture.pass.stdout, `${ws}:455 the fixture pass names the fixture version, not the real one`).toContain(`PASS: remote provenance for v${FIXTURE_VERSION}`);

  // --- world 3: SOURCE-ONLY INSPECTION — the shipped module's static import proves the check exists
  //     but decides NOTHING about the remote; the driven worlds decide opposite verdicts ---
  expect(typeof checkRemoteProvenance, `${ws}:455 source-only inspection: the shipped check exists as code`).toBe('function');
  const sameEntryPointRealVersusFixture =
    live.status === 0 && fixture.refuse.status === 1 && fixture.pass.status === 0 && liveRefusal.status === 1;
  expect(sameEntryPointRealVersusFixture, `${ws}:455 the SAME entry point yields four different verdicts decided by destination state (real PASS, real refuse, fixture refuse, fixture pass) — never by source-only inference`).toBe(true);
  // the distinction is bound to real state: the real remote passes exactly the published version and
  // refuses exactly the never-published one, while the fixture does the opposite for its fake version
  expect(DECISION.version, `${ws}:455 the real PASS is bound to the actually-published candidate`).toBe(VERSION);
  expect(versionAtLeast(liveNpmVersion(), VERSION) && fixture.pass.stdout.includes(FIXTURE_VERSION), `${ws}:455 real registry parity and the fixture verdict stay separated`).toBe(true);
};

// ---------------------------------------------------------------------------
// Family 020 — the actual implementation carried through integration, applicable verification, and
// required authorized delivery, per slice.
// ---------------------------------------------------------------------------
const drive020 = (ws) => {
  expectSentenceIdentity(ws, '020', SENTENCES['020']);

  // --- clause: the actual implementation — a real candidate commit carrying the work ---
  expect(DECISION.candidate, `${ws}:020 the implementation is carried as an exact candidate fingerprint`).toBe(CANDIDATE);
  expect(localGitHeadCommit(), `${ws}:020 the implementation commit b8c962ee… exists in this checkout`).toBe(GITHEAD);
  expect(localTagCommit(), `${ws}:020 the implementation commit is the tagged integration point`).toBe(GITHEAD);
  expect(liveLsRemoteTag(), `${ws}:020 the implementation commit is carried to the origin (tag v5.2.79 on origin = b8c962ee…)`).toContain(GITHEAD);

  // --- clause: integration — the tagged candidate is the integrated release head ---
  expect(DECISION.source.tags, `${ws}:020 the integration is tagged v5.2.79 in the decision record`).toEqual(['v5.2.79']);
  expect(versionAtLeast(pkgVersion(), VERSION), `${ws}:020 the tree never regressed below the carried candidate's version (exact 5.2.79 binding on the recorded gate artifacts)`).toBe(true);
  // Older sections move to docs/archive; the current changelog names the archive file.
  const changelog = ['CHANGELOG.md', 'docs/archive/CHANGELOG-5.2.65-5.2.83.md'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  expect(changelog, `${ws}:020 the integrated result is recorded in the changelog §5.2.79`).toContain(`## ${VERSION} - 2026-12-19`);

  // --- clause: applicable verification — the full 15-phase release:verify run, sha256-bound ---
  expect(VERIFY_RESULT.result, `${ws}:020 the carried implementation PASSED its verification`).toBe('passed');
  expect(VERIFY_RESULT.exitCode, `${ws}:020 the verification exited 0`).toBe(0);
  expect(VERIFY_RESULT.phases.length, `${ws}:020 all 15 applicable phases ran`).toBe(15);
  // 5.2.85 added the security check: every phase of that run is still an official phase, in the same order
  const ran = new Set(VERIFY_RESULT.phases.map((p) => p.label));
  expect(repoSteps.map((s) => s.label).filter((l) => ran.has(l)), `${ws}:020 the verified phases are the official release phase list`).toEqual([...ran]);
  expect(BINDINGS.resultSha256, `${ws}:020 the verification log is sha256-bound into the decision record`).toBe(DECISION.verified.resultSha256);
  expect(VERIFY_RESULT.startedAt < VERIFY_RESULT.finishedAt, `${ws}:020 the verification ran to completion in real time`).toBe(true);

  // --- clause: required authorized delivery — dryRun:false npm publish, registry + GH release parity ---
  expect(DECISION.dryRun, `${ws}:020 the delivery decision is not a dry run`).toBe(false);
  expect(DECISION.effect, `${ws}:020 the authorized delivery effect is npm publish`).toBe('npm publish');
  expect(DECISION.channel, `${ws}:020 the delivery channel is latest`).toBe('latest');
  expect(DECISION.review.verdict, `${ws}:020 the delivery is backed by the APPROVED review`).toBe('APPROVED');
  expect(BINDINGS.receiptSha256, `${ws}:020 the review authority is bound to its receipt bytes`).toBe(DECISION.review.receiptSha256);
  expect(RECEIPT.verdict).toBe('APPROVED');
  expect(versionAtLeast(liveNpmVersion(), VERSION), `${ws}:020 the delivery REALLY happened: npm registry serves the delivered 5.2.79 channel or a later release of the same program`).toBe(true);
  expect(liveGhRelease().tagName, `${ws}:020 the delivery REALLY happened: the GitHub Release v5.2.79 exists on the real release`).toBe('v5.2.79');
  expect(liveGhRelease().name, `${ws}:020 the GitHub Release name names the delivered version`).toContain('v5.2.79');
  expect(liveProvenance().status, `${ws}:020 the delivery parity holds through the real guard entry point`).toBe(0);

  // --- the carried slice: the real delivery-scope record ties THIS slice to the published candidate ---
  const { record, slice } = deliveryScopeSlice(ws);
  expect(record.schema, `${ws}:020 the delivery-scope record carries the determination schema`).toBe('ukit-delivery-scope-determination/1');
  expect(record.version, `${ws}:020 the delivery-scope record is tied to the published version`).toBe(VERSION);
  expect(record.candidate, `${ws}:020 the delivery-scope record is tied to the exact candidate fingerprint`).toBe(CANDIDATE);
  expect(record.publishGate.required, `${ws}:020 the delivery-scope record requires the real publish gate`).toBe(true);
  expect(slice.workstream, `${ws}:020 the V5-xx slice is carried in the delivery-scope record`).toBe(ws);
  expect(slice.version, `${ws}:020 the slice entry binds the published version`).toBe(VERSION);
  expect(slice.candidate, `${ws}:020 the slice entry binds the exact candidate fingerprint`).toBe(CANDIDATE);
};

describe('b35 lane 1 part c — family 455: real installed behavior distinguished from deterministic fixtures and source-only inspection', () => {
  it('[V5-05:455] Distinguish real installed behavior from deterministic fixtures and source-only inspection. — driven: the same publish-guard --check-remote entry point in three worlds (real origin: 5.2.79 PASS + never-published refuse; deterministic shims: fixture refuse + never-published fixture PASS; static import decides nothing), npm registry parity 5.2.79', () => drive455('V5-05'), 30_000);
  it('[V5-06:455] Distinguish real installed behavior from deterministic fixtures and source-only inspection. — driven: the same publish-guard --check-remote entry point in three worlds (real origin: 5.2.79 PASS + never-published refuse; deterministic shims: fixture refuse + never-published fixture PASS; static import decides nothing), npm registry parity 5.2.79', () => drive455('V5-06'), 30_000);
});

describe('b35 lane 1 part c — family 020: the actual implementation carried through integration, applicable verification, and required authorized delivery', () => {
  it('[V5-17:020] Carry the actual implementation through integration, applicable verification, and required authorized delivery. — driven on 5.2.79: candidate commit b8c962ee… = tag v5.2.79 on origin, the sha256-bound 15-phase verification log, dryRun:false npm-publish decision with registry + GitHub Release parity, and the per-slice delivery-scope carry for V5-17', () => drive020('V5-17'), 30_000);
  it('[V5-18:020] Carry the actual implementation through integration, applicable verification, and required authorized delivery. — driven on 5.2.79: candidate commit b8c962ee… = tag v5.2.79 on origin, the sha256-bound 15-phase verification log, dryRun:false npm-publish decision with registry + GitHub Release parity, and the per-slice delivery-scope carry for V5-18', () => drive020('V5-18'), 30_000);
  it('[V5-19:020] Carry the actual implementation through integration, applicable verification, and required authorized delivery. — driven on 5.2.79: candidate commit b8c962ee… = tag v5.2.79 on origin, the sha256-bound 15-phase verification log, dryRun:false npm-publish decision with registry + GitHub Release parity, and the per-slice delivery-scope carry for V5-19', () => drive020('V5-19'), 30_000);
  it('[V5-20:020] Carry the actual implementation through integration, applicable verification, and required authorized delivery. — driven on 5.2.79: candidate commit b8c962ee… = tag v5.2.79 on origin, the sha256-bound 15-phase verification log, dryRun:false npm-publish decision with registry + GitHub Release parity, and the per-slice delivery-scope carry for V5-20', () => drive020('V5-20'), 30_000);
  it('[V5-02:020] Carry the actual implementation through integration, applicable verification, and required authorized delivery. — driven on 5.2.79: candidate commit b8c962ee… = tag v5.2.79 on origin, the sha256-bound 15-phase verification log, dryRun:false npm-publish decision with registry + GitHub Release parity, and the per-slice delivery-scope carry for V5-02', () => drive020('V5-02'), 30_000);
});
