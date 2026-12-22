// @test-size medium
// b28 lane R (V5-18:405/408/415): the update runs from a REAL previous template predecessor — template_project extracted
// from the shipped v5.2.70 tag via `git archive` is the templatesRoot of the first install — then the current template
// update runs over it. Effects are asserted on the affected state (the installed tooling bytes), the discriminator for
// installed-vs-updated entry behavior is the new incrementalFallbackReason output, and the relevant behavior of the
// predecessor CLI is verified to be preserved by the updated CLI. Cases: 3
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import {
  REPO, SOURCE_INDEX_DIR, cleanTmp, field, filesById, hits, idx, indexDir, makeRepo, query, refresh, read, symbol, symbolRows, symbolNames, write,
} from '../b27/_indexFixture.js';
import { treeBytes } from '../b27/_installedProject.js';

const PREV_TAG = 'v5.2.70';
const PREV_VERSION = '5.2.70';
const NEW_VERSION = '5.2.71';
const CHANGED_TEMPLATE_FILES = [
  'lib/index-core.mjs', 'refresh-index.mjs', 'safe-patch.mjs', 'test-batches.mjs',
]; // template files that really differ between the predecessor tag and the current tree (runtime/sol-advisor.mjs too)

const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT'];
let savedEnv; let base; let proj; let prevTemplates; let metaPath;
let prevInstalledBytes; let prevMetaVersion; let prevBehavior; let oldFixture; let frozenFixture; let oldIndexArtifacts;
const cfgFor = (templatesRoot) => ({
  projectRoot: proj,
  templatesRoot,
  // each template is installed with its own manifests: the current ones list files the predecessor never had
  manifestPath: path.join(path.dirname(templatesRoot), 'manifests', 'platform.full.yaml'),
  userManifestPath: path.join(path.dirname(templatesRoot), 'manifests', 'platform.user.yaml'),
  packageRoot: REPO,
  installMetaPath: metaPath,
  backupRoot: path.join(proj, '.claude/ukit/.ukit/backups'),
});
const quietInstall = async (templatesRoot, version) => {
  const { vi } = await import('vitest');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await runInstallPipeline({ packageVersion: version, pathConfig: cfgFor(templatesRoot), dryRun: false, homeDir: path.join(base, 'home') }); } finally { log.mockRestore(); warn.mockRestore(); }
};
const installedOpts = () => ({ indexDir: ctxInstalledIndexDir(), cwd: proj });
const ctxInstalledIndexDir = () => path.join(proj, '.claude', 'ukit', 'index');

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28-r2-')));
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  Object.assign(process.env, { HOME: home, USERPROFILE: home, UKIT_CODEX_PLUGIN: 'off', UKIT_SELF_IMPROVE: '0' });
  delete process.env.UKIT_TEST_FAULT_AT;
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  metaPath = path.join(proj, '.claude/ukit/.ukit/install.json');
  // a REAL previous template: template_project extracted from the shipped predecessor tag
  prevTemplates = path.join(base, 'prev', 'template_project');
  const tar = spawnSync('git', ['archive', PREV_TAG], { cwd: REPO, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  expect(tar.status).toBe(0);
  fs.mkdirSync(path.dirname(prevTemplates), { recursive: true });
  const untar = spawnSync('tar', ['-x', '-C', path.dirname(prevTemplates)], { input: tar.stdout });
  expect(untar.status).toBe(0);
  expect(fs.existsSync(path.join(prevTemplates, '.claude/ukit/index/refresh-index.mjs'))).toBe(true);

  await quietInstall(prevTemplates, PREV_VERSION); // install at the real predecessor template
  prevMetaVersion = JSON.parse(fs.readFileSync(metaPath, 'utf8')).version;
  const installedUkit = path.join(proj, '.claude/ukit');
  prevInstalledBytes = treeBytes(installedUkit);

  // behaviour captures through the PREDECESSOR installed CLI (real processes), kept for the preservation comparison
  const scenario = (extra) => {
    const root = makeRepo(extra);
    const full = refresh(root, [], installedOpts());
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n');
    fs.renameSync(path.join(root, 'src/alpha.js'), path.join(root, 'src/alphaMoved.js'));
    fs.rmSync(path.join(root, 'src/delta.js'));
    const inc = refresh(root, ['--changed', 'src/beta.js,src/alpha.js,src/alphaMoved.js,src/delta.js'], installedOpts());
    return {
      full: { mode: field(full.out, 'mode'), files: field(full.out, 'files'), parsed: field(full.out, 'parsed'), reused: field(full.out, 'reused') },
      inc: { mode: field(inc.out, 'mode'), files: field(inc.out, 'files'), parsed: field(inc.out, 'parsed'), reused: field(inc.out, 'reused'), removed: field(inc.out, 'removed') },
      symbols: symbolNames(root),
      merge: symbolRows(symbol(root, 'mergeSprocket', installedOpts()).out),
      moved: symbolRows(symbol(root, 'parseWidget', installedOpts()).out),
      gizmo: hits(query(root, 'renderGizmo', [], installedOpts()).out)[0],
    };
  };
  prevBehavior = scenario();
  expect(prevBehavior.inc.mode).toBe('incremental'); // the predecessor CLI really produced the baseline behaviour

  // a fixture index built by the PREDECESSOR installed CLI, left behind for the update (one servable, one frozen)
  oldFixture = makeRepo();
  expect(refresh(oldFixture, [], installedOpts()).status).toBe(0);
  frozenFixture = makeRepo();
  expect(refresh(frozenFixture, [], installedOpts()).status).toBe(0);
  oldIndexArtifacts = Object.fromEntries(fs.readdirSync(indexDir(frozenFixture)).filter((n) => n.endsWith('.json')).map((n) => [n, fs.readFileSync(path.join(indexDir(frozenFixture), n))]));

  await quietInstall(path.join(REPO, 'template_project'), NEW_VERSION); // the supported update over the predecessor install
}, 120000);
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  cleanTmp();
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

const installedBytes = () => treeBytes(path.join(proj, '.claude/ukit'));
const currentTemplateBytes = (rel) => fs.readFileSync(path.join(REPO, 'template_project', '.claude/ukit/index', rel));
const scenario = (extra) => {
  const root = makeRepo(extra);
  const full = refresh(root, [], installedOpts());
  write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n');
  fs.renameSync(path.join(root, 'src/alpha.js'), path.join(root, 'src/alphaMoved.js'));
  fs.rmSync(path.join(root, 'src/delta.js'));
  const inc = refresh(root, ['--changed', 'src/beta.js,src/alpha.js,src/alphaMoved.js,src/delta.js'], installedOpts());
  return {
    full: { mode: field(full.out, 'mode'), files: field(full.out, 'files'), parsed: field(full.out, 'parsed'), reused: field(full.out, 'reused') },
    inc: { mode: field(inc.out, 'mode'), files: field(inc.out, 'files'), parsed: field(inc.out, 'parsed'), reused: field(inc.out, 'reused'), removed: field(inc.out, 'removed') },
    symbols: symbolNames(root),
    merge: symbolRows(symbol(root, 'mergeSprocket', installedOpts()).out),
    moved: symbolRows(symbol(root, 'parseWidget', installedOpts()).out),
    gizmo: hits(query(root, 'renderGizmo', [], installedOpts()).out)[0],
  };
};

describe('b28 lane R: supported update from a real previous template predecessor', () => {
  it('[V5-18:405] the update really runs from the shipped predecessor template and its effects land on the affected state: predecessor bytes replaced by current bytes and the predecessor-built index stays servable', () => {
    // the predecessor was real: its installed bytes differ from the current template exactly on the changed template files
    const keyOf = (rel) => path.join('index', rel);
    for (const rel of CHANGED_TEMPLATE_FILES) {
      expect(prevInstalledBytes[keyOf(rel)].equals(fs.readFileSync(path.join(prevTemplates, '.claude/ukit/index', rel)))).toBe(true);
      expect(prevInstalledBytes[keyOf(rel)].equals(currentTemplateBytes(rel))).toBe(false);
    }
    expect(prevMetaVersion).toBe(PREV_VERSION);
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    expect(meta.version).toBe(NEW_VERSION); // the update ran over the predecessor install
    // effects observable on the affected state: the managed tooling now IS the current template
    const after = installedBytes();
    for (const rel of CHANGED_TEMPLATE_FILES) {
      expect(after[keyOf(rel)].equals(currentTemplateBytes(rel))).toBe(true);
      expect(after[keyOf(rel)].equals(prevInstalledBytes[keyOf(rel)])).toBe(false);
    }
    // the fixture index built by the predecessor CLI is still servable by the updated CLI, and mergeable incrementally
    const q = query(oldFixture, 'parseWidget', [], installedOpts());
    expect(q.status).toBe(0);
    expect(hits(q.out)[0]).toBe('src/alpha.js');
    write(oldFixture, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n');
    const inc = refresh(oldFixture, ['--changed', 'src/beta.js'], installedOpts());
    expect([field(inc.out, 'mode'), field(inc.out, 'parsed'), field(inc.out, 'reused')]).toEqual(['incremental', '1', '3']);
  });

  it('[V5-18:408] a discriminating condition fails unless BOTH installed and updated entry behavior are implemented: no predecessor file survives the install, and the updated CLI prints the fallback reason the predecessor could not', () => {
    // installed side: every packaged index-tooling byte is present and current (a stale or partial install fails here)
    const pkg = treeBytes(SOURCE_INDEX_DIR);
    const inst = treeBytes(ctxInstalledIndexDir());
    const missing = Object.keys(pkg).filter((f) => !(f in inst));
    const differing = Object.keys(pkg).filter((f) => f in inst && !pkg[f].equals(inst[f]));
    expect({ missing, differing }).toEqual({ missing: [], differing: [] });
    // updated side: the discriminator is output the predecessor refresh-index.mjs never had — a stale-on-update CLI
    // cannot print it. Drive the real updated CLI through the unsafe-hint path and require the reason line.
    const root = makeRepo();
    expect(refresh(root, [], installedOpts()).status).toBe(0);
    const r = refresh(root, ['--changed', '../outside.js'], installedOpts());
    expect(r.status).toBe(0);
    expect(field(r.out, 'incrementalFallbackReason')).toBe('unsafe-changed-file-hints');
    expect(field(r.out, 'mode')).toBe('full');
    // and the basic updated entry behaviors still work (a partially updated entry would break these)
    const fresh = makeRepo();
    expect([refresh(fresh, [], installedOpts()).status, hits(query(fresh, 'mergeSprocket', [], installedOpts()).out)[0]]).toEqual([0, 'src/gamma.js']);
  });

  it('[V5-18:415] preserved relevant behavior is included in the verification of the installed and the updated entry: the updated CLI reproduces the predecessor CLI behaviour exactly and the predecessor-built artifacts survive untouched', () => {
    // the update did not needlessly touch the predecessor-built fixture artifacts (schema unchanged, tree unchanged)
    const afterBytes = Object.fromEntries(fs.readdirSync(indexDir(frozenFixture)).filter((n) => n.endsWith('.json')).map((n) => [n, fs.readFileSync(path.join(indexDir(frozenFixture), n))]));
    expect(Object.keys(afterBytes)).toEqual(Object.keys(oldIndexArtifacts));
    for (const [n, bytes] of Object.entries(oldIndexArtifacts)) expect(afterBytes[n].equals(bytes)).toBe(true);
    // the same scenarios through the UPDATED entry produce exactly the predecessor CLI's answers
    const updated = scenario();
    expect(updated.full).toEqual(prevBehavior.full);
    expect(updated.inc).toEqual(prevBehavior.inc);
    expect(updated.symbols).toEqual(prevBehavior.symbols);
    expect(updated.merge).toEqual(prevBehavior.merge);
    expect(updated.moved).toEqual(prevBehavior.moved);
    expect(updated.gizmo).toBe(prevBehavior.gizmo);
    expect(updated.inc).toMatchObject({ mode: 'incremental', removed: '2' }); // rename+delete both land, exactly as before
    expect(updated.merge).toEqual([{ name: 'mergeSprocket', file: 'src/gamma.js', line: 3 }]);
  });
});
