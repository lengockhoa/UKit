// @test-size light
// b48 lane 4: the index names, for each source file, the tests that belong to it (V5-13:162). The correction that followed the profile
// touched exactly this map, and no existing case failed when every source was compared with one and the same test. Cases: 2.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCodeIndex } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';

let root; const put = (f) => { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'export const x = 1;\n'); };
const map = () => Object.fromEntries(JSON.parse(fs.readFileSync(path.join(root, '.cache/index/tests-map.json'), 'utf8')).items.map((i) => [i.sourceFile, i.tests]));
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-map-')); for (const f of ['src/price.js', 'src/cart/index.js', 'src/user-card.js', 'src/lone.js', 'src/cart/index.test.js', 'tests/aaa.test.js', 'tests/cart.test.js', 'tests/price.test.js', 'tests/pricelist.test.js', 'tests/user-card.spec.js']) put(f); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const EXPECTED = { 'src/price.js': ['tests/price.test.js', 'tests/pricelist.test.js'], 'src/cart/index.js': ['tests/cart.test.js', 'src/cart/index.test.js'], 'src/user-card.js': ['tests/user-card.spec.js'], 'src/lone.js': [] };

describe('b48 l4: tests that belong to a source file', () => {
  it('V5-13:162 each source file gets its own tests, the closest name first, and none when there is none', async () => { await buildCodeIndex({ rootDir: root }); expect(map()).toEqual(EXPECTED); });

  it('V5-13:162 a test that is added later appears for its own source only', async () => {
    await buildCodeIndex({ rootDir: root }); put('tests/lone.test.js'); await buildCodeIndex({ rootDir: root, changedFiles: ['tests/lone.test.js'] }); expect(map()).toEqual({ ...EXPECTED, 'src/lone.js': ['tests/lone.test.js'] });
  });
});
