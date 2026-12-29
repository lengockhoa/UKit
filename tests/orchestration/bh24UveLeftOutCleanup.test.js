// A file landing did not carry over exists only in the task worktree, so cleanup must keep that worktree.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { git, makeFixture, commitInSource, land, approve, cleanup, checkpoint, sha } from './w103LandCleanupHarness.js';

const made = [];
const fx = () => {
  const f = makeFixture();
  made.push(f);
  commitInSource(f, { '.gitignore': '*.gen\ngen/\n', 'old.txt': 'old\n' });
  return f;
};
afterEach(() => { for (const f of made.splice(0)) f.cleanup(); });

const put = (f, rel, text = '1\n') => {
  const full = path.join(f.src, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
};
const landed = (f, targets) => {
  commitInSource(f, { 'seed.txt': 'changed\n' });
  const r = land(f, ['.gitignore', 'old.txt', 'seed.txt', ...targets]);
  expect(r.out).toMatchObject({ status: 'landed' });
  checkpoint(f);
  return r;
};
const remove = (f, receiptPath) => cleanup(['--receipt', receiptPath, '--approval', approve(f, receiptPath), '--apply']);

describe('cleanup after landing left files behind', () => {
  it.each([
    ['never staged', (f) => put(f, 'gen/a.sql'), ['gen/a.sql'], 'gen/a.sql', 'gen/a.sql'],
    ['staged then reset', (f) => { put(f, 'gen/a.sql'); git(f.src, 'add', '-f', 'gen/a.sql'); git(f.src, 'reset', '-q', '--', 'gen/a.sql'); }, ['gen/a.sql'], 'gen/a.sql', 'gen/a.sql'],
    ['a folder target of ignored files', (f) => put(f, 'gen/a.sql'), ['gen'], 'gen', 'gen/a.sql'],
    ['an ignored file beside a tracked one in a folder target', (f) => { put(f, 'mix/kept.txt'); put(f, 'mix/b.gen'); }, ['mix', 'mix/kept.txt'], 'mix/b.gen', 'mix/b.gen'],
  ])('keeps the worktree: %s', (_label, setup, targets, named, survivor) => {
    const f = fx();
    setup(f);
    const r = landed(f, targets);
    expect(r.out.leftOut).toEqual([named]);
    const c = remove(f, r.receiptPath);
    expect(c.json).toMatchObject({ status: 'retained', reason: 'left-out-present' });
    expect(c.res.stderr).toContain(JSON.stringify(named));
    expect(fs.existsSync(path.join(f.src, survivor))).toBe(true);
  });

  it.each([
    ['a renamed file', (f) => git(f.src, 'mv', 'old.txt', 'new.txt'), ['new.txt']],
    ['a case-only rename', (f) => git(f.src, 'mv', 'old.txt', 'OLD.txt'), ['OLD.txt']],
    ['a file staged and then deleted', (f) => { put(f, 'gen/a.sql'); git(f.src, 'add', '-f', 'gen/a.sql'); fs.rmSync(path.join(f.src, 'gen/a.sql')); git(f.src, 'reset', '-q', '--', 'gen/a.sql'); }, ['gen/a.sql']],
  ])('still removes the worktree after %s', (_label, setup, targets) => {
    const f = fx();
    setup(f);
    const r = landed(f, targets);
    expect(remove(f, r.receiptPath).json).toMatchObject({ status: expect.stringMatching(/^removed/) });
  });

  it.each([
    ['an ignored file target', ['gen/late.sql'], 'gen/late.sql'],
    ['a folder target', ['mix', 'mix/kept.txt'], 'mix/late.gen'],
  ])('keeps the worktree when a file appears after landing under %s', (_label, targets, late) => {
    const f = fx();
    if (targets.includes('mix/kept.txt')) put(f, 'mix/kept.txt'); // landing refuses a changed file outside its targets
    const r = landed(f, targets);
    put(f, late);
    const c = remove(f, r.receiptPath);
    expect(c.json).toMatchObject({ status: 'retained', reason: 'left-out-present' });
    expect(c.res.stderr).toContain(JSON.stringify(late));
    expect(fs.existsSync(path.join(f.src, late))).toBe(true);
  });

  it('keeps the worktree when the receipt has no leftOut list', () => {
    const f = fx();
    const r = landed(f, []);
    const receipt = JSON.parse(fs.readFileSync(r.receiptPath, 'utf8'));
    delete receipt.leftOut;
    fs.writeFileSync(r.receiptPath, JSON.stringify(receipt));
    const approval = approve(f, r.receiptPath);
    expect(JSON.parse(fs.readFileSync(approval, 'utf8')).receiptSha256).toBe(sha(r.receiptPath));
    const c = cleanup(['--receipt', r.receiptPath, '--approval', approval, '--apply']);
    expect(c.json).toMatchObject({ status: 'retained', reason: 'left-out-unknown' });
    expect(c.res.stderr).toContain('--adopt-applied');
    expect(fs.existsSync(f.src)).toBe(true);
  });
});
