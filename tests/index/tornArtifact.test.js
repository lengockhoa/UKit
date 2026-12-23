// @test-size small
// An index file cut short on disk must not turn into a silent "no matches": the next freshness check rebuilds it.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { INDEX_ARTIFACTS, buildCodeIndex, ensureIndexFresh, isIndexStale, querySymbolCandidates } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { loadEditGraph } from '../../template_project/.claude/ukit/index/edit-graph.mjs';

let root;
const at = (name) => path.join(root, '.cache/index', name);
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-torn-'));
  await fs.mkdir(path.join(root, 'src'));
  await fs.writeFile(path.join(root, 'src/rules.js'), 'export function checkRule(x) {\n  return x > 1;\n}\n');
  await fs.writeFile(path.join(root, 'src/tool.js'), "import { checkRule } from './rules.js';\nexport const run = () => checkRule(2);\n");
  await buildCodeIndex({ rootDir: root });
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));

describe('an index artifact cut short on disk', () => {
  it.each([...Object.values(INDEX_ARTIFACTS), 'edit-graph.json'])('%s: a half-written or empty file is rebuilt while the sources are unchanged', async (name) => {
    expect(await isIndexStale({ rootDir: root })).toBe(false); // the intact index stays fresh: no needless rebuild
    for (const keep of [0.5, 0]) {
      const text = await fs.readFile(at(name), 'utf8');
      await fs.writeFile(at(name), text.slice(0, Math.floor(text.length * keep)));
      await ensureIndexFresh({ rootDir: root });
      expect(JSON.parse(await fs.readFile(at(name), 'utf8')), `${name} kept ${keep}`).toBeTypeOf('object');
      expect(await isIndexStale({ rootDir: root })).toBe(false);
    }
    expect((await querySymbolCandidates({ rootDir: root, query: 'checkRule' })).map((c) => c.filePath)).toEqual(['src/rules.js']);
    expect((await loadEditGraph(root)).files['src/rules.js'].i).toEqual(['src/tool.js']);
  });
});
