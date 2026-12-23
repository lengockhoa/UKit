// Who computes what follows from the import rows. The rows are fixed; a stand-in in front of the real native program changes one
// answer at a time, and the evidence keys, the reverse dependencies and the selection have to follow that answer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';
import { deliverBinary, resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { REPO } from '../b27/_uve-fixture.js';

const real = resolveHostBinary();
const A = 'tests/a.test.js'; const B = 'tests/b.test.js'; const KIT = 'tests/kit.test.js';
const FILES = {
  'package.json': '{"type":"module"}\n', 'vitest.config.js': "import './setup.js';\nexport default {};\n", 'setup.js': 'export {};\n', 'deep.js': 'export {};\n',
  'src/leaf.js': 'export const leaf = 1;\n', 'src/mid.js': "export * from './leaf.js';\n", 'src/other.js': 'export const other = 1;\n',
  [KIT]: 'export const kit = 1;\n', [A]: "import { leaf } from '../src/mid.js';\n", [B]: "import { kit } from './kit.test.js';\nimport { other } from '../src/other.js';\n",
};
// `change` gets the request and the true answer, and returns the answer the caller sees
const STAND_IN = (bin, dir) => `#!/usr/bin/env node
const fs = require('node:fs'); const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2); const input = args.length ? '' : fs.readFileSync(0, 'utf8');
const r = spawnSync(${JSON.stringify(bin)}, args, { input, encoding: 'utf8', timeout: 20000, maxBuffer: 1 << 26 });
let out = r.stdout; const file = ${JSON.stringify(path.join(dir, 'change.cjs'))};
if (input && fs.existsSync(file)) out = JSON.stringify(require(file)(JSON.parse(input), JSON.parse(out))) + '\\n';
fs.writeSync(1, out); process.exitCode = r.status;
`;

describe.skipIf(!real || process.platform === 'win32')('division between the import rows and what is computed from them', () => { // the stand-in is a script
  let dir; let uve; let native; let p; let index; let saved;
  const answer = (body) => { const f = path.join(dir, 'change.cjs'); if (body) fs.writeFileSync(f, `module.exports = (q, a) => { ${body} return a; };\n`); else fs.rmSync(f, { force: true }); native.resetNativeBackendCache(); };
  const plan = (...changed) => { const universe = universeOf(p.root); return uve.buildPlan({ root: p.root, universe, changed, index, lastEnv: null, runner: { name: 'vitest', version: '3.0.0' }, impact: nativeProvesAll(universe) }); };
  const states = (pl) => Object.fromEntries([A, B, KIT].map((f) => [f, pl.files[f].status]));
  const key = (file) => { const hasher = uve.createHasher(p.root); return uve.evidenceFingerprint(file, uve.buildGraph(p.root, index), hasher, uve.sharedInputs(p.root, hasher, { name: 'vitest', version: '3.0.0' })); };
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'division-')); const engine = path.join(dir, '.claude', 'ukit'); const bin = path.join(dir, 'stand-in');
    fs.cpSync(path.join(REPO, 'template_project/.claude/ukit'), engine, { recursive: true }); fs.writeFileSync(bin, STAND_IN(real, dir), { mode: 0o755 }); deliverBinary(engine, bin);
    saved = { UKIT_NATIVE: process.env.UKIT_NATIVE, UKIT_NATIVE_BIN: process.env.UKIT_NATIVE_BIN }; Object.assign(process.env, { UKIT_NATIVE: '1', UKIT_NATIVE_BIN: bin });
    uve = await import(pathToFileURL(path.join(engine, 'index/uve.mjs')).href); native = await import(pathToFileURL(path.join(engine, 'index/lib/native.mjs')).href);
    p = makeProject(FILES); index = p.index(); index.imports.push({ from: 'setup.js', to: './deep.js', kind: 'import' }); // in the rows only: a name in the text would lead there too
    uve.recordEnvironment(p.root, universeOf(p.root), { index, runner: { name: 'vitest', version: '3.0.0' } });
  }, 60_000);
  afterAll(() => { for (const [k, v] of Object.entries(saved ?? {})) if (v === undefined) delete process.env[k]; else process.env[k] = v; p?.cleanup(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });
  beforeEach(() => answer(null));

  it('UVE:507 UVE-P2:L683 dependency closure: a test\'s evidence key covers exactly the files the native program names, for the same import rows', () => {
    const leaf = 'src/leaf.js'; const text = FILES[leaf]; const edited = () => { p.write(leaf, `${text}// x\n`); try { return key(A).key; } finally { p.write(leaf, text); } };
    const before = key(A); expect(before.key).toMatch(/^[0-9a-f]{64}$/); expect(edited()).not.toBe(before.key); // through src/mid.js
    // the program leaves the last file of every list out: the key no longer sees an edit of it
    answer("if (q.op === 'closure' && !q.back) a.files = a.files.map((l) => (l.length > 2 ? l.slice(0, -1) : l));");
    const short = key(A).key; expect(short).toMatch(/^[0-9a-f]{64}$/); expect(short).not.toBe(before.key); expect(edited()).toBe(short);
  });

  it('UVE:507 UVE-P2:L683 reverse dependencies: whether a changed test reaches another test, and which files the runner loads for all, is the native answer', () => {
    expect(states(plan(KIT))).toEqual({ [A]: 'unaffected', [B]: 'required', [KIT]: 'required' });
    answer("if (q.op === 'closure' && q.back) { a.files = q.starts; a.from = q.starts; }"); // nothing depends on anything
    expect(states(plan(KIT))).toEqual({ [A]: 'unaffected', [B]: 'unaffected', [KIT]: 'required' });
    answer(null); expect(JSON.stringify(plan('deep.js').forcedAll)).toMatch(/loaded by the test runner/); // setup.js -> deep.js
    answer("if (q.op === 'closure' && !q.back) a.files = q.starts;"); expect(JSON.stringify(plan('deep.js').forcedAll) ?? '').not.toMatch(/loaded by the test runner/);
  });

  it('UVE:507 UVE-P2:L683 selection: which test is left out is the native answer, in both directions', () => {
    expect(states(plan('src/leaf.js'))).toEqual({ [A]: 'required', [B]: 'unaffected', [KIT]: 'unaffected' });
    answer("if (q.op === 'select') { const [x, y] = [a.tests[0], a.tests[1]]; a.tests[0] = { ...y, node: x.node }; a.tests[1] = { ...x, node: y.node }; }");
    expect(states(plan('src/leaf.js'))).toEqual({ [A]: 'unaffected', [B]: 'required', [KIT]: 'unaffected' });
    // the program withholds its proof for a test the change does not reach: that test runs, whatever the rows say
    answer("if (q.op === 'select') a.tests = a.tests.map((t, i) => (q.names[q.tests[i].node] === 'tests/b.test.js' ? { ...t, class: 'required', why: 'not-proven' } : t));");
    expect(states(plan('src/leaf.js'))).toEqual({ [A]: 'required', [B]: 'required', [KIT]: 'unaffected' });
  });

  it.each(['closure', 'select'])('UVE:507 UVE-P2:L683 without a native answer to `%s` no JavaScript takes the decision over: every test runs', (op) => {
    answer(`if (q.op === '${op}') return { ok: false, protocol: a.protocol, error: { code: 'graph', message: 'no' } };`);
    for (const changed of ['src/leaf.js', KIT, B]) expect(states(plan(changed)), changed).toEqual({ [A]: 'required', [B]: 'required', [KIT]: 'required' });
    if (op === 'closure') { // only the question who depends on the changed test is refused
      answer("if (q.op === 'closure' && q.back) return { ok: false, protocol: a.protocol, error: { code: 'graph', message: 'no' } };");
      expect(states(plan(KIT))).toEqual({ [A]: 'required', [B]: 'required', [KIT]: 'required' });
      answer("if (q.op === 'closure') return { ok: false, protocol: a.protocol, error: { code: 'graph', message: 'no' } };");
    }
    if (op === 'closure') expect(key(A)).toMatchObject({ key: null, reason: expect.stringMatching(/^native-unavailable/) });
  });
});
