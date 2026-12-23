// @test-size medium
// The evidence store seen from outside: what `uve status` reports, its bound, and who decides about reuse.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openGate, project, t } from './l1-kit.js';

const A = 'tests/a.test.js'; const B = 'tests/b.test.js'; const C = 'tests/c.test.js';
let p; let dir;
const status = async () => (await p.json(['uve', 'status'])).body;
const run = async () => (await p.json(['run', '--changed'])).body;
const words = (body) => Object.fromEntries(Object.entries(body.plan.files).map(([f, v]) => [f, v.status]));

beforeAll(async () => {
  p = await project({ 'src/v.js': 'export const v = 1;\n', 'src/w.js': 'export const w = 1;\n', [A]: t("import { v } from '../src/v.js';", 'v'), [B]: t("import { w } from '../src/w.js';", 'w') }, { index: false });
  await openGate(p); p.write('src/v.js', 'export const v = 1; // edited\n'); p.write('src/w.js', 'export const w = 1; // edited\n'); await p.refresh();
  dir = path.join(p.root, '.ukit/storage/uve/evidence');
}, 120_000);
afterAll(() => p?.cleanup());

describe('store diagnostics', () => {
  it('UVE:119 size, hit ratio, the causes of misses and the health of the store are reported from what really happened', async () => {
    expect(await status()).toMatchObject({ store: { records: 0, bytes: 0, healthy: true }, reuse: { runs: 0, hitRatio: null } });
    expect(fs.existsSync(path.join(p.storage, 'runs'))).toBe(false); // asking starts no run
    await run(); await run(); p.write('src/v.js', 'export const v = 1; // again\n'); await p.refresh(); await run();
    const s = await status(); const records = p.evidence(); expect(records).toHaveLength(3);
    expect(s.store).toEqual({ records: 3, bytes: records.reduce((n, r) => n + fs.statSync(r.file).size, 0), limit: 20000, usable: 3, problems: {}, healthy: true });
    expect(s.reuse).toMatchObject({ runs: 3, lookups: 6, hits: 3, hitRatio: 0.5, causes: { 'no evidence': 2, 'inputs changed': 1 } });

    const [x, y] = records; const old = fs.statSync(y.file).mtimeMs;
    fs.writeFileSync(x.file, JSON.stringify({ ...x.rec, durationMs: 1e6 })); fs.writeFileSync(path.join(dir, `${'c'.repeat(64)}.json`), '{"half'); fs.writeFileSync(path.join(dir, 'x.json.1.tmp'), '');
    const sick = await status();
    expect(sick.store).toMatchObject({ records: 4, usable: 2, healthy: false, problems: { 'altered or signed elsewhere': 1, unreadable: 1, 'unfinished write': 1 } });
    expect(fs.statSync(y.file).mtimeMs).toBe(old); // looking at a record does not keep it alive
    const text = (await p.cli(['uve', 'status'])).stdout; for (const w of ['4 record(s)', '3/6 lookups hit (50%)', '1 x inputs changed', 'never reused']) expect(text).toContain(w);
    fs.writeFileSync(x.file, JSON.stringify(x.rec)); fs.rmSync(path.join(dir, `${'c'.repeat(64)}.json`)); fs.rmSync(path.join(dir, 'x.json.1.tmp'));
  }, 180_000);
});

describe('deciding about reuse and storing records are two things', () => {
  it('UVE:047 a valid stored pass is not reused when the test is not eligible, and an eligible test is not reused without a valid record', async () => {
    await run(); const now = async (env) => (await p.json(['plan', '--changed'], env)).body;
    const ready = await now(); expect(words(ready)).toMatchObject({ [A]: 'cached', [B]: 'cached' }); expect(ready.selection.execute).toBe(0);
    const { file } = p.evidence().find((e) => e.name === `${ready.plan.files[A].key}.json`);
    // Eligible, but storage has nothing valid to give.
    fs.renameSync(file, `${file}.away`); expect(words(await now())).toMatchObject({ [A]: 'required', [B]: 'cached' }); fs.renameSync(`${file}.away`, file);
    // Storage has the valid record, but this purpose may not use it: every test is executed, and the record stays as it was.
    const text = fs.readFileSync(file, 'utf8'); const release = await now({ UKIT_RELEASE_VERIFY: '1' }); expect(release.selection.execute).toBe(2);
    expect(fs.readFileSync(file, 'utf8')).toBe(text); expect(words(await now())).toMatchObject({ [A]: 'cached', [B]: 'cached' });
  }, 180_000);
});

describe('bounded size', () => {
  it('UVE:113 every recording run brings the store back under its limit, oldest use first, and keeps a bounded number of run logs', async () => {
    const own = await run(); expect(own.verdict).toBe('PASS'); const limit = 20000; const day = 86_400;
    for (let i = 0; i < limit; i += 1) { const k = i.toString(16).padStart(64, '0'); const f = path.join(dir, `${k}.json`); fs.writeFileSync(f, '{}'); fs.utimesSync(f, day + i, day + i); }
    const mine = p.evidence().filter((e) => e.rec.key).map((e) => e.name);
    p.write(C, t('', 'true')); await p.refresh(); await run();
    const names = fs.readdirSync(dir).filter((n) => /^[0-9a-f]{64}\.json$/.test(n)); expect(names).toHaveLength(limit);
    expect(mine.filter((n) => !names.includes(n))).toEqual([]); expect(names).not.toContain(`${'0'.repeat(64)}.json`); expect(names).toContain(`${(limit - 1).toString(16).padStart(64, '0')}.json`);
    const runs = path.join(p.storage, 'runs'); for (let i = 0; i < 30; i += 1) fs.mkdirSync(path.join(runs, `run-2020-01-01T00-00-${String(i).padStart(2, '0')}`), { recursive: true });
    await run(); const left = fs.readdirSync(runs); expect(left).toHaveLength(5); expect(left.filter((n) => n.startsWith('run-2020'))).toEqual([]);
  }, 300_000);
});
