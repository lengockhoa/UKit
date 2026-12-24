import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { boundedSourceSearch, FALLBACK_SEARCH_IGNORE_DIRS } from '../../src/index/queryIndex.js';
import { boundedSourceSearch as runtimeBoundedSourceSearch } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const TEMPLATE_INDEX_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../template_project/.claude/ukit/index',
);

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-fallback-search-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeSearchFixture() {
  await fs.mkdir(path.join(tmpDir, 'src/services'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'node_modules/pkg'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, 'src/services/pricing.ts'),
    'export function computeTotals(lines) {\n  return lines.reduce((sum, line) => sum + line.price, 0);\n}\n',
  );
  await fs.writeFile(
    path.join(tmpDir, 'src/notes.md'),
    '# Notes\n\nThe computeTotals helper lives in services.\n',
  );
  // Ignored tree must never surface in fallback results.
  await fs.writeFile(
    path.join(tmpDir, 'node_modules/pkg/index.js'),
    'export function computeTotals() { return 0; }\n',
  );
}

describe('boundedSourceSearch', () => {
  it('finds files containing every query token with a line number, honoring ignore dirs', async () => {
    await writeSearchFixture();

    const rows = await boundedSourceSearch({ rootDir: tmpDir, query: 'computeTotals price', limit: 8, engine: 'walk' });

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.filePath === 'src/services/pricing.ts')).toBe(true);
    expect(rows[0].line).toBe(1);
    expect(rows[0].reason).toBe('fallback-search');
  });

  it('returns [] for a query that matches nothing and for empty queries', async () => {
    await writeSearchFixture();

    expect(await boundedSourceSearch({ rootDir: tmpDir, query: 'zzqq_no_such_token', limit: 8 })).toEqual([]);
    expect(await boundedSourceSearch({ rootDir: tmpDir, query: '', limit: 8 })).toEqual([]);
  });

  it('produces the same rows from the runtime mirror as from src', async () => {
    await writeSearchFixture();

    const srcRows = await boundedSourceSearch({ rootDir: tmpDir, query: 'computeTotals price', limit: 8 });
    const runtimeRows = await runtimeBoundedSourceSearch({ rootDir: tmpDir, query: 'computeTotals price', limit: 8 });

    expect(runtimeRows).toEqual(srcRows);
    expect(runtimeRows.length).toBeGreaterThan(0);
  });

  it('caps results at limit and skips oversized files', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/one.js'), 'export const targetToken = 1;\n');
    await fs.writeFile(path.join(tmpDir, 'src/two.js'), 'export const targetToken = 2;\n');
    await fs.writeFile(path.join(tmpDir, 'src/huge.js'), `/* targetToken inside a huge file */\n${'x'.repeat(600 * 1024)}\n`);

    const rows = await boundedSourceSearch({ rootDir: tmpDir, query: 'targetToken', limit: 1, engine: 'walk' });
    expect(rows).toHaveLength(1);
    expect(['src/one.js', 'src/two.js']).toContain(rows[0].filePath);
    expect(rows.some((row) => row.filePath === 'src/huge.js')).toBe(false);
  });
});

describe('query-index CLI fallback on index failure', () => {
  it('answers from fallback-search with exit 0 when the index cannot be built', () => {
    const brokenRoot = tmpDir;
    // .cache/index as a plain FILE makes every artifact write fail -> rebuild
    // throws -> the CLI must fall back to a bounded source search.
    fsSync.mkdirSync(path.join(brokenRoot, '.cache'), { recursive: true });
    fsSync.writeFileSync(path.join(brokenRoot, '.cache', 'index'), 'not a directory');
    fsSync.mkdirSync(path.join(brokenRoot, 'src'), { recursive: true });
    fsSync.writeFileSync(path.join(brokenRoot, 'src', 'uniques.js'), 'export function very_unique_helper() { return 1; }\n');

    const result = spawnSync(
      process.execPath,
      [path.join(TEMPLATE_INDEX_DIR, 'query-index.mjs'), '--root', brokenRoot, 'very unique helper'],
      { encoding: 'utf8', timeout: 120_000 },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('fallback-search');
    expect(result.stdout).toContain('src/uniques.js');
  });

  // ripgrep ends with 1 when nothing matches: that is an empty answer, not a failed search.
  it.skipIf(process.platform === 'win32')('an installed ripgrep that finds nothing gives 0 matches with exit 0', () => {
    fsSync.mkdirSync(path.join(tmpDir, '.cache'), { recursive: true });
    fsSync.writeFileSync(path.join(tmpDir, '.cache', 'index'), 'not a directory');
    fsSync.mkdirSync(path.join(tmpDir, 'bin'));
    fsSync.writeFileSync(path.join(tmpDir, 'bin', 'rg'), '#!/bin/sh\n: > "$RG_RAN"\nexit 1\n', { mode: 0o755 });
    const ran = path.join(tmpDir, 'rg-ran');
    const env = { ...process.env, RG_RAN: ran, PATH: `${path.join(tmpDir, 'bin')}${path.delimiter}${process.env.PATH}` };
    const run = (script, args) => spawnSync(process.execPath, [path.join(TEMPLATE_INDEX_DIR, script), '--root', tmpDir, ...args], { encoding: 'utf8', timeout: 120_000, env });

    const query = run('query-index.mjs', ['nothing_has_this_name']);
    expect(query.status, query.stderr).toBe(0);
    expect(query.stdout).toContain('fallback-search (0 matches for');
    const impact = run('impact-context.mjs', ['--changed', 'src/nothingHasThisName.js']);
    expect(impact.status, impact.stderr).toBe(0);
    expect(impact.stdout).toContain('no source matches');
    expect(fsSync.existsSync(ran)).toBe(true); // the stand-in really answered
  });

  it('impact-context answers from fallback-search with exit 0 when the index cannot be built', () => {
    const brokenRoot = tmpDir;
    fsSync.mkdirSync(path.join(brokenRoot, '.cache'), { recursive: true });
    fsSync.writeFileSync(path.join(brokenRoot, '.cache', 'index'), 'not a directory');
    fsSync.mkdirSync(path.join(brokenRoot, 'src'), { recursive: true });
    fsSync.writeFileSync(path.join(brokenRoot, 'src', 'impactory.js'), 'export function fallback_probe_fn() { return 1; }\n');

    const result = spawnSync(
      process.execPath,
      [path.join(TEMPLATE_INDEX_DIR, 'impact-context.mjs'), '--root', brokenRoot, '--changed', 'src/impactory.js'],
      { encoding: 'utf8', timeout: 120_000 },
    );

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('fallback-search');
  });

  it('ignores the standard exclude dirs in both engines', () => {
    expect(FALLBACK_SEARCH_IGNORE_DIRS).toContain('node_modules');
    expect(FALLBACK_SEARCH_IGNORE_DIRS).toContain('.git');
    expect(FALLBACK_SEARCH_IGNORE_DIRS).toContain('.cache');
  });
});

describe('boundedSourceSearch traversal bounds', () => {
  for (const [label, search] of [['src', boundedSourceSearch], ['runtime mirror', runtimeBoundedSourceSearch]]) {
    it(`${label}: caps visited entries, reports truncation, never follows symlink loops`, async () => {
      for (let d = 0; d < 10; d += 1) {
        await fs.mkdir(path.join(tmpDir, `d${d}`), { recursive: true });
        for (let f = 0; f < 60; f += 1) await fs.writeFile(path.join(tmpDir, `d${d}`, `f${f}.sql`), 'select 1');
      }
      await fs.symlink(tmpDir, path.join(tmpDir, 'loop')).catch(() => {});
      const rows = await search({ rootDir: tmpDir, query: 'needle_view', engine: 'walk', maxEntries: 100 });
      expect(rows.truncated).toContain('max-entries');
    });
    it(`${label}: a complete small scan is not flagged truncated`, async () => {
      await fs.writeFile(path.join(tmpDir, 'a.sql'), 'create view needle_view');
      const rows = await search({ rootDir: tmpDir, query: 'needle_view', engine: 'walk' });
      expect(rows.map((r) => r.filePath)).toEqual(['a.sql']);
      expect(rows.truncated).toEqual([]);
    });
    it(`${label}: depth cap is reported`, async () => {
      let dir = tmpDir;
      for (let i = 0; i < 6; i += 1) { dir = path.join(dir, `n${i}`); await fs.mkdir(dir); }
      await fs.writeFile(path.join(dir, 'deep.sql'), 'needle_view');
      const rows = await search({ rootDir: tmpDir, query: 'needle_view', engine: 'walk', maxDepth: 2 });
      expect(rows.truncated).toContain('max-depth');
    });
  }
});
