import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { installIndexRefreshHooks, removeIndexRefreshBlocksForUninstall } from '../../src/index/gitHooks.js';

const created = [];

async function repo() {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24hooks-'));
  created.push(projectRoot);
  spawnSync('git', ['init', '-q', projectRoot]);
  return { projectRoot, hook: (name) => path.join(projectRoot, '.git', 'hooks', name) };
}

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

describe.skipIf(process.platform === 'win32')('install respects an owner hook', () => {
  it.each([0o700, 0o644])('keeps mode %i', async (mode) => {
    const { projectRoot, hook } = await repo();
    await fs.writeFile(hook('post-commit'), '#!/bin/sh\necho a\n');
    await fs.chmod(hook('post-commit'), mode);
    await installIndexRefreshHooks({ projectRoot });
    expect((await fs.stat(hook('post-commit'))).mode & 0o777).toBe(mode);
  });

  it('leaves a linked hook a link and its target unchanged', async () => {
    const { projectRoot, hook } = await repo();
    const target = path.join(projectRoot, 'own.sh');
    await fs.writeFile(target, '#!/bin/sh\necho mine\n');
    await fs.symlink(target, hook('post-commit'));
    await installIndexRefreshHooks({ projectRoot });
    expect((await fs.lstat(hook('post-commit'))).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(target, 'utf8')).toBe('#!/bin/sh\necho mine\n');
  });
});

describe('uninstall takes its block out of the git hooks', () => {
  it('leaves the owner hook byte for byte and drops the hooks UKit created', async () => {
    const { projectRoot, hook } = await repo();
    const own = '#!/bin/sh\r\necho mine';
    await fs.writeFile(hook('post-commit'), own);
    await installIndexRefreshHooks({ projectRoot });
    await removeIndexRefreshBlocksForUninstall({ projectRoot });
    expect(await fs.readFile(hook('post-commit'), 'utf8')).toBe(own);
    await expect(fs.access(hook('post-merge'))).rejects.toThrow();
  });

  it.each([['only a shebang', '#!/bin/sh\n'], ['nothing', '']])('keeps an owner hook holding %s', async (_name, own) => {
    const { projectRoot, hook } = await repo();
    await fs.writeFile(hook('post-commit'), own);
    await installIndexRefreshHooks({ projectRoot });
    await removeIndexRefreshBlocksForUninstall({ projectRoot });
    expect(await fs.readFile(hook('post-commit'), 'utf8')).toBe('#!/bin/sh\n');
  });

  it('keeps a block the owner added a line to', async () => {
    const { projectRoot, hook } = await repo();
    await installIndexRefreshHooks({ projectRoot });
    const edited = (await fs.readFile(hook('post-merge'), 'utf8')).replace('(\n', '(\necho mine\n');
    await fs.writeFile(hook('post-merge'), edited);
    await removeIndexRefreshBlocksForUninstall({ projectRoot });
    expect(await fs.readFile(hook('post-merge'), 'utf8')).toBe(edited);
  });

  it('says which hooks keep the block', async () => {
    const { projectRoot, hook } = await repo();
    const inner = path.join(projectRoot, 'packages', 'a');
    await fs.mkdir(inner, { recursive: true });
    await installIndexRefreshHooks({ projectRoot: inner });
    const lines = [];
    const log = console.log;
    console.log = (line) => lines.push(line);
    try {
      await removeIndexRefreshBlocksForUninstall({ projectRoot: inner });
    } finally {
      console.log = log;
    }
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(await fs.realpath(hook('post-commit')));
  });

  it('leaves a hooks folder outside the project alone', async () => {
    const { projectRoot } = await repo();
    const shared = await repo();
    spawnSync('git', ['-C', projectRoot, 'config', 'core.hooksPath', path.join(shared.projectRoot, '.git', 'hooks')]);
    await installIndexRefreshHooks({ projectRoot });
    await removeIndexRefreshBlocksForUninstall({ projectRoot });
    expect(await fs.readFile(shared.hook('post-commit'), 'utf8')).toContain('UKit index auto-refresh');
  });

  it.skipIf(process.platform === 'win32')('leaves a linked hook alone', async () => {
    const { projectRoot, hook } = await repo();
    await installIndexRefreshHooks({ projectRoot });
    const target = path.join(projectRoot, 'post-commit.sh');
    await fs.rename(hook('post-commit'), target);
    await fs.symlink(target, hook('post-commit'));
    await removeIndexRefreshBlocksForUninstall({ projectRoot });
    expect(await fs.readFile(target, 'utf8')).toContain('UKit index auto-refresh');
  });
});
