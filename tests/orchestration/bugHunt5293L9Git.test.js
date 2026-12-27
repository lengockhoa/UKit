// Bug hunt 5.2.93 lane 9: the user's git settings and symlinked installs must not change what the worktree helpers do.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const INDEX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/ukit/index');
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function sandbox() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l9-')));
  dirs.push(dir);
  return dir;
}
const run = (cwd, cmd, args) => spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 30_000 });
const script = (cwd, name, ...args) => run(cwd, process.execPath, [path.join(INDEX, name), ...args]);
function git(cwd, ...args) {
  const r = run(cwd, 'git', args);
  expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
  return r.stdout.trim();
}
function linked(root) {
  const main = path.join(root, 'main');
  const wt = path.join(root, 'wt');
  fs.mkdirSync(path.join(main, 'sub'), { recursive: true });
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'config', 'user.email', 't@example.invalid');
  git(main, 'config', 'user.name', 't');
  git(main, 'config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(main, 'sub/a.txt'), 'one\ntwo\nthree\n');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'base');
  git(main, 'worktree', 'add', '-q', '-b', 'task', wt);
  return { main, wt };
}

describe('land-worktree ignores git settings that reshape a patch', () => {
  it.each([
    ['diff.noprefix', 'true'],
    ['diff.context', '0'],
    ['apply.whitespace', 'fix'],
    ['apply.whitespace', 'error'],
  ])('lands the exact bytes with %s=%s', (key, value) => {
    const root = sandbox();
    const { main, wt } = linked(root);
    git(main, 'config', key, value);
    fs.writeFileSync(path.join(wt, 'sub/a.txt'), 'one\ntwo  \nthree\n');
    const head = git(main, 'rev-parse', 'HEAD');
    const scope = path.join(root, 'scope.json');
    fs.writeFileSync(scope, JSON.stringify({ schemaVersion: 1, taskId: 'TASK-001', baseCommit: head, sourceRoot: wt, destinationRoot: main, sourceHead: head, destinationHead: head, targetPaths: ['sub/a.txt'] }));
    const r = script(main, 'land-worktree.mjs', '--scope', scope, '--receipt', path.join(root, 'receipt.json'));
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(fs.readFileSync(path.join(main, 'sub/a.txt'), 'utf8')).toBe('one\ntwo  \nthree\n');
  });
});

describe('worktree-sweep', () => {
  it('keeps a worktree with untracked work when status.showUntrackedFiles=no', () => {
    const root = sandbox();
    const { main, wt } = linked(root);
    git(main, 'config', 'status.showUntrackedFiles', 'no');
    fs.writeFileSync(path.join(wt, 'precious.txt'), 'never committed\n');
    const r = script(main, 'worktree-sweep.mjs', '--apply', '--root', main);
    expect(r.stdout).toContain('verdict=skip-dirty');
    expect(fs.existsSync(path.join(wt, 'precious.txt'))).toBe(true);
  });
});

describe('helpers reached through a link or written by a Windows editor', () => {
  it('handoff-doc-validator still fails a bad plan through a linked folder', () => {
    const root = sandbox();
    fs.writeFileSync(path.join(root, 'PLAN.md'), '# empty plan\n');
    fs.symlinkSync(INDEX, path.join(root, 'linked'), 'junction');
    const r = run(root, process.execPath, [path.join(root, 'linked', 'handoff-doc-validator.mjs'), 'PLAN.md']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('FAIL PLAN.md');
  });

  it('review-verdict reads a findings file that starts with a byte order mark', () => {
    const root = sandbox();
    fs.writeFileSync(path.join(root, 'v.json'), '﻿[]');
    const r = script(root, 'review-verdict.mjs', '--file', path.join(root, 'v.json'));
    expect(JSON.parse(r.stdout).verdict).toBe('APPROVED');
  });
});
