import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { search } from '../../src/core/memory/retrieval.js';

const roots = [];
// Read rollout switched off, so search() answers from the legacy files.
async function project(tasks) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-legacy-'));
  roots.push(root);
  const sessions = path.join(root, '.ukit/storage/memory/sessions');
  await fs.mkdir(sessions, { recursive: true });
  await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ memoryV2: { killSwitch: true } }));
  for (const [id, taskDescription] of Object.entries(tasks)) {
    await fs.writeFile(path.join(sessions, `${id}.json`), JSON.stringify({ id, taskDescription, startedAt: 1000 }));
  }
  return root;
}
const ids = async (root, query) => (await search(query, 'all', 5, { projectRoot: root, homeDir: root })).map((hit) => hit.id);

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('legacy lane and Vietnamese typed without accents', () => {
  it('finds an accented note', async () => {
    const root = await project({ s1: 'Sửa lỗi hoàn tiền khi khách đổi trả hàng' });
    expect(await ids(root, 'hoan tien doi tra hang')).toEqual(['session:s1']);
  });

  it('keeps only the exact match when one exists', async () => {
    const root = await project({ s1: 'hoan tien', s2: 'hoàn tiền' });
    expect(await ids(root, 'hoan tien')).toEqual(['session:s1']);
  });

  it('does not answer on a single shared syllable', async () => {
    const root = await project({ s1: 'Sửa lỗi hoàn tiền khi khách đổi trả hàng' });
    expect(await ids(root, 'tra cuu lich su dang nhap')).toEqual([]);
  });
});
