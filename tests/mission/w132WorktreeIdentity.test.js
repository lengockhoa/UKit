// @test-size medium
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordSessionBase, claimWorktree, worktreeSnapshot } from '../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

let repo; let root; const extra = [];
const add = (name) => { const d = `${root}-${name}`; repo.git(['worktree', 'add', '-q', '-b', name, d]); extra.push(d); return d; };
beforeEach(() => { repo = makeGitRepo('ukit-w132wt-'); root = repo.root; repo.commitFile('app.js', 'export const a = 1;\n', 'init'); });
afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); });

describe('w132 worktree identity snapshot', () => {
  // V5-13 #22
  it('reports worktree path, branch, candidate head and authorized (bound) state for the claiming session', () => {
    const base = recordSessionBase(root, 's1');
    const d = add('feat-x');
    claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: d });
    const [snap] = worktreeSnapshot({ projectRoot: root, sessionKey: 's1' });
    expect(snap.path).toBe(fs.realpathSync(d));
    expect(snap.branch).toBe('feat-x');
    expect(snap.head).toBe(base);
    expect(snap.bound).toBe(true);
    expect(snap.reason).toBe('claimed-by-session');
  });
  // V5-13 #22
  it('candidate head moves with a commit while branch stays, and a foreign session sees no authorized state', () => {
    recordSessionBase(root, 's1');
    const d = add('feat-y');
    claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: d });
    const before = worktreeSnapshot({ projectRoot: root, sessionKey: 's1' })[0].head;
    repo.git(['-C', d, 'commit', '-q', '--allow-empty', '-m', 'c']);
    const after = worktreeSnapshot({ projectRoot: root, sessionKey: 's1' })[0];
    expect(after.head).not.toBe(before);
    expect(after.branch).toBe('feat-y');
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's2' })).toEqual([]);
  });
  // V5-13 #22
  it('a detached head has no branch name rather than a guessed one', () => {
    recordSessionBase(root, 's1');
    const d = add('feat-z');
    claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: d });
    repo.git(['-C', d, 'checkout', '-q', '--detach']);
    const snap = worktreeSnapshot({ projectRoot: root, sessionKey: 's1' })[0];
    expect(snap.branch).toBeNull();
    expect(snap.head).toMatch(/^[0-9a-f]{40}$/);
  });
});
