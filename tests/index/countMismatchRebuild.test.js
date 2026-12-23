import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCodeIndex } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
async function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-counts-')); roots.push(root);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  put('src/rules.js', 'export function checkRule(v) { return v > 1; }\n');
  put('src/a.js', "import { checkRule } from './rules.js';\nexport const a = checkRule(1);\n");
  put('src/b.js', 'export const b = 1;\n');
  await buildCodeIndex({ rootDir: root });
  const file = (name) => path.join(root, '.cache/index', name);
  const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'));
  return { root, put, read, save: (name, value) => fs.writeFileSync(file(name), JSON.stringify(value)) };
}

describe('a full rebuild does not keep rows whose count differs from the published one', () => {
  it.each(['symbols.json', 'imports.json', 'calls.json'])('%s: added and dropped rows of unchanged files are replaced from the sources', async (name) => {
    const s = await project(); const good = s.read(name).items; expect(good.length).toBeGreaterThan(0);
    for (const items of [[...good, { ...good[0], extra: true }], good.slice(1)]) {
      s.save(name, { ...s.read(name), items }); s.put('src/b.js', `export const b = ${items.length + 10};\n`);
      const built = await buildCodeIndex({ rootDir: s.root });
      expect(built.reusedCodeFileCount).toBe(0); expect(s.read(name).items).toHaveLength(good.length); expect(s.read(name).items).toEqual(expect.arrayContaining(good));
    }
  });

  it('matching counts, and an index that recorded none, still reuse the unchanged files', async () => {
    const s = await project(); s.put('src/b.js', 'export const b = 2;\n');
    expect((await buildCodeIndex({ rootDir: s.root })).reusedCodeFileCount).toBe(2);
    const { artifactItemCounts, ...older } = s.read('meta.json'); expect(artifactItemCounts['imports.json']).toBe(1); s.save('meta.json', older); s.put('src/b.js', 'export const b = 3;\n');
    expect((await buildCodeIndex({ rootDir: s.root })).reusedCodeFileCount).toBe(2);
  });
});
