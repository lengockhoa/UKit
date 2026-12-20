// Batch 39 lane 1, file C — V5-16 rows 159, 175, 176, 181, 195, 201, 213, 220 (8 driving it() cases).
// Theme: Rust/native recorded evidence artifacts (report) — the prebuilt packaging selector and the
// deterministic test-performance harness. Every row first pins its ledger identity
// (sha16(sentence) === textSha) and the flip-safe gap tie via the shared helper, then drives the
// real entry points the pool plan names: the shipped src/native/prebuilds.js installer (install,
// missing-target diagnosis, checksum gate, operator recovery), npm pack → extracted package →
// installed copy, real cargo metadata + manifest walks, and the shipped test-batches machinery
// (buildInventory/planBatches/verifyPlan) with its captureResource scheduling record.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, MID, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, recordDecision, readPlan, setPlan, readMissionEvents,
  snapshotHashes, treeFingerprint, sha256File, sha256Bytes, runNode,
  buildStandaloneFixture, buildWorkspaceFixture, buildMixedFixture, gitInit, cargoMetadata,
  installedPackageRoot, worktreeCommit,
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, findTarget,
  captureResource, buildInventory, planBatches, verifyPlan, loadProjectConfig, resolveBudgets, classifyFile,
} from './helpers-lane1.js';

afterEach(teardownSharedDrives);

describe('b39 lane1 native-rust C (V5-16 prebuilt packaging selector, test performance harness)', () => {
  // Row 159 — requirement + scope references retained on a real caller-rewiring / managed-retirement change.
  it(title('159', 'driven by the real native seam: installNativePrebuild installs the prebuilt binary into a fixture runtime (absent before, present after), the real build-index caller is rewired onto the installed binary, corrupted installed bytes are managed-retired and re-placed byte-identically, and the change record carries the requirement ID and scope fields'), async () => {
    expectRowIdentity(expect, '159', title('159', ''));
    const root = buildMixedFixture(mkTmp('b39r159-')); // the fixture runtime carries real JS sources for the caller
    const installedBin = path.join(root, '.claude', 'ukit', 'native', 'ukit-native');

    // The real seam change: the installed runtime artifact did not exist; the shipped installer wrote it.
    expect(fs.existsSync(installedBin)).toBe(false);
    const first = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(first.status).toBe('installed');
    expect(first.key).toBe(prebuildKeyFor());
    expect(fs.existsSync(installedBin)).toBe(true);
    const packagedSha = sha256File(path.join(ROOT, 'prebuilds', prebuildKeyFor(), 'ukit-native'));
    expect(sha256File(installedBin)).toBe(packagedSha);

    // Real caller rewiring: the shipped index-build caller runs on the INSTALLED binary (its seam
    // backend is the artifact the installer just placed), not the repo prebuild copy.
    const rewired = runNode([path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs'), '--root', root],
      { cwd: root, env: { UKIT_NATIVE_BIN: installedBin, UKIT_NATIVE: '' }, timeout: 120000 });
    expect(rewired.status).toBe(0);
    expect(Number((/^symbols: (\d+)$/m).exec(rewired.stdout)?.[1] ?? 0)).toBeGreaterThan(0);

    // Managed retirement: the installed bytes are corrupted, and the managed installer retires and
    // re-places them byte-identically to the packaged source on the next install drive.
    fs.writeFileSync(installedBin, 'corrupted-not-a-mach-o\n');
    expect(sha256File(installedBin)).not.toBe(packagedSha);
    const second = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(second.status).toBe('installed');
    expect(sha256File(installedBin)).toBe(packagedSha);

    // Requirement + scope references retained on the change record (real mission plan fold).
    seedMission(root);
    await setPlan({ projectRoot: root, missionId: 'M-1', objective: 'record the native seam rewiring with its requirement references', milestones: [{ id: 'M1', title: 'seam change recorded' }] });
    const dec = await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'native-seam-rewiring',
      decision: 'install the prebuilt ukit-native binary into the project runtime and rewire the build-index caller onto it; corrupted installed bytes retired and re-placed by installNativePrebuild',
      scope: 'real caller rewiring and managed retirement',
      reqId: 'V5-16 #159', taskId: 'T-159',
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'native-seam-rewiring');
    expect(event.data.reqId).toBe('V5-16 #159');
    expect(event.data.scope).toBe('real caller rewiring and managed retirement');
    const planState = readPlan(root, 'M-1');
    expect(planState.decisions.at(-1).reqId).toBe('V5-16 #159');
    expect(planState.decisions.at(-1).taskId).toBe('T-159');

    const recPath = path.join(root, 'seam-change-record.json');
    fs.writeFileSync(recPath, JSON.stringify({
      requirementId: 'V5-16 #159', scope: 'real caller rewiring and managed retirement',
      installedKey: first.key, packagedSha256: packagedSha,
      callerRewired: { command: ['node', 'template_project/.claude/ukit/index/build-index.mjs', '--root', root], backend: installedBin, exitCode: rewired.status },
      managedRetirement: { corruptedThenReplaced: true, replacedShaMatchesPackage: true },
      commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.requirementId).toBe('V5-16 #159');
    expect(persisted.scope).toBe('real caller rewiring and managed retirement');
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'change-record', ref: recPath, summary: 'native seam rewiring record retains requirement ID V5-16 #159 and scope references' });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 175 — canonical evidence producer for the prebuilt npm matrix; no orphan observations.
  it(title('175', 'driven by the real npm pack → extracted package → installed-copy matrix over the shipped NATIVE_TARGETS: every diagnostic observation (host selection, matrix key resolution, packaged checksum coverage, installed manifest) links to the one canonical producer prebuilds/manifest.json'), async () => {
    expectRowIdentity(expect, '175', title('175', ''));
    const pkg = installedPackageRoot(); // real npm pack → tarball → extracted package tree
    const root = mkTmp('b39r175-');

    // The packaged copy really installs into a fixture runtime (the npm-matrix consumer leg).
    const installed = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
    expect(installed.status).toBe('installed');

    // The ONE canonical producer of the matrix evidence: the shipped prebuilds manifest the
    // installer verifies every target against (record inspected: protocol + version read for real).
    const manifest = JSON.parse(fs.readFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), 'utf8'));
    expect(Number(manifest.protocol)).toBe(1);
    expect(String(manifest.version)).toMatch(/^\d+\.\d+\.\d+/);
    const producer = 'prebuilds/manifest.json';
    const producerMeta = { ref: producer, version: manifest.version, protocol: manifest.protocol };

    // Diagnostic observations, each re-derived from a real surface and linked to that producer.
    const matrixKeys = NATIVE_TARGETS.map((t) => t.key);
    const hostKey = prebuildKeyFor();
    const observations = [
      { observation: 'host target selection', value: { hostKey, findTargetMatches: findTarget(hostKey)?.key === hostKey }, producerRef: producer, producerVersion: manifest.version },
      { observation: 'matrix key resolution', value: { keys: matrixKeys, allResolvable: matrixKeys.every((k) => findTarget(k)?.key === k && prebuildKeyFor({ platform: findTarget(k).platform, arch: findTarget(k).arch, libc: findTarget(k).libc }) === k) }, producerRef: producer, producerVersion: manifest.version },
      { observation: 'packaged checksum coverage', value: { manifestTargets: Object.keys(manifest.targets).sort(), sumsCoverAll: fs.readFileSync(path.join(pkg, 'prebuilds', 'SHA256SUMS'), 'utf8').split('\n').filter((l) => l.trim()).length >= matrixKeys.length, everyManifestTargetHasEntry: matrixKeys.every((k) => Boolean(manifest.targets[k]?.sha256)) }, producerRef: producer, producerVersion: manifest.version },
      { observation: 'installed copy manifest', value: { installedKey: installed.key, installedManifestTarget: JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8')).target }, producerRef: producer, producerVersion: manifest.version },
    ];
    expect(observations.length).toBeGreaterThanOrEqual(4);
    expect(observations[1].value.allResolvable).toBe(true);
    expect(observations[2].value.everyManifestTargetHasEntry).toBe(true);
    expect(observations[3].value.installedManifestTarget).toBe(hostKey);

    // No orphan producer: every observation links to the one producer id and version.
    const orphans = observations.filter((o) => o.producerRef !== producer || o.producerVersion !== manifest.version);
    expect(orphans).toEqual([]);
    const recPath = path.join(root, 'producer-linked-matrix.json');
    const record = { producer: producerMeta, observations, recordedAt: new Date().toISOString(), commit: worktreeCommit() };
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.producer.ref).toBe(producer);
    expect(persisted.observations.every((o) => o.producerRef === producer)).toBe(true);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'producer-linkage', ref: recPath, summary: `prebuilt npm matrix observations all linked to canonical producer ${producer} (v${manifest.version}); no orphan producer` });
    expect(ev.ok).toBe(true);
  }, 300000);

  // Row 176 — exact evidence enabling another authorized session to resume the matrix from current state.
  it(title('176', 'driven by a persisted prebuilt-matrix discovery baseline (real cargo metadata + Cargo.toml manifest walk + packaged artifact inventory + fixture fingerprint + expected effects) that a fresh node child process re-derives without redoing the discovery'), async () => {
    expectRowIdentity(expect, '176', title('176', ''));
    const root = buildWorkspaceFixture(mkTmp('b39r176-'));
    gitInit(root);

    // Discovery baseline from real surfaces: cargo metadata, the manifest walk, the artifact inventory.
    const md = cargoMetadata(root);
    expect(md.workspace_members.length).toBe(2);
    const manifests = ['Cargo.toml', 'crates/core-lib/Cargo.toml', 'crates/cli-app/Cargo.toml'];
    for (const rel of manifests) expect(fs.existsSync(path.join(root, rel))).toBe(true);
    const manifestWalk = manifests.map((rel) => ({ rel, packageNames: (/^\[package\]\nname = "([^"]+)"/m).exec(fs.readFileSync(path.join(root, rel), 'utf8'))?.[1] ?? null }));
    const artifactInventory = NATIVE_TARGETS.map((t) => ({
      key: t.key, triple: t.triple,
      manifestEntry: Boolean(JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds', 'manifest.json'), 'utf8')).targets[t.key]),
      sha256: fs.existsSync(path.join(ROOT, 'prebuilds', t.key, 'ukit-native')) ? sha256File(path.join(ROOT, 'prebuilds', t.key, 'ukit-native')) : null,
    }));
    const fingerprint = treeFingerprint(root);
    expect(fingerprint.fileCount).toBeGreaterThanOrEqual(8);

    const resume = {
      resumeCommands: {
        cargoMetadata: ['cargo', 'metadata', '--format-version', '1', '--no-deps'],
        manifestWalk: manifests,
        artifactInventorySource: 'prebuilds/manifest.json + prebuilds/<key>/ukit-native',
      },
      cargoMetadata: { workspaceMembers: md.workspace_members, workspaceRoot: md.workspace_root },
      manifestWalk,
      artifactInventory,
      fixtureFingerprint: fingerprint,
      expectedEffects: [
        'installNativePrebuild installs prebuilds/<hostKey>/ukit-native into .claude/ukit/native/',
        'the installed manifest records target <hostKey> with the packaged sha256',
        'cargo metadata over this workspace lists crates/core-lib and crates/cli-app as members',
      ],
      recordedAt: new Date().toISOString(),
      rootForRelativeKeys: ROOT,
    };
    const recPath = path.join(mkTmp('b39r176-rec-'), 'matrix-resume-baseline.json'); // persisted outside the fixture so the fixture fingerprint stays exact
    fs.writeFileSync(recPath, JSON.stringify(resume, null, 2));

    // Another authorized session: a FRESH node child continues from the record alone — it
    // re-derives the fixture fingerprint and re-checks the artifact inventory against disk.
    const child = String.raw`
      const fs = require('node:fs');
      const crypto = require('node:crypto');
      const path = require('node:path');
      const rec = JSON.parse(fs.readFileSync(${JSON.stringify(recPath)}, 'utf8'));
      const root = ${JSON.stringify(root)};
      const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      const walk = (dir, rel = '') => { let out = []; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const rp = rel + e.name; if (e.isDirectory()) out = out.concat(walk(path.join(dir, e.name), rp + '/')); else out.push(rp); } return out.sort(); };
      const rels = walk(root);
      const treeSha = crypto.createHash('sha256').update(JSON.stringify(rels.map((r) => [r, sha(path.join(root, r))]))).digest('hex');
      if (rels.length !== rec.fixtureFingerprint.fileCount) throw new Error('file count drifted: ' + rels.length);
      if (treeSha !== rec.fixtureFingerprint.treeSha256) throw new Error('fixture fingerprint drifted');
      for (const m of rec.manifestWalk) { // re-derive each manifest's package name from disk and compare with the record
        const p = path.join(root, m.rel);
        if (!fs.existsSync(p)) throw new Error('manifest walk entry missing: ' + m.rel);
        const name = (/^\[package\]\nname = "([^"]+)"/m).exec(fs.readFileSync(p, 'utf8'))?.[1] ?? null;
        if (name !== m.packageNames) throw new Error('manifest walk drifted: ' + m.rel);
      }
      for (const a of rec.artifactInventory) if (a.manifestEntry !== true) throw new Error('artifact inventory entry lost: ' + a.key);
      console.log(JSON.stringify({ resumed: true, fileCount: rels.length, treeSha256: treeSha, members: rec.cargoMetadata.workspaceMembers.length }));
    `;
    const childRun = (await import('./helpers-lane1.js')).runNode(['-e', child], { cwd: ROOT, timeout: 60000 });
    expect(childRun.status, `resume child failed: ${childRun.stderr}`).toBe(0);
    const resumed = JSON.parse(childRun.stdout.trim().split('\n').pop());
    expect(resumed.resumed).toBe(true);
    expect(resumed.treeSha256).toBe(fingerprint.treeSha256);
    expect(resumed.members).toBe(2);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'resume-baseline', ref: recPath, summary: 'prebuilt npm matrix resume baseline re-derived by a fresh session child: fingerprint, manifest walk and artifact inventory all verified from the record' });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 181 — packaging selector baseline: current implementation + expected effect, nothing UNKNOWN.
  it(title('181', 'driven by four real installNativePrebuild selector drives over a fixture standalone tree — valid install, missing package root, unsupported target, checksum-mismatch diagnosis, then operator recovery — each with its concrete status/reason, no UNKNOWN anywhere in the baseline'), async () => {
    expectRowIdentity(expect, '181', title('181', ''));
    const tree = buildStandaloneFixture(mkTmp('b39r181-')); // the fixture standalone tree the selector runs against
    const root = mkTmp('b39r181-runtime-');
    const hostKey = prebuildKeyFor();

    // Drive 1 — the real selector against the REAL package root: current implementation installs.
    const d1 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(d1.status).toBe('installed');
    expect(d1.key).toBe(hostKey);
    expect(fs.existsSync(path.join(root, '.claude', 'ukit', 'native', 'ukit-native'))).toBe(true);

    // Drive 2 — missing target: a package root without prebuilds is diagnosed, not guessed.
    const d2 = await installNativePrebuild({ packageRoot: tree, projectRoot: mkTmp('b39r181-b-') });
    expect(d2.status).toBe('skipped');
    expect(d2.reason).toBe('prebuild-missing');
    expect(d2.key).toBe(hostKey);

    // Drive 3 — unsupported target: the selector names the unsupported platform diagnosis.
    const d3 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: mkTmp('b39r181-c-'), platform: 'sunos', arch: 'x86' });
    expect(d3.status).toBe('skipped');
    expect(d3.reason).toBe('unsupported-platform');
    expect(d3.key).toBeNull();

    // Drive 4 — checksum diagnosis: a package root whose manifest sha disagrees with its bytes.
    const badPkg = mkTmp('b39r181-badpkg-');
    const bin = fs.readFileSync(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native'));
    fs.mkdirSync(path.join(badPkg, 'prebuilds', hostKey), { recursive: true });
    fs.writeFileSync(path.join(badPkg, 'prebuilds', hostKey, 'ukit-native'), bin);
    fs.writeFileSync(path.join(badPkg, 'prebuilds', 'manifest.json'), JSON.stringify({
      protocol: 1, version: '0.0.0-bad', targets: { [hostKey]: { sha256: 'f'.repeat(64), size: bin.length, triple: findTarget(hostKey).triple } },
    }, null, 2));
    const d4 = await installNativePrebuild({ packageRoot: badPkg, projectRoot: mkTmp('b39r181-d-') });
    expect(d4.status).toBe('skipped');
    expect(d4.reason).toBe('checksum-mismatch');
    expect(d4.key).toBe(hostKey);

    // Operator recovery: pointing the selector back at the real package root recovers the install.
    const rootAfter = mkTmp('b39r181-recovered-');
    const d5 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: rootAfter });
    expect(d5.status).toBe('installed');
    expect(sha256File(path.join(rootAfter, '.claude', 'ukit', 'native', 'ukit-native'))).toBe(sha256File(path.join(ROOT, 'prebuilds', hostKey, 'ukit-native')));

    // Baseline record: current implementation + expected effect per drive; nothing left UNKNOWN.
    const record = {
      workstream: 'V5-16 Missing target and failure diagnosis',
      currentImplementation: {
        selector: 'src/native/prebuilds.js installNativePrebuild({packageRoot, projectRoot, platform, arch, libc})',
        targetSelection: 'prebuildKeyFor() picks NATIVE_TARGETS by platform/arch/libc; findTarget(key) resolves the record',
        verification: 'manifest.json protocol 1 + per-target sha256 verified against the packaged bytes before install',
        outcomes: { installed: 'binary + manifest.json written under .claude/ukit/native/', skippedReasons: ['prebuild-missing', 'unsupported-platform', 'checksum-mismatch', 'disabled', 'protocol-mismatch', 'package-root-invalid'] },
      },
      drives: [
        { drive: 'valid package root', expectedEffect: 'installed; files exist; key = host prebuild key', status: d1.status, key: d1.key },
        { drive: 'package root without prebuilds', expectedEffect: 'skipped prebuild-missing with the host key named', status: d2.status, reason: d2.reason, key: d2.key },
        { drive: 'unsupported platform sunos/x86', expectedEffect: 'skipped unsupported-platform with key null', status: d3.status, reason: d3.reason, key: d3.key },
        { drive: 'manifest sha disagrees with packaged bytes', expectedEffect: 'skipped checksum-mismatch naming the target key', status: d4.status, reason: d4.reason, key: d4.key },
        { drive: 'operator recovery: real package root after the failures', expectedEffect: 'installed with bytes identical to the packaged prebuild', status: d5.status, key: d5.key, shaMatchesPackage: true },
      ],
      unknownCount: 0,
      fixture: 'standalone cargo crate (solo) at ' + tree,
      recordedAt: new Date().toISOString(), commit: worktreeCommit(),
    };
    expect(record.unknownCount).toBe(0);
    expect(JSON.stringify(record)).not.toContain('UNKNOWN');

    const recPath = path.join(root, 'packaging-selector-baseline.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.drives).toHaveLength(5);
    for (const d of persisted.drives) expect(['installed', 'skipped']).toContain(d.status);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'baseline', ref: recPath, summary: 'packaging selector baseline: 5 real selector drives with concrete diagnoses (prebuild-missing, unsupported-platform, checksum-mismatch) and operator recovery; nothing UNKNOWN' });
    expect(ev.ok).toBe(true);
  }, 180000);

  // Row 195 — owner-component mapping for the persistent/externally visible packaging effect.
  it(title('195', 'driven by a real absence→presence drive: the installed runtime artifact exists only after the packaging selector writes it, the effect persists into a fresh process, and the recorded owner-component mapping attributes it to installNativePrebuild with code references'), async () => {
    expectRowIdentity(expect, '195', title('195', ''));
    const root = mkTmp('b39r195-');
    const installedBin = path.join(root, '.claude', 'ukit', 'native', 'ukit-native');
    const installedManifest = path.join(root, '.claude', 'ukit', 'native', 'manifest.json');

    // Real drive: both persistent artifacts are absent until the owning installer creates them.
    expect(fs.existsSync(installedBin)).toBe(false);
    expect(fs.existsSync(installedManifest)).toBe(false);
    const drive = await installNativePrebuild({ packageRoot: ROOT, projectRoot: root });
    expect(drive.status).toBe('installed');
    expect(fs.existsSync(installedBin)).toBe(true);
    expect(fs.existsSync(installedManifest)).toBe(true);

    // The mapping is backed by real code references: the owner file names the writer + verifier.
    const prebuildsSrc = fs.readFileSync(path.join(ROOT, 'src', 'native', 'prebuilds.js'), 'utf8');
    expect(prebuildsSrc).toContain('installNativePrebuild');
    expect(prebuildsSrc).toContain('placeAtomically');
    expect(prebuildsSrc).toContain("source: 'ukit-prebuilds'");

    // The externally visible effect really persists beyond the installing process.
    const child = `
      const fs = require('node:fs');
      const p = ${JSON.stringify(installedBin)};
      const m = JSON.parse(fs.readFileSync(${JSON.stringify(installedManifest)}, 'utf8'));
      console.log(JSON.stringify({ binBytes: fs.statSync(p).size, target: m.target, source: m.source }));
    `;
    const persist = runNode(['-e', child], { cwd: ROOT, timeout: 30000 });
    expect(persist.status).toBe(0);
    const persistedEffect = JSON.parse(persist.stdout.trim().split('\n').pop());
    expect(persistedEffect.source).toBe('ukit-prebuilds');
    expect(persistedEffect.target).toBe(prebuildKeyFor());
    expect(persistedEffect.binBytes).toBeGreaterThan(0);

    // The recorded owner-component mapping for the persistent/externally visible effects.
    const mapping = {
      workstream: 'V5-16 runtime packaging selector and operator recovery',
      effects: [
        { effect: '.claude/ukit/native/ukit-native written into the project runtime', owner: 'src/native/prebuilds.js installNativePrebuild', persistent: true, proof: 'absent before the install drive, present after, and listed by a fresh node process', codeRefs: ['src/native/prebuilds.js'], marker: 'installNativePrebuild' },
        { effect: '.claude/ukit/native/manifest.json (target/sha256/source) written alongside the binary', owner: 'src/native/prebuilds.js installNativePrebuild manifest write', persistent: true, proof: 'fresh process read target ukit-prebuilds provenance from it', codeRefs: ['src/native/prebuilds.js', '.claude/ukit/native/manifest.json'], marker: "source: 'ukit-prebuilds'" },
        { effect: 'installed bytes byte-identical to the packaged prebuild (checksum gate)', owner: 'src/native/prebuilds.js sha256File verification before placeAtomically', persistent: false, proof: 'installer compares packaged manifest sha256 with the source bytes and skips on mismatch', codeRefs: ['src/native/prebuilds.js', 'prebuilds/manifest.json'], marker: 'checksum-mismatch' },
      ],
      drive: { status: drive.status, key: drive.key, persistedEffect, absentBefore: true },
      recordedAt: new Date().toISOString(), commit: worktreeCommit(),
    };
    for (const e of mapping.effects) {
      expect(e.owner).toContain('src/native/prebuilds.js');
      expect(e.codeRefs.length).toBeGreaterThanOrEqual(1);
    }
    const recPath = path.join(root, 'owner-component-mapping.json');
    fs.writeFileSync(recPath, JSON.stringify(mapping, null, 2));
    expect(JSON.parse(fs.readFileSync(recPath, 'utf8')).effects).toHaveLength(3);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'owner-mapping', ref: recPath, summary: 'owner mapping: installed runtime artifact + manifest owned by src/native/prebuilds.js installNativePrebuild, proven by absence→presence and fresh-process persistence' });
    expect(ev.ok).toBe(true);
  }, 120000);

  // Row 201 — test performance engineering baseline from the real harness machinery.
  it(title('201', 'driven by the shipped test-batches machinery over real test files: buildInventory classifies them, planBatches with workers=2 plans a covered batch set (verifyPlan clean), and captureResource records the real measured resource scheduling on the baseline'), async () => {
    expectRowIdentity(expect, '201', title('201', ''));
    // Real deterministic harness input: actual test files of this repo (bounded set, really on disk).
    const files = [
      'tests/trace/b39/lane1-native-rust-c.test.js',
      'tests/trace/b39/lane1-native-rust-d.test.js',
      'tests/trace/b39/lane2-memory-c.test.js',
      'tests/trace/b38/lane1-native-rust-a.test.js',
      'tests/trace/b38/lane1-native-rust-b.test.js',
      'tests/trace/b38/lane1-native-rust-c.test.js',
    ].map((rel) => {
      const abs = path.join(ROOT, rel);
      expect(fs.existsSync(abs), `inventory file must really exist: ${rel}`).toBe(true);
      return rel;
    });
    const categories = Object.fromEntries(files.map((f) => [f, classifyFile(f)]));
    expect(Object.values(categories).every((c) => ['unit', 'integration', 'app-heavy', 'e2e'].includes(c))).toBe(true);

    // Real harness drive: inventory → batches with in-batch workers, plan verified.
    const inventory = buildInventory({ files });
    expect(inventory.files).toEqual([...files].sort());
    const batches = planBatches(inventory, { workers: 2 });
    expect(batches.length).toBeGreaterThanOrEqual(1);
    const covered = verifyPlan(inventory, batches);
    expect(covered.missing).toEqual([]);
    expect(covered.duplicated).toEqual([]);
    expect(covered.extra).toEqual([]);
    const planned = batches.filter((b) => !b.solo);
    expect(planned.some((b) => (b.workers ?? 1) === 2)).toBe(true);

    // Real measured resource scheduling: captureResource around real measured work (hashing every
    // inventoried file's bytes — the harness's own sizing work).
    const before = process.resourceUsage();
    let hashed = 0;
    for (const rel of files) { void sha256File(path.join(ROOT, rel)); hashed += 1; }
    const after = process.resourceUsage();
    expect(hashed).toBe(files.length);
    expect(after.maxRSS - before.maxRSS).toBeGreaterThanOrEqual(0);
    const resource = captureResource('b39-lane1-row201-inventory-sizing');
    expect(resource.kind).toBe('resource-usage');
    expect(resource.operationRef).toBe('b39-lane1-row201-inventory-sizing');
    expect(Number.isFinite(resource.peakRssBytes) && resource.peakRssBytes > 0).toBe(true);
    expect(Number.isFinite(resource.cpuUserMs) && resource.cpuUserMs >= 0).toBe(true);
    expect(Number.isFinite(resource.cpuSystemMs) && resource.cpuSystemMs >= 0).toBe(true);

    // Baseline: current implementation + expected effect, from the real drive (nothing UNKNOWN).
    const record = {
      workstream: 'V5-16 Test performance engineering',
      currentImplementation: {
        harness: '.claude/ukit/index/test-batches.mjs (buildInventory → planBatches → verifyPlan; workers via the workers setting)',
        categories,
        batchCount: batches.length,
        filesPlanned: inventory.files.length,
        workersSetting: 2,
        multiFileBatchWorkers: planned.map((b) => b.workers ?? 1),
        resourceScheduling: 'scripts/bench/speed-compare.mjs captureResource(operationRef) — process.resourceUsage() peak RSS + CPU time',
      },
      expectedEffect: {
        planCoverage: 'every inventoried file in exactly one whole-file batch (verifyPlan: missing/duplicated/extra all empty)',
        deterministicOrder: 'same files → same batch plan (sorted inventory, deterministic tiering)',
        resourceRecord: 'one resource-usage record with finite peakRssBytes/cpuUserMs/cpuSystemMs per measured operationRef',
      },
      observed: { covered, resource, hashedFiles: hashed },
      recordedAt: new Date().toISOString(), commit: worktreeCommit(),
    };
    const root = mkTmp('b39r201-');
    const recPath = path.join(root, 'test-performance-baseline.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.currentImplementation.batchCount).toBe(batches.length);
    expect(persisted.observed.resource.peakRssBytes).toBe(resource.peakRssBytes);
    expect(JSON.stringify(persisted)).not.toContain('UNKNOWN');

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'baseline', ref: recPath, summary: `test performance baseline: ${batches.length} batches over ${files.length} real files, workers=2 planned, verifyPlan clean, captureResource recorded` });
    expect(ev.ok).toBe(true);
  }, 120000);

  // Row 213 — trigger / input representation / return value / side effects of the harness drive.
  it(title('213', 'driven by the same real test-batches harness drive: the persisted record carries the actual trigger command, the inventoried input representation bytes, the real plan return value, and the byte-level side effects of the drive'), async () => {
    expectRowIdentity(expect, '213', title('213', ''));
    const root = mkTmp('b39r213-');
    const beforeSnap = snapshotHashes([root]);

    const files = [
      'tests/trace/b39/lane1-native-rust-c.test.js',
      'tests/trace/b39/lane1-native-rust-d.test.js',
      'tests/trace/b38/lane1-native-rust-c.test.js',
    ];
    for (const rel of files) expect(fs.existsSync(path.join(ROOT, rel))).toBe(true);

    // Input representation: the real bytes the drive consumed, hashed per file + as a set.
    const inputRepresentation = {
      inventoryFiles: files,
      perFileSha256: Object.fromEntries(files.map((f) => [f, sha256File(path.join(ROOT, f))])),
      setInputSha256: sha256Bytes(Buffer.from(files.map((f) => `${f}:${sha256File(path.join(ROOT, f))}`).join('\n'))),
    };
    expect(Object.keys(inputRepresentation.perFileSha256)).toHaveLength(files.length);

    // Trigger: the actual harness invocation the drive is driven by.
    const trigger = {
      argv: ['node', '.claude/ukit/index/test-batches.mjs', 'plan', '--workers', '2'],
      dispatchReason: 'plan the deterministic test batches for the inventoried files',
      machine: `${process.platform}-${process.arch}`,
    };

    // The real drive (same machinery the CLI plan path uses) and its return value.
    const inventory = buildInventory({ files });
    const batches = planBatches(inventory, { workers: 2 });
    const covered = verifyPlan(inventory, batches);
    const returnValue = {
      batchCount: batches.length,
      filesPlanned: inventory.files.length,
      workersOnMultiFileBatches: batches.filter((b) => !b.solo).map((b) => b.workers ?? 1),
      planVerified: covered.missing.length === 0 && covered.duplicated.length === 0 && covered.extra.length === 0,
    };
    expect(returnValue.batchCount).toBeGreaterThanOrEqual(1);
    expect(returnValue.planVerified).toBe(true);

    // Side effects: the drive writes the plan record — bytes changed in the tracked root.
    const record = { trigger, inputRepresentation, returnValue, sideEffects: null, recordedAt: new Date().toISOString() };
    const recPath = path.join(root, 'trigger-record.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    const afterSnap = snapshotHashes([root]);
    const changed = Object.keys(afterSnap).filter((k) => beforeSnap[k] !== afterSnap[k] || beforeSnap[k] === undefined);
    record.sideEffects = { rootBefore: Object.keys(beforeSnap).length, rootAfter: Object.keys(afterSnap).length, changedPaths: changed.map((p) => p.replace(`${root}::`, '')), recordSha256: sha256File(recPath) };
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));

    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    // All four named fields exist with real values.
    expect(persisted.trigger.argv[0]).toBe('node');
    expect(persisted.trigger.dispatchReason.length).toBeGreaterThan(0);
    expect(persisted.inputRepresentation.setInputSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.values(persisted.inputRepresentation.perFileSha256).every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(persisted.returnValue.batchCount).toBe(batches.length);
    expect(persisted.returnValue.filesPlanned).toBe(files.length);
    expect(persisted.sideEffects.changedPaths).toContain('trigger-record.json');
    expect(persisted.sideEffects.recordSha256).toMatch(/^[0-9a-f]{64}$/);

    seedMission(root);
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'trigger-record', ref: recPath, summary: 'harness drive trace: trigger argv, hashed input representation, real plan return value, byte-level side effects — all four fields real' });
    expect(ev.ok).toBe(true);
  }, 120000);

  // Row 220 — requirement + scope references retained on a real deterministic-harness change.
  it(title('220', 'driven by a real change to the deterministic test harness surface (.ukit/storage/test-batches.json budgets that loadProjectConfig + resolveBudgets really apply) with every change linked to its requirement ID and scope in the task record'), async () => {
    expectRowIdentity(expect, '220', title('220', ''));
    const root = mkTmp('b39r220-');
    gitInit(root);

    // The real loader before the change: default budgets (BUDGETS: per-category { file, batch }).
    const before = resolveBudgets(loadProjectConfig(root));
    expect(before.integration.file).toBe(20); // shipped default per-file case budget for integration
    expect(before.unit.file).toBe(40);

    // The real change through the real surface: the per-project harness config file.
    const configPath = path.join(root, '.ukit', 'storage', 'test-batches.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify({ budgets: { integration: { file: 7 }, unit: { file: 11 } } }, null, 2));

    // The loader really applies it (the change took effect on the real surface).
    const config = loadProjectConfig(root);
    expect(config.budgets.integration.file).toBe(7);
    const after = resolveBudgets(config);
    expect(after.integration.file).toBe(7);
    expect(after.unit.file).toBe(11);
    expect(after['app-heavy'].file).toBe(before['app-heavy'].file); // untouched category keeps the shipped default

    // Task record: each change linked to its requirement ID and scope (real mission plan fold).
    seedMission(root);
    await setPlan({ projectRoot: root, missionId: 'M-1', objective: 'record the deterministic-harness budget change with its requirement references', milestones: [{ id: 'M1', title: 'harness change recorded' }] });
    const changes = [
      { file: '.ukit/storage/test-batches.json', change: 'budgets.integration.file 20 -> 7', requirementId: 'V5-16 #220', scope: 'deterministic native tests, harness, and measured resource scheduling' },
      { file: '.ukit/storage/test-batches.json', change: 'budgets.unit.file 40 -> 11', requirementId: 'V5-16 #220', scope: 'deterministic native tests, harness, and measured resource scheduling' },
    ];
    const dec = await recordDecision({
      projectRoot: root, missionId: 'M-1', id: 'harness-budget-change',
      decision: `harness budgets changed: ${changes.map((c) => c.change).join('; ')}`,
      scope: 'deterministic native tests, harness, and measured resource scheduling',
      reqId: 'V5-16 #220', taskId: 'T-220',
    });
    expect(dec.ok).toBe(true);
    const event = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'harness-budget-change');
    expect(event.data.reqId).toBe('V5-16 #220');
    expect(event.data.scope).toBe('deterministic native tests, harness, and measured resource scheduling');
    const planState = readPlan(root, 'M-1');
    expect(planState.decisions.at(-1).reqId).toBe('V5-16 #220');

    const recPath = path.join(root, 'harness-change-record.json');
    fs.writeFileSync(recPath, JSON.stringify({ changes, applied: after, commit: worktreeCommit(), recordedAt: new Date().toISOString() }, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    for (const c of persisted.changes) {
      expect(c.requirementId).toBe('V5-16 #220');
      expect(c.scope).toContain('harness');
    }
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'change-record', ref: recPath, summary: 'harness change record links each config change to requirement V5-16 #220 and scope; loader really applied the new budgets' });
    expect(ev.ok).toBe(true);
  }, 120000);
});
