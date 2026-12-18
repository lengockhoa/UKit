// @test-size small
// b27 lane B: unsupported grammars stay explicit (no guessed symbol), and when the parser or the index cannot answer the
// bounded fallback finds the exact file:line from live content, labelled as such. 2 cases, 6 CLI spawns.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anchorSearch, dropBase, makeBase, makeProject, queryIndex, symbolRows } from './_b-helpers.js';

let base;
beforeAll(() => { base = makeBase('fbexact'); });
afterAll(() => dropBase(base));

const FILES = {
  'src/f.js': '\n\nexport function fbSym() {}\n',
  'src/e.sh': '#!/bin/sh\n# deploy\nfunction shOmega() {\n  echo hi\n}\n',
  'src/c.zig': 'pub fn zigX() void {}\n',
};
// A regular file named `.cache` makes the index directory impossible to create on every platform (no chmod needed).
const breakIndex = (dir) => { fs.rmSync(path.join(dir, '.cache'), { recursive: true, force: true }); fs.writeFileSync(path.join(dir, '.cache'), 'not a directory'); };
const repairIndex = (dir) => fs.rmSync(path.join(dir, '.cache'), { force: true });
const lineOf = (dir, file, needle) => fs.readFileSync(path.join(dir, ...file.split('/')), 'utf8').split('\n').findIndex((l) => l.includes(needle)) + 1;

describe('unsupported grammar and index failure fixtures', () => {
  it('[V5-18:318] an unsupported extension is never indexed or guessed, an injected index failure is labelled, and recovery returns to the index', () => {
    const dir = makeProject(base, 'inject', FILES);
    const zig = queryIndex(dir, ['--symbol', 'zigX']);
    expect(zig.stdout).toContain('[ukit:index:symbol] no matches'); // explicit, not a guessed neighbour
    const indexed = JSON.parse(fs.readFileSync(path.join(dir, '.cache', 'index', 'symbols.json'), 'utf8')).items;
    expect(indexed.some((s) => s.filePath === 'src/c.zig')).toBe(false);
    expect(indexed.some((s) => s.name === 'fbSym' && s.line === 3)).toBe(true);

    breakIndex(dir); // failure injection inside the test's own fixture only
    const failed = queryIndex(dir, ['--symbol', 'fbSym']);
    expect(failed.code).toBe(0);
    expect(failed.stdout).toContain('[ukit:index:query] index unavailable — source: fallback-search (1 matches for: fbSym)');
    expect(failed.stdout).toContain(`1. src/f.js:${lineOf(dir, 'src/f.js', 'fbSym')} (reason=fallback-search)`);

    repairIndex(dir); // recovery
    const recovered = queryIndex(dir, ['--symbol', 'fbSym']);
    expect(recovered.stdout).toContain('source: index');
    expect(symbolRows(recovered.stdout)[0]).toMatchObject({ name: 'fbSym', file: 'src/f.js', line: 3 });
  });

  it('[V5-18:308] when the parser has no grammar the exact target still comes from the fallback tools at the live line', () => {
    const dir = makeProject(base, 'shell', FILES);
    const line = lineOf(dir, 'src/e.sh', 'function shOmega');
    expect(queryIndex(dir, ['--symbol', 'shOmega']).stdout).toContain('[ukit:index:symbol] no matches'); // parser is insufficient for .sh

    const anchor = anchorSearch(dir, ['--file', 'src/e.sh', '--query', 'function shOmega', '--json']);
    const found = JSON.parse(anchor.stdout);
    expect(found).toMatchObject({ file: 'src/e.sh', count: 1 });
    expect(found.matches[0].line).toBe(line);

    breakIndex(dir);
    const query = queryIndex(dir, ['--symbol', 'shOmega']);
    expect(query.stdout).toContain(`1. src/e.sh:${line} (reason=fallback-search)`);
    expect(line).toBe(3);
  });
});
