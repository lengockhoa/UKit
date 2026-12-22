// @test-size medium
// Batch 46, lane 8, file A (rows 1-10 of lane8-rows.json — the ten V5-11 rows). LIVE class: every
// driving case below runs the real npm registry (`npm view` reads + a real pinned `npm i -g` into
// a clean temp consumer + a real `npm pack` of the pinned candidate) and the INSTALLED 5.2.83
// CLI's verify-step surfaces — the doctor permission guard over materialized consumers (with
// material input variations and the version-specific update route), the registry
// publication-authority boundary with real negative controls, and the shipped mission verify
// chain whose receipt cites the published artifact's registry integrity. All drives live in
// ./helpers-lane8.js; each case closes by persisting one evidence artifact
// (docs/release/evidence/v5-batch46-lane8-V5-11-<NNN>.json) stamped with the observed published
// version and reading it back byte-identical.
import fs from 'node:fs';
import path from 'node:path';
import { after, it } from '../nodeTestCompat.mjs';

import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  writeEvidence, readEvidence, must, STAMP, PKG,
  registryAuthorityDrive, baseInstallDrive, doctorPermissionDrive, missionVerifyDrive,
  semverAtLeast, teardownLane8Drives,
} from './helpers-lane8.js';

const stamp = (observedLatest, extra = {}) => ({ stampVersion: STAMP, observedRegistryLatest: observedLatest ?? null, ...(extra ?? {}) });
const evidenceRoundTrip = (itemId, doc) => {
  const back = readEvidence(itemId);
  must(back && JSON.stringify(back) === JSON.stringify(doc), `${itemId}: evidence artifact round-trips byte-identical`);
};

after(() => teardownLane8Drives());

it(rowTitle('V5-11:370', SENTENCES['V5-11:370'], 'authority-limits'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:370';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'authority-limits'), item);
  expectGapTie(item, item);
  // Real drive: the publication-authority boundary on the real registry. The concrete limits are
  // observed, not described: a clean temp project can install exactly the published candidate;
  // an unpublished version is refused both as a registry read and as a real global install; the
  // authoritative latest channel is a single owner-published dist-tag.
  const d = await registryAuthorityDrive();
  must(d.pinnedVersion === STAMP && d.inst.installedVersion === STAMP, `the installable artifact is the pinned published candidate (got ${d.inst.installedVersion})`);
  must(d.publishedVersionCount >= 1 && d.versions.versions.includes(STAMP), `the published set the authority controls is real (${d.publishedVersionCount} versions)`);
  must(semverAtLeast(d.latest, STAMP), `the single owner-published latest channel is at or ahead of the stamp (latest ${d.latest})`);
  must(d.bogus.viewStatus !== 0, `a version outside the published set is refused as a registry read (exit ${d.bogus.viewStatus})`);
  must(d.bogus.installStatus !== 0, `a version outside the published set is refused as a real install (exit ${d.bogus.installStatus})`);
  must(d.bogus.binAbsent === true, 'the refused install lands nothing at the target project prefix');
  must(d.integrity.registryIntegrity.startsWith('sha512-'), 'the authoritative artifact is published with its own integrity description');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'registry publication-authority boundary with real negative controls (unpublished version refused as view AND as real npm i -g into a clean temp prefix)',
    requirementEstablished: 'the owner publication authority enforces concrete limits: one published latest channel, a bounded published version set, refusal of out-of-set reads and installs, and integrity-published artifacts',
    observed: {
      pinnedVersion: d.pinnedVersion, publishedVersionCount: d.publishedVersionCount, latest: d.latest,
      bogus: d.bogus, registryIntegrity: d.integrity.registryIntegrity, tarballUrl: d.integrity.tarballUrl,
    },
    remainingDependency: 'none — the boundary was exercised with real refusals, not assumed',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:371', SENTENCES['V5-11:371'], 'caller-resolution'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:371';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'caller-resolution'), item);
  expectGapTie(item, item);
  // Real drive: a clean temp consumer installs the pinned published candidate from the real
  // registry; the caller the consumer actually executes and the artifact version are both
  // resolved before any installed-consumer claim is treated as evidence.
  const d = await baseInstallDrive();
  must(d.binRealPath.startsWith(`${d.pkgRealPath}${path.sep}`), `the executed bin resolves inside the installed package root (${d.binRealPath})`);
  must(d.installedPkg.name === PKG && d.installedPkg.version === STAMP, `the installed artifact names the pinned version (got ${d.installedPkg.name}@${d.installedPkg.version})`);
  must(d.manifest.version === STAMP && d.manifest.name === PKG, `the registry manifest for the pinned query names the same artifact (${d.manifest.name}@${d.manifest.version})`);
  must(d.installedVersion === d.manifest.version, `the installed artifact version equals the registry-resolved version (${d.installedVersion})`);
  must(!d.binRealPath.startsWith(path.dirname(fs.realpathSync(process.execPath))), 'the resolved caller is not a dev-worktree artifact');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'real npm i -g @' + PKG + '@' + STAMP + ' into a clean temp prefix (hermetic HOME) + real caller resolution of the installed bin',
    requirementEstablished: 'caller resolution and artifact version are verified against the real registry before the installed consumer counts as evidence',
    observed: {
      binRealPath: d.binRealPath, pkgRealPath: d.pkgRealPath, installedVersion: d.installedVersion,
      manifestVersion: d.manifest.version, registryUrl: d.registry.registryUrl,
    },
    remainingDependency: 'none — resolution and version binding both ran live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:372', SENTENCES['V5-11:372'], 'requirement-link'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:372';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'requirement-link'), item);
  expectGapTie(item, item);
  // Real drive: the shipped mission verify chain in a real consumer. The receipt evidence is
  // linked to the exact requirement ids the status line names (R-\d+), and the genuine remaining
  // dependency (the receipt itself carries no run provenance) is stated by the CLI and recorded.
  const d = await missionVerifyDrive();
  must(d.acCount >= 2 && d.ac1 && d.ac2, `the chain captured the AC scope (${d.acCount} ACs)`);
  must(d.requirementIds.length >= 1 && d.requirementIds.every((r) => /^R-\d+$/.test(r)), `the evidence is linked to the exact requirement ids (${d.requirementIds.join(', ')})`);
  must(d.records.receipt.ref === d.receiptProvenance.ref, `the receipt record keeps the exact provenance ref (${d.receiptProvenance.ref.slice(0, 60)}…)`);
  must(d.records.test.runBound?.exitCode === 0, 'the linked test evidence binds its real observed exit');
  must(d.receiptProvenance.unboundWarning === true, 'the CLI states the genuine remaining dependency: a receipt carries no run provenance');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission verify chain — receipt evidence linked to the named requirement ids with the CLI-stated no-run-provenance dependency',
    requirementEstablished: 'the published-candidate evidence links to the exact requirement ids it can establish and retains the genuine remaining dependency (receipt carries no run provenance)',
    observed: {
      missionId: d.missionId, acIds: [d.ac1, d.ac2], requirementIds: d.requirementIds,
      receiptRef: d.receiptProvenance.ref, integrity: d.receiptProvenance.integrity, unboundWarning: d.receiptProvenance.unboundWarning,
    },
    remainingDependency: 'receipt evidence carries no run provenance — stated by the shipped CLI and recorded here',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:373', SENTENCES['V5-11:373'], 'input-variation'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:373';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'input-variation'), item);
  expectGapTie(item, item);
  // Real drive: the installed release guard (doctor permission surface) is checked against
  // material input variations its contract covers — a valid declared-mode change, a corrupt
  // config, and the corrective restore — each observed on the machine-readable --json surface.
  const d = await doctorPermissionDrive();
  must(d.exits.baseline === 0 && d.exits.alternate === 0 && d.exits.corrupted === 1 && d.exits.restored === 0, `the guard exits track the contract per variation (${JSON.stringify(d.exits)})`);
  must(d.baseline.declared === 'unattended' && d.baseline.effective === 'unattended', 'the fresh consumer baseline declares and enforces unattended');
  must(typeof d.altMode === 'string' && d.altMode !== 'unattended', `the installed runtime really offers an alternate mode to vary (got ${JSON.stringify(d.altMode)})`);
  must(d.alternate.declared === d.altMode && d.alternate.effective === d.altMode, `a valid declared-mode input reaches the effective posture (got ${d.alternate.declared} -> ${d.alternate.effective})`);
  must(d.alternate.declared !== d.baseline.declared, 'the material input really changes the guarded posture');
  must(d.corrupted.effective === 'unknown', `a corrupt config degrades the effective posture to unknown (got ${d.corrupted.effective})`);
  must(Array.isArray(d.corrupted.failures) && d.corrupted.failures.length > 0 && JSON.stringify(d.corrupted.failures).includes('corrupt-runtime-config'), 'the corrupt input is recorded as a named failure, never silently defaulted');
  must(JSON.stringify(d.restored) === JSON.stringify(d.baseline), 'the corrective restore returns the guard to the recorded baseline posture field-for-field');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed `ukit doctor --json` permission guard over a real consumer with material input variations (alternate mode change / corrupt config / corrective restore)',
    requirementEstablished: 'the release guard and version-specific permission surface really checks its contract-covered input variations and reports each faithfully',
    observed: {
      exits: d.exits, baseline: d.baseline, altMode: d.altMode, alternate: { declared: d.alternate.declared, effective: d.alternate.effective },
      corrupted: d.corrupted, restoredMatchesBaseline: JSON.stringify(d.restored) === JSON.stringify(d.baseline),
    },
    remainingDependency: 'none — every variation ran through the installed CLI',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:374', SENTENCES['V5-11:374'], 'inapplicable-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:374';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'inapplicable-scope'), item);
  expectGapTie(item, item);
  // Real drive: the authority's genuinely inapplicable cases are recorded WITH their scope
  // conditions — a version outside the published set (registry scope) and a never-installed
  // project with no UKit-managed host surface (permission scope).
  const auth = await registryAuthorityDrive();
  const doc1 = await doctorPermissionDrive();
  must(auth.bogus.viewStatus !== 0, `the out-of-set version is genuinely inapplicable as a read (exit ${auth.bogus.viewStatus})`);
  must(auth.bogus.installStatus !== 0 && auth.bogus.binAbsent === true, 'the out-of-set version is genuinely inapplicable as an install target');
  must(Array.isArray(doc1.inapplicable.absentHosts) && doc1.inapplicable.absentHosts.length > 0, `the bare project records the inapplicable host scope (absent: ${doc1.inapplicable.absentHosts.join(', ')})`);
  must(typeof doc1.inapplicable.scopeCondition === 'string' && doc1.inapplicable.scopeCondition.length > 0, 'each inapplicable case is recorded with its actual scope condition');
  const doc = writeEvidence(item, stamp(auth.observedLatest, {
    class: 'live',
    drive: 'registry out-of-set probe + installed doctor over a bare never-installed project (real inapplicable scopes)',
    requirementEstablished: 'the genuinely inapplicable cases of the publication authority are recorded with their actual scope conditions (unpublished version; no UKit-managed surface)',
    observed: {
      registryScope: { version: auth.bogus.version, viewStatus: auth.bogus.viewStatus, installStatus: auth.bogus.installStatus, scopeCondition: 'version absent from the registry published set' },
      permissionScope: doc1.inapplicable,
    },
    remainingDependency: 'none — both inapplicable scopes were observed live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:375', SENTENCES['V5-11:375'], 'record-retention'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:375';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'record-retention'), item);
  expectGapTie(item, item);
  // Real drive: the existing task record (mission events) is read back after the verify chain —
  // the guard-relevant records keep command, evidence owner, and exact resulting status.
  const d = await missionVerifyDrive();
  const t = d.records.test;
  must(t.command === 'node -e 0', `the retained record keeps its command (${t.command})`);
  must(typeof t.evidenceOwner === 'string' && /^[0-9a-f]{12}$/.test(t.evidenceOwner), `the retained record keeps its evidence owner digest (${t.evidenceOwner})`);
  must(t.status === 'passed', `the retained record keeps its exact resulting status (${t.status})`);
  must(t.runBound?.exitCode === 0 && t.runBound?.via === 'run', `the retained record binds the real run (${JSON.stringify(t.runBound)})`);
  const failed = d.journaledRuns.find((r) => r.exitCode === 3);
  must(failed && failed.status === 'failed' && String(failed.command).includes('process.exit(3)'), `the refused guard run stays journaled with command and exact status (${JSON.stringify(failed)})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission verify chain — retained task record read back from the mission events after guard-relevant runs',
    requirementEstablished: 'command, evidence owner, and exact resulting status are retained in the existing task record for the permission-guarded verify runs',
    observed: {
      missionId: d.missionId, testRecord: { command: t.command, evidenceOwner: t.evidenceOwner, status: t.status, runBound: t.runBound },
      journaledRuns: d.journaledRuns,
    },
    remainingDependency: 'none — the records were read back from the shipped journal',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:376', SENTENCES['V5-11:376'], 'receipt-reconcile'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:376';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'receipt-reconcile'), item);
  expectGapTie(item, item);
  // Real drive: receipt, actual result, and requested scope are reconciled before finalization —
  // the requested AC scope, the journaled actual result of the failing run, the bound passing
  // run, and the receipt citing the published artifact are all cross-checked.
  const d = await missionVerifyDrive();
  must(d.exits.bad === 1 && d.exits.good === 0 && d.exits.receipt === 0, `the chain's actual results reconcile with the requested outcomes (${JSON.stringify(d.exits)})`);
  const failedRun = d.journaledRuns.find((r) => r.exitCode === 3);
  must(failedRun?.status === 'failed', 'the actual result of the failing run is journaled as failed');
  must(d.records.test.runBound?.exitCode === 0, 'the actual result of the passing run is bound as exit 0');
  must(d.records.receipt.ref === d.receiptProvenance.ref, 'the receipt matches the exact requested scope ref');
  must(d.receiptProvenance.integrity.startsWith('sha512-'), 'the receipt reconciles with the real published integrity');
  must(d.ac1 && d.ac2 && d.ac1 !== d.ac2, `the requested scope is the captured AC chain (${d.ac1}, ${d.ac2})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission verify chain — receipt vs journaled actual results vs requested AC scope reconciled before finalization',
    requirementEstablished: 'receipt, actual result, and requested scope reconcile before the publication-authority evidence is finalized',
    observed: {
      missionId: d.missionId, acScope: [d.ac1, d.ac2], exits: d.exits,
      journaledRuns: d.journaledRuns, receiptRef: d.receiptProvenance.ref, integrity: d.receiptProvenance.integrity,
    },
    remainingDependency: 'none — all three sides of the reconciliation came from the same live run',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:377', SENTENCES['V5-11:377'], 'direct-reference'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:377';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'direct-reference'), item);
  expectGapTie(item, item);
  // Real drive: the published candidate is captured with direct references to the ACTUAL observed
  // operation — the served tarball URL, the registry integrity bound to real `npm pack` bytes,
  // and the receipt ref recorded verbatim by the shipped CLI.
  const auth = await registryAuthorityDrive();
  const d = await missionVerifyDrive();
  must(d.receiptProvenance.integrity === auth.integrity.servedIntegrity, 'the receipt cites the integrity of the bytes actually served');
  must(auth.integrity.tarballUrl.endsWith(`ukit/-/ukit-${STAMP}.tgz`), `the direct reference names the real tarball URL (${auth.integrity.tarballUrl})`);
  must(d.records.receipt.ref.includes(auth.integrity.servedIntegrity), 'the retained receipt ref embeds the observed integrity');
  must(auth.integrity.servedIntegrity === auth.integrity.registryIntegrity, 'the observed operation (served bytes) reconciles with the registry description');
  const doc = writeEvidence(item, stamp(auth.observedLatest, {
    class: 'live',
    drive: 'real npm pack of the pinned candidate + installed mission receipt — captured with direct references (tarball URL, served integrity, retained ref)',
    requirementEstablished: 'the published candidate is captured with a direct reference to the actually observed operation (served bytes and their registry integrity)',
    observed: {
      tarballUrl: auth.integrity.tarballUrl, tgzName: auth.integrity.tgzName,
      servedIntegrity: auth.integrity.servedIntegrity, registryIntegrity: auth.integrity.registryIntegrity,
      receiptRef: d.receiptProvenance.ref,
    },
    remainingDependency: 'none — the references point at the real observed artifacts',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:378', SENTENCES['V5-11:378'], 'case-selection'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:378';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'case-selection'), item);
  expectGapTie(item, item);
  // Real drive: real case selection and result scope are inspected BEFORE the verified claim —
  // the full published version history is read first, the selection (the pinned published
  // candidate) and its scope (pinned vs live latest) are stated, and only then are the checks run.
  const d = await registryAuthorityDrive();
  must(d.publishedVersionCount >= 1, `the selection pool is the real published history (${d.publishedVersionCount} versions)`);
  must(d.versions.versions.includes(STAMP), `the selection is drawn from real published cases (${STAMP} is in the registry history)`);
  must(typeof d.selectionScope === 'string' && d.selectionScope.includes(STAMP) && d.selectionScope.includes(d.latest), `the result scope is stated explicitly (${d.selectionScope})`);
  must(semverAtLeast(d.latest, STAMP), `the scope separates the pinned selection from the live latest (${d.latest})`);
  must(d.integrity.servedIntegrity === d.integrity.registryIntegrity, `the selected case's verification binds real bytes (integrity ${d.integrity.servedIntegrity.slice(0, 20)}…)`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'registry history read + scope statement BEFORE the authority verification claim (real case selection)',
    requirementEstablished: 'real case selection (published history) and result scope (pinned vs live latest) are inspected before the publication authority is called verified',
    observed: {
      publishedVersionCount: d.publishedVersionCount, pinnedVersion: d.pinnedVersion, latest: d.latest,
      selectionScope: d.selectionScope, distTags: d.versions.distTags,
    },
    remainingDependency: 'none — selection and scope were recorded before the checks',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:379', SENTENCES['V5-11:379'], 'baseline-match'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:379';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'baseline-match'), item);
  expectGapTie(item, item);
  // Real drive: the release guard's behavior is matched to its recorded baseline where the
  // compatibility claim is made — the post-restore posture matches the baseline field-for-field,
  // and the version-specific update route binds bump-tolerantly on the already-published latest.
  const d = await doctorPermissionDrive();
  must(d.restored && d.baseline, 'the drive recorded both the baseline and the post-correction posture');
  must(JSON.stringify(d.restored) === JSON.stringify(d.baseline), 'the guarded behavior matches its baseline after the corrective restore (compatibility claim holds)');
  must(d.alternate.declared === d.altMode && d.alternate.declared !== 'unattended', 'the guard still honors the documented mode variation (no behavior drift on the contract surface)');
  must(d.update.alreadyLatest === true || (d.update.updatedTo && semverAtLeast(d.update.updatedTo, STAMP)), `the version-specific route binds bump-tolerantly (already-latest=${d.update.alreadyLatest}, updatedTo=${d.update.updatedTo})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed doctor permission guard baseline match + version-specific update route (bump-tolerant binding)',
    requirementEstablished: 'the release guard and version-specific permission behavior matches its recorded baseline where compatibility is claimed',
    observed: {
      baseline: d.baseline, restored: d.restored, baselineMatch: JSON.stringify(d.restored) === JSON.stringify(d.baseline),
      update: d.update,
    },
    remainingDependency: 'none — the baseline comparison ran on live drives',
  }));
  evidenceRoundTrip(item, doc);
});
