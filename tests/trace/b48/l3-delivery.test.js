// Two routes (ordinary, delegated) and the published predecessor on the same task: 15 live Claude Code runs, compared by lines committed before them.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const doc = (n) => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/release/evidence', n), 'utf8'));
const cap = doc('v5-b48-l3-delivery.json'); const exp = doc('v5-b48-l3-delivery-expect.json'); const of = (arm) => cap.runs.filter((r) => r.arm === arm);
const median = (a) => [...a].sort((x, y) => x - y)[(a.length - 1) / 2]; const spread = (a) => Math.max(...a) - Math.min(...a);
let I; const X = {};
beforeAll(() => {
  I = installed({ 'package.json': '{"name":"calc","scripts":{"test":"node test/calc.cjs"}}\n', 'src/calc.cjs': 'exports.add = (a, b) => a - b;\n', 'test/calc.cjs': "require('assert').strictEqual(require('../src/calc.cjs').add(2, 3), 5);\n" }, 'l3-delivery-');
  X.install = I.ukit('install').exit; I.say('s', 'npm test fails: add(2, 3) gives -1. Fix it.'); X.failing = I.bash('s', 'npm test').r.exit;
  X.before = I.ukit('mission', '--session', 's', 'close-check'); I.edit('s', 'src/calc.cjs', 'a - b', 'a + b'); X.unverified = I.ukit('mission', '--session', 's', 'close-check');
  X.passing = I.bash('s', 'npm test').r.exit; X.verify = I.ukit('mission', '--session', 's', 'verify', 'all', 'test', 'npm test', '--run', '--files', 'src/calc.cjs'); X.after = I.ukit('mission', '--session', 's', 'close-check');
}, 180000);
afterAll(() => I?.clean());

describe('V5-05 the routes compared on real deliveries', () => {
  it('V5-05:223 route quality, wait time, reruns and completion were compared for the same requirements', () => {
    // equivalent requirements: one task text; the delegated arm only adds who does the work
    for (const arm of ['predecessor', 'ordinary', 'delegated']) { expect(of(arm).map((r) => r.round).sort(), arm).toEqual([0, 1, 2, 3, 4]); expect(new Set(of(arm).map((r) => r.prompt)).size, arm).toBe(1); expect(of(arm).every((r) => r.prompt.startsWith(exp.task)), arm).toBe(true); }
    expect(of('ordinary')[0].prompt).toBe(exp.task); expect(new Set(cap.runs.map((r) => r.model)).size).toBe(1);
    // the two routes really differed: only one of them used a worker
    expect(of('ordinary').every((r) => r.workers === 0)).toBe(true); expect(of('delegated').every((r) => r.workers >= 1)).toBe(true);
    // quality and completion, per run
    for (const r of cap.runs) { const n = `${r.arm} ${r.round}`; expect(r.quality.values, n).toEqual({ add: 5, avg: 3, empty: 0, percent: 25 }); expect([r.quality.npmTest, r.quality.percentUnchanged, r.quality.committed, r.exit, r.result.subtype], n).toEqual([0, true, false, 0, 'success']); }
    for (const [arm, s] of Object.entries(cap.summary)) {
      const waits = of(arm).map((r) => r.waitMs); expect([s.medianWaitMs, s.minWaitMs, s.maxWaitMs], arm).toEqual([median(waits), Math.min(...waits), Math.max(...waits)]);
      expect(s.medianTestRuns, arm).toBe(median(of(arm).map((r) => r.testRuns))); expect(s.failedTestRuns, arm).toBe(of(arm).reduce((n, r) => n + r.failedTestRuns, 0));
      expect(s.closable, arm).toBe(of(arm).filter((r) => r.closeCheck.exit === 0 && /closable/.test(r.closeCheck.out)).length);
    }
    // the pre-set lines decide, including the one that was missed; no route is called better inside the noise
    const { ordinary: o, delegated: d, predecessor: p } = cap.summary; const ratio = o.medianWaitMs / p.medianWaitMs;
    expect(cap.decision.comparable).toEqual({ ratio: Number(ratio.toFixed(3)), maxRatio: exp.rule.maxRatio, met: ratio <= exp.rule.maxRatio });
    const gap = d.medianWaitMs - o.medianWaitMs; expect(gap).toBeLessThan(spread(of('ordinary').map((r) => r.waitMs))); expect(cap.decision.routes.claim).toMatch(/^none/);
    // completion is what the installed closure check says: open on the bug, open on an unproved fix, closable after the test
    expect([X.install, X.failing, X.passing]).toEqual([0, 1, 0]); expect(X.before.exit).toBe(1); expect(X.unverified.exit).toBe(1); expect(X.verify.exit, X.verify.out).toBe(0); expect(X.after.exit, X.after.out).toBe(0); expect(X.after.out).toMatch(/closable/);
  });
});
