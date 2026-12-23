// UVE part 2, the live semantic measurement. The saved run is checked against the product it describes: the breaking tests of each
// scenario are found again here by running the real suite, and every figure is recomputed from the raw per-plan rows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyScenario, failingNow, makeShop, SCENARIOS, summarize } from '../../../scripts/bench/uve-semantic-live.mjs';
import { suggestAdditionalTests } from '../../../template_project/.claude/ukit/index/uve-semantic.mjs';
import { REPO } from './l2-project.mjs';

const ev = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l2-semantic.json'), 'utf8'));
const runs = ev.rows.flatMap((r) => r.runs.map((x) => ({ ...x, truth: r.truth, deterministic: r.deterministic })));
const LINES = {
  'calculation-multiple-workflows': 'UVE-P2:L077 a calculation used by several business workflows',
  'shared-api-response-schema': 'UVE-P2:L078 a shared API response schema',
  'database-migration': 'UVE-P2:L079 a database migration',
  'permission-rule': 'UVE-P2:L080 a permission rule',
  'hidden-side-effect': 'UVE-P2:L081 a hidden side effect',
  serialization: 'UVE-P2:L082 a serialization change',
  'cross-package-compatibility': 'UVE-P2:L083 a compatibility change across packages',
  'security-input-validation': 'UVE-P2:L084 security-sensitive input validation',
};
let shop;
beforeAll(() => { shop = makeShop(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-live-')))); }, 120_000);
afterAll(() => { if (shop) fs.rmSync(shop.root, { recursive: true, force: true }); });

describe('the semantic analyzer on realistic changes, live', () => {
  it('covers all eight kinds of change', () => { expect(SCENARIOS.map((s) => s.id).sort()).toEqual(Object.keys(LINES).sort()); expect(ev.rows.map((r) => r.id).sort()).toEqual(Object.keys(LINES).sort()); });

  it.each(SCENARIOS.map((s) => [LINES[s.id], s.id, s]))('%s (%s): the model named every breaking test that the deterministic plan missed', (_l, id, s) => {
    const undo = applyScenario(shop, s); let truth; try { truth = failingNow(shop); } finally { undo(); }
    const row = ev.rows.find((r) => r.id === id);
    expect(row.truth).toEqual(truth); expect(truth.length).toBeGreaterThan(id === 'calculation-multiple-workflows' ? 1 : 0);
    expect(row.runs.length).toBeGreaterThanOrEqual(3);
    for (const x of row.runs) {
      expect(x.status).toBe('applied'); expect(x.modelId).toMatch(/\S/); expect(x.calls.length).toBeGreaterThan(0);
      expect(row.deterministic.filter((f) => truth.includes(f))).toEqual([]);
      expect(x.added).toEqual(expect.arrayContaining(truth));
    }
  }, 120_000);

  it('UVE-P2:L076 the examples are realistic: eight different one-line edits of eight working source files, each breaking real tests of a suite that was green, each asked live at least three times', () => {
    expect(failingNow(shop)).toEqual([]);
    expect(new Set(SCENARIOS.map((s) => s.file)).size).toBe(8);
    for (const s of SCENARIOS) {
      const file = path.join(shop.root, s.file); const was = fs.readFileSync(file, 'utf8'); const undo = applyScenario(shop, s);
      try { expect(fs.readFileSync(file, 'utf8'), s.id).toBe(was.replace(s.from, () => s.to)); expect(s.to, s.id).not.toBe(s.from); expect(s.to, s.id).not.toContain('\n'); expect(failingNow(shop).length, s.id).toBeGreaterThan(0); } finally { undo(); }
      expect(fs.readFileSync(file, 'utf8'), s.id).toBe(was);
      const live = ev.rows.find((r) => r.id === s.id).runs; expect(live.length, s.id).toBeGreaterThanOrEqual(3); expect(live.every((x) => x.calls.length > 0 && x.modelId), s.id).toBe(true);
    }
  }, 240_000);
});

describe('what the evaluation reports', () => {
  it('the summary is what the raw rows add up to', () => { const { gatewayUsage, ...rest } = ev.summary; expect(rest).toEqual(summarize(ev.rows, shop.tests)); });
  it('the excerpts are what makes the discovery work: with names only, the same lane misses breaking tests', () => {
    expect(ev.control.summary).toMatchObject(summarize(ev.control.rows, shop.tests));
    expect(ev.control.rows.map((r) => r.truth)).toEqual(ev.rows.map((r) => r.truth));
    expect(ev.control.summary.discoveryRecall).toBeLessThan(ev.summary.discoveryRecall);
  });
  it('UVE-P2:L086 relevant workflows identified: the affected business modules appear among the links given for the added tests', () => {
    const want = { 'calculation-multiple-workflows': ['src/checkout.js', 'src/refund.js'], 'permission-rule': ['src/admin-panel.js'], 'cross-package-compatibility': ['packages/web/label.js'], 'security-input-validation': ['src/comments.js'] };
    for (const [id, files] of Object.entries(want)) for (const x of ev.rows.find((r) => r.id === id).runs) { const seen = Object.entries(x.links).filter(([t]) => x.added.includes(t)).flatMap(([, l]) => l.map((y) => y.file)); for (const f of files) expect(seen, id).toContain(f); }
  });
  it('UVE-P2:L631 the live model found an indirect business dependency, and the breaking test behind it really was not in the deterministic plan', () => {
    for (const x of ev.rows.find((r) => r.id === 'calculation-multiple-workflows').runs) {
      expect(x.missingBefore).toEqual(['tests/checkout.test.js', 'tests/refund.test.js']);
      expect(x.links['tests/refund.test.js'].map((l) => l.file)).toContain('src/refund.js'); // refund reaches the discount rule only by a computed path
      expect(x.modelId).toMatch(/\S/); expect(x.added).toEqual(expect.arrayContaining(x.missingBefore));
    }
  });
  it('UVE-P2:L087 missing dependency relationships discovered', () => { const missing = runs.flatMap((x) => x.truth.filter((f) => !x.deterministic.includes(f))); expect(missing).toHaveLength(ev.summary.missingBeforeSemantic); expect(ev.summary.discovered).toBe(missing.length); });
  it('UVE-P2:L088 false positives are counted, and there were some', () => { const n = runs.flatMap((x) => x.added.filter((f) => !x.truth.includes(f))).length; expect(ev.summary.falsePositives).toBe(n); expect(n).toBeGreaterThan(0); expect(ev.summary.precision).toBeCloseTo(1 - n / runs.flatMap((x) => x.added).length, 10); });
  it('UVE-P2:L089 false negatives are counted over the final selection', () => { expect(ev.summary.falseNegatives).toBe(runs.flatMap((x) => x.truth.filter((f) => !x.deterministic.includes(f) && !x.added.includes(f))).length); });
  it('UVE-P2:L090 token cost is the usage the gateway returned, one entry per call', () => { const u = ev.summary.gatewayUsage; expect(u.responses).toBe(ev.summary.calls); expect(u.inputTokens).toBeGreaterThan(ev.summary.estimatedStateTokens.total); expect(u.outputTokens).toBeGreaterThan(0); expect(u.perPlan).toBe(Math.round((u.inputTokens + u.outputTokens) / runs.length)); });
  it('UVE-P2:L091 latency is measured per call and per plan', () => { const ms = runs.flatMap((x) => x.calls.map((c) => c.ms)).sort((a, b) => a - b); expect(ev.summary.latencyMs).toEqual({ min: ms[0], p50: ms[Math.floor((ms.length - 1) / 2)], max: ms.at(-1) }); for (const x of runs) expect(x.planMs).toBeGreaterThanOrEqual(Math.max(...x.calls.map((c) => c.ms))); });
  it('UVE-P2:L092 a repeat of the same change made no call and kept the selection', () => { for (const x of runs) expect(x.repeat).toEqual({ cached: true, calls: 0, sameSelection: true }); });
  it('UVE-P2:L093 every answer asked for came back valid against the contract', () => { const c = runs.flatMap((x) => x.calls); expect(c.reduce((n, x) => n + x.questions, 0)).toBe(ev.summary.answers.asked); expect(c.every((x) => x.validAnswers === x.questions)).toBe(true); });
  it('UVE-P2:L094 no invented test was added live, and an invented test or symbol is rejected by the shipped code', async () => {
    expect(runs.flatMap((x) => x.added).filter((f) => !shop.tests.includes(f))).toEqual([]);
    const r = await suggestAdditionalTests({ change: { paths: ['src/permission/rules.cjs'] }, universe: ['tests/a.test.js', 'tests/b.test.js'], symbols: ['rules'],
      decide: async () => ({ status: 'ok', observedModel: 'm', suggestions: [{ testId: 'tests/ghost.test.js', action: 'add' }, { testId: 'tests/a.test.js', action: 'add', symbols: ['ghostSymbol'] }, { testId: 'tests/b.test.js', action: 'add', symbols: ['rules'] }] }) });
    expect(r.added).toEqual(['tests/b.test.js']); expect(r.rejected).toBe(2);
  });
});
