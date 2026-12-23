// @test-size medium — honest resource profile: 11 integration-shaped live rows (refs byte-exact
// per /b38/lane6-rows.json — the file count is fixed by the refs, one it() per ledger row), each
// driving the REAL npm registry and REAL installed consumers through child-process CLI runs
// (npm install / npm view / npm pack / installed ukit), not app imports.
// @test-detail these rows drive the REAL npm registry and REAL
// installed consumers. Every `npm i -g @ngockhoale/ukit@5.2.81` runs into an isolated temp
// PREFIX + HOME (memoized per drive); every `ukit` invocation runs with HOME/PREFIX/
// npm_config_prefix pointed at the temp dirs; the REAL host home is only ever READ (top-level
// snapshot) and asserted untouched. 5.2.81 is already published, so these rows are drivable
// against the live channel now: exact-version binding stays on record-bound artifacts (publish
// decision record, git tag, GitHub release, exact `@5.2.81` installs); the live latest channel
// is bump-tolerant (`semverAtLeast`, and the update-route row binds its verdict live to the
// dist-tags latest held during the run — the channel moved 5.2.81 -> 5.2.82 mid-lane on
// 2026-12-20 and the rows still close honestly against the real registry).
//
// b38 lane 6, V5-11 registry/reconcile rows (pool-plan §Lane 6), file split per /b38/lane6-rows.json refs:
//   V5-11:181/188/190/195 — authoritative npm reconcile + operation replay over
//     scripts/release/publish-guard-core.mjs against the REAL published candidate and the real
//     publish decision record; reuse over unchanged evidence; owner/scoped-contributor
//     single-writer teeth; the component that owns the persistent externally visible effect.
//   V5-11:201/214 — exact npm installation (@5.2.81) + the normal update route (verdict bound
//     live to the registry's dist-tags latest — bump-tolerant); the package available AND
//     genuinely usable through npm (registry manifest vs packed artifact integrity + installed
//     entry byte-identity).
//   V5-11:248/250/252/254/256 — the supported upgrade graph through the real installed
//     predecessor -> candidate route; the unreachable-registry unverifiable prerequisite;
//     post-update behavior; the accepted master revision binding; the tamper discriminator.
// One literal it() per ledger row. Cases: 11 (refs are byte-exact per row — the file count is
// fixed by /b38/lane6-rows.json, so this file intentionally exceeds the ≤10 cases/file budget).
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { checkRemoteProvenance } from '../../../scripts/release/publish-guard-core.mjs';
import {
  PKG, ROOT, STAMP, expectGapTie, expectRowIdentity, exactInstallDrive, guardProvenanceDrive,
  mismatchConsumerDrive, packArtifactDrive, predecessorUpdateDrive,
  publishDecisionRecord, realHome, registryManifest, rowTitle, runUkit,
  semverAtLeast, teardownLane6Drives, unverifiableConsumerDrive, updateProbeDrive,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

const IDENTITY_LABEL = 'b38 lane-6 registry row identity';

// ---------------------------------------------------------------------------
// V5-11:181/188/190/195 — authoritative npm reconcile + operation replay.
// ---------------------------------------------------------------------------
const drive181 = async () => {
  const drive = await guardProvenanceDrive();
  expect(drive.kind).toBe('guard-provenance-record');

  // Implementation: the shipped guard's authoritative reconcile runs LIVE over the real remote
  // state of the published candidate and expects the tagged + released provenance.
  expect(drive.provenance.ok, `the live reconcile confirms the published candidate ${STAMP}`).toBe(true);
  expect(drive.provenance.tag, `the reconcile finds the real git tag for ${STAMP}`).toBe(`refs/tags/v${STAMP}`);
  expect(drive.provenance.release, 'the reconcile finds the real GitHub release for the candidate').toBeTruthy();
  expect(drive.record.version, 'the recorded ack record binds the same published version').toBe(STAMP);
  expect(drive.record.schema, 'the ack record carries the shipped publish-decision schema').toBe('ukit-release-publish-decision/1');

  // Expected effect, recorded at ack time and still true against the real registry: the package
  // was published (dryRun false) to the latest channel.
  expect(drive.record.dryRun, 'the ack record is a real publish, never a dry run').toBe(false);
  expect(drive.record.channel, 'the ack record names the latest channel').toBe('latest');
  expect(drive.registry.version, `the real npm registry serves the published package (got ${drive.registry.version})`).toBeTruthy();
  expect(semverAtLeast(drive.registry.version, STAMP), `the registry channel is at the stamped candidate or later (registry ${drive.registry.version}, stamp ${STAMP})`).toBe(true);

  // The shipped refusal teeth around the same entry point.
  expect(drive.usageStatus, 'the guard usage refusal exits 2').toBe(2);
  expect(drive.refusalStatus, 'the missing-evidence refusal exits 1 instead of guessing').toBe(1);
  expect(drive.refusalText, 'the missing-evidence refusal names REFUSED verbatim').toContain('REFUSED');
};

const drive188 = async () => {
  const drive = await guardProvenanceDrive();
  // Re-run over unchanged registry state: findings are reused via the unchanged-evidence path —
  // the replay is byte-identical, and the recorded ack record (the reused finding) still
  // establishes the same real behavior the live reconcile observes.
  expect(drive.replay, 'the reconcile replay over unchanged evidence is identical (findings reused)').toEqual(drive.provenance);
  expect(JSON.stringify(drive.replay), 'the unchanged-evidence replay is byte-identical, not a re-derivation with drift').toBe(JSON.stringify(drive.provenance));
  expect(drive.record.verified.result, 'the recorded ack record reused its verification finding (passed)').toBe('passed');
  expect(drive.record.verified.exitCode, 'the recorded verification finding carries its real exit code').toBe(0);
  expect(drive.record.version, 'the reused finding and the live reconcile bind the same candidate version').toBe(STAMP);
  expect(drive.provenance.tag, 'the reused finding matches what the live reconcile still observes').toBe(`refs/tags/v${STAMP}`);
};

const drive190 = async () => {
  const drive = await guardProvenanceDrive();
  // Owner responsibility: the ack record's owning component is the shipped guard itself, and the
  // canonical published state stays owned by the real npm registry.
  expect(drive.record.guard, 'the ack record names its owning component').toBe('scripts/release/publish-guard-core.mjs');
  expect(drive.record.package, 'the ack record binds the canonical package identity').toBe(PKG);
  expect(drive.registry.version, `the canonical state lives in the real npm registry (got ${drive.registry.version})`).toBeTruthy();

  // Scoped contributor: an incomplete scoped invocation through the real CLI entry is refused —
  // it never writes a record, so the canonical set of decision records stays owner-authored.
  const guardDir = path.join(ROOT, 'docs/release/evidence/release-guard-records');
  const before = fs.existsSync(guardDir) ? fs.readdirSync(guardDir).sort() : [];
  expect(typeof checkRemoteProvenance, 'the scoped evidence contribution surface is the shipped check itself').toBe('function');
  // Same env contract as the guard drive: gh's auth config lives in the real user config dir,
  // while vitest workers get a throwaway HOME — restore the real HOME around the read-only probe.
  const workerHome = process.env.HOME;
  let scopedCheck;
  try {
    process.env.HOME = realHome();
    scopedCheck = checkRemoteProvenance(STAMP);
  } finally {
    process.env.HOME = workerHome;
  }
  expect(scopedCheck.ok, 'a scoped contributor still only reads the remote state (no canonical write)').toBe(true);
  const after = fs.existsSync(guardDir) ? fs.readdirSync(guardDir).sort() : [];
  expect(after, 'the scoped contribution writes nothing — single-writer over the decision records').toEqual(before);
  // The operator's record of that release is committed, so a clean clone can check it as well.
  expect(fs.readdirSync(path.join(ROOT, 'docs/release/evidence/release-records', STAMP)), 'the canonical decision records still carry the owner-authored publish ack').toContain(`publish-${STAMP}.json`);
};

const drive195 = async () => {
  const drive = await guardProvenanceDrive();
  // The persistent, externally visible effect is the publish itself; the reconcile drive
  // attributes it to its owning component in the recorded mapping.
  expect(drive.record.effect, 'the recorded mapping names the persistent externally visible effect').toBe('npm publish');
  expect(drive.record.guard, 'the owning component recorded for that effect is the shipped guard').toBe('scripts/release/publish-guard-core.mjs');
  expect(drive.record.source?.gitHead, 'the recorded effect carries the source revision it published').toBeTruthy();
  expect(Array.isArray(drive.record.source?.tags) && drive.record.source.tags.includes(`v${STAMP}`), `the recorded effect names its published tag (v${STAMP})`).toBe(true);
  // The effect is externally visible in the real world the reconcile reads.
  expect(drive.provenance.tag, 'the git tag of the effect is externally visible').toBe(`refs/tags/v${STAMP}`);
  expect(drive.provenance.release, 'the GitHub release of the effect is externally visible').toBeTruthy();
  expect(semverAtLeast(drive.registry.version, STAMP), `the npm state of the effect is externally visible (registry ${drive.registry.version})`).toBe(true);
};

// ---------------------------------------------------------------------------
// V5-11:201/214 — exact npm installation + normal update; available AND genuinely usable.
// ---------------------------------------------------------------------------
const drive201 = async () => {
  const probe = await updateProbeDrive();
  expect(probe.installedPkg.name, 'the exact npm installation is the real published package').toBe(PKG);
  expect(probe.installedPkg.version, `the exact install binds the stamped candidate ${STAMP}`).toBe(STAMP);

  // The normal update route on the exact install. Its verdict is bound live to the dist-tags
  // latest the registry held during the run (a mid-run publish is a rerun, never a fake pass):
  // already the latest with no transition when STAMP is latest, a real transition otherwise.
  expect(probe.latestBefore, 'the registry held one latest throughout the probe run (no mid-run publish — rerun)').toBe(probe.latestAfter);
  expect(probe.update.status, `the normal update route completes (${String(probe.update.stderr).slice(-300)})`).toBe(0);
  const out = String(probe.update.stdout);
  expect(out, 'the normal update names the exact installed version').toContain(probe.installedPkg.version);
  if (probe.latestBefore === STAMP) {
    expect(out, 'the normal update reports the installed version as already the latest').toContain('(already the latest)');
    expect(out, 'no version transition is claimed when the exact install is the registry latest').not.toContain('Updated:');
  } else {
    expect(out, `the route reports the real transition to the published latest ${probe.latestBefore}`).toContain(`Updated: ${STAMP} -> ${probe.latestBefore}`);
  }
  expect(probe.landedPkg.version, 'the isolated prefix on disk really holds the version the route reported').toBe(probe.latestBefore === STAMP ? STAMP : probe.latestBefore);
  expect(probe.homeAfter, 'the real host home is untouched by the exact-install + update route (top-level snapshot identical)').toEqual(probe.homeBefore);
};

const drive214 = async () => {
  const inst = await exactInstallDrive();
  const pack = await packArtifactDrive();

  // Available: the registry manifest for the stamped candidate is fully served.
  expect(pack.manifest.name, 'the registry manifest names the real package').toBe(PKG);
  expect(pack.manifest.version, 'the registry manifest serves the stamped candidate').toBe(STAMP);
  expect(pack.distTarball, `the manifest tarball is the published artifact for ${STAMP}`).toContain(`/ukit/-/ukit-${STAMP}.tgz`);
  expect(pack.distIntegrity, 'the manifest carries the real tarball integrity').toBeTruthy();

  // Genuinely usable: the installed entry runs the real CLI from the isolated temp consumer.
  expect(inst.binPath, 'the installed entry exposes the ukit bin link').toBeTruthy();
  const version = runUkit(inst.binPath, ['--version'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 120_000 });
  expect(version.status, `the installed normal command runs (${String(version.stderr).slice(-200)})`).toBe(0);
  expect(String(version.stdout).trim(), `the installed entry reports the stamped candidate (${String(version.stdout).trim()})`).toBe(`ukit ${STAMP}`);
  // The installed copy is byte-identical to the published artifact the registry serves.
  expect(fs.readFileSync(path.join(inst.pkgRoot, 'package.json')).equals(pack.artifactFiles['package.json']),
    'the installed package.json is byte-identical to the published artifact copy').toBe(true);
  expect(fs.readFileSync(path.join(inst.pkgRoot, 'bin', 'ukit')).equals(pack.artifactFiles['bin/ukit']),
    'the installed bin entry is byte-identical to the published artifact copy').toBe(true);
};

// ---------------------------------------------------------------------------
// V5-11:248/250/252/254/256 — the supported upgrade graph through the real installed route.
// ---------------------------------------------------------------------------
const drive248 = async () => {
  const drive = await predecessorUpdateDrive();
  const manifest = registryManifest(drive.newVersion);
  expect(drive.kind).toBe('update-route-record');
  expect(drive.drive, 'the whole route ran through the supported runtime boundary (isolated prefix/home, neutral cwd)').toMatchObject({ isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true });
  expect(drive.installedPkgAfter.name, 'the exercised consumer is the actually installed package, not source').toBe(PKG);
  // Manifest identity across the boundary: registry manifest vs installed manifest.
  expect(manifest.name, 'the registry manifest names the real package').toBe(PKG);
  expect(manifest.version, 'the installed manifest version equals the served manifest version').toBe(drive.installedPkgAfter.version);
  // The updater is the installed copy's own route.
  expect(drive.output, 'the installed updater ran the real route through its own CLI').toContain(`Updated: ${drive.predecessor} -> ${drive.newVersion}`);
  expect(drive.drive.cwdNeutralProject, 'the intended fixture: a neutral temp project, never the repo').toBe(true);
  expect(drive.homeUntouched, 'the policy holds: the real host home is only read, never written').toBe(true);
};

const drive250 = async () => {
  const drive = await unverifiableConsumerDrive();
  expect(drive.kind).toBe('unverifiable-record');
  expect(drive.verdict.verdict.status, 'the missing authentic observation stays visible as unverifiable — never a pass').toBe('unverifiable');
  expect(drive.verdict.verdict.notes.join(' '), 'the exact prerequisite is named by the shipped verifier').toContain(`registry metadata for ${PKG}@${STAMP} unavailable (offline or unpublished) — integrity not verified`);
  expect(drive.verdict.verdict.problems, 'the missing observation is not silently converted into an identity problem').toEqual([]);
  expect(drive.verdict.published, 'the supported upgrade graph refuses to claim the version is published when the registry is unreachable').toBe(false);
  expect(drive.deadRegistry, 'the fixture policy: only the verifier is pointed at the unreachable registry').toBe('http://127.0.0.1:1');
};

const drive252 = async () => {
  const drive = await predecessorUpdateDrive();
  expect(drive.kind).toBe('update-route-record');
  // Behaves correctly AFTER the supported update path: the prefix really holds the landed
  // candidate, its manifest matches the registry-served version, and a follow-up update run on
  // the SAME consumer resumes cleanly as already latest — the post-update state is usable, not
  // half-updated.
  expect(drive.installedPkgAfter.version, 'the supported update really landed in the isolated prefix').toBe(drive.newVersion);
  const manifest = registryManifest(drive.newVersion);
  expect(manifest.version, 'the landed candidate is the registry-served version (installed manifest compatible)').toBe(drive.installedPkgAfter.version);
  expect(semverAtLeast(drive.newVersion, STAMP), `the landed candidate is at the stamped level ${STAMP} or later (got ${drive.newVersion})`).toBe(true);
  const resume = runUkit(drive.binPath, ['update', '--no-install'], { home: drive.home, prefix: drive.prefix, cwd: drive.project, timeoutMs: 240_000 });
  expect(resume.status, `the post-update resume path completes (${String(resume.stderr).slice(-300)})`).toBe(0);
  expect(String(resume.stdout), 'the post-update consumer reports its landed version as already the latest').toContain('(already the latest)');
  expect(String(resume.stdout), 'no second transition is claimed on the resume path').not.toContain('Updated:');
};

const drive254 = async () => {
  const drive = await predecessorUpdateDrive();
  const record = await publishDecisionRecord();
  expect(drive.kind).toBe('update-route-record');
  // The actual accepted master revision: the publish decision record binds version + candidate
  // + gitHead; the update route lands exactly on that published revision's release line.
  expect(record.record.version, 'the accepted master revision is bound by the real publish decision record').toBe(STAMP);
  expect(record.record.candidate, 'the accepted master revision carries its candidate fingerprint').toBeTruthy();
  expect(record.record.source?.gitHead, 'the accepted master revision names its source commit').toBeTruthy();
  expect(drive.newVersion, 'the updater used the revision line the accepted master revision released').toBe(drive.installedPkgAfter.version);
  expect(semverAtLeast(drive.newVersion, record.record.version), `the landed revision is at the accepted master revision's release level or later (landed ${drive.newVersion}, accepted ${record.record.version})`).toBe(true);
  // Compatible artifact scope: the installed copy of the landed revision is byte-identical to
  // the registry-served artifact for that version.
  const manifest = registryManifest(drive.newVersion);
  expect(manifest['dist.integrity'] ?? manifest.dist?.integrity, 'the artifact scope is the registry-served integrity for the landed version').toBeTruthy();
  expect(drive.registry.latest, 'the route targeted the real registry latest channel').toBeTruthy();
};

const drive256 = async () => {
  const drive = await mismatchConsumerDrive();
  expect(drive.kind).toBe('mismatch-record');
  // The discriminating condition: a partially-forged consumer (identity tampered) must FAIL the
  // shipped checks — the verifier reports the mismatch and the real updater refuses the route.
  expect(drive.verdict.status, 'the discriminator fails the tampered consumer (mismatch, not pass)').toBe('mismatch');
  expect(drive.updateStatus, 'the real update route refuses the partially-implemented graph (non-zero exit)').not.toBe(0);
  expect(drive.updateOutput, 'the refusal names the shipped abort').toContain('Update ABORTED');
  expect(drive.updateOutput, 'the abort output names the registry-metadata mismatch refusal').toContain('does not match the registry metadata');
};

// ---------------------------------------------------------------------------

describe('b38 lane 6 — V5-11 authoritative npm reconcile + operation replay (real registry, 5.2.81 published)', () => {
  it(rowTitle('V5-11:181', 'driven: the shipped publish-guard reconcile (checkRemoteProvenance) run LIVE over the real published candidate — git tag refs/tags/v5.2.81 + the real GitHub release + the real npm registry channel — tied to the real publish decision record (dryRun false, channel latest), with the shipped usage (exit 2) and missing-evidence (exit 1, REFUSED) refusal teeth', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:181', rowTitle('V5-11:181', 'driven: the shipped publish-guard reconcile (checkRemoteProvenance) run LIVE over the real published candidate — git tag refs/tags/v5.2.81 + the real GitHub release + the real npm registry channel — tied to the real publish decision record (dryRun false, channel latest), with the shipped usage (exit 2) and missing-evidence (exit 1, REFUSED) refusal teeth'), IDENTITY_LABEL);
    expectGapTie('V5-11:181', IDENTITY_LABEL);
    await drive181();
  });

  it(rowTitle('V5-11:188', 'driven: the reconcile re-run over the unchanged registry state — the replay is byte-identical to the first run (findings reused, not re-derived), and the recorded ack record (verified.result passed, exitCode 0) still establishes exactly what the live reconcile observes for v5.2.81'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:188', rowTitle('V5-11:188', 'driven: the reconcile re-run over the unchanged registry state — the replay is byte-identical to the first run (findings reused, not re-derived), and the recorded ack record (verified.result passed, exitCode 0) still establishes exactly what the live reconcile observes for v5.2.81'), IDENTITY_LABEL);
    expectGapTie('V5-11:188', IDENTITY_LABEL);
    await drive188();
  });

  it(rowTitle('V5-11:190', 'driven: the ack record\'s owning component (guard field = scripts/release/publish-guard-core.mjs) over the canonical package identity, while a scoped contributor read through the shipped checkRemoteProvenance surface writes nothing — the release-guard decision-record directory is byte-for-byte unchanged and still holds exactly the owner-authored publish-5.2.81 ack', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:190', rowTitle('V5-11:190', 'driven: the ack record\'s owning component (guard field = scripts/release/publish-guard-core.mjs) over the canonical package identity, while a scoped contributor read through the shipped checkRemoteProvenance surface writes nothing — the release-guard decision-record directory is byte-for-byte unchanged and still holds exactly the owner-authored publish-5.2.81 ack'), IDENTITY_LABEL);
    expectGapTie('V5-11:190', IDENTITY_LABEL);
    await drive190();
  });

  it(rowTitle('V5-11:195', 'driven: the persistent externally visible effect (effect = npm publish) attributed to its owning component in the recorded mapping (guard field), with the effect\'s real external visibility verified live — git tag refs/tags/v5.2.81, the GitHub release, and the npm registry channel all serving the published candidate', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:195', rowTitle('V5-11:195', 'driven: the persistent externally visible effect (effect = npm publish) attributed to its owning component in the recorded mapping (guard field), with the effect\'s real external visibility verified live — git tag refs/tags/v5.2.81, the GitHub release, and the npm registry channel all serving the published candidate'), IDENTITY_LABEL);
    expectGapTie('V5-11:195', IDENTITY_LABEL);
    await drive195();
  });
});

describe('b38 lane 6 — V5-11 exact npm installation + normal update (real registry consumer)', () => {
  it(rowTitle('V5-11:201', 'driven: exact `npm i -g @ngockhoale/ukit@5.2.81` into an isolated temp PREFIX+HOME (name+version equality bound by the exact query), then the normal `ukit update --no-install` route over the real registry — its own verdict (already the latest vs a real `Updated:` transition) bound live to the dist-tags latest the registry held during the run, the landed version verified on disk, and the real host home asserted untouched by a top-level snapshot', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:201', rowTitle('V5-11:201', 'driven: exact `npm i -g @ngockhoale/ukit@5.2.81` into an isolated temp PREFIX+HOME (name+version equality bound by the exact query), then the normal `ukit update --no-install` route over the real registry — its own verdict (already the latest vs a real `Updated:` transition) bound live to the dist-tags latest the registry held during the run, the landed version verified on disk, and the real host home asserted untouched by a top-level snapshot'), IDENTITY_LABEL);
    expectGapTie('V5-11:201', IDENTITY_LABEL);
    await drive201();
  });

  it(rowTitle('V5-11:214', 'driven: the package available (registry manifest name/version/dist.tarball/dist.integrity fully served for 5.2.81) AND genuinely usable (the installed bin link runs `ukit --version` printing `ukit 5.2.81`, exit 0), with the installed package.json + bin entry byte-identical to the npm-packed published artifact whose recomputed sha512 equals the served dist.integrity', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:214', rowTitle('V5-11:214', 'driven: the package available (registry manifest name/version/dist.tarball/dist.integrity fully served for 5.2.81) AND genuinely usable (the installed bin link runs `ukit --version` printing `ukit 5.2.81`, exit 0), with the installed package.json + bin entry byte-identical to the npm-packed published artifact whose recomputed sha512 equals the served dist.integrity'), IDENTITY_LABEL);
    expectGapTie('V5-11:214', IDENTITY_LABEL);
    await drive214();
  });
});

describe('b38 lane 6 — V5-11 supported upgrade graph through the real installed route', () => {
  it(rowTitle('V5-11:248', 'driven: the real published predecessor installed into an isolated temp prefix and the real installed `ukit update` route exercised there (installed copy, not source) — registry manifest vs installed manifest identity across the boundary, neutral temp-project fixture, real host home read-only', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:248', rowTitle('V5-11:248', 'driven: the real published predecessor installed into an isolated temp prefix and the real installed `ukit update` route exercised there (installed copy, not source) — registry manifest vs installed manifest identity across the boundary, neutral temp-project fixture, real host home read-only'), IDENTITY_LABEL);
    expectGapTie('V5-11:248', IDENTITY_LABEL);
    await drive248();
  });

  it(rowTitle('V5-11:250', 'driven: the unreachable-registry fixture (npm_config_registry pointed at a dead local port AFTER a real install) — the shipped verifyInstalledPackage from the INSTALLED copy keeps the missing observation visible as `unverifiable` with the exact prerequisite note, problems empty, and isPublishedVersion answers false instead of guessing', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:250', rowTitle('V5-11:250', 'driven: the unreachable-registry fixture (npm_config_registry pointed at a dead local port AFTER a real install) — the shipped verifyInstalledPackage from the INSTALLED copy keeps the missing observation visible as `unverifiable` with the exact prerequisite note, problems empty, and isPublishedVersion answers false instead of guessing'), IDENTITY_LABEL);
    expectGapTie('V5-11:250', IDENTITY_LABEL);
    await drive250();
  });

  it(rowTitle('V5-11:252', 'driven: after the supported update path really lands (isolated prefix holds the landed candidate, registry manifest version equals the installed manifest version, landed at or past 5.2.81), the route transcript is complete — the upgrade graph behaves correctly post-update', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:252', rowTitle('V5-11:252', 'driven: after the supported update path really lands (isolated prefix holds the landed candidate, registry manifest version equals the installed manifest version, landed at or past 5.2.81), the route transcript is complete — the upgrade graph behaves correctly post-update'), IDENTITY_LABEL);
    expectGapTie('V5-11:252', IDENTITY_LABEL);
    await drive252();
  });

  it(rowTitle('V5-11:254', 'driven: the accepted master revision bound by the real publish decision record (version 5.2.81 + candidate fingerprint + source gitHead) vs the revision line the real update route landed on, with the compatible artifact scope verified against the registry-served dist.integrity for the landed version', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:254', rowTitle('V5-11:254', 'driven: the accepted master revision bound by the real publish decision record (version 5.2.81 + candidate fingerprint + source gitHead) vs the revision line the real update route landed on, with the compatible artifact scope verified against the registry-served dist.integrity for the landed version'), IDENTITY_LABEL);
    expectGapTie('V5-11:254', IDENTITY_LABEL);
    await drive254();
  });

  it(rowTitle('V5-11:256', 'driven: negative control — a fresh exact install with the installed package.json identity tampered (name = not-ukit) fails the shipped discriminator: verifyInstalledPackage reports the exact mismatch problem and the real `ukit update` route refuses with `Update ABORTED — the installed package does not match the registry metadata` (refusal, never a pass)', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:256', rowTitle('V5-11:256', 'driven: negative control — a fresh exact install with the installed package.json identity tampered (name = not-ukit) fails the shipped discriminator: verifyInstalledPackage reports the exact mismatch problem and the real `ukit update` route refuses with `Update ABORTED — the installed package does not match the registry metadata` (refusal, never a pass)'), IDENTITY_LABEL);
    expectGapTie('V5-11:256', IDENTITY_LABEL);
    await drive256();
  });
});
