// @test-size medium
// Batch 9 (UVE semantic lane): add-only, validated, deduplicated, budgeted, fail-open. 12 cases, temp fs only.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { planWithUve } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { suggestAdditionalTests, createContractDecide, buildPrompt } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const FILES = { ...BASIC, 'src/auth.js': 'export const auth = 1;\n' };
const setup = () => { const p = makeProject(FILES); projects.push(p); p.write('src/auth.js', 'export const auth = 2;\n'); return p; };
const go = (p, extra) => planWithUve({ root: p.root, universe: universeOf(p.root), changed: ['src/auth.js'], index: p.index(), lastEnv: null,
  impact: nativeProvesAll(universeOf(p.root), { producerVersion: '1' }), ...extra });
const statuses = (pl) => Object.fromEntries(Object.entries(pl.files).map(([k, v]) => [k, v.status]));
const CHANGE = { paths: ['src/auth.js'] };
const UNI = ['tests/a.test.js', 'tests/b.test.js'];
const FAKE_SECRET = `${'AKIA'}${'IOSFODNN7EXAMPLE'}`;

describe('semantic lane safety (w181)', () => {
  it('no decider or model config is needed: default plan is complete and semantic is skipped', async () => {
    const p = setup();
    const pl = await go(p, {});
    expect(pl.semantic).toMatchObject({ status: 'skipped', reason: 'disabled' });
    expect(pl.counts.required + pl.counts.unaffected + pl.counts.cached + pl.counts.executed).toBe(pl.universe);
    expect(pl.authority).toBe('native-impact');
  });
  it('unavailable, throwing and malformed decider output all leave the deterministic statuses untouched', async () => {
    const p = setup();
    const base = await go(p, { semanticEnabled: false });
    for (const decide of [async () => ({ status: 'unavailable' }), async () => { throw new Error('timeout'); }, async () => ({ status: 'ok', observedModel: 'm', suggestions: 'garbage' }), async () => ({ status: 'invalid' })]) {
      const pl = await go(p, { semanticEnabled: true, decide });
      expect(statuses(pl)).toEqual(statuses(base));
      expect(pl.ranker.added).toEqual([]);
    }
  });
  it('a decider can never make a required test unaffected: remove suggestions are ignored', async () => {
    const p = setup();
    const base = await go(p, { semanticEnabled: false, impact: null });
    expect(base.counts.unaffected).toBe(0);
    const pl = await go(p, { semanticEnabled: true, impact: null, decide: async () => ({ status: 'ok', observedModel: 'm', suggestions: universeOf(p.root).flatMap((t) => [{ testId: t, action: 'remove' }, { testId: t, action: 'skip' }, { testId: t, action: 'unaffected' }]) }) });
    expect(pl.counts.unaffected).toBe(0);
    expect(statuses(pl)).toEqual(statuses(base));
    expect(Object.values(pl.files).every((f) => f.status === 'required')).toBe(true);
  });
  it('opt-in semantic lane without symbols or store adds a universe test as required, rejects unknown IDs and never claims native proof', async () => {
    const p = setup();
    const pl = await go(p, { semanticEnabled: true, decide: async () => ({ status: 'ok', observedModel: 'fake', suggestions: [{ testId: 'tests/d.test.js', action: 'add', reason: 'hidden dep' }, { testId: 'tests/ghost.test.js', action: 'add', reason: 'unknown' }] }) });
    const e = pl.files['tests/d.test.js'];
    expect(e.status).toBe('required');
    expect(e.reasons[0]).toMatch(/^ranker added \(was unaffected\)/);
    expect(pl.semantic.status).toBe('applied');
    expect(pl.semantic.added).toEqual(['tests/d.test.js']);
    expect(pl.files).not.toHaveProperty(['tests/ghost.test.js']);
  });
});

describe('semantic result validation + dedupe + budgets (w181)', () => {
  it('only universe test ids whose referenced symbols exist in the change are validated', async () => {
    const decide = async () => ({ status: 'ok', observedModel: 'm', suggestions: [
      { testId: 'tests/a.test.js', symbols: ['login'] }, { testId: 'tests/ghost.test.js' }, { testId: 'tests/b.test.js', symbols: ['notInChange'] }, { reason: 'no id' }] });
    const r = await suggestAdditionalTests({ change: CHANGE, universe: UNI, symbols: ['login'], decide });
    expect(r.added).toEqual(['tests/a.test.js']);
    expect(r.rejected).toBe(3);
    expect(r.hypotheses.filter((h) => h.status === 'validated').map((h) => h.testId)).toEqual(['tests/a.test.js']);
  });
  it('hypotheses stay distinct from verified evidence: modelId, digest and status are recorded, nothing is proven', async () => {
    const r = await suggestAdditionalTests({ change: CHANGE, universe: UNI, decide: async () => ({ status: 'ok', observedModel: 'fake-m', suggestions: [{ testId: 'tests/a.test.js', reason: 'r' }] }) });
    expect(r.hypotheses).toHaveLength(1);
    expect(r.hypotheses[0]).toMatchObject({ testId: 'tests/a.test.js', modelId: 'fake-m', status: 'validated' });
    expect(r.hypotheses[0].contextDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(r.provenUnaffected).toEqual([]);
  });
  it('identical context is deduplicated through the store; changed context calls the decider again', async () => {
    const p = makeProject({}); projects.push(p);
    const storePath = path.join(p.root, 'sem.json'); let calls = 0;
    const decide = async () => { calls++; return { status: 'ok', observedModel: 'm', suggestions: [{ testId: 'tests/a.test.js' }] }; };
    const r1 = await suggestAdditionalTests({ change: CHANGE, universe: UNI, decide, storePath });
    const r2 = await suggestAdditionalTests({ change: CHANGE, universe: UNI, decide, storePath });
    expect(calls).toBe(1); expect(r1.cached).toBe(false); expect(r2.cached).toBe(true);
    expect(r2.added).toEqual(r1.added); expect(r2.contextDigest).toBe(r1.contextDigest);
    await suggestAdditionalTests({ change: { paths: ['src/auth.js', 'src/token.js'] }, universe: UNI, decide, storePath });
    expect(calls).toBe(2);
    expect(JSON.parse(fs.readFileSync(storePath, 'utf8')).byDigest[r1.contextDigest]).toBeTruthy();
  });
  it('request is bounded: snippet cap, no test bodies by default, deadline passed to the decider', async () => {
    const universe = Array.from({ length: 3000 }, (_, i) => `tests/t${i}.test.js`);
    let req;
    await suggestAdditionalTests({ change: CHANGE, universe, snippets: { 'src/auth.js': 'x'.repeat(50000) }, deadlineMs: 1234, decide: async (r) => { req = r; return { status: 'unavailable' }; } });
    expect(req.deadlineMs).toBe(1234);
    expect(req.statePacket.excerpts['src/auth.js'].length).toBe(2000);
    expect(req.statePacket.testExcerpts).toBeUndefined();
    expect(JSON.stringify(req.statePacket).length).toBeLessThan(150000);
    const p = buildPrompt({ change: CHANGE, universe: ['tests/a.test.js'], testSnippets: { 'tests/a.test.js': 'y'.repeat(9000) } });
    expect(p.statePacket.testExcerpts['tests/a.test.js'].length).toBe(2000);
  });
  it('sensitive paths and secret-bearing snippets are withheld from the request', () => {
    const p = buildPrompt({ change: { paths: ['.env', 'src/auth.js'] }, universe: UNI, snippets: { 'src/auth.js': `const k = "${FAKE_SECRET}";` } });
    expect(p.statePacket.paths).not.toContain('.env');
    expect(p.withheld.length).toBeGreaterThan(0);
    expect(p.statePacket.excerpts['src/auth.js']).toBeUndefined();
    expect(p.text).not.toContain(FAKE_SECRET);
  });
  it('contract bridge: one choice question per candidate, max 8, only valid add answers become suggestions', async () => {
    let seen;
    const requestBatch = async (req, opts) => { seen = { req, opts };
      return { status: 'partial', observedModel: 'gw', answers: [
        { decisionKey: 'uve.add-test.v1#tests/t1.test.js', validationStatus: 'valid', value: 'add', testId: 'tests/t1.test.js' },
        { decisionKey: 'uve.add-test.v1#tests/t2.test.js', validationStatus: 'invalid', value: 'add', testId: 'tests/t2.test.js' },
        { decisionKey: 'uve.add-test.v1#tests/t3.test.js', validationStatus: 'valid', value: 'no_change', testId: 'tests/t3.test.js' }] }; };
    const universe = Array.from({ length: 20 }, (_, i) => `tests/t${i}.test.js`);
    const r = await suggestAdditionalTests({ change: CHANGE, universe, decide: createContractDecide(requestBatch, { projectRoot: '/x' }) });
    expect(seen.req.questions).toHaveLength(8);
    expect(seen.req.questions.every((q) => q.kind === 'choice' && q.candidates.join() === 'add,no_change')).toBe(true);
    expect(seen.opts).toEqual({ projectRoot: '/x' });
    expect(r.added).toEqual(['tests/t1.test.js']);
    expect(r.modelId).toBe('gw');
  });
  it('contract bridge never throws: a failing gateway surfaces as unavailable', async () => {
    const r = await suggestAdditionalTests({ change: CHANGE, universe: UNI, decide: createContractDecide(async () => { throw new Error('net'); }) });
    expect(r.status).toBe('unavailable'); expect(r.added).toEqual([]);
  });
  it('mandatory (security) tests are never treated as skippable-uncertain', async () => {
    const r = await suggestAdditionalTests({ change: CHANGE, universe: ['tests/auth.test.js', 'tests/a.test.js'], provenUnaffected: ['tests/auth.test.js', 'tests/a.test.js'], selected: [], decide: async () => ({ status: 'unavailable' }) });
    expect(r.mandatory).toEqual(['tests/auth.test.js']);
    expect(r.provenUnaffected).toEqual(['tests/a.test.js']);
    expect(r.uncertain).not.toContain('tests/auth.test.js');
  });
});
