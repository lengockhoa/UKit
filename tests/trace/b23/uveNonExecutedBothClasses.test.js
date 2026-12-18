// @test-size small
// UVE-P2 L423: ONE real plan holds both non-executed classes (cached and proven-unaffected); every one of them is
// explained, in the per-file view and in the rendered plan. Temp fs, real buildPlan/recordEvidence/explainFile/renderPlan. 1 case.
import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan, recordEvidence, explainFile, renderPlan } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const ok = { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0, durationMs: 2 };

describe('UVE-P2 L423 explanation for every non-executed test', () => {
  it('non-executed explanation: both the cached and the proven-unaffected tests of one plan say why fresh execution is unnecessary, a required test does not', () => {
    const p = makeProject(BASIC); projects.push(p);
    p.write('src/leaf.js', 'export const leaf = 2;\n');
    const u = universeOf(p.root);
    const plan = () => buildPlan({ root: p.root, universe: u, changed: ['src/leaf.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(u) });
    const first = plan();
    recordEvidence(p.root, first, { runId: 'run-b23-both', fileResults: { 'tests/a.test.js': ok } }, ['tests/a.test.js'], { index: p.index() });
    const pl = plan();
    // a.test.js: cached from evidence; c.test.js / d.test.js: proven unaffected; b.test.js: depends on the change, no evidence -> required
    expect(pl.files['tests/a.test.js'].status).toBe('cached');
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
    expect(pl.files['tests/b.test.js'].status).toBe('required');

    const cached = explainFile(pl, 'tests/a.test.js');
    expect(cached).toContain(`valid evidence ${pl.files['tests/a.test.js'].key.slice(0, 12)} (run run-b23-both)`);
    const unaffected = explainFile(pl, 'tests/c.test.js');
    expect(unaffected).toContain('native-impact proven unaffected (producer 0.0.0-test)');
    expect(unaffected.split('\n').length).toBeGreaterThanOrEqual(3);
    expect(explainFile(pl, 'tests/b.test.js')).not.toMatch(/valid evidence|proven unaffected/); // counterfactual: it runs, nothing to justify

    const rendered = renderPlan(pl, null, { explain: true });
    expect(rendered).toMatch(/cached tests\/a\.test\.js: \S/);
    expect(rendered).not.toMatch(/unaffected tests\//); // the bulk listing names only required/cached; unaffected are explained per file
    for (const f of ['tests/c.test.js', 'tests/d.test.js']) {
      const one = renderPlan(pl, null, { explain: f });
      expect(one).toContain(`${f}: unaffected`);
      expect(one).toContain('proven unaffected');
    }
    for (const f of ['tests/a.test.js', 'tests/c.test.js', 'tests/d.test.js']) expect(pl.files[f].reasons.every((r) => typeof r === 'string' && r.trim()), f).toBe(true);
  });
});
