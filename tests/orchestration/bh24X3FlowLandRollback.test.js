import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LAND = path.resolve('template_project/.claude/ukit/index/land-worktree.mjs');
const made = [];
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', '-C', dir, ...args], { encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
};
const swap = (file, from, to) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(from, to));

/** One task worktree: `files` is the base, `task(src)` the task's edit, `owner(dst)` a commit made meanwhile. */
function setup({ files, targets, task, owner }) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit land-')));
  made.push(top);
  const dst = path.join(top, 'main');
  const src = path.join(top, 'wt task');
  fs.mkdirSync(dst);
  git(dst, 'init', '-q', '-b', 'main');
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dst, name), text);
  git(dst, 'add', '-A');
  git(dst, 'commit', '-qm', 'init');
  const base = git(dst, 'rev-parse', 'HEAD');
  git(dst, 'worktree', 'add', '-q', '-b', 'handoff/task-001', src);
  task(src);
  if (owner) { owner(dst); git(dst, 'commit', '-qam', 'other work'); }
  const scope = path.join(top, 'scope.json');
  const receipt = path.join(top, 'receipt.json');
  fs.writeFileSync(scope, JSON.stringify({
    schemaVersion: 1, taskId: 'TASK-001', baseCommit: base, sourceRoot: src, destinationRoot: dst,
    sourceHead: base, destinationHead: git(dst, 'rev-parse', 'HEAD'), targetPaths: targets,
  }));
  const land = (env = {}) => spawnSync(process.execPath, [LAND, '--scope', scope, '--receipt', receipt], { cwd: dst, encoding: 'utf8', env: { ...process.env, ...env } });
  return { top, dst, receipt, land };
}
const lines = `${Array.from({ length: 60 }, (_, i) => `l${i}`).join('\n')}\n`;

describe('landing that cannot give the source result', () => {
  it('refuses with the destination untouched when the destination already changed another line of the file', () => {
    const t = setup({ files: { 'l.txt': lines }, targets: ['l.txt'],
      task: (src) => swap(path.join(src, 'l.txt'), 'l50\n', 'L50\n'), owner: (dst) => swap(path.join(dst, 'l.txt'), 'l5\n', 'L5\n') });
    const before = fs.readFileSync(path.join(t.dst, 'l.txt'), 'utf8');
    const r = t.land();
    expect(r.status).toBe(2);
    expect(JSON.parse(r.stdout).reason).toBe('apply-conflict');
    expect(fs.readFileSync(path.join(t.dst, 'l.txt'), 'utf8')).toBe(before);
    expect(git(t.dst, 'status', '--porcelain')).toBe('');
    expect(fs.existsSync(t.receipt)).toBe(false);
  });

  it('keeps a committed change in one of two repeated blocks', () => {
    const block = (v) => `start\na\nb\nc\nvalue=${v}\nd\ne\nf\nend\n`;
    const t = setup({ files: { 'b.txt': block('x') + block('x') }, targets: ['b.txt'],
      task: (src) => fs.writeFileSync(path.join(src, 'b.txt'), block('y') + block('x')),
      owner: (dst) => fs.writeFileSync(path.join(dst, 'b.txt'), block('y') + block('x')) });
    const r = t.land();
    expect(r.status).not.toBe(0);
    expect(fs.readFileSync(path.join(t.dst, 'b.txt'), 'utf8')).toBe(block('y') + block('x'));
  });
});

describe('landing that fails after the files were written', () => {
  it('restores the files when an untracked repository without commits stops the final check', () => {
    const t = setup({ files: { 'l.txt': lines }, targets: ['l.txt'], task: (src) => swap(path.join(src, 'l.txt'), 'l5\n', 'L5\n') });
    fs.mkdirSync(path.join(t.dst, 'nest'));
    git(path.join(t.dst, 'nest'), 'init', '-q');
    const r = t.land();
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).reason).toBe('verify-failed');
    expect(fs.readFileSync(path.join(t.dst, 'l.txt'), 'utf8')).toBe(lines);
  });

  it.skipIf(process.platform === 'win32')('names the files left behind when git cannot take the change back', () => {
    const t = setup({ files: { 'l.txt': lines }, targets: ['l.txt', 'n.txt'],
      task: (src) => { swap(path.join(src, 'l.txt'), 'l5\n', 'L5\n'); fs.writeFileSync(path.join(src, 'n.txt'), 'new\n'); } });
    // a git that removes the landed new file right after the real apply, as an owner could
    const bin = path.join(t.top, 'bin');
    fs.mkdirSync(bin);
    const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh
"${real}" "$@"; rc=$?
case " $* " in *" --check "*|*" --cached "*|*" --reverse "*) ;; *" apply "*) rm -f "${t.dst}/n.txt";; esac
exit $rc
`, { mode: 0o755 });
    const r = t.land({ PATH: `${bin}${path.delimiter}${process.env.PATH}` });
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/could not be restored[^\n]*l\.txt/);
  });
});
