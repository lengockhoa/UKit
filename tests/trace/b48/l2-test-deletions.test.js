// @test-size small
// Part 2 section 17: no test was deleted to save time or to lower a count. The record lists every test file that git says was
// deleted since the last v4 release; here each entry is held against the tree: a moved case must still exist, a removed module
// must really be gone. Where the history is available the list itself is recomputed, so a deletion cannot be left out of it.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REC = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l2-test-deletions.json'), 'utf8'));
const TEST = /\.test\.m?js$/;
const SELF = 'tests/trace/b48/l2-test-deletions.test.js';
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const live = walk('tests').filter((f) => TEST.test(f) && f !== SELF);
const history = git('cat-file', '-e', `${REC.from}^{commit}`).status === 0 && git('cat-file', '-e', `${REC.to}^{commit}`).status === 0 && git('rev-parse', '--is-shallow-repository').stdout?.trim() === 'false';

describe('UVE part 2: deleted tests', () => {
  it('UVE-P2:L462 UVE-P2:L687 every case of a test file that was split still exists in a test file', () => {
    const text = live.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
    const moved = REC.deleted.filter((d) => d.kind === 'moved');
    expect(moved.length).toBeGreaterThan(10);
    for (const d of moved) {
      expect(d.titles.length, d.file).toBe(d.cases);
      expect([d.file, d.titles.map((t) => d.renamed?.[t] ?? t).filter((t) => !text.includes(t))]).toEqual([d.file, []]);
    }
    expect(live.length).toBeGreaterThanOrEqual(REC.testFilesBefore); // more test files than the v4 release had, not fewer
  });
  it('UVE-P2:L463 every other deletion went with the product code or the rejected change it belonged to, never for time or count', () => {
    for (const d of REC.deleted) {
      expect(Object.keys(REC.kinds), d.file).toContain(d.kind);
      expect(d.reason, d.file).toMatch(/\S/);
      expect(d.reason, d.file).not.toMatch(/\b(slow|faster|speed|runtime budget|too many tests|reduce (test|run))/i);
      if (d.kind !== 'moved') expect(fs.existsSync(path.join(ROOT, d.file)), d.file).toBe(false);
      if (d.kind === 'module-removed') { expect(d.modules.length, d.file).toBeGreaterThan(0); expect(d.modules.filter((m) => fs.existsSync(path.join(ROOT, m)))).toEqual([]); }
      if (d.kind === 'rejected-change') expect(d.reason, d.file).toMatch(/revert|rejected|0 accepted|keep only accepted/i);
    }
  });
  it.skipIf(!history)('the record names every test file git reports as deleted between the two commits, with the commit that did it', () => {
    let c = ''; const seen = [];
    for (const l of git('log', '-M', '--diff-filter=D', '--name-only', '--format=@%H', `${REC.from}..${REC.to}`, '--', 'tests').stdout.split('\n')) { if (l.startsWith('@')) c = l.slice(1); else if (TEST.test(l)) seen.push(`${c.slice(0, 8)} ${l}`); }
    expect(REC.deleted.map((d) => `${d.commit} ${d.file}`).sort()).toEqual(seen.sort());
    const count = (ref) => git('ls-tree', '-r', '--name-only', ref, 'tests').stdout.split('\n').filter((f) => TEST.test(f)).length;
    expect([count(REC.from), count(REC.to)]).toEqual([REC.testFilesBefore, REC.testFilesAfter]);
    for (const d of REC.deleted) expect(git('log', '-1', '--format=%s', d.commit).stdout.trim()).toBe(d.reason);
  });
});
