import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const IDX = path.resolve('template_project/.claude/ukit/index');
const RT = path.resolve('template_project/.claude/ukit/runtime');
const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r9wt-'))); tmps.push(d); return d; };
afterAll(() => { for (const d of tmps) fs.rmSync(d, { recursive: true, force: true }); });
const git = (cwd, ...a) => { const r = spawnSync('git', ['-C', cwd, ...a], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };
const node = (script, args, opts = {}) => spawnSync(process.execPath, [path.join(IDX, script), ...args], { encoding: 'utf8', timeout: 30000, ...opts });
function repo() {
  const d = mk(); const main = path.join(d, 'main'); fs.mkdirSync(main);
  git(main, 'init', '-q', '-b', 'main'); git(main, 'config', 'user.email', 'a@b.c'); git(main, 'config', 'user.name', 'n');
  fs.writeFileSync(path.join(main, 'a.txt'), 'a'); git(main, 'add', '-A'); git(main, 'commit', '-qm', 'i');
  return { d, main };
}

describe('worktree-sweep', () => {
  it('classifies a merged branch safe even when a tag shares its name', () => {
    const { d, main } = repo();
    git(main, 'worktree', 'add', '-q', path.join(d, 'w'), '-b', 'feat');
    git(main, 'tag', 'feat');
    const r = node('worktree-sweep.mjs', ['--root', main]);
    expect(r.stdout).toMatch(/branch=feat\s+verdict=safe/);
  });
});

describe('provision-worktree', () => {
  function setup(extra = () => {}) {
    const { d, main } = repo();
    fs.mkdirSync(path.join(main, 'node_modules'));
    fs.mkdirSync(path.join(main, '.claude', 'x'), { recursive: true });
    fs.mkdirSync(path.join(main, '.ukit/storage'), { recursive: true });
    fs.mkdirSync(path.join(main, '.cache/index'), { recursive: true });
    fs.writeFileSync(path.join(main, '.ukit/storage/config.json'), '{}');
    extra(main);
    return { d, main };
  }
  it('does not clobber a git-tracked non-ASCII .claude file', () => {
    const { d, main } = setup((m) => {
      fs.writeFileSync(path.join(m, '.claude/x/ünï.md'), 'committed');
      git(m, 'add', '-f', '.claude'); git(m, 'commit', '-qm', 'c');
      fs.writeFileSync(path.join(m, '.claude/x/ünï.md'), 'DRIFT');
    });
    const wt = path.join(d, 'wt'); git(main, 'worktree', 'add', '-q', wt, '-b', 'f');
    const r = node('provision-worktree.mjs', [wt, '--main-root', main]);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(wt, '.claude/x/ünï.md'), 'utf8')).toBe('committed');
  });
  it('keeps relative symlinks inside .claude relative', () => {
    const { d, main } = setup((m) => { fs.writeFileSync(path.join(m, '.claude/real'), 'x'); fs.symlinkSync('real', path.join(m, '.claude/link')); });
    const wt = path.join(d, 'wt'); fs.mkdirSync(wt);
    expect(node('provision-worktree.mjs', [wt, '--main-root', main]).status).toBe(0);
    expect(fs.readlinkSync(path.join(wt, '.claude/link'))).toBe('real');
  });
  it('treats reordered but identical dependency maps as equal', () => {
    const { d, main } = setup((m) => fs.writeFileSync(path.join(m, 'package.json'), '{"dependencies":{"a":"1","b":"1"}}'));
    const wt = path.join(d, 'wt'); fs.mkdirSync(wt);
    fs.writeFileSync(path.join(wt, 'package.json'), '{"dependencies":{"b":"1","a":"1"}}');
    const r = node('provision-worktree.mjs', [wt, '--main-root', main]);
    expect(r.status, r.stderr).toBe(0);
  });
});

describe('land-worktree', () => {
  it('refuses a receipt inside a target dir named with a ".." prefix', () => {
    const { d, main } = repo();
    const dst = path.join(d, 'dst'); git(main, 'worktree', 'add', '-q', dst, '-b', 'dst');
    const src = path.join(d, 'src'); git(main, 'worktree', 'add', '-q', src, '-b', 'src');
    const head = git(main, 'rev-parse', 'HEAD').trim();
    const scope = path.join(d, 'scope.json');
    fs.writeFileSync(scope, JSON.stringify({ schemaVersion: 1, taskId: 'TASK-001', baseCommit: head, sourceRoot: src, destinationRoot: dst, sourceHead: head, destinationHead: head, targetPaths: ['..r/out.txt'] }));
    const r = node('land-worktree.mjs', ['--scope', scope, '--receipt', path.join(dst, '..r', 'receipt.json')]);
    expect(r.stdout).toMatch(/receipt-in-target/);
  });
});
