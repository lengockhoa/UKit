// S28 finding: same-named methods of two classes in one JS file collapsed into one symbol row (no parent on the row,
// dedupe key filePath:type:name). Each method row now carries its owning class as parent.
import { describe, expect, it } from 'vitest';
import { extractSymbols } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const SRC = ['export class Foo {', '  run() { return 1; }', '}', 'export class Bar {', '  run() { return 2; }', '  other() { return 3; }', '}', ''].join('\n');

describe('class method rows keep their owning class', () => {
  it('indexes run() of both classes with distinct parent and line', () => {
    const runs = extractSymbols('src/cls.js', SRC).filter((s) => s.type === 'method' && s.name === 'run');
    expect(runs.map((s) => [s.parent, s.line])).toEqual([['Foo', 2], ['Bar', 5]]);
  });

  it('a method unique in the file still has its parent', () => {
    const other = extractSymbols('src/cls.js', SRC).find((s) => s.name === 'other');
    expect(other.parent).toBe('Bar');
  });

  it('a duplicate inside one class body is still a single row', () => {
    const rows = extractSymbols('a.js', 'class A {\n  go() {}\n  go() {}\n}\n').filter((s) => s.name === 'go');
    expect(rows).toHaveLength(1);
  });
});
