// @test-size small
// A JS monorepo with two packages/<x>/src/format.js: the test that imports packages/b/src/format.js is b's test only.
// Neither the tests map (resolve-context "test linked", UVE tests-map) nor the edit graph names it for package a.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCodeIndex, clearIndexArtifactCache } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { buildEditGraph } from '../../template_project/.claude/ukit/index/edit-graph.mjs';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh5317-ns-')));
  roots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}

const MONO = {
  'package.json': '{"name":"mono","private":true,"workspaces":["packages/*"]}\n',
  'packages/a/src/format.js': 'export const fmt = (x) => String(x);\n',
  'packages/b/src/format.js': 'export const fmt = (x) => x.toFixed(2);\n',
  'packages/b/test/format.test.js': "import { fmt } from '../src/format.js';\nimport { test, expect } from 'vitest';\ntest('b', () => expect(fmt(1)).toBe('1.00'));\n",
};

describe('same-named sources in two packages', () => {
  it('the tests map links the test to the file it imports only', async () => {
    const root = project(MONO);
    clearIndexArtifactCache();
    await buildCodeIndex({ rootDir: root });
    const map = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(root, '.cache/index/tests-map.json'), 'utf8')).items.map((x) => [x.sourceFile, x.tests]));
    expect(map['packages/a/src/format.js']).toEqual([]);
    expect(map['packages/b/src/format.js']).toEqual(['packages/b/test/format.test.js']);
  });

  it('a test without imports still links by name', async () => {
    const root = project({ 'src/format.js': 'export const fmt = 1;\n', 'test/format.test.js': "test('x', () => {});\n" });
    clearIndexArtifactCache();
    await buildCodeIndex({ rootDir: root });
    const map = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(root, '.cache/index/tests-map.json'), 'utf8')).items.map((x) => [x.sourceFile, x.tests]));
    expect(map['src/format.js']).toEqual(['test/format.test.js']);
  });

  it('the edit graph does not name it as a test of package a', async () => {
    const root = project(MONO);
    const files = Object.keys(MONO).map((p) => ({ path: p, size: MONO[p].length }));
    const imports = [{ from: 'packages/b/test/format.test.js', to: 'packages/b/src/format.js' }];
    const graph = await buildEditGraph({ rootDir: root, files, imports });
    expect(graph.files['packages/a/src/format.js']?.t ?? []).toEqual([]);
    expect(graph.files['packages/b/src/format.js'].t).toEqual(['packages/b/test/format.test.js']);
  });
});
