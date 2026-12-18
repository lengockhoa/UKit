import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { readWorktreeBinding, readBoundWorktree, resolveEditTarget } from '../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// V5-15 A25: an ad-hoc worktree created from a main-checkout session binds only on provable provenance
// (git lists it, HEAD descends from the session base, creation claim by that session).
describe('A25 ad-hoc worktree binding', () => {
  let repo; let root; const extra = [];
  const prompt = (sid) => runHook({ projectRoot: root, payload: { hook_event_name: 'UserPromptSubmit', prompt: 'please implement the feature in app.js', session_id: sid, cwd: root } });
  const add = (name) => { const d = `${root}-${name}`; repo.git(['worktree', 'add', '-q', '-b', name, d]); extra.push(d); fs.writeFileSync(path.join(d, 'a.js'), 'x'); return fs.realpathSync(d); };
  const hookAdd = (sid, d) => runHook({ projectRoot: root, payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: sid, cwd: root, tool_input: { command: `git worktree add -b x ${d}` } } });
  const cli = async (sid, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: root, argv: ['--session', sid, ...args], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };
  beforeEach(() => { repo = makeGitRepo('ukit-a25-'); root = repo.root; repo.commitFile('app.js', 'export const a = 1;\n', 'init'); });
  afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); });

  it('hook path: claimed worktree from the main-checkout session binds and is editable', async () => {
    await prompt('s1');
    const A = add('a');
    await hookAdd('s1', A);
    const b = readWorktreeBinding(root, root, 's1');
    expect(b).toMatchObject({ worktree: A, source: 'claim', reason: 'claimed-by-session' });
    expect(resolveEditTarget(root, path.join(A, 'a.js'), { allowedWorktree: readBoundWorktree(root, root, 's1') }).relative).toBe('a.js');
  });

  it('hook path: two worktrees created before the claim do not bind; only the claimed one does', async () => {
    await prompt('s1');
    const A = add('a'); add('b');
    await hookAdd('s1', A);
    expect(readBoundWorktree(root, root, 's1')).toBe(A);
  });

  it('hook path: unclaimed worktree stays unbound with an explicit reason', async () => {
    await prompt('s1');
    add('a'); add('b');
    expect(readWorktreeBinding(root, root, 's1')).toMatchObject({ worktree: null, reason: 'adhoc-ambiguous' });
    const out = await cli('s1', 'worktree', 'status');
    expect(out.out).toContain('unbound (unclaimed)');
  });

  it('hook path: claim without a recorded session base is refused (no silent adoption)', async () => {
    const A = add('a');
    await hookAdd('s9', A);
    expect(readWorktreeBinding(root, root, 's9').worktree).not.toBe(A);
    const out = await cli('s9', 'worktree', 'claim', A);
    expect(out.code).toBe(1);
    expect(out.out).toContain('no-session-base');
  });

  it('hook path: path git does not list is never claimed', async () => {
    await prompt('s1');
    fs.mkdirSync(`${root}-fake`); extra.push(`${root}-fake`);
    await hookAdd('s1', `${root}-fake`);
    expect((await cli('s1', 'worktree', 'status')).out).not.toContain('bound (claimed');
    expect(readBoundWorktree(root, root, 's1')).toBeNull();
  });

  it('hook path: foreign session cannot bind or steal a claimed worktree', async () => {
    await prompt('s1'); await prompt('s2');
    const A = add('a');
    await hookAdd('s1', A);
    await hookAdd('s2', A);
    expect(readBoundWorktree(root, root, 's2')).not.toBe(A);
    expect((await cli('s2', 'worktree', 'status')).out).toContain('unbound (foreign-session)');
    expect(readBoundWorktree(root, root, 's1')).toBe(A);
  });

  it('hook path: removed worktree no longer binds and is reported', async () => {
    await prompt('s1');
    const A = add('a');
    await hookAdd('s1', A);
    repo.git(['worktree', 'remove', '--force', A]);
    expect(readBoundWorktree(root, root, 's1')).toBeNull();
    expect((await cli('s1', 'worktree', 'status')).out).toContain('unbound (worktree-removed)');
  });

  it('hook path: worktree whose HEAD does not descend from the session base stays unbound', async () => {
    await prompt('s1');
    const A = add('a');
    await hookAdd('s1', A);
    // rewrite the worktree onto an unrelated root commit
    execOrphan(A);
    expect(readBoundWorktree(root, root, 's1')).toBeNull();
    expect((await cli('s1', 'worktree', 'status')).out).toContain('not-descended-from-base');
  });

  it('Codex CLI path: capture then worktree claim binds; status reports bound', async () => {
    const A = add('a');
    process.chdir(root);
    await cli('c1', 'capture', 'please implement the feature in app.js');
    const claim = await cli('c1', 'worktree', 'claim', A);
    expect(claim.code).toBe(0);
    expect(readWorktreeBinding(root, root, 'c1')).toMatchObject({ worktree: A, source: 'claim' });
    expect((await cli('c1', 'worktree', 'status')).out).toContain('bound (claimed-by-session)');
  });

  it('Codex CLI path: foreign session claim is refused, unprovable stays unbound', async () => {
    process.chdir(root);
    await cli('c1', 'capture', 'please implement the feature in app.js');
    await cli('c2', 'capture', 'please implement the other feature in app.js');
    const A = add('a');
    expect((await cli('c1', 'worktree', 'claim', A)).code).toBe(0);
    const stolen = await cli('c2', 'worktree', 'claim', A);
    expect(stolen.code).toBe(1);
    expect(stolen.out).toContain('foreign-session');
    expect(readBoundWorktree(root, root, 'c2')).toBeNull();
  });

  it('Codex CLI path: removed worktree is reported unbound', async () => {
    process.chdir(root);
    await cli('c1', 'capture', 'please implement the feature in app.js');
    const A = add('a');
    await cli('c1', 'worktree', 'claim', A);
    repo.git(['worktree', 'remove', '--force', A]);
    expect((await cli('c1', 'worktree', 'status')).out).toContain('unbound (worktree-removed)');
  });

  function execOrphan(dir) {

    const { execFileSync } = require_cp();
    execFileSync('git', ['checkout', '-q', '--orphan', 'orph'], { cwd: dir });
    execFileSync('git', ['-c', 'user.email=t@e.x', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'orphan'], { cwd: dir });
  }
});
import * as cp from 'node:child_process';
function require_cp() { return cp; }
