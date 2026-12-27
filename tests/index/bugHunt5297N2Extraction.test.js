import { describe, expect, it } from 'vitest';
import { extractSymbols } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const names = (file, content) => extractSymbols(file, content).map((s) => (s.parent ? `${s.parent}.` : '') + s.name);
const params = Array.from({ length: 30 }, (_, i) => `TypeParameter${i} = string`).join(', ');
const args = params.replaceAll(' = string', '');
const lines = `\n${Array.from({ length: 30 }, (_, i) => `  TypeParameter${i} extends { id: string; get(): void } = never,\n`).join('')}`;

describe('bug hunt 5.2.97 lane 2: type lists of any length', () => {
  it.each([
    ['arrow', `export const target = <${params}>(value: string) => value;`],
    ['async arrow', `const target = async <${params}>(value: string) => value;`],
    ['arrow over several lines', `const target = <${lines}>(value: string) => value;`],
    ['annotated arrow', `const target: Handler<${args}> = (a) => a;`],
    ['annotated arrow without parentheses', `const target: Handler<${args}> = a => a;`],
    ['annotation over several lines', `const target: Handler<${lines}> = (a) => a;`],
    ['quoted brackets in the list', `const target = <T extends '>' | "<" = '(', ${params}>(value: T) => value;`],
    ['comment in the list', `const target = <T, // don't\n ${params}>(value: T) => value;`],
  ])('%s', (_, code) => {
    expect(names('a.ts', code)).toContain('target');
  });

  it.each([
    ['class parameters', `class Box<${params}> {\n  target() {}\n}`],
    ['base and interface arguments', `class Box<${lines}> extends Base<${lines}> implements A<${params}>, B {\n  target(x: T): void {\n  }\n}`],
    ['many interfaces', `class Box implements ${Array.from({ length: 40 }, (_, i) => `Interface${i}`).join(', ')} {\n  target() {}\n}`],
  ])('methods of a class: %s', (_, code) => {
    expect(names('a.ts', code)).toContain('Box.target');
  });

  it('a value that is not a function stays out', () => {
    for (const code of ['const n = (a ?? 0);', 'const n = <any>(b);', 'const n = <p>(b)</p>;\nfoo(() => 1)', 'const n = <T\nfoo(a) => b', 'const n: number = 1; const f = (a) => a;']) {
      expect(names('a.tsx', code)).not.toContain('n');
    }
  });

  it('lines and order are the ones of the declaration', () => {
    const code = '// const gone = () => 1\nasync\nfunction one() {}\n  export const two = function () {};\nconst three = (a) => a;\n  abstract class Four {}\n';
    expect(extractSymbols('a.ts', code).filter((s) => s.line).map((s) => [s.name, s.type, s.line])).toEqual([
      ['three', 'callable', 5], ['one', 'local-function', 2], ['two', 'callable', 4], ['Four', 'local-class', 6],
    ]);
  });

  it.each(['const a=<', 'const a=<{', 'const a:', 'const a:<\n', 'class A<', 'class A implements x ', "const a=<'", 'const a=</*', "const a:<'\\'"])('time grows with the size only: %j repeated', (piece) => {
    const steps = (length) => {
      let best = Infinity;
      const code = `${piece.repeat(length / piece.length)} =>`;
      for (let i = 0; i < 3; i += 1) { const at = performance.now(); extractSymbols('a.ts', code); best = Math.min(best, performance.now() - at); }
      return best;
    };
    steps(20_000);
    expect(steps(400_000)).toBeLessThan(steps(50_000) * 40 + 200); // 8 times the text; a quadratic scan takes 64 times as long (tens of seconds)
  });
});
