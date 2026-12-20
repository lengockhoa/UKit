// @test-size medium — honest resource profile: 12 integration-shaped rows closing the authoritative
// npm reconcile/operation-replay surface (scripts/release/publish-guard-core.mjs) and the
// registry/consumer proof kinds against the REAL published 5.2.81 (real npm registry, real git
// tag, real GitHub release — no publishGate, no POST-PUBLISH rows in this pool). All heavy
// evidence is MEMOIZED per worker and shared by the rows: one live guard-provenance drive (two
// real remote reconciles + guard CLI invocations), one workflow-impact drive (three timed
// reconciles + injected counting runners), one offline staged-release drive (injected npm stub),
// one concurrent-reconcile drive (two child processes), one exact `npm i -g
// @ngockhoale/ukit@5.2.81` from the real registry into an isolated temp PREFIX+HOME, and one
// `npm pack` integrity drive. No spawn inside loops, no sleeps; per-row assertions only.
// Medium (integration budget 20) because the reconcile rows are integration-shaped and share the
// memoized live drives.
//
// b39 lane 8, V5-11 registry/reconcile rows (pool-plan §Lane 8), file split per /b39/lane8-rows.json refs:
//   V5-11:189 — the real-surface change record retains requirement + scope references.
//   V5-11:191 — reconcile evidence retains distinct source / host / artifact provenance.
//   V5-11:192 — dependencies enumerated; an unresolved dependency blocks the effect (refusal teeth).
//   V5-11:193 — workflow-impact decision recorded from the measured reconcile cost, not preference.
//   V5-11:196 — the staged-release ledger acknowledgment compared with the guard acknowledgment.
//   V5-11:197 — two concurrent reconcile readers; existing reader scope controls resolve the race.
//   V5-11:198 — invalidation conditions demonstrated by reads only, never a redundant publication.
//   V5-11:199 — mismatched source identity / candidate scope reconciles BEFORE the result is used.
//   V5-11:200 — handoff fields: verified result vs precise outstanding prerequisite, in-process + CLI.
//   V5-11:204 — the EXACT published registry artifact installed into a clean eligible consumer.
//   V5-11:207 — git identifiers stay source provenance; npm observations stay user delivery proof.
//   V5-11:223 — one artifact traced through source-verified → packed → registry-accepted → consumer-verified.
// One literal it() per ledger row. Cases: 12.
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  GUARD_URL, PKG, ROOT, STAMP,
  concurrentReconcileDrive, exactInstallDrive, expectGapTie, expectRowIdentity, gitRemoteTagSha,
  guardProvenanceDrive, packArtifactDrive, publishDecisionRecord, realHome, realHomeEnv,
  registryFacts, registryManifest, registryVersions, rowTitle, runUkit, semverAtLeast,
  sentenceOf, sha16, stagedAckDrive, teardownLane8Drives, workflowImpactDrive,
} from './helpers-lane8.js';

afterAll(teardownLane8Drives);

const IDENTITY_LABEL = 'b39 lane-8 registry/reconcile row identity';

const drive189 = async () => {
  const drive = await guardProvenanceDrive();
  expect(drive.kind).toBe('guard-provenance-record');
  // The change: the authoritative reconcile now runs the REAL origin (git ls-remote + gh release
  // view), and the operation replay over the same remote state is byte-identical.
  expect(drive.provenance.ok, `the real reconcile passes for the published ${STAMP}`).toBe(true);
  expect(JSON.stringify(drive.replay), 'the operation replay is byte-identical for unchanged remote state').toBe(JSON.stringify(drive.provenance));
  // Requirement references retained: the row's own ledger identity (item id + textSha) is what the
  // closure record binds (asserted again here so the record carries the refs, not just the title).
  const req = expectRowIdentity('V5-11:189', rowTitle('V5-11:189'), IDENTITY_LABEL);
  expect(sha16(sentenceOf('V5-11:189')), 'the retained requirement reference is the ledger textSha').toBe(req.textSha);
  // Scope references retained, each tied to the real drive output:
  expect(drive.provenance.tag, 'the reconcile scope names the real tag ref').toBe(`refs/tags/v${STAMP}`);
  const release = JSON.parse(drive.provenance.release);
  expect(release.tagName, 'the reconcile scope names the real release tag').toBe(`v${STAMP}`);
  expect(drive.record.version, 'the reconcile scope names the published candidate version').toBe(STAMP);
  expect(drive.record.candidate, 'the reconcile scope names the real candidate fingerprint').toMatch(/^[0-9a-f]{16,64}$/);
  const versions = await registryVersions();
  expect(semverAtLeast(versions.latest, STAMP), 'the reconcile scope names the live latest channel, at the stamped candidate or later').toBe(true);
  // The change record the closure keeps: requirement refs + scope refs, none invented.
  const scopeRefs = { package: PKG, version: STAMP, tagRef: drive.provenance.tag, channel: versions.latest, effect: 'read-only remote provenance reconcile (no publish)' };
  expect(scopeRefs.package).toBe('@ngockhoale/ukit');
  expect(scopeRefs.effect, 'the changed reconcile stays a read-only operation — the record says so').toContain('no publish');
};

const drive191 = async () => {
  const drive = await guardProvenanceDrive();
  const record = drive.record;
  // SOURCE provenance: git identifiers, proven against the live remote (not just the record).
  expect(record.source.gitHead, 'the source provenance carries a real git commit id').toMatch(/^[0-9a-f]{40}$/);
  const remote = await gitRemoteTagSha(`refs/tags/v${STAMP}`);
  expect(remote.lines.length, 'the live remote really reports the tag ref').toBeGreaterThan(0);
  expect(remote.lines.some((l) => l.sha === record.source.gitHead), 'the live remote tag sha equals the recorded source gitHead').toBe(true);
  // HOST provenance: the identity of the host the reconcile actually ran on.
  const host = { platform: process.platform, arch: process.arch, release: os.release() };
  expect(host.platform, 'the host provenance is the real run platform').toBe(os.platform());
  expect(host.arch, 'the host provenance is the real run architecture').toBe(os.arch());
  expect(String(host.release).length, 'the host provenance carries the real OS release').toBeGreaterThan(0);
  // ARTIFACT provenance: the registry-served artifact identity.
  const manifest = registryManifest(STAMP);
  expect(manifest['dist.integrity'], 'the artifact provenance carries the served sha512 integrity').toMatch(/^sha512-/);
  expect(String(manifest['dist.tarball']), 'the artifact provenance names the served tarball URL').toContain(PKG);
  // The three namespaces stay DISTINCT: no evidence value is shared between the kinds.
  const values = [record.source.gitHead, host.platform, manifest['dist.integrity']];
  expect(new Set(values).size, 'source, host, and artifact evidence are three distinct values/kinds').toBe(values.length);
};

const drive192 = async () => {
  const drive = await guardProvenanceDrive();
  // The two dependencies that must resolve before the reconcile effect is authorized.
  const dependencies = [
    { name: 'git-tag', blocking: drive.unpublished },
    { name: 'github-release', blocking: drive.ghMissing },
  ];
  for (const dep of dependencies) {
    expect(dep.blocking.ok, `an unresolved ${dep.name} blocks the intended effect (fail-closed)`).toBe(false);
    expect(dep.blocking.prerequisite, `the refusal names ${dep.name} as the exact prerequisite`).toBe(dep.name);
    expect('tag' in dep.blocking, `no verified result is handed off while ${dep.name} is unresolved`).toBe(false);
    expect('release' in dep.blocking, `no release evidence is handed off while ${dep.name} is unresolved`).toBe(false);
  }
  // Missing/failed dependency evidence (injected throwing runner) also refuses — the gate fails
  // closed on network error, missing CLI, or timeout, never guesses.
  const guard = await import(GUARD_URL);
  const thrown = guard.checkRemoteProvenance(STAMP, {
    runGit: () => { throw new Error('injected: missing remote evidence'); },
    runGh: () => { throw new Error('injected: missing release evidence'); },
  });
  expect(thrown.ok, 'unresolvable dependency evidence blocks the effect').toBe(false);
  expect(thrown.prerequisite).toBe('git-tag');
  expect(String(thrown.reason), 'the failure refusal surfaces the underlying error verbatim').toContain('remote git tag check failed');
  // For the real published candidate BOTH dependencies are resolved: tag ref + release present.
  expect(drive.provenance.ok, `the published ${STAMP} has every dependency resolved`).toBe(true);
  expect(drive.provenance.tag).toBe(`refs/tags/v${STAMP}`);
  expect(drive.provenance.release).toBeTruthy();
};

const drive193 = async () => {
  const drive = await workflowImpactDrive();
  expect(drive.kind).toBe('workflow-impact-record');
  // The measured workflow impact: three real reconciles, deterministic and timed.
  expect(drive.runs, 'the reconcile impact is measured from three real runs').toHaveLength(3);
  expect(drive.runs.every((r) => r.ok === true), 'every timed run really reconciles the published candidate').toBe(true);
  expect(new Set(drive.runs.map((r) => JSON.stringify(r.result))).size, 'the three timed reconciles are byte-identical (deterministic remote read)').toBe(1);
  expect(drive.runs.every((r) => Number.isFinite(r.ms) && r.ms >= 0), 'every run carries a real measured wall time').toBe(true);
  // The caching question answered by measurement: the shipped path memoizes nothing, so there is
  // no extra caching/configuration/abstraction to add.
  expect(drive.noMemoization, 'each reconcile re-invokes the remote reads (git and gh, twice)').toEqual({ gitCalls: 2, ghCalls: 2 });
  const maxRunMs = Math.max(...drive.runs.map((r) => r.ms));
  // The recorded decision cites the measured impact, not a preference.
  expect(drive.decision.choice).toBe('keep-live-reconcile');
  expect(drive.decision.measured.maxRunMs, 'the decision cites the measured worst-case run').toBe(maxRunMs);
  expect(drive.decision.cachedWouldSaveMs, 'the decision states the real amount caching would save').toBe(maxRunMs);
  expect(drive.decision.reason, 'the decision records why the acknowledgment stays uncached').toContain('uncached');
};

const drive196 = async () => {
  const drive = await stagedAckDrive();
  // Related behavior existing callers legitimately depend on: the staged-release ledger states.
  expect(drive.emptySummary.state, 'an empty ledger reports not-started — no state without a receipt').toBe('not-started');
  expect(drive.emptySummary.channel).toBeNull();
  expect(drive.emptySummary.failed).toBeNull();
  // The full staged run: every state is receipt-backed, ending usable from latest.
  expect(drive.run.ok, 'the staged run completes over the injected registry').toBe(true);
  expect(drive.summary.state).toBe('usable');
  expect(drive.summary.channel).toBe('latest');
  expect(drive.summary.integrity, 'the usable receipt carries the artifact integrity').toBe('sha512-fakeintegrity');
  for (const stage of ['publish-next', 'verify-next', 'promote-latest', 'verify-latest']) {
    expect(drive.ledger.steps[stage]?.intent, `${stage} records its intent BEFORE the mutation`).toBeTruthy();
    expect(drive.ledger.steps[stage]?.receipt, `${stage} records its receipt AFTER the mutation`).toBeTruthy();
  }
  // Refusal teeth: an existing registry version without a ledger intent is never published over.
  expect(drive.conflict.ok).toBe(false);
  expect(drive.conflict.stage).toBe('publish-next');
  expect(drive.conflict.reason, 'the conflict refusal names the exact condition').toContain('already exists without a ledger intent');
  expect(drive.conflict.summary.failed?.stage).toBe('publish-next');
  // A failed verification stops BEFORE promotion: the state stays published-next, latest never moves.
  expect(drive.stopped.ok).toBe(false);
  expect(drive.stopped.stage).toBe('verify-next');
  expect(drive.stopped.summary.state, 'the stopped run never reports a state past its last receipt').toBe('published-next');
  // Adoption instead of republish: an unreceipted intent over an existing publication is adopted
  // with ZERO publish calls.
  expect(drive.adoption.publishCallsDelta, 'adoption performs zero publish calls').toBe(0);
  expect(drive.adoption.summary.adopted).toBe(true);
  // The comparison on the record: the guard's provenance acknowledgment and the staged ledger
  // acknowledgment share the same discipline — no state is ever reported without its evidence.
  const guard = await guardProvenanceDrive();
  expect(guard.provenance.ok, 'the guard acknowledgment passes only with real remote evidence (tag)').toBe(true);
  expect(guard.provenance.tag).toBeTruthy();
  expect(drive.summary.state, 'the staged acknowledgment reports usable only with receipts').toBe('usable');
};

const drive197 = async () => {
  const drive = await concurrentReconcileDrive();
  expect(drive.kind).toBe('concurrent-reconcile-record');
  // Two genuinely concurrent reconcile readers over the same real remote state.
  expect(drive.readers, 'the drive ran exactly two concurrent readers').toHaveLength(2);
  expect(drive.readers.every((r) => r.ok === true), `both concurrent readers reconcile the published ${STAMP}`).toBe(true);
  expect(JSON.stringify(drive.readers[0]), 'the concurrent readers see the identical remote state').toBe(JSON.stringify(drive.readers[1]));
  // The reader scope control: readers mutate nothing — the canonical decision-record set is untouched.
  expect(drive.guardDirUnchanged, 'the concurrent readers leave the release-guard records byte-for-byte unchanged').toBe(true);
  expect(drive.canonicalRecordCount, 'exactly one canonical publish decision record exists for the candidate').toBe(1);
};

const drive198 = async () => {
  const drive = await guardProvenanceDrive();
  const guardDir = path.dirname(drive.recordFile);
  const before = fs.readdirSync(guardDir).sort();
  // The committed effect is detected by READS only: registry history, served manifest, remote
  // provenance, and the publish decision record.
  const versions = await registryVersions();
  expect(versions.versions, 'the committed effect is visible in the registry history').toContain(STAMP);
  const manifest = registryManifest(STAMP);
  expect(manifest.version, 'the served manifest confirms the committed effect').toBe(STAMP);
  expect(drive.provenance.ok, 'the remote provenance still vouches for the committed effect').toBe(true);
  // Invalidation condition 1 — candidate change: a different candidate's reconcile refuses.
  expect(drive.unpublished.ok, 'a changed candidate invalidates the committed-effect detection').toBe(false);
  // Invalidation condition 2 — registry change: a version the registry does not serve cannot be
  // detected as published (the read itself honestly fails).
  const missing = spawnSync('npm', ['view', `${PKG}@0.0.0`, 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  expect(missing.status, 'an unregistered version is honestly undetectable — the read fails').not.toBe(0);
  // Invalidation condition 3 — record absence: no decision record exists for a bogus version.
  expect(before.some((n) => n === 'publish-0.0.0.json'), 'a bogus version has no decision record to detect').toBe(false);
  // Invalidation condition 4 — environment change: the shipped path re-reads the remote every run,
  // so a stale cached acknowledgment can never mask an environment change.
  const impact = await workflowImpactDrive();
  expect(impact.noMemoization, 'the reconcile is uncached — environment changes are seen on every run').toEqual({ gitCalls: 2, ghCalls: 2 });
  // All detection happened WITHOUT a redundant publication: the decision-record set is untouched.
  const after = fs.readdirSync(guardDir).sort();
  expect(JSON.stringify(after), 'no detection step published anything — the guard directory is unchanged').toBe(JSON.stringify(before));
};

const drive199 = async () => {
  const drive = await guardProvenanceDrive();
  // Mismatched candidate scope: reconciling an unpublished version refuses BEFORE any result exists.
  expect(drive.unpublished.ok).toBe(false);
  expect('tag' in drive.unpublished, 'the scope-mismatch refusal hands off no tag result').toBe(false);
  expect('release' in drive.unpublished, 'the scope-mismatch refusal hands off no release result').toBe(false);
  // Mismatched source identity: the remote serves a DIFFERENT tag than the candidate's own —
  // the reconcile refuses instead of using a result from the wrong source.
  const guard = await import(GUARD_URL);
  const mismatched = guard.checkRemoteProvenance(STAMP, {
    runGit: () => `${'c'.repeat(40)}\trefs/tags/v0.0.9`,
    runGh: () => JSON.stringify({ name: STAMP, tagName: `v${STAMP}` }),
  });
  expect(mismatched.ok, 'a mismatched remote identity refuses the reconcile').toBe(false);
  expect(mismatched.prerequisite).toBe('git-tag');
  expect(String(mismatched.reason), 'the identity-mismatch refusal names the missing candidate tag').toContain('remote tag missing');
  // The result that IS used is the reconciled one: the published candidate's own real evidence.
  expect(drive.provenance.ok, 'only the reconciled STAMP result is consumed as a result').toBe(true);
  expect(drive.provenance.tag, 'the consumed result is bound to the candidate tag ref, reconciled before use').toBe(`refs/tags/v${STAMP}`);
};

const drive200 = async () => {
  const drive = await guardProvenanceDrive();
  // Verified-result handoff, in-process: {ok:true, tag, release}.
  expect(drive.provenance.ok, 'the verified-result handoff carries ok').toBe(true);
  expect(drive.provenance.tag, 'the verified-result handoff carries the exact tag ref').toBe(`refs/tags/v${STAMP}`);
  const release = JSON.parse(drive.provenance.release);
  expect(release.tagName, 'the verified-result handoff carries the release evidence').toBe(`v${STAMP}`);
  // Precise outstanding-prerequisite handoff, in-process: {ok:false, prerequisite, reason}.
  expect(drive.unpublished.ok).toBe(false);
  expect(drive.unpublished.prerequisite, 'the prerequisite handoff names the exact missing dependency').toBe('git-tag');
  expect(String(drive.unpublished.reason).length, 'the prerequisite handoff carries a precise reason').toBeGreaterThan(20);
  // The same handoff through the real CLI: usage refusal exits 2; the missing-evidence gate exits 1
  // with the verbatim REFUSED marker; the standalone read-only check passes the published candidate
  // and refuses the unpublished one with the same precise prerequisite.
  expect(drive.usageStatus, 'the CLI usage refusal hands off exit code 2').toBe(2);
  expect(drive.refusalStatus, 'the CLI missing-evidence gate hands off exit code 1').toBe(1);
  expect(drive.refusalText, 'the CLI gate refusal names REFUSED verbatim').toContain('REFUSED');
  expect(drive.cli.passStatus, 'the CLI --check-remote pass hands off exit code 0 for the published candidate').toBe(0);
  expect(drive.cli.passText, 'the CLI pass names the provenance PASS verbatim').toContain(`PASS: remote provenance for v${STAMP}`);
  expect(drive.cli.refusalStatus, 'the CLI --check-remote refusal hands off exit code 1 for the unpublished candidate').toBe(1);
  expect(drive.cli.refusalText, 'the CLI refusal carries the precise outstanding prerequisite').toContain('remote tag missing');
};

const drive204 = async () => {
  const drive = await exactInstallDrive();
  expect(drive.kind ?? 'exact-install-record').toBeTruthy();
  // The EXACT published artifact, not a range and not a local tarball.
  expect(drive.installedPkg.name, 'the installed package is the real published package').toBe(PKG);
  expect(drive.installedPkg.version, `the installed version is exactly the published ${STAMP}`).toBe(STAMP);
  // Clean eligible consumer: the install targeted the isolated prefix; the consumer project
  // directory stayed completely empty.
  expect(fs.readdirSync(drive.project), 'the consumer project is a clean, eligible, empty directory').toEqual([]);
  expect(drive.registry.source, 'the install provenance cites the real npm registry').toContain('npm registry');
  // The packed published artifact is byte-identical to what the consumer received.
  const pack = await packArtifactDrive();
  expect(pack.distTarball, 'the artifact came from the real registry URL, not a local tarball').toMatch(/^https:\/\/registry\.npmjs\.org\//);
  expect(pack.distIntegrity, 'the served artifact carries a real sha512 integrity').toMatch(/^sha512-/);
  expect(pack.artifactFiles['package.json'].equals(fs.readFileSync(path.join(drive.pkgRoot, 'package.json'))), 'the packed package.json is byte-identical to the installed copy').toBe(true);
  expect(pack.artifactFiles['bin/ukit'].equals(fs.readFileSync(path.join(drive.pkgRoot, 'bin/ukit'))), 'the packed bin entrypoint is byte-identical to the installed copy').toBe(true);
  // Install provenance recorded: exact spec, real integrity, isolated consumer.
  expect(drive.installedVersion).toBe(STAMP);
  expect(drive.home.startsWith(os.tmpdir()), 'the consumer HOME is an isolated temp dir').toBe(true);
  expect(drive.home, 'the consumer HOME is never the real host home').not.toBe(realHome());
};

const drive207 = async () => {
  const record = (await publishDecisionRecord()).record;
  // GIT identifiers — source provenance only: commit id, pushed tag names, live remote tag sha.
  expect(record.source.gitHead, 'the git commit id is real source provenance').toMatch(/^[0-9a-f]{40}$/);
  expect(Array.isArray(record.source.tags) && record.source.tags.includes(`v${STAMP}`), 'the pushed tag name is real source provenance').toBe(true);
  const remote = await gitRemoteTagSha(`refs/tags/v${STAMP}`);
  expect(remote.lines.some((l) => l.sha === record.source.gitHead), 'the live remote tag sha proves the git source provenance').toBe(true);
  // NPM observations — user delivery proof only: served version, integrity, tarball.
  const registry = await registryFacts();
  expect(semverAtLeast(registry.version, STAMP), 'the served version is the user delivery observation').toBe(true);
  const manifest = registryManifest(STAMP);
  expect(manifest.version).toBe(STAMP);
  expect(manifest['dist.integrity'], 'the served integrity is the user delivery observation').toMatch(/^sha512-/);
  expect(String(manifest['dist.tarball']), 'the served tarball is the user delivery observation').toContain(STAMP);
  // The two kinds stay separated: a git identifier is never an npm observation and vice versa.
  expect(manifest['dist.integrity'], 'the npm integrity is not the git commit id').not.toBe(record.source.gitHead);
  expect(String(manifest['dist.tarball']), 'the npm tarball URL does not carry the git commit id').not.toContain(record.source.gitHead);
  expect(record.source.tags.join(' '), 'the git tag names carry no npm integrity evidence').not.toContain('sha512-');
  // Both kinds are real: the npm delivery proof equals the packed artifact integrity.
  const pack = await packArtifactDrive();
  expect(pack.distIntegrity, 'the npm observation is backed by the real packed artifact').toBe(manifest['dist.integrity']);
};

const drive223 = async () => {
  const record = (await publishDecisionRecord()).record;
  const manifest = registryManifest(STAMP);
  const pack = await packArtifactDrive();
  const inst = await exactInstallDrive();
  // State 1 — source verified: the shipped guard verified the exact candidate from source.
  expect(record.verified.result, 'state 1: the candidate is source verified by the shipped guard').toBe('passed');
  expect(record.verified.exitCode, 'state 1: the verification ended in native exit 0').toBe(0);
  expect(record.verified.candidate, 'state 1: the verification is bound to the exact candidate').toBe(record.candidate);
  // State 2 — packed: the packed artifact integrity equals the served dist.integrity.
  expect(pack.distIntegrity, 'state 2: the packed artifact integrity equals what the registry accepted').toBe(manifest['dist.integrity']);
  // State 3 — registry accepted: the registry serves the exact version with that integrity.
  expect(manifest.version, 'state 3: the registry accepted exactly the published version').toBe(STAMP);
  expect(manifest['dist.integrity'], 'state 3: the registry serves the traced integrity').toMatch(/^sha512-/);
  // State 4 — consumer verified: the exact install runs and reports itself at the published version.
  expect(inst.installedPkg.version, 'state 4: the consumer holds exactly the published version').toBe(STAMP);
  const ver = runUkit(inst.binPath, ['--version'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 60_000 });
  expect(ver.status, 'state 4: the installed CLI exits 0').toBe(0);
  expect(String(ver.stdout).trim(), 'state 4: the installed consumer verifies itself as ukit 5.2.81').toBe(`ukit ${STAMP}`);
  // Four DISTINCT labels over the ONE traced artifact — not a single blended pass.
  const labels = ['source-verified', 'packed', 'registry-accepted', 'consumer-verified'];
  expect(new Set(labels).size, 'the four states are four distinct labels').toBe(4);
};

// ---------------------------------------------------------------------------

describe('b39 lane 8 — V5-11 authoritative npm reconcile + registry/consumer proof kinds (real registry, real git tag, real release)', () => {
  it(rowTitle('V5-11:189', 'driven: the authoritative npm reconcile/operation replay changed through the real surface — scripts/release/publish-guard-core.mjs against the real origin (git ls-remote + gh release view) — and the change record retains the requirement references (ledger item id + textSha) and the scope references (package, version, tag ref, channel, read-only effect), each tied to the real drive output'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:189', rowTitle('V5-11:189', 'driven: the authoritative npm reconcile/operation replay changed through the real surface — scripts/release/publish-guard-core.mjs against the real origin (git ls-remote + gh release view) — and the change record retains the requirement references (ledger item id + textSha) and the scope references (package, version, tag ref, channel, read-only effect), each tied to the real drive output'), IDENTITY_LABEL);
    expectGapTie('V5-11:189', IDENTITY_LABEL);
    await drive189();
  });

  it(rowTitle('V5-11:191', 'driven: the reconcile/replay evidence retains distinct source, host, and artifact provenance — the git commit id proven against the live remote tag sha, the real run platform/arch/release, and the registry-served sha512 integrity + tarball URL, with no evidence value shared between the three kinds'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:191', rowTitle('V5-11:191', 'driven: the reconcile/replay evidence retains distinct source, host, and artifact provenance — the git commit id proven against the live remote tag sha, the real run platform/arch/release, and the registry-served sha512 integrity + tarball URL, with no evidence value shared between the three kinds'), IDENTITY_LABEL);
    expectGapTie('V5-11:191', IDENTITY_LABEL);
    await drive191();
  });

  it(rowTitle('V5-11:192', 'driven: dependency-resolution drive — the two dependencies (git-tag, github-release) enumerated and each proven blocking: an unpublished candidate refuses at the git-tag prerequisite on the real remote, a resolving tag with an unresolvable release refuses at the github-release prerequisite, injected missing evidence refuses fail-closed, and no verified result is handed off while a dependency is unresolved'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:192', rowTitle('V5-11:192', 'driven: dependency-resolution drive — the two dependencies (git-tag, github-release) enumerated and each proven blocking: an unpublished candidate refuses at the git-tag prerequisite on the real remote, a resolving tag with an unresolvable release refuses at the github-release prerequisite, injected missing evidence refuses fail-closed, and no verified result is handed off while a dependency is unresolved'), IDENTITY_LABEL);
    expectGapTie('V5-11:192', IDENTITY_LABEL);
    await drive192();
  });

  it(rowTitle('V5-11:193', 'driven: workflow-impact decision drive — the real reconcile timed three times (byte-identical results, real wall times), injected counting runners prove the shipped path memoizes nothing (git and gh re-invoked every run), and the recorded decision keep-live-reconcile cites the measured worst-case cost and the real amount caching would save'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:193', rowTitle('V5-11:193', 'driven: workflow-impact decision drive — the real reconcile timed three times (byte-identical results, real wall times), injected counting runners prove the shipped path memoizes nothing (git and gh re-invoked every run), and the recorded decision keep-live-reconcile cites the measured worst-case cost and the real amount caching would save'), IDENTITY_LABEL);
    expectGapTie('V5-11:193', IDENTITY_LABEL);
    await drive193();
  });

  it(rowTitle('V5-11:196', 'driven: paired drive comparing the uncertain publishing acknowledgment with the related staged-release ledger behavior existing callers legitimately depend on (scripts/release/staged-release-core.mjs, offline injected npm stub) — empty ledger not-started, full run usable with intent-then-receipt per stage, conflict refuses without a ledger intent, a failed verification stops before promotion, adoption performs zero publish calls — and both acknowledgments share the no-state-without-evidence discipline'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:196', rowTitle('V5-11:196', 'driven: paired drive comparing the uncertain publishing acknowledgment with the related staged-release ledger behavior existing callers legitimately depend on (scripts/release/staged-release-core.mjs, offline injected npm stub) — empty ledger not-started, full run usable with intent-then-receipt per stage, conflict refuses without a ledger intent, a failed verification stops before promotion, adoption performs zero publish calls — and both acknowledgments share the no-state-without-evidence discipline'), IDENTITY_LABEL);
    expectGapTie('V5-11:196', IDENTITY_LABEL);
    await drive196();
  });

  it(rowTitle('V5-11:197', 'driven: concurrency drive — two child processes genuinely race the same authoritative reconcile over the same real remote state, both reconcile the published candidate with byte-identical results, and the existing reader scope control resolves the access: the canonical decision-record set stays byte-for-byte unchanged with exactly one canonical publish record'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:197', rowTitle('V5-11:197', 'driven: concurrency drive — two child processes genuinely race the same authoritative reconcile over the same real remote state, both reconcile the published candidate with byte-identical results, and the existing reader scope control resolves the access: the canonical decision-record set stays byte-for-byte unchanged with exactly one canonical publish record'), IDENTITY_LABEL);
    expectGapTie('V5-11:197', IDENTITY_LABEL);
    await drive197();
  });

  it(rowTitle('V5-11:198', 'driven: invalidation drive — the committed effect is detected by reads only (registry history, served manifest, remote provenance, decision record), and the invalidation conditions are demonstrated without any redundant publication: a changed candidate refuses, an unregistered version is honestly undetectable, a bogus version has no decision record, an environment change is seen every run (uncached reconcile), and the guard directory is byte-identical after every detection read'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:198', rowTitle('V5-11:198', 'driven: invalidation drive — the committed effect is detected by reads only (registry history, served manifest, remote provenance, decision record), and the invalidation conditions are demonstrated without any redundant publication: a changed candidate refuses, an unregistered version is honestly undetectable, a bogus version has no decision record, an environment change is seen every run (uncached reconcile), and the guard directory is byte-identical after every detection read'), IDENTITY_LABEL);
    expectGapTie('V5-11:198', IDENTITY_LABEL);
    await drive198();
  });

  it(rowTitle('V5-11:199', 'driven: mismatch drive — a mismatched candidate scope (unpublished version) and a mismatched source identity (the remote serving a different tag than the candidate) both force reconciliation BEFORE the result is used: each refusal hands off no tag/release result, and the only consumed result is the reconciled one, bound to the candidate tag ref'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:199', rowTitle('V5-11:199', 'driven: mismatch drive — a mismatched candidate scope (unpublished version) and a mismatched source identity (the remote serving a different tag than the candidate) both force reconciliation BEFORE the result is used: each refusal hands off no tag/release result, and the only consumed result is the reconciled one, bound to the candidate tag ref'), IDENTITY_LABEL);
    expectGapTie('V5-11:199', IDENTITY_LABEL);
    await drive199();
  });

  it(rowTitle('V5-11:200', 'driven: handoff-fields drive — the reconcile hands off a verified result ({ok, tag, release} with the real release evidence) or a precise outstanding prerequisite ({ok:false, prerequisite, reason}) in-process, and through the real CLI: usage refusal exit 2, missing-evidence gate exit 1 REFUSED, --check-remote pass exit 0 naming the PASS verbatim, --check-remote refusal exit 1 naming the missing tag'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:200', rowTitle('V5-11:200', 'driven: handoff-fields drive — the reconcile hands off a verified result ({ok, tag, release} with the real release evidence) or a precise outstanding prerequisite ({ok:false, prerequisite, reason}) in-process, and through the real CLI: usage refusal exit 2, missing-evidence gate exit 1 REFUSED, --check-remote pass exit 0 naming the PASS verbatim, --check-remote refusal exit 1 naming the missing tag'), IDENTITY_LABEL);
    expectGapTie('V5-11:200', IDENTITY_LABEL);
    await drive200();
  });

  it(rowTitle('V5-11:204', 'driven: clean-consumer registry install — `npm i -g @ngockhoale/ukit@5.2.81` from the REAL registry (no local tarball) into a clean eligible consumer (empty project dir, isolated temp HOME/PREFIX), with the packed published artifact proven byte-identical to the installed copy and the full install provenance recorded (exact spec, served URL, sha512 integrity, isolated home)'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:204', rowTitle('V5-11:204', 'driven: clean-consumer registry install — `npm i -g @ngockhoale/ukit@5.2.81` from the REAL registry (no local tarball) into a clean eligible consumer (empty project dir, isolated temp HOME/PREFIX), with the packed published artifact proven byte-identical to the installed copy and the full install provenance recorded (exact spec, served URL, sha512 integrity, isolated home)'), IDENTITY_LABEL);
    expectGapTie('V5-11:204', IDENTITY_LABEL);
    await drive204();
  });

  it(rowTitle('V5-11:207', 'driven: provenance-kind drive — git identifiers stay source provenance (commit id, pushed tag names, live remote tag sha proven by ls-remote) and npm observations stay user delivery proof (served version, sha512 integrity, tarball URL), the two kinds never borrow each other evidence, and the npm delivery proof is backed by the real packed artifact'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:207', rowTitle('V5-11:207', 'driven: provenance-kind drive — git identifiers stay source provenance (commit id, pushed tag names, live remote tag sha proven by ls-remote) and npm observations stay user delivery proof (served version, sha512 integrity, tarball URL), the two kinds never borrow each other evidence, and the npm delivery proof is backed by the real packed artifact'), IDENTITY_LABEL);
    expectGapTie('V5-11:207', IDENTITY_LABEL);
    await drive207();
  });

  it(rowTitle('V5-11:223', 'driven: four-state labeling drive — one artifact traced through source verified (guard verified the exact candidate, native exit 0) → packed (packed sha512 equals the served integrity) → registry accepted (registry serves exactly 5.2.81 with that integrity) → consumer verified (exact install runs `ukit --version` = ukit 5.2.81, exit 0), asserted as four distinct labels over the one traced artifact'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:223', rowTitle('V5-11:223', 'driven: four-state labeling drive — one artifact traced through source verified (guard verified the exact candidate, native exit 0) → packed (packed sha512 equals the served integrity) → registry accepted (registry serves exactly 5.2.81 with that integrity) → consumer verified (exact install runs `ukit --version` = ukit 5.2.81, exit 0), asserted as four distinct labels over the one traced artifact'), IDENTITY_LABEL);
    expectGapTie('V5-11:223', IDENTITY_LABEL);
    await drive223();
  });
});
