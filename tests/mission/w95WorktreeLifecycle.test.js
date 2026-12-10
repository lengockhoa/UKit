// @test-size medium
// Wave 9 (N=5): a session's worktrees report their actual directory, base (input revision), HEAD, diff and uncommitted
// content from git; managed cleanup removes only provable, clean, task-owned worktrees and never touches anything else.
// Library path + Codex CLI path (`ukit mission worktree status --json | cleanup`). Real git repos in temp dirs.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { runMission } from '../../src/cli/commands/mission.js';
import { recordSessionBase, claimWorktree, worktreeSnapshot, cleanupWorktrees } from '../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

let repo; let root; const extra = [];
const add = (name) => { const d = `${root}-${name}`; repo.git(['worktree', 'add', '-q', '-b', name, d]); extra.push(d); return fs.realpathSync(d); };
const commitIn = (d, file, txt) => { fs.writeFileSync(path.join(d, file), txt); repo.git(['-C', d, 'add', file]); repo.git(['-C', d, 'commit', '-q', '-m', `edit ${file}`]); return repo.git(['-C', d, 'rev-parse', 'HEAD']); };
const own = (sid, d) => { recordSessionBase(root, sid); return claimWorktree({ projectRoot: root, sessionKey: sid, worktree: d }); };
const listed = () => repo.git(['worktree', 'list', '--porcelain']);
const cli = async (sid, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: root, argv: ['--session', sid, ...args], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };
beforeEach(() => { repo = makeGitRepo('ukit-w95wt-'); root = repo.root; repo.commitFile('app.js', 'export const a = 1;\n', 'init'); });
afterEach(() => { for (const d of extra.splice(0)) fs.rmSync(d, { recursive: true, force: true }); repo.cleanup(); });

describe('actual worktree state: directory, input revision and diff', () => {
  // V5-04 #122
  // V5-04 #323
  it('the snapshot names the base revision, the current HEAD, the files changed since the base and uncommitted content', () => {
    const base = repo.git(['rev-parse', 'HEAD']);
    const A = add('wa');
    expect(own('s1', A).claimed).toBe(true);
    const head = commitIn(A, 'app.js', 'export const a = 2;\n');
    fs.writeFileSync(path.join(A, 'notes.txt'), 'draft');
    const [s] = worktreeSnapshot({ projectRoot: root, sessionKey: 's1' });
    expect(s).toMatchObject({ path: A, bound: true, base, head, changed: ['app.js'], dirty: ['notes.txt'] });
    expect(s.head).not.toBe(base);
  });

  // V5-04 #323
  // V5-04 #126
  it('the snapshot is read from git on every call: a later commit moves HEAD and widens the diff', () => {
    const A = add('wb');
    own('s1', A);
    const h1 = commitIn(A, 'app.js', 'export const a = 3;\n');
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's1' })[0]).toMatchObject({ head: h1, changed: ['app.js'] });
    const h2 = commitIn(A, 'lib.js', 'export const b = 1;\n');
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's1' })[0]).toMatchObject({ head: h2, changed: ['app.js', 'lib.js'], dirty: [] });
  });

  // V5-04 #123
  it('each session sees only the worktrees it owns, each bound to its own directory', () => {
    const A = add('wc'); const B = add('wd');
    own('s1', A); own('s2', B);
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's1' }).map((x) => x.path)).toEqual([A]);
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's2' }).map((x) => x.path)).toEqual([B]);
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's3' })).toEqual([]);
  });

  // V5-04 #323
  it('Codex CLI: worktree status --json prints the same directory, base, HEAD and diff', async () => {
    const A = add('we');
    process.chdir(root);
    await cli('c1', 'capture', 'please implement the feature in app.js');
    expect((await cli('c1', 'worktree', 'claim', A)).code).toBe(0);
    const head = commitIn(A, 'app.js', 'export const a = 4;\n');
    const j = JSON.parse((await cli('c1', 'worktree', 'status', '--json')).out);
    expect(j).toEqual([expect.objectContaining({ path: A, bound: true, head, changed: ['app.js'], dirty: [] })]);
  });
});

describe('managed cleanup removes only task-owned worktrees whose outputs are preserved', () => {
  // V5-04 #327
  it('an ignored user file prevents cleanup from deleting the worktree', () => {
    const A = add('ignored');
    own('s1', A);
    fs.writeFileSync(path.join(A, '.gitignore'), 'private.txt\n');
    repo.git(['-C', A, 'add', '.gitignore']);
    repo.git(['-C', A, 'commit', '-q', '-m', 'ignore private file']);
    fs.writeFileSync(path.join(A, 'private.txt'), 'keep');
    const r = cleanupWorktrees({ projectRoot: root, sessionKey: 's1' });
    expect(r.removed).toEqual([]);
    expect(fs.readFileSync(path.join(A, 'private.txt'), 'utf8')).toBe('keep');
  });

  // V5-04 #127
  it('a detached worktree with an unreferenced commit is kept to preserve its output', () => {
    const A = add('detached');
    own('s1', A);
    repo.git(['-C', A, 'checkout', '-q', '--detach']);
    const head = commitIn(A, 'app.js', 'detached output');
    const r = cleanupWorktrees({ projectRoot: root, sessionKey: 's1' });
    expect(r.removed).toEqual([]);
    expect(r.kept).toEqual([{ path: A, reason: 'detached-head' }]);
    expect(repo.git(['-C', A, 'rev-parse', 'HEAD'])).toBe(head);
  });

  // V5-04 #127
  it('a clean owned worktree is removed, its commits stay on the branch and its claim is dropped', () => {
    const A = add('wf');
    own('s1', A);
    const head = commitIn(A, 'app.js', 'export const a = 5;\n');
    const r = cleanupWorktrees({ projectRoot: root, sessionKey: 's1' });
    expect(r).toEqual({ removed: [{ path: A, head }], kept: [] });
    expect(fs.existsSync(A)).toBe(false);
    expect(listed()).not.toContain(A);
    expect(repo.git(['rev-parse', 'wf'])).toBe(head);
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's1' })).toEqual([]);
  });

  // V5-04 #127
  // V5-04 #327
  it('an owned worktree with uncommitted output is kept and the unpreserved files are named', () => {
    const A = add('wg');
    own('s1', A);
    fs.writeFileSync(path.join(A, 'app.js'), 'export const a = 6;\n');
    fs.writeFileSync(path.join(A, 'new.js'), 'x');
    const r = cleanupWorktrees({ projectRoot: root, sessionKey: 's1' });
    expect(r.removed).toEqual([]);
    expect(r.kept).toEqual([{ path: A, reason: 'uncommitted-changes', dirty: ['app.js', 'new.js'] }]);
    expect(fs.readFileSync(path.join(A, 'new.js'), 'utf8')).toBe('x');
  });

  // V5-04 #327
  it('worktrees of another session, unclaimed worktrees and user files in the main checkout are never touched', () => {
    const mine = add('wh'); const theirs = add('wi'); const unclaimed = add('wj');
    own('s1', mine); own('s2', theirs);
    fs.writeFileSync(path.join(root, 'user-draft.txt'), 'keep me');
    const r = cleanupWorktrees({ projectRoot: root, sessionKey: 's1' });
    expect(r.removed.map((x) => x.path)).toEqual([mine]);
    for (const d of [theirs, unclaimed]) { expect(fs.existsSync(d)).toBe(true); expect(listed()).toContain(d); }
    expect(fs.readFileSync(path.join(root, 'user-draft.txt'), 'utf8')).toBe('keep me');
    expect(worktreeSnapshot({ projectRoot: root, sessionKey: 's2' })[0]).toMatchObject({ path: theirs, bound: true });
  });

  // V5-04 #327
  it('a claimed worktree whose history no longer descends from the session base is reported and kept', () => {
    const A = add('wk');
    own('s1', A);
    repo.git(['-C', A, 'checkout', '-q', '--orphan', 'orph']);
    repo.git(['-C', A, 'commit', '-q', '--allow-empty', '-m', 'unrelated']);
    const r = cleanupWorktrees({ projectRoot: root, sessionKey: 's1' });
    expect(r).toEqual({ removed: [], kept: [{ path: A, reason: 'not-descended-from-base' }] });
    expect(fs.existsSync(A)).toBe(true);
  });

  // V5-04 #327
  it('Codex CLI: cleanup --dry-run reports without removing; cleanup then removes only the clean owned one', async () => {
    const clean = add('wl'); const dirty = add('wm');
    process.chdir(root);
    await cli('c1', 'capture', 'please implement the feature in app.js');
    await cli('c1', 'worktree', 'claim', clean); await cli('c1', 'worktree', 'claim', dirty);
    fs.writeFileSync(path.join(dirty, 'wip.js'), 'x');
    const dry = await cli('c1', 'worktree', 'cleanup', '--dry-run');
    expect(dry.out).toContain(`worktree ${path.basename(clean)} would be removed`);
    expect(dry.out).toContain(`worktree ${path.basename(dirty)} kept (uncommitted-changes: wip.js)`);
    expect(fs.existsSync(clean)).toBe(true);
    const real = await cli('c1', 'worktree', 'cleanup');
    expect(real.out).toMatch(new RegExp(`worktree ${path.basename(clean)} removed \\(HEAD [0-9a-f]{8} kept on its branch\\)`));
    expect(real.out).not.toContain(`worktree ${path.basename(dirty)} removed`);
    expect(fs.existsSync(clean)).toBe(false);
    expect(fs.existsSync(path.join(dirty, 'wip.js'))).toBe(true);
  });
});
