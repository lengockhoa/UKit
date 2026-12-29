import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createBackup } from '../../src/core/memory/storeBackup.js';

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
