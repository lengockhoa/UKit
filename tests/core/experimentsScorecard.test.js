import { describe, it, expect } from 'vitest';
import { emitExperimentScorecard, applyPruningRule } from '../../src/core/experiments/scorecard.js';

describe('emitExperimentScorecard', () => {
  it('rejects missing id and bad verdict enum', () => {
    expect(() => emitExperimentScorecard({ verdict: 'net-gain' })).toThrow(/experimentId/);
    expect(() => emitExperimentScorecard({ experimentId: 'e', verdict: 'great' })).toThrow(/verdict/);
  });
  it('net-gain is promotion eligible, others stay disabled', () => {
    expect(emitExperimentScorecard({ experimentId: 'e', verdict: 'net-gain' })).toMatchObject({ promotionEligible: false, disposition: 'stay-disabled', unscored: ['fixtureIds', 'armAssignment', 'armScores'] });
    expect(emitExperimentScorecard({ experimentId: 'e', verdict: 'net-gain', fixtureIds: ['f1'], armAssignment: { control: 'base', changed: 'new' }, armScores: { control: 6, changed: 8 } }))
      .toMatchObject({ promotionEligible: true, disposition: 'maintainer-review', armScores: { control: 6, changed: 8 } });
    expect(() => emitExperimentScorecard({ experimentId: 'e', verdict: 'neutral', armScores: { A: 'x' } })).toThrow(/armScores/);
    expect(emitExperimentScorecard({ experimentId: 'e', verdict: 'neutral' })).toMatchObject({ promotionEligible: false, disposition: 'stay-disabled' });
  });
  it('validates fixtureIds and armAssignment, passes them through', () => {
    expect(() => emitExperimentScorecard({ experimentId: 'e', verdict: 'neutral', fixtureIds: ['a', ''] })).toThrow(/fixtureIds/);
    expect(() => emitExperimentScorecard({ experimentId: 'e', verdict: 'neutral', armAssignment: { A: '' } })).toThrow(/armAssignment/);
    const c = emitExperimentScorecard({ experimentId: 'e', verdict: 'neutral', fixtureIds: ['f1'], armAssignment: { A: 'full' }, deltas: { quality: '2' } });
    expect(c.fixtureIds).toEqual(['f1']);
    expect(c.armAssignment).toEqual({ A: 'full' });
    expect(c.deltas.quality).toBe(2);
  });
});

const cell = (task, arm, scores, { pass = true, invalid = 0 } = {}) => [
  ...scores.map((score, i) => ({ task, arm, rep: i, valid: true, probesPass: pass, score })),
  ...Array.from({ length: invalid }, (_, i) => ({ task, arm, rep: 90 + i, valid: false, probesPass: false, score: null })),
];

describe('applyPruningRule', () => {
  it('ties go to the smallest arm', () => {
    const r = applyPruningRule([...cell('t', 'C', [7, 7, 7]), ...cell('t', 'B', [7, 7, 7]), ...cell('t', 'A', [7, 7, 7])]);
    expect(r).toMatchObject({ winner: 'C', verdict: 'decided' });
  });
  it('a larger arm wins only at median >= smaller + margin', () => {
    const mk = (a) => [...cell('t', 'C', [5, 5, 5]), ...cell('t', 'B', [5, 5, 5]), ...cell('t', 'A', [a, a, a])];
    expect(applyPruningRule(mk(6)).winner).toBe('C');
    expect(applyPruningRule(mk(7)).winner).toBe('A');
    expect(applyPruningRule(mk(6), { margin: 1 }).winner).toBe('A');
  });
  it('a larger arm with strictly more probe passes wins', () => {
    const rs = [...cell('t', 'C', [5, 5, 5], { pass: false }).map((x, i) => ({ ...x, probesPass: i < 2 })), ...cell('t', 'B', [5, 5, 5]), ...cell('t', 'A', [5, 5, 5], { pass: false })];
    const r = applyPruningRule(rs);
    expect(r.perTask.t.eligible).toEqual(['C', 'B']);
    expect(r.winner).toBe('B');
  });
  it('invalid runs are excluded from medians and counts', () => {
    const r = applyPruningRule([...cell('t', 'C', [4, 6], { invalid: 1 }), ...cell('t', 'B', [5, 5]), ...cell('t', 'A', [5, 5])]);
    expect(r.perTask.t.cells.C).toMatchObject({ valid: 2, invalid: 1, passes: 2, medianScore: 5 });
  });
  it('a cell with too few valid reps makes the task inconclusive', () => {
    const r = applyPruningRule([...cell('t', 'C', [9], { invalid: 2 }), ...cell('t', 'B', [5, 5]), ...cell('t', 'A', [5, 5])]);
    expect(r).toMatchObject({ winner: null, verdict: 'inconclusive' });
    expect(r.perTask.t.winner).toBeNull();
  });
  it('overall winner is the largest per-task winner', () => {
    const rs = [
      ...cell('easy', 'C', [5, 5]), ...cell('easy', 'B', [5, 5]), ...cell('easy', 'A', [5, 5]),
      ...cell('hard', 'C', [2, 2]), ...cell('hard', 'B', [5, 5]), ...cell('hard', 'A', [5, 5]),
    ];
    const r = applyPruningRule(rs);
    expect(r.perTask.easy.winner).toBe('C');
    expect(r.perTask.hard.winner).toBe('B');
    expect(r.winner).toBe('B');
  });
  it('no eligible arm or one inconclusive task makes the whole run inconclusive', () => {
    const bad = applyPruningRule([...cell('t', 'C', [5, 5], { pass: false }), ...cell('t', 'B', [5, 5], { pass: false }), ...cell('t', 'A', [5, 5], { pass: false })]);
    expect(bad.verdict).toBe('inconclusive');
    expect(applyPruningRule([]).verdict).toBe('inconclusive');
  });
  it('overall winner must be eligible on every task (routine win cannot hide an update failure)', () => {
    const rs = [
      ...cell('routine', 'C', [5, 5], { pass: false }), ...cell('routine', 'B', [5, 5], { pass: false }), ...cell('routine', 'A', [5, 5]),
      ...cell('update', 'C', [5, 5]), ...cell('update', 'B', [5, 5], { pass: false }), ...cell('update', 'A', [5, 5], { pass: false }),
    ];
    const r = applyPruningRule(rs);
    expect(r.perTask.routine.winner).toBe('A');
    expect(r.perTask.update.winner).toBe('C');
    expect(r).toMatchObject({ winner: null, verdict: 'inconclusive' });
    expect(r.reason).toMatch(/not eligible on every task/);
  });
  it('duplicate rows of one replicate slot count once; an invalid attempt replaced in its slot is fine', () => {
    const dup = ['C', 'B', 'A'].flatMap((arm) => [1, 1, 1].map((rep) => ({ task: 't', arm, rep, valid: true, probesPass: true, score: 5 })));
    const r = applyPruningRule(dup);
    expect(r.perTask.t.cells.C).toMatchObject({ valid: 1, duplicates: 2 });
    expect(r.verdict).toBe('inconclusive');
    const replaced = [...cell('t', 'C', [5, 5, 5]), ...cell('t', 'B', [5, 5, 5]), ...cell('t', 'A', [5, 5, 5]),
      { task: 't', arm: 'B', rep: 0, valid: false, probesPass: false, score: null }];
    const r2 = applyPruningRule(replaced);
    expect(r2.perTask.t.cells.B).toMatchObject({ valid: 3, invalid: 1 });
    expect(r2.winner).toBe('C');
  });
  it('a valid rep without a blind judge score makes the task inconclusive', () => {
    const rs = [...cell('t', 'C', [null, null, null]), ...cell('t', 'B', [5, 5]), ...cell('t', 'A', [5, 5])];
    const r = applyPruningRule(rs);
    expect(r.verdict).toBe('inconclusive');
    expect(r.perTask.t.reason).toMatch(/without a blind judge score/);
  });
});
