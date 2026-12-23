// @test-size light
// b48 lane 7, UVE:203: the ranker is trained on failures that were observed by running the tests, and it knows about a commit only
// what was known before it. The record is an offline study of one repository; nothing here is used by the product. Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { samplesOf, verified } from '../../../scripts/bench/uve-verified-outcomes.mjs';
import { decide, walkForward } from '../../../scripts/bench/uve-rank-study.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..');
const R = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l7-verified-outcomes.json'), 'utf8'));

describe('ranking on verified outcomes', () => {
  it('UVE:203 only a test that passed with the change and failed without it counts as an outcome', () => {
    const now = { a: 'passed', b: 'passed', c: 'failed', d: 'passed', e: 'passed' };
    expect(verified(now, { a: 'failed', b: 'passed', c: 'failed', d: 'pending' })).toEqual(['a']); // e did not run before, d gave no result, c is broken on both
  });

  it('UVE:203 what a sample may read about failures comes from strictly earlier commits, and no later outcome changes an earlier sample', () => {
    const o = (id, ts, failed) => ({ id, ts, failed, changed: ['index.js'], tests: ['a', 'b'], imports: { items: [] }, sizes: {} });
    const s = samplesOf([o('three', 30, ['a']), o('one', 10, ['a']), o('two', 20, ['b']), o('twin', 20, ['a'])]);
    expect(s.map((x) => [x.id, x.ctx.failures])).toEqual([['one', {}], ['two', { a: [10] }], ['twin', { a: [10] }], ['three', { a: [10, 20], b: [20] }]]);
    // the same study with other outcomes at its end gives the same scores for every commit before them
    const many = Array.from({ length: 14 }, (_, i) => o(`c${i}`, (i + 1) * 10, [i % 3 ? 'a' : 'b'])); const early = (l) => walkForward(samplesOf(l)).filter((r) => r.ts <= 100).map((r) => [r.id, r.apfd, r.weights]);
    const other = many.map((x) => (x.ts > 100 ? { ...x, failed: ['b'], changed: ['x.js'] } : x)); expect(early(many).length).toBeGreaterThan(0); expect(early(other)).toEqual(early(many));
  });

  it('UVE:203 the recorded study: every outcome has an observed failure, every model was fitted before the commit it scored, and the decision follows from the scores', () => {
    expect(R.label).toMatch(/^observed: /); expect(R.outcomes).toHaveLength(94); expect(R.commits).toBe(R.outcomes.length + Object.values(R.skipped).reduce((a, b) => a + b, 0));
    for (const o of R.outcomes) { expect(o.failed.length, o.id).toBeGreaterThan(0); expect(o.failed.length, o.id).toBeLessThanOrEqual(o.tests); expect(o.changed.length, o.id).toBeGreaterThan(0); }
    const at = new Map(R.outcomes.map((o) => [o.id, o.ts])); for (const r of R.results) { expect(at.get(r.id), r.id).toBe(r.ts); expect(r.trainedUntil, r.id).toBeLessThan(r.ts); expect(r.trainedOn, r.id).toBeGreaterThanOrEqual(R.model.minimumTrainingCommits); }
    expect(decide(R.results)).toEqual(R.decision);
    const text = fs.readFileSync(path.join(REPO, 'docs/release/uve-scale.md'), 'utf8').replaceAll(/\s+/g, ' ');
    for (const w of ['v5-b48-l7-verified-outcomes.json', '94 commits', 'one repository', R.decision.apfd.shipped.toFixed(2), R.decision.apfd.learned.toFixed(2)]) expect(text).toContain(w);
  });
});
