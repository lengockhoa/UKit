import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { exportMemory, purgeLegacyMirror } from '../../src/core/memory/store.js';

let root;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

const WHAT = 'Dùng SQLite — không dùng Redis';

async function projectWithDecision() {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-split-'));
  const file = path.join(root, '.ukit/storage/memory/projects/shop.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ id: 'shop', decisions: [{ what: WHAT, why: 'đơn giản' }], updatedAt: 1 }));
  return { file, homeDir: path.join(root, 'home') };
}

describe('a decision whose "what" holds the separator', () => {
  it('comes back from export split where it was', async () => {
    const { homeDir } = await projectWithDecision();
    const { projects } = await exportMemory(root, { homeDir });
    expect(projects[0].decisions[0]).toMatchObject({ what: WHAT, why: 'đơn giản' });
  });

  it('leaves the old project file when its record is purged', async () => {
    const { file } = await projectWithDecision();
    await purgeLegacyMirror(root, { project_id: 'shop', text: `${WHAT} — đơn giản` });
    expect(JSON.parse(await fs.readFile(file, 'utf8')).decisions).toEqual([]);
  });
});
