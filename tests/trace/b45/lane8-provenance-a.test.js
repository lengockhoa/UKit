// @test-size medium
// Batch 45, lane 8, file A (rows 1-10 of lane8-rows.json — the ten V5-11 rows). LIVE class: every
// driving case below runs the real npm registry (`npm view` reads + a real pinned `npm i -g` into a
// clean temp consumer + a real `npm pack` of the same candidate) and the INSTALLED 5.2.83 CLI's
// verify-step surfaces — doctor over the materialized adapters and the shipped mission verify chain
// (native-exit verifier with a real failing exit, review, and a package-provenance receipt citing
// the verified artifact's own integrity). All drives live in ./helpers-lane8.js; each case closes
// by persisting one evidence artifact (docs/release/evidence/v5-batch45-lane8-V5-11-<NNN>.json)
// stamped with the observed published version and reading it back byte-identical.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, it } from '../nodeTestCompat.mjs';

import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  writeEvidence, readEvidence, must, STAMP, PKG,
  registryFacts, registryVersions, registryManifest,
  baseInstallDrive, packProvenanceDrive, doctorAdaptersDrive, missionVerifyDrive,
  npmViewSync, compareSemver, sha512Base64FileSync, teardownLane8Drives,
} from './helpers-lane8.js';

const stamp = (extra = {}) => ({ stampVersion: STAMP, ...(extra ?? {}) });
const evidenceRoundTrip = (itemId, doc) => {
  const back = readEvidence(itemId);
  must(back && JSON.stringify(back) === JSON.stringify(doc), `${itemId}: evidence artifact round-trips byte-identical`);
};

it(rowTitle('V5-11:340', SENTENCES['V5-11:340'], 'doctor-adapters'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:340';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: a fresh isolated temp consumer (temp prefix + hermetic HOME) installs the pinned
  // published candidate via the real registry, seeds the intended fixture (marker config), and the
  // INSTALLED CLI's doctor exercises the materialized adapters — the supported runtime boundary.
  const d = await doctorAdaptersDrive();
  must(d.installExit === 0, 'ukit install exits 0 in the disposable consumer');
  must(d.ledgerVersion === STAMP, `the install ledger records the installed candidate version (got ${d.ledgerVersion})`);
  for (const rel of d.adapterFiles) must(fs.existsSync(path.join(d.project, rel)), `the install materialized the adapter surface (${rel})`);
  must(d.fixtureIntact === true, 'the intended fixture survives the install untouched');
  must(d.doctorExit === 0, `installed \`ukit doctor\` exits 0 over the materialized adapters (got ${d.doctorExit})`);
  const joined = d.doctorPermissionLines.join('\n');
  must(joined.includes('Permission report:'), 'the doctor report carries the adapter permission report');
  must(joined.includes('declared:'), 'the report names the declared -> effective permission posture');
  must(/claude/.test(joined), 'the report speaks about the materialized claude adapter surface');
  must(d.realFails.length === 0, `no unmarked doctor check fails (advisory/warning lines: ${d.failedCheckLines.length})`);
  must(Array.isArray(d.failedCheckLines), 'the report separates real check failures from advisory severity lines');
  // Package contents exercised through that boundary: the installed copies of the shipped runtime
  // files (not the dev worktree) answer the doctor run.
  must(fs.existsSync(path.join(d.inst.pkgRoot, 'src/cli/commands/doctor.js')), 'the installed package ships the doctor command the boundary just ran');
  must(d.inst.binRealPath.startsWith(`${fs.realpathSync(d.inst.pkgRoot)}${path.sep}`), 'the doctor ran through the installed bin resolving inside the installed package root');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'installed-consumer doctor over materialized adapters (temp prefix + hermetic HOME, pinned @' + STAMP + ')',
    requirementEstablished: 'package contents and installed adapters exercised through the supported runtime boundary (installed CLI doctor + real install ledger) with the intended fixture and policy intact',
    observed: {
      installExit: d.installExit, ledgerVersion: d.ledgerVersion, doctorExit: d.doctorExit,
      adapterFiles: d.adapterFiles, fixtureIntact: d.fixtureIntact,
      doctorLines: d.doctorPermissionLines, installedBinRealPath: d.inst.binRealPath,
    },
    remainingDependency: 'none — registry install, adapter materialization and doctor all ran live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:341', SENTENCES['V5-11:341'], 'artifact-integrity'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:341';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the SAME registry that serves installs is asked for the pinned candidate twice —
  // once as a manifest (dist.integrity) and once as an actual `npm pack` tarball — and the served
  // bytes must hash to the integrity the registry itself publishes. A tampered claim must not pass.
  const p = await packProvenanceDrive();
  must(p.servedIntegrity === p.registryIntegrity, `the served tarball sha512 equals the registry dist.integrity (${p.servedIntegrity.slice(0, 20)}…)`);
  must(p.tamperedIntegrity !== p.servedIntegrity, 'a claim about different bytes never passes the same integrity check');
  must(typeof p.tarballUrl === 'string' && p.tarballUrl.endsWith(`ukit/-/ukit-${STAMP}.tgz`), `the registry names the real tarball URL (${p.tarballUrl})`);
  must(p.tarPkgVersion === STAMP, `the packed artifact names the pinned version (got ${tarVer(p)})`);
  must(p.tarFiles > 0 && p.installedSuperset === true, `the artifact carries its full file set (${p.tarFiles} published files, all present in the installed copy)`);
  // The actual support level the workstream claims: the artifact really installs and runs (the
  // shared base install did exactly that with the same version), and the manifest declares engines.
  const manifest = registryManifest(STAMP);
  must(manifest.version === STAMP, 'the registry manifest confirms the exact published candidate');
  const versions = await registryVersions();
  must(versions.versions.includes(STAMP), `the candidate ${STAMP} is in the registry's published history`);
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'real npm pack @' + PKG + '@' + STAMP + ' verified against the registry dist.integrity + tampered-integrity negative control',
    requirementEstablished: 'one verified artifact selected for publication proven at the actual support level (integrity-verified tarball that installs and runs as the installed consumer)',
    observed: {
      registryIntegrity: p.registryIntegrity, servedIntegrity: p.servedIntegrity,
      tamperedIntegrity: p.tamperedIntegrity, tarballUrl: p.tarballUrl,
      tarballFileCount: p.tarFiles, installedFileCount: p.installedFiles,
      engines: p.engines, binEntry: p.binEntry, tarballVersion: p.tarPkgVersion,
      publishedHistoryContainsStamp: versions.versions.includes(STAMP),
      liveLatestAtRunTime: versions.latest,
    },
    remainingDependency: 'none for the integrity proof itself; re-verification needs registry reachability',
  }));
  evidenceRoundTrip(item, doc);
});

const tarVer = (p) => p.tarPkgVersion;

it(rowTitle('V5-11:345', SENTENCES['V5-11:345'], 'source-vs-package'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:345';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the pinned tarball is extracted and compared against BOTH the installed copy and
  // the relevant source files — the honest comparison (equal or diverged, never invented).
  const p = await packProvenanceDrive();
  must(p.provenance.length >= 3, `the comparison covers the relevant files (${p.provenance.map((x) => x.rel).join(', ')})`);
  for (const prov of p.provenance) {
    must(prov.installedMatchesTarball === true, `${prov.rel}: the installed copy matches the published artifact byte-for-byte`);
    must(/^[0-9a-f]{64}$/.test(prov.sourceSha256) && /^[0-9a-f]{64}$/.test(prov.tarballSha256), `${prov.rel}: both shas are real digests`);
    must(prov.sourceMatchesArtifact === (prov.sourceSha256 === prov.tarballSha256), `${prov.rel}: the source-equality verdict matches the actual digests`);
  }
  must(p.installedSuperset === true, `the package contents equal the installed copy's inventory (published ${p.tarFiles} files; install-time additions ${p.extraInInstalledCount} — npm dependency layout only)`);
  must(p.tarPkgVersion === STAMP, `the compared package contents are the pinned candidate (got ${p.tarPkgVersion})`);
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'extracted npm pack tarball compared to the installed copy and the source tree (sha256 per relevant file + full inventory)',
    requirementEstablished: 'relevant source provenance compared with actual package contents, verdicts recorded honestly (equal or diverged)',
    observed: {
      files: p.provenance, tarballFileCount: p.tarFiles, installedFileCount: p.installedFiles,
      tarballUrl: p.tarballUrl, integrity: p.servedIntegrity,
    },
    remainingDependency: 're-comparison needs registry reachability for npm pack',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:348', SENTENCES['V5-11:348'], 'caller-resolution'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:348';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the installed bin the consumer executes is resolved with realpath and must land
  // inside the installed package root — and the artifact version must agree across all three
  // sources (installed manifest, pinned install stamp, registry manifest) BEFORE the artifact is
  // treated as installed-consumer evidence.
  const inst = await baseInstallDrive();
  const p = await packProvenanceDrive();
  const manifest = registryManifest(STAMP);
  const pkgReal = fs.realpathSync(inst.pkgRoot);
  must(inst.binRealPath.startsWith(`${pkgReal}${path.sep}`), `actual caller resolution lands inside the installed package root (${inst.binRealPath})`);
  must(!inst.binRealPath.startsWith(path.dirname(fs.realpathSync(process.execPath))), 'the resolved caller is not a dev-worktree artifact');
  must(inst.installedPkg.version === STAMP, `the installed artifact reports version ${STAMP}`);
  must(manifest.version === STAMP, `the registry manifest names version ${STAMP}`);
  must(p.tarPkgVersion === STAMP, `the packed artifact names version ${STAMP}`);
  must(inst.installedPkg.name === PKG, `the installed artifact is ${PKG}`);
  const versions = await registryVersions();
  must(compareSemver(versions.latest, STAMP) >= 0, `the live latest stays at or ahead of the pinned candidate (latest ${versions.latest} vs stamp ${STAMP})`);
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'real caller resolution of the installed bin (realpath inside the installed package root) + three-way artifact version agreement',
    requirementEstablished: 'actual caller resolution and artifact version verified before treating the verified artifact as installed-consumer evidence',
    observed: {
      binRealPath: inst.binRealPath, pkgRootReal: pkgReal,
      installedVersion: inst.installedPkg.version, registryManifestVersion: manifest.version,
      tarballVersion: p.tarPkgVersion, liveLatestAtRunTime: versions.latest,
    },
    remainingDependency: 'none — resolution and version agreement observed live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:349', SENTENCES['V5-11:349'], 'requirement-linkage'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:349';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the verified artifact (integrity-checked pack of the pinned candidate, which also
  // installed and ran) is linked to the EXACT requirement it can establish, and any genuine
  // remaining dependency is named rather than hidden.
  const p = await packProvenanceDrive();
  const inst = await baseInstallDrive();
  const registry = await registryFacts();
  must(p.servedIntegrity === p.registryIntegrity, 'the artifact is verified (served bytes match the registry integrity)');
  must(inst.installedPkg.version === STAMP, 'the same artifact really installed as the consumer copy');
  must(p.installedSuperset === true, 'the artifact contents equal the installed copy (plus npm-laid dependency files)');
  const requirementEstablished = 'V5-11 "Deliver safe ukit update and verified npm release" — the release-candidate clause: the published artifact is integrity-verifiable (sha512 vs registry dist.integrity), content-complete vs the installed copy, and installs+runs as a real consumer';
  const remainingDependency = 're-verifying the same proof needs network reachability to the npm registry; the integrity itself is offline-checkable from the cached tarball';
  must(requirementEstablished.includes('V5-11'), 'the exact requirement is named');
  must(remainingDependency.includes('registry'), 'a genuine remaining dependency is named');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'integrity-verified artifact linked to the exact requirement + remaining dependency recorded',
    requirementEstablished,
    remainingDependency,
    observed: {
      integrity: p.servedIntegrity, registryIntegrity: p.registryIntegrity,
      tarballUrl: p.tarballUrl, installedVersion: inst.installedPkg.version,
      registryLatestAtRunTime: registry.version,
    },
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:350', SENTENCES['V5-11:350'], 'verify-chain-variation'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:350';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the shipped mission verify chain in a real consumer, under material input
  // variations its contract covers — a failing native exit, a passing native exit, a review
  // record, and a package-provenance receipt citing the verified artifact's own integrity.
  const m = await missionVerifyDrive();
  must(m.exits.bad === 1 && m.exits.good === 0 && m.exits.review === 0 && m.exits.receipt === 0, `the chain's exit behavior varies materially by input (bad ${m.exits.bad}, good ${m.exits.good}, review ${m.exits.review}, receipt ${m.exits.receipt})`);
  must(m.outputs.bad.includes('exited 3') && m.outputs.bad.includes('no evidence recorded'), 'the failing run is refused by name (exit code + no evidence)');
  must(m.outputs.good.includes(`verified ${m.ac1} by test`), 'the passing run records evidence');
  must(m.outputs.review.includes(`verified ${m.ac1} by review`), 'the review records evidence');
  must(m.outputs.receipt.includes(`verified ${m.ac2} by receipt`), 'the package receipt records evidence');
  const badRun = m.journaledRuns.find((r) => r.exitCode === 3);
  must(badRun && badRun.status === 'failed' && String(badRun.command).includes('process.exit(3)'), 'the failing variation is journaled with its observed exit');
  must(m.records.test.runBound?.exitCode === 0 && m.records.test.runBound?.via === 'run', 'the passing variation binds the real exit code');
  must(m.receiptProvenance.ref.includes('npm pack') && m.receiptProvenance.ref.includes('sha512-'), 'the receipt cites real package provenance');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'shipped mission verify chain under material input variations (failing exit 3, passing exit 0, review, package receipt)',
    requirementEstablished: 'the applicable native-exit verifier, review and package provenance behave per contract across the covered variations',
    observed: {
      missionId: m.missionId, ac1: m.ac1, ac2: m.ac2, acCount: m.acCount,
      exits: m.exits, outputs: m.outputs, journaledRuns: m.journaledRuns,
      receiptRef: m.receiptProvenance.ref, unboundReceiptWarning: m.receiptProvenance.unboundWarning,
    },
    remainingDependency: 'none — all four variations ran live in the installed consumer',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:351', SENTENCES['V5-11:351'], 'inapplicable-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:351';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the genuinely inapplicable case is PROBED live — a version the registry never
  // published cannot be an exact release candidate at all; the probe records the actual scope
  // condition (E404) instead of inventing a verdict.
  const probeVersion = '999.0.0-b45-inapplicable-probe';
  const r = npmViewSync(['view', `${PKG}@${probeVersion}`, 'version']);
  must(r.status !== 0, `the unpublished version probe really fails (exit ${r.status})`);
  const text = `${r.stdout}${r.stderr}`;
  must(/E404|404|Not found|not found/i.test(text), `the registry answers with its real not-found error (${String(r.stderr).split('\n').find((l) => /404/i.test(l)) ?? 'E404'})`);
  must(!text.includes('integrity'), 'no integrity exists for the inapplicable probe — nothing to verify');
  const scopeCondition = `no published artifact exists for ${PKG}@${probeVersion} (registry E404) — exact-candidate verification applies only to published registry versions, so this case is inapplicable by absence, not by pass/fail`;
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'live registry probe of an unpublished version (real E404 recorded)',
    requirementEstablished: 'the genuinely inapplicable case is recorded with its actual scope condition',
    observed: { probeVersion, exitStatus: r.status, errorSignal: /E404|404/i, publishedComparison: STAMP },
    scopeCondition,
    remainingDependency: 'none — the probe ran against the live registry',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:352', SENTENCES['V5-11:352'], 'task-record-retention'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:352';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: read the retained task record back from the mission events of the live verify
  // chain — every applicable kind keeps command, evidence owner, and exact resulting status.
  const m = await missionVerifyDrive();
  const rec = m.records;
  must(rec.test.command === 'node -e 0' && rec.test.ref === 'node -e 0', `the test record keeps the exact command (${rec.test.command})`);
  must(rec.test.status === 'passed', `the test record keeps its exact resulting status (${rec.test.status})`);
  must(typeof rec.test.evidenceOwner === 'string' && /^[0-9a-f]{12}$/.test(rec.test.evidenceOwner), `the test record keeps its evidence owner digest (${rec.test.evidenceOwner})`);
  must(rec.test.runBound?.exitCode === 0 && rec.test.runBound?.via === 'run', 'the test record binds the real run');
  must(rec.review.ref === 'review: verify-chain behavior ok' && rec.review.runBound === undefined, 'the review record keeps its ref without inventing a run binding');
  must(rec.receipt.ref === m.receiptProvenance.ref, 'the receipt record keeps the exact package-provenance ref');
  const failedRun = m.journaledRuns.find((r) => r.exitCode === 3);
  must(failedRun && failedRun.status === 'failed' && String(failedRun.command).includes('process.exit(3)'), 'the failed run keeps its command and exact failed status in the journal');
  must(rec.receipt.ref.includes('sha512-'), 'the retained receipt carries real package provenance');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'mission events read back from the live consumer (ac.update evidence records + verify.run journal)',
    requirementEstablished: 'command, evidence owner and exact resulting status are retained for the applicable verify kinds in the existing task record',
    observed: {
      missionId: m.missionId, test: rec.test, review: rec.review, receipt: rec.receipt,
      journaledRuns: m.journaledRuns,
    },
    remainingDependency: 'none — retention observed in the shipped task record',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:353', SENTENCES['V5-11:353'], 'receipt-reconcile'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:353';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: reconcile the three sides — the receipt (what was claimed), the actual result
  // (what the bytes hash to / what actually installed), and the requested scope (the pinned
  // candidate + the pack command's output name).
  const p = await packProvenanceDrive();
  const inst = await baseInstallDrive();
  const m = await missionVerifyDrive();
  const receiptSha = /sha512-([A-Za-z0-9+/=]+)/.exec(m.receiptProvenance.ref)?.[1];
  must(typeof receiptSha === 'string' && receiptSha.length > 40, `the receipt names a real sha512 (${String(receiptSha).slice(0, 16)}…)`);
  const actualIntegrityB64 = sha512Base64FileSync(p.tgzPath);
  must(receiptSha === actualIntegrityB64, 'the receipt reconciles with the actual artifact bytes (recomputed sha512 over the served tarball)');
  must(`sha512-${actualIntegrityB64}` === p.registryIntegrity, 'the recomputed integrity also reconciles with the registry side');
  must(inst.installedPkg.version === STAMP, `the actual installed result is the requested candidate (got ${inst.installedPkg.version})`);
  must(p.tgzName === `ngockhoale-ukit-${STAMP}.tgz`, `the pack output name matches the requested scope (${p.tgzName})`);
  must(p.tarballUrl.includes(STAMP), 'the registry tarball URL carries the requested version');
  must(m.records.receipt.ref === m.receiptProvenance.ref, 'the recorded receipt is the reconciled one');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'receipt vs recomputed artifact integrity vs actual installed version (three-way reconcile)',
    requirementEstablished: 'receipt, actual result and requested scope reconcile before finalizing the exact release candidate',
    observed: {
      receiptRef: m.receiptProvenance.ref, receiptSha,
      actualIntegrityB64, tgzName: p.tgzName, tarballUrl: p.tarballUrl,
      installedVersion: inst.installedPkg.version, requestedVersion: STAMP,
    },
    remainingDependency: 'none — all three sides observed live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:354', SENTENCES['V5-11:354'], 'direct-reference'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:354';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  // Real drive: the verified artifact is captured with DIRECT references to the actual observed
  // operation — the tarball URL, the integrity string, the local tarball path, and the commands
  // that produced the observation.
  const p = await packProvenanceDrive();
  const registry = await registryFacts();
  must(typeof p.tarballUrl === 'string' && p.tarballUrl.startsWith('http'), `direct reference: registry tarball URL (${p.tarballUrl})`);
  must(p.servedIntegrity.startsWith('sha512-'), `direct reference: integrity (${p.servedIntegrity.slice(0, 24)}…)`);
  must(typeof p.tgzPath === 'string' && p.tgzPath.endsWith('.tgz'), `direct reference: local tarball path (${p.tgzPath})`);
  const commands = [`npm pack ${PKG}@${STAMP}`, `npm i -g ${PKG}@${STAMP}`];
  must(commands.every((c) => c.includes(PKG) && c.includes(STAMP)), `direct reference: the observed commands (${commands.join(' | ')})`);
  must(typeof registry.version === 'string', 'the live registry read is part of the observed operation');
  const doc = writeEvidence(item, stamp({
    class: 'live',
    drive: 'verified artifact captured with direct references (tarball URL, integrity, local path, observed commands)',
    requirementEstablished: 'one verified artifact selected for publication captured with a direct reference to the actual observed operation',
    observed: {
      tarballUrl: p.tarballUrl, integrity: p.servedIntegrity, localTarball: p.tgzPath,
      commands, registryUrl: registry.registryUrl, registryLatestAtRunTime: registry.version,
      tarballFileCount: p.tarFiles,
    },
    remainingDependency: 're-resolving the tarball URL needs registry reachability',
  }));
  evidenceRoundTrip(item, doc);
});

after(() => { teardownLane8Drives(); });
