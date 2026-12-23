// @test-size small
// Part 2 on the way the engine was built, held against git: nothing that existed was thrown away, code was removed only after its
// callers had moved, and the integration tests of v4 are still integration tests. l2-history.mjs computes the lists; the record keeps them
// for a checkout without history.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { engineAtPart2, hasHistory, integrationAtV4, isTest, RECORD, removedModules, ROOT, titlesOf } from './l2-history.mjs';

const REC = JSON.parse(fs.readFileSync(path.join(ROOT, RECORD), 'utf8'));
const DEL = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l2-test-deletions.json'), 'utf8')).deleted;
const there = (f) => fs.existsSync(path.join(ROOT, f)); const cache = {}; const read = (f) => (cache[f] ??= fs.readFileSync(path.join(ROOT, f), 'utf8'));
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const live = walk('tests').filter(isTest); const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
/** The test starts real processes, itself or through a helper of the test tree. */
const starts = (f, seen = new Set()) => {
  if (seen.has(f) || !there(f)) return false; seen.add(f); const t = read(f); if (t.includes('child_process')) return true;
  return [...t.matchAll(/from\s*'(\.[^']+)'/g)].map((m) => path.posix.join(path.posix.dirname(f), m[1])).some((x) => x.startsWith('tests/') && /\.m?js$/.test(x) && starts(x, seen));
};
const history = hasHistory();

describe('UVE part 2: the history of the engine', () => {
  it('UVE-P2:L540 every integration test file of v4.0.1 still runs real processes; one that was split continues in files that do', () => {
    expect(REC.integration.length).toBeGreaterThan(390); const lost = [];
    for (const f of REC.integration) {
      if (there(f)) { if (!starts(f)) lost.push(f); continue; }
      if (REC.split[f]) { if (!REC.split[f].every((x) => starts(x))) lost.push(f); continue; }
      const d = DEL.find((x) => x.file === f && x.kind === 'moved'); const titles = (d?.titles ?? []).map((t) => d.renamed?.[t] ?? t).filter((t) => t.length > 20);
      const next = live.filter((n) => titles.some((t) => read(n).includes(t))); if (!titles.length || !next.some((n) => starts(n))) lost.push(f);
    }
    expect(lost).toEqual([]); expect(live.filter((f) => starts(f)).length).toBeGreaterThan(REC.integration.length * 2); // and more were added than there were
  });
  it('UVE-P2:L007 every engine file and every engine test case that existed when part 2 began is still there, or the record names what it became and why', () => {
    expect(REC.engine.length).toBeGreaterThan(25); expect(REC.engine.filter((f) => !there(f))).toEqual([]);
    const text = live.map(read).join('\n'); const cases = Object.entries(REC.tests); expect(cases.length).toBeGreaterThan(100); expect(cases.flatMap(([, t]) => t).length).toBeGreaterThan(900);
    expect(cases.map(([f]) => f).filter((f) => !there(f))).toEqual([]);
    expect(cases.flatMap(([f, titles]) => titles.filter((t) => !text.includes(t) && !REC.renamed[f]?.[t]).map((t) => `${f} :: ${t}`))).toEqual([]);
    for (const [f, m] of Object.entries(REC.renamed)) for (const [was, to] of Object.entries(m)) { expect(REC.tests[f], was).toContain(was); expect(text.includes(to.now), to.now).toBe(true); expect(to.why.length).toBeGreaterThan(20); }
  });
  it('UVE-P2:L459 a shipped module was removed only when nothing imported it any more; the one early removal was repaired before any release', () => {
    expect(REC.removed.length).toBeGreaterThan(15); expect(REC.removed.filter((r) => there(r.module))).toEqual([]);
    const early = REC.removed.filter((r) => r.importers.length); expect(early.map((r) => r.module)).toEqual(['src/core/memory/recordIndex.js']);
    for (const f of early.flatMap((r) => r.importers)) expect(read(f)).not.toContain('recordIndex.js');
    if (history) expect(git('tag', '--contains', early[0].commit, '--no-contains', REC.earlyRepair)).toBe('');
  });
  it.skipIf(!history)('the record is what git says', () => {
    expect(integrationAtV4()).toEqual(REC.integration); expect(engineAtPart2()).toEqual({ engine: REC.engine, tests: REC.tests }); expect(removedModules()).toEqual(REC.removed);
    expect(titlesOf("it('a', () => {}); it.skipIf(x)('b', () => {});")).toEqual(['a', 'b']);
  }, 120_000);
});
