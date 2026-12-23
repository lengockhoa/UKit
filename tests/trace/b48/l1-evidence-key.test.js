// Lane 1: what a stored PASS is bound to. Real project trees on disk, the shipped planner, recorder and reader.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildGraph, buildPlan, evidenceDir, evidenceFingerprint, createHasher, sharedInputs, recordEvidence, EVIDENCE_MAX_AGE_MS, integrityOf } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const open = []; const undo = [];
let home;
const FILES = {
  'package.json': '{"name":"ev","type":"module","devDependencies":{"vitest":"1"}}\n', 'yarn.lock': 'a@1\n', 'vitest.config.js': 'export default {};\n',
  'src/leaf.js': 'export const leaf = 1;\n', 'src/mid.js': "import { leaf } from './leaf.js';\nexport const mid = leaf;\n",
  'tests/a.test.js': "import { it } from 'vitest';\nimport { mid } from '../src/mid.js';\nit('works', () => mid);\n",
};
function mk(files = {}) {
  if (!home) { home = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-home-')); const had = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }; Object.assign(process.env, { HOME: home, USERPROFILE: home }); undo.push(() => { for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(home, { recursive: true, force: true }); home = null; }); }
  const p = makeProject({ ...FILES, ...files }); open.push(p); return p;
}
afterEach(() => { while (open.length) open.pop().cleanup(); while (undo.length) undo.pop()(); });
const setProcess = (k, v) => { const d = Object.getOwnPropertyDescriptor(process, k); Object.defineProperty(process, k, { ...d, value: v }); undo.push(() => Object.defineProperty(process, k, d)); };
const setEnv = (k, v) => { const had = process.env[k]; process.env[k] = v; undo.push(() => { if (had === undefined) delete process.env[k]; else process.env[k] = had; }); };
const RUNNER = { name: 'vitest', version: '3.0.0' };
// src/leaf.js is the uncommitted change under verification: every test that reaches it is a reuse candidate.
const plan = (p, runner = RUNNER, extra = {}) => { const universe = universeOf(p.root); return buildPlan({ root: p.root, universe, changed: ['src/leaf.js'], index: p.index(), lastEnv: null, runner, impact: nativeProvesAll(universe), ...extra }); };
function pass(p, runner = RUNNER, runId = 'run-1') {
  const pl = plan(p, runner); const req = Object.keys(pl.files).filter((f) => pl.files[f].status === 'required');
  return recordEvidence(p.root, pl, { runId, fileResults: Object.fromEntries(req.map((f) => [f, { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0 }])) }, req, { runner, index: p.index() });
}
const T = 'tests/a.test.js';
const cachedThen = (p, change, runner) => {
  expect(pass(p).written).toBe(1);
  expect(plan(p).files[T].status).toBe('cached');
  change();
  const f = plan(p, runner).files[T];
  expect(f.status).toBe('required');
  return f.evidence;
};

describe('fingerprint inputs', () => {
  it('UVE:243 every production source in the closure is an input, and a module it only names by package path never hides', () => {
    const p = mk();
    expect(cachedThen(p, () => p.write('src/leaf.js', 'export const leaf = 2;\n'))).toBe('inputs changed since run run-1: source src/leaf.js');
    const q = mk();
    // An alias import has no file edge: the closure is unknown, so nothing is reused.
    q.write(T, `import '#internal/leaf';\n${FILES[T]}`);
    expect(pass(q).written).toBe(0);
    expect(plan(q).files[T].evidence).toBe('not reusable: import "#internal/leaf" in tests/a.test.js is no known file or package');
  });
  it.each([['Python', 'pkg/calc.py', 'tests/test_calc.py', 'pyproject.toml'], ['Rust', 'src/lib.rs', 'tests/calc.rs', 'Cargo.toml']])('UVE:243 %s sources have no import edge, so every one of them is an input', (_n, source, file, manifest) => {
    const p = mk({ [manifest]: '\n', [source]: '# one\n', [file]: '# a test\n' });
    const print = () => { const h = createHasher(p.root); const index = p.index(); return evidenceFingerprint(file, buildGraph(p.root, index), h, sharedInputs(p.root, h, RUNNER)); };
    const before = print(); expect(before.parts).toHaveProperty([`source ${source}`]);
    p.write(source, '# two\n'); const after = print();
    expect(after.key).not.toBe(before.key);
    expect(Object.keys(before.parts).filter((k) => before.parts[k] !== after.parts[k])).toEqual([`source ${source}`]);
  });
  it('UVE:243 a linked workspace package is project source the lockfile does not pin, so it blocks reuse', () => {
    const p = mk({ 'packages/kit/package.json': '{"name":"kit","version":"1.0.0"}\n', 'packages/kit/index.js': 'export const k = 1;\n' });
    p.write(T, `import 'kit';\n${FILES[T]}`);
    fs.mkdirSync(path.join(p.root, 'node_modules'));
    fs.symlinkSync(path.join(p.root, 'packages', 'kit'), path.join(p.root, 'node_modules', 'kit'), 'junction');
    expect(pass(p).written).toBe(0);
    expect(plan(p).files[T].evidence).toMatch(/not reusable: import "kit" is a linked workspace package/);
  });
  it.each([
    ['a nested fixture', 'packages/x/__fixtures__/in.json', 'shared fixtures'],
    ['a snapshot fixture', 'src/testdata/rows.csv', 'shared fixtures'],
    ['generated test data', 'src/generated/table.js', 'generated data'],
  ])('UVE:244 %s is an input', (_n, file, label) => {
    const p = mk({ [file]: '1\n' });
    expect(cachedThen(p, () => p.write(file, '2\n'))).toBe(`inputs changed since run run-1: ${label}`);
  });
  it('UVE:245 the exact runtime, runner and interpreter versions are inputs', () => {
    const p = mk();
    expect(cachedThen(p, () => {}, { name: 'vitest', version: '3.0.1' })).toBe('inputs changed since run run-1: runner, toolchain runner');
    // A patch release of the runtime: same major, same ABI, still another toolchain.
    setProcess('versions', { ...process.versions, node: `${process.versions.node}-other` });
    expect(plan(p).files[T].evidence).toBe('inputs changed since run run-1: toolchain node');
  });
  it.skipIf(process.platform === 'win32')('UVE:245 the compiler of a Rust project and the interpreter of a Python project are inputs', () => {
    const p = mk({ 'Cargo.toml': '[package]\nname = "x"\n', 'pyproject.toml': '[project]\nname = "x"\n' });
    const bin = path.join(p.root, 'node_modules', '.bin'); fs.mkdirSync(bin, { recursive: true });
    const tool = (n, v) => { fs.writeFileSync(path.join(bin, n), `#!/bin/sh\necho "${n} ${v}"\n`, { mode: 0o755 }); };
    tool('rustc', '1.0.0'); tool('python3', '3.1.0');
    setEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
    pass(p);
    const last = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/uve/latest', fs.readdirSync(path.join(p.root, '.ukit/storage/uve/latest'))[0]), 'utf8'));
    expect(Object.keys(last.parts)).toEqual(expect.arrayContaining(['toolchain rustc', 'toolchain python']));
    const q = mk({ 'Cargo.toml': '[package]\nname = "x"\n', 'pyproject.toml': '[project]\nname = "x"\n' });
    tool('rustc', '1.0.1'); pass(q);
    const other = JSON.parse(fs.readFileSync(path.join(q.root, '.ukit/storage/uve/latest', fs.readdirSync(path.join(q.root, '.ukit/storage/uve/latest'))[0]), 'utf8'));
    expect(Object.keys(last.parts).filter((k) => last.parts[k] !== other.parts[k])).toEqual(['toolchain rustc']);
  });
  it('UVE:247 the environment a test reads and the platform it ran on are inputs; unrelated variables are not', () => {
    const p = mk({ 'src/mid.js': "import { leaf } from './leaf.js';\nexport const mid = process.env.L1_REGION ? leaf : 0;\n" });
    setEnv('L1_REGION', 'eu'); setEnv('L1_UNRELATED', '1');
    const why = cachedThen(p, () => { setEnv('L1_UNRELATED', '2'); expect(plan(p).files[T].status).toBe('cached'); setEnv('L1_REGION', 'us'); });
    expect(why).toBe('inputs changed since run run-1: environment L1_REGION');
    setEnv('L1_REGION', 'eu'); expect(plan(p).files[T].status).toBe('cached');
    setEnv('TZ', 'Pacific/Apia'); expect(plan(p).files[T].evidence).toBe('inputs changed since run run-1: environment TZ');
  });
  it('UVE:252 a pass is not reused on another operating system, architecture or native ABI', () => {
    const p = mk(); expect(pass(p).written).toBe(1); expect(plan(p).files[T].status).toBe('cached');
    setEnv('UKIT_NATIVE_BIN', resolveHostBinary()); // every platform has its own program; here this one answers for all of them
    for (const [k, v] of [['platform', process.platform === 'linux' ? 'darwin' : 'linux'], ['arch', process.arch === 'x64' ? 'arm64' : 'x64'], ['versions', { ...process.versions, modules: '1' }]]) {
      const d = Object.getOwnPropertyDescriptor(process, k);
      Object.defineProperty(process, k, { ...d, value: v });
      let f; let recorded;
      try { f = plan(p).files[T]; recorded = buildPlan({ root: p.root, universe: [T], changed: ['src/leaf.js'], index: p.index(), runner: RUNNER, impact: nativeProvesAll([T]) }).forcedAll; } finally { Object.defineProperty(process, k, d); }
      expect(f.status, k).toBe('required');
      expect(f.evidence, k).toMatch(/^inputs changed since run run-1: .*platform/);
      expect(recorded[0], k).toMatch(/^environment-changed/); // the store also remembers where it was last used
    }
    expect(plan(p).files[T].status).toBe('cached');
  });
});

describe('what may be reused at all', () => {
  const state = [
    ['network', "import http from 'node:http';\nexport const x = http;\n"], ['network', "export const x = () => fetch('/x');\n"], ['process', "import { spawn } from 'node:child_process';\nexport const x = spawn;\n"],
    ['filesystem', "import fs from 'node:fs';\nexport const x = fs;\n"], ['clock', 'export const x = () => Date.now();\n'], ['randomness', 'export const x = () => Math.random();\n'],
    ['host', "import os from 'node:os';\nexport const x = () => os.hostname();\n"], ['environment', 'export const x = { ...process.env };\n'],
  ];
  it.each(state)('UVE:250 a test that reaches %s through its sources is never recorded or reused (%#)', (cls, src) => {
    const p = mk({ 'src/outside.js': src, 'src/mid.js': "import { leaf } from './leaf.js';\nimport { x } from './outside.js';\nexport const mid = [leaf, x];\n" });
    expect(pass(p).written).toBe(0);
    expect(fs.existsSync(evidenceDir(p.root)) ? fs.readdirSync(evidenceDir(p.root)) : []).toEqual([]);
    const f = plan(p).files[T];
    expect(f.status).toBe('required');
    expect(f.evidence).toMatch(new RegExp(`^not reusable: .*${cls}|^not reusable: starts a child process`));
  });
  const NET = { 'src/mid.js': "import { leaf } from './leaf.js';\nexport const mid = () => fetch('http://stub/' + leaf);\n" };
  const contract = (p, c) => p.write('.ukit/storage/test-batches.json', JSON.stringify({ evidenceContracts: { [T]: c } }));
  it('UVE:249 a declared, versioned external contract makes the test reusable and is itself an input', () => {
    const p = mk(NET);
    contract(p, { allow: { network: 'only talks to the pinned stub' }, externals: { billing: 'v3' } });
    expect(cachedThen(p, () => contract(p, { allow: { network: 'only talks to the pinned stub' }, externals: { billing: 'v4' } }))).toBe('inputs changed since run run-1: external contract');
  });
  it('UVE:249 a contract without a justification, a version or its inputs justifies nothing', () => {
    const p = mk(NET);
    for (const [c, why] of [[{ externals: { billing: 'v3' } }, /depends on network/], [{ allow: { network: ' ' }, externals: { billing: 'v3' } }, /depends on network/], [{ allow: { network: 'stub' } }, /no versioned external contract/]]) {
      contract(p, c); expect(pass(p).written).toBe(0); expect(plan(p).files[T].evidence).toMatch(why);
    }
    const q = mk({ 'src/mid.js': "import fs from 'node:fs';\nimport { leaf } from './leaf.js';\nexport const mid = () => fs.readFileSync('data/prices.json') + leaf;\n", 'data/prices.json': '1' });
    contract(q, { allow: { filesystem: 'reads the price table' } });
    expect(plan(q).files[T].evidence).toMatch(/no inputs are declared/);
    contract(q, { allow: { filesystem: 'reads the price table' }, inputs: ['data/prices.json'] });
    expect(cachedThen(q, () => q.write('data/prices.json', '2'))).toBe('inputs changed since run run-1: declared input data/prices.json');
  });
});

describe('invalidation and explanation', () => {
  it.each([
    ['a runner config', 'vitest.config.js', 'config vitest.config.js'], ['a nested package manifest', 'packages/x/package.json', 'dependency manifest packages/x/package.json'],
    ['a nested lockfile', 'packages/x/pnpm-lock.yaml', 'dependency manifest packages/x/pnpm-lock.yaml'], ['a pytest config', 'pytest.ini', 'config pytest.ini'],
    ['a test setup file', 'config/setupTests.js', 'config config/setupTests.js'], ['a shared fixture', 'tests/fixtures/a.json', 'shared fixtures'],
  ])('UVE:257 %s that changed invalidates the stored pass', (_n, file, label) => {
    const p = mk({ [file]: '// 1\n' });
    expect(cachedThen(p, () => p.write(file, '// 2\n'))).toContain(label);
  });
  it('UVE:257 an upgraded installed package invalidates the pass even when no manifest moved', () => {
    const p = mk({ 'node_modules/vitest/package.json': '{"name":"vitest","version":"1.0.0"}' });
    expect(cachedThen(p, () => p.write('node_modules/vitest/package.json', '{"name":"vitest","version":"1.0.1"}'))).toBe('inputs changed since run run-1: package vitest');
  });
  it('UVE:258 a correctly signed record of another store schema is refused, not guessed at', () => {
    const p = mk(); pass(p);
    const [name] = fs.readdirSync(evidenceDir(p.root)); const file = path.join(evidenceDir(p.root), name);
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [schema, status, evidence] of [[rec.schema, 'cached', /^fingerprint /], [rec.schema + 1, 'required', /^evidence rejected: schema-mismatch$/], [undefined, 'required', /^evidence rejected: schema-mismatch$/]]) {
      const other = { ...rec, schema }; fs.writeFileSync(file, JSON.stringify({ ...other, integrity: integrityOf(other) }));
      expect(plan(p).files[T]).toMatchObject({ status, evidence: expect.stringMatching(evidence) });
    }
  });
  it('UVE:256 a miss names its cause: never recorded, deleted, expired, rejected or changed inputs', () => {
    const p = mk();
    expect(plan(p).files[T].evidence).toBe('no evidence: no earlier pass of this test is recorded');
    pass(p);
    const [name] = fs.readdirSync(evidenceDir(p.root)); const file = path.join(evidenceDir(p.root), name);
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    const sign = (o) => { const r = { ...rec, ...o }; fs.writeFileSync(file, JSON.stringify({ ...r, integrity: integrityOf(r) })); };
    sign({ createdAt: new Date(Date.now() - EVIDENCE_MAX_AGE_MS + 60_000).toISOString() }); expect(plan(p).files[T].status).toBe('cached');
    sign({ createdAt: new Date(Date.now() - EVIDENCE_MAX_AGE_MS - 60_000).toISOString() }); expect(plan(p).files[T]).toMatchObject({ status: 'required', evidence: 'evidence expired: older than 30 days' });
    fs.writeFileSync(file, JSON.stringify({ ...rec, durationMs: 1 })); expect(plan(p).files[T]).toMatchObject({ status: 'required', evidence: 'evidence rejected: integrity-mismatch' });
    fs.rmSync(file); expect(plan(p).files[T].evidence).toBe('evidence missing: the record of run run-1 was deleted or pruned');
    p.write('src/mid.js', `${FILES['src/mid.js']}// edited\n`); expect(plan(p).files[T].evidence).toBe('inputs changed since run run-1: source src/mid.js');
  });
});
