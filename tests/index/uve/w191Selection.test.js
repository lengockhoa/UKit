// @test-size medium
import { afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BASIC, makeProject, universeOf, nativeProvesAll } from '../../helpers/uveFixture.mjs';
import { planWithUve, selectExecution, evidenceDir, integrityOf, recordEvidence, readEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';

const a = 'tests/a.test.js', b = 'tests/b.test.js', d = 'tests/d.test.js';
let project;
afterEach(() => { project?.cleanup(); project = undefined; });
function setup() {
  project = makeProject({ ...BASIC, 'src/auth.js': 'export const auth = 1;\n' });
  project.write('src/leaf.js', 'export const leaf = 2;\n');
  const { root } = project;
  const universe = universeOf(root);
  const index = project.index();
  const plan = (options = {}) => planWithUve({ root, universe, index, changed: ['src/leaf.js'], lastEnv: null,
    impact: nativeProvesAll(universe), semanticEnabled: false, ...options });
  const record = (pl, files) => recordEvidence(root, pl, { runId: 'fixture', fileResults: Object.fromEntries(files.map(f =>
    [f, { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0 }])) }, files, { index });
  return { root, plan, record };
}
const execute = pl => selectExecution(pl, { open: true }).execute.sort();
const auth = { changed: ['src/leaf.js', 'src/auth.js'] };
const reply = suggestions => ({ status: 'ok', observedModel: 'fixture', suggestions });

it.each([
  ['disabled', false, () => reply([])],
  ['skip request', true, () => reply([{ testId: a, action: 'skip', reason: 'low priority' }])],
  ['provider exception', true, () => { throw new Error('offline'); }],
  ['invalid response', true, () => reply('invalid')],
  ['unknown test', true, () => reply([{ testId: 'ghost', action: 'add', reason: 'unknown' }])],
])('injected semantic lane preserves required execution: %s', async (_, semanticEnabled, respond) => {
  const { plan } = setup();
  const baseline = execute(await plan(auth));
  expect(baseline).toContain(a);
  const decide = vi.fn(async () => respond());
  const result = await plan({ ...auth, semanticEnabled, decide });
  expect(decide).toHaveBeenCalledTimes(Number(semanticEnabled));
  expect(execute(result)).toEqual(baseline);
  expect(Object.keys(result.files)).not.toContain('ghost');
});

it('injected indirect addition reaches execution with model and context provenance', async () => {
  const { plan } = setup();
  const baseline = execute(await plan(auth));
  expect(baseline).not.toContain(d);
  const decide = vi.fn(async () => reply([{ testId: d, action: 'add', reason: 'indirect workflow' }]));
  const result = await plan({ ...auth, semanticEnabled: true, decide });
  expect(decide).toHaveBeenCalledOnce();
  const { statePacket } = decide.mock.calls[0][0];
  expect(statePacket.tests).toContain(d);
  expect(result.semantic.contextDigest).toBe(createHash('sha256').update(JSON.stringify(statePacket)).digest('hex'));
  expect(result.semantic).toMatchObject({ status: 'applied', modelId: 'fixture', added: [d] });
  expect(execute(result)).toEqual([...baseline, d].sort());
});

function checkSelection(pl, required, cached) {
  const selection = selectExecution(pl, { open: true });
  expect([...selection.execute].sort()).toEqual(required);
  expect([...selection.cached].sort()).toEqual(cached);
}

async function cachedPair() {
  const ctx = setup();
  const initial = await ctx.plan();
  checkSelection(initial, [a, b], []);
  expect(ctx.record(initial, [a, b]).written).toBe(2);
  const cached = await ctx.plan();
  checkSelection(cached, [], [a, b]);
  return { ...ctx, key: initial.files[a].key };
}

it.each([
  ['absent', null],
  ['unparseable', () => '{'],
  ['integrity-mismatch', rec => JSON.stringify({ ...rec, durationMs: 999 })],
  ['receipt-missing-or-partial', rec => { rec.receipt.partial = true; }],
  ['other-project', rec => { rec.receipt.projectId = 'elsewhere'; }],
])('isolates and rebuilds a rejected cache entry: %s', async (reason, mutate) => {
  const { root, plan, record, key } = await cachedPair();
  const file = path.join(evidenceDir(root), key + '.json');
  if (!mutate) fs.unlinkSync(file);
  else {
    const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
    const text = mutate(rec) ?? JSON.stringify({ ...rec, integrity: integrityOf(rec) });
    fs.writeFileSync(file, text);
  }
  expect(readEvidence(root, key)).toEqual({ ok: false, reason });
  const next = await plan();
  checkSelection(next, [a], [b]);
  expect(record(next, [a]).written).toBe(1);
  checkSelection(await plan(), [], [a, b]);
});

it('rebuilds both affected entries after loss of the evidence directory', async () => {
  const { root, plan, record } = await cachedPair();
  const dir = evidenceDir(root);
  fs.renameSync(dir, dir + '-offline');
  const next = await plan();
  checkSelection(next, [a, b], []);
  expect(record(next, [a, b]).written).toBe(2);
  checkSelection(await plan(), [], [a, b]);
});
