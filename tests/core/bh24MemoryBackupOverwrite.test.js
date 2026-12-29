import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createBackup, restoreBackup } from '../../src/core/memory/storeBackup.js';
import { buildUserPaths } from '../../src/core/userPaths.js';

let root;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

const GOOD = JSON.stringify({
  schemaVersion: 2,
  generation: 1,
  records: [{ id: 'mem_aaaaaaaaaaaa', type: 'project_rule', scope: 'repo', text: 'Luôn sao lưu trước khi xoá', created_by: 't', created_at: 1 }],
});

describe('a backup into a folder that already holds one', () => {
  it.each([
    ['cut off', '{"rec'],
    ['from a newer UKit', '{"schemaVersion":99,"records":[]}'],
  ])('keeps the earlier copy when the store is %s', async (_name, content) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-bk-'));
    const recordsPath = path.join(root, '.ukit/storage/memory/v2/records.json');
    const outDir = path.join(root, 'bk');
    await fs.mkdir(path.dirname(recordsPath), { recursive: true });
    await fs.writeFile(recordsPath, GOOD);
    await createBackup({ projectRoot: root, outDir });
    await fs.writeFile(recordsPath, content);

    await expect(createBackup({ projectRoot: root, outDir })).rejects.toThrow('was kept');
    expect(await fs.readFile(path.join(outDir, 'project-records.json'), 'utf8')).toBe(GOOD);
  });
});

describe('a backup into a folder with a manifest it cannot read', () => {
  it.each([
    ['cut off', '{"sto'],
    ['the wrong shape', '{"stores":[null]}'],
    ['null', 'null'],
    ['another tool\'s', '{"stores":[{"name":"Hanoi"}]}'],
  ])('writes nothing when the manifest is %s', async (_name, manifest) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-bk-'));
    const recordsPath = path.join(root, '.ukit/storage/memory/v2/records.json');
    const outDir = path.join(root, 'bk');
    await fs.mkdir(path.dirname(recordsPath), { recursive: true });
    await fs.writeFile(recordsPath, '{"rec');
    await fs.mkdir(outDir);
    await fs.writeFile(path.join(outDir, 'project-records.json'), GOOD);
    await fs.writeFile(path.join(outDir, 'manifest.json'), manifest);

    await expect(createBackup({ projectRoot: root, outDir })).rejects.toThrow('not a readable backup manifest');
    expect(await fs.readFile(path.join(outDir, 'project-records.json'), 'utf8')).toBe(GOOD);
  });
});

describe('a folder shared by the user backup and the project backup', () => {
  it('keeps both entries, and restores the user store only when asked', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-bk-'));
    const homeDir = path.join(root, 'home');
    const outDir = path.join(root, 'bk');
    const userStore = buildUserPaths({ homeDir }).memoryV2RecordsPath;
    for (const file of [userStore, path.join(root, '.ukit/storage/memory/v2/records.json')]) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, GOOD);
    }
    await createBackup({ homeDir, outDir, includeUser: true });
    // A user backup on its own restores without --user.
    const alone = await restoreBackup(outDir, { projectRoot: root, homeDir, dryRun: true, includeUser: false });
    expect(alone.plan).toMatchObject([{ kind: 'user', action: 'dry-run' }]);
    const { manifest } = await createBackup({ projectRoot: root, outDir });
    expect(manifest.stores.map((entry) => entry.kind).sort()).toEqual(['project', 'user']);

    const project = await restoreBackup(outDir, { projectRoot: root, homeDir, dryRun: true, includeUser: false });
    expect(project.plan.find((entry) => entry.kind === 'user').reason).toBe('user store not restored; add --user');
    const user = await restoreBackup(outDir, { homeDir, dryRun: true });
    expect(user.plan.find((entry) => entry.kind === 'user').action).toBe('dry-run');

    await fs.writeFile(userStore, '{"rec');
    await expect(createBackup({ homeDir, outDir, includeUser: true })).rejects.toThrow('was kept');
  });
});
