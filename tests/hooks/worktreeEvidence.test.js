import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readExecutionLedger, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// C100 P1: implementation done in a linked worktree (shell cwd = worktree, session root = main)
// must yield write-evidence without a dummy edit in main — and only for this session.
const SESSION = 'sess-wt-evidence';
describe('worktree-aware write evidence', () => {
  let repo; let root; let wt; let other;
  const rec = (sid, command, cwd, extra = {}) => recordExecutionReceipt({
    projectRoot: root,
    payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: sid, cwd, tool_input: { command }, tool_output: { output: 'ok', exitCode: 0, ...extra } },
    harness: 'claude-code',
  });
  const led = (sid = SESSION) => readExecutionLedger(root, { session_id: sid });
  const commit = (dir, file, msg = 'work') => {
    fs.writeFileSync(path.join(dir, file), `export const f = ${Math.random()};\n`);
    execFileSync('git', ['add', file], { cwd: dir });
    execFileSync('git', ['commit', '-q', '-m', msg], { cwd: dir });
  };
  beforeEach(() => {
    repo = makeGitRepo('ukit-wte-main-');
    root = repo.root;
    repo.commitFile('app.js', 'export const a = 1;\n', 'init');
    wt = `${root}-wt`;
    repo.git(['worktree', 'add', '-q', '-b', 'wt', wt]);
    other = makeGitRepo('ukit-wte-other-');
    other.commitFile('x.js', 'export const x = 1;\n', 'init');
  });
  afterEach(() => { fs.rmSync(wt, { recursive: true, force: true }); repo.cleanup(); other.cleanup(); });

  it('R1 shell cwd in worktree (no leading cd): a commit made there counts as write evidence', async () => {
    await rec(SESSION, 'git status --short', wt); // baseline
    commit(wt, 'a.js');
    await rec(SESSION, 'git add a.js && git commit -q -m work', wt);
    expect((await led()).writeSucceeded).toBe(true);
  });

  it('R2 first Bash receipt in the worktree is the commit itself (no prior baseline) still counts', async () => {
    await rec(SESSION, 'git status --short', root); // session started; ledger exists
    commit(wt, 'b.js');
    await rec(SESSION, 'git add b.js && git commit -q -m work', wt);
    expect((await led()).writeSucceeded).toBe(true);
  });

  it('R3 a commit that predates the session is NOT evidence', async () => {
    commit(wt, 'old.js', 'historical');
    await new Promise((r) => setTimeout(r, 1100));
    await rec(SESSION, 'git status --short', root);
    await rec(SESSION, 'git log --oneline', wt);
    expect((await led()).writeSucceeded ?? false).toBe(false);
  });

  it('R4 a different session worktree commit does not credit this session', async () => {
    await rec('sess-other', 'git status --short', root);
    await rec(SESSION, 'git status --short', root);
    commit(wt, 'c.js');
    await rec('sess-other', 'git add c.js && git commit -q -m work', wt);
    expect((await led()).writeSucceeded ?? false).toBe(false);
  });

  it('R5 unrelated repository cwd is never evidence', async () => {
    await rec(SESSION, 'git status --short', root);
    commit(other.root, 'z.js');
    await rec(SESSION, 'git add z.js && git commit -q -m work', other.root);
    expect((await led()).writeSucceeded ?? false).toBe(false);
  });

  it('R6 read-only command in worktree after an external change is not evidence', async () => {
    await rec(SESSION, 'git status --short', wt);
    fs.writeFileSync(path.join(wt, 'app.js'), 'export const a = 9;\n');
    await rec(SESSION, 'git status --short', wt);
    expect((await led()).writeSucceeded ?? false).toBe(false);
  });
});
