import { describe, it, expect, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { computeIdentity, guardLevel } from '../../src/core/codeintel/freshness.js';
import { runIndexTools } from '../../src/cli/commands/indexTools.js';

const roots = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
});

function tmp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l10-fresh-'));
  roots.push(root);
  return root;
}

function put(root, rel, text) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd });

describe('index freshness', () => {
  it.each([
    ['inside an untracked folder', '', 'newdir/n.js'],
    ['in a project that is a repo subfolder', 'pkg/app', 'src/a.js'],
  ])('notices a second edit %s', async (_label, sub, edited) => {
    const repo = tmp();
    git(repo, 'init', '-q');
    const root = path.join(repo, sub);
    put(root, 'src/a.js', 'one\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'i');
    const file = put(root, edited, 'two\n');
    const before = await computeIdentity(root);
    fs.writeFileSync(file, 'three, a longer edit\n');
    expect((await computeIdentity(root)).identity).not.toBe(before.identity);
  });

  it('reads as fresh right after index build', async () => {
    const root = tmp();
    put(root, 'src/a.js', 'export function a() {}\n');
    const original = console.log;
    console.log = () => {};
    try {
      await runIndexTools({ projectRoot: root, argv: ['build'] });
    } finally {
      console.log = original;
    }
    const guard = await guardLevel(root);
    expect(guard.stale).toBe(false);
    expect(guard.recommendedLevel).toBe('L0');
  });
});
