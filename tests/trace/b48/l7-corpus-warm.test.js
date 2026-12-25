// UVE:781, UVE-P2 L213/L548/L577, V5-16:405: the whole corpus of this repository verified twice in a row by the released engine.
// The record is written by l7-corpus-warm.mjs on a quiet machine; every number stated elsewhere is read from it.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { judge } from './l7-corpus-judge.mjs';

const FILE = 'docs/release/evidence/v5-b48-l7-corpus-warm.json';
const has = fs.existsSync(FILE); const rec = has ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', timeout: 60_000 });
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
    for (const k of ['node', 'host', 'cpus', 'memoryMb', 'workers']) expect(rec[k], k).toBeTruthy();
    const at = git('ls-tree', '-r', '--name-only', rec.commit, 'tests');
    if (at.status === 0) expect(at.stdout.split('\n').filter((f) => /\.(test|spec)\.[cm]?js$/.test(f)).length).toBeGreaterThanOrEqual(rec.runs[0].universe); // the original corpus, nothing left out silently
  });
  it.runIf(has)('the measured tree is the released one except for named test files', () => {
    for (const f of rec.changedSinceRelease) { expect(f).toMatch(/^tests\//); expect(fs.readFileSync('docs/release/uve.md', 'utf8')).toContain(f); }
    const d = git('diff', '--name-only', rec.release.commit, rec.commit); if (d.status === 0) expect(d.stdout.split('\n').filter(Boolean)).toEqual(rec.changedSinceRelease);
  });
  it.runIf(has)('a failed first run is not hidden: the record and the report name what failed in it', () => {
    for (const r of rec.failedRuns ?? []) {
      expect(r.verdict).not.toBe('PASS'); expect(r.failedIds.length).toBe(r.failed);
      for (const id of r.failedIds) expect(fs.readFileSync('docs/release/uve.md', 'utf8')).toContain(id.match(/tests\/[^ ]+?\.test\.js/)[0]);
    }
  });
  it.runIf(has)('UVE-P2:L213 the time without a change is under ten minutes, or the report says it is not', () => {
    const minutes = rec.runs[1].wallMs / 60_000; const said = fs.readFileSync('docs/release/uve.md', 'utf8');
    const line = said.split('\n').find((l) => l.includes('v5-b48-l7-corpus-warm.json')); expect(line).toBeTruthy();
    expect(line).toContain(`${minutes.toFixed(1)} min`); expect(line).toContain(`${(rec.runs[0].wallMs / 60_000).toFixed(1)} min`);
    expect(line).toContain(minutes < 10 ? '; under 10 minutes' : '; not under 10 minutes');
  });
});
