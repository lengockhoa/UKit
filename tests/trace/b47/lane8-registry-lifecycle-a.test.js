// @test-size medium
// Batch 47, lane 8, file A (rows 1-10 of lane8-rows.json — the ten V5-11 rows). LIVE class: every
// driving case below runs the real npm registry (`npm view` reads + a real pinned `npm i -g` into
// a clean temp consumer + a real `npm pack` of the pinned candidate) and the INSTALLED 5.2.83
// CLI's verify-step surfaces — the registry publication-authority boundary with its stability and
// negative controls, the authoritative reconcile-and-replay of the installed tree, the doctor
// permission guard, the real predecessor update through the actual npm candidate, and the
// compiler-free platform selection of the installed artifact. All drives live in
// ./helpers-lane8.js; each case closes by persisting one evidence artifact
// (docs/release/evidence/v5-batch47-lane8-V5-11-<NNN>.json) stamped with the observed published
// version and reading it back byte-identical.
import fs from 'node:fs';
import { after, it } from '../nodeTestCompat.mjs';

import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  writeEvidence, readEvidence, must, STAMP, PKG,
  registryAuthorityDrive, baseInstallDrive, doctorPermissionDrive, missionVerifyDrive,
  reconcileReplayDrive, predecessorUpdateDrive, compilerFreePlatformDrive,
  semverAtLeast, compareSemver, teardownLane8Drives,
} from './helpers-lane8.js';

const stamp = (observedLatest, extra = {}) => ({ stampVersion: STAMP, observedRegistryLatest: observedLatest ?? null, ...(extra ?? {}) });
const evidenceRoundTrip = (itemId, doc) => {
  const back = readEvidence(itemId);
  must(back && JSON.stringify(back) === JSON.stringify(doc), `${itemId}: evidence artifact round-trips byte-identical`);
};

after(() => teardownLane8Drives());

it(rowTitle('V5-11:395', SENTENCES['V5-11:395'], 'committed-effect-link'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:395';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'committed-effect-link'), item);
  expectGapTie(item, item);
  // Real drive: the committed effect (the publication the registry already serves) is observed
  // exactly once in the registry history, the latest channel does not move across the whole
  // drive window (no redundant publication, none created by this lane), and the exact
  // requirement it can establish is bound by the pinned install of that same version into a real
  // consumer; the genuine remaining dependency (trust still requires the integrity binding) is
  // recorded with the artifact.
  const d = await registryAuthorityDrive();
  const inst = await baseInstallDrive();
  must(d.stampOccurrences === 1, `the committed effect exists exactly once in the registry history (got ${d.stampOccurrences})`);
  must(d.latestAfter === d.latest, `no redundant publication: the latest channel is unchanged across the drive window (${d.latest})`);
  must(inst.installedVersion === STAMP && inst.manifest.version === STAMP, `the pinned install binds the same committed version (${inst.installedVersion})`);
  must(d.integrity.servedIntegrity === d.integrity.registryIntegrity, 'the genuine remaining dependency holds: trust is bound to the served bytes matching the registry description');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'real registry history read + live latest re-read across the install/pack drive window + pinned install into a clean temp consumer',
    requirementEstablished: 'the committed effect (published candidate) is detected without any redundant publication and binds the exact version the consumer install establishes',
    observed: {
      pinnedVersion: STAMP, stampOccurrences: d.stampOccurrences, latestBefore: d.latest, latestAfter: d.latestAfter,
      publishedVersionCount: d.publishedVersionCount, installedVersion: inst.installedVersion,
      registryUrl: inst.registry.registryUrl,
    },
    remainingDependency: 'trust in the committed effect still depends on the integrity binding (served bytes == registry dist.integrity) — verified, not assumed',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:396', SENTENCES['V5-11:396'], 'reconcile-replay-variation'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:396';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'reconcile-replay-variation'), item);
  expectGapTie(item, item);
  // Real drive: the authoritative npm reconcile and operation replay is checked across a material
  // input variation its contract covers — the same pinned install over an intact tree, and the
  // same operation after a shipped file is removed (the replay must restore it byte-identical
  // from the registry artifact while the authoritative description stays stable).
  const d = await reconcileReplayDrive();
  must(d.replayExits.first === 0 && d.replayExits.afterDamage === 0, `both replay operations exit 0 (got ${JSON.stringify(d.replayExits)})`);
  must(d.installedVersions.before === STAMP && d.installedVersions.afterReplay1 === STAMP && d.installedVersions.afterReplay2 === STAMP, `the reconciled tree keeps the pinned version through both replays (${JSON.stringify(d.installedVersions)})`);
  must(d.victimRestoredByteIdentical === true, `the material variation (removed ${d.victimRel}) is really repaired: the replay restores the file byte-identical`);
  must(d.integrityAfter === d.integrityBefore, 'the authoritative registry description is stable across the replay');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'real reinstall of the pinned candidate over an intact tree, then the same replay after removing src/core/status.js from the installed tree',
    requirementEstablished: 'authoritative npm reconcile and operation replay really covers its material input variation (damaged tree) and reconciles cleanly',
    observed: {
      victimRel: d.victimRel, replayExits: d.replayExits, installedVersions: d.installedVersions,
      victimRestoredByteIdentical: d.victimRestoredByteIdentical, integrityBefore: d.integrityBefore, integrityAfter: d.integrityAfter,
      commands: d.commands,
    },
    remainingDependency: 'none — both contract variations ran against the real registry artifact',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:397', SENTENCES['V5-11:397'], 'inapplicable-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:397';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'inapplicable-scope'), item);
  expectGapTie(item, item);
  // Real drive: the genuinely inapplicable case for the publishing acknowledgment is recorded
  // WITH its actual scope condition — an unpublished version is outside the registry scope (the
  // verbatim npm refusal is captured), a real install of it lands nothing, and a bare
  // never-installed project has no UKit-managed surface for any publishing acknowledgment.
  const auth = await registryAuthorityDrive();
  const doctor = await doctorPermissionDrive();
  must(auth.bogus.viewStatus !== 0, `the unpublished version is genuinely inapplicable as a registry read (exit ${auth.bogus.viewStatus})`);
  must(typeof auth.bogus.stderr === 'string' && auth.bogus.stderr.length > 0, 'the verbatim refusal text is captured for the scope condition');
  must(auth.bogus.installStatus !== 0 && auth.bogus.binAbsent === true, 'the unpublished version is genuinely inapplicable as an install target (nothing lands)');
  must(Array.isArray(doctor.inapplicable.absentHosts) && doctor.inapplicable.absentHosts.length > 0, `the bare project records the inapplicable host scope (absent: ${doctor.inapplicable.absentHosts.join(', ')})`);
  must(typeof doctor.inapplicable.scopeCondition === 'string' && doctor.inapplicable.scopeCondition.length > 0, 'each inapplicable case is recorded with its actual scope condition');
  const doc = writeEvidence(item, stamp(auth.observedLatest, {
    class: 'live',
    drive: 'real npm view + real npm i -g of an unpublished version (both refused) + installed doctor over a bare never-installed project',
    requirementEstablished: 'the genuinely inapplicable publishing-acknowledgment cases are recorded with their actual scope conditions',
    observed: {
      registryScope: { version: auth.bogus.version, viewStatus: auth.bogus.viewStatus, verbatimRefusal: auth.bogus.stderr, installStatus: auth.bogus.installStatus, binAbsent: auth.bogus.binAbsent, scopeCondition: 'version absent from the registry published set — there is no publication to acknowledge' },
      hostScope: doctor.inapplicable,
    },
    remainingDependency: 'none — both inapplicable scopes were observed live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:398', SENTENCES['V5-11:398'], 'record-retention'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:398';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'record-retention'), item);
  expectGapTie(item, item);
  // Real drive: the existing task record (the shipped mission journal) is read back after the
  // verify chain — command, evidence owner, and exact resulting status are retained — and the
  // reconcile/replay operations of this lane are recorded with their real exit statuses.
  const d = await missionVerifyDrive();
  const r = await reconcileReplayDrive();
  const t = d.records.test;
  must(t.command === 'node -e 0', `the retained record keeps its command (${t.command})`);
  must(typeof t.evidenceOwner === 'string' && /^[0-9a-f]{12}$/.test(t.evidenceOwner), `the retained record keeps its evidence owner digest (${t.evidenceOwner})`);
  must(t.status === 'passed', `the retained record keeps its exact resulting status (${t.status})`);
  must(t.runBound?.exitCode === 0 && t.runBound?.via === 'run', `the retained record binds the real run (${JSON.stringify(t.runBound)})`);
  must(d.records.receipt.ref.includes(PKG), `the retained receipt keeps the package-provenance command scope (${d.records.receipt.ref.slice(0, 40)}…)`);
  must(r.replayExits.first === 0 && r.replayExits.afterDamage === 0, `the replay operations retain their exact resulting statuses (${JSON.stringify(r.replayExits)})`);
  must(r.commands.length === 2 && r.commands.every((c) => c.includes('npm i -g')), `the replay commands are retained verbatim (${JSON.stringify(r.commands)})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission journal read-back + reconcile/replay operation records (command, owner, exit status)',
    requirementEstablished: 'command, evidence owner, and exact resulting status are retained in the existing task record for the authoritative npm reconcile and operation replay',
    observed: {
      missionId: d.missionId, testRecord: { command: t.command, evidenceOwner: t.evidenceOwner, status: t.status, runBound: t.runBound },
      receiptRef: d.records.receipt.ref, replay: { commands: r.commands, replayExits: r.replayExits, victimRel: r.victimRel },
    },
    remainingDependency: 'none — the records were read back from the shipped journal and the live replay',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:399', SENTENCES['V5-11:399'], 'receipt-reconcile'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:399';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'receipt-reconcile'), item);
  expectGapTie(item, item);
  // Real drive: receipt (the registry manifest description), actual result (the bytes npm really
  // served, hashed by npm pack), and requested scope (the pinned install query) are reconciled
  // BEFORE the publishing acknowledgment evidence is finalized — the artifact is written only
  // after all three sides agree.
  const d = await registryAuthorityDrive();
  must(d.manifest.version === STAMP && d.manifest.name === PKG, `the receipt names the requested scope's exact artifact (${d.manifest.name}@${d.manifest.version})`);
  must(d.integrity.servedIntegrity === d.integrity.registryIntegrity, 'the actual served result reconciles with the receipt integrity');
  must(d.pinnedVersion === STAMP && d.selectionScope.includes(STAMP), `the requested scope is the pinned candidate (${d.selectionScope})`);
  must(d.integrity.tgzName === `ngockhoale-ukit-${STAMP}.tgz`, `the served tarball name matches the requested scope (${d.integrity.tgzName})`);
  must(d.integrity.tamperedIntegrity !== d.integrity.servedIntegrity, 'the reconciliation is real: different bytes never pass the same check');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'registry manifest receipt vs real npm pack served bytes vs pinned install query — reconciled before the acknowledgment evidence artifact was finalized',
    requirementEstablished: 'receipt, actual result, and requested scope reconcile before the uncertain publishing acknowledgment is finalized',
    observed: {
      receipt: { name: d.manifest.name, version: d.manifest.version, registryIntegrity: d.integrity.registryIntegrity, tarballUrl: d.integrity.tarballUrl },
      actualResult: { servedIntegrity: d.integrity.servedIntegrity, tgzName: d.integrity.tgzName },
      requestedScope: d.selectionScope,
      tamperedIntegrity: d.integrity.tamperedIntegrity,
    },
    remainingDependency: 'none — all three sides of the reconciliation came from the same live drive',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:400', SENTENCES['V5-11:400'], 'direct-reference'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:400';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'direct-reference'), item);
  expectGapTie(item, item);
  // Real drive: the committed effect (published candidate, no redundant publication) is captured
  // with DIRECT references to the actual observed operation — the served tarball URL, the served
  // bytes' integrity bound by npm pack, and the receipt ref the shipped CLI recorded verbatim.
  const auth = await registryAuthorityDrive();
  const d = await missionVerifyDrive();
  must(auth.integrity.tarballUrl.endsWith(`ukit/-/ukit-${STAMP}.tgz`), `the direct reference names the real tarball URL (${auth.integrity.tarballUrl})`);
  must(auth.integrity.servedIntegrity === auth.integrity.registryIntegrity, 'the observed operation (served bytes) reconciles with the registry description');
  must(d.records.receipt.ref === `${PKG}@${STAMP} registry dist.integrity ${auth.integrity.servedIntegrity}`, 'the retained receipt ref embeds the observed integrity verbatim');
  must(d.receiptProvenance.tarballUrl === auth.integrity.tarballUrl, 'the provenance record carries the same direct URL reference');
  must(auth.stampOccurrences === 1, 'the captured effect is the single committed publication (no redundant publication to reference)');
  const doc = writeEvidence(item, stamp(auth.observedLatest, {
    class: 'live',
    drive: 'real npm pack of the pinned candidate + installed mission receipt — captured with direct references (tarball URL, served integrity, retained ref)',
    requirementEstablished: 'the committed effect without a redundant publication is captured with a direct reference to the actually observed operation',
    observed: {
      tarballUrl: auth.integrity.tarballUrl, tgzName: auth.integrity.tgzName,
      servedIntegrity: auth.integrity.servedIntegrity, registryIntegrity: auth.integrity.registryIntegrity,
      receiptRef: d.records.receipt.ref, stampOccurrences: auth.stampOccurrences,
    },
    remainingDependency: 'none — the references point at the real observed artifacts',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:401', SENTENCES['V5-11:401'], 'registry-usable'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:401';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'registry-usable'), item);
  expectGapTie(item, item);
  // Real drive: the intended package is proven AVAILABLE (the real registry serves the manifest
  // and the pinned tarball at the claimed support level) and GENUINELY USABLE (a real install
  // into a clean temp consumer, and the installed CLI runs its real diagnosis surface exit 0) —
  // a plan-only claim would fail because every step here is a live observation.
  const d = await registryAuthorityDrive();
  const inst = await baseInstallDrive();
  const doctor = await doctorPermissionDrive();
  must(d.manifest.name === PKG && d.manifest.version === STAMP, `the registry serves the intended package manifest (${d.manifest.name}@${d.manifest.version})`);
  must(d.manifest.bin && Object.keys(d.manifest.bin).length > 0, 'the manifest declares the CLI bin the support level claims');
  must(d.integrity.servedIntegrity === d.integrity.registryIntegrity, 'the served bytes match the claimed artifact (integrity level honored)');
  must(inst.installedVersion === STAMP && fs.existsSync(inst.binPath), `the package really installs from npm (${inst.installedVersion} at ${inst.binPath})`);
  must(doctor.exits.baseline === 0, `the installed CLI genuinely works at the claimed support level (doctor exit ${doctor.exits.baseline})`);
  must(doctor.ledgerVersion === STAMP, `the consumer ledger records the supported version (got ${doctor.ledgerVersion})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'registry manifest + served tarball + real npm i -g into a clean temp consumer + installed doctor run (all live)',
    requirementEstablished: 'the intended package is available through npm and genuinely usable at the actual support level claimed by this workstream',
    observed: {
      availability: { manifestVersion: d.manifest.version, registryUrl: inst.registry.registryUrl, tarballUrl: d.integrity.tarballUrl, integrityMatch: true },
      usability: { installedVersion: inst.installedVersion, binPath: inst.binPath, doctorExit: doctor.exits.baseline, ledgerVersion: doctor.ledgerVersion },
    },
    remainingDependency: 'none — availability and usability were both exercised live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:404', SENTENCES['V5-11:404'], 'predecessor-update'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:404';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'predecessor-update'), item);
  expectGapTie(item, item);
  // Real drive: the supported predecessor update is exercised using the ACTUAL npm candidate —
  // the predecessor is the real published version the registry history names just before the
  // live latest, hard-pinned into a clean temp prefix, and the real `ukit update` transitions it.
  const d = await predecessorUpdateDrive();
  must(typeof d.predecessor === 'string' && /^\d+\.\d+\.\d+/.test(d.predecessor), `the predecessor is a real published version (${d.predecessor})`);
  must(compareSemver(d.predecessor, d.latest) < 0, `the predecessor is strictly older than the live latest (${d.predecessor} < ${d.latest})`);
  must(d.updatedFrom === d.predecessor && semverAtLeast(d.updatedTo, d.latest), `the update output names the real transition (${d.updatedFrom} -> ${d.updatedTo})`);
  must(d.postInstalledVersion === d.target, `the prefix serves the updated artifact after the real update (${d.postInstalledVersion})`);
  must(d.alreadyLatest === false, 'the update really moved (the predecessor is not the latest)');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'real npm i -g of the registry-history predecessor + real `ukit update` (full install route) on a marked consumer',
    requirementEstablished: 'the supported predecessor update really works using the actual npm candidate',
    observed: {
      predecessor: d.predecessor, latest: d.latest, updatedFrom: d.updatedFrom, updatedTo: d.updatedTo,
      postInstalledVersion: d.postInstalledVersion, updateOutputTail: d.updateOutput,
    },
    remainingDependency: 'none — the transition ran against the real registry candidate',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:405', SENTENCES['V5-11:405'], 'preserved-state'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:405';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'preserved-state'), item);
  expectGapTie(item, item);
  // Real drive: the feature (the real predecessor update) and the preserved state are observed
  // in installed execution — the consumer's own marker config value survives the update, the
  // install ledger is retained, and the updated CLI still runs its diagnosis surface on the
  // same consumer.
  const d = await predecessorUpdateDrive();
  must(d.updatedTo && semverAtLeast(d.updatedTo, d.latest), `the feature really ran (${d.updatedFrom} -> ${d.updatedTo})`);
  must(d.preserved.markerPreserved === true, `the preserved state survives in installed execution (${d.preserved.markerKey} = ${d.preserved.markerValue})`);
  must(typeof d.preserved.ledgerAfter === 'object' && d.preserved.ledgerAfter !== null, 'the install ledger is preserved after the update');
  must(d.doctorPostUpdate.exit === 0 && d.doctorPostUpdate.declared && d.doctorPostUpdate.effective, `the updated installation still runs its diagnosis surface (exit ${d.doctorPostUpdate.exit}, ${d.doctorPostUpdate.declared} -> ${d.doctorPostUpdate.effective})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'real `ukit update` on a marked consumer + post-update doctor run + preserved-state read-back',
    requirementEstablished: 'the update feature works and the consumer state is preserved in installed execution',
    observed: {
      feature: { updatedFrom: d.updatedFrom, updatedTo: d.updatedTo, postInstalledVersion: d.postInstalledVersion },
      preserved: d.preserved, doctorPostUpdate: d.doctorPostUpdate,
    },
    remainingDependency: 'none — feature and preserved state were observed on the same live consumer',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-11:406', SENTENCES['V5-11:406'], 'compiler-free-platform'), { timeout: 300_000 }, async () => {
  const item = 'V5-11:406';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'compiler-free-platform'), item);
  expectGapTie(item, item);
  // Real drive: the applicable compiler-free platform selection, observed on the INSTALLED
  // artifact — no native build surface in the manifest or the installed tree, the declared
  // engine floor is met by the running node, and the CLI really executes on this platform.
  const d = await compilerFreePlatformDrive();
  must(Array.isArray(d.noBuildHooks) && d.noBuildHooks.length === 0, `the installed package declares no native build hooks (got ${JSON.stringify(d.noBuildHooks)})`);
  must(d.gypfile !== true, 'the installed package is not a gypfile');
  must(d.treeCounts.bindingGyp === 0 && d.treeCounts.nodeAddons === 0, `the installed tree carries no compiled native surface (binding.gyp: ${d.treeCounts.bindingGyp}, .node: ${d.treeCounts.nodeAddons})`);
  must(d.engines.satisfied === true, `the running node ${d.platform.node} satisfies the declared engine floor ${d.engines.floor}`);
  must(d.surfaces.versionExit === 0 && d.surfaces.doctorExit === 0, `the CLI really executes on ${d.platform.platform}/${d.platform.arch} (version exit ${d.surfaces.versionExit}, doctor exit ${d.surfaces.doctorExit})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed-manifest build-hook scan + installed-tree native-artifact scan + real CLI execution on the running platform',
    requirementEstablished: 'the applicable platform selection is compiler-free: pure-JS artifact, engine floor met, CLI executes on the running platform',
    observed: d,
    remainingDependency: 'none — the platform selection was verified on the installed artifact',
  }));
  evidenceRoundTrip(item, doc);
});
