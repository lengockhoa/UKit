// A plan reads the text of a shared file once, however many tests reach it; the answer stays the one a fresh look gives.
import { afterEach, describe, expect, it } from 'vitest';
import { externalInputs, once } from '../../../template_project/.claude/ukit/index/uve-evidence-inputs.mjs';
import { buildPlan as buildPlanRaw, recordEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = (files) => { const p = makeProject(files); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });

const TEXT = { 'src/clock.js': 'export const now = () => Date.now();\n', 'src/env.js': 'export const e = process.env.UKIT_SHARED_FACT;\n' };
const fakeHasher = (reads) => ({ text: (f) => { reads.push(f); return TEXT[f] ?? 'export {};\n'; }, file: () => 'x' });

describe('facts of a shared file', () => {
  it('are worked out once per hasher and kept apart per key and per hasher', () => {
    const a = {}, b = {}; let n = 0;
    expect([once(a, 'k', () => ++n), once(a, 'k', () => ++n), once(a, 'l', () => ++n), once(b, 'k', () => ++n)]).toEqual([1, 1, 2, 3]);
    let nulls = 0; once(a, 'none', () => { nulls++; return null; }); once(a, 'none', () => { nulls++; return null; });
    expect(nulls).toBe(1);
  });

  it('give every test the answer of a fresh look, and are read once for all of them', () => {
    const p = mk({ 'src/clock.js': TEXT['src/clock.js'], 'src/env.js': TEXT['src/env.js'] });
    const ask = (test, closure, hasher, named = false) => externalInputs(p.root, test, new Set([test, ...closure]), { hasher, reader: () => (named ? { reads: ['x'] } : null) });
    const reads = [], shared = fakeHasher(reads);
    for (let i = 0; i < 20; i++) {
      const closure = i % 2 ? ['src/clock.js', 'src/env.js'] : ['src/env.js'];
      expect(ask(`tests/t${i}.test.js`, closure, shared)).toEqual(ask(`tests/t${i}.test.js`, closure, fakeHasher([])));
    }
    expect(reads.filter((f) => f.startsWith('src/')).sort()).toEqual(['src/clock.js', 'src/env.js']);
    // A file whose reads are declared is judged by other rules: the two answers never stand in for each other.
    const fs = { 'src/r.js': "import fs from 'node:fs';\nexport const r = () => fs.readFileSync('x');\n" }; Object.assign(TEXT, fs);
    for (const named of [false, true, false]) expect(ask('tests/r.test.js', ['src/r.js'], shared, named)).toEqual(ask('tests/r.test.js', ['src/r.js'], fakeHasher([]), named));
  });

  it('keep a dynamic load from being reused by any test that reaches it, and see the edited text in the next plan', () => {
    const files = { 'src/load.js': 'export const load = (m) => import(m);\n' };
    for (const t of ['a', 'b', 'c']) files[`tests/${t}.test.js`] = "import { load } from '../src/load.js';\ntest('t', () => load);\n";
    const p = mk(files);
    const plan = () => buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/load.js'], index: p.index(), lastEnv: null });
    const again = () => {
      const pl = plan(), all = Object.keys(pl.files);
      const ok = { count: 1, passed: 1, failed: 0, collectionError: false, batchComplete: true, batchExit: 0, durationMs: 1 };
      recordEvidence(p.root, pl, { runId: 'r', verdict: 'PASS', fileResults: Object.fromEntries(all.map((f) => [f, ok])) }, all, { index: p.index() });
      return Object.values(plan().files).map((f) => f.status);
    };
    expect(again()).toEqual(['required', 'required', 'required']);
    p.write('src/load.js', 'export const load = (m) => m;\n');
    expect(again()).toEqual(['cached', 'cached', 'cached']);
  });
});
