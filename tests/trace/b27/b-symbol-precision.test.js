// @test-size small
// b27 lane B: outline lines match real source lines (also for CRLF), symbol results stay scoped to the selected name, and
// a malformed or non-UTF-8 source file does not stop the index or hide the other files. 3 cases, 6 CLI spawns.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GRAMMAR_FIXTURE, dropBase, makeBase, makeProject, queryIndex, refreshIndex, symbolRows } from './_b-helpers.js';

let base;
beforeAll(() => { base = makeBase('precision'); });
afterAll(() => dropBase(base));

describe('parser and symbol precision through the real CLIs', () => {
  it('[V5-18:310] outline line numbers equal the real source line numbers, with LF and with CRLF+BOM files', () => {
    const crlf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(GRAMMAR_FIXTURE['src/a.js'].replace(/\n/g, '\r\n'))]);
    const dir = makeProject(base, 'outline', { 'src/a.js': crlf, 'src/lf/a.js': GRAMMAR_FIXTURE['src/a.js'] });
    const r = queryIndex(dir, ['Box']);
    expect(r.code).toBe(0);
    const outlines = r.stdout.split(/\n\d+\. /).slice(1);
    expect(outlines.length).toBe(2); // both fixtures are reported
    for (const block of outlines) {
      const file = block.split(' ')[0];
      const source = fs.readFileSync(path.join(dir, ...file.split('/')), 'utf8').replace(/^﻿/, '').split(/\r?\n/);
      const entries = [...block.matchAll(/^\s+(\d+): (.+)$/gm)].map((m) => ({ line: Number(m[1]), text: m[2].replace(/\s*\{$/, '') }));
      expect(entries.map((e) => e.text)).toEqual(['export function jsAlpha()', 'export class Box', 'run()']);
      for (const entry of entries) expect(source[entry.line - 1]).toContain(entry.text); // baseline: the live file
    }
  });

  it('[V5-18:309] symbol mode selects only the named symbol and labels case and prefix neighbours instead of mixing them in', () => {
    const dir = makeProject(base, 'scope', GRAMMAR_FIXTURE);
    const exact = symbolRows(queryIndex(dir, ['--symbol', 'jsAlpha']).stdout);
    expect(exact[0]).toMatchObject({ name: 'jsAlpha', file: 'src/a.js', score: 100, reason: 'exact' });
    const neighbour = exact.find((row) => row.name === 'jsAlphaPlus');
    expect(neighbour.score).toBeLessThan(100); // prefix neighbour ranks below and is not an exact hit
    expect(exact.map((row) => row.name)).not.toContain('tsBeta'); // unrelated symbols are outside the result scope
    const folded = queryIndex(dir, ['--symbol', 'JSALPHA']);
    expect(symbolRows(folded.stdout)[0]).toMatchObject({ name: 'jsAlpha', score: 90, reason: expect.stringMatching(/normalized|case/) });
  });

  it('[V5-18:311] malformed and non-UTF-8 sources do not stop the build: the run completes and the other files are parsed', () => {
    const dir = makeProject(base, 'malformed', {
      'src/good.js': 'export function goodOne() {}\n',
      'src/bad.js': 'const z = (\n  function {{{ broken\n',
      'src/u.js': Buffer.from('x\xff\xfe = 1\nfunction brokenUtf() {\n', 'latin1'),
      'src/also.ts': 'export function alsoGood(): void {}\n',
    });
    const refresh = refreshIndex(dir);
    expect(refresh.code).toBe(0);
    expect(refresh.stdout).toContain('[ukit:index:refresh] completed');
    expect(refresh.stdout).toMatch(/^files: 4$/m); // the damaged files are still counted, not silently dropped
    const files = JSON.parse(fs.readFileSync(path.join(dir, '.cache', 'index', 'files.json'), 'utf8')).items.map((f) => f.filePath).sort();
    expect(files).toEqual(['src/also.ts', 'src/bad.js', 'src/good.js', 'src/u.js']);
    const symbols = JSON.parse(fs.readFileSync(path.join(dir, '.cache', 'index', 'symbols.json'), 'utf8')).items;
    expect(symbols.filter((s) => s.filePath === 'src/bad.js')).toEqual([]); // nothing is guessed from the broken file
    for (const [name, file] of [['goodOne', 'src/good.js'], ['alsoGood', 'src/also.ts']]) {
      expect(symbolRows(queryIndex(dir, ['--symbol', name]).stdout)[0]).toMatchObject({ name, file, line: 1, score: 100 });
    }
  });
});
