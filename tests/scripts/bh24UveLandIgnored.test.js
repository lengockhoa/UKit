import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const land = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/ukit/index/land-worktree.mjs');
let base;
let env;

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env }).trim();

beforeEach(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uve-land-')));
  env = { ...process.env, HOME: base, USERPROFILE: base, GIT_CONFIG_NOSYSTEM: '1' };
});

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

describe('landing a force-added file that .gitignore matches', () => {
  it.each(['staged', 'committed'])('carries it when it is %s', (state) => {
    const main = path.join(base, 'main');
    const wt = path.join(base, 'wt');
    fs.mkdirSync(main);
    git(main, 'init', '-q');
    git(main, 'config', 'user.email', 'a@b.c');
    git(main, 'config', 'user.name', 'a');
    fs.writeFileSync(path.join(main, '.gitignore'), 'gen/\n');
    fs.writeFileSync(path.join(main, 'a.txt'), 'one\n');
    git(main, 'add', '-A');
    git(main, 'commit', '-qm', 'init');
    const head = git(main, 'rev-parse', 'HEAD');
    git(main, 'worktree', 'add', '-q', '--detach', wt);
    fs.writeFileSync(path.join(wt, 'a.txt'), 'two\n');
    fs.mkdirSync(path.join(wt, 'gen'));
    fs.writeFileSync(path.join(wt, 'gen/schema.sql'), 'create table t(id int);\n');
    git(wt, 'add', '-f', 'gen/schema.sql');
    if (state === 'committed') git(wt, 'commit', '-qam', 'work');
    const scope = path.join(base, 'scope.json');
    fs.writeFileSync(scope, JSON.stringify({
      schemaVersion: 1,
      taskId: 'TASK-001',
      baseCommit: head,
      sourceRoot: wt,
      destinationRoot: main,
      sourceHead: git(wt, 'rev-parse', 'HEAD'),
      destinationHead: head,
      targetPaths: ['a.txt', 'gen/schema.sql'],
    }));

    const result = spawnSync(process.execPath, [land, '--scope', scope, '--receipt', path.join(base, 'receipt.json')], { encoding: 'utf8', env, timeout: 30000 });

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).changedPaths).toEqual(['a.txt', 'gen/schema.sql']);
    expect(fs.existsSync(path.join(main, 'gen/schema.sql'))).toBe(true);
  });
});

describe('landing a staged path that can no longer be added', () => {
  it.each(['directory', 'symlinked parent'])('lands the rest when it became a %s', (shape) => {
    const main = path.join(base, 'main');
    const wt = path.join(base, 'wt');
    fs.mkdirSync(main);
    git(main, 'init', '-q');
    git(main, 'config', 'user.email', 'a@b.c');
    git(main, 'config', 'user.name', 'a');
    fs.writeFileSync(path.join(main, '.gitignore'), '*.secret\n');
    fs.writeFileSync(path.join(main, 'a.txt'), 'one\n');
    git(main, 'add', '-A');
    git(main, 'commit', '-qm', 'init');
    const head = git(main, 'rev-parse', 'HEAD');
    git(main, 'worktree', 'add', '-q', '--detach', wt);
    fs.writeFileSync(path.join(wt, 'a.txt'), 'two\n');
    if (shape === 'directory') {
      fs.writeFileSync(path.join(wt, 'x'), 'file\n');
      git(wt, 'add', 'x');
      fs.rmSync(path.join(wt, 'x'));
      fs.mkdirSync(path.join(wt, 'x'));
      fs.writeFileSync(path.join(wt, 'x/k.secret'), 'no\n');
    } else {
      fs.mkdirSync(path.join(wt, 'gen'));
      fs.writeFileSync(path.join(wt, 'gen/s.sql'), 'x\n');
      git(wt, 'add', 'gen/s.sql');
      fs.renameSync(path.join(wt, 'gen'), path.join(wt, 'real'));
      fs.symlinkSync('real', path.join(wt, 'gen'), 'junction');
    }
    const scope = path.join(base, 'scope.json');
    fs.writeFileSync(scope, JSON.stringify({
      schemaVersion: 1, taskId: 'TASK-001', baseCommit: head, sourceRoot: wt, destinationRoot: main,
      sourceHead: head, destinationHead: head, targetPaths: ['a.txt'],
    }));

    const result = spawnSync(process.execPath, [land, '--scope', scope, '--receipt', path.join(base, 'receipt.json')], { encoding: 'utf8', env, timeout: 30000 });

    // A new directory lands around; a new symlink is itself an untracked change outside the scope.
    expect(result.stderr).not.toMatch(/beyond a symbolic link|k\.secret/);
    expect(result.status).toBe(shape === 'directory' ? 0 : 2);
    expect(fs.existsSync(path.join(main, 'x/k.secret'))).toBe(false);
  });
});
