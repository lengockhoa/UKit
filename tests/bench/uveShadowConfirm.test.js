import { describe, it, expect } from 'vitest';
import { confirmMisses } from '../../scripts/bench/uve-shadow-confirm.mjs';

// rerun stub: outcomes[file] = { mutated: [bool...], baseline: [bool...] } consumed in order (true = failed; empty queue = pass)
const stub = (outcomes) => {
  const calls = [];
  const rerun = async (file, { mutated }) => { calls.push([file, mutated]); const q = outcomes[file][mutated ? 'mutated' : 'baseline']; return q.length ? q.shift() : false; };
  return { rerun, calls };
};
const ALL = [true, true, true, true, true];

describe('uve shadow miss confirmation (isolation-rerun-v3: interleaved, equal run counts)', () => {
  it('a failure that reproduces alone under the mutation and passes on baseline is a confirmed miss, with evidence', async () => {
    const { rerun } = stub({ 'tests/a.test.js': { mutated: [...ALL], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/a.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/a.test.js']);
    expect(r.unconfirmed).toEqual([]);
    expect(r.confirmedEvidence).toEqual([{ file: 'tests/a.test.js', mutatedRuns: ['fail', 'fail', 'fail', 'fail', 'fail'], baselineRuns: ['pass', 'pass', 'pass', 'pass', 'pass'], order: 'MBMBMBMBMB' }]);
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

  it('alternates baseline and mutated runs after the first isolated failure (time-correlated noise hits both sides)', async () => {
    const { rerun, calls } = stub({ 'tests/a.test.js': { mutated: [false, true, false, false, false], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/a.test.js'], rerun });
    // two mutated probes until the first failure, then B,M pairs until both sides have 5 runs
    expect(calls.map(([, m]) => (m ? 'M' : 'B')).join('')).toBe('MMBMBMBMBB');
    expect(r.confirmedEvidence[0].order).toBe('MMBMBMBMBB');
    expect(r.confirmedEvidence[0].mutatedRuns).toHaveLength(5);
    expect(r.confirmedEvidence[0].baselineRuns).toHaveLength(5);
  });

  it('a load burst early in the window is not read as a mutation effect (failures follow time, not the mutation)', async () => {
    // A disturbance that fails the first 6 runs in TIME ORDER whatever their side (v2 ran 5 mutated then 5 baseline,
    // so all 5 failures landed on the mutated side: 5/5 vs 0/5 -> confirmed miss). Interleaved, both sides share it.
    let t = 0;
    const calls = [];
    const rerun = async (file, { mutated }) => { calls.push(mutated); t += 1; return t <= 6; };
    const r = await confirmMisses({ candidates: ['tests/locks.test.js'], rerun });
    expect(r.confirmed).toEqual([]);
    expect(r.unconfirmed[0].reason).toMatch(/baseline at least as often/);
    expect(r.unconfirmed[0].order).toBe('MBMBMBMBMB');
  });

  it('a real miss still fails every interleaved mutated run and stays confirmed', async () => {
    const rerun = async (_file, { mutated }) => mutated;
    const r = await confirmMisses({ candidates: ['tests/real.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/real.test.js']);
    expect(r.confirmedEvidence[0]).toMatchObject({ mutatedRuns: Array(5).fill('fail'), baselineRuns: Array(5).fill('pass') });
  });

  it('keeps failing-case detail when the rerun reports it, and omits it when it does not', async () => {
    const rerun = async (_file, { mutated }) => (mutated ? { failed: true, detail: ['locks > keeps owner: expected 1 to be 2'] } : { failed: false, detail: null });
    const r = await confirmMisses({ candidates: ['tests/d.test.js'], rerun });
    expect(r.confirmedEvidence[0].failureDetail.mutated[0]).toEqual(['locks > keeps owner: expected 1 to be 2']);
    expect(r.confirmedEvidence[0].failureDetail.baseline.every((d) => d === null)).toBe(true);
    const plain = await confirmMisses({ candidates: ['tests/e.test.js'], rerun: async (_f, { mutated }) => mutated });
    expect(plain.confirmedEvidence[0]).not.toHaveProperty('failureDetail');
  });

  it('classifies each candidate independently and never invents misses', async () => {
    const { rerun } = stub({ 'tests/x.test.js': { mutated: [true], baseline: [] }, 'tests/y.test.js': { mutated: [], baseline: [] } });
    const r = await confirmMisses({ candidates: ['tests/x.test.js', 'tests/y.test.js'], rerun });
    expect(r.confirmed).toEqual(['tests/x.test.js']);
    expect(r.unconfirmed.map((u) => u.file)).toEqual(['tests/y.test.js']);
    expect(await confirmMisses({ candidates: [], rerun })).toEqual({ confirmed: [], unconfirmed: [], confirmedEvidence: [] });
  });
});
