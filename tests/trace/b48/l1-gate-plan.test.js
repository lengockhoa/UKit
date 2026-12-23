// The three ways a test can be accounted for (run now, reused, proven unaffected) in one real run with an open gate, and what may not be skipped.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyRanker } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { A, O, openGate, passed as start, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const passed = (files) => start(files, openGate, open);
const one = (name, n = 1) => `export const ${name} = ${n};\n`; const uses = (name) => t(`import { ${name} } from '../src/${name}.js';`, name);
const W = 'tests/w.test.js'; const V = { [A]: uses('v'), [W]: uses('w'), 'src/w.js': one('w') };
const status = (plan) => [A, W, O].map((f) => plan.files[f].status);
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** v is new content, w is back to content that passed before, aside did not move. */
async function mixed(p) { await p.edit({ 'src/w.js': one('w', 2) }); await p.pass(); await p.edit({ 'src/w.js': one('w'), 'src/v.js': one('v', 2) }); }

describe('selection with an open gate', () => {
  it('UVE:223 UVE:236 UVE:239 a run says which tests it ran, and for every other one what stands in for running it', async () => {
    const p = await passed(V); await mixed(p);
    const plan = await p.plan(); expect(status(plan)).toEqual(['required', 'cached', 'unaffected']);
    const { body } = await p.json(['run', '--changed']); expect([body.verdict, status(body.plan), body.counts.passed]).toEqual(['PASS', ['executed', 'cached', 'unaffected'], 1]); // one case ran, not three
    expect(body.selection).toMatchObject({ gateOpen: true, execute: 1, skipped: 1, cached: 1 }); expect(body.uvePlanText).toMatch(/Required fresh execution: 1\nValid reusable evidence: 1\nProven unaffected: 1\n/);
    expect(json(path.join(p.root, body.runDir, 'manifest.json')).batches.flatMap((b) => b.files)).toEqual([A]);
    const cached = body.plan.files[W]; const kept = p.evidence().find((e) => e.rec.testFile === W && e.rec.key === cached.key); // the chain leads to a signed record and the run behind it
    expect(cached.evidence).toContain(`fingerprint ${kept.rec.key} matches run ${kept.rec.receipt.runId} `); expect(json(path.join(p.root, '.ukit/storage/test-batches/runs', kept.rec.receipt.runId, 'manifest.json')).batches.flatMap((b) => b.files)).toContain(W);
    const free = body.plan.files[O]; const cache = path.join(p.root, '.ukit/storage/uve/impact/cache'); const pointer = json(path.join(cache, fs.readdirSync(cache).find((f) => /^checkpoint-.*\.json$/.test(f))));
    const { graphRevision } = body.plan.native.state; expect(pointer.graphRevision).toBe(graphRevision + 1); // this very run stored the next one
    expect(free.evidence).toContain(`checkpoint revision ${graphRevision},`); expect(free.reasons.join(' ')).toContain('native-impact proven unaffected');
    const text = (await p.cli(['plan', '--changed', '--explain', O])).stdout; expect(text).toContain(`checkpoint revision ${graphRevision + 1},`);
  }, 240_000);

  it('UVE:232 release verification runs every test of the same tree, whatever could be reused', async () => {
    const p = await passed(V); await mixed(p);
    const { body } = await p.json(['run', '--changed'], { UKIT_RELEASE_VERIFY: '1' });
    expect([body.verdict, body.counts.passed, body.selection.gateOpen, status(body.plan)]).toEqual(['PASS', 3, false, ['executed', 'executed', 'executed']]);
    expect(body.selection.gateReason).toContain('release verification runs the full suite');
  }, 240_000);

  it('UVE:234 a test that has never failed and is predicted to pass is still required', async () => {
    const p = await passed(V); await mixed(p);
    const file = path.join(p.root, '.ukit/storage/test-batches/history.json'); const history = json(file);
    for (const f of [A, O]) history.files[f] = { ...history.files[f], failedAt: [], runs: 500 }; fs.writeFileSync(file, JSON.stringify(history));
    const plan = await p.plan(); expect(status(plan)).toEqual(['required', 'cached', 'unaffected']);
    const ranked = applyRanker(structuredClone(plan), { remove: [A], add: [O] }); expect(status(ranked)).toEqual(['required', 'cached', 'required']); expect(ranked.ranker).toEqual({ added: [O], ignoredRemovals: [A] });
  }, 240_000);

  it('UVE:230 tests follow a changed public function, schema or configuration file, also when they only read it', async () => {
    const reads = (f) => t("import fs from 'node:fs';", `fs.readFileSync('${f}', 'utf8').length`);
    const p = await passed({ 'src/api.js': 'export function api(a) { return a + 1; }\n', 'db/schema.sql': 'create table a (id int);\n', 'config/limits.json': '{"max":1}\n', 'src/limits.js': "import fs from 'node:fs';\nexport const limits = JSON.parse(fs.readFileSync('config/limits.json', 'utf8'));\n", [A]: t("import { api } from '../src/api.js';", 'api(1)'), [W]: reads('db/schema.sql'), 'tests/limits.test.js': uses('limits') });
    const L = 'tests/limits.test.js'; const all = (plan) => [A, W, L, O].map((f) => plan.files[f].status);
    const every = Array(4).fill('required'); // no import leads from a data file to a test, so nothing says who does not read it
    for (const [file, text, want] of [
      ['src/api.js', 'export function api(a, b) { return a + b; }\n', ['required', 'required', 'unaffected', 'unaffected']],
      ['db/schema.sql', 'create table a (id text);\n', every], ['config/limits.json', '{"max":2}\n', every],
    ]) {
      const own = fs.readFileSync(path.join(p.root, file), 'utf8'); const { plan } = await p.status({ [file]: text }); expect([file, all(plan)]).toEqual([file, want]);
      if (want === every) expect(plan.forcedAll).toEqual([`changed-not-in-import-graph: ${file}`]); p.write(file, own);
    }
  }, 240_000);

  // The plan hands every discovered test to the op, so one not named after a source file is proven like any other.
  it('UVE:223 a test the op does not know by name keeps its pass while its inputs stay, on an untouched tree and next to other changes', async () => {
    const X = 'tests/odd.test.js'; const p = await passed({ ...V, [X]: uses('w') }); const got = async () => { const plan = await p.plan(); return [plan.files[X].status, plan.files[O].status]; };
    expect(await got()).toEqual(['unaffected', 'unaffected']);
    const { body } = await p.json(['run', '--changed']); expect([body.verdict, body.plan.files[X].status, body.selection.execute]).toEqual(['PASS', 'unaffected', 0]);
    await p.edit({ 'src/v.js': one('v', 2) }); expect(await got()).toEqual(['unaffected', 'unaffected']); // someone else's change
    const blind = (await p.json(['plan', '--changed'], { UKIT_NATIVE_BIN: path.join(p.root, 'missing') })).body.plan;
    expect([A, X, O].map((f) => blind.files[f].status)).toEqual(['required', 'required', 'required']); // no certain answer about what moved: a pass is not reused on its own
    await p.edit({ 'src/w.js': one('w', 3) }); expect(await got()).toEqual(['required', 'unaffected']);
    p.git('add', '-A'); p.git('commit', '-qm', 'w'); expect(await got()).toEqual(['required', 'unaffected']); // clean again, yet never verified
    await p.edit({ 'src/w.js': one('w') }); expect(await got()).toEqual(['cached', 'unaffected']); // the content that passed is back
  }, 240_000);
});
