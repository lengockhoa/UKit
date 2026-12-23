// Lane 2: every input of a stored pass has a typed key and every derived result a lasting name. Real project trees, the shipped planner and recorder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildGraph, buildPlan, createHasher, evidenceDir, evidenceFingerprint, recordEvidence, setupOf, sharedInputs } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { KEY_KINDS, computation, grouped, keyOf, kindOf, nodeId, sayKey } from '../../../template_project/.claude/ukit/index/uve-keys.mjs';
import { questionKey } from '../../../template_project/.claude/ukit/index/uve-inflight.mjs';
import { symbolId } from '../../../template_project/.claude/ukit/index/uve-change.mjs';
import { makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';

const RUNNER = { name: 'vitest', version: '3.0.0' }; const A = 'tests/a.test.js'; const B = 'tests/b.test.js';
const test = "import { it } from 'vitest';\nimport { mid } from '../src/mid.js';\nit('works', () => mid);\n"; const CONFIG = '.ukit/storage/test-batches.json';
const declared = (o) => JSON.stringify({ evidenceContracts: { [A]: { allow: { network: 'talks to a stub only' }, externals: { billing: 'v3', mail: 'v1' }, ...o } }, needs: [{ kind: 'service', name: 'db', version: '15', tests: ['tests/a.test.js'] }] });
const FILES = {
  'package.json': '{"name":"keys","type":"module","devDependencies":{"vitest":"3"}}\n', 'yarn.lock': 'a@1\n', 'vitest.config.js': 'export default {};\n',
  'src/leaf.js': 'export const leaf = 1;\n', 'data/rates.json': '1\n', [A]: test, [B]: test, [CONFIG]: declared({}),
  'src/mid.js': "import { readFileSync } from 'node:fs';\nimport kit from 'kit';\nimport { leaf } from './leaf.js';\nexport const mid = () => [kit, leaf, process.env.L2_REGION, readFileSync(new URL('../data/rates.json', import.meta.url), 'utf8')];\n",
  'node_modules/kit/package.json': '{"name":"kit","version":"1.0.0"}\n', 'node_modules/kit/index.js': 'export default 1;\n',
  'tests/fixtures/a.json': '1\n', 'tests/fixtures/b.json': '1\n', 'src/generated/table.js': 'export const t = 1;\n',
};
const had = {}; let home; const open = [];
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-keys-home-')); for (const k of ['HOME', 'USERPROFILE', 'L2_REGION']) had[k] = process.env[k]; Object.assign(process.env, { HOME: home, USERPROFILE: home, L2_REGION: 'eu' }); });
afterAll(() => { while (open.length) open.pop().cleanup(); for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(home, { recursive: true, force: true }); });
const mk = (files = {}) => { const p = makeProject({ ...FILES, ...files }); open.push(p); return p; };
const print = (p, file = A, runner = RUNNER) => { const h = createHasher(p.root); const g = buildGraph(p.root, p.index()); const shared = sharedInputs(p.root, h, runner); return { ...evidenceFingerprint(file, g, h, shared), setup: setupOf(shared, h.runner) }; };
const plan = (p, runner = RUNNER) => { const universe = universeOf(p.root); return buildPlan({ root: p.root, universe, changed: ['src/leaf.js'], index: p.index(), lastEnv: null, runner, impact: nativeProvesAll(universe) }); };
const pass = (p) => { const pl = plan(p); const req = Object.keys(pl.files).filter((f) => pl.files[f].status === 'required'); return recordEvidence(p.root, pl, { runId: 'run-1', fileResults: Object.fromEntries(req.map((f) => [f, { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0 }])) }, req, { runner: RUNNER, index: p.index() }); };
const moved = (a, b) => [...new Set([...Object.keys(a.parts), ...Object.keys(b.parts)])].filter((k) => a.parts[k] !== b.parts[k]).sort();

describe('typed keys', () => {
  it('UVE:545 every input of a pass has a key of a known kind, and the kinds the planner knows are all in use', () => {
    const p = mk(); const { parts, reason } = print(p); expect(reason).toBe(null); const kinds = new Set(Object.keys(parts).map(kindOf)); expect(kinds.has(null)).toBe(false);
    // `test` and `action` name the computation, `symbol` a changed declaration; the rest are inputs of this one test.
    expect([...kinds, 'test', 'action', 'symbol'].sort()).toEqual(Object.keys(KEY_KINDS).sort());
  });

  it.each([
    ['a module', 'src/leaf.js', 'export const leaf = 2;\n', 'module src/leaf.js'], ['a file that is only read', 'data/rates.json', '2\n', 'file data/rates.json'], ['a package', 'node_modules/kit/package.json', '{"name":"kit","version":"1.0.1"}\n', 'package kit'],
    ['one of two external contracts', CONFIG, declared({ externals: { billing: 'v4', mail: 'v1' } }), 'contract billing'], ['the declaration of the test itself', CONFIG, declared({ allow: { network: 'another reason' } }), `contract ${A}`],
    ['one of two fixtures', 'tests/fixtures/b.json', '2\n', 'fixture tests/fixtures/b.json'], ['generated data', 'src/generated/table.js', 'export const t = 2;\n', 'generated data src/generated/table.js'], ['a lock file', 'yarn.lock', 'a@2\n', 'dependency manifest yarn.lock'],
  ])('UVE:545 the planner names %s, and nothing else, as the reason to run a test again', (_n, file, text, said) => {
    const p = mk(); expect(pass(p).written).toBe(2); expect(plan(p).files[A].status).toBe('cached'); p.write(file, text);
    expect(plan(p).files[A]).toMatchObject({ status: 'required', evidence: `inputs changed since run run-1: ${said}` });
  });

  it('UVE:545 a contract is an input of the test it is declared for only', () => {
    const p = mk({ 'src/mid.js': "export { leaf as mid } from './leaf.js';\n" }); pass(p); p.write(CONFIG, declared({ externals: { billing: 'v4', mail: 'v1' } })); const { files } = plan(p);
    expect([files[A].status, files[B].status]).toEqual(['required', 'cached']);
  });

  it('UVE:545 the suite is one input: another way to start the runner changes it and no key of a source', () => {
    const p = mk(); const one = print(p); expect(moved(one, print(p, A, { name: 'vitest', version: '3.0.1' }))).toEqual(['suite:vitest', 'toolchain:runner']);
    expect(moved(one, print(p, A, { name: 'jest', version: '3.0.0' }))).toEqual(['suite:jest', 'suite:vitest', 'toolchain:runner']);
  });

  it('UVE:545 the same file is another input when it is loaded than when it is read', () => {
    const read = mk({ 'src/mid.js': "import { readFileSync } from 'node:fs';\nexport const mid = readFileSync(new URL('./leaf.js', import.meta.url), 'utf8');\n" }); const load = mk({ 'src/mid.js': "export { leaf as mid } from './leaf.js';\n" });
    const has = (p) => Object.keys(print(p).parts).filter((k) => k.endsWith(':src/leaf.js')); expect([has(read), has(load)]).toEqual([['file:src/leaf.js'], ['module:src/leaf.js']]);
  });

  it('UVE:545 many fixtures stay few keys, and a change in one names its folder', () => {
    const many = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`tests/fixtures/${i % 3 ? 'big' : 'odd'}/f${i}.json`, '1\n'])); const p = mk(many); const one = print(p); p.write('tests/fixtures/big/f1.json', '2\n');
    expect(moved(one, print(p))).toEqual(['fixture:tests/fixtures/big/']); expect(Object.keys(one.parts).filter((k) => kindOf(k) === 'fixture').length).toBeLessThan(10);
    expect(Object.keys(grouped({ 'x/a': 1, 'x/b': 2, 'y/a': 3 }, 2))).toEqual(['x/', 'y/']); expect(grouped({ 'x/a': 1 }, 2)).toEqual({ 'x/a': 1 });
  });

  it('UVE:545 a changed declaration has a symbol key, and a key without a kind or an id is refused', () => {
    expect(symbolId('src/a.js', 'Pay.total')).toBe('symbol:src/a.js#Pay.total'); expect(kindOf(symbolId('src/a.js', 'x'))).toBe('symbol');
    expect(() => keyOf('modul', 'x')).toThrow('unknown kind'); expect(() => keyOf('module', '')).toThrow('needs an id'); expect(kindOf('constructor:x')).toBe(null);
    expect(['module:a:b', 'platform:host', 'policy:uve'].map(sayKey)).toEqual(['module a:b', 'platform', 'verification policy']);
  });
});

describe('the name of a computation', () => {
  it('UVE:533 the name stays while the inputs change, the digest does not, and going back gives the old digest', () => {
    const one = computation('pass', keyOf('test', A), { 'module:x': '1', 'file:y': '2' }); const two = computation('pass', keyOf('test', A), { 'module:x': '9', 'file:y': '2' });
    expect([one.id, two.id]).toEqual([`pass(test:${A})`, `pass(test:${A})`]); expect(one.digest).not.toBe(two.digest); expect(one.inputs).toEqual({ 'module:x': '1', 'file:y': '2' });
    expect(computation('pass', keyOf('test', A), { 'file:y': '2', 'module:x': '1' }).digest).toBe(one.digest); // order says nothing
    expect(computation('cases', keyOf('test', A), one.inputs).digest).not.toBe(one.digest); expect(computation('pass', keyOf('test', B), one.inputs).digest).not.toBe(one.digest);
    expect(computation('pass', keyOf('test', A), { 'file:x': '1', 'file:y': '2' }).digest).not.toBe(one.digest);
  });

  it('UVE:533 two questions never share a name, whatever the parts contain', () => {
    const names = [['f', 'a', 'b'], ['f', 'a, b'], ['f', '"a, b"'], ['f', 'a', 'b', 'c'], ['f', 'a, b', 'c'], ['f', 'a', 'b, c'], ['f', 'a)'], ['f', 'a']].map((a) => nodeId(...a)); expect(new Set(names).size).toBe(names.length);
  });

  it('UVE:533 a stored pass lies under the digest of its computation; the tests of one run share one setup, and equal inputs of two tests are two passes', () => {
    const p = mk({ [CONFIG]: '{}' }); const [a, b] = [print(p, A), print(p, B)]; pass(p); expect(fs.readdirSync(evidenceDir(p.root)).sort()).toEqual([`${a.key}.json`, `${b.key}.json`].sort());
    expect(a.setup.id).toBe('setup(suite:vitest@3.0.0)'); expect(b.setup.digest).toBe(a.setup.digest); expect(a.key).not.toBe(b.key);
    p.write('src/leaf.js', 'export const leaf = 2;\n'); const later = print(p); expect([later.setup.id, later.setup.digest, later.key === a.key]).toEqual([a.setup.id, a.setup.digest, false]);
    p.write('src/leaf.js', FILES['src/leaf.js']); expect(print(p).key).toBe(a.key); expect(plan(p).files[A].status).toBe('cached');
    p.write('tests/fixtures/a.json', '3\n'); const other = print(p); expect(other.setup.id).toBe(a.setup.id); expect(other.setup.digest).not.toBe(a.setup.digest); expect(other.key).not.toBe(a.key);
  });

  it('UVE:533 two tests that import each other have the very same inputs and still two passes, and their setup is worked out once', () => {
    const p = mk({ [CONFIG]: '{}', 'src/mid.js': "export { leaf as mid } from './leaf.js';\n", [A]: `import './b.test.js';\n${test}`, [B]: `import './a.test.js';\n${test}` });
    const h = createHasher(p.root); const g = buildGraph(p.root, p.index()); const shared = sharedInputs(p.root, h, RUNNER); const [a, b] = [A, B].map((f) => evidenceFingerprint(f, g, h, shared));
    expect(a.parts).toEqual(b.parts); expect(a.key).toMatch(/^[0-9a-f]{64}$/); expect(a.key).not.toBe(b.key); expect(setupOf(shared, h.runner)).toBe(setupOf(shared, h.runner));
  });

  it('UVE:533 an answer of the native program is shared under the operation, the program and the request', () => {
    const bin = path.join(home, 'program'); fs.writeFileSync(bin, 'x'); const one = questionKey('impact', bin, { a: 1 }); expect(one).toMatch(/^[0-9a-f]{64}$/); expect(questionKey('impact', bin, { a: 1 })).toBe(one);
    expect(new Set([one, questionKey('select', bin, { a: 1 }), questionKey('impact', bin, { a: 2 })]).size).toBe(3); fs.writeFileSync(bin, 'other'); expect(questionKey('impact', bin, { a: 1 })).not.toBe(one); expect(questionKey('impact', path.join(home, 'none'), {})).toBe(null);
  });
});
