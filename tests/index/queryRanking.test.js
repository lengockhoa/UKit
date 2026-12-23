import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex, } from '../../src/index/buildIndex.js';
import { queryCodeIndex as srcQuery, clearIndexArtifactCache as srcClear } from '../../src/index/queryIndex.js';
import {
  queryCodeIndex as runtimeQuery,
  clearIndexArtifactCache as runtimeClear,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

let tmpDir;
let home;
let realHome;

async function write(rel, text) {
  const abs = path.join(tmpDir, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, text);
}

beforeAll(async () => {
  realHome = process.env.HOME;
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rank-home-'));
  process.env.HOME = home;
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rank-'));
  await write('package.json', '{"name":"rank-fixture","type":"module"}\n');

  // Big file: many weak token hits, no exact symbol.
  const weak = Array.from({ length: 40 }, (_, i) => `export function buildInvoiceHelper${i}() { return ${i}; }`).join('\n');
  await write('src/big/helpers.js', `${weak}\n`);
  // Small file: the exact symbol.
  await write('src/small/totals.js', 'export function computeInvoiceTotal(lines) { return lines.length; }\n');

  // Path-suffix targets.
  await write('src/alpha/widget.js', 'export function renderThing() { return 1; }\n');
  await write('src/beta/widgetHelper.js', 'export function widgetThing() { return 2; }\n');

  // Short-token substring: "category" contains "go".
  await write('src/misc/category.js', 'export function category() { return 3; }\n');

  // Names whose one-character parts are not search tokens.
  for (let i = 0; i < 12; i += 1) await write(`src/gen/part${i}.js`, Array.from({ length: 4 }, (_, k) => `export function fn_${i}_${k}() { return ${k}; }`).join('\n') + '\n');

  // Mirror pair with identical content.
  const body = 'export function mirroredUniqueSymbol() { return 4; }\n';
  await write('template_project/lib/mirrored.mjs', body);
  await write('src/lib/mirrored.mjs', body);

  await buildCodeIndex({ rootDir: tmpDir });
});

afterAll(async () => {
  process.env.HOME = realHome;
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

describe.each([
  ['src/index/queryIndex.js', (q) => srcQuery({ rootDir: tmpDir, query: q, limit: 10 }), () => srcClear(tmpDir)],
  ['template index-core.mjs', (q) => runtimeQuery({ rootDir: tmpDir, query: q, limit: 10 }), () => runtimeClear(tmpDir)],
])('queryCodeIndex ranking (%s)', (_name, run, clear) => {
  beforeAll(() => clear());

  it('exact symbol match beats a file with many weak token hits', async () => {
    const results = await run('computeInvoiceTotal');
    expect(results[0].filePath).toBe('src/small/totals.js');
  });

  it('a name with one-character parts finds the file that defines exactly that name', async () => {
    for (const i of [3, 7, 11]) expect((await run(`fn_${i}_3`))[0].filePath).toBe(`src/gen/part${i}.js`);
    // A name nobody defines gets no exact match.
    expect((await run('fn_99_3')).flatMap((r) => r.reasons || []).some((x) => x.startsWith('symbol_exact'))).toBe(false);
  });

  it('caps the per-file symbol contribution', async () => {
    const results = await run('invoice');
    const big = results.find((r) => r.filePath === 'src/big/helpers.js');
    expect(big).toBeDefined();
    // 40 matching symbols must not exceed one exact-symbol match (40) + small path bonus.
    expect(big.score).toBeLessThan(40);
  });

  it('path suffix and basename queries rank the matching file first', async () => {
    expect((await run('alpha/widget.js'))[0].filePath).toBe('src/alpha/widget.js');
    expect((await run('widget.js'))[0].filePath).toBe('src/alpha/widget.js');
    expect((await run('src/beta/widgetHelper.js'))[0].filePath).toBe('src/beta/widgetHelper.js');
  });

  it('does not substring-match 1-2 character tokens', async () => {
    const results = await run('go');
    expect(results.map((r) => r.filePath)).not.toContain('src/misc/category.js');
  });

  it('ranks the src original before its template_project copy on ties', async () => {
    const results = await run('mirroredUniqueSymbol');
    const files = results.map((r) => r.filePath);
    const original = files.indexOf('src/lib/mirrored.mjs');
    const mirror = files.indexOf('template_project/lib/mirrored.mjs');
    expect(original).toBe(0);
    expect(mirror).toBeGreaterThan(original);
  });
});

describe('ranking parity between source and runtime mirror', () => {
  it('returns the same ordered files for the same queries', async () => {
    srcClear(tmpDir);
    runtimeClear(tmpDir);
    for (const q of ['computeInvoiceTotal', 'invoice', 'alpha/widget.js', 'mirroredUniqueSymbol', 'widget']) {
      const a = (await srcQuery({ rootDir: tmpDir, query: q, limit: 10 })).map((r) => [r.filePath, r.score]);
      const b = (await runtimeQuery({ rootDir: tmpDir, query: q, limit: 10 })).map((r) => [r.filePath, r.score]);
      expect(b, q).toEqual(a);
    }
  });
});
