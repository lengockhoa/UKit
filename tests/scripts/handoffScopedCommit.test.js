import { it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

it('handoff scoped commit preserves unrelated staged and unstaged owner edits', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-scoped-commit-'));
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HUSKY: '0' },
  }).trim();
  try {
    git('init', '-q');
    git('config', 'user.name', 'UKit Fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'commit.gpgsign', 'false');
    git('config', 'core.hooksPath', path.join(root, 'no-hooks'));
    for (const file of ['run.md', 'owner-staged.md', 'owner-working.md']) {
      await fs.writeFile(path.join(root, file), 'baseline\n');
    }
    git('add', '--', 'run.md', 'owner-staged.md', 'owner-working.md');
    git('commit', '-qm', 'fixture baseline');
    await fs.writeFile(path.join(root, 'owner-staged.md'), 'owner staged\n');
    git('add', '--', 'owner-staged.md');
    await fs.writeFile(path.join(root, 'owner-staged.md'), 'owner working over staged\n');
    await fs.writeFile(path.join(root, 'owner-working.md'), 'owner unstaged\n');
    await fs.writeFile(path.join(root, 'run.md'), 'run change\n');
    const ownerIndexBefore = git('ls-files', '--stage', '--', 'owner-staged.md', 'owner-working.md');
    git('add', '--', 'run.md');
    git('commit', '--only', '-qm', 'handoff checkpoint', '--', 'run.md');
    expect(git('diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD')).toBe('run.md');
    expect(git('ls-files', '--stage', '--', 'owner-staged.md', 'owner-working.md')).toBe(ownerIndexBefore);
    expect(git('diff', '--cached', '--name-only')).toBe('owner-staged.md');
    expect(git('show', ':owner-staged.md')).toBe('owner staged');
    expect(await fs.readFile(path.join(root, 'owner-staged.md'), 'utf8')).toBe('owner working over staged\n');
    expect(await fs.readFile(path.join(root, 'owner-working.md'), 'utf8')).toBe('owner unstaged\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
