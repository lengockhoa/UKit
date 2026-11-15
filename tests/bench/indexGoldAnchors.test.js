import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { resolveCorpus } from '../../scripts/bench/index-gold.mjs';

let root;
const write = (rel, text) => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
};
const gold = (q) => ({ queries: [{ id: 'x', category: 'exported-symbol', query: 'foo', expect: ['src/a.js'], ...q }] });

beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-gold-anchor-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('gold corpus anchor resolution', () => {
  const body = 'line1\nexport function foo() {\n  return 1;\n}\n';

  it('keeps the range when the anchor is where the hint says', () => {
    write('src/a.js', body);
    const { queries, defects } = resolveCorpus(gold({ range: [2, 4], anchor: 'export function foo' }), root);
    expect(defects).toEqual([]);
    expect(queries[0].range).toEqual([2, 4]);
  });

  it('follows the anchor when lines are inserted above it (range length kept)', () => {
    write('src/a.js', `import x from 'y';\nimport z from 'w';\n${body}`);
    const { queries, defects } = resolveCorpus(gold({ range: [2, 4], anchor: 'export function foo' }), root);
    expect(defects).toEqual([]);
    expect(queries[0].range).toEqual([4, 6]);
  });

  it('shifts siteLine together with range', () => {
    write('src/a.js', `// new\n${body.replace('return 1;', 'throw new Error("boom");')}`);
    const { queries, defects } = resolveCorpus(gold({ range: [2, 4], siteLine: 3, anchor: 'throw new Error("boom")' }), root);
    expect(defects).toEqual([]);
    expect(queries[0].siteLine).toBe(4);
    expect(queries[0].range).toEqual([2 + 1, 4 + 1].map((n) => n)); // delta = 4 - 3 = 1
  });

  it('reports a defect when the anchor is deleted', () => {
    write('src/a.js', 'line1\nexport function bar() {}\n');
    const { defects } = resolveCorpus(gold({ range: [2, 4], anchor: 'export function foo' }), root);
    expect(defects).toEqual([expect.objectContaining({ id: 'x', defect: 'anchor-not-found' })]);
  });

  it('reports an ambiguous anchor unless an occurrence index disambiguates', () => {
    write('src/a.js', 'async _load() {}\nclass B {\n  async _load() {}\n}\n');
    const ambiguous = resolveCorpus(gold({ range: [1, 1], anchor: 'async _load()' }), root);
    expect(ambiguous.defects).toEqual([expect.objectContaining({ defect: 'anchor-ambiguous', lines: [1, 3] })]);
    const picked = resolveCorpus(gold({ range: [1, 1], anchor: 'async _load()', occurrence: 1 }), root);
    expect(picked.defects).toEqual([]);
    expect(picked.queries[0].range).toEqual([3, 3]);
    const outOfRange = resolveCorpus(gold({ range: [1, 1], anchor: 'async _load()', occurrence: 5 }), root);
    expect(outOfRange.defects).toEqual([expect.objectContaining({ defect: 'anchor-occurrence-out-of-range' })]);
  });

  it('reports a missing expected file', () => {
    const { defects } = resolveCorpus(gold({ anchor: 'x' }), root);
    expect(defects).toEqual([expect.objectContaining({ defect: 'missing-file' })]);
  });
});
