import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex, extractSymbols } from '../../src/index/buildIndex.js';
import {
  queryCodeIndex as srcQuery,
  getFileOutline as srcOutline,
  clearIndexArtifactCache as srcClear,
} from '../../src/index/queryIndex.js';
import {
  extractSymbols as runtimeExtractSymbols,
  queryCodeIndex as runtimeQuery,
  getFileOutline as runtimeOutline,
  clearIndexArtifactCache as runtimeClear,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const SAMPLE_JS = [
  'function localHelper(a) { return a; }',
  'const exprConst = function () { return 1; };',
  'class Local {',
  '  runIt(x) {',
  '    if (x) { return 1; }',
  '    return 2;',
  '  }',
  '  static async build() { return new Local(); }',
  '}',
  'export function exportedOne() {}',
  '',
].join('\n');

const SAMPLE_TS = [
  'interface Shape { a: number }',
  'export type Pair<T> = [T, T];',
  'enum Color { Red }',
  '',
].join('\n');

const byName = (rows) => new Map(rows.map((row) => [row.name, row.type]));

describe('3.5.4 symbol coverage: extractSymbols', () => {
  for (const [label, extract] of [['src', extractSymbols], ['runtime', runtimeExtractSymbols]]) {
    it(`${label}: indexes unexported functions, function-expression consts, classes and methods`, () => {
      const rows = byName(extract('src/a.js', SAMPLE_JS));
      expect(rows.get('localHelper')).toBe('local-function');
      expect(rows.get('exprConst')).toBe('callable');
      expect(rows.get('Local')).toBe('local-class');
      expect(rows.get('runIt')).toBe('method');
      expect(rows.get('build')).toBe('method');
      expect(rows.get('exportedOne')).toBe('function');
      expect(rows.has('if')).toBe(false);
    });

    it(`${label}: indexes TS interface/type/enum only in TS files`, () => {
      const ts = byName(extract('src/a.ts', SAMPLE_TS));
      expect(ts.get('Shape')).toBe('type');
      expect(ts.get('Pair')).toBe('type');
      expect(ts.get('Color')).toBe('type');
      expect(byName(extract('src/a.js', SAMPLE_TS)).has('Shape')).toBe(false);
    });
  }

  it('src and runtime extract identical rows', () => {
    expect(runtimeExtractSymbols('src/a.js', SAMPLE_JS)).toEqual(extractSymbols('src/a.js', SAMPLE_JS));
    expect(runtimeExtractSymbols('src/a.ts', SAMPLE_TS)).toEqual(extractSymbols('src/a.ts', SAMPLE_TS));
  });
});

describe('3.5.4 queryMatchedSymbolNames', () => {
  it('parses symbol_exact and symbol_token reasons', async () => {
    const { queryMatchedSymbolNames } = await import('../../src/index/queryIndex.js');
    const runtime = await import('../../template_project/.claude/ukit/index/lib/index-core.mjs');
    const item = { reasons: ['symbol_exact:alpha', 'symbol_token:beta:2', 'path_match:x'] };
    expect(queryMatchedSymbolNames(item)).toEqual(['alpha', 'beta']);
    expect(runtime.queryMatchedSymbolNames(item)).toEqual(['alpha', 'beta']);
    expect(queryMatchedSymbolNames(null)).toEqual([]);
  });
});

describe('3.5.4 symbol coverage: ranking, outline and content lane', () => {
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
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cov-home-'));
    process.env.HOME = home;
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cov-'));
    await write('package.json', '{"name":"cov-fixture","type":"module"}\n');
    await write('src/exp/one.js', 'export function sharedName() { return 1; }\n');
    await write('src/loc/two.js', 'function sharedName() { return 2; }\nexport const other = 1;\n');
    // 14 local helpers then 2 exported functions: exported must reach the outline window.
    const locals = Array.from({ length: 14 }, (_, i) => `function helper${i}() { return ${i}; }`).join('\n');
    await write('src/wide/many.js', `${locals}\nexport function publicOne() {}\nexport function publicTwo() {}\n`);
    await write(
      'src/err/guard.js',
      'export function check(v) {\n  if (!v) throw new Error(\'quota ledger rejected stale reservation token\');\n}\n',
    );
    await write(
      'svc/billing.py',
      'def settle(order):\n    if not order:\n        raise ValueError("ledger shard drifted past reconciliation window")\n',
    );
    await write(
      'svc/ship.go',
      'package svc\n\nfunc Dispatch(id string) error {\n\treturn fmt.Errorf("carrier manifest refused duplicate parcel barcode")\n}\n',
    );
    // Over the 512 KB content-lane cap and carrying the very message the lane looks for.
    await write('src/big/huge.js', `// quota ledger rejected stale reservation token\n${'x'.repeat(600 * 1024)}\n`);
    await buildCodeIndex({ rootDir: tmpDir });
  });

  afterAll(async () => {
    process.env.HOME = realHome;
    await fs.rm(tmpDir, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  });

  for (const [label, query, outline, clear] of [
    ['src', srcQuery, srcOutline, srcClear],
    ['runtime', runtimeQuery, runtimeOutline, runtimeClear],
  ]) {
    it(`${label}: exported symbol outranks an unexported one on a name tie`, async () => {
      clear();
      const results = await query({ rootDir: tmpDir, query: 'sharedName', limit: 3 });
      expect(results[0].filePath).toBe('src/exp/one.js');
      expect(results.map((r) => r.filePath)).toContain('src/loc/two.js');
    });

    it(`${label}: an unexported symbol is findable by name`, async () => {
      clear();
      const results = await query({ rootDir: tmpDir, query: 'helper7', limit: 3 });
      expect(results[0].filePath).toBe('src/wide/many.js');
    });

    it(`${label}: outline window lists exported symbols before unexported ones`, async () => {
      clear();
      const rows = await outline({ rootDir: tmpDir, filePath: 'src/wide/many.js', limit: Infinity });
      const window = rows.slice(0, 12).map((row) => row.name);
      expect(window).toContain('publicOne');
      expect(window).toContain('publicTwo');
      expect(rows.length).toBe(16);
      const lines = rows.slice(0, 12).map((row) => row.line);
      expect([...lines].sort((a, b) => a - b)).toEqual(lines);
    });

    it(`${label}: content lane finds an error string when symbol and path lanes miss`, async () => {
      clear();
      const results = await query({
        rootDir: tmpDir,
        query: 'quota ledger rejected stale reservation token',
        limit: 3,
      });
      expect(results[0]?.filePath).toBe('src/err/guard.js');
      expect(results[0].reasons.some((reason) => reason.startsWith('content_match:'))).toBe(true);
    });

    it(`${label}: content lane finds error strings inside .py and .go files with their line`, async () => {
      clear();
      const py = await query({ rootDir: tmpDir, query: 'ledger shard drifted past reconciliation window', limit: 3 });
      expect(py[0]?.filePath).toBe('svc/billing.py');
      expect(py[0].reasons).toContain('content_match:svc/billing.py:3');
      clear();
      const go = await query({ rootDir: tmpDir, query: 'carrier manifest refused duplicate parcel barcode', limit: 3 });
      expect(go[0]?.filePath).toBe('svc/ship.go');
      expect(go[0].reasons).toContain('content_match:svc/ship.go:4');
    });

    it(`${label}: outline focus pins a matched local symbol into the window`, async () => {
      clear();
      const rows = await outline({ rootDir: tmpDir, filePath: 'src/wide/many.js', limit: Infinity, focus: ['helper13'] });
      expect(rows.slice(0, 12).map((row) => row.name)).toContain('helper13');
    });

    it(`${label}: content lane reports ran/truncated status and honours contentLane:false`, async () => {
      clear();
      const text = 'quota ledger rejected stale reservation token';
      const on = await query({ rootDir: tmpDir, query: text, limit: 3 });
      expect(on.contentLane).toBe(true);
      expect(Array.isArray(on.contentLaneTruncated)).toBe(true);
      clear();
      const off = await query({ rootDir: tmpDir, query: text, limit: 3, contentLane: false });
      expect(off.contentLane).toBe(false);
      expect(off.every((r) => !r.reasons.some((reason) => reason.startsWith('content_match:')))).toBe(true);
    });

    it(`${label}: content lane never reads a file over the size cap`, async () => {
      clear();
      const reads = [];
      const original = fs.readFile;
      const spy = vi.spyOn(fs, 'readFile').mockImplementation((...args) => {
        reads.push(String(args[0]));
        return original.apply(fs, args);
      });
      try {
        const results = await query({ rootDir: tmpDir, query: 'quota ledger rejected stale reservation token', limit: 5 });
        expect(results.map((r) => r.filePath)).toContain('src/err/guard.js');
        expect(results.map((r) => r.filePath)).not.toContain('src/big/huge.js');
        expect(reads.some((p) => p.endsWith(path.join('src', 'err', 'guard.js')))).toBe(true);
        expect(reads.some((p) => p.endsWith(path.join('src', 'big', 'huge.js')))).toBe(false);
      } finally {
        spy.mockRestore();
      }
    });

    it(`${label}: content lane does not run for a confident symbol hit`, async () => {
      clear();
      const results = await query({ rootDir: tmpDir, query: 'publicOne', limit: 3 });
      expect(results[0].filePath).toBe('src/wide/many.js');
      expect(results.every((r) => !r.reasons.some((reason) => reason.startsWith('content_match:')))).toBe(true);
    });
  }
});

describe('3.5.4 content-lane truncation notice in query-index.mjs', () => {
  const script = fileURLToPath(new URL('../../template_project/.claude/ukit/index/query-index.mjs', import.meta.url));
  let dir;
  let home;

  beforeAll(async () => {
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-trunc-home-'));
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-trunc-'));
    await fs.writeFile(path.join(dir, 'package.json'), '{"name":"trunc","type":"module"}\n');
    await fs.mkdir(path.join(dir, 'src', 'gen'), { recursive: true });
    // More code files than the 1500-file cap, none holding the message: the scan must report max-files.
    await Promise.all(Array.from({ length: 1560 }, (_, i) => fs.writeFile(path.join(dir, 'src', 'gen', `f${i}.js`), `export const v${i} = ${i};\n`)));
  }, 60000);

  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  });

  function run() {
    return spawnSync(process.execPath, [script, '--root', dir, '--no-outline', 'unmatched zebra phrase inside nothing'], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home },
      timeout: 50000,
    });
  }

  it('prints the notice on a fresh run and again on a cache hit', () => {
    const first = run();
    expect(first.stdout).toContain('content-lane: truncated (max-files) — results may be incomplete');
    const second = run();
    expect(second.stdout).toContain('content-lane: truncated (max-files) — results may be incomplete');
  }, 120000);
});
