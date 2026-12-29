import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { gitChangedFiles } from '../../template_project/.claude/ukit/index/uve.mjs';

let top;

afterEach(() => {
  delete process.env.GIT_DIR;
  fs.rmSync(top, { recursive: true, force: true });
});

describe('changed files of a project in a subfolder of its git repository', () => {
  it.each([['false', false], ['true', false], ['false', true]])('are named from the project with diff.relative=%s, GIT_DIR set %s', (relative, hook) => {
    top = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uve-sub-'));
    const git = (...args) => execFileSync('git', ['-C', top, ...args]);
    const pkg = path.join(top, 'pkg');
    fs.mkdirSync(path.join(pkg, 'src'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'src/a.js'), '1');
    fs.writeFileSync(path.join(top, 'o.js'), '1');
    git('init', '-q');
    git('config', 'user.email', 'a@b.c');
    git('config', 'user.name', 'a');
    git('config', 'diff.relative', relative);
    git('add', '-A');
    git('commit', '-qm', 'init');
    fs.writeFileSync(path.join(pkg, 'src/a.js'), '2');
    fs.writeFileSync(path.join(pkg, 'src/new.js'), '2');
    fs.writeFileSync(path.join(top, 'o.js'), '2');

    if (hook) process.env.GIT_DIR = path.join(top, '.git'); // a commit hook of a linked worktree sets it alone

    expect(gitChangedFiles(pkg).files).toEqual(['../o.js', 'src/a.js', 'src/new.js']);
  });
});
