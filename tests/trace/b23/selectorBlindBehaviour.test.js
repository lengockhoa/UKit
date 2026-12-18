// @test-size small
// UVE-P2 L166: UVE selection runs without exposing known failures to the selector - behavioural proof on the real shadow
// selection path (scripts/bench/uve-shadow-select.mjs -> real uve.planWithUve) in a temp project. 4 cases.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { blindSelectionInput, runBlindSelection } from '../../../scripts/bench/uve-shadow-select.mjs';
import * as uve from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const TOKEN = 'PLANTED-FAILING-7f3a';
const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
// Everything the harness knows about the outcome of the run, planted next to the three allowed fields.
const faultContext = (p) => ({
  root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'],
  baselineFailed: new Set([`tests/${TOKEN}-baseline.test.js`]), failing: [`tests/${TOKEN}-failing.test.js`],
  outside: [`tests/${TOKEN}-outside.test.js`], falseNegatives: [`tests/${TOKEN}-fn.test.js`], labels: { positives: [TOKEN] },
});
// Spy on the planner: records the exact input and then runs the REAL planner (index/impact are environment, not selection input).
const spyOn = (p) => {
  const calls = [];
  return { calls, uve: { planWithUve: (args) => { calls.push(JSON.parse(JSON.stringify(args))); return uve.planWithUve({ ...args, index: p.index(), impact: nativeProvesAll(args.universe) }); } } };
};

describe('UVE-P2 L166 the selector is blind to known failures', () => {
  it('selector blind: the planner input is exactly root, universe, changed and fixed policy fields, whatever fault lists the caller holds', () => {
    const p = mk();
    const input = blindSelectionInput(faultContext(p));
    expect(Object.keys(input).sort()).toEqual(['changed', 'lastEnv', 'root', 'runner', 'semanticEnabled', 'universe']);
    expect(JSON.stringify(input)).not.toContain(TOKEN);
    expect(input.changed).toEqual(['src/leaf.js']);
  });

  it('selector blind: the real planner call made by the shadow selection carries no planted failing/outside/false-negative/baseline list', async () => {
    const p = mk();
    const spy = spyOn(p);
    await runBlindSelection(spy.uve, faultContext(p));
    expect(spy.calls).toHaveLength(1);
    expect(JSON.stringify(spy.calls[0])).not.toContain(TOKEN);
    expect(Object.keys(spy.calls[0]).sort()).toEqual(['changed', 'lastEnv', 'root', 'runner', 'semanticEnabled', 'universe']);
  });

  it('selector blind: planted fault ledgers and failure files in the project do not change the selection or reach the plan', async () => {
    const clean = mk();
    const planted = mk();
    const ledger = { schema: 2, kind: 'uve-shadow', results: [{ id: 1, failingTests: [`tests/${TOKEN}-failing.test.js`], falseNegatives: [`tests/${TOKEN}-fn.test.js`], outsideSelection: [TOKEN] }] };
    planted.write('docs/release/uve-evidence/shadow-planted.json', JSON.stringify(ledger));
    planted.write('.ukit/storage/uve/known-failures.json', JSON.stringify({ failing: [TOKEN] }));
    planted.write('.ukit/storage/test-batches/history.json', JSON.stringify({ failed: [TOKEN] }));
    const run = async (p) => runBlindSelection(spyOn(p).uve, { root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'] });
    const a = await run(clean);
    const b = await run(planted);
    const summarize = (pl) => ({ files: Object.fromEntries(Object.entries(pl.files).map(([f, v]) => [f, v.status])), counts: pl.counts, authority: pl.authority });
    expect(summarize(b)).toEqual(summarize(a));
    expect(summarize(a).files['tests/a.test.js']).toBe('required');
    expect(JSON.stringify(b)).not.toContain(TOKEN);
  });

  it('selector blind: whether a selected test would fail never changes which tests are selected', async () => {
    const passing = mk();
    const failing = mk();
    failing.write('tests/a.test.js', "import { leaf } from '../src/leaf.js';\nthrow new Error('seeded failure');\n"); // the labelled-failing test
    const run = async (p) => runBlindSelection(spyOn(p).uve, { root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'] });
    const sel = (pl) => Object.keys(pl.files).filter((f) => pl.files[f].status === 'required').sort();
    expect(sel(await run(failing))).toEqual(sel(await run(passing)));
    expect(sel(await run(failing))).toContain('tests/a.test.js');
    expect(fs.readFileSync(`${failing.root}/tests/a.test.js`, 'utf8')).toContain('seeded failure');
  });
});
