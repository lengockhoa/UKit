import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  shouldInvokeSemantic, suggestAdditionalTests, buildPrompt, createContractDecide,
} from '../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { evaluate, cases, universe as evalUniverse, leakageCheck, instrument, withFabricatedSuggestions, excerpts, EXCERPT_CAP } from '../../scripts/uve/eval-semantic.mjs';

const universe = ['tests/a.test.js', 'tests/b.test.js', 'tests/auth.test.js'];
const change = { paths: ['src/schema/x.sql'] };
const ok = (suggestions, extra = {}) => async () => ({ status: 'ok', observedModel: 'm1', suggestions, ...extra });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'uvesem-'));

describe('shouldInvokeSemantic', () => {
  it('skips ordinary paths with complete evidence', () => {
    expect(shouldInvokeSemantic({ paths: ['src/util/format.js', 'README.md'] })).toEqual({ invoke: false, reasons: [] });
  });
  it.each([
    ['src/contracts/order.js', 'contract'],
    ['db/migrations/001.sql', 'schema-migration'],
    ['src/auth/login.js', 'security-auth'],
    ['src/billing/rules.js', 'business-rule'],
    ['src/api/users.js', 'public-api'],
    ['lib/index.js', 'public-api'],
  ])('triggers on %s', (p, tag) => {
    const r = shouldInvokeSemantic({ paths: [p] });
    expect(r.invoke).toBe(true);
    expect(r.reasons.some((x) => x.startsWith(tag))).toBe(true);
  });
  it('triggers on dynamic edges, incomplete evidence, security symbol', () => {
    expect(shouldInvokeSemantic({ paths: ['a.js'], dynamicEdges: ['b.js'] }).invoke).toBe(true);
    expect(shouldInvokeSemantic({ paths: ['a.js'], evidenceComplete: false }).invoke).toBe(true);
    expect(shouldInvokeSemantic({ paths: ['a.js'], symbols: ['checkPermission'] }).invoke).toBe(true);
  });
});

describe('suggestAdditionalTests', () => {
  it('skips (no decide call) when not triggered', async () => {
    let called = 0;
    const r = await suggestAdditionalTests({ change: { paths: ['a.js'] }, universe, symbols: [], decide: async () => { called++; } });
    expect(r.status).toBe('skipped'); expect(called).toBe(0); expect(r.uncertain).toEqual([]);
  });
  it('adds valid ids, rejects fabricated ids and fabricated symbols', async () => {
    const r = await suggestAdditionalTests({ change, universe, symbols: ['foo'], decide: ok([
      { testId: 'tests/a.test.js', action: 'add', reason: 'r', symbols: ['foo'] },
      { testId: 'tests/ghost.test.js', action: 'add' },
      { testId: 'tests/b.test.js', action: 'add', symbols: ['nope'] },
    ]) });
    expect(r.added).toEqual(['tests/a.test.js']);
    expect(r.rejected).toBe(2);
    expect(r.hypotheses.map((h) => h.status)).toEqual(['validated', 'rejected', 'rejected']);
    expect(r.hypotheses[0].modelId).toBe('m1');
    expect(r.hypotheses[0].contextDigest).toMatch(/^[0-9a-f]{64}$/);
  });
  it('ignores remove/skip output and logs it', async () => {
    const r = await suggestAdditionalTests({ change, universe, symbols: [], decide: ok([
      { testId: 'tests/a.test.js', action: 'remove' }, { testId: 'tests/b.test.js', action: 'skip' },
    ]) });
    expect(r.added).toEqual([]);
    expect(r.ignored.map((i) => i.action)).toEqual(['remove', 'skip']);
  });
  it('keeps mandatory security tests regardless of model output', async () => {
    const r = await suggestAdditionalTests({ change, universe, symbols: [], decide: ok([{ testId: 'tests/auth.test.js', action: 'remove' }]) });
    expect(r.mandatory).toContain('tests/auth.test.js');
    const flagged = await suggestAdditionalTests({ change, universe: [{ id: 'tests/x.test.js', mandatory: true }], symbols: [], decide: ok([]) });
    expect(flagged.mandatory).toEqual(['tests/x.test.js']);
  });
  it('mandatory tests are never counted provenUnaffected', async () => {
    const r = await suggestAdditionalTests({ change, universe, symbols: [], decide: ok([]), provenUnaffected: ['tests/auth.test.js', 'tests/a.test.js'] });
    expect(r.provenUnaffected).toEqual(['tests/a.test.js']);
    expect(r.uncertain).toEqual(['tests/b.test.js']);
  });
  it.each([
    ['throws', async () => { throw new Error('x'); }],
    ['timeout', async () => ({ status: 'timeout' })],
    ['invalid', async () => ({ status: 'invalid', suggestions: [{ testId: 'tests/a.test.js' }] })],
    ['null', async () => null],
  ])('unavailable path: %s', async (_n, decide) => {
    const r = await suggestAdditionalTests({ change, universe, symbols: [], decide });
    expect(r.status).toBe('unavailable'); expect(r.added).toEqual([]);
    expect(r.uncertain.length).toBeGreaterThan(0);
  });
  it('no decide fn -> unavailable', async () => {
    expect((await suggestAdditionalTests({ change, universe })).status).toBe('unavailable');
  });
  it('unknown model -> UNKNOWN', async () => {
    const r = await suggestAdditionalTests({ change, universe, symbols: [], decide: async () => ({ status: 'ok', suggestions: [{ testId: 'tests/a.test.js' }] }) });
    expect(r.hypotheses[0].modelId).toBe('UNKNOWN');
  });
  it('reuses cached hypotheses; recomputes when input changes', async () => {
    const storePath = path.join(tmp(), 's.json');
    let calls = 0;
    const decide = async () => { calls++; return { status: 'ok', observedModel: 'm', suggestions: [{ testId: 'tests/a.test.js' }] }; };
    const a = await suggestAdditionalTests({ change, universe, symbols: [], decide, storePath });
    const b = await suggestAdditionalTests({ change, universe, symbols: [], decide, storePath });
    expect(calls).toBe(1); expect(b.cached).toBe(true); expect(b.added).toEqual(a.added);
    expect(JSON.parse(fs.readFileSync(storePath, 'utf8')).schemaVersion).toBe(1);
    const c = await suggestAdditionalTests({ change: { paths: ['src/schema/y.sql'] }, universe, symbols: [], decide, storePath });
    expect(calls).toBe(2); expect(c.contextDigest).not.toBe(a.contextDigest);
  });
  it('corrupt store is ignored', async () => {
    const storePath = path.join(tmp(), 's.json'); fs.writeFileSync(storePath, '{bad');
    const r = await suggestAdditionalTests({ change, universe, symbols: [], decide: ok([{ testId: 'tests/a.test.js' }]), storePath });
    expect(r.added).toEqual(['tests/a.test.js']);
  });
});

describe('buildPrompt redaction', () => {
  // Assembled at runtime so no vendor-formatted literal sits in the source file.
  const SECRET = ['sk', 'ant', 'api03'].join('-') + '-' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd';
  it('never includes .env path/content or secret-bearing snippets', () => {
    const p = buildPrompt({ change: { paths: ['.env', 'src/a.js', 'src/b.js', '../etc/passwd', '/abs/x.js'] }, universe, symbols: [],
      snippets: { '.env': `KEY=${SECRET}`, 'src/a.js': `const k="${SECRET}"`, 'src/b.js': 'export const ok = 1;' } });
    expect(p.text).not.toContain(SECRET);
    expect(p.text).not.toContain('.env');
    expect(p.text).not.toContain('passwd');
    expect(p.text).toContain('export const ok');
    expect(p.statePacket.paths).toEqual(['src/a.js', 'src/b.js']);
    expect(p.withheld.length).toBeGreaterThanOrEqual(4);
  });
  it('digest is stable and changes with input', () => {
    const a = buildPrompt({ change, universe, symbols: ['s'] });
    expect(buildPrompt({ change, universe, symbols: ['s'] }).contextDigest).toBe(a.contextDigest);
    expect(buildPrompt({ change, universe, symbols: ['t'] }).contextDigest).not.toBe(a.contextDigest);
    expect(buildPrompt({ change, universe: [...universe, 'tests/c.test.js'], symbols: ['s'] }).contextDigest).not.toBe(a.contextDigest);
  });
});

describe('createContractDecide', () => {
  it('maps add answers, drops no_change, passes status', async () => {
    const decide = createContractDecide(async () => ({ status: 'accepted', observedModel: 'gpt-x', answers: [
      { decisionKey: 'uve.add-test.v1#tests/a.test.js', value: 'add', validationStatus: 'valid' },
      { decisionKey: 'uve.add-test.v1#tests/b.test.js', value: 'no_change', validationStatus: 'valid' },
    ] }));
    const r = await suggestAdditionalTests({ change, universe, symbols: [], decide });
    expect(r.added).toEqual(['tests/a.test.js']); expect(r.modelId).toBe('gpt-x');
  });
  it('unavailable transport -> unavailable', async () => {
    const decide = createContractDecide(async () => ({ status: 'unavailable', answers: [] }));
    expect((await suggestAdditionalTests({ change, universe, symbols: [], decide })).status).toBe('unavailable');
  });
});

describe('eval fixture', () => {
  it('has >=5 hidden-dependency cases; fake oracle recovers them', async () => {
    expect(cases.length).toBeGreaterThanOrEqual(5);
    const r = await evaluate({ decideFor: (c) => ok(c.hidden.map((testId) => ({ testId, action: 'add' }))) });
    expect(r.recall).toBe(1);
    expect(evalUniverse).toContain('tests/unrelated.test.js');
  });
  it('prompts carry no answer leakage (req 732)', () => {
    const rows = leakageCheck();
    expect(rows).toHaveLength(cases.length);
    expect(rows.every((r) => r.leaked === false && r.testsIsFullUniverse && !r.whyLeaked)).toBe(true);
  });
  it('excerpt variant prompts carry no answer leakage and uniform test heads (req 732)', () => {
    const rows = leakageCheck('excerpts');
    expect(rows.every((r) => r.leaked === false && r.testHeadsUniform)).toBe(true);
    expect(Object.keys(excerpts.tests).sort()).toEqual([...evalUniverse].sort());
    for (const c of cases) expect(JSON.stringify(excerpts).includes(c.why)).toBe(false);
  });
  it('buildPrompt caps test heads, drops ids outside the universe and secret-bearing heads', () => {
    const ghToken = `ghp_${'a'.repeat(36)}`;
    const p = buildPrompt({ change, universe, symbols: [], maxSnippet: EXCERPT_CAP, testSnippets: {
      'tests/a.test.js': 'x'.repeat(5000), 'tests/ghost.test.js': 'import x', 'tests/b.test.js': `const k = "${ghToken}";` } });
    expect(p.statePacket.testExcerpts['tests/a.test.js']).toHaveLength(EXCERPT_CAP);
    expect(p.statePacket.testExcerpts['tests/ghost.test.js']).toBeUndefined();
    expect(p.statePacket.testExcerpts['tests/b.test.js']).toBeUndefined();
    expect(p.withheld).toContain('tests/b.test.js#secret');
    expect(buildPrompt({ change, universe, symbols: [] }).statePacket).not.toHaveProperty('testExcerpts');
  });
  it('test excerpts get the same absolute, .. and root-escape checks as changed paths', () => {
    const uni = ['/etc/a.test.js', 'tests/../../x.test.js', 'tests/ok.test.js'];
    const ts = Object.fromEntries(uni.map((id) => [id, 'import x']));
    const p = buildPrompt({ change, universe: uni, symbols: [], testSnippets: ts, root: '/repo' });
    expect(Object.keys(p.statePacket.testExcerpts || {})).toEqual(['tests/ok.test.js']);
    expect(p.withheld).toEqual(expect.arrayContaining(['a.test.js', 'x.test.js']));
    const slash = buildPrompt({ change: { paths: ['src/a.js'] }, universe: ['tests/ok.test.js'], symbols: [], testSnippets: { 'tests/ok.test.js': 'x' }, root: '/repo/' });
    expect(slash.statePacket.paths).toEqual(['src/a.js']);
    expect(Object.keys(slash.statePacket.testExcerpts)).toEqual(['tests/ok.test.js']);
  });
  it('live guard wrapper: fabricated id rejected, remove ignored, hidden id still added (req 719)', async () => {
    const fakeBatch = async ({ questions }) => ({ status: 'accepted', observedModel: 'm', answers: questions.map((q) => ({
      decisionKey: q.decisionKey, validationStatus: 'valid', value: q.decisionKey.endsWith('tests/checkout.test.js') ? 'add' : 'no_change' })) });
    const { wrapped, calls } = instrument(fakeBatch, () => 0);
    const r = await evaluate({ decideFor: () => withFabricatedSuggestions(createContractDecide(wrapped)) });
    expect(calls).toHaveLength(cases.length);
    expect(r.per.every((p) => p.rejected === 1 && p.ignored === 1 && !p.added.includes('tests/fabricated-ghost.test.js'))).toBe(true);
    expect(r.per.find((p) => p.id === 'config-key').recovered).toBe(1);
  });
});
