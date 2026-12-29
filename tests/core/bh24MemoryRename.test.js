import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { resolveProjectIdentityMirror } from '../../template_project/.claude/ukit/runtime/memory-policy.mjs';

const bases = [];
// A project with no package.json name: its folder name is the only name it has.
async function setup() {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-rename-')));
  bases.push(base);
  const homeDir = path.join(base, 'home');
  const root = path.join(base, 'shop');
  await fs.mkdir(homeDir);
  await fs.mkdir(root);
  const { projectId } = await resolveProjectIdentity(root, { homeDir });
  return { base, homeDir, root, projectId };
}
async function both(root, homeDir) {
  return [await resolveProjectIdentity(root, { homeDir, mint: false }), await resolveProjectIdentityMirror(root, { homeDir })];
}

afterEach(async () => {
  await Promise.all(bases.splice(0).map((base) => fs.rm(base, { recursive: true, force: true })));
});

describe('a renamed project folder', () => {
  it('keeps its id and its old name, before and after it is bound, through a second rename', async () => {
    const { base, homeDir, root, projectId } = await setup();
    const renamed = path.join(base, 'shop-v2');
    await fs.rename(root, renamed);
    for (const found of await both(renamed, homeDir)) {
      expect(found.projectId).toBe(projectId);
      expect(found.aliases).toEqual(['shop', 'shop-v2']);
    }
    await resolveProjectIdentity(renamed, { homeDir });
    const again = path.join(base, 'shop-v3');
    await fs.rename(renamed, again);
    await resolveProjectIdentity(again, { homeDir });
    for (const found of await both(again, homeDir)) {
      expect(found.projectId).toBe(projectId);
      expect(found.aliases).toEqual(['shop', 'shop-v2', 'shop-v3']);
    }
  });

  it('is denied when its new name belongs to another project', async () => {
    const { base, homeDir, root } = await setup();
    await fs.mkdir(path.join(base, 'x/taken'), { recursive: true });
    await resolveProjectIdentity(path.join(base, 'x/taken'), { homeDir });
    await fs.rename(root, path.join(base, 'taken'));
    for (const found of await both(path.join(base, 'taken'), homeDir)) {
      expect(found).toMatchObject({ projectId: null, ambiguous: true });
    }
  });

  it('does not hand its id to a copy under another name while the original is there', async () => {
    const { base, homeDir, root, projectId } = await setup();
    const copy = path.join(base, 'fork');
    await fs.cp(root, copy, { recursive: true });
    for (const found of await both(copy, homeDir)) expect(found.projectId).toBeNull();
    expect((await resolveProjectIdentity(copy, { homeDir })).projectId).not.toBe(projectId);
  });

  for (const [state, away] of [
    ['deleted', (root) => fs.rm(root, { recursive: true, force: true })],
    ['offline', (root, base) => fs.rename(root, path.join(base, 'unplugged'))],
  ]) {
    it(`does not hand its id to copies under other names once the original is ${state}`, async () => {
      const { base, homeDir, root, projectId } = await setup();
      const copies = ['c1', 'c2'].map((name) => path.join(base, name));
      for (const copy of copies) await fs.cp(root, copy, { recursive: true });
      await away(root, base);
      // hooks (read only) first, then the owner path that writes
      for (const copy of copies) expect((await resolveProjectIdentityMirror(copy, { homeDir })).projectId).toBeNull();
      for (const copy of copies) {
        const own = await resolveProjectIdentity(copy, { homeDir });
        expect(own.projectId).not.toBe(projectId);
        expect((await resolveProjectIdentityMirror(copy, { homeDir })).projectId).toBe(own.projectId);
      }
    });
  }

  it('does not share its id with a new project made at its old path', async () => {
    const { base, homeDir, root, projectId } = await setup();
    const moved = path.join(base, 'shop-old');
    await fs.rename(root, moved);
    await resolveProjectIdentity(moved, { homeDir });
    await fs.mkdir(root);
    for (const found of await both(root, homeDir)) expect(found.projectId).toBeNull();
    expect((await resolveProjectIdentity(root, { homeDir })).projectId).not.toBe(projectId);
    for (const found of await both(moved, homeDir)) expect(found.projectId).toBe(projectId);
  });

  it('keeps its id when it is made again at its own path', async () => {
    const { base, homeDir, root, projectId } = await setup();
    await fs.rename(root, path.join(base, 'aside'));
    await fs.mkdir(root);
    for (const found of await both(root, homeDir)) expect(found.projectId).toBe(projectId);
  });

  it('does not take a folder with its inode and another creation time for itself', async () => {
    const { base, homeDir, root, projectId } = await setup();
    await resolveProjectIdentity(root, { homeDir }); // records the creation time
    const registryFile = path.join(homeDir, '.ukit/storage/projects/registry.json');
    const registry = JSON.parse(await fs.readFile(registryFile, 'utf8'));
    const births = registry.projects[projectId].rootBirths;
    if (!births) return; // this file system keeps no creation time
    const renamed = path.join(base, 'reused');
    await fs.rename(root, renamed);
    for (const found of await both(renamed, homeDir)) expect(found.projectId).toBe(projectId);
    for (const key of Object.keys(births)) births[key] = '1';
    await fs.writeFile(registryFile, JSON.stringify(registry));
    for (const found of await both(renamed, homeDir)) expect(found.projectId).toBeNull();
  });
});
