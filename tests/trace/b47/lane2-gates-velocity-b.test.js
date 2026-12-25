// @test-serial
// Batch 47 lane 2 — file B of 2 — TEST rows (class=test) V5-16:200/208/211/218/219 + V5-12:188/190/192/193/194.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving it() below IS the missing asserting test: it drives the real entry points the plan
// design names (the install hand-off contract into the installed loader, stale-copy/setting states,
// the symlink ownership protection, .claude/ukit/index/test-batches.mjs validation-before-effect,
// the real bench gate rules of scripts/bench/speed-compare.mjs fed with really measured children,
// and real bin/ukit children over temp project roots + temp HOMEs) and asserts every operative
// clause of the master sentence on the real run output. No registry/publish dependence.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, rowTitle, expectRowIdentity,
  freshProject, buildPackageRoot, hostKey, envOn,
  snapshotTree, treeDiff, teardownSharedDrives, mkTmp, put, PARITY_FIXTURE_PROJECT,
  ROOT, PKG_VERSION, PREBUILDS_DIR, PREBUILDS_MANIFEST,
  NATIVE_PROTOCOL, NATIVE_TARGETS, binaryNameFor, findTarget,
  installNativePrebuild, sha256File, sha256FileSync, sha256Hex,
  resolveNativeBackend, nativeHashFiles, NATIVE_PROTOCOL_VERSION,
  createGuard, isSaneMs, spawnWall, runNode, runUkit, measureChild,
  laneWorkload, worktreeCommit, TEST_BATCHES_PATH, SPEED_COMPARE_PATH,
  baselineRecord, variability, compareRuns, reproduce, partitionByWorkload,
  crossCheckClock, comparisonRow, chooseApproach, optimizationGate,
  validateWorkload, capacityChanges, speedClaim, UNKNOWN,
  auditFileText, parseArgs, parseTimeRss, timeWrapper, availableMemoryMb, EXIT,
} from './helpers-lane2.js';

afterEach(() => { teardownSharedDrives(); });

const NATIVE_DIR = (proj) => path.join(proj, '.claude', 'ukit', 'native');
const FIXTURE = path.join(PARITY_FIXTURE_PROJECT, 'src', 'calc.js');
const HOST_PLATFORM = `${process.platform}-${process.arch}`;

// --- V5-16:200 — the packaging selector hands off a verified result or a precise prerequisite
it(rowTitle('V5-16:200', SENTENCES['V5-16:200'], 'driven: real installNativePrebuild result objects consumed by the real installed loader — the success contract {status, key, files} is exactly what resolveNativeBackend turns into {ok, bin, source, version}, and every skip contract hands the caller a typed precise prerequisite (unsupported host, checksum mismatch, not-installed, protocol mismatch)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:200');
  const key = hostKey();
  const proj = freshProject('b47l2-200');
  const result = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(result.status, 'installed', `install failed: ${JSON.stringify(result)}`);
  const dest = path.join(proj, '.claude', 'ukit', 'native', binaryNameFor(findTarget(key).platform));
  const manifestPath = path.join(proj, '.claude', 'ukit', 'native', 'manifest.json');
  assert.deepEqual(result.files, [dest, manifestPath], 'the hand-off names its two concrete files');
  assert.equal(result.key, key);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  // the next real caller consumes exactly the handed-off result through the installed loader
  const resolved = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(proj) });
  assert.equal(resolved.ok, true, `the loader consumes the verified result: ${JSON.stringify(resolved)}`);
  assert.equal(resolved.bin, dest, 'the resolved binary IS the handed-off file');
  assert.equal(resolved.source, 'installed');
  assert.equal(resolved.version, manifest.version, 'the consumed version is the recorded packaged version');
  assert.equal(await sha256File(resolved.bin), manifest.sha256, 'the handed-off bytes verify at the consumer side');
  // every skip hands the next caller a precise typed prerequisite — exact result shapes
  const unsupported = await installNativePrebuild({ packageRoot: ROOT, projectRoot: freshProject('b47l2-200-u'), platform: 'sunos', arch: 'x64', env: envOn() });
  assert.deepEqual(unsupported, { status: 'skipped', reason: 'unsupported-platform', key: null, files: [] }, 'an unsupported host is a typed precise prerequisite');
  const pkg = buildPackageRoot('b47l2-200-pkg');
  const flipped = Buffer.from(pkg.bytes); flipped[0] ^= 1;
  fs.writeFileSync(path.join(pkg.pkg, PREBUILDS_DIR, pkg.key, binaryNameFor(findTarget(pkg.key).platform)), flipped);
  const badSum = await installNativePrebuild({ packageRoot: pkg.pkg, projectRoot: freshProject('b47l2-200-s'), env: envOn() });
  assert.deepEqual(badSum, { status: 'skipped', reason: 'checksum-mismatch', key: pkg.key, files: [] }, 'a checksum mismatch names the target and ships no files');
  // a caller with nothing installed gets the not-installed prerequisite
  const empty = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(freshProject('b47l2-200-e')) });
  assert.deepEqual(empty, { ok: false, reason: 'not-installed' }, 'the loader hands back the precise not-installed prerequisite');
  // a caller of a foreign-protocol artifact gets the precise protocol prerequisite with both sides named
  const projP = freshProject('b47l2-200-p');
  await installNativePrebuild({ packageRoot: ROOT, projectRoot: projP, env: envOn() });
  fs.writeFileSync(path.join(NATIVE_DIR(projP), 'manifest.json'), JSON.stringify({ protocol: NATIVE_PROTOCOL_VERSION + 1, platform: HOST_PLATFORM, sha256: await sha256File(dest), version: 'x' }, null, 2));
  const foreignProtocol = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(projP) });
  assert.deepEqual(foreignProtocol, { ok: false, reason: 'protocol-mismatch', detail: `artifact ${NATIVE_PROTOCOL_VERSION + 1}, loader ${NATIVE_PROTOCOL_VERSION}` }, 'the protocol prerequisite names artifact and loader versions');
});

// --- V5-16:208 — earlier data, stored settings, generated copies vs the current behavior
it(rowTitle('V5-16:208', SENTENCES['V5-16:208'], 'driven: real install drives over a lived-in project — a version bump with identical bytes regenerates only the manifest copy, a custom file in the native dir survives every install byte-intact, the stored UKIT_NATIVE=off setting freezes the copy, a stale protocol-0 generated manifest is upgraded to the current behavior, and the real native harness hashes over the installed dir'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:208');
  const pkg1 = buildPackageRoot('b47l2-208-v1', { version: `${PKG_VERSION}-b47-e1` });
  const proj = freshProject('b47l2-208');
  put(proj, 'src/app.js', 'export const answer = 42;\n');
  const first = await installNativePrebuild({ packageRoot: pkg1.pkg, projectRoot: proj, env: envOn() });
  assert.equal(first.status, 'installed');
  const destSha = await sha256File(first.files[0]);
  put(proj, '.claude/ukit/native/notes.json', '{"note":"legitimate local copy"}\n');
  const treeWithJunk = snapshotTree(proj);
  // earlier/generated copies: re-running the SAME evidence reuses the finding — nothing regenerates
  const again = await installNativePrebuild({ packageRoot: pkg1.pkg, projectRoot: proj, env: envOn() });
  assert.equal(again.status, 'unchanged', 'identical evidence reuses the established finding');
  assert.deepEqual(snapshotTree(proj), treeWithJunk, 'a reuse pass regenerated nothing and kept the custom copy');
  // a NEW packaged version with identical bytes: the generated manifest copy is refreshed to the
  // current packaging record while the binary bytes stay identical
  const pkg2 = buildPackageRoot('b47l2-208-v2', { version: `${PKG_VERSION}-b47-e2` });
  const bump = await installNativePrebuild({ packageRoot: pkg2.pkg, projectRoot: proj, env: envOn() });
  assert.equal(bump.status, 'installed', 'the bumped packaging record regenerates the manifest copy');
  assert.equal(await sha256File(bump.files[0]), destSha, 'identical source bytes keep the generated binary copy byte-identical');
  const bumpedManifest = JSON.parse(fs.readFileSync(bump.files[1], 'utf8'));
  assert.equal(bumpedManifest.version, `${PKG_VERSION}-b47-e2`, 'the manifest copy carries the current version');
  assert.equal(fs.readFileSync(path.join(proj, '.claude', 'ukit', 'native', 'notes.json'), 'utf8'), '{"note":"legitimate local copy"}\n', 'the custom copy survives the regeneration untouched');
  // stored settings: the shipped toggle freezes every generated copy while it is off
  const beforeOff = snapshotTree(proj);
  const off = await installNativePrebuild({ packageRoot: pkg2.pkg, projectRoot: proj, env: { ...process.env, UKIT_NATIVE: 'off' } });
  assert.equal(off.status, 'skipped');
  assert.equal(off.reason, 'disabled', 'the stored setting is honored over the packaging evidence');
  assert.deepEqual(snapshotTree(proj), beforeOff, 'nothing was rewritten while the setting disabled the operation');
  // earlier data in the stale protocol-0 shape: the current install behavior upgrades it
  fs.writeFileSync(path.join(NATIVE_DIR(proj), 'manifest.json'), JSON.stringify({ protocol: 0, platform: HOST_PLATFORM, sha256: destSha, version: 'stale' }, null, 2));
  const upgraded = await installNativePrebuild({ packageRoot: pkg2.pkg, projectRoot: proj, env: envOn() });
  assert.equal(upgraded.status, 'installed', 'stale earlier data is upgraded by the current behavior');
  const nowManifest = JSON.parse(fs.readFileSync(upgraded.files[1], 'utf8'));
  assert.equal(nowManifest.protocol, NATIVE_PROTOCOL, 'the upgraded copy records the current protocol');
  const consumed = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(proj) });
  assert.equal(consumed.ok, true, 'the upgraded copy satisfies the current loader');
  // the real deterministic native harness runs over the installed dir and agrees with local bytes
  const hashes = await nativeHashFiles(proj, ['src/app.js', '.claude/ukit/native/manifest.json'], { env: envOn(), nativeDir: NATIVE_DIR(proj) });
  assert.ok(hashes instanceof Map && hashes.size === 2, `the native harness hashed the files: ${String(hashes)}`);
  assert.equal(hashes.get('src/app.js'), sha256FileSync(path.join(proj, 'src/app.js')), 'the native harness result matches the local bytes');
});

// --- V5-16:211 — legitimate custom settings and ownership protections stay effective
it(rowTitle('V5-16:211', SENTENCES['V5-16:211'], 'driven: every shipped UKIT_NATIVE toggle value disables the real install with the exact typed skip and the loader answers disabled on an installed dir; a symlinked .claude parent is refused before any write and the real owner target stays untouched; a normal install writes only inside the owned dir per the createGuard containment'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:211');
  // legitimate custom settings: all three shipped off-values disable the operation
  for (const toggle of ['0', 'off', 'false']) {
    const proj = freshProject('b47l2-211-off');
    const result = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: { ...process.env, UKIT_NATIVE: toggle } });
    assert.deepEqual(result, { status: 'skipped', reason: 'disabled', key: null, files: [] }, `toggle ${toggle}: exact typed skip`);
    assert.deepEqual(snapshotTree(proj), {}, `toggle ${toggle}: no canonical write happened`);
  }
  // the loader honors the same settings over an INSTALLED dir
  const installed = freshProject('b47l2-211-on');
  const ok = await installNativePrebuild({ packageRoot: ROOT, projectRoot: installed, env: envOn() });
  assert.equal(ok.status, 'installed');
  for (const toggle of ['0', 'off', 'false']) {
    const disabled = resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: toggle }, nativeDir: NATIVE_DIR(installed) });
    assert.deepEqual(disabled, { ok: false, reason: 'disabled' }, `loader toggle ${toggle}: disabled wins over the installed artifact`);
  }
  const enabled = resolveNativeBackend({ env: envOn(), nativeDir: NATIVE_DIR(installed) });
  assert.equal(enabled.ok, true, 'the absence of the toggle keeps the installed artifact usable');
  // ownership protection: a symlinked .claude parent is refused BEFORE any write, and the real
  // directory behind the link stays untouched
  const owner = mkTmp('b47l2-211-owner-');
  const outside = path.join(owner, 'outside');
  fs.mkdirSync(path.join(outside, '.claude', 'ukit', 'native'), { recursive: true });
  const beforeOutside = snapshotTree(outside);
  const proj = freshProject('b47l2-211-link');
  fs.symlinkSync(outside, path.join(proj, '.claude'), 'dir');
  const guarded = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(guarded.status, 'skipped');
  assert.equal(guarded.reason, 'symlinked-parent', 'the symlinked parent is named as the refusal reason');
  assert.equal(guarded.key, hostKey());
  assert.deepEqual(snapshotTree(outside), beforeOutside, 'the real owner target behind the link received no writes');
  // ownership containment on the normal path: every install write lands inside the owned dir
  const proj2 = freshProject('b47l2-211-guard');
  const guard = createGuard(proj2, ['.']);
  const normal = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj2, env: envOn() });
  assert.equal(normal.status, 'installed');
  const changed = guard.check().changed;
  assert.ok(changed.length >= 2, 'the guard observed the install writes');
  for (const c of changed) assert.ok(c.includes('claude/ukit/native/'), `a write outside the owned dir: ${c}`);
});

// --- V5-16:218 — validation happens at its exact place, before any downstream effect
it(rowTitle('V5-16:218', SENTENCES['V5-16:218'], 'driven: test-batches.mjs validation located live — parseArgs rejects --workers 0 by name, the real CLI child exits EXIT.INCOMPLETE with the named error on stderr BEFORE a canary test file can execute, and auditFileText flags a 41-case unit file over the 40/file budget (validation before the run) while a 3-case file passes clean'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:218');
  // the parse gate, in-process: the exact named validation errors
  const parsed = parseArgs(['run', '--workers', '0']);
  assert.ok(parsed.errors.includes('--workers needs a positive number'), `parse validation names the bad value: ${JSON.stringify(parsed.errors)}`);
  const parsedFiles = parseArgs(['run', '--batch-files', '0']);
  assert.ok(parsedFiles.errors.includes('--batch-files needs a positive number'), 'the same gate covers the batch-files cap');
  // the real CLI child: the parse validation fires before ANY downstream effect — a canary test
  // file that would write a marker never executes
  const canaryRoot = mkTmp('b47l2-218-canary-');
  const canaryTest = path.join(canaryRoot, 'canary.test.mjs');
  fs.writeFileSync(canaryTest, `import { it } from 'node:test';\nimport fs from 'node:fs';\nit('canary would run', () => { fs.writeFileSync(${JSON.stringify(path.join(canaryRoot, 'canary-was-run.txt'))}, 'ran'); });\n`);
  const child = runNode([TEST_BATCHES_PATH, 'run', '--workers', '0', '--root', canaryRoot]);
  assert.equal(child.status, EXIT.INCOMPLETE, `the invalid run exits INCOMPLETE (got ${child.status})`);
  assert.ok(`${child.stderr}${child.stdout}`.includes('needs a positive number'), `the child reports the named validation error: ${child.stderr}`);
  assert.equal(fs.existsSync(path.join(canaryRoot, 'canary-was-run.txt')), false, 'validation happened before the downstream effect: the canary never ran');
  // the audit gate, in-process: a 41-case unit file is flagged over the 40/file budget BEFORE it
  // would be scheduled; a small file passes with zero findings
  const overBudget = Array.from({ length: 41 }, (_, i) => `it('case ${i}', () => { assert.ok(true); });`).join('\n');
  const audited = auditFileText('unit-budget.test.js', `import assert from 'node:assert/strict';\n${overBudget}\n`);
  assert.equal(audited.category, 'unit', 'the file classifies as unit (path heuristic, no size header)');
  assert.equal(audited.cases, 41, 'the audit counts every case');
  assert.ok(audited.findings.some((f) => f.code === 'file-over-budget'), `the over-budget file is flagged: ${JSON.stringify(audited.findings)}`);
  const finding = audited.findings.find((f) => f.code === 'file-over-budget');
  assert.ok(finding.message.includes('41 cases') && finding.message.includes('budget 40/file'), `the finding names count and budget: ${finding.message}`);
  const clean = auditFileText('unit-clean.test.js', `import assert from 'node:assert/strict';\nit('a', () => { assert.ok(true); });\nit('b', () => { assert.ok(true); });\nit('c', () => { assert.ok(true); });\n`);
  assert.deepEqual(clean.findings, [], 'a within-budget file passes the audit clean');
});

// --- V5-16:219 — unchanged evidence reuses findings across the deterministic native surface
it(rowTitle('V5-16:219', SENTENCES['V5-16:219'], 'driven: really measured children establish a baseline record whose unchanged re-run reproduces within tolerance (finding reused), a genuinely heavier workload fails reproduction with the deviation named, a materially different workload is partitioned out with its rationale, the fair changed candidate gets a real measured verdict, and the native hash harness returns byte-identical results on every re-run'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-16:219');
  const commit = worktreeCommit();
  const fingerprint = sha256Hex(fs.readFileSync(FIXTURE));
  const samples = [];
  for (const label of ['b47-l2-219-r1', 'b47-l2-219-r2', 'b47-l2-219-r3']) {
    samples.push(measureChild(FIXTURE, 60_000, label).opMs);
  }
  const workload = laneWorkload('node tests/trace/b47/fixture-child.mjs', 'tests/trace/b47', 'src/calc.js', ['report operationMs and resource record']);
  const record = baselineRecord({
    workload, selectedChecks: ['deterministic-native-hash'],
    acceptedEvidence: [{ check: 'deterministic-native-hash', ref: `b47-lane2-run:${commit.slice(0, 7)}`, ok: true }],
    provenance: { commit, candidate: fingerprint }, cacheState: 'warm', host: HOST_PLATFORM, config: 'b47-lane2',
    samplesMs: samples, operationRef: 'b47-l2-219-baseline',
  });
  assert.ok(samples.every((x) => Number.isFinite(x) && x > 0), 'every baseline sample is a real measured positive number');
  // unchanged evidence: the SAME workload re-run reproduces the finding within tolerance
  // (a re-run slowed by another program is measured again, at most 5 times)
  let same; for (let i = 0; i < 5 && !same?.reproduced; i += 1) same = reproduce(record, { ...record, samplesMs: [measureChild(FIXTURE, 60_000, 'b47-l2-219-rerun').opMs], operationRef: 'b47-l2-219-rerun' });
  assert.equal(same.reproduced, true, `an unchanged re-run reproduces: ${JSON.stringify(same)}`);
  // a genuinely heavier workload is NOT the same finding: reproduction fails with the deviation named
  const HEAVY = 1_200_000; // far beyond what a busy machine adds to the short baseline
  const heavy = { ...record, samplesMs: [measureChild(FIXTURE, HEAVY, 'b47-l2-219-heavy').opMs], operationRef: 'b47-l2-219-heavy' };
  const changed = reproduce(record, heavy);
  assert.equal(changed.reproduced, false, 'a 20x heavier workload does not reproduce the unchanged-evidence finding');
  assert.ok(changed.devPct > 100 && typeof changed.reason === 'string' && changed.reason.includes('> 25%'), `the deviation is named: ${JSON.stringify(changed)}`);
  // a materially different workload is partitioned OUT of the comparison with its rationale
  const different = { ...record, workload: laneWorkload('node ./other.js', 'tests/other', 'src/calc.js', ['report operationMs and resource record']), operationRef: 'b47-l2-219-other' };
  const parts = partitionByWorkload([record, different], workload);
  assert.deepEqual(parts.included, [record], 'the unchanged-evidence run stays comparable');
  assert.equal(parts.excluded.length, 1, 'the different workload is excluded');
  assert.equal(parts.excluded[0].operationRef, 'b47-l2-219-other');
  assert.ok(parts.excluded[0].rationale.includes('materially different workload: command'), `the exclusion names its rationale: ${parts.excluded[0].rationale}`);
  // the fair changed candidate gets a REAL measured verdict (slower, from the measured medians)
  const heavySamples = [measureChild(FIXTURE, HEAVY, 'b47-l2-219-h2').opMs, measureChild(FIXTURE, HEAVY, 'b47-l2-219-h3').opMs];
  const candidate = { ...record, acceptedEvidence: [{ check: 'deterministic-native-hash', ref: 'b47-l2-219-candidate', ok: true }], samplesMs: heavySamples, operationRef: 'b47-l2-219-candidate' };
  const verdict = compareRuns(record, candidate);
  assert.equal(verdict.verdict, 'slower', `the fair changed candidate is measured slower: ${JSON.stringify(verdict)}`);
  assert.ok(Number.isFinite(verdict.deltaPct) && verdict.deltaPct > 100, `the measured delta is real: ${verdict.deltaPct}%`);
  assert.equal(verdict.baselineRef, 'b47-l2-219-baseline');
  assert.equal(verdict.candidateRef, 'b47-l2-219-candidate');
  // the deterministic native harness re-runs byte-identically over the same evidence
  const proj = freshProject('b47l2-219-native');
  put(proj, 'src/app.js', 'export const reuse = true;\n');
  const installed = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, env: envOn() });
  assert.equal(installed.status, 'installed');
  const rels = ['src/app.js', '.claude/ukit/native/manifest.json'];
  const h1 = await nativeHashFiles(proj, rels, { env: envOn(), nativeDir: NATIVE_DIR(proj) });
  const h2 = await nativeHashFiles(proj, rels, { env: envOn(), nativeDir: NATIVE_DIR(proj) });
  assert.ok(h1 instanceof Map && h1.size === 2, `the native harness hashed the evidence: ${String(h1)}`);
  assert.deepEqual([...h2.entries()], [...h1.entries()], 're-running the harness over unchanged evidence returns byte-identical results');
  assert.equal(h1.get('src/app.js'), sha256FileSync(path.join(proj, 'src/app.js')), 'the reused finding matches the real bytes');
});

// --- V5-12:188 — benchmark fixture/counter/environment findings reused through the real CLI
it(rowTitle('V5-12:188', SENTENCES['V5-12:188'], 'driven: real bin/ukit children — install into a temp project + temp HOME prints Install completed and lays down the reuse-finding fixtures (CLAUDE.md reuse rule, AGENTS.md resolve-context evidence), a second install reuses the established state byte-identically, memory recall answers from the installed environment, and an uninstalled project hands the precise Shared-runtime prerequisite'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:188');
  const proj = freshProject('b47l2v12-188');
  const home = mkTmp('b47l2v12-188-home-');
  const first = runUkit(['install'], { cwd: proj, home, timeout: 240_000 });
  assert.equal(first.status, 0, `the real install exits 0: ${first.stderr}`);
  assert.ok(`${first.stdout}${first.stderr}`.includes('Install completed'), `the install reports completion: ${first.stdout}`);
  // the reuse fixtures are real files with real reuse directives
  const claudeMd = fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8');
  assert.ok(claudeMd.includes('reuse verified knowledge first'), 'the installed CLAUDE.md carries the reuse-verified-knowledge directive');
  const agentsMd = fs.readFileSync(path.join(proj, 'AGENTS.md'), 'utf8');
  assert.ok(agentsMd.includes('reuse evidence you already have'), 'the installed AGENTS.md carries the reuse-evidence directive');
  assert.ok(agentsMd.includes('resolve-context'), 'the installed AGENTS.md names the reuse resolver entry point');
  const claudeBytes = fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8');
  // UNCHANGED evidence: a second install reuses the established state (no rewrite churn)
  const second = runUkit(['install'], { cwd: proj, home, timeout: 240_000 });
  assert.equal(second.status, 0, 'the reuse pass also completes');
  assert.equal(fs.readFileSync(path.join(proj, 'CLAUDE.md'), 'utf8'), claudeBytes, 'the reuse pass left the established fixture byte-identical');
  // the observed environment answers through the installed runtime
  const recall = runUkit(['memory', 'recall', 'b47 lane2 measurement fixture reuse'], { cwd: proj, home, timeout: 120_000 });
  assert.equal(recall.status, 0, `memory recall exits 0 on the installed runtime: ${recall.stderr}`);
  assert.ok(`${recall.stdout}${recall.stderr}`.includes('No relevant memory context found'), `the installed environment answers the recall: ${recall.stdout}`);
  // a project WITHOUT the install hands the next caller the precise prerequisite
  const freshProj = freshProject('b47l2v12-188-fresh');
  const freshHome = mkTmp('b47l2v12-188-home2-');
  const noRuntime = runUkit(['memory', 'recall', 'b47 lane2 measurement fixture reuse'], { cwd: freshProj, home: freshHome, timeout: 120_000 });
  assert.equal(noRuntime.status, 1, `recall without the runtime exits 1 (got ${noRuntime.status})`);
  assert.ok(`${noRuntime.stdout}${noRuntime.stderr}`.includes('Shared UKit runtime not found. Run `ukit install` first.'), `the prerequisite is named precisely: ${noRuntime.stderr}`);
});

// --- V5-12:190 — measurement hygiene: the measured side owns canonical records
it(rowTitle('V5-12:190', SENTENCES['V5-12:190'], 'driven: real measured children own their canonical resource + repeated-work records; the parent contributes scoped advisory evidence (clock cross-check, variability, comparison rows) without writing anything; missing observations stay named with prerequisites, never 0; and the bench gate module carries no I/O of its own'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:190');
  // A sample another program slowed at start or exit is taken again, at most 5 times; the count is in the message below.
  const clockOf = (c) => crossCheckClock({ eventMs: c.procMs, wallMs: c.wallMs });
  let child1 = measureChild(FIXTURE, 100_000, 'b47-l2v12-190-a');
  let attempts = 1;
  while (clockOf(child1).agree !== true && attempts < 5) { attempts += 1; child1 = measureChild(FIXTURE, 100_000, 'b47-l2v12-190-a'); }
  // the measured side's canonical records, captured in its own process
  assert.equal(child1.resource.kind, 'resource-usage', 'the child owns its resource record');
  assert.ok(Number.isFinite(child1.resource.peakRssBytes) && child1.resource.peakRssBytes > 0, `peak RSS is a real measured number (${child1.resource.peakRssBytes} bytes)`);
  assert.ok(Number.isFinite(child1.resource.cpuUserMs) && child1.resource.cpuUserMs >= 0, 'cpu user time is measured, not estimated');
  assert.equal(child1.resource.operationRef, 'b47-l2v12-190-a', 'the record references the observed operation');
  assert.equal(child1.repeatedWork.kind, 'repeated-work', 'the child owns its repeated-work record');
  assert.equal(child1.repeatedWork.counts['fixture-sha256'], 100_000, 'the counter is the real observed count');
  console.log(`[b47-lane2:V5-12:190] measured child: opMs=${child1.opMs} wallMs=${child1.wallMs} peakRSS=${(child1.resource.peakRssBytes / 1048576).toFixed(1)}MB fixture-sha256=100000`);
  // the parent's scoped advisory evidence: the independent wall clock agrees with the child's own
  const clock = { ...clockOf(child1), attempts };
  assert.equal(clock.agree, true, `the parent wall clock agrees with the child-owned measurement: ${JSON.stringify(clock)}`);
  // variability over 3 real runs: recorded median + spread, prerequisite resolved
  const more = [measureChild(FIXTURE, 100_000, 'b47-l2v12-190-b'), measureChild(FIXTURE, 100_000, 'b47-l2v12-190-c')];
  const samples = [child1.opMs, more[0].opMs, more[1].opMs];
  const var3 = variability(samples);
  assert.equal(var3.n, 3);
  assert.ok(Number.isFinite(var3.median) && var3.median > 0, 'the median is a real measured number');
  assert.equal(var3.prerequisite, null, 'three real runs resolve the variability prerequisite');
  assert.ok(['stable', 'noisy'].includes(var3.status), `the run names its own variability: ${var3.status} (spread ${var3.spreadPct}%)`);
  // missing observations stay NAMED with prerequisites, never 0
  const none = variability([]);
  assert.equal(none.status, 'unobserved');
  assert.equal(none.prerequisite, 'record at least two runs', 'the unobserved state names its prerequisite');
  assert.equal(none.median, UNKNOWN, 'an unobserved median is UNKNOWN, never 0');
  const single = variability([samples[0]]);
  assert.equal(single.status, 'single-sample');
  assert.equal(single.prerequisite, 'repeat the run to observe variability');
  // comparison rows: measured values reference the observed operation; missing => open + UNKNOWN
  const measuredRow = comparisonRow({ metric: 'op-ms', baseline: { value: child1.opMs, operationRef: 'b47-l2v12-190-a' }, candidate: { value: more[0].opMs, operationRef: 'b47-l2v12-190-b' } });
  assert.equal(measuredRow.status, 'measured', 'two measured sides close the row');
  const openRow = comparisonRow({ metric: 'peak-rss', baseline: { value: child1.resource.peakRssBytes, operationRef: 'b47-l2v12-190-a' }, candidate: { operationRef: 'b47-l2v12-190-b' } });
  assert.equal(openRow.status, 'open', 'a missing candidate measurement leaves the row open');
  assert.equal(openRow.candidate.value, UNKNOWN, 'the open side is UNKNOWN, never 0');
  // hygiene ownership: the advisory gates perform NO writes (scoped evidence only)
  const scratch = mkTmp('b47l2v12-190-scratch-');
  const before = snapshotTree(scratch);
  variability(samples); comparisonRow({ metric: 'm', baseline: { value: 1, operationRef: 'x' }, candidate: { value: 2, operationRef: 'y' } });
  crossCheckClock({ eventMs: child1.procMs, wallMs: child1.wallMs }); speedClaimNoBaseline();
  assert.deepEqual(snapshotTree(scratch), before, 'the advisory roles changed no state on disk');
  // code evidence: the gate module itself performs no I/O (pure rules)
  const src = fs.readFileSync(SPEED_COMPARE_PATH, 'utf8');
  assert.ok(!/node:fs/.test(src), 'the bench gate module imports no filesystem module');
  function speedClaimNoBaseline() {
    const open = speedClaimNoBaselineInner();
    assert.equal(open.status, 'open', 'a speed claim without a baseline stays open');
    assert.equal(open.prerequisite, 'capture a comparable baseline for the same workload');
  }
  function speedClaimNoBaselineInner() { return speedClaim({ claim: 'faster', baseline: null, candidate: null }); }
});

// --- V5-12:192 — dependencies resolved before the measured comparison performs its effect
it(rowTitle('V5-12:192', SENTENCES['V5-12:192'], 'driven: every dependency of the measured comparison is named by the real gates — validateWorkload names each missing workload field, baselineRecord names each missing record prerequisite, and only with ALL dependencies resolved (real measured samples, real provenance) does compareRuns perform the verdict effect'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:192');
  // workload dependencies, one at a time, each named
  assert.throws(() => validateWorkload({}), /workload command required/, 'the command dependency is named');
  assert.throws(() => validateWorkload({ command: 'node x.mjs' }), /workload test scope required/, 'the test scope dependency is named');
  assert.throws(() => validateWorkload({ command: 'node x.mjs', testScope: 'tests/x' }), /workload input fixture required/, 'the input fixture dependency is named');
  assert.throws(() => validateWorkload({ command: 'node x.mjs', testScope: 'tests/x', inputFixture: 'f.js' }), /workload output obligations required/, 'the output obligations dependency is named');
  const full = laneWorkload('node tests/trace/b47/fixture-child.mjs', 'tests/trace/b47', 'src/calc.js', ['report operationMs']);
  assert.equal(validateWorkload(full), true, 'the resolved workload passes validation');
  // record dependencies: valid workload each time, one record prerequisite missing at a time
  const base = { workload: full };
  assert.throws(() => baselineRecord(base), /selected checks required/, 'the selected checks dependency is named');
  assert.throws(() => baselineRecord({ ...base, selectedChecks: ['hash'] }), /accepted evidence required/, 'the accepted evidence dependency is named');
  assert.throws(() => baselineRecord({ ...base, selectedChecks: ['hash'], acceptedEvidence: [{ check: 'other-check', ref: 'r' }] }), /accepted evidence for unselected check/, 'evidence outside the selected scope is named');
  assert.throws(() => baselineRecord({ ...base, selectedChecks: ['hash'], acceptedEvidence: [{ check: 'hash', ref: 'r' }] }), /provenance needs commit and sha256 candidate fingerprint/, 'the provenance dependency is named');
  assert.throws(() => baselineRecord({ ...base, selectedChecks: ['hash'], acceptedEvidence: [{ check: 'hash', ref: 'r' }], provenance: { commit: 'c', candidate: 'nothex' } }), /provenance needs commit and sha256/, 'a non-fingerprint candidate is named');
  assert.throws(() => baselineRecord({ ...base, selectedChecks: ['hash'], acceptedEvidence: [{ check: 'hash', ref: 'r' }], provenance: { commit: 'c', candidate: sha256Hex('x') } }), /cache state must be one of/, 'the cache-state dependency is named');
  const warm = { ...base, selectedChecks: ['hash'], acceptedEvidence: [{ check: 'hash', ref: 'r' }], provenance: { commit: 'c', candidate: sha256Hex('x') }, cacheState: 'warm' };
  assert.throws(() => baselineRecord(warm), /operationRef \(the observed operation\) required/, 'the observed-operation dependency is named');
  assert.throws(() => baselineRecord({ ...warm, operationRef: 'op', samplesMs: [-1] }), /samples must be non-negative numbers/, 'a negative sample is named');
  // ALL dependencies resolved with REAL measured samples -> the record exists -> the effect performs
  const commit = worktreeCommit();
  const baselineSamples = [measureChild(FIXTURE, 100_000, 'b47-l2v12-192-b1').opMs, measureChild(FIXTURE, 100_000, 'b47-l2v12-192-b2').opMs, measureChild(FIXTURE, 100_000, 'b47-l2v12-192-b3').opMs];
  const candidateSamples = [measureChild(FIXTURE, 50_000, 'b47-l2v12-192-c1').opMs, measureChild(FIXTURE, 50_000, 'b47-l2v12-192-c2').opMs, measureChild(FIXTURE, 50_000, 'b47-l2v12-192-c3').opMs];
  const baseline = baselineRecord({
    workload: full, selectedChecks: ['deterministic-native-hash'],
    acceptedEvidence: [{ check: 'deterministic-native-hash', ref: 'b47-l2v12-192-base', ok: true }],
    provenance: { commit, candidate: sha256Hex(fs.readFileSync(FIXTURE)) }, cacheState: 'warm',
    host: HOST_PLATFORM, config: 'b47-lane2', samplesMs: baselineSamples, operationRef: 'b47-l2v12-192-base',
  });
  assert.ok(Number.isFinite(baseline.samplesMs[0]), 'the resolved record holds the real measured samples');
  const candidate = { ...baseline, acceptedEvidence: [{ check: 'deterministic-native-hash', ref: 'b47-l2v12-192-cand', ok: true }], samplesMs: candidateSamples, operationRef: 'b47-l2v12-192-cand' };
  const verdict = compareRuns(baseline, candidate);
  assert.equal(verdict.verdict, 'faster', `with every dependency resolved the effect performs: ${JSON.stringify(verdict)}`);
  assert.ok(Number.isFinite(verdict.deltaPct) && verdict.deltaPct < 0, `the measured delta is real and negative: ${verdict.deltaPct}%`);
  // and a dependency difference still refuses the effect: cache state mismatch is not comparable
  const coldCandidate = { ...candidate, cacheState: 'cold' };
  assert.deepEqual(compareRuns(baseline, coldCandidate), { verdict: 'not-comparable', reasons: ['cache state differs (warm vs cold)'] }, 'an unresolved dependency stops the effect by name');
});

// --- V5-12:193 — actual workflow impact decides extra caching/config/abstraction
it(rowTitle('V5-12:193', SENTENCES['V5-12:193'], 'driven: real measured children feed the hygiene gates — variability names stable/noisy on real spread, the optimization gate allows timing work only with a >=2-sample baseline + named task + observed bottleneck, and chooseApproach picks on measured end-to-end totals: a genuinely faster isolated stage without a passing end-to-end proof loses with the reason named'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:193');
  const baselineSamples = [measureChild(FIXTURE, 80_000, 'b47-l2v12-193-b1').opMs, measureChild(FIXTURE, 80_000, 'b47-l2v12-193-b2').opMs, measureChild(FIXTURE, 80_000, 'b47-l2v12-193-b3').opMs];
  const v = variability(baselineSamples);
  assert.equal(v.n, 3);
  assert.ok(['stable', 'noisy'].includes(v.status), `the real spread names itself: ${v.status}`);
  assert.ok(Number.isFinite(v.median) && v.median > 0, `the measured median is real: ${v.median} ms`);
  console.log(`[b47-lane2:V5-12:193] baseline variability: median=${v.median}ms spreadPct=${v.spreadPct} status=${v.status}`);
  // the optimization gate: timing work allowed ONLY with real measured prerequisites
  const baseline = { samplesMs: baselineSamples, operationRef: 'b47-l2v12-193-base' };
  const allowed = optimizationGate({ baseline, task: { id: 'b47-lane2-task', entry: 'node tests/trace/b47/fixture-child.mjs' }, bottleneck: 'fixture-sha256', observedStages: ['fixture-sha256'] });
  assert.deepEqual(allowed, { allowed: true, missing: [] }, 'all real prerequisites observed -> timing work allowed');
  const noBottleneck = optimizationGate({ baseline, task: { id: 'b47-lane2-task', entry: 'node x' }, bottleneck: 'parse-json', observedStages: ['fixture-sha256'] });
  assert.equal(noBottleneck.allowed, false, 'an unobserved bottleneck is refused');
  assert.ok(noBottleneck.missing[0].includes('bottleneck parse-json observed on the task trace'), `the missing prerequisite is named: ${noBottleneck.missing[0]}`);
  const singleSample = optimizationGate({ baseline: { samplesMs: [baselineSamples[0]], operationRef: 'x' }, task: { id: 't', entry: 'e' }, bottleneck: 'fixture-sha256', observedStages: ['fixture-sha256'] });
  assert.equal(singleSample.allowed, false, 'a single-sample baseline is refused');
  assert.ok(singleSample.missing[0].includes('reproducible baseline (at least two recorded runs)'), 'the sample-count prerequisite is named');
  // chooseApproach on REAL measured totals: the faster isolated stage loses without end-to-end proof
  const slowChild = measureChild(FIXTURE, 160_000, 'b47-l2v12-193-slow');
  const fastChild = measureChild(FIXTURE, 40_000, 'b47-l2v12-193-fast');
  assert.ok(fastChild.opMs < slowChild.opMs, `the isolated stage difference is real (${fastChild.opMs} ms vs ${slowChild.opMs} ms)`);
  const chosen = chooseApproach([
    { name: 'measured-batch', isolatedMs: slowChild.opMs, totalMs: slowChild.wallMs, endToEndProof: 'pass' },
    { name: 'spawn-cache', isolatedMs: fastChild.opMs, totalMs: fastChild.wallMs, endToEndProof: 'fail' },
  ]);
  assert.equal(chosen.chosen, 'measured-batch', 'the verified end-to-end total wins, not the isolated speed');
  assert.ok(Number.isFinite(chosen.rows[0].totalMs) && chosen.rows[0].totalMs > 0, 'the winning total is a real measured wall');
  const lost = chosen.rows.find((r) => r.name === 'spawn-cache');
  assert.equal(lost.eligible, false, 'the unproven option is not eligible');
  assert.ok(lost.why.some((w) => w.includes('end-to-end proof fail')), `the loss reason is named: ${lost.why.join('; ')}`);
  assert.ok(chosen.looksFasterButLost.includes('spawn-cache'), 'the gate names the option that LOOKS faster but lost');
});

// --- V5-12:194 — supported platform and host differences preserved at the observed environment
it(rowTitle('V5-12:194', SENTENCES['V5-12:194'], 'driven: the real host observation stays real — a darwin /usr/bin/time -l child parses bytes while the same text parses x1024 under the linux convention (difference preserved, not normalized), GNU-format text parses by its own rule on both platforms, the wrapper names the per-platform flag, capacity changes record the cache-state difference, and free memory is measured'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:194');
  // a REAL darwin observation through the platform's own wrapper command
  const { r, wallMs } = spawnWall('/usr/bin/time', ['-l', process.execPath, '-e', 'process.exit(0)']);
  assert.equal(r.status, 0, `the real time-wrapper child exits 0: ${String(r.stderr).slice(-200)}`);
  assert.ok(isSaneMs(wallMs, 60_000), `the observation wall is real: ${wallMs} ms`);
  const stderrText = String(r.stderr || '');
  assert.ok(/maximum resident set size/.test(stderrText), `the wrapper reported peak RSS: ${stderrText.trim().split('\n').pop()}`);
  const darwinBytes = parseTimeRss(stderrText, 'darwin');
  assert.ok(Number.isFinite(darwinBytes) && darwinBytes > 0, `darwin parses the BSD format as bytes: ${darwinBytes}`);
  // the SAME text under the linux convention parses x1024 — the platform difference is preserved
  assert.equal(parseTimeRss(stderrText, 'linux'), darwinBytes * 1024, 'the linux convention keeps its own unit (kbytes -> bytes)');
  // GNU-format text follows ITS OWN rule on every platform (kbytes -> bytes), independent of host
  const gnuText = 'Maximum resident set size (kbytes): 4352';
  assert.equal(parseTimeRss(gnuText, 'linux'), 4352 * 1024, 'GNU text parses under the linux convention');
  assert.equal(parseTimeRss(gnuText, 'darwin'), 4352 * 1024, 'GNU text parses identically under the darwin convention');
  assert.equal(parseTimeRss('no rss line here', 'darwin'), null, 'an unparseable observation stays null, never 0');
  // the wrapper itself names the per-platform command + flag
  assert.deepEqual(timeWrapper('darwin'), { cmd: '/usr/bin/time', flag: '-l' }, 'darwin wraps with -l');
  const linuxWrapper = timeWrapper('linux');
  assert.ok(linuxWrapper && linuxWrapper.cmd === '/usr/bin/time' && linuxWrapper.flag === '-v', `linux wraps with -v: ${JSON.stringify(linuxWrapper)}`);
  assert.equal(timeWrapper('win32'), null, 'a platform without the wrapper stays null (peak RSS then unknown, never invented)');
  // capacity changes: the cold/warm cache-state difference is recorded, identical captures are not
  const cap = capacityChanges({ cacheState: 'cold', provider: 'x' }, { cacheState: 'warm', provider: 'x' });
  assert.equal(cap.changed, true, 'a cache-state difference is a recorded capacity change');
  assert.deepEqual(cap.changes, [{ what: 'cache-state', before: 'cold', after: 'warm' }]);
  assert.equal(capacityChanges({ cacheState: 'warm' }, { cacheState: 'warm' }).changed, false, 'identical captures record no change');
  // the host observation itself stays measured
  const memMb = availableMemoryMb();
  assert.ok(Number.isFinite(memMb) && memMb > 0, `the host free memory is a real observation: ${memMb} MB`);
});
