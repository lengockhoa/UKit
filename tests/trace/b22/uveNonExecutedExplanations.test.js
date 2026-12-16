// @test-size small
// Batch 22 lane 5 (UVE-P2 §17): every test UVE decides NOT to execute carries an explanation of why fresh
// execution is unnecessary, surfaced through the real explainFile / renderPlan output. 3 cases, temp fs only.
import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan, recordEvidence, explainFile, renderPlan } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const mk = () => { const p = makeProject(BASIC); projects.push(p); p.write('src/leaf.js', 'export const leaf = 2;\n'); return p; };
const plan = (p) => buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });
const ok = { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0, durationMs: 2 };
const record = (p, pl, files, runId) => recordEvidence(p.root, pl, { runId, fileResults: Object.fromEntries(files.map((f) => [f, ok])) }, files, { index: p.index() });

describe('non-executed tests explain why fresh execution is unnecessary', () => {
  // UVE-P2 L423
  it('a cached test is explained by the valid evidence key and the run that produced it', () => {
    const p = mk();
    const pl1 = plan(p);
    expect(explainFile(pl1, 'tests/a.test.js')).toMatch(/^tests\/a\.test\.js: required/); // counterfactual: no evidence yet -> must run
    expect(explainFile(pl1, 'tests/a.test.js')).not.toMatch(/valid evidence/);
    record(p, pl1, ['tests/a.test.js', 'tests/b.test.js'], 'run-b22-explain');
    const pl2 = plan(p);
    const key = pl2.files['tests/a.test.js'].key;
    const t = explainFile(pl2, 'tests/a.test.js');
    expect(t).toMatch(/^tests\/a\.test\.js: cached/);
    expect(t).toContain(`valid evidence ${key.slice(0, 12)} (run run-b22-explain)`);
  });

  // UVE-P2 L423
  it('an unaffected test is explained by the producer that proved it unaffected and why', () => {
    const p = mk();
    const t = explainFile(plan(p), 'tests/c.test.js');
    expect(t).toMatch(/^tests\/c\.test\.js: unaffected/);
    expect(t).toContain('native-impact proven unaffected (producer 0.0.0-test)');
    expect(t.split('\n').length).toBeGreaterThanOrEqual(3); // proof line + the closure reason
    // counterfactual: without a native proof the same test is not skipped and says why
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null });
    expect(explainFile(pl, 'tests/c.test.js')).toMatch(/^tests\/c\.test\.js: required/);
    expect(explainFile(pl, 'tests/c.test.js')).not.toContain('proven unaffected (producer');
  });

  // UVE-P2 L423
  it('every non-executed test in the plan has a non-empty reason and the per-file view names the cached one', () => {
    const p = mk();
    record(p, plan(p), ['tests/a.test.js', 'tests/b.test.js'], 'run-b22-all');
    const pl = plan(p);
    const skipped = Object.entries(pl.files).filter(([, v]) => v.status === 'cached' || v.status === 'unaffected');
    expect(skipped.map(([f]) => f).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/d.test.js']);
    for (const [f, v] of skipped) expect(v.reasons.length && v.reasons.every((r) => typeof r === 'string' && r.trim()), f).toBeTruthy();
    expect(renderPlan(pl, null, { explain: true })).toMatch(/cached tests\/a\.test\.js: /);
  });
});
