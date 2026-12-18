import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { HELD_OUT_ROUTE_CORPUS } from '../fixtures/heldOutRouteCorpus.js';
import { LANE_DEV_CORPUS } from '../fixtures/laneDevCorpus.js';

const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const overlapIds = (heldOut, tuning) => {
  const t = new Set(tuning.map((c) => norm(c.prompt)));
  return heldOut.filter((c) => t.has(norm(c.prompt))).map((c) => c.id);
};
// Known contamination in the committed corpus (H050 == dev D061). A fresh held-out set must have none;
// when one replaces this corpus, empty this list. A NEW overlap fails the test.
const KNOWN_OVERLAP = ['H050'];

describe('held-out playbook corpus overlap guard', () => {
  it('detector flags a held-out prompt that equals a tuning prompt (punctuation/case-insensitive)', () => {
    expect(overlapIds([{ id: 'X', prompt: 'Cut the release!' }, { id: 'Y', prompt: 'other' }], [{ prompt: 'cut the release' }])).toEqual(['X']);
  });
  it('no held-out prompt overlaps the tuning corpus beyond the recorded known overlap', () => {
    expect(overlapIds(HELD_OUT_ROUTE_CORPUS, LANE_DEV_CORPUS)).toEqual(KNOWN_OVERLAP);
  });
  it('held-out ids and prompts are unique', () => {
    expect(new Set(HELD_OUT_ROUTE_CORPUS.map((c) => c.id)).size).toBe(HELD_OUT_ROUTE_CORPUS.length);
    expect(new Set(HELD_OUT_ROUTE_CORPUS.map((c) => norm(c.prompt))).size).toBe(HELD_OUT_ROUTE_CORPUS.length);
  });
  it('the committed held-out corpus declares itself tuned-on, so its figure is not an unbiased estimate', () => {
    const src = fs.readFileSync(new URL('../fixtures/heldOutRouteCorpus.js', import.meta.url), 'utf8');
    expect(src).toMatch(/NO LONGER untouched/);
  });
});
