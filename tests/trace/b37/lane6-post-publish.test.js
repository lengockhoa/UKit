// @test-size large — honest resource profile: these rows drive the REAL npm registry and a REAL
// installed consumer. `npm i -g @ngockhoale/ukit` runs once (memoized) into an isolated temp
// PREFIX + HOME; every `ukit` invocation runs with HOME/PREFIX/npm_config_prefix pointed at the
// temp dirs; the REAL host home is only ever READ (top-level snapshot) and asserted untouched.
// 5.2.80 is already published, so these rows are drivable against the live channel now; version
// checks are bump-tolerant (`semverAtLeast`) — never an equality pin on the live channel.
// Exact-version binding stays on recorded artifacts (publish decision records, receipts).
//
// b37 lane 6, POST-PUBLISH rows (pool-plan §Lane 6), file split per /b37/lane6-rows.json refs:
//   V5-11:205/206/241/243 — real registry/consumer evidence: installed normal command +
//     applicable supported update; prebuilt behavior + installed executable identity; the tested
//     predecessor-to-candidate route through the real update path; manifest vs installed entry
//     identity.
//   V5-05:462 / V5-06:462 / V5-08:462 / V5-20:462 — the delivery-scope determination generated
//     against the REAL published candidate (version + candidate bound from the newest COMPLETE
//     publish decision record), each slice carried forward with its recorded reason and evidence
//     pointer.
// One literal it() per ledger row. Cases: 8.
import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  ROOT, deliveryScopeDrive, expectGapTie, expectRowIdentity, homeSnapshot, installedLatestDrive,
  predecessorUpdateDrive, registryManifest, runUkit, semverAtLeast, teardownLane6Drives, tmpTracker,
} from './lane6-helpers.mjs';

afterAll(teardownLane6Drives);

const IDENTITY_LABEL = 'b37 lane-6 post-publish row identity';

// ---------------------------------------------------------------------------
// V5-11 — real registry/consumer evidence (the installed consumer in an isolated prefix).
// ---------------------------------------------------------------------------
const drive205 = async () => {
  const inst = await installedLatestDrive();
  expect(inst.installedPkg.name, 'the installed consumer is the real published package').toBe('@ngockhoale/ukit');
  expect(semverAtLeast(inst.installedVersion, inst.registry.version), `the installed consumer is at the registry latest channel or later (installed ${inst.installedVersion}, registry ${inst.registry.version})`).toBe(true);

  // The installed normal command: the real bin link executes the real CLI in the isolated env.
  const beforeHome = homeSnapshot();
  const version = runUkit(inst.binPath, ['--version'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 120_000 });
  expect(version.status, `the installed ukit --version runs (${String(version.stderr).slice(-200)})`).toBe(0);
  expect(String(version.stdout), `the installed normal command reports the installed version (${String(version.stdout).trim()})`).toContain(inst.installedVersion);

  // The applicable supported update: the real `ukit update --no-install` route in the same
  // isolated HOME/PREFIX (its nested npm work never touches the real global tree or home).
  const update = runUkit(inst.binPath, ['update', '--no-install'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 240_000 });
  expect(update.status, `the supported update route completes (${String(update.stderr).slice(-300)})`).toBe(0);
  expect(String(update.stdout), 'the already-latest install reports the installed version as the latest channel entry').toContain('(already the latest)');
  expect(String(update.stdout), 'the already-latest install names the real installed version').toContain(inst.installedVersion);
  expect(String(update.stdout), 'no version transition is claimed for an already-latest install').not.toContain('Updated:');
  expect(homeSnapshot(), 'the real host home is untouched by the whole installed-command + update route (top-level snapshot identical)').toEqual(beforeHome);
};

const drive206 = async () => {
  const inst = await installedLatestDrive();
  const manifest = registryManifest(inst.installedVersion);

  // Installed executable identity: the shipped bin entry is a real node script behind the
  // `ukit` bin link, and the installed package declares the manifest's bin mapping.
  const binText = fs.readFileSync(inst.binPath, 'utf8');
  expect(binText.startsWith('#!/usr/bin/env node'), 'the installed bin entry is a real executable node script').toBe(true);
  expect(manifest.bin?.ukit, 'the registry manifest declares the ukit bin mapping').toBe('bin/ukit');
  expect(inst.installedPkg.bin?.ukit, 'the installed package declares the same bin mapping').toBe('bin/ukit');
  expect(path.basename(inst.binPath), 'the bin link really is the ukit entrypoint').toBe('ukit');

  // Prebuilt behavior from the INSTALLED artifact: the shipped prebuilds manifest + SHA256SUMS
  // identify the host binary, installNativePrebuild (the installed copy) places it in a real
  // project layout, and the installed loader runs a real hash op through the native backend
  // whose digests match the deterministic JS reference over the same bytes.
  const installedPrebuilds = path.join(inst.pkgRoot, 'prebuilds');
  const prebuildIndex = JSON.parse(fs.readFileSync(path.join(installedPrebuilds, 'manifest.json'), 'utf8'));
  expect(prebuildIndex.protocol, 'the installed prebuilds manifest carries the shipped protocol').toBe(1);
  const installPrebuild = await import(pathToFileURL(path.join(inst.pkgRoot, 'src', 'native', 'prebuilds.js')).href);
  const proj = tmpTracker().tmp('b37-native-proj');
  const placed = await installPrebuild.installNativePrebuild({ packageRoot: inst.pkgRoot, projectRoot: proj });
  expect(placed.status, `the installed prebuild installer places the host binary (got ${placed.status}: ${placed.reason ?? ''})`).toBe('installed');
  const nativeDir = path.join(proj, '.claude', 'ukit', 'native');
  const nativeManifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
  expect(nativeManifest.platform, 'the placed manifest names the real host platform').toBe(`${process.platform}-${process.arch}`);
  expect(nativeManifest.source, 'the placed manifest records its prebuilds origin').toBe('ukit-prebuilds');
  const binName = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
  const placedBinSha = createHash('sha256').update(fs.readFileSync(path.join(nativeDir, binName))).digest('hex');
  expect(placedBinSha, 'the placed binary bytes hash to the manifest sha256').toBe(nativeManifest.sha256);
  const sums = fs.readFileSync(path.join(installedPrebuilds, 'SHA256SUMS'), 'utf8');
  expect(sums, `the shipped SHA256SUMS carries the host target entry (${nativeManifest.target})`).toContain(`${nativeManifest.target}/${binName}`);
  const sumsSha = sums.split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p.length === 2 && p[1] === `${nativeManifest.target}/${binName}`).map((p) => p[0])[0];
  expect(sumsSha, 'the SHA256SUMS entry for the host target matches the actually placed binary').toBe(placedBinSha);

  // Real prebuilt behavior: hash real bytes through the INSTALLED loader + the placed backend.
  const fx = tmpTracker().tmp('b37-native-fx');
  fs.writeFileSync(path.join(fx, 'a.js'), 'const a = 1;\n');
  fs.writeFileSync(path.join(fx, 'nested.js'), 'export const b = "b37 prebuilt";\n');
  const rels = ['a.js', 'nested.js'];
  const expectedSha = (rel) => createHash('sha256').update(fs.readFileSync(path.join(fx, rel))).digest('hex');
  const { nativeHashFiles } = await import(pathToFileURL(path.join(inst.pkgRoot, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')).href);
  const digests = await nativeHashFiles(fx, rels, { maxBytes: 1_000_000, timeoutMs: 60_000, nativeDir });
  expect(digests, 'the installed loader resolves the placed native backend (never a silent JS fallback)').toBeTruthy();
  for (const rel of rels) {
    expect(digests.get(rel), `the native backend digests ${rel} for real`).toBe(expectedSha(rel));
  }

  // The installed entry is verified by the shipped verifier in a dedicated child process whose
  // env carries ONLY the isolated HOME/PREFIX (the real home is never consulted).
  const child = spawnSync(process.execPath, ['-e', VERIFY_CHILD], {
    encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024, env: { ...inst.isoEnv, B37_REPO_ROOT: ROOT },
  });
  expect(child.status, `the verifier child runs (${String(child.stderr).slice(-300)})`).toBe(0);
  const verdict = JSON.parse(String(child.stdout).split('B37VERIFY:').pop().trim());
  // npm 10.9.4 records no tarball integrity for --prefix global installs (no hidden
  // .package-lock.json is written), so the shipped verifier honestly reports 'unverifiable'
  // with its exact note — never a fabricated 'ok'. Either shipped verdict is a real
  // confirmation: name/version are always verified, and integrity is either matched ('ok')
  // or honestly reported as unrecorded with zero identity problems.
  expect(['ok', 'unverifiable'].includes(verdict.status), `the shipped verifier confirms the installed entry (status ${verdict.status}, problems: ${JSON.stringify(verdict.problems)})`).toBe(true);
  expect(verdict.problems, 'the verifier records no identity problem').toEqual([]);
  if (verdict.status === 'unverifiable') {
    expect(verdict.notes.join(' '), 'the unverifiable verdict names exactly what npm did not record (never a fabricated integrity match)').toContain('no local tarball integrity recorded by npm — only name/version were verified');
  }
};

// Dedicated child driver for drive206: imports the shipped verifier and prints its verdict.
const VERIFY_CHILD = [
  "const path = require('node:path');",
  "const { pathToFileURL } = require('node:url');",
  '(async () => {',
  "  const mod = await import(pathToFileURL(path.join(process.env.B37_REPO_ROOT, 'src/core/update.js')).href);",
  "  console.log('B37VERIFY:' + JSON.stringify(mod.verifyInstalledPackage({})));",
  '})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });',
].join('\n');

const drive241 = async () => {
  const drive = await predecessorUpdateDrive();
  expect(drive.kind).toBe('update-route-record');
  expect(drive.predecessor, 'the route starts from a real published predecessor below the latest channel').toBeTruthy();
  expect(drive.output, `the real update path prints the tested transition (${drive.predecessor} -> ${drive.newVersion})`).toContain(`Updated: ${drive.predecessor} -> ${drive.newVersion}`);
  expect(semverAtLeast(drive.newVersion, drive.predecessor) && drive.newVersion !== drive.predecessor, 'the route lands ahead of the predecessor').toBe(true);
  expect(semverAtLeast(drive.newVersion, '5.2.80'), `the landed candidate is at the claimed support level 5.2.80 or later (got ${drive.newVersion})`).toBe(true);
  expect(drive.installedPkgAfter.version, 'the isolated prefix really holds the landed candidate after the update').toBe(drive.newVersion);
  expect(drive.installedPkgAfter.name).toBe('@ngockhoale/ukit');
  expect(drive.drive, 'the whole route ran in the isolated prefix/home with a neutral cwd').toMatchObject({ isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true });
  expect(drive.homeUntouched, 'the real host home is only read, never written').toBe(true);
  expect(drive.registry.latest, 'the route targets the real registry latest channel').toBeTruthy();
};

const drive243 = async () => {
  const inst = await installedLatestDrive();
  const manifest = registryManifest(inst.installedVersion);
  // npm view serves dotted fields FLAT ("dist.integrity", "dist.tarball"); the nested fallback
  // keeps the assertions honest if a future npm output shape nests them again.
  const distIntegrity = manifest['dist.integrity'] ?? manifest.dist?.integrity;
  const distTarball = manifest['dist.tarball'] ?? manifest.dist?.tarball;
  expect(manifest.name, 'the registry manifest names the real package').toBe('@ngockhoale/ukit');
  expect(manifest.version, 'the installed version equals the manifest version (expected identity)').toBe(inst.installedPkg.version);
  expect(manifest.bin?.ukit, 'the manifest bin mapping equals the installed entry mapping').toBe(inst.installedPkg.bin?.ukit);
  expect(distIntegrity, 'the manifest carries the real tarball integrity').toBeTruthy();
  expect(String(distTarball ?? ''), `the manifest tarball is the published artifact for ${inst.installedVersion}`).toContain(`/ukit/-/ukit-${inst.installedVersion}.tgz`);

  // Installed-entry identity against the REAL published artifact: the exact published tarball is
  // packed from the registry (isolated HOME cache), its recomputed sha512 integrity must equal
  // the manifest's served dist.integrity, and the files npm actually installed must be
  // byte-identical to the tarball's copies. npm 10.9.4 writes no hidden .package-lock.json for
  // --prefix global installs, so byte identity against the served artifact — not a lockfile
  // entry — is the honest installed-entry identity proof here.
  const packDir = tmpTracker().tmp('b37-pack-243');
  const pack = spawnSync('npm', ['pack', `${'@ngockhoale/ukit'}@${inst.installedVersion}`, '--pack-destination', packDir], {
    cwd: ROOT, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024, env: inst.isoEnv,
  });
  expect(pack.status, `npm pack fetches the exact published artifact (${String(pack.stderr).slice(-300)})`).toBe(0);
  const tgzName = fs.readdirSync(packDir).find((f) => f.endsWith('.tgz'));
  expect(tgzName, 'the pack run produced the published tarball artifact').toBeTruthy();
  const tgz = fs.readFileSync(path.join(packDir, tgzName));
  expect(`sha512-${createHash('sha512').update(tgz).digest('base64')}`, 'the packed artifact integrity equals the manifest dist integrity the registry serves').toBe(distIntegrity);
  const extract = spawnSync('tar', ['-xzf', path.join(packDir, tgzName), '-C', packDir], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
  });
  expect(extract.status, `the published tarball extracts (${String(extract.stderr).slice(-200)})`).toBe(0);
  for (const rel of ['package.json', 'bin/ukit', 'prebuilds/manifest.json', 'prebuilds/SHA256SUMS']) {
    const fromArtifact = fs.readFileSync(path.join(packDir, 'package', rel));
    const installed = fs.readFileSync(path.join(inst.pkgRoot, rel));
    expect(fromArtifact.equals(installed), `the installed ${rel} is byte-identical to the published artifact's copy`).toBe(true);
  }
  const installedBin = fs.readFileSync(inst.binPath, 'utf8');
  expect(installedBin.startsWith('#!/usr/bin/env node'), 'the installed entry behind the bin link is the shipped executable script').toBe(true);
};

// ---------------------------------------------------------------------------
// V5-05/06/08/20:462 — carry forward (delivery-scope determination against the REAL published
// candidate).
// ---------------------------------------------------------------------------
const drive462 = async (ws) => {
  const drive = await deliveryScopeDrive();
  expect(drive.kind).toBe('delivery-scope-determination-record');
  const slice = drive.sliceOf(ws);
  expect(slice, `${ws}:462 is determined in the record`).toBeTruthy();
  expect(slice.determination, `${ws}:462 carries the verified slice forward (related required work still integrated)`).toBe('carried-forward');
  expect(slice.reason, `${ws}:462 records the shipped carried-forward reason`).toBe(drive.constants.CARRIED_FORWARD_REASON(ws));
  expect(slice.version, `${ws}:462 is tied to the REAL published version`).toBe(drive.version);
  expect(slice.candidate, `${ws}:462 is tied to the REAL published candidate fingerprint`).toBe(drive.candidate);
  expect(slice.evidence.item, `${ws}:462 points at its own ledger closure item (${ws}:461)`).toBe(`${ws}:461`);
  expect(slice.evidence.batch, `${ws}:462 carries the batch evidence batch id`).toBe(drive.record.batch);
  expect(slice.evidence.drivingTest, `${ws}:462 names the shipped driving test`).toBe(drive.constants.DRIVING_TEST);
  expect(drive.record.publishGate.required, `${ws}:462 record keeps the flip-time regeneration gate`).toBe(true);
  expect(semverAtLeast(drive.registry.version, drive.version), `the npm registry serves the recorded channel or later (registry ${drive.registry.version} >= record ${drive.version})`).toBe(true);
  return drive;
};

// ---------------------------------------------------------------------------

describe('b37 lane 6 (post-publish) — V5-11 real registry/consumer evidence rows', () => {
  it('[V5-11:205] Run the installed normal command and applicable supported update. — driven: the real published package installed into an isolated temp PREFIX+HOME; the real bin link runs `ukit --version` and the real `ukit update --no-install` route (already-latest path, no transition claimed) with the real host home asserted untouched by a top-level snapshot', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11', '205', '[V5-11:205] Run the installed normal command and applicable supported update.', IDENTITY_LABEL);
    expectGapTie('V5-11', '205', IDENTITY_LABEL);
    await drive205();
  });

  it('[V5-11:206] Verify prebuilt behavior and installed executable identity under claimed support. — driven: from the INSTALLED artifact — bin entry/shebang + manifest bin mapping identity; prebuilds manifest protocol + SHA256SUMS entry matching the actually placed host binary; installNativePrebuild (installed copy) into a real project layout; a real hash op through the installed loader whose digests match the JS reference; the shipped verifyInstalledPackage verdict in a dedicated isolated-env child', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11', '206', '[V5-11:206] Verify prebuilt behavior and installed executable identity under claimed support.', IDENTITY_LABEL);
    expectGapTie('V5-11', '206', IDENTITY_LABEL);
    await drive206();
  });

  it('[V5-11:241] [Verify Supported upgrade graph] Prove explicit tested predecessor-to-candidate route through normal ukit update at the actual support level claimed by this workstream. — driven: the version immediately below the registry latest installed into an isolated prefix, the real `ukit update --no-install` route printing the tested predecessor->candidate transition, the prefix really holding the landed candidate (>= 5.2.80), and the real home untouched', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11', '241', '[V5-11:241] [Verify Supported upgrade graph] Prove explicit tested predecessor-to-candidate route through normal ukit update at the actual support level claimed by this workstream.', IDENTITY_LABEL);
    expectGapTie('V5-11', '241', IDENTITY_LABEL);
    await drive241();
  });

  it('[V5-11:243] Compare its real manifest and installed entry with expected identity. — driven: the registry manifest (flat npm-view keys: name/version/bin/dist.integrity/dist.tarball) compared field-by-field against the installed package.json + bin entry, plus byte-identity of the installed entry against the exact published tarball (npm pack @<installed-version> in the isolated HOME) whose recomputed sha512 integrity equals the served dist.integrity', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-11', '243', '[V5-11:243] Compare its real manifest and installed entry with expected identity.', IDENTITY_LABEL);
    expectGapTie('V5-11', '243', IDENTITY_LABEL);
    await drive243();
  });
});

describe('b37 lane 6 (post-publish) — carry-forward rows against the real published candidate', () => {
  it('[V5-05:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated. — driven: the delivery-scope determination generated against the REAL publish record (version + candidate), the V5-05 slice carried forward with the shipped reason, its own :461 evidence item + driving test, the flip-time regeneration gate, and the registry at or above the recorded channel', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-05', '462', '[V5-05:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated.', IDENTITY_LABEL);
    expectGapTie('V5-05', '462', IDENTITY_LABEL);
    await drive462('V5-05');
  });

  it('[V5-06:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated. — driven: the same real determination record, the V5-06 slice carried forward with the shipped reason, its own :461 evidence item + driving test, the flip-time regeneration gate, and the registry at or above the recorded channel', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-06', '462', '[V5-06:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated.', IDENTITY_LABEL);
    expectGapTie('V5-06', '462', IDENTITY_LABEL);
    await drive462('V5-06');
  });

  it('[V5-08:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated. — driven: the same real determination record, the V5-08 slice carried forward with the shipped reason, its own :461 evidence item + driving test, the flip-time regeneration gate, and the registry at or above the recorded channel', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-08', '462', '[V5-08:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated.', IDENTITY_LABEL);
    expectGapTie('V5-08', '462', IDENTITY_LABEL);
    await drive462('V5-08');
  });

  it('[V5-20:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated. — driven: the same real determination record, the V5-20 slice carried forward with the shipped reason, its own :461 evidence item + driving test, the flip-time regeneration gate, and the registry at or above the recorded channel', { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-20', '462', '[V5-20:462] Carry current candidate and proof forward to the v5 release when related required work is still being integrated.', IDENTITY_LABEL);
    expectGapTie('V5-20', '462', IDENTITY_LABEL);
    await drive462('V5-20');
  });
});
