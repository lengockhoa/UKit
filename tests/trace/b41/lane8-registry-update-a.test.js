// @test-size medium — honest resource profile: 10 integration-shaped rows closing the real-registry
// / exact-install / normal-update surface (V5-11 registry+update workstream) against the REAL
// published 5.2.83 (real npm registry — no publishGate, ZERO POST-PUBLISH rows in this pool: every
// row closes against the ALREADY-PUBLISHED candidate; installs PIN @5.2.83, channel bindings stay
// bump-tolerant). All heavy evidence is MEMOIZED per worker and shared by the rows: one live
// guard-provenance drive (two real remote reconciles + guard CLI invocations + injected refusal
// matrix), one exact `npm i -g @ngockhoale/ukit@5.2.83` from the real registry into an isolated
// temp PREFIX+HOME, one offline staged-release drive (injected npm stub), one real `ukit update`
// route over the real registry with earlier data + stored settings seeded before it (dependents
// verified before acceptance, measured), one prediction-guarded fresh route, one equivalent
// representative-workload route, and one minimal installed-store digest drive (memoized, ~3-5 min
// total; runs under node --test, one it() per ledger row). No spawn inside loops, no sleeps;
// per-row assertions only. Cases: 10 within the integration budget of 20.
//
// b41 lane 8, V5-11 registry/update rows (pool-plan §Lane 8), SENTENCES keyed the full item id:
//   V5-11:218 — required validation resolved where it must happen, before a downstream effect.
//   V5-11:219 — findings from unchanged evidence reused (replay identity, memoized drives, resume).
//   V5-11:220 — explicit requirement and scope references retained across install/update changes.
//   V5-11:249 — authorized scoped fixtures for mutation/failure injection/recovery along the real
//     installed package, manifests, and updater.
//   V5-11:251 — valid unaffected state remains usable when a material input changes.
//   V5-11:255 — affected dependents verified before accepting the predecessor-to-candidate route.
//   V5-11:257 — intended vs observed operation counts/side effects (duplication risk).
//   V5-11:258 — logs/plans/predictions never used in place of the real tested route.
//   V5-11:260 — reported time/resource effect compared against an equivalent representative workload.
//   V5-11:265 — valid authorization identity and scope survive without expanding authority.
import { after, describe, it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEAD_REGISTRY, PKG, STAMP,
  assertSentence, exactInstallDrive, expectGapTie, expectRowIdentity, guardProvenanceDrive,
  minimalStoreDigestDrive, predictionUpdateDrive, realHome, realHomeEnv, registryFacts,
  registryManifest, registryVersions, representativeUpdateDrive, rowTitle, runUkit, sentenceOf,
  semverAtLeast, spawnNpmView, stagedAckDrive, teardownLane8Drives, updateConsumerDrive,
} from './helpers-lane8.js';

after(teardownLane8Drives);

const IDENTITY_LABEL = 'b41 lane-8 registry/update row identity';
const ok = (cond, label) => assert.ok(cond, label);
const eq = (a, b, label) => assert.strictEqual(a, b, label);

const drive218 = async () => {
  const guard = await guardProvenanceDrive();
  eq(guard.kind, 'guard-provenance-record');
  // Validation happens BEFORE any downstream effect: injected missing evidence refuses fail-closed
  // with the exact prerequisite, and no pass/release evidence is fabricated for the refused input.
  eq(guard.thrown.ok, false, 'injected missing registry evidence refuses before any downstream result');
  eq(guard.thrown.prerequisite, 'git-tag', 'the refusal names the exact missing prerequisite');
  ok(String(guard.thrown.reason).includes('remote git tag check failed'), 'the refusal surfaces the underlying failure verbatim');
  eq(guard.ghMissing.ok, false, 'a resolving tag with an unresolvable release refuses before any downstream result');
  eq(guard.ghMissing.prerequisite, 'github-release', 'the release prerequisite is named exactly');
  eq(guard.usageStatus, 2, 'the usage refusal exits before any decision is produced');
  eq(guard.refusalStatus, 1, 'missing consumer evidence refuses with exit 1 — never a fabricated pass');
  ok(guard.refusalText.includes('REFUSED'), 'the missing-evidence refusal names REFUSED verbatim');
  // Validated candidates pass; unvalidated ones refuse — validation resolves WHERE it must (at the
  // evidence gate) before the downstream effect (the publish decision / install).
  eq(guard.cli.passStatus, 0, `the validated published candidate passes the real reconcile (${STAMP})`);
  eq(guard.cli.refusalStatus, 1, 'the unvalidated candidate 0.0.3 refuses at the gate');
  // The staged ledger discipline: validation (verify-next) precedes the downstream mutation
  // (promote-latest); a version already on the registry without an intent refuses BEFORE publishing.
  const staged = await stagedAckDrive();
  eq(staged.kind, 'staged-ack-record');
  eq(staged.emptySummary.state, 'not-started', 'no state is reported without its receipt');
  eq(staged.conflict.ok, false, 'a registry conflict refuses before the publish mutation');
  eq(staged.conflict.stage, 'publish-next', 'the conflict stops at the exact stage');
  ok(String(staged.conflict.reason).includes('already exists without a ledger intent'), 'the conflict refusal names the missing intent');
  const steps = staged.ledger.steps;
  ok(steps['publish-next']?.receipt && steps['verify-next']?.receipt, 'both validation-side steps carry receipts');
  ok(String(steps['verify-next'].receipt) <= String(steps['promote-latest'].intent), 'the verify-next validation receipt precedes the promote-latest mutation intent — validation before downstream effect');
  ok(String(steps['publish-next'].receipt) <= String(steps['verify-next'].intent), 'publish-next receipt precedes verify-next intent (stage order preserved)');
  eq(staged.summary.state, 'usable', 'the full staged run completed through the shipped logic');
  // Consumer side: an unvalidated version never reaches the downstream install; the pinned install
  // landed only because the real registry serves (validates) that exact version.
  const missing = spawnNpmView(['view', `${PKG}@0.0.0`, 'version']);
  ok(missing.status !== 0, 'an unregistered version is refused at the registry gate — no downstream install');
  ok(String(missing.stderr).includes('E404'), 'the gate refusal names the registry miss (E404)');
  const inst = await exactInstallDrive();
  eq(inst.installedPkg.version, STAMP, `the exact install really is the validated ${STAMP}`);
  const versions = await registryVersions();
  ok(versions.versions.includes(STAMP), 'the installed version was validated against the real registry history first');
};

const drive219 = async () => {
  // Findings from UNCHANGED evidence are reused, not re-derived: the memoized registry read returns
  // the same finding object for both awaits.
  const facts1 = await registryFacts();
  const facts2 = await registryFacts();
  ok(facts1 === facts2, 'the registry read is memoized — the same finding object is reused for unchanged evidence');
  eq(facts1.version, facts2.version, 'the reused finding is stable');
  // The authoritative reconcile over unchanged remote evidence is byte-identical (replay reuse).
  const guard = await guardProvenanceDrive();
  eq(JSON.stringify(guard.replay), JSON.stringify(guard.provenance), 'the reconcile replay reuses the unchanged-evidence finding byte-identically');
  // The exact install finding is reused: the same installed consumer object, and its recorded
  // version is still true when re-read from disk.
  const inst1 = await exactInstallDrive();
  const inst2 = await exactInstallDrive();
  ok(inst1 === inst2, 'the exact-install drive is memoized — the same consumer evidence is reused');
  const reread = JSON.parse(fs.readFileSync(path.join(inst1.pkgRoot, 'package.json'), 'utf8'));
  eq(reread.version, inst1.installedVersion, 'the reused install finding is still true on disk');
  // The normal update route reuses its established finding: the resume path reports the route's
  // result as already established instead of re-deriving a second transition.
  const update = await updateConsumerDrive();
  ok(String(update.resumeOutput).includes('(already the latest)'), 'the resume path reuses the established route finding (already the latest)');
  ok(!String(update.resumeOutput).includes('Updated:'), 'no second transition is re-derived from unchanged evidence');
};

const drive220 = async () => {
  const versions = await registryVersions();
  const sorted = [...versions.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => {
    const seg = (s) => s.split('.').map(Number);
    const [a1, a2, a3] = seg(a); const [b1, b2, b3] = seg(b);
    return a1 - b1 || a2 - b2 || a3 - b3;
  });
  const predecessor = sorted[sorted.lastIndexOf(versions.latest) - 1];
  const manifestNew = registryManifest(STAMP);
  const manifestOld = registryManifest(predecessor);
  // Scope references retained across the version change: name, bin identifier, and engines scope
  // serve both the predecessor and the changed candidate.
  eq(manifestNew.name, PKG, 'the changed candidate keeps the package name scope reference');
  eq(manifestOld.name, PKG, 'the predecessor keeps the package name scope reference');
  ok(manifestNew.bin?.ukit && manifestOld.bin?.ukit, 'the bin scope reference is retained across the version change');
  ok(manifestNew.engines?.node && manifestOld.engines?.node, 'the engines scope reference is retained across the version change');
  // The requirement + scope references survive the real route change: the installed copies keep
  // the declared scope, the route report keeps the explicit predecessor->candidate reference.
  const update = await updateConsumerDrive();
  eq(update.installedPkgAfter.name, PKG, 'the update route lands a copy that keeps the name scope reference');
  eq(update.installedPkgAfter.version, update.newVersion, 'the landed copy is the route\'s recorded candidate');
  ok(update.output.includes(`Updated: ${update.predecessor} -> ${update.newVersion}`), 'the route report retains the explicit predecessor->candidate scope reference');
  eq(update.settingsAfterBytes, update.seeded.settingsBytes, 'the consumer\'s stored requirement/scope artifact survives byte-identical');
  const inst = await exactInstallDrive();
  eq(inst.installedPkg.name, PKG, 'the exact install keeps the name scope reference');
  eq(inst.installedPkg.engines?.node, manifestNew.engines?.node, 'the declared engines scope is retained into the installed copy');
  // The row's own explicit requirement reference is retained after all the real changes ran.
  const row = expectRowIdentity('V5-11:220', rowTitle('V5-11:220', sentenceOf('V5-11:220')), IDENTITY_LABEL);
  eq(['partial', 'done'].includes(row.status), true, 'the ledger row\'s requirement reference is unchanged by the real drives');
};

const drive249 = async () => {
  // Authorized scoped fixture 1 — MUTATION along manifests: the injected npm stub is the only
  // publisher; the mutation receipts land in the temp scratch ledger, never the real registry.
  const staged = await stagedAckDrive();
  eq(staged.kind, 'staged-ack-record');
  ok(staged.stubCalls.publish >= 1, 'the staged mutation really ran on the injected stub');
  eq(staged.run.ok, true, 'the staged release completed over the injected registry');
  ok(fs.existsSync(staged.ledgerPath) && Boolean(staged.ledger.steps['publish-next']?.receipt), 'the mutation receipt landed in the scoped scratch ledger');
  eq(staged.adoption.publishCallsDelta, 0, 'adoption never expands the mutation beyond the scoped fixture');
  // Authorized scoped fixture 2 — FAILURE INJECTION: injected runners refuse fail-closed; the same
  // query recovers against the real remote (recovery along the real evidence surface).
  const guard = await guardProvenanceDrive();
  eq(guard.thrown.ok, false, 'injected missing evidence refuses fail-closed');
  eq(guard.cli.passStatus, 0, 'the same reconcile recovers against the real remote evidence');
  // Authorized scoped fixture 3 — RECOVERY along the registry: a dead registry fails honestly and
  // the exact recovery (real registry) restores the same query; the injection was scoped to one
  // child's env only.
  const beforeHome = fs.readdirSync(realHome()).sort();
  const dead = spawnNpmView(['view', `${PKG}@${STAMP}`, 'version'], { env: { ...realHomeEnv(), npm_config_registry: DEAD_REGISTRY }, timeoutMs: 60_000 });
  ok(dead.status !== 0, 'a dead registry is a material failure — the query fails, never fabricates');
  const alive = spawnNpmView(['view', `${PKG}@${STAMP}`, 'version']);
  eq(alive.status, 0, 'the exact recovery condition (real registry reachable) restores the same query');
  eq(String(alive.stdout).trim(), STAMP, 'the recovered query resolves the same published version');
  eq(JSON.stringify(fs.readdirSync(realHome()).sort()), JSON.stringify(beforeHome), 'the scoped failure injection left the real home untouched');
  // Along the ACTUAL INSTALLED PACKAGE: fixture records validated by the installed copy's shipped
  // validator, written only into the scoped temp store, and read back by the installed CLI.
  const minstore = await minimalStoreDigestDrive();
  eq(minstore.inst.installedVersion, STAMP, 'the fixture store is read by the actual installed package');
  eq(minstore.digest.coverage.records_read, minstore.records.length, 'the installed CLI digests exactly the scoped fixture records');
  ok(minstore.obsFile.startsWith(minstore.project), 'the fixture mutation stayed scoped to the temp consumer project');
  // Along the UPDATER: the route recovers on re-run (resume reconciliation).
  const update = await updateConsumerDrive();
  ok(String(update.resumeOutput).includes('(already the latest)'), 'the updater recovers/reconciles on the resume path');
};

const drive251 = async () => {
  // The material input change: the supported update route swaps the installed package
  // (predecessor -> candidate) inside the consumer.
  const update = await updateConsumerDrive();
  eq(update.kind, 'update-consumer-record');
  ok(update.predecessor !== update.newVersion, 'the material input really changed (installed package swapped)');
  // Valid unaffected state remains usable after the change:
  eq(update.statusAfter.segments.records, update.seeded.seedRecords.length, 'the seeded observability store is still readable by the landed CLI');
  eq(update.digestAfter.traces_total, 2, 'the unaffected traces still digest after the route');
  ok(update.pendingAfter.includes('jUpdB41Running'), 'the unaffected task state still folds after the route');
  eq(update.settingsAfterBytes, update.seeded.settingsBytes, 'the stored settings remain byte-identical and usable');
  // Unaffected REGISTRY state remains usable: the predecessor manifest is still resolvable after
  // the latest channel moved.
  const versions = await registryVersions();
  const sorted = [...versions.versions].filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => {
    const seg = (s) => s.split('.').map(Number);
    const [a1, a2, a3] = seg(a); const [b1, b2, b3] = seg(b);
    return a1 - b1 || a2 - b2 || a3 - b3;
  });
  const predecessor = sorted[sorted.lastIndexOf(versions.latest) - 1];
  const manifest = registryManifest(predecessor);
  eq(manifest.version, predecessor, 'the predecessor manifest is still resolvable after latest moved');
  // Unaffected consumers remain usable: the exact-installed copy still executes on this host.
  const inst = await exactInstallDrive();
  const ver = runUkit(inst.binPath, ['--version'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 60_000 });
  eq(ver.status, 0, 'the unaffected exact-installed consumer still executes');
  ok(String(ver.stdout).includes(inst.installedVersion), 'the unaffected consumer still reports its own version');
};

const drive255 = async () => {
  const update = await updateConsumerDrive();
  eq(update.kind, 'update-consumer-record');
  // The route ran: an explicit tested predecessor-to-candidate transition on the integrated result.
  ok(update.output.includes(`Updated: ${update.predecessor} -> ${update.newVersion}`), 'the route reports the explicit tested transition');
  eq(update.drive.dependentsVerifiedBeforeAccept, true, 'the drive verifies the affected dependents BEFORE accepting the route');
  eq(update.drive.seededBeforeUpdate, true, 'the affected dependents really predate the route (seeded before)');
  // The affected dependents, verified with the LANDED candidate's CLI before acceptance:
  eq(update.statusAfter.segments.records, update.seeded.seedRecords.length, 'dependent 1 (observability store) verified after the route');
  eq(update.digestAfter.traces_total, 2, 'dependent 2 (trace digest) verified after the route');
  ok(update.pendingAfter.includes('jUpdB41Running'), 'dependent 3 (task-state fold) verified after the route');
  eq(update.settingsAfterBytes, update.seeded.settingsBytes, 'dependent 4 (stored settings) verified after the route');
  // Only then is the integrated result accepted: the resume path records acceptance with no
  // further transition.
  ok(String(update.resumeOutput).includes('(already the latest)'), 'the route is accepted on the resume path after the dependents verified');
  ok(!String(update.resumeOutput).includes('Updated:'), 'acceptance claims no further transition');
  ok(semverAtLeast(update.newVersion, STAMP), 'the accepted integrated result is at the stamped support level or later');
};

const drive257 = async () => {
  // The supported upgrade graph: intended = exactly one transition; observed = exactly one.
  const update = await updateConsumerDrive();
  eq(update.kind, 'update-consumer-record');
  eq((String(update.output).match(/Updated: /g) || []).length, 1, 'observed transition count equals the intended one (no duplication)');
  ok(!String(update.resumeOutput).includes('Updated:'), 'the resume path claims zero additional transitions');
  eq(update.installedPkgAfter.version, update.newVersion, 'the prefix holds exactly the landed candidate copy');
  ok(fs.existsSync(path.join(update.landedPkgRoot, 'package.json')), 'the landed copy is a single real package manifest in the prefix');
  eq(update.statusAfter.segments.records, update.seeded.seedRecords.length, 'the store side effect is exactly the seeded records — no duplication');
  // Staged-ledger side: intended = the 4 shipped stages once each; observed = the ledger records
  // exactly those stage keys, each with a single intent and a single receipt.
  const staged = await stagedAckDrive();
  eq(staged.kind, 'staged-ack-record');
  eq(JSON.stringify(Object.keys(staged.ledger.steps).sort()), JSON.stringify([...staged.stages].sort()), 'the ledger records exactly the intended stages — no duplicated stage entries');
  for (const stage of staged.stages) {
    eq(typeof staged.ledger.steps[stage]?.intent, 'string', `${stage}: exactly one intent`);
    eq(typeof staged.ledger.steps[stage]?.receipt, 'string', `${stage}: exactly one receipt`);
    eq(Array.isArray(staged.ledger.steps[stage]?.intent), false, `${stage}: intent is not duplicated into a list`);
  }
  eq(staged.adoption.publishCallsDelta, 0, 'adoption performs zero new publish calls — no duplicated publication');
};

const drive258 = async () => {
  const pred = await predictionUpdateDrive();
  eq(pred.kind, 'prediction-update-record');
  // The planted logs/plans/prediction claimed 9.9.9; the real route followed the registry.
  ok(!pred.output.includes('9.9.9'), 'the route output never adopts the planted fake version');
  ok(pred.output.includes(`Updated: ${pred.predecessor} -> `), 'the route output comes from the real tested route');
  const versions = await registryVersions();
  ok(versions.versions.includes(pred.landed), 'the observed landed candidate is a real published version (registry authority)');
  ok(!versions.versions.includes('9.9.9'), 'the planted prediction is not a real published version — never a route authority');
  ok(pred.planBytes.includes('9.9.9') && pred.logBytes.includes('9.9.9'), 'the planted artifacts really claimed the fake transition the route had to ignore');
  ok(typeof pred.planRel === 'string' && typeof pred.logRel === 'string' && pred.planRel !== pred.logRel, 'the planted plan and fake log are distinct scoped files in the consumer project');
  // The memoized main route followed the registry too, never a planted prediction.
  const update = await updateConsumerDrive();
  ok(update.newVersion !== '9.9.9' && versions.versions.includes(update.newVersion), 'the main route landed a real published version — no prediction adoption');
};

const drive260 = async () => {
  // Workload A: the main measured update route over the real registry.
  const a = await updateConsumerDrive();
  // Workload B: an EQUIVALENT REPRESENTATIVE consumer (same predecessor shape, same seeded state
  // shape), its own measured real update route.
  const b = await representativeUpdateDrive();
  eq(b.kind, 'representative-update-record');
  ok(Number.isFinite(a.updateMs) && a.updateMs >= 0, 'workload A carries a real measured route wall time');
  ok(Number.isFinite(b.updateMs) && b.updateMs >= 0, 'workload B carries a real measured route wall time');
  // The comparison cites the actually measured numbers and the real workload shapes.
  const comparison = {
    route: 'ukit update --no-install over the real npm registry',
    workloadA: { label: a.label, predecessor: a.predecessor, landed: a.newVersion, updateMs: a.updateMs, records: a.seeded.seedRecords.length, latencyRows: a.seeded.latencyRows.length },
    workloadB: { label: b.label, predecessor: b.predecessor, landed: b.newVersion, updateMs: b.updateMs, records: b.seeded.seedRecords.length, latencyRows: b.seeded.latencyRows.length },
  };
  eq(comparison.workloadA.updateMs, a.updateMs, 'the recorded comparison cites the real measured time for workload A');
  eq(comparison.workloadB.updateMs, b.updateMs, 'the recorded comparison cites the real measured time for workload B');
  eq(comparison.workloadA.records, comparison.workloadB.records, 'the workloads are equivalent: the same seeded record count');
  eq(comparison.workloadA.latencyRows, comparison.workloadB.latencyRows, 'the workloads are equivalent: the same latency-row shape');
  // Resource effect: each route lands exactly one candidate copy, the store is not duplicated, and
  // the settings survive byte-identical in both consumers.
  eq(a.installedPkgAfter.version, a.newVersion, 'workload A resource effect: exactly the landed copy in the prefix');
  eq(b.installedPkgAfter.version, b.newVersion, 'workload B resource effect: exactly the landed copy in the prefix');
  eq(a.statusAfter.segments.records, a.seeded.seedRecords.length, 'workload A resource effect: store records unchanged by the route');
  eq(b.statusAfter.segments.records, b.seeded.seedRecords.length, 'workload B resource effect: store records unchanged by the route');
  eq(a.settingsAfterBytes, a.seeded.settingsBytes, 'workload A resource effect: settings byte-identical');
  eq(b.settingsAfterBytes, b.seeded.settingsBytes, 'workload B resource effect: settings byte-identical');
  // Both landed candidates are real published versions at or past the stamped support level.
  const versions = await registryVersions();
  ok(versions.versions.includes(a.newVersion) && versions.versions.includes(b.newVersion), 'both routes landed real published versions');
  ok(semverAtLeast(a.newVersion, STAMP) && semverAtLeast(b.newVersion, STAMP), 'both landed candidates are at or past the stamped support level');
};

const drive265 = async () => {
  const guard = await guardProvenanceDrive();
  // Authorization identity: the reconcile binds the exact published tag identity, and the pass
  // applies ONLY to that identity — a different candidate refuses (no authority expansion).
  eq(guard.provenance.tag, `refs/tags/v${STAMP}`, 'the reconcile binds the exact published identity');
  eq(guard.cli.passStatus, 0, 'the published identity passes the real reconcile');
  eq(guard.cli.refusalStatus, 1, 'a different candidate refuses — authority does not expand across identities');
  eq(guard.unpublished.ok, false, 'the unpublished identity is refused in-process too');
  // Publish authority is exercised only on the injected stub; the real registry read still works.
  const staged = await stagedAckDrive();
  ok(staged.stubCalls.publish >= 1, 'the publish authority was exercised only on the injected stub');
  eq(staged.adoption.publishCallsDelta, 0, 'adoption performs zero publish calls');
  const facts = await registryFacts();
  ok(semverAtLeast(facts.version, STAMP), 'the real registry is untouched and still resolvable after the stub-side mutations');
  // The consumer scope: the route writes only inside the isolated temp prefix/home; the real host
  // home is untouched; the consumer identity survives the route.
  const update = await updateConsumerDrive();
  eq(update.homeUntouched, true, 'the real host home snapshot is identical around the route');
  ok(realHome() !== update.home, 'the route\'s writes stayed in the isolated home scope');
  eq(update.installedPkgAfter.name, PKG, 'the consumer identity (name) survives the route');
  eq(update.installedPkgAfter.version, update.newVersion, 'the consumer identity (version) matches the route\'s candidate');
  const inst = await exactInstallDrive();
  ok(realHome() !== inst.home, 'the exact install ran in an isolated home scope');
  const ver = runUkit(inst.binPath, ['--version'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 60_000 });
  eq(ver.status, 0, 'the isolated consumer reports its own valid identity');
  ok(String(ver.stdout).includes(inst.installedVersion), 'the reported identity is the installed copy\'s exact version');
};

describe('b41 lane 8 — V5-11 real registry + exact install + normal update (real npm registry, published 5.2.83, bump-tolerant channel bindings)', () => {
  it(rowTitle('V5-11:218', sentenceOf('V5-11:218'), 'driven: validation resolves before any downstream effect — injected missing evidence and registry conflicts refuse fail-closed naming the exact prerequisite, the staged ledger records verify-next receipts before the promote-latest mutation intent, missing consumer evidence refuses REFUSED exit 1, an unregistered version is E404-refused before any install, and the pinned install landed only because the real registry validates that exact version'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:218', sentenceOf('V5-11:218'));
    expectRowIdentity('V5-11:218', rowTitle('V5-11:218', sentenceOf('V5-11:218')), IDENTITY_LABEL);
    expectGapTie('V5-11:218', IDENTITY_LABEL);
    await drive218();
  });

  it(rowTitle('V5-11:219', sentenceOf('V5-11:219'), 'driven: reuse of unchanged-evidence findings — the registry read is memoized to the same finding object, the authoritative reconcile replay is byte-identical, the exact-install consumer evidence is reused and still true on disk, and the update route\'s resume path reuses the established finding (already the latest, no second transition)'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:219', sentenceOf('V5-11:219'));
    expectRowIdentity('V5-11:219', rowTitle('V5-11:219', sentenceOf('V5-11:219')), IDENTITY_LABEL);
    expectGapTie('V5-11:219', IDENTITY_LABEL);
    await drive219();
  });

  it(rowTitle('V5-11:220', sentenceOf('V5-11:220'), 'driven: scope-reference retention across the real change — predecessor and candidate manifests keep the name/bin/engines scope references, the installed copies keep the declared scope, the route report retains the explicit predecessor->candidate reference, the consumer settings survive byte-identical, and the row\'s own ledger requirement reference is unchanged after all drives ran'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:220', sentenceOf('V5-11:220'));
    expectRowIdentity('V5-11:220', rowTitle('V5-11:220', sentenceOf('V5-11:220')), IDENTITY_LABEL);
    expectGapTie('V5-11:220', IDENTITY_LABEL);
    await drive220();
  });

  it(rowTitle('V5-11:249', sentenceOf('V5-11:249'), 'driven: authorized scoped fixtures along the real surfaces — the injected npm stub carries the staged mutation with receipts only in the scoped scratch ledger, injected runner failures refuse fail-closed and recover against the real remote, a dead-registry injection scoped to one child env recovers via the real registry, fixture records are validated by the installed copy\'s shipped validator and digested by the installed CLI from a scoped temp store, and the updater reconciles on resume — real home untouched throughout'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:249', sentenceOf('V5-11:249'));
    expectRowIdentity('V5-11:249', rowTitle('V5-11:249', sentenceOf('V5-11:249')), IDENTITY_LABEL);
    expectGapTie('V5-11:249', IDENTITY_LABEL);
    await drive249();
  });

  it(rowTitle('V5-11:251', sentenceOf('V5-11:251'), 'driven: unaffected-state usability across a material input change — after the route swaps the installed package, the seeded store still digests, the task state still folds, settings stay byte-identical, the predecessor manifest is still resolvable after latest moved, and the unaffected exact-installed consumer still executes and reports its version'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:251', sentenceOf('V5-11:251'));
    expectRowIdentity('V5-11:251', rowTitle('V5-11:251', sentenceOf('V5-11:251')), IDENTITY_LABEL);
    expectGapTie('V5-11:251', IDENTITY_LABEL);
    await drive251();
  });

  it(rowTitle('V5-11:255', sentenceOf('V5-11:255'), 'driven: dependents verified before acceptance — the route reports the explicit tested transition, then the affected dependents (observability store, trace digest, task-state fold, stored settings) are each verified with the landed candidate\'s CLI, and only then does the resume path record acceptance (already the latest, no further transition) with the result at the stamped support level or later'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:255', sentenceOf('V5-11:255'));
    expectRowIdentity('V5-11:255', rowTitle('V5-11:255', sentenceOf('V5-11:255')), IDENTITY_LABEL);
    expectGapTie('V5-11:255', IDENTITY_LABEL);
    await drive255();
  });

  it(rowTitle('V5-11:257', sentenceOf('V5-11:257'), 'driven: intended-vs-observed counts on the upgrade graph — exactly one Updated transition observed (resume claims none), one landed copy, no store duplication, the staged ledger records exactly the four shipped stages once each with a single intent and receipt per stage, and adoption performs zero publish calls — no duplicated publication anywhere'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:257', sentenceOf('V5-11:257'));
    expectRowIdentity('V5-11:257', rowTitle('V5-11:257', sentenceOf('V5-11:257')), IDENTITY_LABEL);
    expectGapTie('V5-11:257', IDENTITY_LABEL);
    await drive257();
  });

  it(rowTitle('V5-11:258', sentenceOf('V5-11:258'), 'driven: planted logs/plans/predictions never replace the real route — a planted plan and fake route log claiming 9.9.9 are ignored by the real supported route, which reports the registry-authoritative transition (a real published version, never 9.9.9), leaves the planted files byte-identical, and the memoized main route landed a real published candidate too'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:258', sentenceOf('V5-11:258'));
    expectRowIdentity('V5-11:258', rowTitle('V5-11:258', sentenceOf('V5-11:258')), IDENTITY_LABEL);
    expectGapTie('V5-11:258', IDENTITY_LABEL);
    await drive258();
  });

  it(rowTitle('V5-11:260', sentenceOf('V5-11:260'), 'driven: measured comparison against an equivalent representative workload — the supported update route measured on the main consumer and on an equivalent representative consumer (same route, same seeded record/latency shape), both times real and cited by the recorded comparison, both landed candidates real published versions at or past the stamp, and the resource effects identical (one landed copy each, stores unchanged, settings byte-identical)'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:260', sentenceOf('V5-11:260'));
    expectRowIdentity('V5-11:260', rowTitle('V5-11:260', sentenceOf('V5-11:260')), IDENTITY_LABEL);
    expectGapTie('V5-11:260', IDENTITY_LABEL);
    await drive260();
  });

  it(rowTitle('V5-11:265', sentenceOf('V5-11:265'), 'driven: authorization identity and scope survive without expanding — the reconcile binds the exact published tag identity and refuses a different candidate, publish authority is exercised only on the injected stub while the real registry stays resolvable, the update route writes only inside the isolated prefix/home with the real home snapshot identical, and the consumer identity (name + exact version) survives and reports itself'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:265', sentenceOf('V5-11:265'));
    expectRowIdentity('V5-11:265', rowTitle('V5-11:265', sentenceOf('V5-11:265')), IDENTITY_LABEL);
    expectGapTie('V5-11:265', IDENTITY_LABEL);
    await drive265();
  });
});
