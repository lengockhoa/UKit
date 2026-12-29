import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { exportMemory } from '../../src/core/memory/store.js';

let root;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

async function projectWithStore(content) {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-export-'));
  const recordsPath = path.join(root, '.ukit/storage/memory/v2/records.json');
  await fs.mkdir(path.dirname(recordsPath), { recursive: true });
  await fs.writeFile(recordsPath, content);
  return { homeDir: path.join(root, 'home') };
}

describe('memory export with a record store it cannot read', () => {
  it.each([
    ['cut off', '{"rec'],
    ['from a newer UKit', '{"schemaVersion":99,"records":[]}'],
  ])('%s: fails instead of exporting an empty memory', async (_name, content) => {
    const options = await projectWithStore(content);
    await expect(exportMemory(root, { ...options, requireReadable: true })).rejects.toThrow('cannot read');
  });

  it('still exports a readable empty store', async () => {
    const options = await projectWithStore('{"schemaVersion":2,"generation":1,"records":[]}');
    await expect(exportMemory(root, { ...options, requireReadable: true })).resolves.toMatchObject({ projects: [], sessions: [] });
  });
});

describe('memory export before the migration with a newer store', () => {
  it('says the store is from a newer UKit, not that the migration is unfinished', async () => {
    const options = await projectWithStore('{"schemaVersion":99,"records":[]}');
    const legacy = path.join(root, '.ukit/storage/memory/projects/a.json');
    await fs.mkdir(path.dirname(legacy), { recursive: true });
    await fs.writeFile(legacy, '{"id":"a","conventions":["keep me"]}');
    await expect(exportMemory(root, { ...options, requireReadable: true })).rejects.toThrow('newer UKit');
  });
});

describe('memory export with a damaged legacy file', () => {
  it('fails and names the file while the migration has not taken it', async () => {
    const options = await projectWithStore('{"schemaVersion":2,"generation":1,"records":[]}');
    const damaged = path.join(root, '.ukit/storage/memory/projects/b.json');
    await fs.mkdir(path.dirname(damaged), { recursive: true });
    await fs.writeFile(damaged, '{"id":"b", "conv');
    await expect(exportMemory(root, { ...options, requireReadable: true })).rejects.toThrow('b.json');
    await fs.rm(damaged);
    await expect(exportMemory(root, { ...options, requireReadable: true })).resolves.toMatchObject({ sessions: [] });
  });
});
