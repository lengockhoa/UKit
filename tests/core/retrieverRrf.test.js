import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { retrieve } from '../../src/core/codeintel/retriever.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-retriever-rrf-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeIndexArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

const fileItem = (filePath) => ({ filePath, ext: path.extname(filePath), mtimeMs: 1, size: 10 });

/**
 * Fixture where:
 *   - 'zz/leaf'   → exact lane rank 1 (basename === queryBase 'leaf'),
 *                   bm25 rank ~32 (single shared token 'leaf').
 *   - 'grp/sub/deep.js' → bm25 rank 1 (two shared tokens 'grp'+'sub'),
 *                   symbol lane rank 3 (when symbol fixture enabled).
 *   - fillers 'dNN/grp/sub/f.js' → bm25 mid ranks (two shared tokens, longer docs).
 *   - 's/one.js', 's/two.js' → symbol lane ranks 1-2 only.
 */
async function seedRankedFixture(rootDir, { withSymbols = true, fillerCount = 30 } = {}) {
  const files = [
    'zz/leaf',
    'grp/sub/deep.js',
    's/one.js',
    's/two.js',
  ];
  for (let i = 0; i < fillerCount; i += 1) {
    files.push(`d${i}/grp/sub/f.js`);
  }
  await writeIndexArtifact(rootDir, 'files.json', { items: files.map(fileItem) });
  const symbols = withSymbols
    ? [
        { name: 'grp/sub/leaf', filePath: 's/one.js', kind: 'function', line: 1 },
        { name: 'grp/sub/leaf', filePath: 's/two.js', kind: 'function', line: 1 },
        { name: 'grp/sub/leaf', filePath: 'grp/sub/deep.js', kind: 'function', line: 1 },
      ]
    : [];
  await writeIndexArtifact(rootDir, 'symbols.json', { items: symbols });
}

describe('retrieve — RRF hybrid merge', () => {
  it('rrf: file bm25#1 + symbol#3 outranks file exact#1-only-ish per Σ w/(60+rank)', async () => {
    await seedRankedFixture(tmpDir);

    const result = await retrieve(tmpDir, 'grp/sub/leaf');
    const order = result.anchors.map((a) => a.path);

    const idxA = order.indexOf('grp/sub/deep.js');
    const idxB = order.indexOf('zz/leaf');
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThanOrEqual(0);
    // A: 0.8/61 + 1.2/63 ≈ 0.0322  >  B: 1.0/61 + 0.8/~92 ≈ 0.025
    expect(idxA).toBeLessThan(idxB);
  });

  it('weights: boosting weights.bm25 10x flips merged order vs default', async () => {
    await seedRankedFixture(tmpDir, { withSymbols: false });

    const base = await retrieve(tmpDir, 'grp/sub/leaf');
    const baseOrder = base.anchors.map((a) => a.path);
    // default: exact#1 wins → 'zz/leaf' ahead of 'grp/sub/deep.js' (bm25-only)
    expect(baseOrder.indexOf('zz/leaf')).toBeLessThan(baseOrder.indexOf('grp/sub/deep.js'));

    const boosted = await retrieve(tmpDir, 'grp/sub/leaf', { weights: { bm25: 8 } });
    const boostedOrder = boosted.anchors.map((a) => a.path);
    expect(boostedOrder.indexOf('grp/sub/deep.js')).toBeLessThan(boostedOrder.indexOf('zz/leaf'));
  });

  it('missing symbols.json → symbol lane skipped, noted in omitted, merge still works', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [fileItem('docs/needle.md'), fileItem('src/other.js')],
    });

    const result = await retrieve(tmpDir, 'needle.md');
    expect(result.anchors.some((a) => a.path === 'docs/needle.md')).toBe(true);
    expect(result.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ what: 'symbol-lane' })]),
    );
  });

  it('single effective lane: merged order equals concat order (identity)', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [fileItem('x/solo.js'), fileItem('y/solo.js'), fileItem('zzz.txt')],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const rrf = await retrieve(tmpDir, 'solo.js');
    const concat = await retrieve(tmpDir, 'solo.js', { merge: 'concat' });
    expect(rrf.anchors.map((a) => a.path)).toEqual(['x/solo.js', 'y/solo.js']);
    expect(rrf.anchors.map((a) => a.path)).toEqual(concat.anchors.map((a) => a.path));
  });

  it("merge:'concat' reproduces C26 ordering (exact → symbol → bm25, dedup)", async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [fileItem('p/alpha.js'), fileItem('q/alpha.js'), fileItem('s/sym.js')],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [
        { name: 'alpha.js', filePath: 's/sym.js', kind: 'function', line: 2 },
        // duplicate name doubles the 'alpha' term in s/sym.js's bm25 doc,
        // lifting it to bm25#1 so RRF (symbol#1 + bm25#1) beats concat order.
        { name: 'alpha.js', filePath: 's/sym.js', kind: 'function', line: 7 },
      ],
    });

    const concat = await retrieve(tmpDir, 'alpha.js', { merge: 'concat' });
    expect(concat.anchors.map((a) => a.path)).toEqual([
      'p/alpha.js',
      'q/alpha.js',
      's/sym.js',
    ]);

    const rrf = await retrieve(tmpDir, 'alpha.js');
    expect(rrf.anchors.map((a) => a.path)).not.toEqual(concat.anchors.map((a) => a.path));
  });

  it('tie-break: equal RRF scores → filePath.localeCompare order', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [fileItem('m/tgt.js'), fileItem('z/sym.js')],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ name: 'tgt.js', filePath: 'z/sym.js', kind: 'function', line: 1 }],
    });

    const result = await retrieve(tmpDir, 'tgt.js', {
      weights: { exact: 1, symbol: 1, bm25: 0, semantic: 0 },
    });
    // 'm/tgt.js' exact#1 = 1/61; 'z/sym.js' symbol#1 = 1/61 → tie → localeCompare
    expect(result.anchors.map((a) => a.path).slice(0, 2)).toEqual(['m/tgt.js', 'z/sym.js']);
  });

  it('vector lane: trigram hits join the RRF merge; weights.vector:0 removes them', async () => {
    // 'task' shares no whole token with 'x/tasky.js' (token 'tasky'), so bm25
    // misses it — but word-boundary trigrams ('tas','ask') make it a vector hit.
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [fileItem('x/tasky.js'), fileItem('y/other.js')],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const withVector = await retrieve(tmpDir, 'task');
    expect(withVector.anchors.some((a) => a.path === 'x/tasky.js')).toBe(true);

    const without = await retrieve(tmpDir, 'task', { weights: { vector: 0 } });
    expect(without.anchors.some((a) => a.path === 'x/tasky.js')).toBe(false);
    expect(withVector.anchors.map((a) => a.path)).not.toEqual(without.anchors.map((a) => a.path));
  });

  it("merge:'concat' keeps exact → symbol → bm25 ordering for pre-vector lanes", async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [fileItem('p/alpha.js'), fileItem('q/alpha.js'), fileItem('s/sym.js')],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ name: 'alpha.js', filePath: 's/sym.js', kind: 'function', line: 2 }],
    });

    const concat = await retrieve(tmpDir, 'alpha.js', { merge: 'concat' });
    // exact lane paths come first, then symbol-only hits — vector hits, if any,
    // slot between bm25 and semantic without disturbing the earlier lanes.
    const order = concat.anchors.map((a) => a.path);
    expect(order.slice(0, 2)).toEqual(['p/alpha.js', 'q/alpha.js']);
    expect(order.indexOf('s/sym.js')).toBeGreaterThanOrEqual(2);
  });
});
