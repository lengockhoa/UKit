// One edited file followed through every computation of a plan: each one is redone for that file or its dependents and reused for the rest.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { A, O, passed, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const count = (out, what) => Number(new RegExp(`^${what}: (\\d+)`, 'm').exec(out)?.[1] ?? NaN);

describe('a plan as computations that depend on each other', () => {
  it('UVE:532 an edit redoes the fingerprint, parsing, symbols, impact and plan entries that depend on it, and nothing else', async () => {
    const far = Array.from({ length: 30 }, (_, i) => i);
    const files = Object.fromEntries(far.flatMap((i) => [[`src/far${i}.js`, `export function far${i}() { return ${i}; }\n`], [`tests/far${i}.test.js`, t(`import { far${i} } from '../src/far${i}.js';`, `far${i}`)]]));
    const p = await passed({ ...files, 'src/deep.js': 'export function deep() { return 1; }\n', 'src/mid.js': "import { deep } from './deep.js';\nexport const mid = () => deep();\n", [A]: t("import { mid } from '../src/mid.js';", 'mid') }, undefined, open);
    const artifact = (name) => JSON.parse(fs.readFileSync(path.join(p.root, '.cache/index', name), 'utf8'));
    const facts = () => ({ print: new Map(artifact('files.json').items.map((f) => [f.filePath, f.sha256])), symbols: artifact('symbols.json').items.map((s) => `${s.filePath}#${s.name}`).sort(), edges: artifact('imports.json').items.map((e) => `${e.from} -> ${e.to}`).sort() });
    const before = facts(); const was = await p.plan();
    const all = Object.keys(was.files); expect(all.length).toBe(32); expect(all.filter((f) => was.files[f].status !== 'unaffected')).toEqual([]);

    const r = await p.edit({ 'src/deep.js': 'export function deep() { return 2; }\nexport function added() { return 3; }\n' });
    expect(count(r.stdout, 'parsed')).toBe(1); expect(count(r.stdout, 'reused')).toBeGreaterThan(60);
    const after = facts();
    expect([...after.print].filter(([f, sha]) => before.print.get(f) !== sha).map(([f]) => f)).toEqual(['src/deep.js']);
    expect(after.symbols.filter((s) => !before.symbols.includes(s))).toEqual(['src/deep.js#added']); expect(before.symbols.filter((s) => !after.symbols.includes(s))).toEqual([]);
    expect(after.edges).toEqual(before.edges);

    const now = await p.plan();
    expect(now.native.metrics).toMatchObject({ recomputed: 1 }); expect(now.native.metrics.cacheHits).toBeGreaterThan(60);
    const again = async () => Object.keys((await p.json(['plan'])).body.collection.why ?? {});
    expect(await again()).toEqual([A]); // what a test file is called may depend on what it imports: only this one is listed again
    expect(all.filter((f) => now.files[f].status !== was.files[f].status)).toEqual([A]); expect(now.files[A].status).toBe('required');
    expect(now.files[A].reasons.join('; ')).toMatch(/\bsrc\/deep\.js\b/); for (const f of all.filter((x) => x !== A)) expect({ ...now.files[f], reasons: 0 }).toEqual({ ...was.files[f], reasons: 0 }); // same entry, only the stated reason names the change

    // Undone: every later computation is back at its earlier answer, so nothing is left to run.
    await p.edit({ 'src/deep.js': 'export function deep() { return 1; }\n' }); expect(facts()).toEqual(before);
    const undone = await p.plan(); expect(all.filter((f) => undone.files[f].status !== 'unaffected')).toEqual([]);
    // Undoing the source is again a change for the listing of that one file; an edited test file is one, too.
    await p.edit({ [O]: fs.readFileSync(path.join(p.root, O), 'utf8') + "it('second', () => {});\n" });
    expect((await again()).sort()).toEqual([O, A]);
  }, 300_000);
});
