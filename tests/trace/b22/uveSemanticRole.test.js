// @test-size medium
// b22 lane 1 (UVE-P2 semantic/coverage lanes are discovery-only). 6 cases, real uve.mjs/uve-semantic/uve-coverage.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPlan, planWithUve } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { suggestAdditionalTests } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { applyCoverage, hashFile, INSTRUMENT } from '../../../template_project/.claude/ukit/index/uve-coverage.mjs';
import { rank } from '../../../template_project/.claude/ukit/index/uve-rank.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const cleanups = [];
afterEach(() => { while (cleanups.length) cleanups.pop()(); });
const mk = (files = BASIC) => { const p = makeProject(files); cleanups.push(() => p.cleanup()); return p; };
const st = (pl) => Object.fromEntries(Object.entries(pl.files).map(([k, v]) => [k, v.status]));
const NO_NATIVE = { ok: false, backend: null, reason: 'native-unavailable' };
const AUTH = { ...BASIC, 'src/auth.js': 'export const auth = 1;\n' };

describe('UVE-P2 probabilistic and semantic signals never prove exclusion', () => {
  it('probabilistic confidence is never deterministic proof: high-confidence exclusions are ignored and ranker scores never change the set', async () => {
    // UVE-P2 L037
    const p = mk(AUTH); p.write('src/auth.js', 'export const auth = 2;\n');
    const u = universeOf(p.root);
    const decide = async () => ({ status: 'ok', observedModel: 'm', suggestions: [
      { testId: 'tests/a.test.js', action: 'remove', confidence: 0.99 }, { testId: 'tests/b.test.js', action: 'unaffected', confidence: 1 },
      { testId: 'tests/c.test.js', action: 'skip', confidence: 0.999 }] });
    const pl = await planWithUve({ root: p.root, universe: u, changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: NO_NATIVE, semanticEnabled: true, decide });
    expect(pl.authority).toBe('conservative-fallback');
    expect(pl.counts.unaffected).toBe(0); expect(pl.counts.required).toBe(u.length);
    const r = await suggestAdditionalTests({ change: { paths: ['src/auth.js'] }, universe: u, decide });
    expect(r.added).toEqual([]); expect(r.ignored.map((x) => x.action)).toEqual(['remove', 'unaffected', 'skip']);
    // ranker scores (probabilistic history signal) only reorder: same set, all entries kept
    const ranked = rank(u, { changed: ['src/auth.js'], imports: { items: [] }, failures: { 'tests/d.test.js': [Date.now()] }, now: Date.now(), mode: 'combined' });
    expect([...ranked.order].sort()).toEqual([...u].sort());
    // counterfactual: only a certain native proof yields unaffected
    const proven = await planWithUve({ root: p.root, universe: u, changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u), semanticEnabled: false });
    expect(proven.counts.unaffected).toBe(u.length);
  });

  it('absence of an observed runtime dependency never demotes a statically reachable test', () => {
    // UVE-P2 L073
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const u = universeOf(p.root);
    const pl = buildPlan({ root: p.root, universe: u, changed: ['src/leaf.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u) });
    const before = st(pl);
    // the coverage run of a/b observed only src/other.js — leaf.js was not executed at runtime
    const map = { version: 1, instrument: { ...INSTRUMENT }, tests: Object.fromEntries(['tests/a.test.js', 'tests/b.test.js', 'tests/d.test.js'].map((t) => [t, { testHash: hashFile(p.root, t), sources: { 'src/other.js': hashFile(p.root, 'src/other.js') } }])) };
    applyCoverage(pl, { root: p.root, coverageMap: map });
    expect(st(pl)).toEqual(before);
    expect(pl.files['tests/a.test.js'].status).toBe('required'); expect(pl.files['tests/b.test.js'].status).toBe('required');
    expect(pl.coverage).toMatchObject({ status: 'applied', promoted: [] });
    // counterfactual: an observed runtime edge to the changed file promotes (adds), it never removes
    map.tests['tests/d.test.js'].sources = { 'src/leaf.js': hashFile(p.root, 'src/leaf.js') };
    applyCoverage(pl, { root: p.root, coverageMap: map });
    expect(pl.files['tests/d.test.js'].status).toBe('required'); expect(pl.coverage.promoted).toEqual(['tests/d.test.js']);
  });

  it('LLM semantic reasoning adds discovered tests but cannot exclude a required test', async () => {
    // UVE-P2 L075
    const p = mk(AUTH); p.write('src/auth.js', 'export const auth = 2;\n');
    const u = universeOf(p.root);
    const decide = async () => ({ status: 'ok', observedModel: 'm', suggestions: [{ testId: 'tests/d.test.js', action: 'add', reason: 'hidden dep' }, { testId: 'tests/a.test.js', action: 'remove' }] });
    const base = buildPlan({ root: p.root, universe: u, changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u.filter((f) => f !== 'tests/a.test.js')) });
    expect(base.files['tests/a.test.js'].status).toBe('required'); expect(base.files['tests/d.test.js'].status).toBe('unaffected');
    const pl = await planWithUve({ root: p.root, universe: u, changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u.filter((f) => f !== 'tests/a.test.js')), semanticEnabled: true, decide });
    expect(pl.files['tests/d.test.js'].status).toBe('required');
    expect(pl.files['tests/a.test.js'].status).toBe('required');
    expect(pl.semantic).toMatchObject({ status: 'applied', added: ['tests/d.test.js'] });
  });
});

describe('UVE-P2 semantic discovery store', () => {
  const mkStore = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'b22-sem-')); cleanups.push(() => fs.rmSync(d, { recursive: true, force: true })); return path.join(d, 'hyp.json'); };
  const U = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js'];
  const change = { paths: ['src/auth/session.js'] };

  it('verified semantic dependency discoveries are persisted and reused without asking the model again', async () => {
    // UVE-P2 L095
    const storePath = mkStore(); let calls = 0;
    const decide = async () => { calls++; return { status: 'ok', observedModel: 'm1', suggestions: [{ testId: 'tests/b.test.js', action: 'add', reason: 'reads session' }] }; };
    const first = await suggestAdditionalTests({ change, universe: U, decide, storePath });
    expect(first).toMatchObject({ status: 'ok', cached: false, added: ['tests/b.test.js'] });
    const stored = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    expect(stored.byDigest[first.contextDigest].hypotheses).toMatchObject([{ testId: 'tests/b.test.js', status: 'validated', modelId: 'm1' }]);
    const again = await suggestAdditionalTests({ change, universe: U, decide: async () => { calls++; throw new Error('must not be called'); }, storePath });
    expect(again).toMatchObject({ status: 'ok', cached: true, added: ['tests/b.test.js'] });
    expect(calls).toBe(1);
    // counterfactual: without a store the discovery is not remembered (model asked again, failure -> nothing)
    const noStore = await suggestAdditionalTests({ change, universe: U, decide: async () => { throw new Error('x'); } });
    expect(noStore).toMatchObject({ status: 'unavailable', added: [] });
  });

  it('unverified hypotheses are kept separate from verified discoveries and never added', async () => {
    // UVE-P2 L096
    const storePath = mkStore();
    const decide = async () => ({ status: 'ok', observedModel: 'm1', suggestions: [
      { testId: 'tests/b.test.js', action: 'add' },
      { testId: 'tests/ghost.test.js', action: 'add' },
      { testId: 'tests/c.test.js', action: 'add', symbols: ['unknownSymbol'] }] });
    const r = await suggestAdditionalTests({ change, universe: U, symbols: ['login'], decide, storePath });
    expect(r.added).toEqual(['tests/b.test.js']); expect(r.rejected).toBe(2);
    const hyp = JSON.parse(fs.readFileSync(storePath, 'utf8')).byDigest[r.contextDigest].hypotheses;
    expect(hyp.filter((h) => h.status === 'validated').map((h) => h.testId)).toEqual(['tests/b.test.js']);
    expect(hyp.filter((h) => h.status === 'rejected').map((h) => h.testId)).toEqual(['tests/ghost.test.js', 'tests/c.test.js']);
    const cached = await suggestAdditionalTests({ change, universe: U, symbols: ['login'], decide: async () => { throw new Error('no'); }, storePath });
    expect(cached.cached).toBe(true); expect(cached.added).toEqual(['tests/b.test.js']); expect(cached.rejected).toBe(2);
  });
});

describe('UVE-P2 scenario: shared authentication core change', () => {
  it('UVE expands impact to security, authorization and indirect integration tests while unrelated tests stay unaffected', async () => {
    // UVE-P2 L625
    const p = mk({ ...BASIC,
      'src/auth/core.js': 'export const verify = (t) => t === "ok";\n',
      'src/authz/permission.js': "import { verify } from '../auth/core.js';\nexport const can = (t) => verify(t);\n",
      'src/routes/admin.js': "import { can } from '../authz/permission.js';\nexport const admin = (t) => can(t);\n",
      'tests/security/auth.test.js': "import { verify } from '../../src/auth/core.js';\n",
      'tests/authz/permission.test.js': "import { can } from '../../src/authz/permission.js';\n",
      'tests/integration/admin.test.js': "import { admin } from '../../src/routes/admin.js';\n" });
    p.write('src/auth/core.js', 'export const verify = (t) => t === "ok" && t.length > 0;\n');
    const u = universeOf(p.root); let gateSeen = null;
    const pl = await planWithUve({ root: p.root, universe: u, changed: ['src/auth/core.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u), semanticEnabled: true,
      decide: async (req) => { gateSeen = req.statePacket.paths; return { status: 'ok', observedModel: 'm', suggestions: [] }; } });
    for (const t of ['tests/security/auth.test.js', 'tests/authz/permission.test.js', 'tests/integration/admin.test.js']) expect(pl.files[t].status).toBe('required');
    expect(pl.files['tests/integration/admin.test.js'].reasons[0]).toMatch(/src\/auth\/core\.js/);
    expect(pl.semantic.reasons).toContain('security-auth:src/auth/core.js');
    expect(gateSeen).toEqual(['src/auth/core.js']);
    for (const t of ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/d.test.js']) expect(pl.files[t].status).toBe('unaffected');
  });
});
