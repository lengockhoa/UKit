// V5-08 wave 6: worktree identity bound to the real path and to the authorized base snapshot.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordSessionBase, claimWorktree, verifyWorktreeBinding, bindSessionWorktree } from '../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

let repo; let root; const extra = [];
const add = (name) => { const d = `${root}-${name}`; repo.git(['worktree', 'add', '-q', '-b', name, d]); extra.push(d); return d; };
const claims = () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/mission/worktrees.json'), 'utf8'));
beforeEach(() => { repo = makeGitRepo('ukit-w63wt-'); root = repo.root; repo.commitFile('app.js', 'export const a = 1;\n', 'init'); });
afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); });

describe('worktree identity is bound to a real path and the authorized snapshot', () => {
  // V5-08 #183
  it('the claim is stored under the real path even when claimed through a symlink and carries the session base commit', () => {
    const base = recordSessionBase(root, 's1');
    const d = add('a');
    const link = `${d}-link`;
    fs.symlinkSync(d, link); extra.push(link);
    const r = claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: link });
    expect(r).toMatchObject({ claimed: true, worktree: fs.realpathSync(d), base });
    expect(Object.keys(claims().claims)).toEqual([fs.realpathSync(d)]);
    expect(claims().claims[fs.realpathSync(d)].base).toBe(base);
    expect(verifyWorktreeBinding({ projectRoot: root, sessionKey: 's1', worktree: link })).toMatchObject({ worktree: fs.realpathSync(d), reason: 'claimed-by-session' });
  });

  // V5-08 #183
  it('main moving ahead after the claim does not rebind: the authorized snapshot stays the base recorded for the session', () => {
    const base = recordSessionBase(root, 's1');
    const d = add('a');
    claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: d });
    repo.commitFile('later.js', 'x\n', 'later');
    expect(recordSessionBase(root, 's1')).toBe(base);
    expect(claims().claims[fs.realpathSync(d)].base).toBe(base);
    expect(bindSessionWorktree({ projectRoot: root, sessionKey: 's1' }).reason).toBe('claimed-by-session');
  });

  // V5-08 #183
  it('a worktree whose history was replaced by an unrelated root commit is no longer bound to the authorized snapshot', () => {
    recordSessionBase(root, 's1');
    const d = add('a');
    claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: d });
    repo.git(['-C', d, 'checkout', '-q', '--orphan', 'unrelated']);
    repo.git(['-C', d, 'commit', '-q', '--allow-empty', '-m', 'rewritten']);
    expect(verifyWorktreeBinding({ projectRoot: root, sessionKey: 's1', worktree: d })).toMatchObject({ worktree: null, reason: 'not-descended-from-base' });
  });

  // V5-08 #196
  it('two projects keep separate claim stores so a worktree claimed in one is unclaimed in the other', () => {
    const other = makeGitRepo('ukit-w63wt-other-');
    try {
      other.commitFile('b.js', 'x\n', 'init');
      recordSessionBase(root, 's1'); recordSessionBase(other.root, 's1');
      const d = add('a');
      claimWorktree({ projectRoot: root, sessionKey: 's1', worktree: d });
      expect(verifyWorktreeBinding({ projectRoot: other.root, sessionKey: 's1', worktree: d })).toMatchObject({ worktree: null, reason: 'unclaimed' });
      expect(claimWorktree({ projectRoot: other.root, sessionKey: 's1', worktree: d })).toMatchObject({ claimed: false, reason: 'not-listed-by-git' });
    } finally { other.cleanup(); }
  });
});
