// @test-size small
// Wave 13 (N=3) V5-13: every deletion recorded in the lean audit is reconciled to provenance (audit row with evidence),
// supersession (the live implementation that replaced it, where one existed) and retained proof (a surviving test that
// imports that live implementation), and no production code still reaches a deleted module.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SPEC, walk } from '../../scripts/audit/dead-modules.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (r) => fs.readFileSync(path.join(ROOT, r), 'utf8');
const auditRows = read('docs/release/v5-lean-audit.md').split('\n')
  .filter((l) => /^\| `src\//.test(l) && /\bDELETED\b/.test(l))
  .map((l) => { const c = l.split('|').map((s) => s.trim()); return { module: c[1].replace(/`/g, ''), decision: c[4], evidence: c[5] }; });
const deleted = auditRows.map((r) => r.module).sort();

// module -> live implementation that superseded it and the retained test that exercises that implementation
const SUPERSEDED = {
  'src/core/taskBudgetValidator.js': { live: 'template_project/.claude/ukit/index/task-budget-validator.mjs', test: 'tests/core/taskBudgetValidator.test.js' },
  'src/core/handoffDocValidator.js': { live: 'template_project/.claude/ukit/index/handoff-doc-validator.mjs', test: 'tests/core/handoffDocValidator.test.js' },
  'src/core/reviewPanelAggregate.js': { live: 'template_project/.claude/ukit/index/review-panel-aggregate.mjs', test: 'tests/core/reviewPanelAggregate.test.js' },
  'src/index/reviewPolicy.js': { live: 'template_project/.claude/ukit/index/review-policy.mjs', test: 'tests/index/reviewPolicy.test.js' },
  'src/index/impactContext.js': { live: 'template_project/.claude/ukit/index/lib/index-core.mjs', test: 'tests/index/impactCallers.test.js' },
  'src/decision/reviewVerdict.js': { live: 'template_project/.claude/ukit/index/review-verdict.mjs', test: 'tests/decision/reviewVerdict.test.js' },
  'src/core/observability/emit/sessionBoot.js': { live: 'template_project/.claude/ukit/runtime/observability-emit.mjs', test: 'tests/core/observability/sessionBoot.test.js', cite: 'sessionBoot.test.js' },
};
// deleted with no replacement: nothing in production reached them, so equivalent proof is "no caller" (checked below)
const UNREFERENCED = deleted.filter((m) => !SUPERSEDED[m]);

function codeFiles() {
  const out = [];
  for (const d of ['src', 'bin', 'scripts', 'template_project']) for (const f of walk(path.join(ROOT, d))) if (/\.(m?js|cjs)$/.test(f) || path.basename(f) === 'ukit') out.push(f);
  return out;
}
const sources = codeFiles().map((f) => ({ f, text: fs.readFileSync(f, 'utf8') }));
const importsOf = (text, fromFile) => [...text.matchAll(SPEC)].map((m) => m[1]).filter((s) => s.startsWith('.')).map((s) => path.resolve(path.dirname(fromFile), s));

describe('V5-13 lean audit deletions reconcile to retained proof', () => {
  // V5-13 #222
  it('every deletion row names its provenance: a non-empty evidence column and a module that is gone from the tree', () => {
    expect(deleted.length).toBeGreaterThanOrEqual(18);
    for (const r of auditRows) {
      expect(r.evidence.length, r.module).toBeGreaterThan(20);
      expect(fs.existsSync(path.join(ROOT, r.module)), `${r.module} must be gone`).toBe(false);
    }
    expect(new Set(deleted).size).toBe(deleted.length);
  });

  // V5-13 #222
  // V5-13 #321
  it('the audit rows and the supersession map cover exactly the same modules, so a new deletion without proof fails here', () => {
    for (const m of Object.keys(SUPERSEDED)) expect(deleted, m).toContain(m);
    expect(UNREFERENCED.length + Object.keys(SUPERSEDED).length).toBe(deleted.length);
    for (const m of UNREFERENCED) expect(m).toMatch(/^src\//);
  });

  // V5-13 #321
  it('each superseded deletion has its live implementation present and a retained test that imports it and runs cases', () => {
    for (const [m, { live, test, cite }] of Object.entries(SUPERSEDED)) {
      expect(fs.existsSync(path.join(ROOT, live)), `${m}: live ${live}`).toBe(true);
      const body = read(test);
      expect(body, `${m}: ${test} imports ${path.basename(live)}`).toContain(`/${live.split('/').slice(-1)[0]}'`);
      expect((body.match(/^\s*(it|test)\(/gm) ?? []).length, `${test} case count`).toBeGreaterThan(0);
      // the audit row states the supersession in its own evidence
      expect(auditRows.find((r) => r.module === m).evidence, m).toContain(cite ?? path.basename(live).replace(/\.mjs$/, ''));
    }
  });

  // V5-13 #321
  it('no production source imports any deleted module, superseded or not', () => {
    const targets = new Map(deleted.map((m) => [path.join(ROOT, m).replace(/\.js$/, ''), m]));
    const hits = [];
    for (const { f, text } of sources) {
      for (const abs of importsOf(text, f)) { const hit = targets.get(abs.replace(/\.js$/, '')); if (hit) hits.push(`${path.relative(ROOT, f)} -> ${hit}`); }
    }
    expect(hits).toEqual([]);
  });

  // V5-13 #321
  it('package.json carries no leftover file entry for a deleted module', () => {
    const pkg = read('package.json');
    for (const m of deleted) expect(pkg.includes(m), m).toBe(false);
  });

  // V5-13 #222
  it('modules deleted without a replacement are not reached by any retained test either (nothing proof-bearing was dropped silently)', () => {
    const testFiles = walk(path.join(ROOT, 'tests')).filter((f) => /\.(m?js)$/.test(f));
    const targets = new Map(deleted.map((m) => [path.join(ROOT, m).replace(/\.js$/, ''), m]));
    const hits = [];
    for (const f of testFiles) for (const abs of importsOf(fs.readFileSync(f, 'utf8'), f)) { const hit = targets.get(abs.replace(/\.js$/, '')); if (hit) hits.push(`${path.relative(ROOT, f)} -> ${hit}`); }
    expect(hits).toEqual([]);
  });
});
