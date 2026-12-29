import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LAND = path.resolve('template_project/.claude/ukit/index/land-worktree.mjs');
const made = [];
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', dir, ...args], { encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
};
const swap = (file, from, to) => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(from, to));

describe('landing that fails its final check', () => {
  it('leaves the destination as it was when the destination already changed another line of the file', () => {
    const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit land-')));
    made.push(top);
    const dst = path.join(top, 'main');
    const src = path.join(top, 'wt task');
    fs.mkdirSync(dst);
    git(dst, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(dst, 'l.txt'), `${Array.from({ length: 60 }, (_, i) => `l${i}`).join('\n')}\n`);
    git(dst, 'add', '-A');
    git(dst, 'commit', '-qm', 'init');
    const base = git(dst, 'rev-parse', 'HEAD');
    git(dst, 'worktree', 'add', '-q', '-b', 'handoff/task-001', src);
    swap(path.join(src, 'l.txt'), 'l50\n', 'L50\n');
    swap(path.join(dst, 'l.txt'), 'l5\n', 'L5\n');
    git(dst, 'commit', '-qam', 'other work');
    const before = fs.readFileSync(path.join(dst, 'l.txt'), 'utf8');

    const scope = path.join(top, 'scope.json');
    const receipt = path.join(top, 'receipt.json');
    fs.writeFileSync(scope, JSON.stringify({
      schemaVersion: 1, taskId: 'TASK-001', baseCommit: base, sourceRoot: src, destinationRoot: dst,
      sourceHead: base, destinationHead: git(dst, 'rev-parse', 'HEAD'), targetPaths: ['l.txt'],
    }));
    const r = spawnSync(process.execPath, [LAND, '--scope', scope, '--receipt', receipt], { cwd: dst, encoding: 'utf8' });

    expect(r.status).toBe(1);
    expect(JSON.parse(r.stdout).reason).toBe('verify-failed');
    expect(fs.readFileSync(path.join(dst, 'l.txt'), 'utf8')).toBe(before);
    expect(git(dst, 'status', '--porcelain')).toBe('');
    expect(fs.existsSync(receipt)).toBe(false);
  });
});
