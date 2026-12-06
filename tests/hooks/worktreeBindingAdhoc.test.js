import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { readBoundWorktree, readWorktreeBinding, resolveEditTarget } from '../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// V5-15 follow-up: ad-hoc (non-allocation) worktrees bind only on provable ownership.
describe('ad-hoc worktree binding', () => {
  let repo; let root; const extra = [];
  const mission = (ms) => {
    const d = path.join(root, '.ukit/storage/mission');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'active.json'), JSON.stringify({ v: 1, activeMissionId: `M-${ms.toString(36)}ab12`, sessions: {} }));
  };
  const addWt = (name) => {
    const dir = `${root}-${name}`;
    repo.git(['worktree', 'add', '-q', '-b', name, dir]);
    fs.writeFileSync(path.join(dir, 'a.js'), 'x');
    extra.push(dir);
    return dir;
  };
  const allocate = (A, phase) => {
    fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), `Phase: ${phase}\nCycle: 1\n`);
    const d = path.join(root, '.ukit/storage/runs/worktree-allocations');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, '1-TASK-1.json'), JSON.stringify({ relativePath: path.relative(root, A) }));
  };
  beforeEach(() => {
    repo = makeGitRepo('ukit-wta-');
    root = repo.root;
    repo.commitFile('app.js', 'export const a = 1;\n', 'init');
  });
  afterEach(() => {
    for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true });
    repo.cleanup();
  });

  it('A1 single worktree created during the mission binds', () => {
    mission(Date.now() - 5000);
    const A = addWt('a');
    const b = readWorktreeBinding(root);
    expect(b).toMatchObject({ worktree: fs.realpathSync(A), source: 'adhoc', reason: 'adhoc-created-during-mission' });
    expect(resolveEditTarget(root, path.join(A, 'a.js'), { allowedWorktree: b.worktree }).relative).toBe('a.js');
  });

  it('A2 worktree older than the mission stays unbound with a reason', () => {
    addWt('a');
    mission(Date.now() + 60000);
    expect(readWorktreeBinding(root)).toMatchObject({ worktree: null, reason: 'adhoc-none-created-during-mission' });
  });

  it('A3 two candidates are ambiguous: unbound', () => {
    mission(Date.now() - 5000);
    addWt('a'); addWt('b');
    expect(readWorktreeBinding(root)).toMatchObject({ worktree: null, reason: 'adhoc-ambiguous' });
  });

  it('A4 no mission evidence: unbound', () => {
    addWt('a');
    expect(readWorktreeBinding(root)).toMatchObject({ worktree: null, reason: 'adhoc-no-mission' });
    expect(readBoundWorktree(root)).toBeNull();
  });

  it('A5 a foreign repo path never binds nor resolves', () => {
    mission(Date.now() - 5000);
    const other = makeGitRepo('ukit-wta-foreign-');
    try {
      other.commitFile('f.js', 'x', 'init');
      expect(readWorktreeBinding(root).worktree).toBeNull();
      expect(() => resolveEditTarget(root, path.join(other.root, 'f.js'), { allowedWorktree: null })).toThrow(/escapes project root/);
    } finally { other.cleanup(); }
  });

  it('A6 allocation intent takes precedence over ad-hoc inference', () => {
    mission(Date.now() - 5000);
    const A = addWt('a'); addWt('b');
    allocate(A, 'implement');
    expect(readWorktreeBinding(root)).toMatchObject({ worktree: fs.realpathSync(A), source: 'allocation' });
  });

  it('A7 finished handoff run with old intents does not fall back to ad-hoc binding', () => {
    mission(Date.now() - 5000);
    allocate(addWt('a'), 'done');
    expect(readWorktreeBinding(root)).toMatchObject({ worktree: null, reason: 'run-not-live' });
  });

  it('A8 bound ad-hoc worktree rejects a sibling created later', () => {
    mission(Date.now() - 5000);
    const A = addWt('a');
    const bound = readBoundWorktree(root);
    const B = addWt('b');
    // two candidates now: unbound rather than guessed
    expect(readBoundWorktree(root)).toBeNull();
    expect(() => resolveEditTarget(root, path.join(B, 'a.js'), { allowedWorktree: bound })).toThrow(/escapes project root/);
    expect(bound).toBe(fs.realpathSync(A));
  });
});
