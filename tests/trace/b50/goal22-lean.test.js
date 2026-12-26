// Goal 22, situation 40: the shipped CLAUDE.md against one without the sections that a hook, the router or a playbook delivers when they are needed.
// Rule, fixed before the runs: the lean text wins only if it completes at least as many situations AND costs at least 10 percent less
// in total AND costs less in both rounds; otherwise the shipped text stays.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CASES } from '../../../scripts/e2e/v5-goal22-cases.mjs';

const EV = JSON.parse(fs.readFileSync('docs/release/evidence/v5-b50-goal22-lean.json', 'utf8'));
const met = (r) => Boolean(CASES[r.case].good(r));
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
function decide(runs) {
  const arm = (a, round = null) => runs.filter((r) => r.arm === a && (round === null || r.round === round));
  const completed = sum(arm('lean'), met) >= sum(arm('current'), met);
  const cheaper = sum(arm('lean'), (r) => r.costUsd) <= 0.9 * sum(arm('current'), (r) => r.costUsd);
  const both = [1, 2].every((n) => sum(arm('lean', n), (r) => r.costUsd) < sum(arm('current', n), (r) => r.costUsd));
  return completed && cheaper && both ? 'lean' : 'current';
}

describe('Goal 22 situation 40: the size of the instructions', () => {
  it('G22:197 both texts ran on the same eight situations, twice each, with the same model and package', () => {
    const key = (r) => `${r.case}/${r.round}`; const of = (a) => EV.runs.filter((r) => r.arm === a).map(key).sort();
    expect(EV.origin).toBe('live'); expect(EV.failed).toEqual([]); expect(of('lean')).toEqual(of('current'));
    expect(of('lean')).toHaveLength(16); expect(new Set(EV.runs.map((r) => r.case)).size).toBe(8);
    for (const r of EV.runs) for (const s of r.steps) expect(s.prompt).toBe(CASES[r.case].prompts[r.steps.indexOf(s)]);
  });

  it('G22:200 the texts that were loaded are recorded: digest, size, sections and the size of the first request of every session', () => {
    for (const r of EV.runs) expect(r.text.sha256).toMatch(/^[0-9a-f]{16,64}$/); // the text names the folder and the package manager of its project
    const texts = (a) => new Set(EV.runs.filter((r) => r.arm === a).map((r) => JSON.stringify(r.text.sections))); expect(texts('lean').size).toBe(1); expect(texts('current').size).toBe(1);
    for (const a of ['lean', 'current']) { const b = EV.runs.filter((r) => r.arm === a).map((r) => r.text.bytes); expect(Math.max(...b) - Math.min(...b)).toBeLessThan(10); }
    const [lean, current] = ['lean', 'current'].map((a) => EV.runs.find((r) => r.arm === a).text);
    expect(lean.bytes).toBeLessThan(current.bytes); expect(lean.sections.every((s) => current.sections.includes(s))).toBe(true); expect(lean.sections.length).toBeLessThan(current.sections.length);
    for (const l of EV.runs.filter((r) => r.arm === 'lean')) {
      const c = EV.runs.find((r) => r.arm === 'current' && r.case === l.case && r.round === l.round);
      expect(c.firstRequest - l.firstRequest, `${l.case} ${l.round}`).toBeGreaterThan((current.bytes - lean.bytes) / 8);
    }
  });

  it('G22:198 the text that ships is the one the completion and the cost of the paired trials support', () => {
    const verdict = decide(EV.runs); expect(EV.decision.keep).toBe(verdict);
    const shipped = fs.readFileSync('template_project/CLAUDE.md', 'utf8'); const dropped = EV.runs.find((r) => r.arm === 'current').text.sections.filter((s) => !EV.runs.find((r) => r.arm === 'lean').text.sections.includes(s)).map((s) => s.replace(/v\S+/, ''));
    const present = dropped.filter((s) => shipped.replace(/v\d\S+/g, '').includes(s.trim())).length; expect(present > 0).toBe(verdict === 'current');
  });

  it('G22:199 the sections about judgement and risk stay in both texts', () => {
    for (const r of EV.runs) for (const s of ['Core Rule', 'Fast Classification', 'Execution Contract', 'Safe Patch Protocol']) expect(r.text.sections.some((x) => x.includes(s)), s).toBe(true);
  });

  it('the decision follows the numbers: a cheaper lean text without a loss wins, one lost situation or one dearer round keeps the shipped text', () => {
    const good = EV.runs.filter((r) => r.arm === 'current' && met(r)); const make = (lean, cost) => good.flatMap((r) => [{ ...r, costUsd: 1 }, { ...r, arm: 'lean', costUsd: cost(r), ...(lean(r) ? {} : { after: r.before }) }]);
    expect(decide(make(() => true, () => 0.5))).toBe('lean'); expect(decide(make((r) => r !== good[0], () => 0.5))).toBe('current');
    expect(decide(make(() => true, () => 0.95))).toBe('current'); expect(decide(make(() => true, (r) => (r.round === 1 ? 1.1 : 0.1)))).toBe('current');
  });
});
