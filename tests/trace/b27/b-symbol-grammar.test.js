// @test-size small
// b27 lane B: the real query-index CLI resolves symbols per grammar (JS, TS, Rust, C#) to the exact file:line and lists
// duplicate names with their owning scope. 2 cases, 5 spawns of the real CLI on one temp fixture.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GRAMMAR_FIXTURE, dropBase, makeBase, makeProject, queryIndex, symbolRows } from './_b-helpers.js';

let base; let dir;
beforeAll(() => {
  base = makeBase('grammar');
  dir = makeProject(base, 'proj', GRAMMAR_FIXTURE);
});
afterAll(() => dropBase(base));

const lineOf = (rel, needle) => fs.readFileSync(`${dir}/${rel}`, 'utf8').split('\n').findIndex((l) => l.includes(needle)) + 1;

describe('symbol resolution through the query-index CLI', () => {
  it('[V5-18:317] each supported grammar returns the exact file:line from the intended fixture', () => {
    const expectations = [
      ['jsAlpha', 'src/a.js', 'function jsAlpha', 'function', null],
      ['tsBeta', 'src/b.ts', 'function tsBeta', 'function', null],
      ['rustGamma', 'src/c.rs', 'fn rustGamma', 'method', 'Cfg'],
      ['CsDelta', 'src/d.cs', 'void CsDelta', 'method', 'Svc'],
    ];
    for (const [name, file, needle, kind, parent] of expectations) {
      const r = queryIndex(dir, ['--symbol', name]);
      expect(r.code).toBe(0);
      expect(r.stdout).toContain('source: index');
      const top = symbolRows(r.stdout)[0];
      // the line comes from the live file bytes, not from the fixture table above
      expect(top).toMatchObject({ name, file, line: lineOf(file, needle), kind, parent, score: 100, reason: 'exact' });
      expect(top.line).toBeGreaterThan(0);
    }
    // duplicate symbols (same name in several scopes) through the same boundary: every owner with live file:line
    const dup = queryIndex(dir, ['--symbol', 'run']);
    expect(dup.code).toBe(0);
    expect(symbolRows(dup.stdout).filter((row) => row.name === 'run').map((row) => `${row.file}:${row.line}`).sort()).toEqual([
      `src/a.js:${lineOf('src/a.js', 'run()')}`,
      `src/c.rs:${lineOf('src/c.rs', 'fn run')}`,
      `src/d.cs:${lineOf('src/d.cs', 'void run')}`,
    ]);
    expect(dup.stdout).toContain('needs-confirmation: true');
  });

  it('[V5-18:316] a duplicate name lists every owning scope with file:line, source index, and confirmation required', () => {
    const r = queryIndex(dir, ['--symbol', 'run']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('[ukit:index:symbol] top 3 candidates\nsource: index\n');
    const rows = symbolRows(r.stdout).filter((row) => row.name === 'run');
    expect(rows.map((row) => [row.file, row.line, row.parent]).sort()).toEqual([
      ['src/a.js', lineOf('src/a.js', 'run()'), 'Box'],
      ['src/c.rs', lineOf('src/c.rs', 'fn run'), 'Cfg'],
      ['src/d.cs', lineOf('src/d.cs', 'void run'), 'Svc'],
    ]);
    // ambiguity is explicit: no candidate is chosen on the user's behalf
    expect(r.stdout.match(/needs-confirmation: true \(candidate, not a substitution\)/g)).toHaveLength(3);
  });
});
