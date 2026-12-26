// UVE safety-policy requirements: 349 (security/auth/integrity high-impact), 350 (public API / schema -> integration),
// 355 (rename provenance), 359 (probabilistic selection is advisory, never proven safe).
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan as buildPlanRaw, planWithUve, renderPlan, triggerFor, buildGraph, createHasher, sharedInputs, evidenceKey, writeEvidence, projectId, UVE_SCHEMA } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { shouldInvokeSemantic } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { makeProject, universeOf, BASIC, withNative, nativeProvesAll } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = (files = BASIC, o) => { const p = makeProject(files, o); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const plan = (p, changed, extra = {}) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null, ...extra });
const seedPass = (p, f) => {
  const h = createHasher(p.root);
  const key = evidenceKey(f, buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, {}));
  writeEvidence(p.root, { schema: UVE_SCHEMA, key, testFile: f, result: 'pass', durationMs: 1, candidate: 'c', createdAt: new Date().toISOString(),
    receipt: { runId: 'r', exitCode: 0, resultCount: 1, projectId: projectId(p.root), partial: false } });
  return key;
};

describe('349 security/auth/data-integrity are high-impact by default', () => {
  it.each(['src/auth/login.js', 'db/migrations/001_init.sql'])('semantic gate treats %s as a high-impact change', (f) => {
    const g = shouldInvokeSemantic({ paths: [f], evidenceComplete: true });
    expect(g.invoke).toBe(true);
    expect(g.reasons.length).toBeGreaterThan(0);
  });
  it('a lockfile change (dependency integrity) forces every test required', () => {
    expect(triggerFor('yarn.lock')).toBe('lockfile');
    const pl = plan(mk(), ['yarn.lock']);
    expect(pl.forcedAll && pl.counts.required === pl.universe).toBe(true);
  });
  it('an auth source change without native proof is never skipped (all dependents required, none unaffected)', () => {
    const p = mk({ ...BASIC, 'src/auth/login.js': 'export const login = 1;\n', 'tests/auth.test.js': "import '../src/auth/login.js';\n" });
    const idx = p.index(); p.write('src/auth/login.js', 'export const login = 2;\n');
    const pl = buildPlanRaw({ root: p.root, universe: universeOf(p.root), changed: ['src/auth/login.js'], index: idx, lastEnv: null, impact: { ok: false, backend: null, reason: 'native-unavailable' } });
    expect(pl.counts.unaffected).toBe(0);
    expect(pl.authority).toBe('conservative-fallback');
  });
});

describe('350 public API / storage schema changes reach downstream integration tests', () => {
  it('a change to an exported module makes the integration test that consumes it (transitively) required', () => {
    const p = mk({ ...BASIC, 'src/api/index.js': "export { leaf } from '../leaf.js';\n", 'tests/integration/api.test.js': "import { leaf } from '../../src/api/index.js';\n" });
    p.write('src/leaf.js', 'export const leaf = 9;\n');
    const pl = plan(p, ['src/leaf.js']);
    expect(pl.files['tests/integration/api.test.js'].status).toBe('required');
    expect(pl.files['tests/d.test.js'].status).toBe('unaffected');
  });
  it.each(['db/migrations/002_add_col.sql', 'prisma/schema.prisma'])('schema/migration file %s (outside the import graph) invalidates broadly', (f) => {
    const p = mk(); const idx = p.index(); p.write(f, 'x\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: [f], index: idx, lastEnv: null });
    expect(pl.forcedAll && pl.counts.required === pl.universe).toBe(true);
    expect(pl.forcedAll[0]).toMatch(/changed-not-in-import-graph/);
  });
});

describe('355 rename provenance', () => {
  it('a renamed test file (same content) is required, never falsely cached, and old-path evidence is not consulted', () => {
    const p = mk(); const idx = p.index();
    const key = seedPass(p, 'tests/b.test.js');
    const content = BASIC['tests/b.test.js'];
    p.write('tests/renamed-b.test.js', content);
    // old path removed (git mv): both paths appear in the change set
    fs.rmSync(path.join(p.root, 'tests/b.test.js'));
    const idx2 = p.index();
    expect(idx2.files.some((f) => f.filePath === 'tests/b.test.js')).toBe(false);
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['tests/b.test.js', 'tests/renamed-b.test.js'], index: idx2, lastEnv: null });
    expect(pl.files['tests/renamed-b.test.js'].status).toBe('required');
    // the vanished old path is unknown to the index: UVE falls back to the full suite (stricter than per-file), never a cache hit
    expect(pl.forcedAll[0]).toMatch(/changed-not-in-import-graph: tests\/b\.test\.js/);
    expect(pl.files['tests/b.test.js']).toBeUndefined();
    expect(key).toMatch(/^[a-f0-9]{64}$/); expect(idx).toBeTruthy();
  });
  it('old-path evidence is not reused for a different file: content change under the same name misses the cache', () => {
    const p = mk(); const oldKey = seedPass(p, 'tests/b.test.js');
    p.write('tests/b.test.js', "import { top } from '../src/top.js';\nexpect(top).toBe(3);\n");
    p.write('src/leaf.js', 'export const leaf = 2;\n');
    const h = createHasher(p.root);
    const newKey = evidenceKey('tests/b.test.js', buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, {}));
    expect(newKey).not.toBe(oldKey);
    expect(plan(p, ['src/leaf.js']).files['tests/b.test.js'].status).toBe('required');
  });
  it('documented behavior: evidence is bound to the test path, so an identical copy elsewhere never shares a key', () => {
    // A path decides which config, setup files and relative fixtures apply, so equal text at another path is another test.
    const p = mk(); const k1 = seedPass(p, 'tests/b.test.js');
    p.write('tests/copy-b.test.js', BASIC['tests/b.test.js']);
    const h = createHasher(p.root);
    const k2 = evidenceKey('tests/copy-b.test.js', buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, {}));
    expect(k2).toMatch(/^[a-f0-9]{64}$/); expect(k2).not.toBe(k1);
    p.write('src/leaf.js', `${BASIC['src/leaf.js']}`);
    const files = plan(p, ['src/leaf.js']).files; // both reach the change; only the recorded path is reusable
    expect([files['tests/b.test.js'].status, files['tests/copy-b.test.js'].status]).toEqual(['cached', 'required']);
    expect(plan(p, ['tests/copy-b.test.js']).files['tests/copy-b.test.js'].status).toBe('required');
  });
});

describe('359 probabilistic selection is never labeled proven safe', () => {
  const FILES = { ...BASIC, 'src/auth.js': 'export const auth = 1;\n' };
  const run = async (decide) => {
    const p = mk(FILES); p.write('src/auth.js', 'export const auth = 2;\n');
    const u = universeOf(p.root);
    return planWithUve({ root: p.root, universe: u, changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u, { producerVersion: '1' }), semanticEnabled: true, decide });
  };
  it('a semantic-added test is labeled as ranker-added, not as native proof', async () => {
    const pl = await run(async () => ({ status: 'ok', observedModel: 'fake', suggestions: [{ testId: 'tests/d.test.js', action: 'add', reason: 'hidden dep' }] }));
    const f = pl.files['tests/d.test.js'];
    expect(f.status).toBe('required');
    expect(f.reasons[0]).toMatch(/ranker added/);
    expect(pl.authority).toBe('native-impact'); // label of the deterministic base, never of the ranker addition
    expect(f.status).not.toBe('unaffected'); expect(f.status).not.toBe('cached');
    expect(pl.semantic.status).toBe('applied');
  });
  it('the semantic lane cannot make anything skippable: removals ignored, native-proven set only shrinks required never grows', async () => {
    const base = await run(async () => ({ status: 'unavailable' }));
    const pl = await run(async () => ({ status: 'ok', suggestions: [{ testId: 'tests/c.test.js', action: 'remove' }, { testId: 'tests/a.test.js', action: 'remove' }] }));
    const req = (x) => Object.keys(x.files).filter((k) => x.files[k].status === 'required');
    for (const r of req(base)) expect(req(pl)).toContain(r);
    expect(pl.authority).toBe('native-impact'); // authority label is from native evidence only
  });
  it('plan authority is never upgraded by the semantic lane: without native proof it stays conservative-fallback', async () => {
    const p = mk(FILES); p.write('src/auth.js', 'export const auth = 2;\n');
    const pl = await planWithUve({ root: p.root, universe: universeOf(p.root), changed: ['src/auth.js'], index: p.index(), lastEnv: null, impact: { ok: false, backend: null, reason: 'native-unavailable' },
      semanticEnabled: true, decide: async () => ({ status: 'ok', suggestions: [{ testId: 'tests/d.test.js', action: 'add' }] }) });
    expect(pl.authority).toBe('conservative-fallback');
    expect(pl.authority).not.toMatch(/native|proven/);
    expect(pl.counts.unaffected).toBe(0);
  });
  // 2026-12-09: uve.mjs edits change rulesHash (recorded shadow evidence must be re-recorded); residual risk tracked in docs/release/uve-threat-model.md.
  it('the plan text names a semantic addition as the model\'s suggestion and never counts it as proven', async () => {
    const suggest = (suggestions) => run(async () => ({ status: 'ok', observedModel: 'fake', suggestions }));
    const line = (pl, start) => renderPlan(pl).split('\n').find((l) => l.startsWith(start));
    const none = await suggest([]); const one = await suggest([{ testId: 'tests/d.test.js', action: 'add', reason: 'hidden dep' }]);
    expect(line(one, 'Model suggestions (')).toMatch(/: 1 test\(s\) added$/); expect(line(one, 'Ranker added')).toBe('Ranker added 1 test(s)'); expect(line(none, 'Ranker added')).toBeUndefined();
    const proven = (pl) => Number(/\d+/.exec(line(pl, 'Proven unaffected:'))[0]); expect(proven(one)).toBe(proven(none) - 1);
  });
});
