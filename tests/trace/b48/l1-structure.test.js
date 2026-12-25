// UVE part 1, the parts of a changed file: symbols with an identity, the public interface apart from the code behind it, and who uses what.
// The shipped CLI on a real git project. These facts are for the reader; the selection still counts the whole file (last case).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, required } from './l2-project.mjs';
import { structureOf, structuralChange, symbolId } from '../../../template_project/.claude/ukit/index/uve-change.mjs';

const SHAPES = `import { round2 } from '../shared/round.js';
export class Base { area() { return 0; } }
export class Square extends Base {
  constructor(side) { super(); this.side = side; }
  area() { return round2(this.side ** 2); }
}
export function perimeter(shape, { scale = 1 } = {}) {
  return half(shape.side) * 8 * scale;
}
export const LIMITS = Object.freeze({
  max: 10,
});
function half(n) { return n / 2; }
`;
const USER = "import { perimeter } from './shapes.js';\nexport const fence = (s) => perimeter(s) + 1;\n";
const contractsOf = (text, file = 'a.js') => structureOf(file, text).contracts;

describe('the parts of a changed file', () => {
  let p;
  const change = async (files) => {
    for (const [f, t] of Object.entries(files)) await p.edit(f, t);
    const plan = (await p.cli(['plan', '--changed'])).json.plan; const text = (await p.text(['plan', '--changed', '--explain'])).stdout;
    for (const f of Object.keys(files)) { if (p.git('ls-files', '--error-unmatch', f).status === 0) await p.restore(f); else await p.edit(f, null); }
    return { plan, text, s: plan.structure, of: (f) => plan.structure.files.find((x) => x.file === f) };
  };
  beforeAll(async () => {
    p = await makeRepo();
    p.write('src/domain/shapes.js', SHAPES); p.write('src/domain/fence.js', USER);
    p.write('tests/fence.test.js', "import { it, expect } from 'vitest';\nimport { fence } from '../src/domain/fence.js';\nit('fence', () => { expect(fence({ side: 1 })).toBe(5); });\n");
    p.git('add', '-A'); p.git('commit', '-qm', 'shapes'); await p.refresh();
  }, 300_000);
  afterAll(() => p?.cleanup());

  it('UVE:581 UVE:126 a changed body is told apart from a changed interface, and the reader sees who uses the changed name', async () => {
    const body = await change({ 'src/domain/shapes.js': SHAPES.replace('* 8 *', '* 4 * 2 *') });
    expect(body.of('src/domain/shapes.js')).toMatchObject({ verdict: 'implementation', contracts: { added: [], removed: [], changed: [] }, symbols: { changed: ['perimeter'] } });
    expect(body.text).toContain('src/domain/shapes.js: symbols ~perimeter (only its implementation changed)');
    const face = await change({ 'src/domain/shapes.js': SHAPES.replace('{ scale = 1 } = {}', 'scale = 1') });
    expect(face.of('src/domain/shapes.js')).toMatchObject({ verdict: 'interface', contracts: { changed: ['perimeter'] }, usedBy: { perimeter: ['src/domain/fence.js'] } });
    expect(face.text).toContain('(its interface changed); perimeter is used by src/domain/fence.js');
    const note = await change({ 'src/domain/shapes.js': `${SHAPES}// a note\n` });
    expect(note.of('src/domain/shapes.js').verdict).toBe('none');
  });

  it('UVE:581 what a user of a module can see is its interface, wherever it is written; the code behind it is not', () => {
    const verdict = (from, to) => { expect(from).not.toBe(to); const a = contractsOf(from); const b = contractsOf(to); return JSON.stringify([...a]) === JSON.stringify([...b]) ? 'implementation' : 'interface'; };
    for (const [from, to] of [
      ['export function a(\n  one,\n  two,\n) { return 1; }\n', 'export function a(\n  one,\n  three,\n) { return 1; }\n'], // a header over several lines
      ['function a(x) { return x; }\nexport { a };\n', 'function a(y, x) { return x; }\nexport { a };\n'], // exported further down
      ['function a(x) { return x; }\nexport { a as b };\n', 'function a(x) { return x; }\nexport { a as c };\n'],
      ['const a = (x) => x;\nexport default a;\n', 'const a = (x, y) => x;\nexport default a;\n'],
      ['const a = (x) => x;\nmodule.exports = { a };\n', 'const a = (x, y) => x;\nmodule.exports = { a };\n'],
      ['export const L = {\n  max: 1,\n};\n', 'export const L = {\n  max: 2,\n};\n'], // a value is all visible
      ['export class C {\n  go(a) { return 1; }\n}\n', 'export class C {\n  go(a, b) { return 1; }\n}\n'],
      ['export class C {\n  go(a) { return 1; }\n}\n', 'export class C {\n  go(a) { return 1; }\n  stop() {}\n}\n'],
      ["export * from './a.js';\n", "export * from './b.js';\n"],
    ]) expect(verdict(from, to), to).toBe('interface');
    for (const [from, to] of [
      ['export function a(x) { return x; }\n', "export function a(x) { return x + '}'; }\n"],
      ['export const a = (x) => x;\n', 'export const a = (x) => /[})]/.test(x);\n'],
      ['export class C {\n  go(a) { return 1; }\n  #own = 1;\n}\n', 'export class C {\n  go(a) { if (a) { return 2; } return 1; }\n  #own = 2;\n}\n'],
      ['export const a = (x) => x;\nconst inner = 1;\n', 'export const a = (x) => x;\nconst inner = 2;\n'],
    ]) expect(verdict(from, to), to).toBe('implementation');
  });

  it('UVE:580 UVE:132 a symbol keeps its identity through edits around it and is followed when it is renamed or moved; two that could be meant are not guessed', async () => {
    const shifted = structureOf('src/domain/shapes.js', `// one\n// two\n${SHAPES.replace('return n / 2', 'return n * 0.5')}`); const before = structureOf('src/domain/shapes.js', SHAPES);
    const ids = (s) => [...s.symbols.keys()].map((k) => symbolId('src/domain/shapes.js', k)).sort();
    expect(ids(shifted)).toEqual(ids(before));
    expect(ids(before)).toEqual(expect.arrayContaining(['symbol:src/domain/shapes.js#Base.area', 'symbol:src/domain/shapes.js#Square.area'])); // same name, another owner
    expect(new Set(ids(before)).size).toBe(before.symbols.size);

    const renamed = await change({ 'src/domain/shapes.js': SHAPES.replaceAll('half', 'halfOf') });
    expect(renamed.s.renamed).toEqual([{ from: 'symbol:src/domain/shapes.js#half', to: 'symbol:src/domain/shapes.js#halfOf' }]);
    expect(renamed.text).toContain('renamed: symbol:src/domain/shapes.js#half is now symbol:src/domain/shapes.js#halfOf');
    const line = 'function half(n) { return n / 2; }\n';
    const moved = await change({ 'src/domain/shapes.js': `import { half } from './half.js';\n${SHAPES.replace(line, '')}`, 'src/domain/half.js': `export ${line}` });
    expect(moved.s.relocated).toEqual([{ from: 'symbol:src/domain/shapes.js#half', to: 'symbol:src/domain/half.js#half' }]);
    expect(moved.s.renamed).toEqual([]);
    const twice = await change({ 'src/domain/shapes.js': SHAPES.replace(line, `${line.replace('half', 'halfA')}${line.replace('half', 'halfB')}`) });
    expect(twice.s.renamed).toEqual([]);
    expect(twice.of('src/domain/shapes.js').symbols).toMatchObject({ added: ['halfA', 'halfB'], removed: ['half'] });
  });

  it('UVE:123 UVE:124 the plan names imports, exports, definitions and references of a change, and the calls and inheritance that came or went', async () => {
    const { of, text } = await change({ 'src/domain/shapes.js': SHAPES.replace('extends Base', '').replace('super(); ', '').replace('half(shape.side) * 8', 'round2(shape.side * 4)').replace('perimeter(', 'outline(').replace("round.js';\n", "round.js';\nimport { label } from './person.js';\n") });
    const f = of('src/domain/shapes.js');
    expect(f.edges.added).toEqual(['./person.js']);
    expect(f.contracts).toMatchObject({ added: ['outline'], removed: ['perimeter'], changed: ['Square'] });
    expect(f.symbols).toMatchObject({ added: ['outline'], removed: ['perimeter'] });
    expect(f.usedBy).toEqual({ perimeter: ['src/domain/fence.js'], Square: [] });
    expect(f.relations).toEqual({ added: ['outline -> round2'], removed: ['Square extends Base', 'perimeter -> half'], changed: [] });
    expect(text).toContain('calls and inheritance +outline -> round2 -Square extends Base -perimeter -> half');
  }, 60_000);

  it('none of this removes a test: a change that touches only the implementation still selects every test that reaches the file', async () => {
    await p.cli(['run', '--changed']);
    const { plan } = await change({ 'src/shared/round.js': 'export const round2 = (n) => Math.round(n * 1000 / 10) / 100;\n' });
    expect(plan.structure.files[0].verdict).toBe('implementation');
    expect(required(plan)).toEqual(expect.arrayContaining(['tests/fence.test.js', 'tests/manday.test.js', 'tests/payroll.test.js', 'tests/round.test.js']));
  });

  it('a language that is not told apart says so instead of guessing', () => {
    p.write('tools/report.py', 'def total(rows):\n    return sum(rows)\n');
    expect(structuralChange({ root: p.root, files: ['tools/report.py'] }).files[0]).toMatchObject({ parsed: true, verdict: null });
    p.git('clean', '-fdq', 'tools');
  });
});
