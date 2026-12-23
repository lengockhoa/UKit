// UVE part 2, the optional semantic lane as shipped: planWithUve with the lane switched on in the project configuration and the real
// decision client; only the network is replaced. The project is a real git repository with a real index and the real native binary.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeShop, applyScenario, FILES, SCENARIOS, summarize } from '../../../scripts/bench/uve-semantic-live.mjs';
import { planWithUve, repoPrebuiltBin } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { collectEvidence, createContractDecide, SEMANTIC_LIMITS } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { REPO } from './l2-project.mjs';

const KEY = ['unit', 'test', 'lane', 'key'].join('-');
const NATIVE = repoPrebuiltBin(REPO);
let shop; let home; const requests = []; let answer = () => 'no_change'; let httpStatus = 200;
const STORE = () => path.join(shop.root, '.ukit/storage/uve/semantic.json');
const stateOf = (body) => { const text = body.messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n'); return text; };

const reply = (body) => {
  // Answers in the shape the request asked for: the combined decide tool, or one tool per question.
  const fns = body.tools.map((x) => x.function);
  // the second request (what else the change may touch) offers other choices: answered with the harmless one
  const of = (k, spec) => { const a = answer(k.split('#')[1] ?? k); return !spec?.enum || spec.enum.includes(a) ? a : spec.enum.find((x) => ['independent', 'not_affected', 'none', 'covered'].includes(x)); };
  const calls = fns.length === 1 && fns[0].name === 'decide'
    ? [{ id: 'c0', type: 'function', function: { name: 'decide', arguments: JSON.stringify(Object.fromEntries(Object.entries(fns[0].parameters.properties).map(([k, spec]) => [k, of(k, spec)]))) } }]
    : fns.map((f, i) => ({ id: `c${i}`, type: 'function', function: { name: f.name, arguments: JSON.stringify({ value: of(f.name, f.parameters?.properties?.value) }) } }));
  return { model: 'stub-model', choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: calls } }] };
};

// The graph now follows the shop's own loader (code made at run time), so its consumers are required without a question. What stays
// for the lane is a consumer that names the rules only to another program: no import, no path and no loader leads to them.
const PORTAL = 'tests/portal.test.js';
FILES['src/portal.js'] = "export const menu = (send) => send('src/permission', 'rules');\n";
FILES[PORTAL] = "import { it, expect } from 'vitest';\nimport { menu } from '../src/portal.js';\nit('asks for the menu', () => { expect(menu((...x) => x.length)).toBe(2); });\n";

beforeAll(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-sem-home-'));
  fs.mkdirSync(path.join(home, '.ukit/storage'), { recursive: true });
  // the owner's key lives only in the home file, as `ukit` stores it
  fs.writeFileSync(path.join(home, '.ukit/storage/gatewayDecision.json'), JSON.stringify({ UKIT_DECISION_API_KEY: KEY, UKIT_DECISION_BASE_URL: 'https://gateway.invalid' }));
  vi.stubEnv('HOME', home); vi.stubEnv('USERPROFILE', home); vi.stubEnv('UKIT_DECISION_API_KEY', ''); vi.stubEnv('UKIT_DECISION_BASE_URL', '');
  if (NATIVE) vi.stubEnv('UKIT_NATIVE_BIN', NATIVE);
  // after the environment is set: the first run and the later plans belong to one user and one environment
  shop = makeShop(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-sem-'))));
  fs.mkdirSync(path.join(shop.root, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(shop.root, '.ukit/storage/config.json'), JSON.stringify({ uve: { semantic: { enabled: true } } }));
  vi.stubGlobal('fetch', async (url, init) => { const body = JSON.parse(init.body); requests.push({ url: String(url), headers: init.headers, body }); return new Response(JSON.stringify(reply(body)), { status: httpStatus, headers: { 'content-type': 'application/json' } }); });
}, 60_000);
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); for (const d of [shop?.root, home]) if (d) fs.rmSync(d, { recursive: true, force: true }); });
afterEach(() => { requests.length = 0; answer = () => 'no_change'; httpStatus = 200; fs.rmSync(STORE(), { force: true }); fs.rmSync(path.join(shop.root, '.ukit/storage/cache/decision-circuit.json'), { force: true }); });

const scenario = (id) => SCENARIOS.find((s) => s.id === id);
const plan = (s, extra = {}) => planWithUve({ root: shop.root, universe: shop.tests, changed: [s.file], ...extra });
const during = async (id, fn) => { const s = scenario(id); const undo = applyScenario(shop, s); try { return await fn(s); } finally { undo(); } };

describe.skipIf(!NATIVE)('the semantic lane as shipped', () => {
  it('UVE-P2:L389 asks with the changed code and each test\'s linking lines, using the key from the home file, and runs what was discovered', async () => {
    await during('permission-rule', async (s) => {
      answer = (id) => (id === PORTAL ? 'add' : 'no_change');
      const graph = (await plan(s, { semanticEnabled: false })).files;
      expect([graph['tests/admin-panel.test.js'].status, graph[PORTAL].status]).toEqual(['required', 'unaffected']);
      const p = await plan(s);
      expect(p.semantic).toMatchObject({ status: 'applied', added: [PORTAL], modelId: 'stub-model', cached: false });
      expect(p.files[PORTAL].status).toBe('required');
      expect(JSON.stringify(requests[0].headers)).toContain(KEY);
      const sent = requests.map((r) => stateOf(r.body)).join('\n');
      expect(sent).toContain("refund: ['manager', 'staff']"); // the changed hunk, not only the path
      expect(sent).toContain("send('src/permission', 'rules')"); // found one import away from the test
    });
  });

  it('asks nothing when the change has no reason for it, and nothing when no test is left to add', async () => {
    fs.writeFileSync(path.join(shop.root, 'src/util/slug.js'), 'export const slug = (x) => x + 9;\n'); shop.refresh('src/util/slug.js');
    try { expect((await plan({ file: 'src/util/slug.js' })).semantic).toMatchObject({ status: 'skipped', reason: 'no-trigger' }); } finally { shop.git('checkout', '--', 'src/util/slug.js'); shop.refresh('src/util/slug.js'); }
    await during('permission-rule', async (s) => {
      const p = await planWithUve({ root: shop.root, universe: shop.tests, changed: [s.file, 'vitest.config.js'] });
      expect(p.counts.required).toBe(shop.tests.length);
      expect(p.semantic).toMatchObject({ status: 'skipped', reason: 'all-required' });
    });
    expect(requests).toHaveLength(0);
  });

  it('UVE-P2:L092 repeats no call for the same change, and asks again once the code differs', async () => {
    await during('permission-rule', async (s) => {
      answer = (id) => (id === PORTAL ? 'add' : 'no_change');
      await plan(s); const first = requests.length; expect(first).toBeGreaterThan(0);
      const again = await plan(s);
      expect(requests).toHaveLength(first);
      expect(again.semantic).toMatchObject({ cached: true, modelId: 'stub-model', added: [PORTAL], calls: [] });
      fs.appendFileSync(path.join(shop.root, s.file), 'export const audit = true;\n'); shop.refresh(s.file);
      expect((await plan(s)).semantic.cached).toBe(false);
      expect(requests.length).toBeGreaterThan(first);
    });
  });

  it('UVE-P2:L633 records which shared terms, in which file, support an addition and marks one that has none', async () => {
    await during('permission-rule', async (s) => {
      answer = (id) => ([PORTAL, 'tests/util/slug.test.js'].includes(id) ? 'add' : 'no_change');
      const { semantic, files } = await plan(s);
      expect(semantic.links[PORTAL]).toContainEqual({ term: 'rules', file: 'src/portal.js' });
      expect(semantic.unexplained).toEqual(['tests/util/slug.test.js']);
      expect(files['tests/util/slug.test.js'].status).toBe('required'); // add-only: doubt runs more, never less
      expect(semantic.contextDigest).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  it('a gateway failure leaves the deterministic plan as it was and is not remembered', async () => {
    await during('permission-rule', async (s) => {
      const base = await plan(s, { semanticEnabled: false });
      httpStatus = 503;
      const p = await plan(s);
      expect(p.semantic.status).toBe('unavailable');
      expect(p.files).toEqual(base.files);
      expect(fs.existsSync(STORE())).toBe(false);
    });
  });

  it('an owner who switched the decision plane off is obeyed: no request leaves the machine', async () => {
    const cfg = path.join(shop.root, '.ukit/storage/config.json'); const before = fs.readFileSync(cfg);
    fs.writeFileSync(cfg, JSON.stringify({ uve: { semantic: { enabled: true } }, decisionPlane: { enabled: false } }));
    try { await during('permission-rule', async (s) => { expect((await plan(s)).semantic.status).toBe('unavailable'); }); } finally { fs.writeFileSync(cfg, before); }
    expect(requests).toHaveLength(0);
  });
});

describe('what the lane is allowed to send', () => {
  const dirs = [];
  const dir = (files) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-sem-ev-'))); dirs.push(d); for (const [f, x] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), x); } return d; };
  afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

  it('finds the linked test among 3,000 and stays inside the batch and character bounds', () => {
    const files = { 'src/auth/rule.js': "export const quota = 'tenant.quota.limit';\n" };
    for (let i = 0; i < 3000; i++) files[`tests/t${String(i).padStart(4, '0')}.test.js`] = `it('case ${i}', () => run('job${i}'));\n`;
    files['tests/t2999.test.js'] = `it('limits', () => run('tenant.quota.limit'));\n${'// filler line about nothing\n'.repeat(200)}`;
    const ev = collectEvidence({ root: dir(files), changed: ['src/auth/rule.js'], candidates: Object.keys(files).filter((f) => f.startsWith('tests/')) });
    expect(ev.asked[0]).toBe('tests/t2999.test.js');
    expect(ev.candidates).toBe(3000);
    expect(ev.asked).toHaveLength(SEMANTIC_LIMITS.batches * SEMANTIC_LIMITS.perBatch);
    for (const x of Object.values(ev.testSnippets)) expect(x.length).toBeLessThanOrEqual(SEMANTIC_LIMITS.testChars);
    expect(Object.values(ev.snippets).join('').length).toBeLessThanOrEqual(SEMANTIC_LIMITS.changedChars);
  });

  it('never reads a sensitive file, a link out of the project or a parent path', () => {
    const outside = dir({ 'private.js': "export const outsideValue = 'outside-text';\n" });
    const root = dir({ '.env': 'NAME=inside-env-text\n', 'src/a.js': 'export const alphaValue = 1;\n' });
    fs.symlinkSync(path.join(outside, 'private.js'), path.join(root, 'src/link.js'));
    const ev = collectEvidence({ root, changed: ['.env', 'src/link.js', `../${path.basename(outside)}/private.js`, 'src/a.js'], candidates: ['src/link.js'] });
    expect(Object.keys(ev.snippets)).toEqual(['src/a.js']);
    expect(JSON.stringify(ev)).not.toMatch(/inside-env-text|outside-text/);
  });

  it('batches in eights within the token budget, and a failed batch makes the answer partial instead of complete', async () => {
    const tests = Array.from({ length: 20 }, (_, i) => `tests/t${i}.test.js`); const seen = [];
    const packet = { paths: ['src/a.js'], symbols: [], excerpts: { 'src/a.js': 'x'.repeat(1500) }, tests, testExcerpts: Object.fromEntries(tests.map((t) => [t, 'y'.repeat(900)])) };
    const calls = [];
    const decide = createContractDecide(async (b) => { seen.push(b); return b.questions.length === 4 ? { status: 'timeout' } : { status: 'accepted', observedModel: 'm', answers: b.questions.map((q) => ({ decisionKey: q.decisionKey, value: 'add', validationStatus: 'valid' })) }; }, {}, { batches: 4, stateTokens: 800, onCall: (c) => calls.push(c) });
    const r = await decide({ statePacket: packet });
    expect(seen.map((b) => b.questions.length)).toEqual([8, 8, 4]);
    expect(seen.map((b) => b.statePacket.tests)).toEqual([tests.slice(0, 8), tests.slice(8, 16), tests.slice(16)]);
    for (const c of calls) expect(c.stateTokens).toBeLessThanOrEqual(800);
    expect(r.status).toBe('partial'); expect(r.answers).toHaveLength(16);
  });
});

describe('the live measurement counts misses and false alarms from the real suite', () => {
  it('scores discoveries, false positives, false negatives, tokens and repeats', () => {
    const run = (x) => ({ status: 'applied', modelId: 'm', added: [], falsePositives: [], falseNegatives: [], missingBefore: [], calls: [], repeat: { cached: true, calls: 0 }, ...x });
    const s = summarize([{ truth: ['a', 'b'], runs: [run({ added: ['a', 'x'], falsePositives: ['x'], falseNegatives: ['b'], missingBefore: ['a', 'b'], calls: [{ ms: 5, stateTokens: 100, questions: 8, validAnswers: 7 }] })] }], ['a', 'b', 'x']);
    expect(s).toMatchObject({ missingBeforeSemantic: 2, discovered: 1, discoveryRecall: 0.5, precision: 0.5, falsePositives: 1, falseNegatives: 1, calls: 1, repeatCalls: 0, repeatsCached: 1, answers: { asked: 8, valid: 7 }, inventedTests: 0 });
    expect(s.estimatedStateTokens).toMatchObject({ total: 100, perCall: 100 });
  });
});
