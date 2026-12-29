import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installedRoot, rebaseFileArgs } from '../../src/core/projectRoot.js';

const dirs = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function project() {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-sub-')));
  dirs.push(root);
  const proj = path.join(root, 'proj');
  await fs.mkdir(path.join(proj, '.claude/ukit/runtime'), { recursive: true });
  await fs.mkdir(path.join(proj, 'pkg/app'), { recursive: true });
  await fs.writeFile(path.join(proj, 'pkg/app/a.js'), '');
  return { home: path.join(root, 'home'), proj, sub: path.join(proj, 'pkg/app') };
}

describe('state commands run from a subfolder', () => {
  it('uses the installed project above the folder', async () => {
    const { home, proj, sub } = await project();
    expect(installedRoot(sub, { homeDir: home })).toBe(proj);
    expect(installedRoot(proj, { homeDir: home })).toBe(proj);
  });

  it('lets a nested install, a submodule and a worktree keep their own root', async () => {
    const { home, proj } = await project();
    const nested = path.join(proj, 'nested');
    await fs.mkdir(path.join(nested, '.claude/ukit/index'), { recursive: true });
    await fs.mkdir(path.join(nested, 'deep'));
    expect(installedRoot(path.join(nested, 'deep'), { homeDir: home })).toBe(nested);
    const module = path.join(proj, 'module');
    await fs.mkdir(path.join(module, 'deep'), { recursive: true });
    await fs.writeFile(path.join(module, '.git'), 'gitdir: ../x\n');
    expect(installedRoot(path.join(module, 'deep'), { homeDir: home })).toBe(path.join(module, 'deep'));
  });

  it('never treats HOME as a project', async () => {
    const { proj, sub } = await project();
    expect(installedRoot(sub, { homeDir: proj })).toBe(sub);
  });

  it('rewrites file arguments typed in the subfolder', async () => {
    const { proj, sub } = await project();
    const where = { cwd: sub, root: proj, flags: ['--target'], outputs: ['--out'] };
    const file = path.join('pkg', 'app', 'a.js');
    expect(rebaseFileArgs(['x', '--target', 'a.js', '--target=a.js', '--target', 'gone.js'], where))
      .toEqual(['x', '--target', file, `--target=${file}`, '--target', 'gone.js']);
    expect(rebaseFileArgs(['backup', '--out', 'b'], where)).toEqual(['backup', '--out', path.join(sub, 'b')]);
    expect(rebaseFileArgs(['peek', 'a.js'], { ...where, positional: (_, i) => i === 1 })).toEqual(['peek', file]);
    expect(rebaseFileArgs(['restore', 'a.js'], { ...where, positional: (_, i) => i === 1 && 'absolute' }))
      .toEqual(['restore', path.join(sub, 'a.js')]);
  });
});
