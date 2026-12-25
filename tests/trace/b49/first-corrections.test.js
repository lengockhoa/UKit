// @test-size light
// The first correction of each workstream: one small commit whose own test fails on the code before it and passes with it.
// scripts/e2e/v5-first-correction-replay.mjs ran both sides in a worktree; the record is re-read here against git and
// against this tree. Plan: 18 cases, no fixture.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PAIRS } from '../../../scripts/e2e/v5-first-correction-replay.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const REC = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-first-corrections.json'), 'utf8'));
const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' });
const history = git('rev-parse', '--is-shallow-repository').stdout?.trim() === 'false' && Object.values(REC.items).every((x) => git('cat-file', '-e', `${x.commit}^{commit}`).status === 0);

/** What keeps a recorded pair from being a gap that was seen and then closed. */
function problems(x) {
  const out = [];
  if (!(x.before.exitCode && x.before.failed.length)) out.push('the gap was never seen');
  if (!x.before.failed.some((f) => /assert|expected/i.test(f.message))) out.push('the old code failed for another reason');
  if (x.after.exitCode || x.after.failed.length || x.after.passed !== x.before.passed + x.before.failed.length) out.push('the correction does not close it');
  const lines = x.product.reduce((n, p) => n + p.lines, 0); if (!lines || lines > 40) out.push('not a small change of the product');
  if (x.product.some((p) => !/^(src|scripts|template_project)\//.test(p.file)) || !x.product.some((p) => /^(src|template_project)\//.test(p.file))) out.push('not production code');
  return out;
}
function closes(ws) {
  const x = REC.items[ws]; expect(problems(x)).toEqual([]);
  const now = fs.readFileSync(path.join(ROOT, x.test), 'utf8'); // the test still guards it, under the same titles
  for (const f of x.before.failed) expect(now.replace(/\\(['"`])/g, '$1')).toContain(f.title.slice(0, 30));
  for (const p of x.product) expect(fs.existsSync(path.join(ROOT, p.file)), p.file).toBe(true);
  if (!history) return; // a shallow checkout has no old commits
  expect(git('merge-base', '--is-ancestor', x.commit, 'HEAD').status).toBe(0);
  expect(git('rev-parse', `${x.commit}^`).stdout.trim()).toBe(x.parent);
  const stat = Object.fromEntries(git('diff', '--numstat', x.parent, x.commit).stdout.trim().split('\n').map((l) => l.split('\t')).map(([a, b, f]) => [f, +a + +b]));
  for (const p of x.product) expect(stat[p.file], p.file).toBe(p.lines);
}

describe('first corrections', () => {
  it('V5-01:028 V5-01:037 the dropped instruction: the old code fails the test and one small change of the product closes it', () => closes('V5-01'));
  it('V5-03:028 V5-03:037 the refused answer: the old code fails the test and one small change of the product closes it', () => closes('V5-03'));
  it('V5-04:028 V5-04:037 the missed batch notification: the old code fails the test and one small change of the product closes it', () => closes('V5-04'));
  it('V5-05:028 V5-05:037 the unread lane notation: the old code fails the test and one small change of the product closes it', () => closes('V5-05'));
  it('V5-06:028 V5-06:037 the stale route: the old code fails the test and one small change of the product closes it', () => closes('V5-06'));
  it('V5-07:028 V5-07:037 the wrong host: the old code fails the test and one small change of the product closes it', () => closes('V5-07'));
  it('V5-08:028 V5-08:037 the lost job end: the old code fails the test and one small change of the product closes it', () => closes('V5-08'));
  it('V5-09:028 V5-09:037 the job STOP did not name: the old code fails the test and one small change of the product closes it', () => closes('V5-09'));
  it('V5-10:028 V5-10:037 the hidden open item: the old code fails the test and one small change of the product closes it', () => closes('V5-10'));
  it('V5-12:028 V5-12:037 the repeated batches: the old code fails the test and one small change of the product closes it', () => closes('V5-12'));
  it('V5-14:028 V5-14:037 the needless question: the old code fails the test and one small change of the product closes it', () => closes('V5-14'));
  it('V5-15:028 V5-15:037 the repeated files: the old code fails the test and one small change of the product closes it', () => closes('V5-15'));
  it('V5-16:028 V5-16:037 the stale cargo advice: the old code fails the test and one small change of the product closes it', () => closes('V5-16'));
  it('V5-17:028 V5-17:037 the returned forgotten record: the old code fails the test and one small change of the product closes it', () => closes('V5-17'));
  it('V5-18:028 V5-18:037 the misranked symbol: the old code fails the test and one small change of the product closes it', () => closes('V5-18'));
  it('V5-19:028 V5-19:037 the lost wait reason: the old code fails the test and one small change of the product closes it', () => closes('V5-19'));
  it('V5-20:028 V5-20:037 the needless call: the old code fails the test and one small change of the product closes it', () => closes('V5-20'));

  it('a pair that never failed, failed on a missing import, stayed red or is no product change is not accepted', () => {
    expect(Object.keys(REC.items).sort()).toEqual(Object.keys(PAIRS).sort());
    const x = REC.items['V5-01']; const f = x.before.failed[0];
    expect(problems({ ...x, before: { ...x.before, exitCode: 0, failed: [] } })).toContain('the gap was never seen');
    expect(problems({ ...x, before: { ...x.before, failed: [{ ...f, message: 'Cannot find module' }] } })).toEqual(['the old code failed for another reason']);
    expect(problems({ ...x, after: { ...x.after, exitCode: 1, failed: [f] } })).toEqual(['the correction does not close it']);
    expect(problems({ ...x, product: [{ file: 'tests/x.test.js', lines: 2 }] })).toEqual(['not production code']);
  });
});
