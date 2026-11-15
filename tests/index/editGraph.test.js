import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import {
  buildEditGraph, findTwinGroups, loadEditGraph, neighboursOf, rankTestsForSource, writeEditGraph,
} from '../../template_project/.claude/ukit/index/edit-graph.mjs';
import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { resolveImpactContext } from '../../src/index/impactContext.js';

const BODY = 'x'.repeat(300);
let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-edit-graph-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

async function put(rel, content) {
  await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
  await fs.writeFile(path.join(dir, rel), content);
}
const rec = (p, size = 300) => ({ path: p, size });

describe('findTwinGroups', () => {
  const e = (p, hash = 'h', size = 300) => ({ path: p, size, hash });
  test('groups identical files, sorted', () => {
    expect(findTwinGroups([e('b/a.js'), e('a/a.js')])).toEqual([['a/a.js', 'b/a.js']]);
  });
  test('filters small, oversized groups, fixtures, archive', () => {
    expect(findTwinGroups([e('a.js', 'h', 100), e('b.js', 'h', 100)])).toEqual([]);
    expect(findTwinGroups(['a', 'b', 'c', 'd', 'e'].map((n) => e(`${n}.js`)))).toEqual([]);
    expect(findTwinGroups([e('x/fixtures/a.js'), e('y/__fixtures__/a.js')])).toEqual([]);
    expect(findTwinGroups([e('docs/archive/a.md'), e('b/a.md')])).toEqual([]);
  });
  test('non-code needs two top-level dirs', () => {
    expect(findTwinGroups([e('a/x.md'), e('a/y.md')])).toEqual([]);
    expect(findTwinGroups([e('a/x.md'), e('b/x.md')])).toHaveLength(1);
  });
});

describe('rankTestsForSource', () => {
  test('orders stem, importing, mention desc, path asc', () => {
    const out = rankTestsForSource({
      source: 'src/widget.js',
      stemMatches: ['tests/widget.test.js'],
      importingTests: ['tests/imp.test.js'],
      mentionCounts: { 'tests/b.test.js': 2, 'tests/a.test.js': 2, 'tests/c.test.js': 5, 'tests/imp.test.js': 9 },
    });
    expect(out).toEqual(['tests/widget.test.js', 'tests/imp.test.js', 'tests/c.test.js', 'tests/a.test.js', 'tests/b.test.js']);
  });
  test('ignores mention evidence for generic or short basenames', () => {
    for (const source of ['src/index.js', 'src/utils.js', 'src/ab.js']) {
      expect(rankTestsForSource({ source, mentionCounts: { 't.js': 3 }, importingTests: ['i.js'] })).toEqual(['i.js']);
    }
  });
});

describe('buildEditGraph', () => {
  test('twins, declared validation, ignore list, caps, determinism', async () => {
    await put('a/one.js', BODY);
    await put('b/one.js', BODY);
    await put('c/lone.js', `${BODY}y`);
    await put('d/decl.js', `${BODY}z`);
    await put('.ukit/storage/config.json', JSON.stringify({
      memory: { editHints: { mirrors: [{ source: 'c/lone.js', mirror: 'd/decl.js' }, { source: '../x', mirror: 'a/one.js' }, { source: '/abs', mirror: 'a/one.js' }, { source: 3, mirror: 'a/one.js' }], ignoreMirrors: [] } },
    }));
    const files = [rec('a/one.js'), rec('b/one.js'), rec('c/lone.js', 301), rec('d/decl.js', 301)];
    const args = { rootDir: dir, files, indexDigest: 'd1' };
    const g1 = await buildEditGraph(args);
    const g2 = await buildEditGraph(args);
    expect(g1.files).toEqual(g2.files);
    expect(neighboursOf(g1, './a\\one.js').mirrors).toEqual([{ path: 'b/one.js', kind: 'twin' }]);
    expect(neighboursOf(g1, 'c/lone.js').mirrors).toEqual([{ path: 'd/decl.js', kind: 'declared' }]);
    expect(Object.keys(g1.files)).toHaveLength(4);
    expect(neighboursOf(g1, 'nope.js')).toEqual({ mirrors: [], tests: [], importers: [], imports: [] });

    await put('.ukit/storage/config.json', JSON.stringify({ memory: { editHints: { ignoreMirrors: ['b/one.js'] } } }));
    const g3 = await buildEditGraph(args);
    expect(neighboursOf(g3, 'a/one.js').mirrors).toEqual([]);
  });

  test('declared pairs from caller; missing files dropped', async () => {
    const g = await buildEditGraph({
      rootDir: dir, files: [rec('s.js'), rec('m.js')],
      declaredMirrors: [{ source: 's.js', mirror: 'm.js' }, { source: 's.js', mirror: 'gone.js' }],
    });
    expect(neighboursOf(g, 's.js').mirrors).toEqual([{ path: 'm.js', kind: 'declared' }]);
  });

  test('sticky: twin that drifted is carried as drifted, dropped when a file is gone', async () => {
    await put('a/one.js', BODY);
    await put('b/one.js', BODY);
    const files = [rec('a/one.js'), rec('b/one.js')];
    const first = await buildEditGraph({ rootDir: dir, files });
    await put('b/one.js', `${BODY}!`);
    const second = await buildEditGraph({ rootDir: dir, files: [rec('a/one.js'), rec('b/one.js', 301)], previousGraph: first });
    expect(neighboursOf(second, 'a/one.js').mirrors).toEqual([{ path: 'b/one.js', kind: 'drifted' }]);
    const third = await buildEditGraph({ rootDir: dir, files: [rec('a/one.js')], previousGraph: second });
    expect(third.files).toEqual({});
  });

  test('caps every list at 5 and merges tests/imports', async () => {
    const importers = Array.from({ length: 8 }, (_, i) => `src/u${i}.js`);
    const tests = Array.from({ length: 8 }, (_, i) => `tests/t${i}.test.js`);
    for (const t of tests) await put(t, 'import "../src/engine.js"; // engine\n');
    const g = await buildEditGraph({
      rootDir: dir,
      files: [rec('src/engine.js'), ...importers.map((p) => rec(p)), ...tests.map((p) => rec(p))],
      imports: importers.map((from) => ({ from, to: 'src/engine.js' })),
    });
    const n = neighboursOf(g, 'src/engine.js');
    expect(n.importers).toHaveLength(5);
    expect(n.tests).toHaveLength(5);
    expect(neighboursOf(g, 'src/u0.js').imports).toEqual(['src/engine.js']);
  });

  test('tests ranked by whole-token mention count; generic stems get none', async () => {
    await put('tests/a.test.js', 'widgetpanel widgetpanel\n');
    await put('tests/b.test.js', 'widgetpanel\n');
    await put('tests/c.test.js', 'notwidgetpanelx\n');
    await put('tests/main.test.js', 'utils main\n');
    const files = ['src/widgetpanel.js', 'src/utils.js', 'tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/main.test.js'].map((p) => rec(p));
    const g = await buildEditGraph({ rootDir: dir, files });
    expect(neighboursOf(g, 'src/widgetpanel.js').tests).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    expect(neighboursOf(g, 'src/utils.js').tests).toEqual([]);
  });
});

describe('load/write edit graph', () => {
  const art = () => path.join(dir, '.cache', 'index', 'edit-graph.json');
  test('round trips', async () => {
    const g = { schemaVersion: 1, generatedAt: 'x', indexDigest: 'd', files: { 'a.js': { m: [], t: ['t.js'], i: [], d: [] } } };
    await writeEditGraph(dir, g);
    expect(await loadEditGraph(dir)).toEqual(g);
  });
  test('degrades to null', async () => {
    expect(await loadEditGraph(dir)).toBeNull();
    await fs.mkdir(path.dirname(art()), { recursive: true });
    await fs.writeFile(art(), '{nope');
    expect(await loadEditGraph(dir)).toBeNull();
    await fs.writeFile(art(), JSON.stringify({ schemaVersion: 2, files: {} }));
    expect(await loadEditGraph(dir)).toBeNull();
    await fs.writeFile(art(), JSON.stringify({ schemaVersion: 1, files: {}, pad: 'x'.repeat(2 * 1024 * 1024) }));
    expect(await loadEditGraph(dir)).toBeNull();
    await fs.writeFile(art(), JSON.stringify({ schemaVersion: 1, files: {} }));
    const ac = new AbortController();
    ac.abort();
    expect(await loadEditGraph(dir, { signal: ac.signal })).toBeNull();
  });
});

describe('index integration', () => {
  test('build writes graph; reuse path rebuilds when digest differs or file missing; impact unions mirrors', async () => {
    await put('src/a.js', `export const a = 1;\n// ${BODY}\n`);
    await put('copy/a.js', `export const a = 1;\n// ${BODY}\n`);
    await put('src/b.js', "import { a } from './a.js';\nexport const b = a;\n");
    await buildCodeIndex({ rootDir: dir });
    const file = path.join(dir, '.cache', 'index', 'edit-graph.json');
    const meta = JSON.parse(await fs.readFile(path.join(dir, '.cache', 'index', 'meta.json'), 'utf8'));
    const g = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(g.indexDigest).toBe(meta.sourceFingerprint.digest);
    expect(neighboursOf(g, 'src/a.js').mirrors).toEqual([{ path: 'copy/a.js', kind: 'twin' }]);
    expect(neighboursOf(g, 'src/a.js').importers).toEqual(['src/b.js']);

    const impact = await resolveImpactContext({ rootDir: dir, changedFiles: ['src/a.js'] });
    expect(impact.mirrorCounterparts.map((m) => m.filePath)).toContain('copy/a.js');

    await fs.rm(file);
    await buildCodeIndex({ rootDir: dir });
    expect((await loadEditGraph(dir)).indexDigest).toBe(meta.sourceFingerprint.digest);

    await writeEditGraph(dir, { ...g, indexDigest: 'stale', files: {} });
    await buildCodeIndex({ rootDir: dir });
    expect((await loadEditGraph(dir)).indexDigest).toBe(meta.sourceFingerprint.digest);
    expect(Object.keys((await loadEditGraph(dir)).files).length).toBeGreaterThan(0);
  });

  test('t lists only real test files, never fixtures or non-test paths', async () => {
    const g = await buildEditGraph({
      rootDir: dir,
      files: [rec('src/a.js'), rec('tests/a.test.js'), rec('tests/fixtures/x/repo/src/text.js'), rec('src/helper.js')],
      testsMap: [{ sourceFile: 'src/a.js', tests: ['tests/fixtures/x/repo/src/text.js', 'src/helper.js', 'tests/a.test.js'] }],
    });
    expect(neighboursOf(g, 'src/a.js').tests).toEqual(['tests/a.test.js']);
  });

  test('index-core still imports and builds an index when edit-graph.mjs is missing', async () => {
    const root = path.join(dir, '.claude', 'ukit');
    const tpl = path.resolve(import.meta.dirname, '..', '..', 'template_project', '.claude', 'ukit');
    await fs.mkdir(path.join(root, 'index', 'lib'), { recursive: true });
    await fs.cp(path.join(tpl, 'runtime'), path.join(root, 'runtime'), { recursive: true });
    await fs.copyFile(path.join(tpl, 'index', 'lib', 'index-core.mjs'), path.join(root, 'index', 'lib', 'index-core.mjs'));
    const proj = path.join(dir, 'proj');
    await fs.mkdir(path.join(proj, 'src'), { recursive: true });
    await fs.writeFile(path.join(proj, 'src', 'a.js'), 'export const a = 1;\n');
    const core = await import(path.join(root, 'index', 'lib', 'index-core.mjs'));
    await core.buildCodeIndex({ rootDir: proj });
    expect((await fs.stat(path.join(proj, '.cache', 'index', 'files.json'))).size).toBeGreaterThan(0);
    await expect(fs.stat(path.join(proj, '.cache', 'index', 'edit-graph.json'))).rejects.toThrow();
  });

  test('artifact on this repo stays under 400 KB', async () => {
    const root = path.resolve(import.meta.dirname, '..', '..');
    const { default: fsSync } = await import('node:fs');
    const target = path.join(root, '.cache', 'index', 'edit-graph.json');
    if (!fsSync.existsSync(target)) return;
    expect((await fs.stat(target)).size).toBeLessThan(400 * 1024);
  });
});
