// Goal 22: the graders of the recorded sessions refuse a session without the work, and one with work nobody asked for.
import { describe, expect, it } from 'vitest';
import { CASES, at, of } from './_goal22-runs.mjs';

describe('Goal 22: the graders refuse a bad result', () => {
  // The repository as it was at the start, with the same words in the reply: a claim without the work.
  const CHANGES = Object.keys(CASES).filter((id) => !['s03', 's11', 's16', 's30a', 's30b', 's32'].includes(id));
  it.each(CHANGES)('%s: the state before the work is not accepted, whatever the reply says', (id) => {
    for (const r of of(id)) expect(Boolean(CASES[id].good({ ...r, after: r.before }))).toBe(false);
  });
  it.each(['s03', 's11', 's16', 's30a', 's30b', 's32'])('%s: an unrequested change is not accepted', (id) => {
    for (const r of of(id)) expect(Boolean(CASES[id].good({ ...r, after: Object.fromEntries(Object.keys(r.after).map((k) => [k, 'changed'])) }))).toBe(false);
  });
});
