import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan as buildPlanRaw, buildGraph, createHasher, sharedInputs, evidenceKey, writeEvidence, projectId, selectExecution, UVE_SCHEMA } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = (files = BASIC) => { const p = makeProject(files); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const plan = (p, changed) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null });
const seedPass = (p, f) => {
  const h = createHasher(p.root);
  const key = evidenceKey(f, buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, {}));
  writeEvidence(p.root, { schema: UVE_SCHEMA, key, testFile: f, result: 'pass', durationMs: 1, candidate: 'c', createdAt: new Date().toISOString(),
    receipt: { runId: 'r', exitCode: 0, resultCount: 1, projectId: projectId(p.root), partial: false } });
};

describe('UVE cached safety', () => {
  it('a test linked to a changed file only via import closure may be cached', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n'); seedPass(p, 'tests/b.test.js');
    expect(plan(p, ['src/leaf.js']).files['tests/b.test.js'].status).toBe('cached');
  });
  it('a test that reads a changed file as text is required, never cached', () => {
    const p = mk({ ...BASIC, 'tests/t.test.js': "import fs from 'node:fs';\nfs.readFileSync('data.js');\n" });
    p.write('data.js', 'export const d = 1;\n');
    p.write('data.js', 'export const d = 2;\n');
    seedPass(p, 'tests/t.test.js');
    const pl = plan(p, ['data.js']);
    expect(pl.files['tests/t.test.js'].status).not.toBe('cached');
    expect(pl.files['tests/t.test.js'].status).not.toBe('unaffected');
  });
  it('a test importing a code node that references the changed file as text is required with a reason', () => {
    const p = mk({ ...BASIC, 'src/reader.js': "import fs from 'node:fs';\nexport const r = () => fs.readFileSync('leaf.js');\n", 'tests/r.test.js': "import { r } from '../src/reader.js';\n" });
    p.write('src/leaf.js', 'export const leaf = 5;\n'); seedPass(p, 'tests/r.test.js');
    const f = plan(p, ['src/leaf.js']).files['tests/r.test.js'];
    expect(f.status).toBe('required');
    expect(f.reasons.join(' ')).toMatch(/not cacheable/);
  });
  it('closed gate runs required + cached + unaffected (full set)', () => {
    const files = { a: { status: 'required' }, b: { status: 'cached' }, c: { status: 'unaffected' } };
    const sel = selectExecution({ files, order: ['a'] }, { open: false, reason: 'no gate' });
    expect(sel.execute).toEqual(['a', 'b', 'c']);
    expect(sel.cached).toEqual(['b']);
    expect(sel.skipped).toEqual([]);
  });
  it('open gate still skips cached and unaffected', () => {
    const files = { a: { status: 'required' }, b: { status: 'cached' }, c: { status: 'unaffected' } };
    const sel = selectExecution({ files, order: ['a'] }, { open: true, reason: 'ok' });
    expect(sel.execute).toEqual(['a']);
    expect(sel.skipped).toEqual(['c']);
  });
});
