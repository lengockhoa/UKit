import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inferSessionWorktree, readWorktreeBinding, resolveEditTarget } from '../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// V5-15: a session running inside a linked worktree binds to its own worktree without an allocation.
describe('session-in-linked-worktree binding', () => {
  let repo; let root; const extra = [];
  const mission = () => {
    const d = path.join(root, '.ukit/storage/mission');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'active.json'), JSON.stringify({ v: 1, activeMissionId: `M-${Date.now().toString(36)}ab12`, sessions: {} }));
  };
  const addWt = (name) => {
    const dir = `${root}-${name}`;
    repo.git(['worktree', 'add', '-q', '-b', name, dir]);
    fs.writeFileSync(path.join(dir, 'a.js'), 'x');
    extra.push(dir);
    return fs.realpathSync(dir);
  };
  beforeEach(() => { repo = makeGitRepo('ukit-wts-'); root = repo.root; repo.commitFile('app.js', 'x\n', 'init'); });
  afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); });

  it('S1 binds to own worktree; sibling refused, own accepted', () => {
    mission();
    const A = addWt('a'); const B = addWt('b');
    expect(inferSessionWorktree(root, A)).toBe(A);
    expect(resolveEditTarget(root, path.join(A, 'a.js'), { allowedWorktree: A }).relative).toBe('a.js');
    expect(() => resolveEditTarget(root, path.join(B, 'a.js'), { allowedWorktree: A })).toThrow(/Path escapes project root/);
  });
  it('S2 main-checkout session stays unbound', () => {
    mission(); addWt('a');
    expect(inferSessionWorktree(root, root)).toBeNull();
  });
  it('S3 no mission stays unbound', () => {
    const A = addWt('a');
    expect(inferSessionWorktree(root, A)).toBeNull();
  });
  it('S4 foreign-repo worktree and non-git cwd stay unbound', () => {
    mission();
    const other = makeGitRepo('ukit-wts-o-');
    other.commitFile('o.js', 'x', 'i');
    const dir = `${other.root}-w`;
    other.git(['worktree', 'add', '-q', '-b', 'w', dir]);
    extra.push(dir);
    expect(inferSessionWorktree(root, dir)).toBeNull();
    expect(inferSessionWorktree(root, fs.realpathSync(os.tmpdir()))).toBeNull();
    other.cleanup();
  });
  it('S5 git error / missing cwd fails open', () => {
    mission();
    expect(inferSessionWorktree(root, path.join(root, 'nope'))).toBeNull();
    expect(readWorktreeBinding(root).worktree).toBeNull();
  });
});
