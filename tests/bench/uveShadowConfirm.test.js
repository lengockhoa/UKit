import { describe, it, expect } from 'vitest';
import { confirmMisses } from '../../scripts/bench/uve-shadow-confirm.mjs';

// rerun stub: outcomes[file] = { mutated: [bool...], baseline: [bool...] } consumed in order (true = failed)
const stub = (outcomes) => {
  const calls = [];
  const rerun = async (file, { mutated }) => { calls.push([file, mutated]); const q = outcomes[file][mutated ? 'mutated' : 'baseline']; return q.length ? q.shift() : false; };
  return { rerun, calls };
};

describe('uve shadow miss confirmation (isolation-rerun rule)', () => {
  it('a failure that reproduces alone under the mutation and passes on baseline is a confirmed miss', async () => {
    const { rerun } = stub({ 'tests/a.test.js': { mutated: [true], baseline: [false, false, false] } });
    const r = await confirmMisses({ candidates: ['tests/a.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/a.test.js']);
    expect(r.unconfirmed).toEqual([]);
    expect(r.confirmedEvidence).toEqual([{ file: 'tests/a.test.js', mutatedRuns: ['fail'], baselineRuns: ['pass', 'pass', 'pass', 'pass', 'pass'] }]);
  });

  it('a flake that fails only on a late baseline rerun (4th or 5th) is not attributed to the mutation', async () => {
    const { rerun } = stub({ 'tests/c.test.js': { mutated: [true], baseline: [false, false, false, true] } });
    const r = await confirmMisses({ candidates: ['tests/c.test.js'], rerun });
    expect(r.confirmed).toEqual([]);
    expect(r.unconfirmed[0].baselineRuns).toHaveLength(5);
  });

  it('one reproduction among the reruns is enough to keep it a miss (conservative)', async () => {
    const { rerun } = stub({ 'tests/a.test.js': { mutated: [false, false, true], baseline: [] } });
    expect((await confirmMisses({ candidates: ['tests/a.test.js'], rerun })).confirmed).toEqual(['tests/a.test.js']);
  });

  it('a failure seen only under full-suite load (passes alone every time) is unconfirmed, kept with evidence', async () => {
    const { rerun, calls } = stub({ 'tests/graph.test.js': { mutated: [false, false, false], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/graph.test.js'], rerun });
    expect(r.confirmed).toEqual([]);
    expect(r.unconfirmed).toHaveLength(1);
    expect(r.unconfirmed[0]).toMatchObject({ file: 'tests/graph.test.js', mutatedRuns: ['pass', 'pass', 'pass'], baselineRuns: [] });
    expect(r.unconfirmed[0].reason).toMatch(/passes alone under the mutation/);
    expect(calls.every(([, m]) => m)).toBe(true); // baseline is not consulted when it never reproduced
  });

  it('a failure that also happens alone on the unmutated baseline is not attributed to the mutation', async () => {
    const { rerun } = stub({ 'tests/flaky.test.js': { mutated: [true], baseline: [false, true, false] } });
    const r = await confirmMisses({ candidates: ['tests/flaky.test.js'], rerun });
    expect(r.confirmed).toEqual([]);
    expect(r.unconfirmed[0].reason).toMatch(/baseline/);
  });

  it('classifies each candidate independently and never invents misses', async () => {
    const { rerun } = stub({ 'tests/x.test.js': { mutated: [true], baseline: [false, false, false] }, 'tests/y.test.js': { mutated: [false, false, false], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/x.test.js', 'tests/y.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/x.test.js']);
    expect(r.unconfirmed.map((u) => u.file)).toEqual(['tests/y.test.js']);
    expect(await confirmMisses({ candidates: [], rerun })).toEqual({ confirmed: [], unconfirmed: [], confirmedEvidence: [] });
  });
});
