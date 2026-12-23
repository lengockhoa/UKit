// The optional model lane and the local ranking around a verification plan: the shipped CLI, the native impact op and a local HTTP gateway.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { pickCandidates, suggestAdditionalTests } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { REPO, sh } from '../b27/_uve-fixture.js';
import { project } from './l1-kit.js';

const KEY = 'uve.add-test.v1#';
const GATEWAY_KEY = ['local', 'gateway', 'only'].join('-');
const AUTH = 'tests/auth.test.js'; const DEEP = 'tests/aaa.test.js'; const HIDDEN = 'tests/report.test.js'; const PLAIN = 'tests/plain.test.js';
const test = (dep) => `import { it, expect } from 'vitest';\nimport { ${dep} } from '../src/${dep}.js';\nit('adds up', () => expect(${dep}).toBe(1));\n`;
const src = (name, note = '') => `export const ${name} = 1;${note && ` // ${note}`}\n`;
const FILES = {
  'src/session.js': src('session'), 'src/mid.js': "export { session as mid } from './session.js';\n", 'src/report.js': src('report'), 'src/plain.js': src('plain'),
  [AUTH]: test('session'), [DEEP]: test('mid'), [HIDDEN]: test('report'), [PLAIN]: test('plain'),
};
const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });

/** answer(question ids, request) => { id: value } | { status } | 'hang' | raw text; every request is kept as sent. */
async function gateway(answer) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let text = ''; req.on('data', (d) => { text += d; }).on('end', async () => {
      const body = JSON.parse(text); const fields = Object.keys(body.tools[0].function.parameters.properties);
      seen.push({ url: req.url, headers: req.headers, text, body, state: JSON.parse(body.messages[0].content), asked: fields.map((f) => f.slice(KEY.length)) });
      const a = await answer(fields, body);
      if (a === 'hang') return;
      res.writeHead(a?.status ?? 200, { 'content-type': 'application/json' });
      res.end(typeof a === 'string' ? a : JSON.stringify({ model: 'judge-7', choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'decide', arguments: JSON.stringify(a) } }] } }] }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  open.push({ cleanup: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) });
  return { seen, env: { UKIT_DECISION_BASE_URL: `http://127.0.0.1:${server.address().port}`, UKIT_DECISION_API_KEY: GATEWAY_KEY } };
}
const add = (...tests) => (fields) => Object.fromEntries(fields.map((f) => [f, tests.includes(f.slice(KEY.length)) ? 'add' : 'no_change']));

async function scene(files = {}, { edit = { 'src/session.js': src('session', 'edited') }, enabled = true, native = true } = {}) {
  const p = await project({ ...FILES, ...files }, { index: false }); open.push(p);
  p.env.UKIT_NATIVE_BIN = native ? resolveHostBinary() : path.join(p.home, 'no-such-binary');
  p.semantic = (on) => { fs.mkdirSync(path.join(p.root, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ uve: { semantic: { enabled: on } } })); };
  p.edit = async (o) => { for (const [f, t] of Object.entries(o)) p.write(f, t); await p.refresh(); };
  // One passing run first: without a checkpoint the native op proves nothing.
  await p.edit({ 'src/session.js': src('session', 'seed') }); const seed = (await p.json(['run', '--changed'])).body; expect([seed.verdict, seed.uveImpactCheckpoint?.committed ?? false]).toEqual(['PASS', native]);
  p.git('checkout', '-q', '--', 'src'); p.semantic(enabled); await p.edit(edit);
  p.batches = (body) => JSON.parse(fs.readFileSync(path.join(p.runDir(body), 'manifest.json'), 'utf8')).batches.map((b) => b.files);
  p.store = path.join(p.root, '.ukit/storage/uve/semantic.json');
  p.plan = async (g, env = {}) => { const r = await p.json(['plan', '--changed'], { ...g?.env, ...env }); expect([r.status, r.body.verdict]).toEqual([0, 'PLANNED']); return r.body.plan; };
  return p;
}
const statuses = (plan) => Object.fromEntries(Object.entries(plan.files).map(([f, e]) => [f, e.status]));
const BASE = { [AUTH]: 'required', [DEEP]: 'required', [HIDDEN]: 'unaffected', [PLAIN]: 'unaffected' };

describe('model suggestions around a deterministic plan', () => {
  it('UVE:711 UVE:713 UVE:714 UVE:717 UVE:718 UVE:735 an answer can add a test the graph calls unaffected and cannot lower one it requires', async () => {
    const g = await gateway((fields) => ({ ...add(HIDDEN)(fields), [`${KEY}${AUTH}`]: 'no_change', [`${KEY}${DEEP}`]: 'remove' })); // also volunteers a verdict on required tests
    const p = await scene({}, { enabled: false });
    const alone = await p.plan(g); expect([statuses(alone), alone.authority, g.seen.length]).toEqual([BASE, 'native-impact', 0]);
    p.semantic(true);
    const helped = await p.plan(g);
    expect(statuses(helped)).toEqual({ ...BASE, [HIDDEN]: 'required' });
    expect(helped.files[HIDDEN].reasons[0]).toBe('ranker added (was unaffected)');
    for (const f of [AUTH, DEEP, PLAIN]) expect(helped.files[f]).toEqual(alone.files[f]);
    const proof = (plan) => ({ authority: plan.authority, ...plan.native, metrics: null }); // metrics holds measured times
    expect(proof(helped)).toEqual(proof(alone)); // the proof stays the graph's
    expect(g.seen.map((r) => r.asked)).toEqual([[PLAIN, HIDDEN]]); // a required test is not up for a vote
    expect(helped.semantic).toMatchObject({ status: 'applied', added: [HIDDEN], cached: false });
  }, 120_000);

  it('UVE:215 the time a model answer takes is measured on its own and is part of the wall time of the run', async () => {
    let held = 0; const g = await gateway(async (fields) => { const t0 = performance.now(); await new Promise((r) => setTimeout(r, 150)); held += performance.now() - t0; return add()(fields); });
    const p = await scene(); const { timing, semantic } = (await p.json(['run', '--changed'], g.env)).body;
    expect([semantic?.status ?? 'applied', g.seen.length]).toEqual(['applied', 1]);
    expect(timing.modelMs).toBeGreaterThanOrEqual(Math.floor(held)); expect(timing.wallMs).toBeGreaterThanOrEqual(timing.modelMs + timing.executionMs);
    p.semantic(false); await p.edit({ 'src/session.js': src('session', 'again') });
    expect((await p.json(['run', '--changed'], g.env)).body.timing.modelMs).toBeLessThan(held / 2); expect(g.seen).toHaveLength(1);
  }, 120_000);

  it('UVE:138 a test added by the model is linked as a proposal, apart from the links that imports prove', async () => {
    const g = await gateway(add(HIDDEN)); const plan = await (await scene()).plan(g);
    expect(plan.files[HIDDEN].links).toEqual([{ from: HIDDEN, to: null, source: 'model proposal', confidence: 'proposed' }]);
    expect(plan.files[DEEP].links.map((l) => l.confidence)).toEqual(['verified', 'verified']);
  }, 120_000);

  it('UVE:719 UVE:720 UVE:721 UVE:190 UVE:197 invented tests and symbols are refused and what the model said stays on record with its model and context', async () => {
    const g = await gateway((fields) => ({ ...add(HIDDEN)(fields), [`${KEY}tests/ghost.test.js`]: 'add' }));
    const p = await scene(); const records = p.evidence(); const plan = await p.plan(g);
    expect(plan.files).not.toHaveProperty(['tests/ghost.test.js']); expect(plan.universe).toBe(4);
    const kept = Object.values(JSON.parse(fs.readFileSync(p.store, 'utf8')).byDigest); expect(kept).toHaveLength(1);
    expect(kept[0].modelId).toBe('judge-7'); // the model that answered, not the alias that was asked for
    expect(kept[0].hypotheses).toMatchObject([{ testId: HIDDEN, status: 'validated', modelId: 'judge-7', contextDigest: plan.semantic.contextDigest }]);
    expect(Date.parse(kept[0].hypotheses[0].at)).toBeGreaterThan(0); expect(plan.semantic.contextDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(p.evidence()).toEqual(records); // a suggestion is not evidence
    const r = await suggestAdditionalTests({ change: { paths: ['src/session.js'] }, universe: [HIDDEN, PLAIN], symbols: ['login'], decide: async () => ({ status: 'ok', observedModel: 'm', suggestions: [
      { testId: 'tests/ghost.test.js' }, { testId: PLAIN, symbols: ['inventedSymbol'] }, { testId: HIDDEN, symbols: ['login'] }] }) });
    expect([r.added, r.rejected, r.hypotheses.map((h) => h.status)]).toEqual([[HIDDEN], 2, ['rejected', 'rejected', 'validated']]); // refused ones stay auditable
  }, 120_000);

  it('UVE:714 a large project asks about eight tests, the ones named after the change first', () => {
    const many = Array.from({ length: 300 }, (_, i) => `tests/t${String(i).padStart(3, '0')}.test.js`);
    const asked = pickCandidates(['src/billing/refund-policy.js'], [...many, 'tests/zz-billing-refund.test.js', 'tests/zz-refund.test.js']);
    expect(asked).toEqual(['tests/zz-billing-refund.test.js', 'tests/zz-refund.test.js', ...many.slice(0, 6)]);
  });

  it('UVE:722 UVE:723 UVE:728 UVE:181 UVE:183 UVE:184 UVE:187 UVE:188 one request to the configured gateway names project files only, without contents, credentials files or places outside the project', async () => {
    const secret = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');
    const g = await gateway(add());
    const p = await scene({ 'src/credentials.js': src('k'), 'src/open.js': src('open') }, { edit: { 'src/session.js': src('session', secret), 'src/credentials.js': src('k', secret), 'src/open.js': src('open', 'edited') } });
    const plan = await p.plan(g); expect(plan.changed).toEqual(['src/credentials.js', 'src/open.js', 'src/session.js']);
    expect(g.seen).toHaveLength(1); const [r] = g.seen;
    expect([r.url, r.body.model, r.state.paths, [...r.state.tests].sort()]).toEqual(['/v1/chat/completions', 'unic-decision', ['src/open.js', 'src/session.js'], Object.keys(plan.files).filter((f) => plan.files[f].status !== 'required').sort()]);
    for (const hidden of [secret, 'credentials', p.root, p.home, GATEWAY_KEY, 'edited']) expect(r.text).not.toContain(hidden);
    expect(Object.keys(r.state).sort()).toEqual(['boundary', 'excerpts', 'paths', 'stateVersion', 'symbols', 'tests']); expect(r.state.excerpts).toEqual({});
  }, 120_000);

  it('UVE:724 UVE:198 an answer is reused while the changed content is the same and asked again when it is not', async () => {
    const g = await gateway(add(HIDDEN)); const p = await scene();
    const first = await p.plan(g); const again = await p.plan(g);
    expect([g.seen.length, first.semantic.cached, again.semantic.cached]).toEqual([1, false, true]);
    expect([statuses(again), again.semantic.modelId]).toEqual([statuses(first), 'judge-7']);
    await p.edit({ 'src/session.js': src('session', 'edited once more') }); // same names, other bytes
    expect((await p.plan(g)).semantic).toMatchObject({ cached: false, contextDigest: first.semantic.contextDigest }); expect(g.seen).toHaveLength(2);
    fs.writeFileSync(p.store, '{"schemaVersion":1,"byDigest":{'); // a torn store is only a miss
    expect((await p.plan(g)).semantic).toMatchObject({ status: 'applied', cached: false }); expect(g.seen).toHaveLength(3);
  }, 180_000);

  it('UVE:725 UVE:726 ordinary fully mapped changes ask nothing; contracts, rules, permissions, schemas and unmapped consumers do', async () => {
    const g = await gateway(add());
    const areas = { 'src/contracts/order.js': 'contract', 'src/billing/total.js': 'business-rule', 'src/permission.js': 'security-auth', 'src/schemas/row.js': 'schema-migration' };
    const p = await scene(Object.fromEntries(Object.keys(areas).map((f) => [f, src('x')])), { edit: { 'src/plain.js': src('plain', 'edited') } });
    const plain = await p.plan(g); expect([plain.semantic, plain.files[PLAIN].status, g.seen.length]).toEqual([{ status: 'skipped', reason: 'no-trigger' }, 'required', 0]);
    for (const [file, why] of Object.entries(areas)) {
      p.git('checkout', '-q', '--', 'src'); const n = g.seen.length; await p.edit({ [file]: src('x', 'edited') });
      const plan = await p.plan(g); expect(plan.semantic.reasons, file).toContain(`${why}:${file}`); expect(g.seen.length, file).toBe(n + 1);
    }
    const r = await suggestAdditionalTests({ change: { paths: ['src/plain.js'], uncertainEdges: true }, universe: [PLAIN], decide: async () => ({ status: 'ok', suggestions: [] }) });
    expect([r.status, r.reasons]).toEqual(['ok', ['uncertain-or-dynamic-edges']]);
  }, 240_000);

  it('UVE:727 UVE:733 UVE:734 UVE:199 a gateway that fails, answers nonsense, hangs or abstains leaves the plan as it was; without proof everything is required', async () => {
    let mode; const g = await gateway(() => ({ error: { status: 500 }, nonsense: 'not json', hang: 'hang', abstain: '{"model":"judge-7","choices":[{"message":{"tool_calls":[]}}]}' })[mode]);
    const p = await scene();
    for (mode of ['error', 'nonsense', 'abstain', 'hang']) {
      const plan = await p.plan(g); expect([mode, statuses(plan), plan.semantic.status]).toEqual([mode, BASE, 'unavailable']);
    }
    expect(g.seen.length).toBeGreaterThanOrEqual(4); expect(fs.existsSync(p.store)).toBe(false); // no answer is not remembered as one
    const blind = await p.plan(g, { UKIT_NATIVE_BIN: path.join(p.home, 'none') }); const n = g.seen.length;
    expect([blind.authority, blind.counts.unaffected, blind.counts.required, blind.semantic.reason]).toEqual(['conservative-fallback', 0, 4, 'all-required']);
    expect(blind.files[PLAIN].reasons.join()).toMatch(/native/); expect(g.seen.length).toBe(n);
  }, 240_000);

  it('UVE:729 the lane is off until asked for, works without a gateway key and ships neither a model nor an inference runtime', async () => {
    const g = await gateway(add(HIDDEN)); const p = await scene();
    const plan = await p.plan({ env: { UKIT_DECISION_BASE_URL: g.env.UKIT_DECISION_BASE_URL, UKIT_DECISION_API_KEY: '' } });
    expect([statuses(plan), plan.semantic.status, g.seen.length]).toEqual([BASE, 'unavailable', 0]);
    fs.rmSync(path.join(p.root, '.ukit/storage/config.json')); expect((await p.plan(g)).semantic).toEqual({ status: 'skipped', reason: 'disabled' }); expect(g.seen).toHaveLength(0);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies }).filter((d) => /onnx|transformers|tensorflow|llama|torch|ollama|ggml/i.test(d))).toEqual([]);
    const shipped = pkg.files.map((f) => path.join(REPO, f.replace(/\/?\*.*$/, ''))).filter((f) => !f.includes('!') && fs.existsSync(f) && fs.statSync(f).isDirectory()).flatMap((d) => fs.readdirSync(d, { recursive: true }));
    expect(shipped.length).toBeGreaterThan(100); expect(shipped.filter((f) => /\.(onnx|gguf|ggml|safetensors|pt|pth|tflite|h5)$/i.test(f))).toEqual([]);
  }, 120_000);
});

describe('ranking and accounting around the same plan', () => {
  it('UVE:715 UVE:730 UVE:739 the ranking puts the nearest required test first, runs it first and decides nothing else', async () => {
    const p = await scene({}, { enabled: false }); p.config({ batchFiles: 1 });
    const r = (await p.json(['plan', '--changed'])).body;
    expect(r.executeFiles.slice(0, 2)).toEqual([AUTH, DEEP]); // one import away before two, although the names sort the other way
    expect(r.plan.orderedBy).toBe('uve-rank-1');
    const own = path.join(p.home, 'ukit'); fs.cpSync(path.join(REPO, 'template_project/.claude/ukit'), own, { recursive: true });
    const ranker = path.join(own, 'index/uve-rank.mjs'); expect(fs.statSync(ranker).size).toBeLessThan(8192);
    fs.writeFileSync(ranker, "export const RANK_MODEL = 'broken';\nexport function rank() { throw new Error('no ranking'); }\n");
    const without = JSON.parse((await sh([path.join(own, 'index/test-batches.mjs'), 'plan', '--changed', '--json', '--root', p.root], p.root, p.env)).stdout);
    expect([statuses(without.plan), without.executeFiles.slice(0, 2)]).toEqual([statuses(r.plan), [DEEP, AUTH]]);
    const ran = (await p.json(['run', '--changed'])).body; expect(ran.verdict).toBe('PASS');
    expect(p.batches(ran).flat()).toEqual(r.executeFiles); // and that is the order they ran in
  }, 180_000);

  it('UVE:712 worker count, batch size and focus change how tests run and not which tests the plan requires', async () => {
    const p = await scene({}, { enabled: false }); const seen = [];
    for (const [conf, args] of [[{ batchFiles: 1, workers: 1 }, []], [{ batchFiles: 4, workers: 2 }, ['--focus', PLAIN]]]) {
      await p.edit({ 'src/session.js': src('session', `edited for ${conf.workers}`) });
      p.config({}); const a = await p.plan(); expect(statuses(a)).toEqual(BASE);
      p.config(conf); expect((await p.json(['plan', '--changed', ...args])).body.plan.files).toEqual(a.files);
      const ran = (await p.json(['run', '--changed', ...args])).body; expect(ran.verdict).toBe('PASS'); seen.push(p.batches(ran));
    }
    expect(seen[0]).toHaveLength(4); expect(seen[1].length).toBeLessThan(4);
    expect(seen.map((s) => s.flat().sort())).toEqual([Object.keys(BASE).sort(), Object.keys(BASE).sort()]);
  }, 180_000);

  it('UVE:736 UVE:737 UVE:738 every test stays accounted for, reused results name their record, and a passed first batch does not finish a run', async () => {
    const p = await scene({}, { enabled: false }); p.config({ batchFiles: 1 });
    const bad = `import { it } from 'vitest';\nimport { mid } from '../src/mid.js';\nit('never reports', () => { if (mid) process.kill(process.pid, 'SIGKILL'); });\n`;
    p.write(DEEP, bad); await p.refresh();
    const broken = (await p.json(['run', '--changed', '--focus', AUTH])).body;
    expect(p.batches(broken)[0]).toEqual([AUTH]); expect(broken.batchDetail[0]).toMatchObject({ complete: true, reported: 1, receipt: { status: 'ok' } }); expect(broken.verdict).not.toBe('PASS');
    expect(broken.plan.files[AUTH].status).toBe('executed'); expect(Object.keys(broken.plan.files)).toHaveLength(4);
    p.git('checkout', '-q', '--', 'tests'); await p.refresh();
    expect((await p.json(['run', '--changed'])).body.verdict).toBe('PASS');
    const { plan } = (await p.json(['plan', '--changed'])).body; const by = (s) => Object.keys(plan.files).filter((f) => plan.files[f].status === s);
    expect(Object.keys(plan.files).sort()).toEqual(Object.keys(BASE).sort());
    expect(by('required').length + by('cached').length + by('unaffected').length + by('executed').length).toBe(plan.universe);
    expect(by('cached')).toEqual(expect.arrayContaining([AUTH, DEEP]));
    const records = new Map(p.evidence().map((e) => [e.name.replace(/\.json$/, ''), e.rec]));
    for (const f of by('cached')) { const e = plan.files[f]; const rec = records.get(e.key); expect(rec?.testFile).toBe(f); expect(e.evidence).toContain(`matches run ${rec.receipt.runId}`); expect(e.reasons[0]).toContain(rec.receipt.runId); }
  }, 240_000);
});
