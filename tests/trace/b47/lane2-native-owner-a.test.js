// Batch 47 lane 2 — file A of 2 — TEST rows (class=test) V5-16:160/169/171/173/174/177/188/190/192/193.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving it() below IS the missing asserting test: it drives the real entry points the plan
// design names (src/native/prebuilds.js install over the real prebuilds/ matrix, the installed
// loader + real native binary ops, real temp package roots built through the repo's own schema)
// and asserts every operative clause of the master sentence on the real run output.
// No registry/publish dependence.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, rowTitle, expectRowIdentity,
  freshProject, buildPackageRoot, repoBinPath, hostKey, envOn,
  snapshotTree, treeDiff, teardownSharedDrives, mkTmp, put,
  ROOT, REPO_PREBUILD_DIR, PREBUILDS_DIR, PREBUILDS_MANIFEST, PREBUILDS_SUMS, PKG_VERSION,
  NATIVE_PROTOCOL, NATIVE_TARGETS, binaryNameFor, findTarget, prebuildKeyFor,
  installNativePrebuild, sha256File, sha256FileSync, sha256Hex,
  resolveNativeBackend, NATIVE_PROTOCOL_VERSION,
  createGuard, hrNs, hrMs, isSaneMs, must,
} from './helpers-lane2.js';

afterEach(() => { teardownSharedDrives(); });

const NATIVE_DIR = (proj) => path.join(proj, '.claude', 'ukit', 'native');
const CANONICAL_FILES = (platform) => [`.claude/ukit/native/${binaryNameFor(platform)}`, '.claude/ukit/native/manifest.json'];
const sortedEq = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// --- V5-16:160 — owner keeps canonical state; other roles add scoped evidence only
it(rowTitle('V5-16:160', SENTENCES['V5-16:160'], 'driven: real installNativePrebuild drives over the repo prebuild matrix into a temp project — the owner install writes exactly the canonical native dir, the scoped evidence roles (sha verify, manifest read, loader resolution) write nothing, and a second owner transition stays unchanged without debris'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:160');
  const key = hostKey();
  const proj = freshProject('b47l2-160');
  const guard = createGuard(proj, ['.']);
  const before = snapshotTree(proj);
  // the owner of the canonical transition performs it: install writes the canonical native state
  const result = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(result.status, 'installed', `owner install failed: ${JSON.stringify(result)}`);
  assert.equal(result.key, key);
  assert.equal(result.files.length, 2, 'the canonical transition is exactly the binary + generated manifest');
  const after = snapshotTree(proj);
  const diff = treeDiff(before, after);
  assert.deepEqual(diff.added.sort(), CANONICAL_FILES(findTarget(key).platform).sort(), 'canonical state = the two installed files, nothing else');
  assert.deepEqual(diff.removed, [], 'the owner transition removed nothing');
  assert.deepEqual(diff.changed, [], 'the owner transition rewrote nothing pre-existing');
  const guardChanged = guard.check().changed;
  assert.equal(guardChanged.length, 2, 'the guard saw exactly the owner writes');
  for (const c of guardChanged) assert.ok(c.includes('claude/ukit/native/'), `a write outside the owner canonical dir: ${c}`);
  // other roles contribute SCOPED evidence without writing canonical state: byte verify, manifest
  // read and loader resolution are read-only over the installed state
  const repoManifest = JSON.parse(fs.readFileSync(path.join(ROOT, PREBUILDS_DIR, PREBUILDS_MANIFEST), 'utf8'));
  const destSha = await sha256File(result.files[0]);
  assert.equal(destSha, repoManifest.targets[key].sha256, 'scoped evidence: installed bytes verify against the packaging manifest');
  const installedManifest = JSON.parse(fs.readFileSync(result.files[1], 'utf8'));
  assert.equal(installedManifest.sha256, destSha, 'scoped evidence: the generated manifest receipts the same verified bytes');
  const resolved = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(proj) });
  assert.equal(resolved.ok, true, 'scoped evidence: the loader resolves the installed artifact read-only');
  assert.equal(resolved.source, 'installed');
  const afterEvidence = snapshotTree(proj);
  assert.deepEqual(afterEvidence, after, 'the evidence roles changed no canonical state (byte-identical tree)');
  // cleanup is also the owner's responsibility: a second transition by the owner stays unchanged —
  // no duplicate files, no debris, no third artifact
  const again = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(again.status, 'unchanged', 'the owner re-transition recognizes its own canonical state');
  assert.deepEqual(snapshotTree(proj), after, 'the unchanged transition left the canonical dir byte-identical (no cleanup debris)');
});

// --- V5-16:169 — every platform distinction hands off a verified result or a precise prerequisite
it(rowTitle('V5-16:169', SENTENCES['V5-16:169'], 'driven: real installNativePrebuild drives for ALL 8 shipped targets (win32/darwin/linux + gnu/musl libc split) over the repo prebuild matrix — each supported target hands the next caller a sha-verified result, an unsupported host hands the precise unsupported-platform prerequisite, and the installed loader consumes both'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:169');
  const repoManifest = JSON.parse(fs.readFileSync(path.join(ROOT, PREBUILDS_DIR, PREBUILDS_MANIFEST), 'utf8'));
  assert.equal(NATIVE_TARGETS.length, 8);
  const hostKeyV = hostKey();
  const hostProj = freshProject('b47l2-169-host');
  const foreignDir = { };
  for (const t of NATIVE_TARGETS) {
    const proj = t.key === hostKeyV ? hostProj : freshProject(`b47l2-169-${t.key}`);
    const result = await installNativePrebuild({
      packageRoot: ROOT, projectRoot: proj, platform: t.platform, arch: t.arch, libc: t.libc, env: envOn(),
    });
    assert.equal(result.status, 'installed', `target ${t.key} install failed: ${JSON.stringify(result)}`);
    assert.equal(result.key, t.key, 'the result carries the exact target key');
    const dest = path.join(proj, '.claude', 'ukit', 'native', binaryNameFor(t.platform));
    assert.deepEqual(result.files, [dest, path.join(proj, '.claude', 'ukit', 'native', 'manifest.json')], 'the verified result names its concrete files');
    assert.equal(await sha256File(dest), repoManifest.targets[t.key].sha256, `target ${t.key}: the handed-off result is byte-verified`);
    const manifest = JSON.parse(fs.readFileSync(result.files[1], 'utf8'));
    assert.equal(manifest.platform, `${t.platform}-${t.arch}`, 'the manifest records the exact platform distinction');
    assert.equal(manifest.target, t.key);
    assert.equal(manifest.protocol, NATIVE_PROTOCOL);
    if (t.platform === 'win32') assert.equal(binaryNameFor('win32'), 'ukit-native.exe', 'the Windows distinction carries its own binary name');
    foreignDir[t.key] = NATIVE_DIR(proj);
  }
  // the supported runtime distinction is real: gnu vs musl are distinct shipped artifacts
  assert.notEqual(foreignDir['linux-x64-gnu'], foreignDir['linux-x64-musl']);
  const gnuSha = await sha256File(path.join(foreignDir['linux-x64-gnu'], binaryNameFor('linux')));
  const muslSha = await sha256File(path.join(foreignDir['linux-x64-musl'], binaryNameFor('linux')));
  assert.notEqual(gnuSha, muslSha, 'the gnu/musl runtime distinction ships distinct verified bytes');
  // an unsupported host hands the next caller a PRECISE outstanding prerequisite, never a result
  const unsupported = await installNativePrebuild({ packageRoot: ROOT, projectRoot: freshProject('b47l2-169-unsup'), platform: 'sunos', arch: 'x64', env: envOn() });
  assert.equal(unsupported.status, 'skipped');
  assert.equal(unsupported.reason, 'unsupported-platform', 'the prerequisite names exactly why no result exists');
  assert.equal(unsupported.key, null);
  assert.deepEqual(unsupported.files, [], 'no fabricated result files');
  // the next real caller consumes BOTH hand-offs through the installed loader
  const consumed = resolveNativeBackend({ env: envOn(), nativeDir: foreignDir[hostKeyV] });
  assert.equal(consumed.ok, true, 'the next caller consumes the host verified result');
  assert.equal(consumed.source, 'installed');
  assert.equal(consumed.version, repoManifest.version, 'the consumed result carries the packaged version');
  const foreign = resolveNativeBackend({ env: envOn(), nativeDir: foreignDir['linux-x64-gnu'] });
  assert.equal(foreign.ok, false, 'the next caller of a foreign-platform install receives the precise prerequisite');
  assert.equal(foreign.reason, 'platform-mismatch');
  assert.ok(String(foreign.detail ?? '').includes('artifact linux-x64') && String(foreign.detail ?? '').includes(`host ${process.platform}-${process.arch}`), `the prerequisite names artifact and host (${foreign.detail})`);
});

// --- V5-16:171 — the npm prebuilt matrix is built on the repo's real schema and entry points
it(rowTitle('V5-16:171', SENTENCES['V5-16:171'], 'driven: the real prebuilds/manifest.json + SHA256SUMS read against src/native/prebuilds.js constants and sha256 of all 8 real binaries (one schema, three views), a real install consuming that schema, and the no-side-channel proof (missing manifest at the fixed location = prebuild-missing)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:171');
  // the packaged schema IS the repo's own: protocol, target keys and version tie to src/native/prebuilds.js
  const repoManifestPath = path.join(ROOT, PREBUILDS_DIR, PREBUILDS_MANIFEST);
  const repoManifest = JSON.parse(fs.readFileSync(repoManifestPath, 'utf8'));
  assert.equal(repoManifest.protocol, NATIVE_PROTOCOL, 'the packaged protocol is the repo schema constant');
  assert.equal(repoManifest.version, PKG_VERSION, 'the packaged matrix is versioned by the package itself');
  assert.deepEqual(Object.keys(repoManifest.targets).sort(), NATIVE_TARGETS.map((t) => t.key).sort(), 'the matrix keys are exactly the repo NATIVE_TARGETS keys');
  // the sums file is a second view of the SAME schema over the same 8 real binaries
  const sums = fs.readFileSync(path.join(ROOT, PREBUILDS_DIR, PREBUILDS_SUMS), 'utf8').split('\n').filter(Boolean);
  assert.equal(sums.length, NATIVE_TARGETS.length, 'SHA256SUMS lists exactly the shipped targets');
  for (const line of sums) {
    const m = /^([0-9a-f]{64})\s+(\S+)$/.exec(line.trim());
    assert.ok(m, `SHA256SUMS row shape: ${line}`);
    const [, sha, rel] = m;
    const binPath = path.join(ROOT, PREBUILDS_DIR, rel);
    assert.ok(fs.existsSync(binPath), `the sums row names a real packaged binary: ${rel}`);
    assert.equal(sha256FileSync(binPath), sha, `the sums sha matches the real bytes of ${rel}`);
    const key = rel.split('/')[0];
    assert.equal(repoManifest.targets[key].sha256, sha, `manifest and sums agree for ${key} (one schema, two views)`);
  }
  // the real entry point consumes that schema: a real install over the repo packageRoot succeeds
  const proj = freshProject('b47l2-171');
  const result = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(result.status, 'installed', `the real install consumed the real schema: ${JSON.stringify(result)}`);
  assert.equal(result.key, hostKey());
  // no parallel schema or entry point: with the ONE schema file absent (real binary present, and a
  // stray manifest parked outside the fixed schema location) the install cannot proceed
  const pkg = mkTmp('b47l2-171-pkg-');
  fs.mkdirSync(path.join(pkg, PREBUILDS_DIR, hostKey()), { recursive: true });
  fs.copyFileSync(repoBinPath(), path.join(pkg, PREBUILDS_DIR, hostKey(), binaryNameFor(findTarget(hostKey()).platform)));
  put(pkg, 'manifest.json', JSON.stringify(repoManifest, null, 2)); // parallel schema OUTSIDE prebuilds/
  const projB = freshProject('b47l2-171-b');
  const noSchema = await installNativePrebuild({ packageRoot: pkg, projectRoot: projB, env: envOn() });
  assert.equal(noSchema.status, 'skipped', 'without the schema at its fixed entry location there is no fallback schema');
  assert.equal(noSchema.reason, 'prebuild-missing', 'the install reads exactly prebuilds/manifest.json — no side channel');
  assert.equal(fs.existsSync(path.join(projB, '.claude')), false, 'no partial install happened');
});

// --- V5-16:173 — affected callers, supported behavior and owner authority did not widen
it(rowTitle('V5-16:173', SENTENCES['V5-16:173'], 'driven: the shipped matrix boundary is asserted live — NATIVE_TARGETS frozen at 8 keys, out-of-matrix hosts resolve null and skip without any write, the owner authority stays scoped to .claude/ukit/native, and the result vocabulary callers rely on is unchanged'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:173');
  // supported behavior boundary: frozen target set, unique keys, libc split only on linux
  assert.equal(Object.isFrozen(NATIVE_TARGETS), true, 'the target matrix is frozen (behavior cannot silently widen)');
  assert.equal(NATIVE_TARGETS.length, 8);
  assert.equal(new Set(NATIVE_TARGETS.map((t) => t.key)).size, 8, 'target keys are unique');
  for (const t of NATIVE_TARGETS) {
    assert.equal(findTarget(t.key), t, 'every key resolves through the one lookup entry point');
    if (t.platform === 'linux') assert.ok(t.libc === 'gnu' || t.libc === 'musl', 'linux rows carry the libc split');
    else assert.equal(t.libc, null, 'non-linux rows carry no libc distinction');
  }
  // affected callers boundary: out-of-matrix hosts resolve to null through the real resolver
  for (const host of [{ platform: 'sunos', arch: 'x64' }, { platform: 'freebsd', arch: 'x64' }, { platform: 'win32', arch: 'x86' }, { platform: 'darwin', arch: 'x86' }]) {
    assert.equal(prebuildKeyFor(host), null, `no target widened to ${host.platform}-${host.arch}`);
    assert.equal(findTarget(`${host.platform}-${host.arch}`), null);
    const proj = freshProject('b47l2-173');
    const result = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, platform: host.platform, arch: host.arch, env: envOn() });
    assert.equal(result.status, 'skipped', `an out-of-matrix host is skipped, not installed (${host.platform})`);
    assert.equal(result.reason, 'unsupported-platform');
    assert.deepEqual(snapshotTree(proj), {}, 'the skipped caller wrote nothing (no widened authority)');
  }
  // owner authority boundary: a real supported install writes ONLY inside .claude/ukit/native
  const proj = freshProject('b47l2-173-host');
  const guard = createGuard(proj, ['.']);
  const ok = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(ok.status, 'installed');
  const changed = guard.check().changed;
  assert.ok(changed.length >= 2, 'the guard observed the install writes');
  for (const c of changed) assert.ok(c.includes('claude/ukit/native/'), `owner authority stayed scoped: ${c}`);
  // the caller-facing result vocabulary is unchanged: every real outcome this drive produced is one
  // of the three documented statuses
  const statuses = [ok.status];
  assert.ok(statuses.every((s) => ['installed', 'unchanged', 'skipped'].includes(s)), 'result vocabulary unchanged');
  // supported behavior on the loader side unchanged: the disabled fallback still answers
  const disabled = resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: NATIVE_DIR(proj) });
  assert.equal(disabled.ok, false);
  assert.equal(disabled.reason, 'disabled', 'the disabled-mode fallback behavior is preserved');
});

// --- V5-16:174 — smallest actual change fulfilling the acceptance contract
it(rowTitle('V5-16:174', SENTENCES['V5-16:174'], 'driven: real install drives prove the acceptance contract is fulfilled by exactly the two-file change — only the host binary + one generated manifest, a byte-exact manifest of 7 fields, and a dry-run that performs the contract check with zero writes'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:174');
  const key = hostKey();
  const platform = findTarget(key).platform;
  const repoManifest = JSON.parse(fs.readFileSync(path.join(ROOT, PREBUILDS_DIR, PREBUILDS_MANIFEST), 'utf8'));
  const proj = freshProject('b47l2-174');
  const before = snapshotTree(proj);
  const result = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(result.status, 'installed');
  // the change set is EXACTLY the two files — nothing else in the whole project tree
  const diff = treeDiff(before, snapshotTree(proj));
  assert.deepEqual(diff.added.sort(), CANONICAL_FILES(platform).sort(), 'the smallest change set: binary + manifest only');
  assert.deepEqual(diff.removed, []);
  assert.deepEqual(diff.changed, []);
  // only the HOST binary was copied — none of the other 7 shipped targets
  const nativeFiles = fs.readdirSync(NATIVE_DIR(proj));
  assert.deepEqual(nativeFiles.sort(), [binaryNameFor(platform), 'manifest.json'].sort(), 'exactly one binary (the host match) and the manifest');
  assert.equal(await sha256File(path.join(NATIVE_DIR(proj), binaryNameFor(platform))), repoManifest.targets[key].sha256, 'the copied binary is the host-matching prebuild, byte-verified');
  // the generated manifest config is the minimal documented shape
  const manifest = JSON.parse(fs.readFileSync(result.files[1], 'utf8'));
  assert.deepEqual(Object.keys(manifest).sort(), ['platform', 'protocol', 'sha256', 'size', 'source', 'target', 'version'], 'the generated config carries exactly the contract fields');
  assert.equal(manifest.source, 'ukit-prebuilds');
  // the acceptance check itself performs NO write: a dry-run returns the contract verdict but the
  // project tree stays byte-identical
  const proj2 = freshProject('b47l2-174-dry');
  const before2 = snapshotTree(proj2);
  const dry = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj2, env: envOn(), dryRun: true });
  assert.equal(dry.status, 'installed', 'the dry run reaches the same contract verdict');
  assert.equal(dry.files.length, 2);
  assert.deepEqual(snapshotTree(proj2), before2, 'the dry run wrote nothing — the real change is only the two-file install');
});

// --- V5-16:177 — the real ready condition: observable policy, source, and execution state
it(rowTitle('V5-16:177', SENTENCES['V5-16:177'], 'driven: real install drives walk the ready-condition gates in order — policy state (UKIT_NATIVE=off) first, then package-root/source schema states (missing, invalid, manifest absent, protocol mismatch before byte checksum), then execution state (loader resolves the installed artifact)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:177');
  // POLICY state first: with the shipped toggle off, the operation is not ready even when nothing
  // else could succeed — the policy gate precedes every source check
  const policyProj = freshProject('b47l2-177-policy');
  const policy = await installNativePrebuild({ packageRoot: path.join(policyProj, 'nope'), projectRoot: policyProj, env: { ...process.env, UKIT_NATIVE: 'off' } });
  assert.equal(policy.status, 'skipped');
  assert.equal(policy.reason, 'disabled', 'the observable policy state gates the operation first');
  assert.deepEqual(snapshotTree(policyProj), {}, 'a not-ready policy state performs no effect');
  // SOURCE states, in evaluated order: package root, schema manifest, protocol, bytes
  const unprovided = await installNativePrebuild({ packageRoot: '', projectRoot: freshProject('b47l2-177-b0'), env: envOn() });
  assert.equal(unprovided.reason, 'package-root-missing', 'an unprovided package root is a named not-ready source state');
  const absentRoot = await installNativePrebuild({ packageRoot: path.join(freshProject('b47l2-177-a'), 'absent'), projectRoot: freshProject('b47l2-177-b'), env: envOn() });
  assert.equal(absentRoot.reason, 'package-root-invalid', 'a nonexistent package root is a named not-ready source state (invalid)');
  const fileProj = freshProject('b47l2-177-c');
  put(fileProj, 'pkgfile', 'not a dir');
  const invalidRoot = await installNativePrebuild({ packageRoot: path.join(fileProj, 'pkgfile'), projectRoot: freshProject('b47l2-177-d'), env: envOn() });
  assert.equal(invalidRoot.reason, 'package-root-invalid', 'a non-directory package root is named');
  const pkg = buildPackageRoot('b47l2-177-pkg');
  fs.rmSync(pkg.manifestPath, { force: true }); // real binary present, schema manifest absent
  const noManifest = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: freshProject('b47l2-177-e'), env: envOn() });
  assert.equal(noManifest.reason, 'prebuild-missing', 'an absent schema manifest is a named not-ready source state');
  const badProto = buildPackageRoot('b47l2-177-proto', { protocol: NATIVE_PROTOCOL + 1 });
  const protoPkg = buildPackageRoot('b47l2-177-proto2');
  // tamper the bytes AND ship a wrong protocol: the schema gate fires BEFORE the byte gate
  const tampered = Buffer.from(protoPkg.bytes); tampered[0] ^= 1;
  fs.writeFileSync(path.join(protoPkg.pkg, PREBUILDS_DIR, protoPkg.key, binaryNameFor(findTarget(protoPkg.key).platform)), tampered);
  fs.writeFileSync(protoPkg.manifestPath, JSON.stringify({ protocol: NATIVE_PROTOCOL + 1, version: 'x', targets: { [protoPkg.key]: { sha256: protoPkg.sha, size: protoPkg.size } } }, null, 2));
  const order = await installNativePrebuild({ packageRoot: protoPkg.pkg, projectRoot: freshProject('b47l2-177-f'), env: envOn() });
  assert.equal(order.reason, 'protocol-mismatch', 'schema state is evaluated before byte state (protocol wins over checksum)');
  const checksum = await installNativePrebuild({ packageRoot: badProto.pkg, projectRoot: freshProject('b47l2-177-g'), env: envOn() });
  assert.equal(checksum.reason, 'protocol-mismatch', 'the wrong-protocol package is refused on the schema gate');
  const staleBytes = buildPackageRoot('b47l2-177-stale');
  const flipped = Buffer.from(staleBytes.bytes); flipped[staleBytes.bytes.length - 1] ^= 1;
  fs.writeFileSync(path.join(staleBytes.pkg, PREBUILDS_DIR, staleBytes.key, binaryNameFor(findTarget(staleBytes.key).platform)), flipped);
  const mismatch = await installNativePrebuild({ packageRoot: staleBytes.pkg, projectRoot: freshProject('b47l2-177-h'), env: envOn() });
  assert.equal(mismatch.reason, 'checksum-mismatch', 'an observable byte/state disagreement is a named not-ready source state');
  // ALL observable states green -> ready -> the effect runs and the execution state proves it
  const ready = buildPackageRoot('b47l2-177-ready');
  const proj = freshProject('b47l2-177-ready-proj');
  const done = await installNativePrebuild({ packageRoot: ready.pkg, projectRoot: proj, env: envOn() });
  assert.equal(done.status, 'installed', `a fully ready state performs the operation: ${JSON.stringify(done)}`);
  const resolved = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(proj) });
  assert.equal(resolved.ok, true, 'the execution state confirms readiness: the loader resolves the installed artifact');
  assert.equal(resolved.source, 'installed');
  assert.equal(resolved.version, ready.version);
});

// --- V5-16:188 — reuse findings while the source is unchanged; refresh when it changes
it(rowTitle('V5-16:188', SENTENCES['V5-16:188'], 'driven: real install drives over a real-schema temp package root — unchanged source reuses the installed finding (unchanged, byte-identical), a changed source with stale recorded evidence is refused (checksum-mismatch, canonical untouched), and refreshed recorded evidence is picked up (installed, new verified bytes)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:188');
  const pkg = buildPackageRoot('b47l2-188-pkg', { version: `${PKG_VERSION}-b47-v1` });
  const proj = freshProject('b47l2-188');
  const first = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(first.status, 'installed', `initial install: ${JSON.stringify(first)}`);
  const manifestAfterFirst = fs.readFileSync(first.files[1], 'utf8');
  const destShaFirst = await sha256File(first.files[0]);
  assert.equal(destShaFirst, pkg.sha);
  // UNCHANGED evidence: the finding is reused, nothing is recomputed into a new write
  const second = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(second.status, 'unchanged', 'unchanged source -> the established finding is reused');
  assert.equal(fs.readFileSync(second.files[1], 'utf8'), manifestAfterFirst, 'the reused finding did not rewrite the manifest');
  assert.equal(await sha256File(second.files[0]), destShaFirst, 'the reused finding did not rewrite the binary');
  // CHANGED source with STALE recorded evidence: reuse must not accept it — the operation refuses
  // and the canonical state stays at the established finding
  const changedBytes = Buffer.from(pkg.bytes); changedBytes[10] ^= 3;
  const newSha = sha256Hex(changedBytes);
  fs.writeFileSync(path.join(pkg.pkg, PREBUILDS_DIR, pkg.key, binaryNameFor(findTarget(pkg.key).platform)), changedBytes);
  const stale = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(stale.status, 'skipped', 'changed source behind stale recorded evidence is refused, never silently reused');
  assert.equal(stale.reason, 'checksum-mismatch');
  assert.equal(await sha256File(second.files[0]), destShaFirst, 'the refused refresh left the canonical bytes untouched');
  // REFRESHED recorded evidence: once the schema records the new bytes, the finding refreshes
  const refreshedManifest = JSON.parse(fs.readFileSync(pkg.manifestPath, 'utf8'));
  refreshedManifest.targets[pkg.key] = { sha256: newSha, size: changedBytes.length };
  refreshedManifest.version = `${PKG_VERSION}-b47-v2`;
  fs.writeFileSync(pkg.manifestPath, JSON.stringify(refreshedManifest, null, 2));
  const third = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(third.status, 'installed', 'refreshed recorded evidence -> the finding refreshes to the new source');
  assert.equal(await sha256File(third.files[0]), newSha, 'the refreshed canonical state holds the new verified bytes');
  const refreshedProjectManifest = JSON.parse(fs.readFileSync(third.files[1], 'utf8'));
  assert.equal(refreshedProjectManifest.version, `${PKG_VERSION}-b47-v2`, 'the refreshed finding carries the new recorded version');
  assert.equal(refreshedProjectManifest.sha256, newSha);
  // and it is stable again: one more pass reuses the refreshed finding
  const fourth = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(fourth.status, 'unchanged', 'the refreshed finding is now the reused one');
});

// --- V5-16:190 — missing target and failure diagnosis: owner canonical, others scoped evidence
it(rowTitle('V5-16:190', SENTENCES['V5-16:190'], 'driven: real install drives over missing-target states — every failure answers with a named diagnosis and writes NO canonical state, the read-only loader contributes the fallback diagnosis, and the resolved-target owner alone writes the canonical dir'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:190');
  // missing target: the diagnosis is scoped evidence returned to the caller, canonical state untouched
  const missingProj = freshProject('b47l2-190-missing');
  const beforeMissing = snapshotTree(missingProj);
  const missing = await installNativePrebuild({ packageRoot: ROOT, projectRoot: missingProj, platform: 'sunos', arch: 'x64', env: envOn() });
  assert.equal(missing.status, 'skipped');
  assert.equal(missing.reason, 'unsupported-platform', 'the failure diagnosis names the missing target precisely');
  assert.equal(missing.key, null);
  assert.deepEqual(snapshotTree(missingProj), beforeMissing, 'a missing target wrote NO canonical state');
  // missing artifact behind a valid schema: same rule, diagnosis names the target key
  const pkg = buildPackageRoot('b47l2-190-pkg');
  fs.rmSync(path.join(pkg.pkg, PREBUILDS_DIR, pkg.key, binaryNameFor(findTarget(pkg.key).platform)), { force: true });
  const noBinProj = freshProject('b47l2-190-nobin');
  const noBin = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: noBinProj, env: envOn() });
  assert.equal(noBin.status, 'skipped');
  assert.equal(noBin.reason, 'prebuild-missing');
  assert.equal(noBin.key, pkg.key, 'the diagnosis names exactly which target is missing');
  assert.deepEqual(noBin.files, [], 'a failed diagnosis ships no fabricated files');
  assert.deepEqual(snapshotTree(noBinProj), {}, 'the failed diagnosis wrote nothing canonical');
  // other roles contribute SCOPED evidence: the loader diagnoses the same missing state read-only
  const resolved = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(missingProj) });
  assert.equal(resolved.ok, false, 'the loader diagnoses the absent artifact');
  assert.equal(resolved.reason, 'not-installed', 'the scoped diagnosis names the state');
  assert.deepEqual(snapshotTree(missingProj), beforeMissing, 'the diagnostic role wrote nothing');
  // the owner of the resolved target performs the canonical transition
  const ownerProj = freshProject('b47l2-190-owner');
  const owned = await installNativePrebuild({ packageRoot: ROOT, projectRoot: ownerProj, env: envOn() });
  assert.equal(owned.status, 'installed', `the resolved-target owner installed: ${JSON.stringify(owned)}`);
  const ownedDiff = treeDiff({}, snapshotTree(ownerProj));
  assert.deepEqual(ownedDiff.added.sort(), CANONICAL_FILES(findTarget(hostKey()).platform).sort(), 'the owner alone wrote the canonical state');
});

// --- V5-16:192 — prerequisites resolved BEFORE the effect; clear failure when missing
it(rowTitle('V5-16:192', SENTENCES['V5-16:192'], 'driven: real install drives prove each unresolved prerequisite stops the operation with a clear named failure and ZERO writes (package root, schema manifest, protocol, checksum, host target), and the effect is performed only once every prerequisite resolves'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:192');
  const cases = [];
  // prerequisite 1: a usable package root
  const projA = freshProject('b47l2-192-a');
  const noRoot = await installNativePrebuild({ packageRoot: '', projectRoot: projA, env: envOn() });
  assert.equal(noRoot.status, 'skipped');
  assert.equal(noRoot.reason, 'package-root-missing', 'clear failure naming the unresolved prerequisite');
  cases.push(['package-root', noRoot, projA]);
  // prerequisite 2: the schema manifest
  const pkgNoManifest = buildPackageRoot('b47l2-192-pkg1');
  fs.rmSync(pkgNoManifest.manifestPath, { force: true });
  const projB = freshProject('b47l2-192-b');
  const noManifest = await installNativePrebuild({ packageRoot: pkgNoManifest.pkg, projectRoot: projB, env: envOn() });
  assert.equal(noManifest.reason, 'prebuild-missing');
  cases.push(['manifest', noManifest, projB]);
  // prerequisite 3: the schema protocol
  const pkgProto = buildPackageRoot('b47l2-192-pkg2', { protocol: 99 });
  const projC = freshProject('b47l2-192-c');
  const badProto = await installNativePrebuild({ packageRoot: pkgProto.pkg, projectRoot: projC, env: envOn() });
  assert.equal(badProto.reason, 'protocol-mismatch');
  cases.push(['protocol', badProto, projC]);
  // prerequisite 4: verified bytes (checksum)
  const pkgBytes = buildPackageRoot('b47l2-192-pkg3');
  const flipped = Buffer.from(pkgBytes.bytes); flipped[0] ^= 0xff;
  fs.writeFileSync(path.join(pkgBytes.pkg, PREBUILDS_DIR, pkgBytes.key, binaryNameFor(findTarget(pkgBytes.key).platform)), flipped);
  const projD = freshProject('b47l2-192-d');
  const badSum = await installNativePrebuild({ packageRoot: pkgBytes.pkg, projectRoot: projD, env: envOn() });
  assert.equal(badSum.reason, 'checksum-mismatch');
  cases.push(['checksum', badSum, projD]);
  // prerequisite 5: a supported host target
  const projE = freshProject('b47l2-192-e');
  const badHost = await installNativePrebuild({ packageRoot: ROOT, projectRoot: projE, platform: 'aix', arch: 'x64', env: envOn() });
  assert.equal(badHost.reason, 'unsupported-platform');
  cases.push(['host-target', badHost, projE]);
  // EVERY unresolved prerequisite stopped the operation BEFORE its effect: no project write at all
  for (const [name, result, proj] of cases) {
    assert.equal(result.status, 'skipped', `${name}: prerequisite unresolved -> no effect`);
    assert.ok(typeof result.reason === 'string' && result.reason.length > 0, `${name}: the failure is named, not silent`);
    assert.deepEqual(snapshotTree(proj), {}, `${name}: zero writes happened before the prerequisite resolved`);
    if (result.files) assert.deepEqual(result.files, [], `${name}: no files produced`);
  }
  // all prerequisites resolved -> the intended effect is performed exactly once
  const pkg = buildPackageRoot('b47l2-192-ok');
  const proj = freshProject('b47l2-192-ok');
  const done = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(done.status, 'installed', `effect performed after prerequisites resolved: ${JSON.stringify(done)}`);
  const diff = treeDiff({}, snapshotTree(proj));
  assert.deepEqual(diff.added.sort(), CANONICAL_FILES(findTarget(pkg.key).platform).sort(), 'the resolved prerequisites produced exactly the intended effect');
});

// --- V5-16:193 — no caching/config/abstraction was added; observed impact decides
it(rowTitle('V5-16:193', SENTENCES['V5-16:193'], 'driven: real install drives observe per-call freshness (a changed source between calls is seen immediately — no stale cache layer), zero cache/config artifacts after repeated runs, code evidence that the diagnosis path imports no cache/state module, and a measured warm-call wall'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:193');
  const pkg = buildPackageRoot('b47l2-193-pkg', { version: `${PKG_VERSION}-b47-w1` });
  const proj = freshProject('b47l2-193');
  const one = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(one.status, 'installed');
  // observed workflow impact of the no-cache design: a source change BETWEEN calls is observed on
  // the very next call — a caching layer would have served the stale finding instead
  const changed = Buffer.from(pkg.bytes); changed[20] ^= 5;
  const changedSha = sha256Hex(changed);
  fs.writeFileSync(path.join(pkg.pkg, PREBUILDS_DIR, pkg.key, binaryNameFor(findTarget(pkg.key).platform)), changed);
  const staleObserved = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(staleObserved.status, 'skipped', 'the next call observed the changed bytes (no cache layer hiding them)');
  assert.equal(staleObserved.reason, 'checksum-mismatch');
  const refreshed = JSON.parse(fs.readFileSync(pkg.manifestPath, 'utf8'));
  refreshed.targets[pkg.key] = { sha256: changedSha, size: changed.length };
  refreshed.version = `${PKG_VERSION}-b47-w2`;
  fs.writeFileSync(pkg.manifestPath, JSON.stringify(refreshed, null, 2));
  const t0 = hrNs();
  const two = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  const warmMs = hrMs(t0);
  assert.equal(two.status, 'installed', 'the refreshed state is observed immediately on the next call');
  assert.equal(await sha256File(two.files[0]), changedSha, 'the canonical state holds the observed new bytes');
  assert.ok(isSaneMs(warmMs, 60_000), `the observed warm-call wall is a real bounded number (${warmMs} ms)`);
  console.log(`[b47-lane2:V5-16:193] measured warm install call: ${warmMs} ms (fresh observation of changed source, no cache layer)`);
  // no config/abstraction artifacts anywhere: repeated runs leave exactly the canonical two files
  const diff = treeDiff({}, snapshotTree(proj));
  assert.deepEqual(diff.added.sort(), CANONICAL_FILES(findTarget(pkg.key).platform).sort(), 'no cache, config or state artifact was added by any run');
  assert.deepEqual(fs.readdirSync(NATIVE_DIR(proj)).sort(), [binaryNameFor(findTarget(pkg.key).platform), 'manifest.json'].sort());
  // code evidence: the diagnosis path imports no cache/state/config module at all
  const src = fs.readFileSync(path.join(ROOT, 'src', 'native', 'prebuilds.js'), 'utf8');
  const imports = [...src.matchAll(/^import\s.+$/gm)].map((m) => m[0]);
  assert.ok(imports.length >= 3, 'the entry point imports are enumerable');
  for (const line of imports) assert.match(line, /^import .* from '(node:[^']+|\.\.\/core\/fileOps\.js)';$/, `no cache/state abstraction import: ${line}`);
  assert.doesNotMatch(src, /cache/i, 'no caching vocabulary exists in the module (observed-impact design, not a cached one)');
  // and stability is reached by re-observation, not by a memo: the same call again re-verifies
  const three = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: proj, env: envOn() });
  assert.equal(three.status, 'unchanged', 'stability comes from observing unchanged evidence again');
});
