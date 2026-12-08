import { describe, it, expect } from 'vitest';
import { confirmMisses } from '../../scripts/bench/uve-shadow-confirm.mjs';

// rerun stub: outcomes[file] = { mutated: [bool...], baseline: [bool...] } consumed in order (true = failed; empty queue = pass)
const stub = (outcomes) => {
  const calls = [];
  const rerun = async (file, { mutated }) => { calls.push([file, mutated]); const q = outcomes[file][mutated ? 'mutated' : 'baseline']; return q.length ? q.shift() : false; };
  return { rerun, calls };
};
const ALL = [true, true, true, true, true];

describe('uve shadow miss confirmation (isolation-rerun rule, equal run counts)', () => {
  it('a failure that reproduces alone under the mutation and passes on baseline is a confirmed miss, with evidence', async () => {
    const { rerun } = stub({ 'tests/a.test.js': { mutated: [...ALL], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/a.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/a.test.js']);
    expect(r.unconfirmed).toEqual([]);
    expect(r.confirmedEvidence).toEqual([{ file: 'tests/a.test.js', mutatedRuns: ['fail', 'fail', 'fail', 'fail', 'fail'], baselineRuns: ['pass', 'pass', 'pass', 'pass', 'pass'] }]);
  });

  it('one reproduction among the mutated reruns is enough when the baseline never fails (conservative)', async () => {
    const { rerun } = stub({ 'tests/a.test.js': { mutated: [false, false, false, false, true], baseline: [] } });
    expect((await confirmMisses({ candidates: ['tests/a.test.js'], rerun })).confirmed).toEqual(['tests/a.test.js']);
  });

  it('an always-failing mutation on a test that flakes 1 in 5 alone stays a confirmed miss', async () => {
    const { rerun } = stub({ 'tests/b.test.js': { mutated: [...ALL], baseline: [false, false, true, false, false] } });
    const r = await confirmMisses({ candidates: ['tests/b.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/b.test.js']);
    expect(r.confirmedEvidence[0].baselineRuns).toEqual(['pass', 'pass', 'fail', 'pass', 'pass']);
  });

  it('a failure seen only under full-suite load (passes alone every time) is unconfirmed, kept with evidence', async () => {
    const { rerun, calls } = stub({ 'tests/graph.test.js': { mutated: [], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/graph.test.js'], rerun });
    expect(r.confirmed).toEqual([]);
    expect(r.unconfirmed).toHaveLength(1);
    expect(r.unconfirmed[0]).toMatchObject({ file: 'tests/graph.test.js', mutatedRuns: ['pass', 'pass', 'pass', 'pass', 'pass'], baselineRuns: [] });
    expect(r.unconfirmed[0].reason).toMatch(/passes alone under the mutation/);
    expect(calls.every(([, m]) => m)).toBe(true); // baseline is not consulted when it never reproduced
  });

  it('a flake failing as often on the unmutated baseline is not attributed to the mutation', async () => {
    const { rerun } = stub({ 'tests/flaky.test.js': { mutated: [true, false, false, false, false], baseline: [false, true, false, false, false] } });
    const r = await confirmMisses({ candidates: ['tests/flaky.test.js'], rerun });
    expect(r.confirmed).toEqual([]);
    expect(r.unconfirmed[0].reason).toMatch(/baseline/);
    expect(r.unconfirmed[0].baselineRuns).toHaveLength(5);
  });

  it('classifies each candidate independently and never invents misses', async () => {
    const { rerun } = stub({ 'tests/x.test.js': { mutated: [true], baseline: [] }, 'tests/y.test.js': { mutated: [], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/x.test.js', 'tests/y.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/x.test.js']);
    expect(r.unconfirmed.map((u) => u.file)).toEqual(['tests/y.test.js']);
    expect(await confirmMisses({ candidates: [], rerun })).toEqual({ confirmed: [], unconfirmed: [], confirmedEvidence: [] });
  });
});
