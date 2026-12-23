// The scale records are older than the limit on index work (a quarter of the processors). The page must say so, and what it says
// about the effect is recomputed from the raw rounds.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { backgroundThreads } from '../../../template_project/.claude/ukit/index/lib/native.mjs';

const file = (p) => fs.readFileSync(new URL(`../../../docs/release/${p}`, import.meta.url), 'utf8');
const rec = JSON.parse(file('evidence/v5-b48-l2-index-threads.json'));
const text = file('uve-scale.md').split('\n## ').find((s) => s.startsWith('Index times and the limit on index work'));
const best = (s, k, m) => Math.min(...s[k][m]) / 1000;
const shown = (n) => (n < 1 ? n.toFixed(2) : n.toFixed(1));

describe('index times recorded before the limit on index work', () => {
  it('the comparison is whole and uses the numbers of threads the shipped rule gives', () => {
    expect([backgroundThreads(rec.cores), backgroundThreads(4)]).toEqual([2, 1]); expect(rec.sizes.map((s) => s.cases)).toEqual([27641, 110516]);
    for (const s of rec.sizes) { expect(s.failed).toBe(0); for (const k of ['all', 'quarter', 'one']) for (const m of ['full', 'update']) expect(s[k][m]).toHaveLength(9); }
  });

  it('the page names the older records and shows the fastest round of every cell', () => {
    for (const f of ['v5-b48-l2-scale.json', 'v5-b48-l2-real-repo.json', 'v5-b48-l2-index-threads.json']) expect(text).toContain(f);
    const rows = text.split('\n').filter((l) => /\| (full index|update after one edit) \|/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
    expect(rows).toEqual(rec.sizes.flatMap((s) => [['full', 'full index'], ['update', 'update after one edit']].map(([m, name]) => [s.cases.toLocaleString('en-US'), name, ...['all', 'quarter', 'one'].map((k) => shown(best(s, k, m)))])));
  });

  it('the limit adds at most 0.4 s to a full index and less than 0.1 s to an update, less than the rounds differ', () => {
    expect(text).toContain('adds at most 0.4 s to a full index and less than 0.1 s to an update');
    for (const s of rec.sizes) for (const k of ['quarter', 'one']) for (const [m, limit] of [['full', 0.4], ['update', 0.1]]) {
      const added = best(s, k, m) - best(s, 'all', m); expect(added, `${s.cases} ${k} ${m}`).toBeLessThan(limit); expect(added).toBeLessThan(Math.max(...s.all[m]) / 1000 - best(s, 'all', m));
    }
  });
});
