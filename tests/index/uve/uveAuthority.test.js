import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan, planWithUve, assertInvariant, resolveImpact } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
const mk = () => { const p = makeProject(BASIC); projects.push(p); p.write('src/leaf.js', 'export const leaf = 2;\n'); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const run = (p, impact) => buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null, impact });
const st = (pl) => Object.fromEntries(Object.entries(pl.files).map(([k, v]) => [k, v.status]));

describe('selection authority', () => {
  it('native certain: unaffected only when native proves it; authority recorded', () => {
    const p = mk(); const u = universeOf(p.root);
    const pl = run(p, nativeProvesAll(['tests/c.test.js', 'tests/d.test.js'], { producerVersion: '9.9.9' }));
    expect(pl.authority).toBe('native-impact'); expect(pl.native.producerVersion).toBe('9.9.9');
    expect(st(pl)).toMatchObject({ 'tests/a.test.js': 'required', 'tests/b.test.js': 'required', 'tests/c.test.js': 'unaffected', 'tests/d.test.js': 'unaffected' });
    expect(assertInvariant(u, pl.files).unaffected).toBe(2);
  });
  it('native does not list a test as proven: JS closure may not grant unaffected', () => {
    const p = mk();
    const pl = run(p, nativeProvesAll(['tests/c.test.js']));
    expect(pl.files['tests/d.test.js'].status).toBe('required');
    expect(pl.files['tests/d.test.js'].jsHint).toBe('unaffected');
  });
  it('no impact (native unavailable): everything the closure would skip is required, reason native-unavailable', () => {
    const p = mk(); const pl = run(p, null);
    expect(pl.authority).toBe('conservative-fallback');
    expect(pl.counts.unaffected).toBe(0);
    expect(pl.files['tests/c.test.js'].reasons[0]).toBe('native-unavailable');
    expect(pl.files['tests/c.test.js'].jsHint).toBe('unaffected');
  });
  it('JS twin result (js-fallback-conservative) never proves anything', () => {
    const p = mk();
    const pl = run(p, { ok: true, backend: 'js', authority: 'js-fallback-conservative', uncertain: true, provenUnaffected: ['tests/c.test.js'], plan: { fullRequired: true } });
    expect(pl.authority).toBe('conservative-fallback'); expect(pl.counts.unaffected).toBe(0);
  });
  it('native uncertain/fullRequired: required with reason uncertain', () => {
    const p = mk();
    const pl = run(p, nativeProvesAll(['tests/c.test.js'], { uncertain: true, reasons: ['dynamic-edge:src/x.js'], plan: { fullRequired: true } }));
    expect(pl.authority).toBe('conservative-fallback');
    expect(pl.files['tests/c.test.js']).toMatchObject({ status: 'required' });
    expect(pl.files['tests/c.test.js'].reasons[0]).toBe('uncertain');
  });
  it('a native claim authority mismatch (authority != native) is ignored', () => {
    const p = mk(); const pl = run(p, nativeProvesAll(['tests/c.test.js'], { authority: 'something' }));
    expect(pl.counts.unaffected).toBe(0);
  });
  it('planWithUve uses the injected nativeImpact and passes protocol-v2 request shape', async () => {
    const p = mk(); let seen;
    const pl = await planWithUve({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null, semanticEnabled: false,
      nativeImpactImpl: async (req) => { seen = req; return { ...nativeProvesAll(['tests/c.test.js', 'tests/d.test.js']), backend: 'native' }; } });
    expect(seen.changed).toEqual(['src/leaf.js']); expect(seen.projectId).toMatch(/^[a-f0-9]+$/);
    expect(pl.authority).toBe('native-impact'); expect(pl.counts.unaffected).toBe(2);
  });
  it('planWithUve: nativeImpact throwing degrades to conservative', async () => {
    const p = mk();
    const pl = await planWithUve({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null, semanticEnabled: false, nativeImpactImpl: async () => { throw new Error('boom'); } });
    expect(pl.authority).toBe('conservative-fallback'); expect(pl.counts.unaffected).toBe(0);
  });
  it('resolveImpact returns null without an index', async () => {
    expect(await resolveImpact({ root: '/x', changed: [], index: { ok: false } })).toBeNull();
  });
});
