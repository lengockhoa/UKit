import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runMigration } from '../../src/core/memory/migrate.js';

let root;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

describe('v1 backup of a migration that cannot finish', () => {
  it('is copied once while the old files stay the same, and again when they change', async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-v1-'));
    const homeDir = path.join(root, 'home');
    const memory = path.join(root, '.ukit/storage/memory');
    await fs.mkdir(path.join(memory, 'projects'), { recursive: true });
    const legacy = path.join(memory, 'projects/shop.json');
    await fs.writeFile(legacy, JSON.stringify({ id: 'shop', conventions: ['Keep migrations reversible'] }));
    await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ memoryV2: { writer: { stage: 'off' } } }));
    const backups = async () => (await fs.readdir(memory)).filter((name) => name.startsWith('v1-backup-'));
    const migrate = () => expect(runMigration(root, { homeDir })).rejects.toThrow('restore rejected');

    await migrate();
    await migrate();
    expect(await backups()).toHaveLength(1);

    await fs.writeFile(legacy, JSON.stringify({ id: 'shop', conventions: ['Keep migrations tested'] }));
    await migrate();
    expect(await backups()).toHaveLength(2);
  });
});
