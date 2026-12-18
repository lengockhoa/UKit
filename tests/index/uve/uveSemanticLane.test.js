import { describe, it, expect, afterEach } from 'vitest';
import { planWithUve } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
// auth-ish path triggers shouldInvokeSemantic
const FILES = { ...BASIC, 'src/auth.js': 'export const auth = 1;\n' };
const setup = () => { const p = makeProject(FILES); projects.push(p); p.write('src/auth.js', 'export const auth = 2;\n'); return p; };
const go = (p, extra) => planWithUve({ root: p.root, universe: universeOf(p.root), changed: ['src/auth.js'], index: p.index(), lastEnv: null,
  impact: nativeProvesAll(universeOf(p.root), { producerVersion: '1' }), ...extra });

describe('semantic lane', () => {
  it('default OFF: decider never called, status skipped', async () => {
    const p = setup(); let calls = 0;
    const pl = await go(p, { decide: async () => { calls++; return { status: 'ok' }; } });
    expect(calls).toBe(0); expect(pl.semantic.status).toBe('skipped');
  });
  it('enabled but no trigger: skipped, decider not called', async () => {
    const p = makeProject(BASIC); projects.push(p); p.write('src/other.js', 'export const other = 2;\n'); let calls = 0;
    const pl = await planWithUve({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(universeOf(p.root)), semanticEnabled: true, semanticChange: { evidenceComplete: true }, decide: async () => { calls++; return { status: 'ok' }; } });
    expect(calls).toBe(0); expect(pl.semantic).toMatchObject({ status: 'skipped', reason: 'no-trigger' });
  });
  it('applied: valid add promotes an unaffected test to required via applyRanker; model id + digest recorded', async () => {
    const p = setup();
    const pl = await go(p, { semanticEnabled: true, decide: async () => ({ status: 'ok', observedModel: 'fake-model', suggestions: [{ testId: 'tests/d.test.js', action: 'add', reason: 'hidden dep' }, { testId: 'tests/c.test.js', action: 'remove' }, { testId: 'tests/ghost.test.js', action: 'add' }] }) });
    expect(pl.semantic).toMatchObject({ status: 'applied', modelId: 'fake-model' }); expect(pl.semantic.contextDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(pl.files['tests/d.test.js'].status).toBe('required'); expect(pl.ranker.added).toContain('tests/d.test.js');
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
    expect(pl.files['tests/ghost.test.js']).toBeUndefined();
    expect(pl.order).toContain('tests/d.test.js');
  });
  it('unavailable / throw / timeout-like: deterministic plan unchanged', async () => {
    for (const decide of [async () => ({ status: 'unavailable' }), async () => { throw new Error('timeout'); }]) {
      const p = setup();
      const base = await go(p, { semanticEnabled: false });
      const pl = await go(p, { semanticEnabled: true, decide });
      expect(pl.semantic.status).toBe('unavailable');
      expect(Object.fromEntries(Object.entries(pl.files).map(([k, v]) => [k, v.status]))).toEqual(Object.fromEntries(Object.entries(base.files).map(([k, v]) => [k, v.status])));
      expect(pl.ranker.added).toEqual([]);
    }
  });
  it('config toggle uve.semantic.enabled=true in .ukit/storage/config.json enables it', async () => {
    const p = setup(); p.write('.ukit/storage/config.json', JSON.stringify({ uve: { semantic: { enabled: true } } }));
    const pl = await go(p, { decide: async () => ({ status: 'ok', observedModel: 'm', suggestions: [] }) });
    expect(pl.semantic.status).toBe('applied');
  });
});
