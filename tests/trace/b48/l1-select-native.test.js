// Lane 1: who decides that a test may be left out. The native program does; the planner applies its answer and, without one,
// runs everything. Real project trees, the shipped planner and recorder, the built program.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getNativeCapabilities } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { buildPlan, canonical, evidenceDir, integrityKeyPath, integrityOf, readEvidence, recordEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { BASIC, makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const ENGINE = fileURLToPath(new URL('../../../template_project/.claude/ukit/index/', import.meta.url)); const BIN = resolveHostBinary(); const able = (await getNativeCapabilities({ env: { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: BIN ?? 'none' } })).includes('select');
const NAMES = ['HOME', 'USERPROFILE', 'UKIT_NATIVE', 'UKIT_NATIVE_BIN']; const had = Object.fromEntries(NAMES.map((k) => [k, process.env[k]])); let home; const open = [];
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-home-')); Object.assign(process.env, { HOME: home, USERPROFILE: home }); });
afterEach(() => { while (open.length) open.pop().cleanup(); });
afterAll(() => { for (const [k, v] of Object.entries(had)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(home, { recursive: true, force: true }); });

const RUNNER = { name: 'vitest', version: '3.0.0' }; const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((n) => `tests/${n}.test.js`);
const mk = (files = {}) => { const p = makeProject({ 'package.json': '{"type":"module"}\n', 'yarn.lock': 'a@1\n', 'vitest.config.js': 'export default {};\n', ...BASIC, ...files }); open.push(p); return p; };
function plan(p, { bin = BIN, off = false, build = buildPlan, ...more } = {}) {
  // The fixture notes the environment of the last passing run through this repo's own engine, which believes the real program only.
  Object.assign(process.env, { UKIT_NATIVE: '1', UKIT_NATIVE_BIN: BIN }); const universe = universeOf(p.root); const index = p.index();
  process.env.UKIT_NATIVE = off ? '0' : '1'; process.env.UKIT_NATIVE_BIN = bin;
  return build({ root: p.root, universe, changed: ['src/leaf.js'], index, lastEnv: null, runner: RUNNER, impact: nativeProvesAll(universe), ...more });
}
const statuses = (pl) => Object.fromEntries(Object.entries(pl.files).map(([f, r]) => [f, r.status]));
function pass(p) { const pl = plan(p); const ran = Object.keys(pl.files).filter((f) => pl.files[f].status === 'required'); const ok = { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0 };
  const r = recordEvidence(p.root, pl, { runId: 'run-1', fileResults: Object.fromEntries(ran.map((f) => [f, ok])) }, ran, { runner: RUNNER, index: p.index() }); expect(r.written).toBe(ran.length); return pl; }
/** A program that passes every request on and changes the answer of `select` with the given function body. */
function standIn(p, body) {
  const js = path.join(p.root, '.ukit', 'stand-in.mjs'); const sh = path.join(p.root, '.ukit', 'stand-in'); fs.mkdirSync(path.dirname(js), { recursive: true });
  fs.writeFileSync(js, `import fs from 'node:fs'; import { spawnSync } from 'node:child_process';\nconst input = fs.readFileSync(0, 'utf8'); const q = JSON.parse(input); const a = JSON.parse(spawnSync(${JSON.stringify(BIN)}, [], { input, encoding: 'utf8', timeout: 20000 }).stdout);\nif (q.op === 'select') { ${body} }\nprocess.stdout.write(JSON.stringify(a));\n`);
  fs.writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}"\n`, { mode: 0o755 }); return sh;
}
/** The engine believes only a program it was delivered with, so the stand-in is delivered: a copy of the engine whose manifest names it. */
async function delivered(p, body) {
  const bin = standIn(p, body); const at = path.join(p.root, '.ukit', 'engine'); fs.cpSync(ENGINE, path.join(at, 'index'), { recursive: true }); fs.mkdirSync(path.join(at, 'native'));
  fs.writeFileSync(path.join(at, 'native', 'manifest.json'), JSON.stringify({ sha256: crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex') }));
  return { bin, build: (await import(pathToFileURL(path.join(at, 'index', 'uve.mjs')).href)).buildPlan };
}

describe.skipIf(!able)('the native program classifies every test', () => {
  it('UVE:221 UVE:510 the three classes come from the native answer: reached tests run, a valid stored pass stands for them, untouched tests are left out', () => {
    const p = mk(); const first = pass(p); expect(first.selector).toEqual({ backend: 'native', reason: null });
    expect(statuses(first)).toEqual({ [A]: 'required', [B]: 'required', [C]: 'unaffected', [D]: 'unaffected' });
    expect(first.files[B].reasons[0]).toBe('imports (transitively) src/mid.js: tests/b.test.js -> src/top.js -> src/mid.js; references "leaf.js" as text (src/leaf.js) in src/mid.js');
    expect(statuses(plan(p))).toEqual({ [A]: 'cached', [B]: 'cached', [C]: 'unaffected', [D]: 'unaffected' });
  });

  it.skipIf(process.platform === 'win32')('UVE:221 UVE:504 the planner has no opinion of its own: when the native answer differs, the plan is the native answer', async () => {
    const p = mk(); pass(p);
    const careful = plan(p, await delivered(p, "for (const t of a.tests) { t.class = 'required'; t.why = t.chain ? 'reached' : 'not-proven'; delete t.run; }"));
    expect(new Set(Object.values(statuses(careful)))).toEqual(new Set(['required'])); expect(careful.selector.backend).toBe('native');
    // The other way round: only the native answer makes `c` a test that has to run, although no import leads there.
    const q = mk(); pass(q); const other = plan(q, await delivered(q, `const c = q.tests.findIndex((t) => q.names[t.node] === '${C}'); a.tests[c] = { class: 'required', why: 'not-proven' };`));
    expect(statuses(other)).toEqual({ [A]: 'cached', [B]: 'cached', [C]: 'required', [D]: 'unaffected' });
  });

  it.skipIf(process.platform === 'win32')('UVE:221 UVE-P2:L477 a program that UKIT_NATIVE_BIN names but the engine was not delivered with selects nothing: every test runs', () => {
    const p = mk(); pass(p); const says = "for (const t of a.tests) { t.class = 'unaffected'; t.why = 'not-reached'; }"; const pl = plan(p, { bin: standIn(p, says) });
    expect(new Set(Object.values(statuses(pl)))).toEqual(new Set(['required'])); expect(pl.selector).toEqual({ backend: null, reason: 'UKIT_NATIVE_BIN names a binary that was not delivered with this engine' });
  });

  it('UVE:510 UVE:221 without the native answer nothing is selected in its place: every test runs, whatever the portable analysis or the evidence store says', () => {
    const p = mk(); pass(p); expect(Object.values(statuses(plan(p)))).toContain('cached');
    for (const o of [{ off: true }, { bin: path.join(p.root, 'gone') }]) {
      const pl = plan(p, o); expect(pl.selector.backend).toBe(null); expect(pl.selector.reason).toBeTruthy();
      expect(Object.entries(statuses(pl)).filter(([, s]) => s !== 'required')).toEqual([]); expect(Object.values(pl.files).every((r) => r.reasons[0] === 'native-unavailable')).toBe(true);
    }
    const portable = { ...nativeProvesAll(universeOf(p.root)), backend: 'js', authority: 'js-fallback-conservative' };
    const pl = plan(p, { off: true, impact: portable }); expect(new Set(Object.values(statuses(pl)))).toEqual(new Set(['required']));
    // The native selection does not take the word of the portable analysis either: it proves no test unaffected.
    const mixed = plan(p, { impact: portable }); expect([mixed.files[C].status, mixed.files[D].status]).toEqual(['required', 'required']);
  });

  it('UVE:221 a link that no import shows is part of the question: a change in the file that writes a generated one reaches the tests of the generated one', () => {
    const p = mk({ 'src/out.js': '// @generated\nexport const out = 1;\n', 'tools/write.js': "export const target = 'out.js';\n", [C]: "import { out } from '../src/out.js';\n" });
    const pl = plan(p, { changed: ['tools/write.js'] }); expect(statuses(pl)).toEqual({ [A]: 'unaffected', [B]: 'unaffected', [C]: 'required', [D]: 'unaffected' }); expect(pl.files[C].reasons.join()).toContain('names a generated file');
  });

  it.skipIf(process.platform === 'win32')('UVE:221 the question says whether the impact answer is certain', async () => {
    const p = mk(); const own = await delivered(p, "for (const t of a.tests) { t.class = q.certain ? 'unaffected' : 'required'; t.why = 'not-proven'; }");
    expect(statuses(plan(p, own))).toMatchObject({ [C]: 'unaffected', [D]: 'unaffected' });
    const impact = { ...nativeProvesAll(universeOf(p.root)), uncertain: true }; expect(statuses(plan(p, { ...own, impact }))).toMatchObject({ [C]: 'required', [D]: 'required' });
  });

  it('UVE:221 a test the change reaches through something its key does not cover is never served from the store', () => {
    const p = mk({ [C]: "import { other } from '../src/other.js';\nconst name = 'leaf.js';\n" }); pass(p); const row = plan(p).files[C];
    expect(row.status).toBe('required'); expect(row.reasons[0]).toContain('not cacheable: linked via non-import-closure seed (references "leaf.js" as text');
    const q = mk({ 'src/leaf.js': 'export const leaf = 1;\n// changed\n' }); q.write(A, `${BASIC[A]}// edited\n`); expect(plan(q, { changed: ['src/leaf.js', A] }).files[A].evidence).toBe('not reusable: test file changed');
  });
});

describe.skipIf(!able)('a stored pass is believed by the native program only when this install wrote it for these inputs', () => {
  const resigned = (rec) => { const { integrity, ...body } = rec; return { ...body, integrity: integrityOf(body) }; }; // eslint-disable-line no-unused-vars
  const CHANGES = {
    'schema-mismatch': (r) => resigned({ ...r, schema: 99 }),
    'integrity-mismatch': (r) => ({ ...r, receipt: { ...r.receipt, resultCount: 50 } }),
    'legacy-integrity': (r) => ({ ...r, integrity: crypto.createHash('sha256').update(canonical(r)).digest('hex') }),
    'key-mismatch': (r) => resigned({ ...r, key: 'f'.repeat(64) }),
    'not-pass': (r) => resigned({ ...r, result: 'fail' }),
    'receipt-missing-or-partial': (r) => resigned({ ...r, receipt: { ...r.receipt, exitCode: 1 } }),
    'other-project': (r) => resigned({ ...r, receipt: { ...r.receipt, projectId: 'someone-else' } }),
    expired: (r) => resigned({ ...r, createdAt: '2020-01-01T00:00:00.000Z' }),
    unparseable: () => 'not a record',
  };
  it.each(Object.keys(CHANGES))('UVE:221 UVE:504 %s: the test runs again and the reason is the one the store reader gives', (reason) => {
    const p = mk(); const { key } = pass(p).files[A]; expect(plan(p).files[A].status).toBe('cached');
    const file = path.join(evidenceDir(p.root), `${key}.json`); const next = CHANGES[reason](JSON.parse(fs.readFileSync(file, 'utf8'))); fs.writeFileSync(file, typeof next === 'string' ? next : JSON.stringify(next));
    const log = []; const row = plan(p, { evidenceLog: log }).files[A]; expect(row.status).toBe('required'); expect(log).toEqual([{ key, reason }]); expect(row.evidence).toContain(reason === 'expired' ? 'evidence expired' : `evidence rejected: ${reason}`);
    expect(readEvidence(p.root, key)).toEqual({ ok: false, reason });
  });

  it('UVE:221 a rewritten but equal record still counts, more than one partial receipt and a missing secret do not', () => {
    const p = mk(); const { key } = pass(p).files[A]; const file = path.join(evidenceDir(p.root), `${key}.json`); const rec = JSON.parse(fs.readFileSync(file, 'utf8')); const status = () => plan(p).files[A].status;
    fs.writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(rec).reverse()), null, 2)}\n`); expect(status()).toBe('cached'); // the signature covers the contents, not the layout
    for (const receipt of [{ ...rec.receipt, partial: true }, { ...rec.receipt, resultCount: 0 }, { ...rec.receipt, runId: '' }]) { fs.writeFileSync(file, JSON.stringify(resigned({ ...rec, receipt }))); expect(status()).toBe('required'); }
    fs.writeFileSync(file, JSON.stringify(resigned({ ...rec, createdAt: 'x' }))); expect(status()).toBe('required'); expect(readEvidence(p.root, key).reason).toBe('expired'); // a date nobody can read
    fs.writeFileSync(file, JSON.stringify(rec)); expect(status()).toBe('cached');
    const secret = fs.readFileSync(integrityKeyPath(), 'utf8'); fs.writeFileSync(integrityKeyPath(), 'short\n'); try { expect(status()).toBe('required'); } finally { fs.writeFileSync(integrityKeyPath(), secret); }
    expect(status()).toBe('cached');
  });

  it.skipIf(process.platform === 'win32')('UVE:221 a store behind a link proves nothing', () => {
    const p = mk(); const { key } = pass(p).files[A]; const dir = evidenceDir(p.root); const away = path.join(p.root, 'away'); fs.renameSync(dir, away); fs.symlinkSync(away, dir);
    const log = []; expect(plan(p, { evidenceLog: log }).files[A].status).toBe('required'); expect(log.find((l) => l.key === key)).toEqual({ key, reason: 'unsafe-store' });
  });
});
