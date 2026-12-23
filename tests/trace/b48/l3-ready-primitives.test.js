// @test-size medium
// The order of the ready queue and the owner of a written file, compared with the published 5.2.63 and with simpler settings: the stored
// samples (docs/release/evidence/v5-b48-l3-ready-primitives.json), their decision, and the same drives on this checkout. Cases: 5
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { JOBS, measure, RULE } from './_l3-ready-primitives.mjs';
import { decide } from './_l3-stop-primitives.mjs';

const R = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-ready-primitives.json', import.meta.url), 'utf8'));
const OLD = 'plan-order-5.2.63'; const stat = (job, k) => R.jobs[job].decision.stat[k];
const choose = (job, options) => decide(job, options, JOBS).choice;
const checkRecord = (names) => {
  expect(R.rule).toBe(RULE); expect(R.commit).toMatch(/^[0-9a-f]{40}$/); expect(R.before).toBe('5.2.63');
  for (const job of names) {
    const { options, decision } = R.jobs[job];
    for (const o of Object.values(options)) { expect(o.ms, job).toHaveLength(15); expect(o.facts, job).toHaveLength(15); expect(Math.min(...o.ms), job).toBeGreaterThan(R.unit); }
    const again = decide(job, options, JOBS); expect([again.choice, again.why, again.missed], job).toEqual([decision.choice, decision.why, decision.missed]);
  }
};

describe('ready queue and write ownership compared', { timeout: 180000 }, () => {
  let now;
  beforeAll(async () => { now = (await measure({ samples: 1, unit: 100 })).jobs; }, 180000);

  it('V5-04:094 the new order of the ready queue and the order of 5.2.63 ran the same plan 15 times each, and the samples give the decision', () => {
    checkRecord(['pick-with-a-chain', 'pick-without-a-chain']);
    for (const job of ['pick-with-a-chain', 'pick-without-a-chain']) expect(Object.keys(R.jobs[job].options)).toEqual(['longest-chain-first', OLD]);
    const { options, decision } = R.jobs['pick-with-a-chain']; expect(decision.choice).toBe('longest-chain-first'); expect(decision.missed).toEqual({ 'longest-chain-first': [], [OLD]: [] });
    const [a, b] = ['longest-chain-first', OLD].map((k) => stat('pick-with-a-chain', k)); expect(b.median - a.median).toBeGreaterThan(Math.max(a.spread, b.spread));
    expect(options[OLD].more.order.slice(0, 2)).toEqual(['T-1', 'T-2']); expect(options['longest-chain-first'].more.order[0]).toBe('T-5');
    // the longer computation of one pick from 300 tasks is far below what the better order saves
    const mid = (k) => [...R.pickCostMs[k]].sort((x, y) => x - y)[7]; expect(8 * (mid('longest-chain-first') - mid(OLD))).toBeLessThan((b.median - a.median) / 4);
  });
  it('V5-04:094 the same rule keeps or takes the other order when the samples say so', () => {
    const { options } = R.jobs['pick-with-a-chain']; const [a, b] = [options['longest-chain-first'], options[OLD]];
    expect(choose('pick-with-a-chain', { 'longest-chain-first': { ...a, ms: b.ms }, [OLD]: { ...b, ms: a.ms } })).toBe(OLD);
    expect(choose('pick-with-a-chain', { 'longest-chain-first': { ...a, facts: a.facts.map((f, i) => (i ? f : { ...f, neverBeforeItsInput: false })) }, [OLD]: b })).toBe(OLD);
    expect(R.jobs['pick-without-a-chain'].decision.choice).toBe('longest-chain-first'); // no chain: no order is faster, the current one stays
    expect(R.jobs['pick-without-a-chain'].options['longest-chain-first'].more.order.toSorted()).toEqual(R.jobs['pick-without-a-chain'].options[OLD].more.order.toSorted());
  });
  it('V5-04:094 this checkout starts the chain first, starts nothing before its input and never uses more slots than allowed', () => {
    for (const job of ['pick-with-a-chain', 'pick-without-a-chain']) expect(now[job].decision.missed, job).toEqual({ 'longest-chain-first': [] });
    expect(now['pick-with-a-chain'].options['longest-chain-first'].more.order.slice(0, 2)).toEqual(['T-5', 'T-1']);
  });
  it('V5-04:155 four ways to own a written file ran the same two workers 15 times each in three scenes, and the samples give the decision', () => {
    const scenes = Object.keys(JOBS).filter((k) => /own|separate/.test(k)); expect(scenes).toHaveLength(3); checkRecord(scenes);
    for (const job of scenes) { expect(Object.keys(R.jobs[job].options)).toEqual(['owned-per-tree', 'owned-per-mission-5.2.63', 'one-worker-at-a-time', 'not-declared']); expect(R.jobs[job].decision.choice).toBe('owned-per-tree'); }
    // own worktrees: the owner per mission of 5.2.63 made the second worker wait for nothing
    const own = 'own-file-in-own-worktrees'; const [a, b] = ['owned-per-tree', 'owned-per-mission-5.2.63'].map((k) => stat(own, k)); expect(b.median - a.median).toBeGreaterThan(Math.max(a.spread, b.spread));
    expect([R.jobs[own].options['owned-per-tree'].more.refused, R.jobs[own].options['owned-per-mission-5.2.63'].more.refused > 0]).toEqual([0, true]);
    // one tree: without a declared file one of the two changes is lost, so its shorter time does not count
    const one = R.jobs['own-file-in-one-tree']; expect(one.decision.missed).toEqual({ 'owned-per-tree': [], 'owned-per-mission-5.2.63': [], 'one-worker-at-a-time': [], 'not-declared': ['bothChangesKept'] });
    expect(one.decision.stat['not-declared'].median).toBeLessThan(one.decision.stat['owned-per-tree'].median);
    const o = R.jobs[own].options;
    expect(choose(own, { 'owned-per-tree': { ...o['owned-per-tree'], ms: o['owned-per-mission-5.2.63'].ms }, 'owned-per-mission-5.2.63': { ...o['owned-per-mission-5.2.63'], ms: o['owned-per-tree'].ms } })).toBe('owned-per-mission-5.2.63');
  });
  it('V5-04:155 this checkout keeps both changes in every scene, lets own worktrees overlap and serializes one tree', () => {
    for (const job of Object.keys(JOBS).slice(2)) expect(now[job].decision.missed['owned-per-tree'], job).toEqual([]);
    expect(now['own-file-in-own-worktrees'].options['owned-per-tree'].more.refused).toBe(0); expect(now['own-file-in-one-tree'].options['owned-per-tree'].more.refused).toBeGreaterThan(0);
    expect(now['own-file-in-one-tree'].decision.missed['not-declared']).toEqual(['bothChangesKept']);
  });
});
