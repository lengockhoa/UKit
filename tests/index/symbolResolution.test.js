import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { extractSymbols as srcExtractSymbols } from '../../src/index/buildIndex.js';
import { querySymbolCandidates, resolveSymbolCandidates } from '../../src/index/queryIndex.js';
import { extractSymbols as runtimeExtractSymbols } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const TEMPLATE_CLI = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../template_project/.claude/ukit/index/query-index.mjs',
);

const FIXTURE_SYMBOLS = [
  { name: 'check_if_is_null', filePath: 'src/validate.js', line: 3, type: 'function' },
  { name: 'getUserName', filePath: 'src/user.js', line: 10, type: 'function' },
  { name: 'get_user_name', filePath: 'src/api/user.js', line: 1, type: 'function' },
  { name: 'customer_code', filePath: 'db/qas/schema.sql', line: 2, type: 'column', parent: 'customer', schema: 'qas' },
  { name: 'so_create_date', filePath: 'db/qas/schema.sql', line: 3, type: 'column', parent: 'sales_order', schema: 'qas' },
  { name: 'unrelated_thing', filePath: 'src/other.js', line: 7, type: 'function' },
];

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-symbol-resolution-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('resolveSymbolCandidates ranking', () => {
  it('ranks an exact name first with exact confidence and no confirmation', () => {
    const candidates = resolveSymbolCandidates('check_if_is_null', FIXTURE_SYMBOLS);
    expect(candidates[0]).toMatchObject({
      name: 'check_if_is_null',
      filePath: 'src/validate.js',
      line: 3,
      kind: 'function',
      score: 100,
      reason: 'exact',
      confidence: 'exact',
      needsConfirmation: false,
    });
  });

  it('normalizes camelCase and snake_case to the same candidate', () => {
    // The fixture holds both spellings, so each spelling is also an exact match
    // for itself — assert the ranking (exact first, normalized variant behind).
    const camel = resolveSymbolCandidates('getUserName', FIXTURE_SYMBOLS);
    expect(camel[0]).toMatchObject({ name: 'getUserName', reason: 'exact', confidence: 'exact', score: 100 });
    expect(camel.find((c) => c.name === 'get_user_name')).toMatchObject({
      reason: 'normalized',
      confidence: 'high',
      score: 90,
    });

    const snake = resolveSymbolCandidates('get_user_name', FIXTURE_SYMBOLS);
    expect(snake[0]).toMatchObject({ name: 'get_user_name', reason: 'exact', confidence: 'exact', score: 100 });
    expect(snake.find((c) => c.name === 'getUserName')).toMatchObject({
      reason: 'normalized',
      confidence: 'high',
      score: 90,
    });

    // A spaced phrase normalizes to the same compact form for both spellings.
    const spaced = resolveSymbolCandidates('get user name', FIXTURE_SYMBOLS);
    expect(spaced.map((c) => c.name)).toEqual(expect.arrayContaining(['getUserName', 'get_user_name']));
    expect(
      spaced
        .filter((c) => c.name === 'getUserName' || c.name === 'get_user_name')
        .every((c) => c.confidence === 'high' && c.needsConfirmation),
    ).toBe(true);
  });

  it("resolves the compacted query 'checknull' to check_if_is_null via subsequence", () => {
    const candidates = resolveSymbolCandidates('checknull', FIXTURE_SYMBOLS);
    expect(candidates[0]).toMatchObject({ name: 'check_if_is_null', confidence: 'fuzzy' });
    expect(['token-subsequence', 'compact-subsequence']).toContain(candidates[0].reason);
    // Fuzzy-only matches are candidates, never silent substitutions.
    expect(candidates[0].needsConfirmation).toBe(true);
  });

  it("resolves the Vietnamese phrase 'kiểm tra null' to check_if_is_null", () => {
    const candidates = resolveSymbolCandidates('kiểm tra null', FIXTURE_SYMBOLS);
    expect(candidates[0]).toMatchObject({ name: 'check_if_is_null', confidence: 'fuzzy', needsConfirmation: true });
  });

  it("resolves the misspelt 'custmer_code' to the customer_code column with its parent", () => {
    const candidates = resolveSymbolCandidates('custmer_code', FIXTURE_SYMBOLS);
    expect(candidates[0]).toMatchObject({
      name: 'customer_code',
      kind: 'column',
      parent: 'customer',
      schema: 'qas',
      confidence: 'fuzzy',
      needsConfirmation: true,
    });
    expect(candidates[0].score).toBeGreaterThan(0);
  });

  it("resolves 'so_created_date' to so_create_date via bounded edit distance", () => {
    const candidates = resolveSymbolCandidates('so_created_date', FIXTURE_SYMBOLS);
    expect(candidates[0]).toMatchObject({
      name: 'so_create_date',
      reason: 'edit-distance:1',
      confidence: 'fuzzy',
    });
  });

  it('marks every candidate needsConfirmation when two plausible matches sit in the leading band', () => {
    const ambiguous = [
      { name: 'customer_code', filePath: 'db/qas/schema.sql', line: 2, type: 'column', parent: 'customer', schema: 'qas' },
      { name: 'customer_code', filePath: 'db/dwh/schema.sql', line: 5, type: 'column', parent: 'customer', schema: 'dwh' },
    ];
    // Exact-name duplicate in two schemas must not silently resolve to one.
    const exact = resolveSymbolCandidates('customer_code', ambiguous);
    expect(exact).toHaveLength(2);
    expect(exact.every((c) => c.needsConfirmation)).toBe(true);

    const fuzzy = resolveSymbolCandidates('custmer_code', ambiguous);
    expect(fuzzy).toHaveLength(2);
    expect(fuzzy.every((c) => c.name === 'customer_code')).toBe(true);
    expect(fuzzy.every((c) => c.needsConfirmation)).toBe(true);
  });

  it('never auto-substitutes a fuzzy match: unresolvable queries return empty, not guesses', () => {
    expect(resolveSymbolCandidates('zzqqxx_yy', FIXTURE_SYMBOLS)).toEqual([]);
    expect(resolveSymbolCandidates('', FIXTURE_SYMBOLS)).toEqual([]);
    expect(resolveSymbolCandidates('ab', FIXTURE_SYMBOLS)).toEqual([]);
  });
});

describe('querySymbolCandidates over a built index', () => {
  it('finds global-registered functions and SQL columns through the index artifact', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'db'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/globals.js'),
      [
        'window.formatMoney = (value) => value;',
        "app.config.globalProperties.$filters = {};",
      ].join('\n'),
    );
    await fs.writeFile(
      path.join(tmpDir, 'db/schema.sql'),
      'CREATE TABLE qas.customer (\n  customer_code VARCHAR(20),\n  so_create_date DATETIME\n);\n',
    );
    await buildCodeIndex({ rootDir: tmpDir });

    const globalHit = await querySymbolCandidates({ rootDir: tmpDir, query: 'formatMoney' });
    expect(globalHit[0]).toMatchObject({ name: 'formatMoney', kind: 'global', confidence: 'exact' });

    const columnHit = await querySymbolCandidates({ rootDir: tmpDir, query: 'custmer_code' });
    expect(columnHit[0]).toMatchObject({
      name: 'customer_code',
      kind: 'column',
      parent: 'customer',
      schema: 'qas',
      needsConfirmation: true,
    });
  });
});

describe('query-index CLI --symbol mode', () => {
  it('prints ranked candidates with location, kind, score, reason and confirmation marker', async () => {
    // The CLI rebuilds the index from source, so the symbol must exist on disk.
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/validate.js'),
      'export function check_if_is_null(value) {\n  return value === null;\n}\n',
    );

    const result = spawnSync(
      process.execPath,
      [TEMPLATE_CLI, '--root', tmpDir, '--symbol', 'checknull'],
      { cwd: tmpDir, encoding: 'utf8', timeout: 120_000 },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('check_if_is_null');
    expect(result.stdout).toMatch(/kind=function score=\d+ reason=/);
    expect(result.stdout).toContain('needs-confirmation');
  });
});

describe('extractSymbols parity for the new symbol kinds (src vs runtime mirror)', () => {
  it('produces identical global/method/SQL-column rows in both implementations', () => {
    const js = [
      'window.formatMoney = (v) => v;',
      'globalThis.APP_CONFIG = {};',
      'app.config.globalProperties.$filters = {};',
      'Vue.prototype.$http = http;',
      "app.provide('theme', theme);",
      "Vue.component('UserCard', UserCard);",
      'export default {',
      '  methods: {',
      '    submitForm() { return 1; },',
      '    validate: function () {},',
      '    reload: () => {},',
      '  },',
      '};',
    ].join('\n');
    const sql = [
      'CREATE TABLE qas.customer (',
      '  customer_code VARCHAR(20),',
      '  so_create_date DATETIME',
      ');',
      'CREATE VIEW dwh.v_customer AS',
      '  SELECT c.customer_code AS cust_code FROM qas.customer c;',
    ].join('\n');

    for (const [filePath, content] of [['src/Comp.vue', js], ['db/schema.sql', sql]]) {
      expect(runtimeExtractSymbols(filePath, content)).toEqual(srcExtractSymbols(filePath, content));
    }

    const globals = srcExtractSymbols('src/Comp.vue', js).filter((s) => s.type === 'global');
    expect(globals.map((s) => s.name)).toEqual(['formatMoney', 'APP_CONFIG', '$filters', '$http', 'theme', 'UserCard']);
    const methods = srcExtractSymbols('src/Comp.vue', js).filter((s) => s.type === 'method');
    expect(methods.map((s) => s.name)).toEqual(['submitForm', 'validate', 'reload']);
    expect(methods.every((s) => typeof s.line === 'number' && s.line > 0)).toBe(true);

    const columns = srcExtractSymbols('db/schema.sql', sql).filter((s) => s.type === 'column');
    expect(columns).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'customer_code', parent: 'customer', schema: 'qas' }),
      expect.objectContaining({ name: 'cust_code', parent: 'v_customer', schema: 'dwh' }),
    ]));
  });
});
