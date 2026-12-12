// @test-size medium
// V5-04 landing verifies the worker directory, the input revision and the actual diff before it accepts a worker result.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { git, makeFixture, commitInSource, land } from './w103LandCleanupHarness.js';

const fixtures = [];
const fx = () => { const f = makeFixture(); fixtures.push(f); return f; };
afterEach(() => { while (fixtures.length) fixtures.pop().cleanup(); });
const receipt = (r) => JSON.parse(fs.readFileSync(r.receiptPath, 'utf8'));

describe('V5-04 worker directory, input revision and diff are verified at landing', () => {
  // V5-04 #323
  it('the receipt binds the worker directory, the input base revision, the worker head and the actual changed paths', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'one\n', 'b.txt': 'two\n' });
    const r = land(f, ['a.txt', 'b.txt']);
    expect(r.out).toMatchObject({ status: 'landed', changedPaths: ['a.txt', 'b.txt'] });
    const rc = receipt(r);
    expect(rc.sourceRoot).toBe(f.src);
    expect(rc.destinationRoot).toBe(f.dst);
    expect(rc.baseCommit).toBe(f.baseCommit);
    expect(rc.sourceHead).toBe(git(f.src, 'rev-parse', 'HEAD'));
    expect(rc.changedPaths).toEqual(['a.txt', 'b.txt']);
    expect(rc.sourceSnapshotTree).toBe(rc.resultTree);
  });

  // V5-04 #323
  it('a worker directory that does not exist, is not a git worktree, or is the destination itself is refused without landing', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'one\n' });
    expect(land(f, ['a.txt'], { sourceRoot: path.join(f.base, 'missing') }).out).toMatchObject({ status: 'refused', reason: 'invalid-scope' });
    const plain = path.join(f.base, 'plain'); fs.mkdirSync(plain);
    expect(land(f, ['a.txt'], { sourceRoot: plain }).out).toMatchObject({ status: 'refused', reason: 'not-a-repo' });
    expect(land(f, ['a.txt'], { sourceRoot: f.dst }).out).toMatchObject({ status: 'refused', reason: 'same-root' });
    expect(fs.existsSync(path.join(f.dst, 'a.txt'))).toBe(false);
  });

  // V5-04 #323
  it('a scope naming a stale worker head or a base that is not a full commit id is refused and the destination stays untouched', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'one\n' });
    const r1 = land(f, ['a.txt'], { sourceHead: f.baseCommit });
    expect(r1.out).toMatchObject({ status: 'refused', reason: 'head-drift' });
    const r2 = land(f, ['a.txt'], { baseCommit: f.baseCommit.slice(0, 12) });
    expect(r2.out).toMatchObject({ status: 'refused', reason: 'invalid-base' });
    expect(fs.existsSync(path.join(f.dst, 'a.txt'))).toBe(false);
    expect(fs.existsSync(r1.receiptPath)).toBe(false);
  });

  // V5-04 #323
  it('the actual diff decides: a change outside the approved target set refuses landing even though the worker claims it', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'one\n', 'sneaky.txt': 'extra\n' });
    const r = land(f, ['a.txt']);
    expect(r.out).toMatchObject({ status: 'refused', reason: 'scope-drift' });
    expect(fs.existsSync(path.join(f.dst, 'a.txt'))).toBe(false);
    expect(fs.existsSync(path.join(f.dst, 'sneaky.txt'))).toBe(false);
  });

  // V5-04 #323
  it('uncommitted worker edits are part of the verified diff: an unstaged change is landed byte-exact', () => {
    const f = fx();
    fs.writeFileSync(path.join(f.src, 'seed.txt'), 'changed in worker\n');
    const r = land(f, ['seed.txt']);
    expect(r.out).toMatchObject({ status: 'landed', changedPaths: ['seed.txt'] });
    expect(fs.readFileSync(path.join(f.dst, 'seed.txt'), 'utf8')).toBe('changed in worker\n');
  });
});
