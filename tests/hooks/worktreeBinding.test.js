import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readExecutionLedger, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { readBoundWorktree, resolveEditTarget } from '../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// V5-15: a task bound to one linked worktree (allocation intent) must not write into, nor be
// credited by evidence from, a sibling worktree of the same repo.
describe('worktree binding', () => {
  let repo; let root; let A; let B;
  const run = (phase, cycle = 1) => {
    fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), `Phase: ${phase}\nCycle: ${cycle}\n`);
  };
  const bind = (dir) => {
    run('implement');
    const d = path.join(root, '.ukit/storage/runs/worktree-allocations');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, '1-TASK-1.json'), JSON.stringify({ relativePath: path.relative(root, dir) }));
  };
  const rec = (sid, command, cwd) => recordExecutionReceipt({
    projectRoot: root,
    payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: sid, cwd, tool_input: { command }, tool_output: { output: 'ok', exitCode: 0 } },
    harness: 'claude-code',
  });
  const commit = async (dir, sid) => {
    fs.writeFileSync(path.join(dir, 'n.js'), `export const f = ${Math.random()};\n`);
    execFileSync('git', ['add', 'n.js'], { cwd: dir });
    execFileSync('git', ['commit', '-q', '-m', 'work'], { cwd: dir });
    await rec(sid, 'git commit -q -m work', dir);
  };
  beforeEach(() => {
    repo = makeGitRepo('ukit-wtb-');
    root = repo.root;
    repo.commitFile('app.js', 'export const a = 1;\n', 'init');
    A = `${root}-A`; B = `${root}-B`;
    repo.git(['worktree', 'add', '-q', '-b', 'a', A]);
    repo.git(['worktree', 'add', '-q', '-b', 'b', B]);
    fs.writeFileSync(path.join(A, 'a.js'), 'x');
    fs.writeFileSync(path.join(B, 'a.js'), 'x');
  });
  afterEach(() => {
    fs.rmSync(A, { recursive: true, force: true });
    fs.rmSync(B, { recursive: true, force: true });
    repo.cleanup();
  });

  it('W1 bound to A: A/a.js accepted, B/a.js rejected', () => {
    bind(A);
    const allowedWorktree = readBoundWorktree(root);
    expect(allowedWorktree).toBe(fs.realpathSync(A));
    expect(resolveEditTarget(root, path.join(A, 'a.js'), { allowedWorktree }).relative).toBe('a.js');
    expect(() => resolveEditTarget(root, path.join(B, 'a.js'), { allowedWorktree })).toThrow(/escapes project root/);
  });

  it('W2 bound to A: a commit in B does not credit', async () => {
    bind(A);
    await rec('s-b', 'git status --short', root);
    await commit(B, 's-b');
    expect((await readExecutionLedger(root, { session_id: 's-b' })).writeSucceeded ?? false).toBe(false);
  });

  it('W2 bound to A: a commit in A credits', async () => {
    bind(A);
    await rec('s-a', 'git status --short', root);
    await commit(A, 's-a');
    expect((await readExecutionLedger(root, { session_id: 's-a' })).writeSucceeded).toBe(true);
  });

  it('W4 a finished run or an older cycle no longer binds (intents are kept forever)', () => {
    bind(A);
    run('done');
    expect(readBoundWorktree(root)).toBeNull();
    run('implement', 2);
    expect(readBoundWorktree(root)).toBeNull();
    run('implement', 1);
    expect(readBoundWorktree(root)).toBe(fs.realpathSync(A));
  });

  it('W3 unbound: legacy behaviour (both siblings accepted, both credit)', async () => {
    expect(readBoundWorktree(root)).toBeNull();
    expect(resolveEditTarget(root, path.join(B, 'a.js')).relative).toBe('a.js');
    expect(resolveEditTarget(root, path.join(A, 'a.js')).relative).toBe('a.js');
    await rec('s-u', 'git status --short', root);
    await commit(B, 's-u');
    expect((await readExecutionLedger(root, { session_id: 's-u' })).writeSucceeded).toBe(true);
  });
});
