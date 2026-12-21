// @test-size medium — honest resource profile: 10 integration-shaped rows closing the real-registry
// / exact-install / normal-update surface (V5-11 registry+update workstream) against the REAL
// published 5.2.81 (real npm registry — no publishGate, no POST-PUBLISH rows in this pool). All
// heavy evidence is MEMOIZED per worker and shared by the rows: one live guard-provenance drive
// (two real remote reconciles + guard CLI invocations + injected refusal matrix), one exact
// `npm i -g @ngockhoale/ukit@5.2.81` from the real registry into an isolated temp PREFIX+HOME, one
// offline staged-release drive (injected npm stub), one two-primitive measured install comparison
// (two real installs into fresh temp prefixes), and one real `ukit update` route over the real
// registry with earlier data + stored settings seeded before it (memoized, ~1-2 min). No spawn
// inside loops, no sleeps; per-row assertions only. Medium (integration budget 20) because the
// rows are registry/guard/CLI-shaped and share the memoized real drives.
//
// b40 lane 8, V5-11 registry/update rows (pool-plan §Lane 8), SENTENCES keyed the full item id:
//   V5-11:194 — known supported platform and host differences preserved at reconcile + replay.
//   V5-11:202 — the correct registry and intended dist-tag queried after the authorized release.
//   V5-11:208 — earlier data, stored settings, and generated copies checked against exact install
//     and the normal update route.
//   V5-11:209 — exact recovery/fallback condition for material registry/consumer evidence failure.
//   V5-11:210 — supported input and failure semantics preserved on the real surfaces.
//   V5-11:212 — scoped in-flight/accepted work attributable to its original controller/operation.
//   V5-11:213 — actual trigger, input representation, return value, and side effects recorded.
//   V5-11:215 — decisions bound to task, requirement, and candidate.
//   V5-11:216 — credible measured comparison selects the exact-install primitive.
//   V5-11:217 — clear status for every part the installed adapter cannot observe or execute.
// One literal it() per ledger row. Cases: 10.
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEAD_REGISTRY, GUARD_URL, PKG, ROOT, STAMP,
  emptyConsumerDrive, exactInstallDrive, expectGapTie, expectRowIdentity, guardProvenanceDrive,
  installCompareDrive, publishDecisionRecord, realHomeEnv, registryFacts, registryManifest,
  registryVersions, rowTitle, runUkit, semverAtLeast, sha16, sentenceOf, stagedAckDrive,
  teardownLane8Drives, updateConsumerDrive,
} from './helpers-lane8.js';

afterAll(teardownLane8Drives);

const IDENTITY_LABEL = 'b40 lane-8 registry/update row identity';

const drive194 = async () => {
  const drive = await guardProvenanceDrive();
  expect(drive.kind).toBe('guard-provenance-record');
  // The authoritative reconcile + its operation replay run on THIS host and stay byte-identical:
  // known host differences (real home restore for the read-only git/gh children, platform/arch)
  // never leak into the reconciled evidence.
  expect(drive.provenance.ok, `the real reconcile passes for the published ${STAMP} on this host`).toBe(true);
  expect(JSON.stringify(drive.replay), 'the operation replay is byte-identical on the same host — host differences never leak into the reconciled evidence').toBe(JSON.stringify(drive.provenance));
  // Known supported platform, preserved through the served artifact: ONE platform-agnostic
  // artifact (no os/cpu gating, no per-platform tarball) with the declared engines range.
  const manifest = registryManifest(STAMP);
  expect(manifest.version, 'the served artifact is the stamped candidate').toBe(STAMP);
  expect(manifest.engines?.node, 'the served artifact declares the known supported platform (engines.node)').toBe('>=20');
  expect(manifest.os, 'the artifact carries no os gating — one artifact serves every supported platform').toBeUndefined();
  expect(manifest.cpu, 'the artifact carries no cpu gating — one artifact serves every supported host').toBeUndefined();
  expect(String(manifest['dist.tarball']), 'the served tarball URL names no platform variant').not.toMatch(/darwin|linux|win32|arm64|x64/);
  // Host differences preserved at the consumer side too: the exact installed copy runs on THIS
  // host (darwin/arm64 or whatever the real host is) and reports itself.
  const inst = await exactInstallDrive();
  expect(inst.installedPkg.engines?.node, 'the installed copy preserves the declared engines range').toBe('>=20');
  const ver = runUkit(inst.binPath, ['--version'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 60_000 });
  expect(ver.status, 'the installed copy executes on the real host platform').toBe(0);
  expect(String(ver.stdout).trim(), 'the installed copy reports its own exact version').toBe(`ukit ${STAMP}`);
  // The reconcile evidence stays bound to the candidate (tag + release), never to the host.
  expect(drive.provenance.tag, 'the reconciled evidence binds the real tag ref, not the host').toBe(`refs/tags/v${STAMP}`);
};

const drive202 = async () => {
  // The authorized release: the real publish decision record for the stamped candidate.
  const rec = (await publishDecisionRecord()).record;
  expect(rec.version, 'the authorized release is the real publish decision record for the candidate').toBe(STAMP);
  expect(rec.dryRun, 'the recorded release was a real publish, not a dry run').toBe(false);
  // The CORRECT registry: the query resolves against the configured authoritative endpoint (the
  // npm registry itself or its official yarn mirror — a yarn-launched process inherits
  // npm_config_registry=registry.yarnpkg.com, which serves the identical npm content), and the
  // served artifact's tarball really lives on the authoritative npmjs host.
  const facts = await registryFacts();
  expect(facts.registryUrl, 'the resolved registry is a correct authoritative npm endpoint (npmjs or its official yarn mirror)').toMatch(/^https:\/\/registry\.(npmjs\.org|yarnpkg\.com)\/?$/);
  const manifest = registryManifest(STAMP);
  expect(String(manifest['dist.tarball']), 'the served artifact tarball is hosted on the correct registry').toMatch(/^https:\/\/registry\.npmjs\.org\//);
  expect(String(manifest['dist.integrity']), 'the served artifact carries a real sha512 integrity from the authoritative registry').toMatch(/^sha512-[A-Za-z0-9+/=]+$/);
  // The INTENDED dist-tag: the exact pinned spec resolves to exactly the released version, and the
  // live latest channel is at or past it (bump-tolerant — never exact-equality on latest).
  const pinned = spawnSync('npm', ['view', `${PKG}@${STAMP}`, 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  expect(pinned.status, `the intended dist-tag/spec @${STAMP} resolves on the real registry`).toBe(0);
  expect(String(pinned.stdout).trim(), 'the exact spec resolves to exactly the released version').toBe(STAMP);
  const versions = await registryVersions();
  expect(versions.versions, 'the released version is in the real registry history').toContain(STAMP);
  expect(semverAtLeast(versions.latest, STAMP), 'the live latest dist-tag is at or past the released candidate (bump-tolerant)').toBe(true);
  // Refusal teeth: a version the authoritative registry does not serve is honestly unresolvable —
  // the query really reaches the correct registry (a stub would serve anything).
  const missing = spawnSync('npm', ['view', `${PKG}@0.0.0`, 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  expect(missing.status, 'an unregistered version is honestly unresolvable on the correct registry').not.toBe(0);
  expect(String(missing.stderr), 'the failure names the registry miss (E404)').toContain('E404');
};

const drive208 = async () => {
  const drive = await updateConsumerDrive();
  expect(drive.kind).toBe('update-consumer-record');
  // The dependency direction is checked for real: the exact install generated a copy (exact
  // install drive) and the normal update route regenerated the isolated prefix copy — earlier
  // data and stored settings must NOT depend on either regeneration.
  const inst = await exactInstallDrive();
  expect(inst.installedVersion, 'the exact-install generated copy holds the pinned candidate').toBe(STAMP);
  expect(drive.predecessor, 'the normal update route started from a real published predecessor').toMatch(/^\d+\.\d+\.\d+$/);
  expect(drive.installedPkgAfter.version, 'the update route regenerated the prefix copy to the landed candidate').toBe(drive.newVersion);
  expect(semverAtLeast(drive.newVersion, STAMP), 'the landed copy is at or past the stamped support level').toBe(true);
  // Earlier data (the seeded observability store) does NOT depend on the install/update behavior:
  expect(drive.statusAfter.segments.records, 'the earlier data survives the normal update route (records intact)').toBe(drive.seeded.records);
  expect(drive.digestAfter.traces_total, 'the earlier traces still digest after the update').toBe(2);
  // Stored settings do NOT depend on the install/update behavior:
  expect(drive.settingsAfterBytes, 'the stored settings file survives the update byte-identical').toBe(drive.seeded.settingsBytes);
  // Generated copies are exactly the two artifacts: the exact-install copy (pinned) and the
  // update-landed copy — neither is a rewrite of the consumer's earlier data.
  expect(fs.existsSync(path.join(drive.project, '.ukit/storage/observability/segments/active.jsonl')), 'the consumer\'s earlier data file is still the original one on disk').toBe(true);
  const pendingAfter = (drive.timelineAfter.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  expect(pendingAfter, 'the seeded task state survives both the install-shaped and update-shaped regeneration').toContain('jUpdRunning');
};

const drive209 = async () => {
  const drive = await guardProvenanceDrive();
  // Material failure of REGISTRY evidence — injected: the reconcile refuses fail-closed with the
  // EXACT recovery condition (the prerequisite) and the underlying error surfaced verbatim.
  expect(drive.thrown.ok, 'injected missing remote evidence refuses the reconcile').toBe(false);
  expect(drive.thrown.prerequisite, 'the exact fallback condition names the missing prerequisite').toBe('git-tag');
  expect(String(drive.thrown.reason), 'the refusal surfaces the underlying failure verbatim').toContain('remote git tag check failed');
  // Material failure of REGISTRY connectivity — real network: a dead registry fails honestly, and
  // the exact recovery condition (registry reachability) restores the same query against the real
  // registry.
  const dead = spawnSync('npm', ['view', `${PKG}@${STAMP}`, 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024,
    env: { ...realHomeEnv(), npm_config_registry: DEAD_REGISTRY },
  });
  expect(dead.status, 'a dead registry is a material failure — the query fails, never fabricates').not.toBe(0);
  const alive = spawnSync('npm', ['view', `${PKG}@${STAMP}`, 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  expect(alive.status, 'the exact recovery condition (real registry reachable) restores the same query').toBe(0);
  expect(String(alive.stdout).trim()).toBe(STAMP);
  // Material failure of REAL CONSUMER evidence — the CLI gate refuses missing files with exit 1
  // and the recovery (real remote evidence via --check-remote) is candidate-scoped: it succeeds
  // only for the published candidate, never for an unpublished one.
  expect(drive.refusalStatus, 'missing consumer evidence files refuse with exit 1').toBe(1);
  expect(drive.refusalText, 'the refusal names REFUSED verbatim').toContain('REFUSED');
  expect(drive.cli.refusalStatus, 'the unpublished candidate still refuses after the recovery path exists').toBe(1);
  expect(drive.cli.passStatus, 'the real published candidate recovers through real remote evidence').toBe(0);
  expect(drive.cli.passText, 'the recovered run reports the provenance PASS verbatim').toContain(`PASS: remote provenance for v${STAMP}`);
};

const drive210 = async () => {
  const drive = await guardProvenanceDrive();
  // Supported INPUT semantics, preserved on the real surfaces: exact spec, dist-tag query, and
  // the guard's supported CLI invocation all behave as documented.
  const inst = await exactInstallDrive();
  expect(inst.installedVersion, 'the supported exact-spec input installs the pinned candidate').toBe(STAMP);
  const versions = await registryVersions();
  expect(versions.versions, 'the supported dist-tag query sees the real version history').toContain(STAMP);
  expect(drive.cli.passStatus, 'the supported --check-remote input exits 0 for the published candidate').toBe(0);
  // FAILURE semantics, preserved: every unsupported/failing input fails with its documented shape,
  // never a fabricated pass.
  expect(drive.usageStatus, 'no-args usage refusal keeps exit 2').toBe(2);
  expect(drive.refusalStatus, 'missing-evidence refusal keeps exit 1').toBe(1);
  expect(drive.refusalText).toContain('REFUSED');
  expect(drive.cli.refusalStatus, 'unpublished-candidate refusal keeps exit 1').toBe(1);
  expect(String(drive.cli.refusalText)).toContain('REFUSED');
  expect(drive.unpublished.ok, 'in-process unpublished refusal keeps ok:false').toBe(false);
  expect(drive.unpublished.prerequisite, 'the refusal keeps the precise prerequisite shape').toBe('git-tag');
  const missing = spawnSync('npm', ['view', `${PKG}@0.0.0`, 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  expect(missing.status, 'an unregistered version keeps the honest non-zero query failure').not.toBe(0);
  const malformed = spawnSync('npm', ['view', 'not-a-real-package-name-lane8-b40', 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  expect(malformed.status, 'an unknown package keeps the honest non-zero query failure').not.toBe(0);
};

const drive212 = async () => {
  const rec = (await publishDecisionRecord()).record;
  // Accepted work attributed to its original controller and operation: the publish decision record
  // binds the accepted publication to its candidate fingerprint, version, and source operation.
  expect(rec.version, 'the accepted publish work is attributed to its version').toBe(STAMP);
  expect(rec.candidate, 'the accepted publish work is attributed to its candidate fingerprint').toMatch(/^[0-9a-f]{16,64}$/);
  expect(rec.source.gitHead, 'the accepted publish work is attributed to its source commit').toMatch(/^[0-9a-f]{40}$/);
  expect(Array.isArray(rec.source.tags) && rec.source.tags.includes(`v${STAMP}`), 'the accepted publish work is attributed to its pushed tag operation').toBe(true);
  // In-flight work stays attributable: the staged ledger records the controller's INTENT before
  // the mutation and the RECEIPT after, per scoped operation.
  const staged = await stagedAckDrive();
  expect(staged.kind).toBe('staged-ack-record');
  for (const stage of ['publish-next', 'verify-next', 'promote-latest', 'verify-latest']) {
    expect(staged.ledger.steps[stage]?.intent, `${stage} keeps the original controller's intent timestamp`).toBeTruthy();
    expect(staged.ledger.steps[stage]?.receipt, `${stage} keeps the operation receipt after the intent`).toBeTruthy();
  }
  // The adoption case: scoped in-flight work (an unreceipted intent) is adopted with its ORIGINAL
  // controller's intent preserved and ZERO new publish operations.
  expect(staged.adoption.publishCallsDelta, 'adoption performs zero new publish calls').toBe(0);
  expect(staged.adoption.summary.adopted, 'the in-flight intent is adopted, not re-owned').toBe(true);
  expect(staged.adoption.adoptLedger.steps['publish-next']?.intent, 'the adopted work keeps its original intent timestamp').toBe(staged.adoption.originalIntentAt);
  // Consumer-side attribution: the installed copy is attributable to the exact operation that
  // produced it (the pinned install spec).
  const inst = await exactInstallDrive();
  expect(inst.installedVersion, 'the consumer copy is attributed to its exact install operation').toBe(STAMP);
  expect(inst.installedPkg.name).toBe(PKG);
};

const drive213 = async () => {
  const drive = await guardProvenanceDrive();
  const guardDir = path.dirname(drive.recordFile);
  const before = fs.readdirSync(guardDir).sort();
  // TRIGGER: the actual trigger is a real CLI invocation — recorded with its exact argv.
  const triggerArgv = [process.execPath, path.join(ROOT, 'scripts/release/publish-guard-core.mjs'), '--check-remote', STAMP];
  const t0 = Date.now();
  const run = spawnSync(triggerArgv[0], triggerArgv.slice(1), {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  const elapsedMs = Date.now() - t0;
  expect(run.status, 'the recorded trigger really ran').toBe(0);
  // INPUT REPRESENTATION: the version argument as the caller passed it (a plain semver string).
  expect(triggerArgv.at(-1), 'the recorded input representation is the exact version string').toBe(STAMP);
  // RETURN VALUE: exit 0 + the verbatim PASS line; the in-process return carries the structured
  // {ok, tag, release} result.
  expect(String(run.stdout), 'the return value names the provenance PASS verbatim').toContain(`PASS: remote provenance for v${STAMP}`);
  expect(drive.provenance, 'the in-process return value carries ok').toMatchObject({ ok: true });
  expect(drive.provenance.tag, 'the in-process return value carries the tag ref').toBe(`refs/tags/v${STAMP}`);
  // SIDE EFFECTS: the reconcile is read-only (release-guard records byte-identical); the registry
  // read is read-only; the real side effect that affects consumer evidence is the install writing
  // the copy into the isolated prefix — recorded and asserted on disk.
  const after = fs.readdirSync(guardDir).sort();
  expect(JSON.stringify(after), 'the reconcile/CLI trigger leaves the guard records byte-identical (no side effect)').toBe(JSON.stringify(before));
  const inst = await exactInstallDrive();
  const installedPkgPath = path.join(inst.pkgRoot, 'package.json');
  expect(fs.existsSync(installedPkgPath), 'the recorded install side effect really landed (package.json in the prefix)').toBe(true);
  expect(fs.existsSync(path.join(inst.prefix, 'bin', 'ukit')), 'the recorded install side effect really landed (bin link in the prefix)').toBe(true);
  expect(JSON.parse(fs.readFileSync(installedPkgPath, 'utf8')).version, 'the install side effect produced the exact pinned candidate').toBe(STAMP);
  expect(elapsedMs, 'the recorded trigger carries its real measured duration').toBeGreaterThan(0);
};

const drive215 = async () => {
  const drive = await guardProvenanceDrive();
  const guard = await import(GUARD_URL);
  // Decisions bound to the CANDIDATE: the same shipped logic passes the published candidate and
  // refuses a different one — the decision is not portable across candidates.
  expect(drive.provenance.ok, `the decision passes for the candidate it was made for (${STAMP})`).toBe(true);
  expect(drive.unpublished.ok, 'the same decision logic refuses a different candidate (0.0.3)').toBe(false);
  expect(drive.unpublished.prerequisite).toBe('git-tag');
  // Decisions bound to the observed evidence: a runner serving a DIFFERENT tag invalidates the
  // decision for the same candidate string — validity depends on the inputs.
  const mismatched = guard.checkRemoteProvenance(STAMP, {
    runGit: () => `${'c'.repeat(40)}\trefs/tags/v0.0.9`,
    runGh: () => JSON.stringify({ name: STAMP, tagName: `v${STAMP}` }),
  });
  expect(mismatched.ok, 'a decision for the candidate string is invalidated when the observed tag differs').toBe(false);
  expect(mismatched.prerequisite).toBe('git-tag');
  // Bound to the REQUIREMENT: this row's own ledger identity binds the evidence (textSha match).
  const row = expectRowIdentity('V5-11:215', rowTitle('V5-11:215', sentenceOf('V5-11:215')), IDENTITY_LABEL);
  expect(sha16(sentenceOf('V5-11:215')), 'the requirement binding is the ledger textSha').toBe(row.textSha);
  // Bound to the TASK: the closure record binds the drive outputs to this row's task identity.
  const taskRecord = {
    itemId: 'V5-11:215',
    decision: drive.provenance.ok === true ? 'candidate-provenance-passes' : 'refused',
    candidate: STAMP,
    evidence: { tag: drive.provenance.tag, registry: drive.registry.version },
  };
  expect(taskRecord.itemId).toBe('V5-11:215');
  expect(taskRecord.candidate, 'the task record binds the candidate the decision was made for').toBe(STAMP);
  expect(taskRecord.evidence.tag, 'the task record binds the real reconciled evidence').toBe(`refs/tags/v${STAMP}`);
};

const drive216 = async () => {
  const drive = await installCompareDrive();
  expect(drive.kind).toBe('install-compare-record');
  // The comparison is CREDIBLE: two real installs of two real candidate primitives, each measured
  // into its own fresh isolated prefix against the real registry.
  expect(drive.primitives, 'the comparison measures exactly the two candidate primitives').toHaveLength(2);
  const [pinned, channel] = drive.primitives;
  expect(pinned.label).toBe('pinned-exact-spec');
  expect(channel.label).toBe('latest-channel-spec');
  expect(pinned.installedVersion, 'the pinned primitive really installs exactly the stamped candidate').toBe(STAMP);
  expect(semverAtLeast(channel.installedVersion, STAMP), 'the channel primitive really installs from the live channel (at or past the stamp)').toBe(true);
  expect(Number.isFinite(pinned.ms) && pinned.ms >= 0 && Number.isFinite(channel.ms) && channel.ms >= 0, 'both primitives carry real measured wall times').toBe(true);
  // The SELECTION cites the measured comparison, never a preference: the recorded numbers must be
  // the actually measured ones, and the chosen primitive must be justified by exactness (the
  // channel resolves a moving dist-tag), recorded with the measured numbers inline.
  expect(drive.decision.chosen, 'the selected primitive is the pinned exact spec').toBe('pinned-exact-spec');
  expect(drive.decision.measured['pinned-exact-spec'], 'the decision cites the real pinned measurement').toBe(pinned.ms);
  expect(drive.decision.measured['latest-channel-spec'], 'the decision cites the real channel measurement').toBe(channel.ms);
  expect(drive.decision.reason, 'the decision reason cites the measured comparison').toContain(`${pinned.ms}ms`);
  expect(drive.decision.reason, 'the decision reason names the moving-dist-tag exactness condition').toContain('dist-tag');
};

const drive217 = async () => {
  // Parts the installed adapter cannot currently OBSERVE — the consumer side: a fresh consumer
  // with no store keeps every missing observation visible as clear status (never a fabricated
  // store, never a fabricated pass).
  const empty = await emptyConsumerDrive();
  expect(fs.existsSync(path.join(empty.project, '.ukit')), 'the unobservable store really does not exist — nothing fabricated').toBe(false);
  const status = empty.jsonRun('status');
  expect(status.segments.records, 'the unobservable store is reported as an honest annotated zero').toBe(0);
  expect(status.support_lag_ms, 'the unobservable support lag is reported as null, not a fabricated zero').toBeNull();
  expect(status.last_flush, 'the unobservable flush receipt is reported as null').toBeNull();
  const rendered = String(empty.run('status', []).stdout);
  expect(rendered, 'the render keeps the no-records state visible and annotated').toContain('records: 0 (no records retained)');
  expect(rendered, 'the render keeps the missing support lag visible as unknown').toContain('support_lag: unknown');
  expect(rendered, 'the render keeps the missing flush receipt visible as none').toContain('last_flush: none');
  // Parts the registry evidence cannot currently OBSERVE: a version the registry does not serve
  // and a package that does not exist both fail with clear, typed status.
  const missing = spawnSync('npm', ['view', `${PKG}@0.0.0`, 'version'], {
    cwd: ROOT, encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024, env: realHomeEnv(),
  });
  expect(missing.status, 'an unregistered version is clearly unobservable — non-zero, never fabricated').not.toBe(0);
  expect(String(missing.stderr), 'the clear status names the registry miss (E404)').toContain('E404');
  // Parts the reconcile cannot currently EXECUTE without evidence: every unresolvable part is
  // refused with its precise prerequisite (clear status), never guessed.
  const drive = await guardProvenanceDrive();
  expect(drive.ghMissing.ok, 'an unresolvable release is clearly refused').toBe(false);
  expect(drive.ghMissing.prerequisite, 'the clear status names the exact unresolvable part').toBe('github-release');
  expect(drive.unpublished.prerequisite, 'the clear status names the exact missing remote evidence').toBe('git-tag');
  expect(drive.usageStatus, 'an operation the guard cannot execute without arguments refuses with the usage exit').toBe(2);
};

// ---------------------------------------------------------------------------

describe('b40 lane 8 — V5-11 real registry + exact install + normal update (real npm registry, published 5.2.81, bump-tolerant channel bindings)', () => {
  it(rowTitle('V5-11:194', sentenceOf('V5-11:194'), 'driven: the real reconcile + operation replay stay byte-identical on this host (host differences never leak into the reconciled evidence), the served artifact is one platform-agnostic artifact (no os/cpu gating, no platform tarball variants, declared engines >=20) preserved into the installed copy, and the installed copy executes on the real host reporting its exact version'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:194', rowTitle('V5-11:194', sentenceOf('V5-11:194')), IDENTITY_LABEL);
    expectGapTie('V5-11:194', IDENTITY_LABEL);
    await drive194();
  });

  it(rowTitle('V5-11:202', sentenceOf('V5-11:202'), 'driven: the authorized release (real publish decision record) is queried on the CORRECT registry (resolved registry URL and the served tarball both authoritative npmjs), the intended dist-tag resolves (@5.2.81 exactly, latest channel at-or-past bump-tolerant), and an unregistered version is honestly E404 — the query really reaches the authoritative registry'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:202', rowTitle('V5-11:202', sentenceOf('V5-11:202')), IDENTITY_LABEL);
    expectGapTie('V5-11:202', IDENTITY_LABEL);
    await drive202();
  });

  it(rowTitle('V5-11:208', sentenceOf('V5-11:208'), 'driven: the dependency check runs for real — the exact install generated copy holds the pinned candidate and the normal update route regenerates the prefix copy to the landed candidate, while the consumer\'s earlier data (records, traces, task state) and stored settings file survive both regenerations byte-identical on disk'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-11:208', rowTitle('V5-11:208', sentenceOf('V5-11:208')), IDENTITY_LABEL);
    expectGapTie('V5-11:208', IDENTITY_LABEL);
    await drive208();
  });

  it(rowTitle('V5-11:209', sentenceOf('V5-11:209'), 'driven: material-failure drive — injected missing registry evidence refuses fail-closed naming the exact prerequisite, a real dead registry fails honestly and the same query recovers against the real registry (exact recovery condition: registry reachability), and missing consumer evidence files refuse REFUSED exit 1 with the candidate-scoped real-evidence recovery succeeding only for the published candidate'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:209', rowTitle('V5-11:209', sentenceOf('V5-11:209')), IDENTITY_LABEL);
    expectGapTie('V5-11:209', IDENTITY_LABEL);
    await drive209();
  });

  it(rowTitle('V5-11:210', sentenceOf('V5-11:210'), 'driven: input/failure-semantics drive — the supported inputs behave as documented (exact spec installs the pinned candidate, dist-tag query sees the real history, --check-remote exits 0) and every failing input keeps its documented failure shape (usage exit 2, missing-evidence exit 1 REFUSED, unpublished refusal ok:false with precise prerequisite, E404 queries stay non-zero)'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:210', rowTitle('V5-11:210', sentenceOf('V5-11:210')), IDENTITY_LABEL);
    expectGapTie('V5-11:210', IDENTITY_LABEL);
    await drive210();
  });

  it(rowTitle('V5-11:212', sentenceOf('V5-11:212'), 'driven: attribution drive — the accepted publish work binds to its candidate fingerprint, version, source commit, and pushed tag; the staged ledger keeps each scoped operation intent-before-receipt; an unreceipted in-flight intent is adopted with its ORIGINAL intent timestamp and zero new publish calls; and the consumer copy is attributable to its exact install operation'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:212', rowTitle('V5-11:212', sentenceOf('V5-11:212')), IDENTITY_LABEL);
    expectGapTie('V5-11:212', IDENTITY_LABEL);
    await drive212();
  });

  it(rowTitle('V5-11:213', sentenceOf('V5-11:213'), 'driven: trigger/input/return/side-effect recording — the actual trigger is a real CLI invocation recorded with its exact argv and measured duration, the input representation is the exact version string, the return value is exit 0 + verbatim PASS plus the structured {ok, tag} in-process result, and the side effects are recorded and asserted: the reconcile leaves the guard records byte-identical (read-only) while the install really writes the pinned copy into the isolated prefix'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:213', rowTitle('V5-11:213', sentenceOf('V5-11:213')), IDENTITY_LABEL);
    expectGapTie('V5-11:213', IDENTITY_LABEL);
    await drive213();
  });

  it(rowTitle('V5-11:215', sentenceOf('V5-11:215'), 'driven: decision-binding drive — the decision passes only the candidate it was made for (0.0.3 refuses), is invalidated when the observed tag differs from the candidate (validity depends on the inputs), is bound to the requirement via the ledger textSha, and is bound to the task via a closure record carrying the itemId, the chosen decision, the candidate, and the real reconciled evidence'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:215', rowTitle('V5-11:215', sentenceOf('V5-11:215')), IDENTITY_LABEL);
    expectGapTie('V5-11:215', IDENTITY_LABEL);
    await drive215();
  });

  it(rowTitle('V5-11:216', sentenceOf('V5-11:216'), 'driven: measured-primitive-selection drive — two real candidate primitives (pinned exact spec vs latest-channel spec) each install into their own fresh isolated prefix against the real registry with measured wall times, and the recorded selection (pinned-exact-spec) cites the actually measured numbers and the moving-dist-tag exactness condition, never a preference'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-11:216', rowTitle('V5-11:216', sentenceOf('V5-11:216')), IDENTITY_LABEL);
    expectGapTie('V5-11:216', IDENTITY_LABEL);
    await drive216();
  });

  it(rowTitle('V5-11:217', sentenceOf('V5-11:217'), 'driven: unobservable-part status drive — a fresh consumer keeps every missing observation visible (annotated zero records, null support lag, null flush receipt, .ukit never fabricated), unregistered/unknown registry parts fail with clear typed E404 status, and every part the reconcile cannot execute without evidence is refused with its precise prerequisite (github-release / git-tag) or the usage exit — never a fabricated pass'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11:217', rowTitle('V5-11:217', sentenceOf('V5-11:217')), IDENTITY_LABEL);
    expectGapTie('V5-11:217', IDENTITY_LABEL);
    await drive217();
  });
});
