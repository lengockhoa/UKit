// Bug hunt 5.2.93 lane 9: in a package below the repository root, changed test files are named from the package.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { gitTestFileStatus } from '../../template_project/.claude/ukit/index/test-batches.mjs';

let root;
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = null; });

describe('gitTestFileStatus', () => {
  it('lists a staged new file of a subfolder package by its path there', () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l9-audit-'));
    const git = (...args) => expect(spawnSync('git', args, { cwd: root, timeout: 30_000 }).status).toBe(0);
    git('init', '-q');
    git('-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '--allow-empty', '-m', 'base');
    fs.mkdirSync(path.join(root, 'pkg', 'test'), { recursive: true });
    fs.writeFileSync(path.join(root, 'pkg', 'test', 'big.test.js'), 'x\n');
    git('add', '-A');
    expect([...gitTestFileStatus(path.join(root, 'pkg')).newFiles]).toEqual(['test/big.test.js']);
  });
});
