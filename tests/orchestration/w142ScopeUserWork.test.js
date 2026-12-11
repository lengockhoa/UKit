// @test-size medium
// V5-03 #19: task changes stay inside the assigned scope and unrelated user work is preserved (real land-worktree CLI, disposable git repo).
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { commitInSource, git, land, makeFixture } from './w103LandCleanupHarness.js';

const fixtures = [];
afterEach(() => { while (fixtures.length) fixtures.pop().cleanup(); });
const fx = () => { const f = makeFixture(); fixtures.push(f); return f; };

describe('V5-03 task changes within scope, unrelated user work preserved', () => {
  // V5-03 #19
  it('landing writes only the assigned target and leaves an unrelated untracked user file in the destination byte-identical', () => {
    const f = fx();
    fs.writeFileSync(path.join(f.dst, 'user-notes.txt'), 'my notes\n');
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { res, out } = land(f, ['a.txt']);
    expect(res.status).toBe(0);
    expect(out.status).toBe('landed');
    expect(out.changedPaths).toEqual(['a.txt']);
    expect(fs.readFileSync(path.join(f.dst, 'a.txt'), 'utf8')).toBe('alpha\n');
    expect(fs.readFileSync(path.join(f.dst, 'user-notes.txt'), 'utf8')).toBe('my notes\n');
    expect(fs.readFileSync(path.join(f.dst, 'seed.txt'), 'utf8')).toBe('seed\n');
  });

  // V5-03 #19
  it('a change outside the assigned scope is refused and nothing at all lands, not even the in-scope file', () => {
    const f = fx();
    commitInSource(f, { 'a.txt': 'alpha\n', 'outside.txt': 'drift\n' });
    const { res, out } = land(f, ['a.txt']);
    expect(res.status).toBe(2);
    expect(out.status).toBe('refused');
    expect(fs.existsSync(path.join(f.dst, 'a.txt'))).toBe(false);
    expect(fs.existsSync(path.join(f.dst, 'outside.txt'))).toBe(false);
  });

  // V5-03 #19
  it('an uncommitted user edit to a tracked destination file blocks landing and the edit survives', () => {
    const f = fx();
    fs.writeFileSync(path.join(f.dst, 'seed.txt'), 'user edit in progress\n');
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { res, out } = land(f, ['a.txt']);
    expect(res.status).toBe(2);
    expect(out.status).toBe('refused');
    expect(fs.readFileSync(path.join(f.dst, 'seed.txt'), 'utf8')).toBe('user edit in progress\n');
    expect(fs.existsSync(path.join(f.dst, 'a.txt'))).toBe(false);
  });

  // V5-03 #19
  it('a user file that already occupies a target path is never overwritten', () => {
    const f = fx();
    fs.writeFileSync(path.join(f.dst, 'a.txt'), 'user wrote this first\n');
    commitInSource(f, { 'a.txt': 'alpha\n' });
    const { res, out } = land(f, ['a.txt']);
    expect(res.status).toBe(2);
    expect(out.status).toBe('refused');
    expect(fs.readFileSync(path.join(f.dst, 'a.txt'), 'utf8')).toBe('user wrote this first\n');
    expect(git(f.dst, 'status', '--porcelain')).toBe('?? a.txt');
  });
});
