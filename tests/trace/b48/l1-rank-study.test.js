// The recorded comparison of a small trained ranker with the fixed rules (scripts/bench/uve-rank-study.mjs), and the rules of
// that comparison: only earlier commits are learned from, every arm orders the same tests, and a model must earn its place.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURES, MODEL, decide, featuresOf, walkForward } from '../../../scripts/bench/uve-rank-study.mjs';
import { RANK_MODEL, rank } from '../../../template_project/.claude/ukit/index/uve-rank.mjs';
import { REPO } from '../b27/_uve-fixture.js';

const doc = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l1-rank-study.json'), 'utf8'));
const DAY = 86_400_000;
const names = Array.from({ length: 12 }, (_, i) => `tests/t${String(i).padStart(2, '0')}.test.js`);
/** A history in which the test beside security code fails every time, while all tests are equally far from the change. */
const samples = (n = 14) => Array.from({ length: n }, (_, i) => {
  const hot = names[(i * 5) % 12];
  return { id: `c${i}`, ts: (i + 1) * DAY, tests: names, relevant: [hot], ctx: { changed: ['src/core.js'], failures: {}, sizes: Object.fromEntries(names.map((f) => [f, 100])), imports: { items: names.flatMap((f) => [{ from: f, to: 'src/core.js' }, { from: f, to: f === hot ? 'src/security/x.js' : 'src/plain.js' }]) } } };
});
const plain = (r) => r.map(({ trainMs, inferenceMs, ...x }) => x);

describe('a trained ranker against the fixed rules', () => {
  it('UVE:201 the trained arm learns from features the fixed rules do not read', () => {
    const out = walkForward(samples()); expect(out).toHaveLength(14 - MODEL.minimumTrainingCommits);
    for (const r of out) expect(r.apfd.learned).toBeGreaterThan(0.95); // always first
    expect(decide(out)).toMatchObject({ retain: true }); expect(decide(out).apfd.distance).toBeLessThan(0.8);
  });

  it('UVE:213 no commit is ordered with anything known only at or after it', () => {
    const all = samples(); const base = plain(walkForward(all));
    const changed = all.map((s, i) => (i < 10 ? s : { ...s, relevant: [names[11]] })); const after = plain(walkForward(changed));
    expect(after.slice(0, 2)).toEqual(base.slice(0, 2)); // commits 8 and 9 do not see the other future
    expect(after[2].weights).toEqual(base[2].weights); expect(after[3].weights).not.toEqual(base[3].weights); // 10 is ordered before its own outcome is learned
    base.forEach((r, i) => expect(r.trainedOn).toEqual(all.slice(0, i + 8).map((s) => s.id)));
    for (const r of doc.results) expect(r.trainedUntil).toBeLessThanOrEqual(r.ts); // commits may share a second; the next line has their order
    expect(doc.results.map((r) => r.trainedOn)).toEqual(doc.results.map((_, i) => i + MODEL.minimumTrainingCommits));
  });

  it('UVE:208 how critical a test is and whether it touches a contract are candidate features', () => {
    const f = featuresOf({ tests: ['tests/a.test.js', 'tests/auth.test.js', 'tests/b.test.js'], changed: [], failures: {}, now: 0, sizes: {}, imports: { items: [{ from: 'tests/b.test.js', to: 'src/api/schema.js' }] } });
    const of = (t, n) => f.get(t)[FEATURES.indexOf(n)];
    expect(['tests/a.test.js', 'tests/auth.test.js', 'tests/b.test.js'].map((t) => [of(t, 'criticality'), of(t, 'contractExposure')])).toEqual([[0, 0], [1, 0], [0, 1]]);
    expect(doc.model.features).toEqual(FEATURES); expect(doc.model.last.weights).toHaveLength(FEATURES.length);
  });

  it('UVE:214 the record scores the trained arm and five simple orders on the same commits', () => {
    expect(doc.results).toHaveLength(doc.history.evaluated); expect(doc.results.length).toBeGreaterThanOrEqual(20);
    for (const r of doc.results) expect(Object.keys(r.apfd).sort()).toEqual(['distance', 'learned', 'listed', 'random', 'shipped', 'shortest']);
    const { results, decision } = doc; for (const [arm, v] of Object.entries(decision.apfd)) expect(v).toBeCloseTo(results.reduce((s, r) => s + r.apfd[arm], 0) / results.length, 10);
    expect(doc.label).toContain('Not recorded failures'); // what the numbers do not show stays with them
  });

  it('UVE:218 the record keeps the model version, its feature schema and how it was evaluated', () => {
    const { last, ...model } = doc.model; expect(model).toEqual({ ...MODEL, features: [...FEATURES] });
    expect(last.mean).toHaveLength(FEATURES.length); expect(doc.head).toMatch(/^[0-9a-f]{40}$/); expect(doc.date).toMatch(/^\d{4}-\d\d-\d\dT/); expect(doc.history.labelled).toBeGreaterThan(MODEL.minimumTrainingCommits);
  });

  it('UVE:220 a trained ranker is kept only when it beats the best simple order, on average, on more commits and beyond chance; the recorded one did not and does not ship', () => {
    const r = (learned, distance) => ({ apfd: { distance, random: 0.5, learned } });
    expect(decide([r(0.9, 0.8), r(0.9, 0.8)]).retain).toBe(true);
    expect(decide([r(0.804, 0.8), r(0.804, 0.8)]).retain).toBe(false); // too little
    expect(decide([r(1, 0.6), r(0.79, 0.8), r(0.79, 0.8)]).retain).toBe(false); // one lucky commit
    expect(decide([...Array(10).fill(r(1, 0.5)), ...Array(11).fill(r(0.79, 0.8))]).retain).toBe(false); // worse on most of them
    expect(decide([r(1, 0.2), r(0.81, 0.8), r(0.81, 0.8), r(0.2, 0.8)]).gain95[0]).toBeLessThan(0); expect(decide([r(1, 0.2), r(0.81, 0.8), r(0.81, 0.8), r(0.2, 0.8)]).retain).toBe(false); // four commits that say little
    expect(doc.ruleNote).toContain('added to the rule after'); expect(doc.decision).toEqual(decide(doc.results)); expect(doc.decision.retain).toBe(false);
    expect(RANK_MODEL).toBe('uve-rank-2'); expect(Object.keys(rank(['a'], {}).explain.a).sort()).toEqual(['dep', 'depth', 'hist', 'ms', 'score', 'startMs']); // version 2 adds the loading time to the tie-break; without a recorded one (as in the study) the order is that of version 1
  });
});
