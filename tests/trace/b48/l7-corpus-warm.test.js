// UVE:781, UVE-P2 L213/L548/L577, V5-16:405: the whole corpus of this repository verified twice in a row by the released engine.
// The record is written by l7-corpus-warm.mjs on a quiet machine; every number stated elsewhere is read from it.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const FILE = 'docs/release/evidence/v5-b48-l7-corpus-warm.json';
const has = fs.existsSync(FILE); const rec = has ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', timeout: 60_000 });
const accounted = (c) => c.executed + c.cached + c.unaffected;

/** What the record must show before any of its numbers may be quoted. */
export function judge(r) {
  const wrong = []; const [cold, warm] = r.runs ?? [];
  if (!cold || !warm || cold.name !== 'cold' || warm.name !== 'warm') return ['two runs, cold then warm'];
  if (r.gate?.open !== true) wrong.push('the reuse gate was closed');
  for (const x of [cold, warm]) {
    if (x.verdict !== 'PASS' || x.exitCode !== 0 || x.failed !== 0) wrong.push(`${x.name}: ${x.verdict}, ${x.failed} failed`);
    if (accounted(x.counts) !== x.universe) wrong.push(`${x.name}: ${accounted(x.counts)} of ${x.universe} files accounted for`);
    if (x.dirtyAfter.length) wrong.push(`${x.name}: the run changed its own inputs`);
    if (!(x.wallMs > 0 && x.peakMb > 0)) wrong.push(`${x.name}: no time or no peak memory`);
  }
  if (cold.universe !== warm.universe) wrong.push('the corpus differs between the runs');
  if (cold.counts.cached + cold.counts.unaffected !== 0) wrong.push('the cold run reused a pass');
  if (!(warm.counts.cached + warm.counts.unaffected > 0 && warm.counts.executed < cold.counts.executed)) wrong.push('the warm run reused nothing');
  return wrong;
}

const run = (name, o = {}) => ({ name, verdict: 'PASS', exitCode: 0, failed: 0, universe: 10, dirtyAfter: [], wallMs: 9, peakMb: 5, counts: name === 'cold' ? { executed: 10, cached: 0, unaffected: 0 } : { executed: 2, cached: 8, unaffected: 0 }, ...o });
const made = (c, w, gate = { open: true }) => ({ gate, runs: [run('cold', c), run('warm', w)] });

describe('whole corpus, cold and warm', () => {
  it('refuses a record that dropped files, failed, reused in the cold run or never reused', () => {
    expect(judge(made())).toEqual([]);
    for (const bad of [made({}, { counts: { executed: 2, cached: 7, unaffected: 0 } }), made({}, { universe: 9, counts: { executed: 2, cached: 7, unaffected: 0 } }), made({ failed: 1 }), made({ counts: { executed: 9, cached: 1, unaffected: 0 } }),
      made({}, { counts: { executed: 10, cached: 0, unaffected: 0 } }), made({}, {}, { open: false }), made({ dirtyAfter: ['M src/x'] }), made({}, { peakMb: 0 })]) expect(judge(bad)).not.toEqual([]);
  });
  it.runIf(has)('UVE:781 V5-16:405 UVE-P2:L548 L577 the recorded runs cover the same whole corpus, pass, and name their machine', () => {
    expect(judge(rec)).toEqual([]);
    expect(rec.runs[0].universe).toBeGreaterThan(2500); expect(rec.runs[0].passed).toBeGreaterThan(10_000);
    for (const k of ['node', 'host', 'cpus', 'memoryMb']) expect(rec[k], k).toBeTruthy();
    const at = git('ls-tree', '-r', '--name-only', rec.commit, 'tests');
    if (at.status === 0) expect(at.stdout.split('\n').filter((f) => /\.(test|spec)\.[cm]?js$/.test(f)).length).toBeGreaterThanOrEqual(rec.runs[0].universe); // the original corpus, nothing left out silently
  });
  it.runIf(has)('UVE-P2:L213 the time without a change is under ten minutes, or the report says it is not', () => {
    const minutes = rec.runs[1].wallMs / 60_000; const said = fs.readFileSync('docs/release/uve.md', 'utf8');
    const line = said.split('\n').find((l) => l.includes('v5-b48-l7-corpus-warm.json')); expect(line).toBeTruthy();
    expect(line).toContain(`${minutes.toFixed(1)} min`); expect(line).toContain(`${(rec.runs[0].wallMs / 60_000).toFixed(1)} min`);
    expect(line).toContain(minutes < 10 ? '; under 10 minutes' : '; not under 10 minutes');
  });
});
