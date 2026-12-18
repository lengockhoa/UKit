// @test-size medium
// V5-04 landing receipt and managed cleanup, exercised through the real CLIs on a disposable git repo.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { approve, checkpoint, cleanup, commitInSource, git, gitOk, land, makeFixture } from './w103LandCleanupHarness.js';

const fixtures = [];
afterEach(() => { while (fixtures.length) fixtures.pop().cleanup(); });
const fx = () => { const f = makeFixture(); fixtures.push(f); return f; };

describe('landing receipt verifies directories, revisions and diffs', () => {
  // V5-04 #323
  it('the receipt binds the actual source and destination directories, base and heads', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { res, receiptPath } = land(f, ['a.txt']);
    expect(res.status).toBe(0);
    const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    expect(r.sourceRoot).toBe(f.src);
    expect(r.destinationRoot).toBe(f.dst);
    expect(r.baseCommit).toBe(f.baseCommit);
    expect(r.sourceHead).toBe(git(f.src, 'rev-parse', 'HEAD'));
    expect(r.destinationHeadBefore).toBe(f.baseCommit);
    expect(r.sourceBranch).toBe('handoff/task-x');
  });

  // V5-04 #323
  it('changedPaths in the receipt equal the actual git diff of the source against the base', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n', 'b.txt': 'beta\n' });
    const { receiptPath } = land(f, ['a.txt', 'b.txt']);
    const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    const actual = git(f.src, 'diff', '--name-only', f.baseCommit, 'HEAD').split('\n').sort();
    expect([...r.changedPaths].sort()).toEqual(actual);
    expect(fs.readFileSync(path.join(f.dst, 'a.txt'), 'utf8')).toBe('alpha\n');
  });

  // V5-04 #323
  it('a source head that differs from the recorded revision is refused and nothing lands', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { res, out } = land(f, ['a.txt'], { sourceHead: f.baseCommit });
    expect(res.status).not.toBe(0);
    expect(out.status).not.toBe('landed');
    expect(fs.existsSync(path.join(f.dst, 'a.txt'))).toBe(false);
  });

  // V5-04 #323
  it('a destination root that is not a worktree of the same repository is refused', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { res, out } = land(f, ['a.txt'], { destinationRoot: path.join(f.base, 'receipts') });
    expect(res.status).not.toBe(0);
    expect(out.status).not.toBe('landed');
  });

  // V5-04 #323
  it('a delta path outside the approved targets is refused so the real diff must match the scope', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n', 'extra.txt': 'drift\n' });
    const { res, out } = land(f, ['a.txt']);
    expect(res.status).toBe(2);
    expect(out.status).toBe('refused');
    expect(fs.existsSync(path.join(f.dst, 'a.txt'))).toBe(false);
  });
});

describe('managed cleanup', () => {
  const landed = (f) => {
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { receiptPath } = land(f, ['a.txt']);
    checkpoint(f);
    return { receiptPath, approvalPath: approve(f, receiptPath) };
  };

  // V5-04 #127
  it('removes only the task-owned worktree after its output is preserved in the destination HEAD', () => {
    const f = fx();
    const { receiptPath, approvalPath } = landed(f);
    const other = path.join(f.base, 'other-wt');
    git(f.common, 'worktree', 'add', '-q', '-b', 'explore/other', other, f.baseCommit);
    fs.writeFileSync(path.join(other, 'mine.txt'), 'user exploration\n');
    expect(git(f.dst, 'show', 'HEAD:a.txt')).toBe('alpha');
    const { res, json } = cleanup(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
    expect(res.status).toBe(0);
    expect(json.status).toBe('removed');
    expect(fs.existsSync(f.src)).toBe(false);
    expect(fs.readFileSync(path.join(other, 'mine.txt'), 'utf8')).toBe('user exploration\n');
    expect(fs.existsSync(f.dst)).toBe(true);
    expect(git(f.common, 'worktree', 'list')).toContain('other-wt');
  });

  // V5-04 #127
  it('keeps the task worktree when its output was never preserved in the destination HEAD', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { receiptPath } = land(f, ['a.txt']);
    const approvalPath = approve(f, receiptPath);
    const { res, json } = cleanup(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
    expect(res.status).toBe(0);
    expect(json).toMatchObject({ status: 'retained', reason: 'destination-path-changed' });
    expect(fs.existsSync(path.join(f.src, 'a.txt'))).toBe(true);
  });

  // V5-04 #327
  it('a dry run inspects cleanup eligibility without touching user files or worktrees', () => {
    const f = fx();
    const { receiptPath, approvalPath } = landed(f);
    fs.writeFileSync(path.join(f.dst, 'user-untracked.txt'), 'keep me\n');
    const { res, json } = cleanup(['--receipt', receiptPath, '--approval', approvalPath]);
    expect(res.status).toBe(0);
    expect(json.status).toBe('eligible');
    expect(fs.existsSync(f.src)).toBe(true);
    expect(fs.readFileSync(path.join(f.dst, 'user-untracked.txt'), 'utf8')).toBe('keep me\n');
    expect(gitOk(f.common, 'rev-parse', '--verify', '--quiet', 'refs/heads/handoff/task-x')).toBe(true);
  });

  // V5-04 #327
  it('apply leaves unrelated user files in the destination and the shared repository intact', () => {
    const f = fx();
    const { receiptPath, approvalPath } = landed(f);
    fs.writeFileSync(path.join(f.dst, 'user-untracked.txt'), 'keep me\n');
    fs.writeFileSync(path.join(f.common, 'seed.txt'), 'seed edited by user\n');
    const { json } = cleanup(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
    expect(json.status).toBe('removed');
    expect(fs.readFileSync(path.join(f.dst, 'user-untracked.txt'), 'utf8')).toBe('keep me\n');
    expect(fs.readFileSync(path.join(f.common, 'seed.txt'), 'utf8')).toBe('seed edited by user\n');
    expect(fs.readFileSync(path.join(f.dst, 'a.txt'), 'utf8')).toBe('alpha\n');
  });

  // V5-04 #327
  it('a source worktree with unreported scratch work is retained rather than removed', () => {
    const f = fx();
    const { receiptPath, approvalPath } = landed(f);
    fs.writeFileSync(path.join(f.src, 'scratch.txt'), 'unreported\n');
    const { res, json } = cleanup(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
    expect(res.status).toBe(0);
    expect(json).toMatchObject({ status: 'retained', reason: 'dirty-vs-snapshot' });
    expect(fs.readFileSync(path.join(f.src, 'scratch.txt'), 'utf8')).toBe('unreported\n');
  });
});

describe('worker proof tied to the tested snapshot', () => {
  // V5-04 #126
  it('the receipt snapshot tree equals the tree of the committed source that was tested', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { receiptPath } = land(f, ['a.txt']);
    const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    expect(r.sourceSnapshotTree).toBe(git(f.src, 'rev-parse', 'HEAD^{tree}'));
    expect(r.sourceHead).toBe(git(f.src, 'rev-parse', 'HEAD'));
  });

  // V5-04 #126
  it('an edit to the source after the tested snapshot invalidates cleanup authority for that proof', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { receiptPath } = land(f, ['a.txt']);
    checkpoint(f);
    const approvalPath = approve(f, receiptPath);
    fs.writeFileSync(path.join(f.src, 'a.txt'), 'alpha changed after test\n');
    const { json } = cleanup(['--receipt', receiptPath, '--approval', approvalPath, '--apply']);
    expect(json).toMatchObject({ status: 'retained', reason: 'dirty-vs-snapshot' });
    expect(fs.existsSync(f.src)).toBe(true);
  });
});
