// @test-size medium
// b22 lane 1 (UVE-P2 safety invariant + conservative impact inputs). 9 cases, real uve.mjs, temp fs only.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildPlan, buildGraph, recordEvidence, evidenceDir, evidenceKey, createHasher, sharedInputs,
  selectExecution, reconcileReceipt, renderPlan, applyRanker, isGeneratedPath, assertInvariant,
} from '../../../template_project/.claude/ukit/index/uve.mjs';
import { shouldInvokeSemantic } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const mk = (files = BASIC, o) => { const p = makeProject(files, o); projects.push(p); return p; };
const plan = (p, changed, extra = {}) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null,
  impact: nativeProvesAll(universeOf(p.root), { producerVersion: '7' }), ...extra });
const st = (pl) => Object.fromEntries(Object.entries(pl.files).map(([k, v]) => [k, v.status]));
const ok = { count: 2, passed: 2, failed: 0, batchComplete: true, batchExit: 0, durationMs: 3 };
const record = (p, pl, files, runId = 'r1') => recordEvidence(p.root, pl, { runId, fileResults: Object.fromEntries(files.map((f) => [f, ok])) }, files, { index: p.index() });
const allRequired = (pl) => pl.counts.unaffected === 0 && pl.counts.cached === 0 && pl.counts.required === pl.universe;

describe('UVE-P2 safety invariant: the four allowed states', () => {
  it('a test is proven unaffected only by a certain native-authority proof, never by the JS closure alone', () => {
    // UVE-P2 L027
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const u = universeOf(p.root);
    const proven = plan(p, ['src/leaf.js'], { impact: nativeProvesAll(['tests/c.test.js', 'tests/d.test.js', 'tests/a.test.js'], { producerVersion: '7' }) });
    expect(proven.authority).toBe('native-impact');
    expect(st(proven)).toEqual({ 'tests/a.test.js': 'required', 'tests/b.test.js': 'required', 'tests/c.test.js': 'unaffected', 'tests/d.test.js': 'unaffected' });
    expect(proven.files['tests/c.test.js'].reasons[0]).toMatch(/native-impact proven unaffected \(producer 7\)/);
    // counterfactuals: the same closure-unaffected tests stay required without an accepted sound model
    for (const impact of [null, nativeProvesAll(u, { uncertain: true }), nativeProvesAll(u, { backend: 'js', authority: 'js-fallback-conservative' }), nativeProvesAll(['tests/c.test.js'])]) {
      const pl = plan(p, ['src/leaf.js'], { impact });
      expect(pl.files['tests/d.test.js'].status).toBe('required');
      expect(pl.files['tests/d.test.js'].jsHint).toBe('unaffected');
    }
  });

  it('missing index, stale graph, untrusted cache, incomplete fingerprint and unsupported dependency model each lead to conservative execution', () => {
    // UVE-P2 L030
    // missing index: no .cache/index on disk -> loadIndex fails -> everything required
    const p0 = mk(); p0.write('src/leaf.js', 'export const leaf = 2;\n');
    const missing = buildPlan({ root: p0.root, universe: universeOf(p0.root), changed: ['src/leaf.js'], lastEnv: null, impact: nativeProvesAll(universeOf(p0.root)) });
    expect(missing.forcedAll[0]).toMatch(/^index-unavailable/); expect(allRequired(missing)).toBe(true);
    // stale graph: index captured before the change (content no longer matches)
    const p1 = mk(); const oldIdx = p1.index(); p1.write('src/leaf.js', 'export const leaf = 2;\n');
    const stale = buildPlan({ root: p1.root, universe: universeOf(p1.root), changed: ['src/leaf.js'], index: oldIdx, lastEnv: null, impact: nativeProvesAll(universeOf(p1.root)) });
    expect(stale.forcedAll[0]).toMatch(/^index-content-mismatch/); expect(allRequired(stale)).toBe(true);
    // untrusted cache: a tampered evidence record is not reused (the untampered one is)
    const p2 = mk(); p2.write('src/leaf.js', 'export const leaf = 2;\n');
    expect(record(p2, plan(p2, ['src/leaf.js']), ['tests/a.test.js', 'tests/b.test.js']).written).toBe(2);
    expect(plan(p2, ['src/leaf.js']).files['tests/a.test.js'].status).toBe('cached');
    const keyA = plan(p2, ['src/leaf.js']).files['tests/a.test.js'].key;
    const fa = path.join(evidenceDir(p2.root), `${keyA}.json`);
    const rec = JSON.parse(fs.readFileSync(fa, 'utf8')); rec.receipt.runId = 'forged'; fs.writeFileSync(fa, JSON.stringify(rec));
    const tampered = plan(p2, ['src/leaf.js']);
    expect(tampered.files['tests/a.test.js'].status).toBe('required');
    expect(tampered.files['tests/b.test.js'].status).toBe('cached');
    // incomplete fingerprint: a closure file is unreadable -> no key, never evidence, stays required
    const p3 = mk({ ...BASIC, 'src/aux.js': 'export const aux = 1;\n', 'tests/a.test.js': "import { leaf } from '../src/leaf.js';\nimport { aux } from '../src/aux.js';\n" });
    const idx3 = p3.index(); p3.write('src/leaf.js', 'export const leaf = 2;\n');
    const idx3b = { ...idx3, files: p3.index().files };
    fs.rmSync(path.join(p3.root, 'src/aux.js'));
    const h = createHasher(p3.root);
    expect(evidenceKey('tests/a.test.js', buildGraph(p3.root, idx3b), h, sharedInputs(p3.root, h))).toBeNull();
    const inc = buildPlan({ root: p3.root, universe: universeOf(p3.root), changed: ['src/leaf.js'], index: idx3b, lastEnv: null, impact: nativeProvesAll(universeOf(p3.root)) });
    expect(inc.files['tests/a.test.js']).toMatchObject({ status: 'required', key: null });
    expect(recordEvidence(p3.root, inc, { runId: 'r', fileResults: { 'tests/a.test.js': ok } }, ['tests/a.test.js'], { index: idx3b }).written).toBe(0);
    // unsupported dependency model: a non-native / js-fallback impact answer cannot prove anything
    const p4 = mk(); p4.write('src/leaf.js', 'export const leaf = 2;\n');
    const js = plan(p4, ['src/leaf.js'], { impact: { ok: true, backend: 'js', authority: 'js-fallback-conservative', uncertain: false, provenUnaffected: universeOf(p4.root), plan: { fullRequired: false } } });
    expect(js.authority).toBe('conservative-fallback'); expect(js.counts.unaffected).toBe(0);
  });

  it('verified execution, valid cached evidence, verified non-impact and ranker additions are accounted and reported apart', () => {
    // UVE-P2 L032 L033 L034
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    record(p, plan(p, ['src/leaf.js']), ['tests/b.test.js']);
    const pl = plan(p, ['src/leaf.js']);
    expect(st(pl)).toEqual({ 'tests/a.test.js': 'required', 'tests/b.test.js': 'cached', 'tests/c.test.js': 'unaffected', 'tests/d.test.js': 'unaffected' });
    const sel = selectExecution(pl, { open: true, reason: 't' });
    expect(sel.execute).toEqual(['tests/a.test.js']);
    expect(sel.cached).toEqual(['tests/b.test.js']);
    expect(sel.skipped.sort()).toEqual(['tests/c.test.js', 'tests/d.test.js']);
    // verified execution = only planned files with complete passing results; cached/unaffected are never listed as executed
    const good = reconcileReceipt(sel.execute, { verdict: 'PASS', fileResults: { 'tests/a.test.js': ok } });
    expect(good).toMatchObject({ verdict: 'PASS', passed: ['tests/a.test.js'] });
    expect(reconcileReceipt(sel.execute, { verdict: 'PASS', fileResults: {} }).verdict).toBe('INCOMPLETE');
    const text = renderPlan(pl, sel);
    expect(text).toContain('Required fresh execution: 1'); expect(text).toContain('Valid reusable evidence: 1'); expect(text).toContain('Proven unaffected: 2');
    applyRanker(pl, { add: ['tests/d.test.js'] });
    expect(pl.files['tests/d.test.js'].reasons[0]).toMatch(/^ranker added \(was unaffected\)/);
    expect(pl.authority).toBe('native-impact');
    expect(pl.files['tests/c.test.js'].reasons[0]).toMatch(/^native-impact proven unaffected/);
  });
});

describe('UVE-P2 conservative inputs', () => {
  it('changed runtime or configuration inputs are identified by name and force every test required', () => {
    // UVE-P2 L045
    for (const f of ['vitest.config.js', 'package.json', '.env', '.nvmrc', 'tests/setup.js']) {
      const p = mk(); p.write(f, 'changed\n');
      const pl = plan(p, [f]);
      expect(pl.forcedAll[0]).toMatch(new RegExp(`^shared-input-changed: ${f.replace(/\./g, '\\.')} \\(`));
      expect(allRequired(pl)).toBe(true);
    }
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const env = plan(p, ['src/other.js'], { lastEnv: { node: 'v1', modules: '1', platform: 'plan9', arch: 'x' } });
    expect(env.forcedAll[0]).toMatch(/^environment-changed/); expect(allRequired(env)).toBe(true);
    // counterfactual: an ordinary source change is targeted, not forced
    const plain = plan(p, ['src/other.js']);
    expect(plain.forcedAll).toBeNull(); expect(plain.counts.unaffected).toBe(3);
  });

  it('database schema and migration changes are never treated as no-impact', () => {
    // UVE-P2 L064
    for (const f of ['db/migrations/003_add_col.sql', 'prisma/schema.prisma']) {
      const p = mk(); const idx = p.index(); p.write(f, 'ALTER TABLE x ADD y int;\n');
      const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: [f], index: idx, lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
      expect(pl.forcedAll[0]).toBe(`changed-not-in-import-graph: ${f}`);
      expect(allRequired(pl)).toBe(true);
      expect(shouldInvokeSemantic({ paths: [f] }).reasons.some((r) => r.startsWith('schema-migration:'))).toBe(true);
    }
    // a schema module inside the import graph reaches its consumers; unrelated tests stay provable
    const p = mk({ ...BASIC, 'src/db/schema.js': 'export const cols = ["a"];\n', 'tests/repo.test.js': "import { cols } from '../src/db/schema.js';\n" });
    p.write('src/db/schema.js', 'export const cols = ["a", "b"];\n');
    const pl = plan(p, ['src/db/schema.js']);
    expect(pl.files['tests/repo.test.js'].status).toBe('required'); expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
  });

  it('security policy changes keep every possibly governed test required', () => {
    // UVE-P2 L072
    for (const f of ['.claude/settings.json', 'config/security-policy.json', '.env.production']) {
      const p = mk(); const idx = p.index(); p.write(f, '{"deny":["*"]}\n');
      const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: [f], index: idx, lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
      expect(pl.forcedAll).not.toBeNull(); expect(allRequired(pl)).toBe(true);
    }
    const p = mk({ ...BASIC, 'src/security/policy.js': 'export const allow = [];\n', 'src/guard.js': "import { allow } from './security/policy.js';\nexport const guard = allow;\n", 'tests/guard.test.js': "import { guard } from '../src/guard.js';\n" });
    p.write('src/security/policy.js', 'export const allow = ["admin"];\n');
    const pl = plan(p, ['src/security/policy.js']);
    expect(pl.files['tests/guard.test.js'].status).toBe('required');
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
    expect(shouldInvokeSemantic({ paths: ['src/security/policy.js'] }).reasons.some((r) => r.startsWith('security-auth:'))).toBe(true);
  });

  it('generated code is still a test input: only UKit-owned outputs are ignored', () => {
    // UVE-P2 L060
    const p = mk({ ...BASIC, 'src/generated/client.js': 'export const api = 1;\n', 'tests/gen.test.js': "import { api } from '../src/generated/client.js';\n" });
    expect(isGeneratedPath('src/generated/client.js')).toBe(false);
    p.write('src/generated/client.js', 'export const api = 2; // regenerated\n');
    const pl = plan(p, ['src/generated/client.js']);
    expect(pl.ignoredGenerated).toEqual([]);
    expect(pl.files['tests/gen.test.js'].status).toBe('required');
    // generated output not tracked by the graph (e.g. a fresh codegen artifact) is conservative
    const q = mk(); const idx = q.index(); q.write('build/generated/types.d.ts', 'export type X = 1;\n');
    expect(allRequired(buildPlan({ root: q.root, universe: universeOf(q.root), changed: ['build/generated/types.d.ts'], index: idx, lastEnv: null, impact: nativeProvesAll(universeOf(q.root)) }))).toBe(true);
    // counterfactual: UKit's own generated outputs are the only ignored paths
    const r = plan(mk(), ['.cache/index/meta.json']);
    expect(r.ignoredGenerated).toEqual(['.cache/index/meta.json']); expect(r.counts.required).toBe(0);
  });

  it('dynamically generated test files and changed collection inputs stay fully accounted and required', () => {
    // UVE-P2 L232
    const p = mk(); const idx = p.index();
    p.write('tests/generated/case-7.test.js', '// emitted by a generator\n');
    const gen = buildPlan({ root: p.root, universe: universeOf(p.root), changed: [], index: idx, lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
    expect(gen.files['tests/generated/case-7.test.js']).toMatchObject({ status: 'required' });
    expect(gen.files['tests/generated/case-7.test.js'].reasons[0]).toMatch(/^not-in-index/);
    expect(assertInvariant(universeOf(p.root), gen.files).required).toBe(1);
    for (const f of ['tests/fixtures/cases.json', 'vitest.config.mts', 'vitest.workspace.js']) {
      const q = mk(); q.write(f, '[1,2,3]\n');
      const pl = plan(q, [f]);
      expect(pl.forcedAll[0]).toMatch(/^shared-input-changed/);
      expect(allRequired(pl)).toBe(true);
    }
  });

  it('graph construction resolves relative edges by extension and index file, skips packages and records unresolved imports', () => {
    // UVE-P2 L519
    const p = mk({ 'src/lib/index.js': 'export const l = 1;\n', 'src/a.js': 'export const a = 1;\n', 'src/m.js': "import './a';\nimport './lib';\nimport 'node:fs';\nimport 'lodash';\nimport './missing.js';\n", 'tests/m.test.js': "import '../src/m.js';\n" });
    const g = buildGraph(p.root, p.index());
    expect([...g.fwd.get('src/m.js')].sort()).toEqual(['src/a.js', 'src/lib/index.js']);
    expect([...g.rev.get('src/a.js')]).toEqual(['src/m.js']);
    expect([...g.fwd.get('tests/m.test.js')]).toEqual(['src/m.js']);
    expect([...g.unresolved.get('src/m.js')]).toEqual(['./missing.js']);
    expect(g.unresolved.has('tests/m.test.js')).toBe(false);
    for (const n of ['src/a.js', 'src/m.js', 'src/lib/index.js', 'tests/m.test.js']) expect(g.nodes.has(n)).toBe(true);
    expect([...g.nodes].some((n) => n.includes('lodash') || n.includes('node:fs'))).toBe(false);
  });
});
