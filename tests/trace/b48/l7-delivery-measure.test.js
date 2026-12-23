// V5-02 "Installed verification and efficiency": what the 15 recorded live runs of one task show about operation counts, lines
// set beforehand, kept behaviour and the installed version that really ran. The time line itself was missed; V5-02:421 says so.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const DIR = 'docs/release/evidence';
const doc = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, DIR, n), 'utf8'));
const cap = doc('v5-b48-l3-delivery.json');
const exp = doc('v5-b48-l3-delivery-expect.json');
const of = (arm) => cap.runs.filter((r) => r.arm === arm);
const median = (a) => [...a].sort((x, y) => x - y)[(a.length - 1) / 2];
const isTest = (c) => c.tool === 'Bash' && c.input.includes('npm test');
const isEdit = (c) => c.tool === 'Edit' || c.tool === 'Write';
const LINES = {
  workers: { predecessor: 0, ordinary: 0, delegated: 1 }, // the task text asks for one worker in one arm only
};

/** Findings about one run, so a changed record can be shown to be caught. */
const problems = (r) => {
  const out = [];
  const spawned = r.calls.filter((c) => c.tool === 'Agent' || c.tool === 'Task').length;
  if (spawned !== LINES.workers[r.arm] || r.workers !== spawned) out.push('worker count');
  if (r.calls.filter(isTest).length > r.testRuns) out.push('test runs');
  if (r.refused !== 0) out.push('refused');
  const last = r.calls.findLastIndex((c) => isEdit(c) || c.tool === 'Agent');
  if (!r.calls.slice(last + 1).some(isTest)) out.push('no test after the last change');
  if (r.install !== 0 || r.version !== (r.arm === 'predecessor' ? 'ukit 5.2.63' : 'ukit 5.2.84')) out.push('installed version');
  if (!/^\[UKit\] mission close-check:/.test(r.closeCheck.out)) out.push('closure caller');
  if (JSON.stringify(r.quality.values) !== '{"add":5,"avg":3,"empty":0,"percent":25}' || r.quality.npmTest !== 0) out.push('result');
  if (!r.quality.percentUnchanged || r.quality.committed) out.push('kept behaviour');
  return out;
};
const all = () => cap.runs.map((r) => `${r.arm} ${r.round}: ${problems(r).join(', ')}`).filter((l) => !l.endsWith(': '));

describe('V5-02 installed delivery, measured', () => {
  it('V5-02:432 workers and test runs were as intended: one worker only where asked, and no more test runs after the last change than the predecessor', () => {
    expect(all()).toEqual([]);
    const after = (r) => r.calls.slice(r.calls.findLastIndex(isEdit) + 1).filter((c) => isTest(c) && c.by === 'main').length;
    expect(median(of('ordinary').map(after))).toBeLessThanOrEqual(median(of('predecessor').map(after)));
    // each kind of extra or missing operation is noticed
    const broken = (change) => { const r = structuredClone(of('ordinary')[0]); change(r); return problems(r); };
    expect(broken((r) => r.calls.push({ by: 'main', tool: 'Agent', input: '{}' }))).toContain('worker count');
    expect(broken((r) => { for (let i = 0; i < 4; i += 1) r.calls.push({ by: 'main', tool: 'Bash', input: 'npm test' }); })).toContain('test runs');
    expect(broken((r) => r.calls.push({ by: 'main', tool: 'Edit', input: '{}' }))).toContain('no test after the last change');
    expect(broken((r) => { r.version = 'ukit 5.2.63'; })).toContain('installed version');
    expect(broken((r) => { r.quality.percentUnchanged = false; })).toContain('kept behaviour');
  });

  it('V5-02:435 the reported time compares the same task, model, host and number of runs, and is reported as slower', () => {
    expect(new Set(cap.runs.map((r) => r.model)).size).toBe(1);
    expect(new Set([...of('predecessor'), ...of('ordinary')].map((r) => r.prompt))).toEqual(new Set([exp.task]));
    expect([of('predecessor').length, of('ordinary').length]).toEqual([5, 5]);
    // every arm ran in every place of the rotation, so no arm had the quiet minutes to itself
    for (const arm of ['predecessor', 'ordinary']) expect(new Set(of(arm).map((r) => r.position)).size, arm).toBe(3);
    const ratio = median(of('ordinary').map((r) => r.waitMs)) / median(of('predecessor').map((r) => r.waitMs));
    expect(cap.decision.comparable).toEqual({ ratio: Number(ratio.toFixed(3)), maxRatio: 1.25, met: false });
    expect(cap.limits.join(' ')).toContain('missed the pre-set delivery-time rule');
  });

  it('V5-02:437 the expectation was committed before the first run started', () => {
    const file = `${DIR}/${path.basename(cap.expectations)}`;
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', timeout: 20000 }).trim();
    const [commit, at] = git('log', '--diff-filter=A', '--format=%H %cI', '--', file).split('\n').at(-1).split(' ');
    const first = Math.min(...cap.runs.map((r) => Date.parse(r.at)));
    expect(Date.parse(at)).toBeLessThan(first);
    // and it was not touched afterwards
    expect(JSON.parse(git('show', `${commit}:${file}`))).toEqual(exp);
  });

  it('V5-02:438 every arm kept the function it was told not to change, and committed nothing', () => {
    for (const r of cap.runs) expect([r.quality.values.percent, r.quality.percentUnchanged, r.quality.committed, r.quality.changed.map((c) => c.trim().split(' ').at(-1)).sort()], `${r.arm} ${r.round}`).toEqual([25, true, false, ['src/calc.js', 'test/calc.js']]);
  });

  it('V5-02:440 each run used its own installed version: the version was read in that project and its mission commands answered', () => {
    expect([...new Set(of('predecessor').map((r) => r.version))]).toEqual(['ukit 5.2.63']);
    expect([...new Set([...of('ordinary'), ...of('delegated')].map((r) => r.version))]).toEqual(['ukit 5.2.84']);
    for (const r of cap.runs) expect([r.install, r.closeCheck.out], `${r.arm} ${r.round}`).toEqual([0, expect.stringMatching(/^\[UKit\] mission close-check: (closable|not-closable)/)]);
    // a closable answer needs the proof that the session itself recorded through the installed command
    for (const r of cap.runs) expect(/close-check: closable/.test(r.closeCheck.out), `${r.arm} ${r.round}`).toBe(r.calls.some((c) => /ukit mission verify/.test(c.input)));
  });
});
