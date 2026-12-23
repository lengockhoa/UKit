// The evidence store through the shipped CLI: real vitest runs in a throwaway repo, an open reuse gate, two processes at a time.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { evaluateGate } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { goodResults, writeShadow } from '../../helpers/uveGateLedger.mjs';
import { REPO, sh } from '../b27/_uve-fixture.js';
import { project, texts } from './l1-kit.js';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const A = 'tests/a.test.js'; const B = 'tests/b.test.js';
const test = (dep, value = 1) => `import { it, expect } from 'vitest';\nimport { ${dep} } from '../src/${dep}.js';\nit('adds up', () => expect(${dep}).toBe(${value}));\n`;
const SECRET = ['l1', 'topsecret', '9f3c1'].join('-');
let p; const store = () => path.join(p.root, '.ukit', 'storage', 'uve');
const run = (env = {}, cli = p) => cli.json(['run', '--changed'], env).then((r) => r.body);
const status = (body) => Object.fromEntries(Object.entries(body.plan.files).map(([f, v]) => [f, v.status]));
const why = (body, f = A) => body.plan.files[f].evidence;
const RAN = { [A]: 'executed', [B]: 'executed' }; const REUSED = { [A]: 'cached', [B]: 'cached' };
const record = (file) => p.evidence().find((e) => e.rec.testFile === file);

beforeAll(async () => {
  p = await project({ 'src/v.js': 'export const v = 1;\n', 'src/w.js': 'export const w = 1;\n', [A]: test('v'), [B]: test('w') }, { index: false });
  fs.mkdirSync(path.join(p.root, 'docs/release/uve-evidence'), { recursive: true }); // a committed ledger: the cases below damage everything under .ukit/storage/uve
  writeShadow(p.root, goodResults());
  const had = [process.env.HOME, process.env.USERPROFILE]; Object.assign(process.env, p.env);
  try { await evaluateGate(p.root, { nativeProbe: async () => true }); } finally { for (const [i, k] of ['HOME', 'USERPROFILE'].entries()) if (had[i] === undefined) delete process.env[k]; else process.env[k] = had[i]; }
  p.git('add', '-A'); p.git('commit', '-qm', 'gate');
  // Both sources are the uncommitted change under verification, so both tests are demanded by every plan.
  p.write('src/v.js', 'export const v = 1; // edited\n'); p.write('src/w.js', 'export const w = 1; // edited\n');
  await p.refresh();
}, 120_000);
afterAll(() => p?.cleanup());

describe('reuse of a recorded pass', () => {
  beforeEach(() => fs.rmSync(store(), { recursive: true, force: true }));
  it('UVE:241 UVE:255 UVE:259 the same candidate runs once: the warm run executes nothing and names the exact fingerprint it matched', async () => {
    const t0 = performance.now(); const cold = await run(); const t1 = performance.now(); const warm = await run(); const t2 = performance.now();
    expect(cold.selection).toMatchObject({ gateOpen: true, execute: 2 });
    expect([cold.verdict, status(cold), cold.uveEvidence.written]).toEqual(['PASS', RAN, 2]);
    expect([warm.verdict, status(warm), warm.selection.execute]).toEqual(['PASS', REUSED, 0]);
    expect(warm.plan.candidate).toBe(cold.plan.candidate);
    expect(t2 - t1).toBeLessThan(t1 - t0);
    const { rec, name } = record(A);
    expect(name).toBe(`${rec.key}.json`); // addressed by the digest of its inputs
    expect(why(warm)).toContain(`fingerprint ${rec.key} matches run ${cold.runId} (1 result(s), recorded ${rec.createdAt}) on`);
    for (const x of ['2 x source', 'platform', 'verification policy', 'runner', 'signed by this install', 'passing complete receipt', 'not older than 30 days']) expect(why(warm)).toContain(x);
    const text = (await p.cli(['plan', '--changed', '--explain', A])).stdout;
    expect(text).toContain(`evidence: fingerprint ${rec.key}`);
  }, 120_000);

  it('UVE:253 a record that was edited, forged or moved to another key is refused and the test runs again', async () => {
    const cold = await run(); expect(status(cold)).toEqual(RAN);
    const a = record(A); const b = record(B); const good = fs.readFileSync(a.file, 'utf8');
    const forged = [{ ...a.rec, durationMs: (a.rec.durationMs ?? 0) + 1 }, { ...a.rec, integrity: 'a'.repeat(a.rec.integrity.length) }, { ...b.rec }, { ...b.rec, key: a.rec.key, testFile: A }];
    for (const bad of forged) {
      fs.writeFileSync(a.file, JSON.stringify(bad));
      const plan = (await p.json(['plan', '--changed'])).body;
      expect([plan.plan.files[A].status, plan.plan.files[B].status]).toEqual(['required', 'cached']);
      expect(why(plan)).toMatch(/^evidence rejected: /);
    }
    const again = await run(); expect(status(again)).toEqual({ [A]: 'executed', [B]: 'cached' });
    fs.writeFileSync(a.file, good); expect(status(await run())).toEqual(REUSED);
  }, 120_000);

  it('UVE:254 two identical verifications at the same moment both pass and leave one intact record each', async () => {
    const both = await Promise.all([run(), run()]);
    expect(both.map((b) => [b.verdict, status(b)])).toEqual([['PASS', RAN], ['PASS', RAN]]);
    const names = fs.readdirSync(path.join(store(), 'evidence'));
    expect(names.sort()).toEqual([record(A).name, record(B).name].sort()); // no temp file, no second copy, every record parses
    expect(status(await run())).toEqual(REUSED);
  }, 120_000);

  it('UVE:258 a deleted, torn, half-written or foreign-schema store costs one more run, never a wrong or failed one', async () => {
    await run();
    const damage = {
      deleted: () => fs.rmSync(store(), { recursive: true, force: true }),
      torn: () => { for (const [f, t] of texts(store())) fs.writeFileSync(f, t.slice(0, t.length / 2)); },
      interrupted: () => { const { file } = record(A); const tmp = `${file}.1.dead.tmp`; fs.renameSync(file, tmp); fs.truncateSync(tmp, 20); const old = new Date(Date.now() - 7_200_000); fs.utimesSync(tmp, old, old); },
      schema: () => { for (const e of p.evidence()) fs.writeFileSync(e.file, JSON.stringify({ ...e.rec, schema: 999 })); fs.writeFileSync(path.join(store(), 'env.json'), '{"schema":999}'); },
    };
    for (const [name, hurt] of Object.entries(damage)) {
      hurt();
      const next = await run();
      expect([name, next.verdict, status(next)[A]]).toEqual([name, 'PASS', 'executed']);
      expect([name, status(await run())]).toEqual([name, REUSED]);
      expect(fs.readdirSync(path.join(store(), 'evidence')).filter((n) => !n.endsWith('.json'))).toEqual([]);
    }
  }, 240_000);

  it('UVE:260 a stored pass of a test with the same file and title never covers different content', async () => {
    const cold = await run(); expect(status(await run())).toEqual(REUSED);
    const save = async (text) => { p.write(A, text); p.git('add', A); p.git('commit', '-qm', 'test', '--', A); await p.refresh(); };
    try {
      p.write(A, test('v', 2)); // edited in the candidate: a changed test always runs
      const dirty = (await p.json(['plan', '--changed'])).body;
      expect([dirty.plan.files[A].status, why(dirty)]).toEqual(['required', expect.stringMatching(/^not reusable: /)]);
      await save(test('v', 2)); // committed: only its fingerprint still tells the two versions apart
      const r = await run();
      expect([r.verdict, status(r)]).toEqual(['FAIL', { [A]: 'executed', [B]: 'cached' }]);
      expect(why(r)).toBe(`inputs changed since run ${cold.runId}: source ${A}`);
    } finally { await save(test('v')); }
  }, 120_000);

  it('UVE:248 evidence made by another version of the verification policy or an adapter is not reused', async () => {
    await run();
    const copy = path.join(p.home, 'ukit'); fs.cpSync(path.join(REPO, 'template_project', '.claude', 'ukit'), copy, { recursive: true });
    const bin = resolveHostBinary() ?? ''; if (bin) { fs.mkdirSync(path.join(copy, 'native'), { recursive: true }); fs.writeFileSync(path.join(copy, 'native', 'manifest.json'), JSON.stringify({ sha256: crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex') })); } // delivered with the copy
    const cli = { json: async (args) => { const r = await sh([path.join(copy, 'index', 'test-batches.mjs'), ...args, '--json', '--root', p.root], p.root, { ...p.env, UKIT_NATIVE_BIN: bin }); // the copy is not beside the prebuilt programs
      return { body: JSON.parse(r.stdout) }; } };
    const plan = async () => (await cli.json(['plan', '--changed'])).body;
    expect(status(await plan())).toEqual(REUSED);
    for (const f of ['test-batches-adapters.mjs', 'uve-evidence-inputs.mjs']) {
      const file = path.join(copy, 'index', f); const text = fs.readFileSync(file, 'utf8');
      fs.writeFileSync(file, `${text}\n// other version\n`);
      const now = await plan(); fs.writeFileSync(file, text);
      expect([f, now.plan.files[A].status, why(now)]).toEqual([f, 'required', expect.stringMatching(/^inputs changed since run [^:]+: verification policy$/)]);
    }
  }, 120_000);

  it('UVE:251 no secret from the environment or from a failure reaches the store', async () => {
    const C = 'tests/c.test.js'; const D = 'tests/d.test.js';
    p.write(C, `import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('holds', () => { console.log(process.env.L1_TOKEN); expect(v && process.env.L1_TOKEN).toBeTruthy(); });\n`);
    p.git('add', C); p.git('commit', '-qm', 'c', '--', C);
    try {
      await p.refresh();
      expect((await run({ L1_TOKEN: SECRET })).verdict).toBe('PASS');
      p.write(D, `import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('leaks', () => expect(v + process.env.L1_TOKEN).toBe('x'));\n`);
      await p.refresh();
      const r = await run({ L1_TOKEN: SECRET });
      expect([r.verdict, status(r)[C], status(r)[D]]).toEqual(['FAIL', 'cached', 'executed']);
      expect(record(C).rec.result).toBe('pass'); expect(record(D)).toBeUndefined();
      const all = texts(store()); expect(all.length).toBeGreaterThan(4);
      const b64 = Buffer.from(SECRET).toString('base64');
      expect(all.filter(([, t]) => t.includes(SECRET) || t.includes(b64)).map(([f]) => f)).toEqual([]);
      // The value still counts: another token is another input, reported by name only.
      const other = (await p.json(['plan', '--changed'], { L1_TOKEN: `${SECRET}x` })).body;
      expect(why(other, C)).toMatch(/: environment L1_TOKEN$/);
    } finally { fs.rmSync(path.join(p.root, D), { force: true }); p.git('rm', '-qf', C); p.git('commit', '-qm', 'drop c', '--', C); await p.refresh(); }
  }, 120_000);
});
