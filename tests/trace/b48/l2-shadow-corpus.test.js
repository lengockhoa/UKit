// CI run 51432550376: this repository with 24 planted faults, on every platform whose records are here. The selection planned each
// change without knowing the result, then the whole suite of the listed folders ran. Files of further platforms are checked as they arrive.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkCriteria } from '../../../template_project/.claude/ukit/index/uve.mjs';

const DIR = new URL('../../../docs/release/uve-evidence/', import.meta.url); const RUN = /^shadow-ci-(.+)-r51432550376-shard(\d)\.json$/;
const files = fs.readdirSync(DIR).filter((f) => RUN.test(f)).sort().map((f) => ({ id: f, platform: RUN.exec(f)[1], rec: JSON.parse(fs.readFileSync(new URL(f, DIR), 'utf8')) }));
const platforms = [...new Set(files.map((f) => f.platform))]; const of = (p) => files.filter((f) => f.platform === p);
const gate = (list, p) => checkCriteria(list.map(({ id, rec }) => ({ id, rec })), { rules: files[0].rec.rulesHash, nativeOk: true, platform: p });

describe('selection against the full suite on this repository', () => {
  it('UVE-P2:L123 on a clean snapshot of this repository all 24 planned faults were compared with the full suite, on Linux x64 and arm64 at least', () => {
    expect(platforms).toEqual(expect.arrayContaining(['linux-arm64-gnu', 'linux-x64-gnu'])); expect(new Set(files.map((f) => f.rec.rulesHash)).size).toBe(1);
    expect(new Set(files.map((f) => `${f.rec.snapshot.head}:${f.rec.snapshot.tree}:${f.rec.snapshot.clean}`)).size).toBe(1); expect(files[0].rec.snapshot).toMatchObject({ clean: true, head: files[0].rec.head });
    for (const p of platforms) {
      const results = of(p).flatMap((f) => { expect(f.rec.platform).toBe(p); return f.rec.results; }); expect(results.map((r) => r.id).sort((a, b) => a - b), p).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
      for (const r of results) { const at = `${p} ${r.id}`; expect(r.error, at).toBeUndefined(); expect(r.accountingEqual, at).toBe(true); expect(r.universe, at).toBeGreaterThan(900); }
      // the comparison says something only where the plan chose: every edit of ordinary source left tests out
      const source = results.filter((r) => ['function', 'module', 'shared-core'].includes(r.category)); expect(source.length, p).toBeGreaterThan(9); for (const r of source) expect(r.selected, `${p} ${r.id}`).toBeLessThan(r.universe * 0.9);
    }
  });

  it('UVE-P2:L575 no fault that a test catches was outside the selection, on every platform recorded, and one miss would close the gate', () => {
    const chance = [];
    for (const p of platforms) {
      const g = gate(files, p); expect(g.reasons, p).toEqual([]); expect(g.open).toBe(true); expect(g.stats, p).toMatchObject({ comparisons: 24, errored: 0, misses: 0 }); expect(g.stats.detected).toBeGreaterThan(9);
      // a failure outside the selection counts as chance only with the record that the file passed alone, fault in place, in every one of 5 runs
      for (const { rec } of of(p)) for (const r of rec.results) for (const t of r.failingTests.filter((x) => r.outsideSelection.includes(x))) {
        chance.push(`${p} ${r.id} ${t}`); expect(r.unconfirmedOutside.find((u) => u.file === t)?.mutatedRuns, `${p} ${r.id} ${t}`).toEqual(Array(5).fill('pass'));
      }
    }
    expect(chance).toEqual(platforms.includes('win32-arm64') ? ['win32-arm64 11 tests/mission/dispatchSlotRace.test.js'] : []);
    const broken = structuredClone(files); const r = broken[0].rec.results.find((x) => x.detected); r.falseNegatives = [r.failingTests[0]]; broken[0].rec.falseNegatives = 1;
    expect(gate(broken, platforms.at(-1)).open).toBe(false);
  });
});
