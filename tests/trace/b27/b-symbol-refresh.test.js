// @test-size small
// b27 lane B: after a source edit the next query-index answer is re-evaluated from the changed file while unaffected
// duplicate-symbol records stay as they were, and a renamed symbol is gone. 2 cases, 7 CLI spawns.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GRAMMAR_FIXTURE, dropBase, makeBase, makeProject, queryIndex, symbolRows } from './_b-helpers.js';

let base;
beforeAll(() => { base = makeBase('refresh'); });
afterAll(() => dropBase(base));

const symbolsOf = (dir, file) => JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, '.cache', 'index', 'symbols.json'), 'utf8')).items.filter((s) => s.filePath === file));
const lineOf = (dir, file, needle) => fs.readFileSync(path.join(dir, file), 'utf8').split('\n').findIndex((l) => l.includes(needle)) + 1;

describe('symbol answers after an edit', () => {
  it('[V5-18:320] editing one duplicate-symbol file refreshes its location and leaves the other file location and record unchanged', () => {
    const dir = makeProject(base, 'dup', GRAMMAR_FIXTURE);
    const before = symbolRows(queryIndex(dir, ['--symbol', 'run']).stdout).filter((r) => r.name === 'run');
    const csBefore = symbolsOf(dir, 'src/d.cs');
    expect(before.find((r) => r.file === 'src/a.js').line).toBe(6);

    fs.writeFileSync(path.join(dir, 'src', 'a.js'), `// header one\n// header two\n${GRAMMAR_FIXTURE['src/a.js']}`);
    const after = symbolRows(queryIndex(dir, ['--symbol', 'run']).stdout).filter((r) => r.name === 'run');
    expect(after.find((r) => r.file === 'src/a.js').line).toBe(lineOf(dir, 'src/a.js', 'run()')); // refreshed: 8
    expect(after.find((r) => r.file === 'src/a.js').line).toBe(8);
    for (const file of ['src/c.rs', 'src/d.cs']) {
      expect(after.find((r) => r.file === file)).toEqual(before.find((r) => r.file === file)); // unaffected owners still answer
    }
    expect(symbolsOf(dir, 'src/d.cs')).toBe(csBefore); // the stored record of the untouched file is identical
  });

  it('[V5-18:312] a renamed symbol is not served from the earlier result, including a same-size rename with restored mtime', () => {
    const dir = makeProject(base, 'rename', { 'src/a.js': 'export function jsAlpha() {\n  return 1;\n}\n' });
    expect(symbolRows(queryIndex(dir, ['--symbol', 'jsAlpha']).stdout)[0]).toMatchObject({ name: 'jsAlpha', line: 1, score: 100 });

    const file = path.join(dir, 'src', 'a.js');
    fs.writeFileSync(file, 'export function jsRenamed() {\n  return 1;\n}\n');
    const afterRename = queryIndex(dir, ['--symbol', 'jsAlpha']);
    expect(symbolRows(afterRename.stdout).map((r) => r.name)).not.toContain('jsAlpha');
    expect(symbolsOf(dir, 'src/a.js')).not.toContain('jsAlpha');
    expect(symbolRows(queryIndex(dir, ['--symbol', 'jsRenamed']).stdout)[0]).toMatchObject({ name: 'jsRenamed', line: 1, score: 100 });

    // same byte length and the old mtime: only the content digest can reveal the change
    const stat = fs.statSync(file);
    fs.writeFileSync(file, 'export function jsRenamex() {\n  return 1;\n}\n');
    fs.utimesSync(file, stat.atime, stat.mtime);
    expect(symbolRows(queryIndex(dir, ['--symbol', 'jsRenamed']).stdout).filter((r) => r.score === 100)).toEqual([]);
    expect(symbolRows(queryIndex(dir, ['--symbol', 'jsRenamex']).stdout)[0]).toMatchObject({ name: 'jsRenamex', line: 1, score: 100 });
  });
});
