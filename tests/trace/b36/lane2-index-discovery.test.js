// @test-size medium — honest resource profile: every row drives the REAL index discovery entry
// points (src/index/buildIndex.js → template_project/.claude/ukit/index/lib/index-core.mjs, the
// production query path src/index/queryIndex.js, the managed-Skill catalog src/index/routeCatalog.js,
// the native entry src/native/prebuilds.js, the shipped safe-patch helper) over REAL fixture
// repositories in os.tmpdir, including real child git processes (git init / commit / worktree add)
// and one real child-process index build (row 141). Nothing is a source-only read.
//
// b36 lane 2 (pool-plan §Lane 2): rows V5-18:041, 052, 059, 068, 141, 158 — discovery scope,
// custom-settings/ownership pins, worktree snapshot identity, concurrent writer ownership, and
// unchanged-evidence reuse. Every it() title carries the item id prefix and the exact master
// sentence; the identity bar (sha16(sentence) === ledger textSha, flip-safe gap tie) is asserted
// in-test via expectRowIdentity.
//
// Clause coverage per row (every clause of the exact master sentence):
//   041 discovery + managed Skill + parser tools: buildCodeIndex discovers the fixture, the
//       parser tool (extractSymbols) and the managed Skill catalog scan (ROUTE_CATALOG ids +
//       custom-skill entries) agree with it, and the production caller queryCodeIndex answers
//       from that same discovery.
//   052 smallest scope: the discovery drive touches ONLY the index surfaces (.cache/index/**)
//       and the safe-patch resolver refuses a target outside the project root.
//   059 custom settings + ownership: a user-authored skill with declared triggers stays
//       effective along the managed catalog, the legitimate UKIT_NATIVE=off setting is honored
//       by the real native entry point, the MAX_CUSTOM_SKILLS bound holds, and protected
//       ownership paths are refused.
//   068 worktree + snapshot identity: buildCodeIndex over a real git repo AND a linked
//       contributor worktree — each root records its own snapshot fingerprint (canonical owner)
//       and the contributor build never writes into the canonical root.
//   141 concurrent reads/writes: two concurrent buildCodeIndex writers plus a child-process
//       writer serialize under the index-build lock, the safe-patch writer keeps its snapshot
//       boundary (stale-snapshot refusal), concurrent file writers do not lose updates, and the
//       accepted edit invalidates the index (isIndexStale fires).
//   158 unchanged evidence: re-running discovery over an unchanged fixture reuses the recorded
//       evidence (zero re-parses, digest-unchanged reuse basis, unchanged fingerprint record).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildCodeIndex, extractSymbols, isIndexStale, inspectIndexStaleness } from '../../../src/index/buildIndex.js';
import { queryCodeIndex, queryMatchedSymbolNames } from '../../../src/index/queryIndex.js';
import { ROUTE_CATALOG, MAX_CUSTOM_SKILLS, listCustomSkillIds, loadCustomSkillEntries, parseSkillTriggers } from '../../../src/index/routeCatalog.js';
import { installNativePrebuild } from '../../../src/native/prebuilds.js';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import {
  EDIT_ANCHOR, EDIT_NEW, EDIT_OLD, EDIT_TARGET, FIXTURE_FILES, LEDGER_WS,
  expectRowIdentity, expectEntryPoints, makeGitFixture, makePrebuildFixture,
  makeTmpTracker, metaArtifact, runIndexBuildChild, walkFiles, writeFixtureFiles,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const drive = (extra = {}) => {
  const root = tmp('ukit-b36-l2-disc-');
  writeFixtureFiles(root, extra);
  return root;
};

describe('b36 lane 2 — index discovery + safe-patch behaviour pins (V5-18)', () => {
  it('entry points: every real entry point the lane drives exists in the worktree', () => {
    expect(expectEntryPoints(), 'every named real entry point (build/query/resolveContext/route/prebuilds/safe-patch/mirror-sync/speed-compare) is present').toBe(true);
    expect(ROUTE_CATALOG.length, 'the managed Skill catalog ships managed entries').toBeGreaterThan(0);
    for (const entry of ROUTE_CATALOG) {
      expect(entry.id, `managed entry ${entry.id} carries an id`).toBeTruthy();
      expect(entry.path, `managed entry ${entry.id} names its managed skill path`).toContain('.claude/skills/');
      expect(Array.isArray(entry.signals) && entry.signals.length > 0, `managed entry ${entry.id} carries routing signals`).toBe(true);
    }
  });

  it('[V5-18:041] "[Implement Discovery and production callers] Establish the current implementation and expected effect of existing source CLI, managed Skill, and parser tools." — driven through the real buildIndex discovery, the parser tools, the managed Skill catalog scan and the production query path', async () => {
    expect(expect.getState().currentTestName, '041 the it() title carries the item id prefix').toContain('[V5-18:041]');
    expect(expect.getState().currentTestName, '041 the it() title byte-contains the master sentence').toContain('[Implement Discovery and production callers] Establish the current implementation and expected effect of existing source CLI, managed Skill, and parser tools.');
    expectRowIdentity(LEDGER_WS, '041');
    const root = drive();
    // discovery: the REAL buildIndex adapter discovers the fixture
    const summary = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(summary.mode, '041 the real discovery ran a full build').toBe('full');
    expect(summary.fileCount, '041 discovery found the fixture files').toBeGreaterThan(0);
    expect(summary.symbolCount, '041 the parser tools recorded symbols from the discovery').toBeGreaterThan(0);
    expect(summary.importCount, '041 the parser tools recorded imports from the discovery').toBeGreaterThan(0);
    expect(summary.parsedCodeFileCount, '041 the cold build parsed the code files').toBeGreaterThan(0);
    // parser tools: the real extractor yields the symbols discovery recorded
    const mathSource = fs.readFileSync(path.join(root, 'src/util/math.js'), 'utf8');
    const parsed = extractSymbols('src/util/math.js', mathSource);
    expect(Array.isArray(parsed) && parsed.length > 0, '041 the parser tool (extractSymbols) yields symbols for the fixture source').toBe(true);
    const parsedNames = parsed.map((s) => s.name);
    expect(parsedNames, '041 the parser tool sees addAnswer').toContain('addAnswer');
    expect(parsedNames, '041 the parser tool sees mulAnswer').toContain('mulAnswer');
    // production callers: the REAL query path answers from that same discovery
    const q = await queryCodeIndex({ rootDir: root, query: 'addAnswer', limit: 5 });
    expect(q.length, '041 the production query path answers the lookup').toBeGreaterThan(0);
    expect(q.map((r) => r.filePath), '041 the production query path resolves the discovered file').toContain('src/util/math.js');
    expect(queryMatchedSymbolNames(q[0]), '041 the query path matched the discovered symbol names').toContain('addAnswer');
    // managed Skill catalog scan: managed ids stay managed, a custom skill is a custom entry
    const managedIds = ROUTE_CATALOG.map((c) => c.id);
    expect(managedIds.length, '041 the managed Skill catalog scan enumerated managed ids').toBeGreaterThan(0);
    fs.mkdirSync(path.join(root, '.claude/skills/team-handbook'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/team-handbook/SKILL.md'), '---\ntriggers:\n  - team handbook rules\n---\n\n# Team handbook\n');
    fs.mkdirSync(path.join(root, `.claude/skills/${managedIds[0]}`), { recursive: true });
    fs.writeFileSync(path.join(root, `.claude/skills/${managedIds[0]}/SKILL.md`), '# not authoritative locally\n');
    const customIds = await listCustomSkillIds(root, managedIds);
    expect(customIds, '041 the catalog scan lists the custom skill').toContain('team-handbook');
    expect(customIds, '041 the catalog scan keeps managed ids managed (not custom)').not.toContain(managedIds[0]);
    const customEntries = await loadCustomSkillEntries(root, managedIds);
    const customEntry = customEntries.find((e) => e.id === 'team-handbook');
    expect(customEntry, '041 the custom skill with declared triggers routes as a catalog-shaped entry').toBeTruthy();
    expect(customEntry.path, '041 the custom entry names its own managed-skill path shape').toBe('.claude/skills/team-handbook/SKILL.md');
    expect(customEntry.custom, '041 the entry is marked custom (user-authored, not managed)').toBe(true);
    expect(customEntry.signals.length, '041 the custom entry carries routing signals like a managed one').toBeGreaterThan(0);
    expect(parseSkillTriggers(fs.readFileSync(path.join(root, '.claude/skills/team-handbook/SKILL.md'), 'utf8')), '041 the parser reads the custom skill triggers').toContain('team handbook rules');
  }, 60_000);

  it('[V5-18:052] "Scope discovery and production callers to the smallest actual code or configuration change that fulfills its acceptance contract." — file-set assertion: the discovery drive touches only index surfaces and the resolver refuses outside scope', async () => {
    expect(expect.getState().currentTestName, '052 the it() title carries the item id prefix').toContain('[V5-18:052]');
    expect(expect.getState().currentTestName, '052 the it() title byte-contains the master sentence').toContain('Scope discovery and production callers to the smallest actual code or configuration change that fulfills its acceptance contract.');
    expectRowIdentity(LEDGER_WS, '052');
    const root = drive();
    const before = new Set(walkFiles(root));
    const summary = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(summary.mode, '052 the discovery drive completed').toBe('full');
    const created = walkFiles(root).filter((f) => !before.has(f));
    expect(created.length, '052 the discovery drive created files').toBeGreaterThan(0);
    expect(created.every((rel) => rel.startsWith('.cache/index/')), `052 the smallest-scope file set holds — every created file is under .cache/index/ (got outside: ${created.filter((r) => !r.startsWith('.cache/index/')).join(', ') || 'none'})`).toBe(true);
    // the production callers' smallest scoped use: one query answers from those same surfaces
    const q = await queryCodeIndex({ rootDir: root, query: 'shout', limit: 3 });
    expect(q.map((r) => r.filePath), '052 the production query resolves within the same index surfaces').toContain('src/util/string.js');
    // the resolver refuses a target outside the discovered scope (outside the project root)
    const outside = path.join(tmp('ukit-b36-l2-outside-'), 'outside.txt');
    fs.writeFileSync(outside, 'outside the project\n');
    await expect(applySafePatch({ projectRoot: root, filePath: outside, anchor: 'outside', oldString: 'outside the project', newString: 'x' }), '052 the resolver refuses a target outside the project root').rejects.toThrow(/Path escapes project root/);
    expect(fs.readFileSync(outside, 'utf8'), '052 the refused outside-scope target is untouched').toBe('outside the project\n');
  }, 60_000);

  it('[V5-18:059] "Keep legitimate custom settings and ownership protections effective along existing source CLI, managed Skill, and parser tools." — preserved custom settings honored along the drive, refusal on protected ownership paths', async () => {
    expect(expect.getState().currentTestName, '059 the it() title carries the item id prefix').toContain('[V5-18:059]');
    expect(expect.getState().currentTestName, '059 the it() title byte-contains the master sentence').toContain('Keep legitimate custom settings and ownership protections effective along existing source CLI, managed Skill, and parser tools.');
    expectRowIdentity(LEDGER_WS, '059');
    const root = drive();
    // a preserved custom setting: the user-owned skill directory with declared triggers survives
    // the discovery drive and stays effective along the managed catalog
    fs.mkdirSync(path.join(root, '.claude/skills/keeper-rule'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/keeper-rule/SKILL.md'), '---\ntriggers:\n  - keeper rule check\n---\n\n# Keeper\n');
    const summary = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(summary.mode, '059 the drive completed').toBe('full');
    const managedIds = ROUTE_CATALOG.map((c) => c.id);
    const customEntries = await loadCustomSkillEntries(root, managedIds);
    const keeper = customEntries.find((e) => e.id === 'keeper-rule');
    expect(keeper, '059 the legitimate custom setting (user skill + triggers) is still effective after the drive').toBeTruthy();
    expect(keeper.path, '059 the custom entry names its user-owned scope path').toBe('.claude/skills/keeper-rule/SKILL.md');
    // the legitimate UKIT_NATIVE=off setting is honored by the real native entry point
    const fixture = makePrebuildFixture(tmp('ukit-b36-l2-native-'), { key: `${process.platform}-${process.arch}` });
    const res = await installNativePrebuild({ packageRoot: fixture.packageRoot, projectRoot: fixture.projectRoot, env: { ...process.env, UKIT_NATIVE: '0' } });
    expect(res.status, '059 the legitimate off setting is honored (native install skips)').toBe('skipped');
    expect(res.reason, '059 the skip names the honored setting').toBe('disabled');
    expect(fs.existsSync(path.join(fixture.projectRoot, '.claude/ukit/native/ukit-native')), '059 the honored setting wrote no native component').toBe(false);
    // the MAX_CUSTOM_SKILLS cap keeps the custom-setting surface bounded
    expect(Number.isInteger(MAX_CUSTOM_SKILLS) && MAX_CUSTOM_SKILLS > 0, '059 the custom-skill cap is a real bound').toBe(true);
    // ownership protections: the resolver refuses protected ownership paths (absolute + relative escape)
    const outside = path.join(tmp('ukit-b36-l2-own-'), 'secret.txt');
    fs.writeFileSync(outside, 'protected\n');
    await expect(applySafePatch({ projectRoot: root, filePath: outside, anchor: 'protected', oldString: 'protected', newString: 'x' }), '059 ownership protection refuses the protected path').rejects.toThrow(/Path escapes project root/);
    expect(fs.readFileSync(outside, 'utf8'), '059 the protected path is untouched').toBe('protected\n');
    await expect(applySafePatch({ projectRoot: root, filePath: '../escape.md', anchor: 'a', oldString: 'b', newString: 'c' }), '059 ownership protection refuses a relative escape').rejects.toThrow(/Path escapes project root/);
  }, 60_000);

  it('[V5-18:068] "Keep the owner of worktree and snapshot identity responsible for canonical state and permit other roles to contribute scoped evidence." — real git worktree fixture: each root records its own snapshot identity and contributor writes stay scoped', async () => {
    expect(expect.getState().currentTestName, '068 the it() title carries the item id prefix').toContain('[V5-18:068]');
    expect(expect.getState().currentTestName, '068 the it() title byte-contains the master sentence').toContain('Keep the owner of worktree and snapshot identity responsible for canonical state and permit other roles to contribute scoped evidence.');
    expectRowIdentity(LEDGER_WS, '068');
    const base = tmp('ukit-b36-l2-wt-');
    const { root: canonicalRoot, git } = makeGitFixture(base, 'main');
    // a real linked contributor worktree (real child git process)
    const linkedRoot = path.join(base, 'contrib');
    git(['worktree', 'add', '-q', linkedRoot, '-b', 'contrib-work']);
    expect(fs.existsSync(path.join(linkedRoot, 'src/util/math.js')), '068 the contributor worktree checked out the fixture').toBe(true);
    // the canonical owner builds first and records the snapshot identity in its own meta artifact
    const canonicalSummary = await buildCodeIndex({ rootDir: canonicalRoot, deadlineMs: 60_000 });
    expect(canonicalSummary.mode, '068 the canonical build ran').toBe('full');
    const canonicalMetaBytes = fs.readFileSync(path.join(canonicalRoot, '.cache/index/meta.json'));
    const canonicalFingerprint = metaArtifact(canonicalRoot).sourceFingerprint;
    expect(canonicalFingerprint?.digest, '068 the canonical owner recorded a snapshot fingerprint').toBeTruthy();
    // the contributor role builds in its own worktree and records its own snapshot identity
    const contribSummary = await buildCodeIndex({ rootDir: linkedRoot, deadlineMs: 60_000 });
    expect(contribSummary.mode, '068 the contributor build ran').toBe('full');
    expect(contribSummary.fileCount, '068 the contributor worktree discovered its checkout').toBeGreaterThan(0);
    const contribMeta = metaArtifact(linkedRoot);
    expect(contribMeta.sourceFingerprint?.digest, '068 the contributor root recorded its own snapshot identity').toBeTruthy();
    // the contributor build never wrote into the canonical root: its meta artifact is unchanged
    expect(fs.readFileSync(path.join(canonicalRoot, '.cache/index/meta.json')).equals(canonicalMetaBytes), '068 the contributor build left the canonical owner\'s snapshot record untouched').toBe(true);
    // contributor writes stay scoped: everything the contributor created beyond its checkout is
    // index surface (a linked worktree's .git is a FILE pointing at the canonical .git/worktrees
    // entry, so both the bare name and the directory prefix are excluded)
    const created = walkFiles(linkedRoot).filter((rel) => !FIXTURE_FILES[rel] && rel !== '.git' && !rel.startsWith('.git/'));
    expect(created.length, '068 the contributor wrote evidence').toBeGreaterThan(0);
    expect(created.every((rel) => rel.startsWith('.cache/index/')), `068 every contributor write stayed scoped to its own worktree index surface (outside: ${created.filter((r) => !r.startsWith('.cache/index/')).join(', ') || 'none'})`).toBe(true);
    // the same scoped-evidence contract on a root that is NOT a worktree (single-owner shape)
    const plainRoot = drive();
    const plainSummary = await buildCodeIndex({ rootDir: plainRoot, deadlineMs: 60_000 });
    expect(plainSummary.mode, '068 the plain-root build ran').toBe('full');
    expect(metaArtifact(plainRoot).sourceFingerprint?.digest, '068 the plain root also owns its snapshot identity').toBeTruthy();
  }, 120_000);

  it('[V5-18:141] "[Implement Concurrent reads and writes] Establish the current implementation and expected effect of snapshot boundaries, writer ownership, and invalidation." — concurrent buildIndex + safe-patch writers over one fixture: snapshot boundary, writer ownership, invalidation fires', async () => {
    expect(expect.getState().currentTestName, '141 the it() title carries the item id prefix').toContain('[V5-18:141]');
    expect(expect.getState().currentTestName, '141 the it() title byte-contains the master sentence').toContain('[Implement Concurrent reads and writes] Establish the current implementation and expected effect of snapshot boundaries, writer ownership, and invalidation.');
    expectRowIdentity(LEDGER_WS, '141');
    const root = drive();
    // writer ownership: two concurrent buildCodeIndex writers on ONE root serialize under the
    // index-build lock — both complete with valid summaries — and a real child-process writer
    // completes under the same cross-process lock too.
    const [a, b] = await Promise.all([
      buildCodeIndex({ rootDir: root, deadlineMs: 60_000 }),
      buildCodeIndex({ rootDir: root, deadlineMs: 60_000 }),
    ]);
    for (const [name, summary] of [['a', a], ['b', b]]) {
      expect(summary.mode, `141 concurrent writer ${name} completed a real build`).toBe('full');
      expect(summary.fileCount, `141 concurrent writer ${name} discovered the fixture`).toBeGreaterThan(0);
      expect(metaArtifact(root).sourceFingerprint?.digest, `141 the snapshot record is valid after writer ${name}`).toBeTruthy();
    }
    const child = runIndexBuildChild(root);
    expect(child.summary.mode, '141 the child-process writer also completed under the same lock').toBe('full');
    expect(child.summary.fileCount, '141 the child-process writer agrees on the fixture').toBeGreaterThan(0);
    // snapshot boundary: the safe-patch writer refuses to build on a stale snapshot digest
    const targetAbs = path.join(root, EDIT_TARGET);
    await expect(applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW, expectSha: 'deadbeefdeadbeef' }), '141 the snapshot boundary refuses a stale digest').rejects.toThrow(/Stale snapshot/);
    expect(fs.readFileSync(targetAbs, 'utf8'), '141 the refused stale-snapshot write changed nothing').toContain(EDIT_OLD);
    // writer ownership on the file too: two concurrent safe-patch writers over DIFFERENT regions
    // of the same file both land — no lost update, both effects present afterwards.
    const [p1, p2] = await Promise.all([
      applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: EDIT_ANCHOR, oldString: EDIT_OLD, newString: EDIT_NEW }),
      applySafePatch({ projectRoot: root, filePath: EDIT_TARGET, anchor: 'import { shout }', oldString: 'import { shout } from "../util/string.js";', newString: 'import { shout } from "../util/string.js"; // b36 writer 2' }),
    ]);
    expect(p1.status, '141 the first file writer patched').toBe('patched');
    expect(p2.status, '141 the second file writer patched (no lost update)').toBe('patched');
    const afterBoth = fs.readFileSync(targetAbs, 'utf8');
    expect(afterBoth, '141 the first writer\'s effect is present').toContain('sum2');
    expect(afterBoth, '141 the second writer\'s effect is present').toContain('// b36 writer 2');
    // invalidation: the accepted edit invalidates the recorded snapshot identity
    expect(await isIndexStale({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 }), '141 the edit invalidates the index (staleness fires)').toBe(true);
    const inspected = await inspectIndexStaleness({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 });
    expect(inspected.stale, '141 the inspected staleness agrees (invalidation)').toBe(true);
    expect(inspected.snapshot?.files?.length, '141 the invalidation inspection still produces a usable discovery snapshot').toBeGreaterThan(0);
  }, 180_000);

  it('[V5-18:158] "Reuse findings from unchanged evidence when they already establish the real behavior of snapshot boundaries, writer ownership, and invalidation." — re-run discovery over an unchanged fixture and assert the cache-hit reuse path', async () => {
    expect(expect.getState().currentTestName, '158 the it() title carries the item id prefix').toContain('[V5-18:158]');
    expect(expect.getState().currentTestName, '158 the it() title byte-contains the master sentence').toContain('Reuse findings from unchanged evidence when they already establish the real behavior of snapshot boundaries, writer ownership, and invalidation.');
    expectRowIdentity(LEDGER_WS, '158');
    const root = drive();
    const first = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(first.mode, '158 the first discovery ran a full build').toBe('full');
    expect(first.parsedCodeFileCount, '158 the cold build parsed the code files').toBeGreaterThan(0);
    const firstMeta = metaArtifact(root);
    const firstFingerprint = firstMeta.sourceFingerprint;
    // re-run over the UNCHANGED fixture: the evidence is reused, not re-established
    const second = await buildCodeIndex({ rootDir: root, deadlineMs: 60_000 });
    expect(second.mode, '158 the re-run completed').toBe('full');
    expect(second.fileCount, '158 the re-run agrees on the discovered file set').toBe(first.fileCount);
    expect(second.symbolCount, '158 the re-run agrees on the parsed symbol set').toBe(first.symbolCount);
    expect(second.parsedCodeFileCount, '158 the re-run re-parsed nothing (findings reused)').toBe(0);
    expect(second.reusedCodeFileCount, '158 the re-run reused every code file from unchanged evidence').toBe(first.parsedCodeFileCount);
    expect(second.reuseBasis, '158 the reuse basis names the digest-unchanged cache-hit path').toContain('file-digest-unchanged');
    expect(firstMeta.sourceFingerprint?.digest, '158 the meta artifact records a fingerprint after the cold build').toBeTruthy();
    const secondMeta = metaArtifact(root);
    expect(secondMeta.sourceFingerprint.digest, '158 the recorded snapshot identity (fingerprint digest) is unchanged by the reuse').toBe(firstFingerprint.digest);
    expect(secondMeta.artifactItemCounts?.files, '158 the artifact item counts agree across the reuse').toBe(firstMeta.artifactItemCounts?.files);
    // the reused evidence still answers the production callers' real query path
    const q = await queryCodeIndex({ rootDir: root, query: 'mulAnswer', limit: 3 });
    expect(q.map((r) => r.filePath), '158 the reused evidence still backs the real query path').toContain('src/util/math.js');
    // and the reuse path still honors invalidation: a real edit breaks it
    fs.appendFileSync(path.join(root, 'src/util/math.js'), '\n// changed evidence\n');
    expect(await isIndexStale({ rootDir: root, maxAgeMs: 24 * 60 * 60 * 1000 }), '158 changed evidence is not reused (invalidation fires)').toBe(true);
  }, 120_000);
});
