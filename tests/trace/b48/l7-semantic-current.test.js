// UVE:731 "Evaluate semantic analysis against hidden-dependency examples that static file imports cannot capture."
// Two saved live runs of scripts/bench/uve-semantic-live.mjs, before and after the plan learned to keep tests with unresolved links.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAst } from 'rollup/parseAst';
import { FILES, SCENARIOS, summarize } from '../../../scripts/bench/uve-semantic-live.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence', f), 'utf8'));
const before = read('v5-b48-l2-semantic.json'); const now = read('v5-b48-l7-semantic-current.json');
const tests = Object.keys(FILES).filter((f) => f.endsWith('.test.js')).sort();

/** Every file a test reaches by import statements with a fixed name, read by a real parser. */
function importClosure(start) {
  const seen = new Set([start]);
  for (const file of seen) {
    if (!/\.[cm]?js$/.test(file)) continue;
    const visit = (n) => {
      if (Array.isArray(n)) { n.forEach(visit); return; } if (!n || typeof n !== 'object') return;
      const spec = /^(Import|Export)/.test(n.type) ? n.source?.value : n.type === 'CallExpression' && n.callee.name === 'require' ? n.arguments[0]?.value : null;
      if (spec?.startsWith('.')) { const to = path.posix.join(path.posix.dirname(file), spec); expect(FILES[to], to).toBeDefined(); seen.add(to); }
      Object.values(n).forEach(visit);
    };
    visit(parseAst(FILES[file]).body);
  }
  return seen;
}

describe('semantic analysis on dependencies that imports do not show', () => {
  it('UVE:731 no chain of imports leads from a breaking test to the edited file, in any of the examples', () => {
    expect(now.rows.map((r) => [r.id, r.file])).toEqual(SCENARIOS.map((s) => [s.id, s.file]));
    for (const r of now.rows) {
      expect(r.truth.length, r.id).toBeGreaterThan(0); expect(r.truth).toEqual(before.rows.find((x) => x.id === r.id).truth);
      for (const t of r.truth) { const reach = importClosure(t); expect(reach.size, t).toBeGreaterThan(1); expect(reach.has(r.file), `${t} -> ${r.file}`).toBe(false); }
      expect(tests.some((t) => importClosure(t).has(r.file)), `${r.file} is imported by its own test`).toBe(true);
    }
  });
  it('UVE:731 both live runs add up from their raw answers and the document states the result, also that the lane is not needed here today', () => {
    for (const ev of [before, now]) {
      const { gatewayUsage, ...rest } = ev.summary; expect(rest).toEqual(summarize(ev.rows, tests)); expect(gatewayUsage.outputTokens).toBeGreaterThan(0);
      expect(ev.rows.flatMap((r) => r.runs).every((x) => x.status === 'applied' && x.modelId === 'gpt-6-luna' && x.falseNegatives.length === 0)).toBe(true);
    }
    for (const r of now.rows) expect(r.deterministic, r.id).toEqual(expect.arrayContaining(r.truth));
    const doc = fs.readFileSync(path.join(REPO, 'docs/release/uve-semantic.md'), 'utf8').split('## Live evaluation on working code')[1];
    const [a, b, c] = [before.summary, now.summary, before.control.summary]; const s = (ms) => (ms / 1000).toFixed(1);
    expect(doc).toContain(`| breaking tests the plan missed (24 plans) | ${a.missingBeforeSemantic} | ${b.missingBeforeSemantic} |`);
    expect(doc).toContain(`| of those named by the model | ${a.discovered} | - |`);
    expect(doc).toContain(`| tests added that did not break | ${a.falsePositives} | ${b.falsePositives} |`);
    expect(doc).toContain(`| same lane with file names only (8 plans) | ${c.discovered} of ${c.missingBeforeSemantic} | not run |`);
    expect(doc).toContain(`| calls, median time per call | ${a.calls}, ${s(a.latencyMs.p50)} s | ${b.calls}, ${s(b.latencyMs.p50)} s |`);
    expect(doc).toContain('EXPERIMENTAL and off by default');
  });
});
