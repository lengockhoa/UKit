// @test-size small
// b27 lane B: with the index unusable the symbol query says so, never claims `source: index`, re-evaluates the fallback
// target after an edit, and a missing symbol is reported as 0 matches instead of a pass. 3 cases, 6 CLI spawns.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dropBase, makeBase, makeProject, queryIndex, symbolRows } from './_b-helpers.js';

let base;
beforeAll(() => { base = makeBase('fbstatus'); });
afterAll(() => dropBase(base));

// A regular file named `.cache` makes the index directory impossible to create on every platform (no chmod needed).
const blocked = (name, files) => {
  const dir = makeProject(base, name, files);
  fs.writeFileSync(path.join(dir, '.cache'), 'not a directory');
  return dir;
};
const SH = '#!/bin/sh\nfunction shOmega() {\n  echo hi\n}\n';

describe('symbol query when the index cannot be built', () => {
  it('[V5-18:314] the fallback target is re-evaluated to the new line after the file changes between queries', () => {
    const dir = blocked('reeval', { 'src/e.sh': SH });
    expect(queryIndex(dir, ['--symbol', 'shOmega']).stdout).toContain('1. src/e.sh:2 (reason=fallback-search)');
    fs.writeFileSync(path.join(dir, 'src', 'e.sh'), `# one\n# two\n${SH}`);
    const after = queryIndex(dir, ['--symbol', 'shOmega']).stdout;
    expect(after).toContain('1. src/e.sh:4 (reason=fallback-search)');
    expect(after).not.toContain('src/e.sh:2 ');
  });

  it('[V5-18:319] without an index the origin is the labelled fallback and an absent symbol is 0 matches, not a result', () => {
    const dir = blocked('missing', { 'src/e.sh': SH });
    const found = queryIndex(dir, ['--symbol', 'shOmega']);
    expect(found.stdout).toContain('index unavailable — source: fallback-search (1 matches for: shOmega)');
    const absent = queryIndex(dir, ['--symbol', 'noSuchSymbolAnywhere']);
    expect(absent.code).toBe(0);
    expect(absent.stdout).toBe('[ukit:index:query] index unavailable — source: fallback-search (0 matches for: noSuchSymbolAnywhere)\n');
    expect(absent.stdout).not.toContain('top ');
  });

  it('[V5-18:315] a failed index build is never reported as the index answering; only a real build is', () => {
    const dir = blocked('authority', { 'src/f.js': 'export function fbSym() {}\n' });
    const failed = queryIndex(dir, ['--symbol', 'fbSym']);
    expect(failed.stdout).not.toContain('source: index');
    expect(failed.stdout).not.toContain('[ukit:index:symbol]');
    expect(failed.stdout).toContain('source: fallback-search');
    expect(fs.statSync(path.join(dir, '.cache')).isFile()).toBe(true); // no index artifact was claimed or created

    fs.rmSync(path.join(dir, '.cache'), { force: true });
    const built = queryIndex(dir, ['--symbol', 'fbSym']);
    expect(built.stdout).toContain('source: index');
    expect(symbolRows(built.stdout)[0]).toMatchObject({ name: 'fbSym', line: 1 });
    expect(fs.existsSync(path.join(dir, '.cache', 'index', 'symbols.json'))).toBe(true);
  });
});
