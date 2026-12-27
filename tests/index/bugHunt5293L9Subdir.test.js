// Bug hunt 5.2.93 lane 9: verification selection in a package below the repository root.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { gitChangedFiles } from '../../template_project/.claude/ukit/index/uve.mjs';

let root;
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = null; });

describe('gitChangedFiles', () => {
  it('names changed files from the package, keeping changes outside it', () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l9-subdir-'));
    const git = (...args) => expect(spawnSync('git', args, { cwd: root, timeout: 30_000 }).status).toBe(0);
    const write = (rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };
    git('init', '-q');
    write('pkg/src/alpha.js', 'export const a = 1;\n');
    write('shared.js', '1\n');
    git('add', '-A');
    git('-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'base');
    write('pkg/src/alpha.js', 'export const a = 2;\n');
    write('shared.js', '2\n');
    write('pkg/src/new.js', '\n');
    expect(gitChangedFiles(path.join(root, 'pkg')).files).toEqual(['../shared.js', 'src/alpha.js', 'src/new.js']);
  });
});
