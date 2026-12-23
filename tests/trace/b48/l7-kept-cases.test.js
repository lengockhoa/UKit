// UVE:007: cases that kept their title but lost a check since the commit before UVE, compared again from the two commits.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { droppedChecks, filesUnder } from '../../../scripts/bench/uve-baseline.mjs';

const rec = JSON.parse(fs.readFileSync('docs/release/evidence/v5-b48-l7-kept-cases.json', 'utf8'));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 2 ** 27 }).trim();
const history = [rec.from, rec.to].every((c) => { try { git('cat-file', '-e', `${c}^{tree}`); return true; } catch { return false; } });
const told = rec.changes.flatMap((c) => Object.entries(c.cases).flatMap(([f, l]) => l.map((t) => `${f} > ${t}`))).sort();

it('UVE:007 a lost check is seen: a dropped line, a weaker line, but not a moved one', async () => {
  const f = 'tests/a.test.js'; const test = (body) => ({ [f]: `it('one', () => {\n${body}\n});\n` });
  const was = test('expect(a()).toBe(1);\nexpect(b()).toBe(2);');
  expect(await droppedChecks(was, test('expect(b()).toBe(2);\nexpect(a())\n  .toBe(1);\nexpect(c()).toBe(3);'))).toEqual([{ file: f, title: "'one'", dropped: ['expect(a()).toBe(1);'] }]);
  expect(await droppedChecks(was, test('expect(b()).toBe(2);'))).toEqual([{ file: f, title: "'one'", dropped: ['expect(a()).toBe(1);'] }]);
  expect(await droppedChecks(was, test('expect(typeof a()).toBe("number");\nexpect(b()).toBe(2);'))).toHaveLength(1);
  expect(await droppedChecks(was, test('expect(b()).toBe(2);\nexpect(a()).toBe(1);'))).toEqual([]);
});

describe.skipIf(!history)('the two commits, read again', () => {
  let tmp; let now;
  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-kept-'));
    const files = (commit, name) => { const dir = path.join(tmp, name); fs.mkdirSync(dir); git('archive', '-o', `${dir}.tar`, commit, 'tests'); execFileSync('tar', ['-xf', `${dir}.tar`, '-C', dir]); return filesUnder(dir, 'tests'); };
    now = await droppedChecks(files(rec.from, 'before'), files(rec.to, 'after'));
  }, 120000);
  afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

  it('UVE:007 the cases that lost a check are exactly the recorded ones, each with one reason', () => {
    expect(now.map((c) => `${c.file} > ${c.title}`).sort()).toEqual(told); expect(told).toHaveLength(rec.count);
    expect(new Set(told.map((t) => t.split(' > ')[0])).size).toBe(rec.files);
  });
  it('UVE:007 each reason names a commit that changed that test, and none of them is that the test was slow or hard', () => {
    for (const c of rec.changes) {
      expect(['same-check', 'behaviour-changed', 'limit-changed', 'code-removed', 'repaired']).toContain(c.kind); expect(git('show', '-s', '--format=%s', c.commit)).toBe(c.subject);
      const touched = git('show', '-m', '--first-parent', '--format=', '--name-only', c.commit).split('\n');
      for (const f of Object.keys(c.cases)) expect(touched, `${c.commit.slice(0, 8)} ${f}`).toContain(f);
      expect(c.reason).not.toMatch(/slow|difficult|flaky|too long/i);
    }
  });
  it('UVE:007 the checks that had really become weaker ask again for what they asked before', () => {
    const at = (f) => git('show', `${rec.to}:${f}`);
    for (const f of rec.changes.filter((c) => c.kind === 'repaired').flatMap((c) => Object.keys(c.cases))) expect(at(f), f).toMatch(/expect\(EARLY_STEPS\)\.toContain\(/);
    expect(at('tests/orchestration/settingsDefaultsMigration.test.js')).toContain("expect(run({ model: 'sonnet', effortLevel: 'high' })).toMatchObject({ model: 'sonnet', effortLevel: 'high' });");
  });
});
