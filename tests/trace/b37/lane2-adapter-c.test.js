// @test-size large — honest resource profile: 6 row drives, in-process index/safe-patch/
// prebuild drives over fixture roots in os.tmpdir, plus the real safe-patch CLI child
// (the c/3 part of the lane-2 file split — see lane2-adapter-a/b.test.js for the rest of
// the lane). No process.env mutation, no real-user paths, no unseeded randomness — every
// child gets an explicit env object.
//
// Batch 37 lane 2 (pool-plan §"Lane 2 — Native Goal adapter clauses + index/safe-patch
// (V5-02+V5-18)", part c/3): one literal it() per ledger row, every title byte-contains
// `[V5-WS:NNN]` and the exact master sentence; the identity bar (sha16(sentence) === ledger
// textSha, flip-safe gap tie) is asserted in-test via expectRowIdentity. This part carries the
// V5-18 rows (051, 112, 159, 174, 177, 188); the entry-point sanity it and the V5-02 rows
// (081, 288-300) live in lane2-adapter-a/b.test.js.
import { afterEach, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildCodeIndex, extractSymbols, isIndexStale, inspectIndexStaleness } from '../../../src/index/buildIndex.js';
import { queryCodeIndex, queryMatchedSymbolNames } from '../../../src/index/queryIndex.js';
import { resolveContext, classifyTask } from '../../../src/index/resolveContext.js';
import { applySafePatch, SAFE_PATCH_LOCK_WAIT_MS } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import { installNativePrebuild, prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { resolveNativeBackend, resetNativeBackendCache } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import {
  EDIT_ANCHOR, EDIT_NEW, EDIT_OLD, EDIT_TARGET, FIXTURE_FILES, SAFE_PATCH_ENTRY, SENTENCES,
  disposeInstalled, expectRowIdentity, idOf, makePrebuildFixture, makeTmpTracker, metaArtifact,
  pathOf, rowTitle, sha256Bytes, writeFixtureFiles, walkFiles,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(() => { resetNativeBackendCache(); teardown(); });
afterAll(disposeInstalled);

const hostKey = () => prebuildKeyFor({});
const nativeBinName = () => (process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
const nativeDirOf = (projectRoot) => path.join(projectRoot, '.claude/ukit/native');

// The b36 build-rows title contract, asserted against vitest's own test name, plus the closure
// bar (sentence sha === ledger textSha, flip-safe gap tie) for the row.
const identity = (itemId) => {
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title carries the item id prefix`).toContain(`[${itemId}]`);
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title byte-contains the master sentence`).toContain(SENTENCES[itemId]);
  return expectRowIdentity(itemId);
};

describe('b37 lane 2 (c/3) — index + safe-patch + prebuild clauses (V5-18)', () => {
  const drive = (extra = {}) => {
    const root = tmp('b37-l2-v518-');
    writeFixtureFiles(root, extra);
    return root;
  };

  it(rowTitle('V5-18:051', 'driven on the real discovery + production callers: a caller-expanding edit (a new file importing the shared symbol) is reassessed by a real rebuild — the expanded caller set is queryable, resolveContext answers on the expanded surface, and every write stays scoped to the index owner'), async () => {
    identity('V5-18:051');
    const root = drive();
    const first = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(first.mode).toBe('full');
    expect(first.parsedCodeFileCount).toBeGreaterThan(0);
    // the chosen change expands affected callers: a new production caller imports the shared symbol
    fs.mkdirSync(path.join(root, 'src/app'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/app/extra.js'), 'import { addAnswer } from "../util/math.js";\n\nexport function extraUse(n) {\n  return addAnswer(n, 0) * 2;\n}\n');
    // reassess: a real rebuild re-derives the expanded caller set (not the stale discovery)
    const second = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(second.mode).toBe('full');
    expect(second.fileCount).toBeGreaterThan(first.fileCount);
    expect(second.parsedCodeFileCount, 'the expanded caller set was re-assessed, not reused').toBeGreaterThan(0);
    // production callers answer on the expanded set from the real query path
    const qNew = await queryCodeIndex({ rootDir: root, query: 'extraUse', limit: 5 });
    expect(qNew.map((r) => r.filePath)).toContain('src/app/extra.js');
    expect(queryMatchedSymbolNames(qNew[0])).toContain('extraUse');
    const qShared = await queryCodeIndex({ rootDir: root, query: 'addAnswer', limit: 10 });
    const sharedFiles = qShared.map((r) => r.filePath);
    expect(sharedFiles).toContain('src/util/math.js');
    expect(sharedFiles, 'the shared symbol now answers for the expanded caller too').toContain('src/app/extra.js');
    // the discovery caller and the production caller agree; resolveContext routes on the same index
    const ctx = await resolveContext({ rootDir: root, intent: 'route the extra caller through the shared math helper', targetFile: 'src/app/extra.js' });
    expect(typeof ctx.taskType).toBe('string');
    expect(classifyTask('route the extra caller through the shared math helper')).toBe(ctx.taskType);
    expect(Array.isArray(ctx.primaryTargets)).toBe(true);
    expect(ctx.contextBudget.taskType).toBe(ctx.taskType);
    // owner authority did not expand: everything the drive wrote beyond the intentional caller
    // edit is the index owner's own surface
    const created = walkFiles(root).filter((rel) => !FIXTURE_FILES[rel] && rel !== 'src/app/extra.js');
    expect(created.length).toBeGreaterThan(0);
    expect(created.every((rel) => rel.startsWith('.cache/index/')), `every reassessment write stayed on the index owner surface (outside: ${created.filter((r) => !r.startsWith('.cache/index/')).join(', ') || 'none'})`).toBe(true);
  }, 120_000);

  it(rowTitle('V5-18:112', 'driven on the real parser: extractSymbols pins the exact symbol set of the fixture source, a new export makes the index stale, the rebuild re-derives the precise symbol set (new symbol queryable, old ones intact, unknown symbols stay empty)'), async () => {
    identity('V5-18:112');
    const root = drive();
    const first = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    const mathSource = fs.readFileSync(path.join(root, 'src/util/math.js'), 'utf8');
    const parsed = extractSymbols('src/util/math.js', mathSource);
    expect(parsed.map((s) => s.name)).toEqual(expect.arrayContaining(['addAnswer', 'mulAnswer']));
    const q0 = await queryCodeIndex({ rootDir: root, query: 'mulAnswer', limit: 3 });
    expect(q0.map((r) => r.filePath)).toContain('src/util/math.js');
    expect(queryMatchedSymbolNames(q0[0])).toContain('mulAnswer');
    // precision guard: an unknown symbol resolves to nothing (no false positives)
    expect(await queryCodeIndex({ rootDir: root, query: 'noSuchSymbolB37', limit: 5 })).toEqual([]);
    // parser + symbol precision under the change: a new export is parsed before the index knows it
    const edited = `${mathSource}export function divAnswer(a, b) {\n  return a / b;\n}\n`;
    expect(extractSymbols('src/util/math.js', edited).map((s) => s.name)).toContain('divAnswer');
    fs.writeFileSync(path.join(root, 'src/util/math.js'), edited);
    expect(await isIndexStale({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 }), 'the changed source invalidates the recorded symbols').toBe(true);
    const inspected = await inspectIndexStaleness({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 });
    expect(inspected.stale).toBe(true);
    expect(inspected.snapshot?.files?.length).toBeGreaterThan(0);
    // the rebuild re-derives the precise set: the new symbol is queryable, the old ones intact
    const rebuilt = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(rebuilt.mode).toBe('full');
    expect(rebuilt.symbolCount).toBeGreaterThan(first.symbolCount ?? 0);
    const q1 = await queryCodeIndex({ rootDir: root, query: 'divAnswer', limit: 3 });
    expect(q1.map((r) => r.filePath), 'the new symbol resolves to its own file').toContain('src/util/math.js');
    expect(queryMatchedSymbolNames(q1[0])).toContain('divAnswer');
    const q2 = await queryCodeIndex({ rootDir: root, query: 'addAnswer', limit: 3 });
    expect(q2.map((r) => r.filePath)).toContain('src/util/math.js');
  }, 120_000);

  it(rowTitle('V5-18:159', 'driven on the real safe-patch helper: the CLI receipt retains the explicit requirement (command) and scope references (file, anchor, evidence owner, digests) while the snapshot boundary refuses a stale digest, concurrent writers keep ownership without lost updates, and the accepted edit invalidates the index'), async () => {
    identity('V5-18:159');
    const root = drive();
    const targetAbs = path.join(root, EDIT_TARGET);
    const runCli = (args) => {
      const r = spawnSync(process.execPath, [pathOf(SAFE_PATCH_ENTRY), ...args], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
      if (r.status !== 0) throw new Error(`the safe-patch CLI failed (${r.status}): ${r.stderr || r.stdout}`);
      return JSON.parse(r.stdout);
    };
    // the retained record: requirement + scope references on the real CLI receipt
    const receipt = runCli(['--json', '--file', EDIT_TARGET, '--anchor', EDIT_ANCHOR, '--old', EDIT_OLD, '--new', EDIT_NEW]);
    expect(receipt.status).toBe('patched');
    expect(receipt.command).toBe(`safe-patch --file ${EDIT_TARGET} --anchor ${EDIT_ANCHOR}`);
    expect(receipt.file).toBe(EDIT_TARGET);
    expect(receipt.anchor).toBe(EDIT_ANCHOR);
    expect(typeof receipt.evidenceOwner?.engine).toBe('string');
    expect(receipt.sha256?.after).toBe(sha256Bytes(fs.readFileSync(targetAbs)));
    // snapshot boundary: the writer's snapshot changed underneath — the stale digest is refused,
    // and the refusal keeps the exact requirement (re-read before patching)
    fs.appendFileSync(targetAbs, '\n// external writer changed the snapshot\n');
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, expectSha: receipt.sha256.after }), '159 the stale snapshot boundary refuses with the exact prerequisite').rejects.toThrow('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    expect(fs.readFileSync(targetAbs, 'utf8')).toContain('// external writer changed the snapshot');
    // writer ownership: two concurrent writers over different (still untouched) regions of the
    // same file both land — no lost update, the CLI's own sum2 edit stays in place
    const [p1, p2] = await Promise.all([
      applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: 'import { addAnswer }', oldString: 'import { addAnswer } from "../util/math.js";', newString: 'import { addAnswer } from "../util/math.js"; // b37 writer 1' }),
      applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: 'import { shout }', oldString: 'import { shout } from "../util/string.js";', newString: 'import { shout } from "../util/string.js"; // b37 writer 2' }),
    ]);
    expect(p1.status).toBe('patched');
    expect(p2.status).toBe('patched');
    const afterBoth = fs.readFileSync(targetAbs, 'utf8');
    expect(afterBoth).toContain('sum2');
    expect(afterBoth).toContain('// b37 writer 1');
    expect(afterBoth).toContain('// b37 writer 2');
    // invalidation: the accepted edits invalidate the recorded snapshot identity
    expect(await isIndexStale({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 })).toBe(true);
    const inspected = await inspectIndexStaleness({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 });
    expect(inspected.stale).toBe(true);
    expect(inspected.snapshot?.files?.length).toBeGreaterThan(0);
    expect(SAFE_PATCH_LOCK_WAIT_MS, 'the cross-process lock wait is a real ownership bound').toBe(15_000);
  }, 120_000);

  it(rowTitle('V5-18:174', 'driven on the real prebuilds installer: the dryRun names the files it would write without touching disk, the real install lands exactly the smallest artifact set under .claude/ukit/native, and the checksum-mismatch payload writes nothing at all'), async () => {
    identity('V5-18:174');
    const fixture = makePrebuildFixture(tmp('b37-l2-174-'), { key: hostKey() });
    const dir = nativeDirOf(fixture.projectRoot);
    // the smallest assessable change: a dryRun reports the exact would-be outcome, writes nothing
    const dry = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot, dryRun: true });
    expect(dry.status).toBe('installed');
    expect(dry.files.length).toBeGreaterThan(0);
    expect(fs.existsSync(dir), 'the dryRun wrote nothing').toBe(false);
    // the real install: exactly the smallest actual change that fulfills the contract
    const res = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot });
    expect(res.status).toBe('installed');
    expect(res.key).toBe(hostKey());
    expect(walkFiles(dir), 'the installed artifact set is exactly manifest + binary — nothing more').toEqual(['manifest.json', nativeBinName()]);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest).toEqual({ protocol: 1, platform: hostKey(), target: hostKey(), sha256: fixture.sha, size: fs.readFileSync(path.join(dir, nativeBinName())).length, version: '0.0.0-b37-probe', source: 'ukit-prebuilds' });
    const created = walkFiles(fixture.projectRoot).filter((rel) => !rel.startsWith('.claude/ukit/native/'));
    expect(created, 'the install wrote nothing outside the native dir (the empty consumer project has no other files)').toEqual([]);
    // a payload that fails its checksum gate is refused whole — no partial artifact anywhere
    const bad = makePrebuildFixture(tmp('b37-l2-174bad-'), { key: hostKey(), shaOverride: '0'.repeat(64) });
    const refused = await installNativePrebuild({ packageRoot: bad.packageRoot, projectRoot: bad.projectRoot });
    expect(refused.status).toBe('skipped');
    expect(refused.reason).toBe('checksum-mismatch');
    expect(fs.existsSync(nativeDirOf(bad.projectRoot)), 'the refused payload left no artifact').toBe(false);
  }, 30_000);

  it(rowTitle('V5-18:177', 'driven on the real loader: the ready condition is observable policy + source + execution state — every unmet precondition refuses with its exact reason (disabled, not-installed, manifest-missing, protocol-mismatch, platform-mismatch, checksum-mismatch, prebuild-missing, package-root-missing) and only the fully verified artifact is ready'), async () => {
    identity('V5-18:177');
    const fixture = makePrebuildFixture(tmp('b37-l2-177-'), { key: hostKey() });
    const dir = nativeDirOf(fixture.projectRoot);
    // observable policy first: the owner's off setting refuses before any state is consulted
    resetNativeBackendCache();
    expect(resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: dir })).toEqual({ ok: false, reason: 'disabled' });
    // execution state: no installed artifact yet
    resetNativeBackendCache();
    expect(resolveNativeBackend({ nativeDir: dir })).toEqual({ ok: false, reason: 'not-installed' });
    // source state problems, each its own exact refusal reason
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, nativeBinName()), fs.readFileSync(fixture.bin));
    resetNativeBackendCache();
    expect(resolveNativeBackend({ nativeDir: dir })).toEqual({ ok: false, reason: 'manifest-missing' });
    const realManifest = () => ({ protocol: 1, platform: hostKey(), target: hostKey(), sha256: fixture.sha, size: fs.readFileSync(fixture.bin).length, version: '0.0.0-b37-probe', source: 'ukit-prebuilds' });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...realManifest(), protocol: 2 }));
    resetNativeBackendCache();
    expect(resolveNativeBackend({ nativeDir: dir })).toMatchObject({ ok: false, reason: 'protocol-mismatch' });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...realManifest(), platform: 'sunos-x64' }));
    resetNativeBackendCache();
    expect(resolveNativeBackend({ nativeDir: dir })).toMatchObject({ ok: false, reason: 'platform-mismatch' });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...realManifest(), sha256: '1'.repeat(64) }));
    resetNativeBackendCache();
    expect(resolveNativeBackend({ nativeDir: dir })).toEqual({ ok: false, reason: 'checksum-mismatch' });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(realManifest()));
    resetNativeBackendCache();
    const ready = resolveNativeBackend({ nativeDir: dir });
    expect(ready, 'the real ready condition: policy on, artifact installed, protocol+platform+checksum all verified').toEqual({ ok: true, bin: path.join(dir, nativeBinName()), source: 'installed', version: '0.0.0-b37-probe' });
    // the same ladder on the installer side: the exact skip reasons for unmet preconditions
    const disabled = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot, env: { ...process.env, UKIT_NATIVE: '0' } });
    expect(disabled).toMatchObject({ status: 'skipped', reason: 'disabled' });
    const noPackage = await installNativePrebuild({ packageRoot: path.join(tmp('b37-l2-177-missing-'), 'absent'), projectRoot: fixture.projectRoot });
    expect(noPackage).toMatchObject({ status: 'skipped', reason: 'package-root-invalid' });
    const emptyPackageRoot = tmp('b37-l2-177-empty-');
    fs.mkdirSync(path.join(emptyPackageRoot, 'prebuilds'), { recursive: true });
    const noPrebuild = await installNativePrebuild({ packageRoot: emptyPackageRoot, projectRoot: fixture.projectRoot });
    expect(noPrebuild).toMatchObject({ status: 'skipped', reason: 'prebuild-missing' });
    const mismatched = makePrebuildFixture(tmp('b37-l2-177-bad-'), { key: hostKey(), shaOverride: '2'.repeat(64) });
    const badChecksum = await installNativePrebuild({ packageRoot: mismatched.packageRoot, projectRoot: fixture.projectRoot });
    expect(badChecksum).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch' });
    expect(fs.existsSync(nativeDirOf(fixture.projectRoot)), 'every refusal left the earlier verified artifact untouched').toBe(true);
  }, 30_000);

  it(rowTitle('V5-18:188', 'driven on the real index + safe-patch owners: an unchanged re-run reuses the recorded findings (zero re-parses, digest-unchanged basis, identical diagnostics on re-run), the resolved snapshot dependency lets the partial edit land with its ownership receipt, and the accepted edit breaks the reuse'), async () => {
    identity('V5-18:188');
    const root = drive();
    const targetAbs = path.join(root, EDIT_TARGET);
    const first = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(first.mode).toBe('full');
    expect(first.parsedCodeFileCount).toBeGreaterThan(0);
    // unchanged evidence: the re-run reuses the findings instead of re-establishing them
    const second = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(second.mode).toBe('full');
    expect(second.parsedCodeFileCount).toBe(0);
    expect(second.reusedCodeFileCount).toBe(first.parsedCodeFileCount);
    expect(second.reuseBasis).toContain('file-digest-unchanged');
    expect(second.fileCount).toBe(first.fileCount);
    expect(second.symbolCount).toBe(first.symbolCount);
    const firstFingerprint = metaArtifact(root).sourceFingerprint?.digest;
    expect(firstFingerprint).toBeTruthy();
    expect(metaArtifact(root).sourceFingerprint.digest).toBe(firstFingerprint);
    // partial-edit diagnostics reproduce identically from the unchanged evidence (a stale digest,
    // twice — same exact refusal, bytes untouched)
    const staleArgs = { projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, expectSha: 'deadbeefdeadbeef' };
    await expect(applySafePatch(staleArgs), '188 the first diagnostic names the stale snapshot').rejects.toThrow('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    await expect(applySafePatch(staleArgs), '188 the re-run diagnostic is identical').rejects.toThrow('Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    expect(fs.readFileSync(targetAbs, 'utf8')).toContain(EDIT_OLD);
    // the resolved dependency lets the partial edit land; ownership rides on the receipt
    const freshSha = sha256Bytes(fs.readFileSync(targetAbs));
    const patched = await applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, expectSha: freshSha });
    expect(patched.status).toBe('patched');
    expect(patched.file).toBe(EDIT_TARGET);
    expect(patched.anchor).toBe(EDIT_ANCHOR);
    expect(typeof patched.evidenceOwner?.engine).toBe('string');
    expect(patched.sha256.after).toBe(sha256Bytes(fs.readFileSync(targetAbs)));
    expect(patched.sha256.before).toBe(freshSha);
    // the accepted edit breaks the reuse: invalidation fires and a rebuild re-derives
    expect(await isIndexStale({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 })).toBe(true);
    const third = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(third.mode).toBe('full');
    expect(third.parsedCodeFileCount).toBeGreaterThan(0);
    expect(third.fileCount).toBe(second.fileCount);
    expect(third.symbolCount).toBe(second.symbolCount);
  }, 120_000);
});
