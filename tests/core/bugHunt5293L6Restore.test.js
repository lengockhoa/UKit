import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InstallJournal } from '../../src/core/installJournal.js';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../src/core/updateSafety.js';

const sha = (text) => createHash('sha256').update(text).digest('hex');
let root;
const at = (rel) => path.join(root, rel);
const write = async (rel, text) => {
  await fs.mkdir(path.dirname(at(rel)), { recursive: true });
  await fs.writeFile(at(rel), text);
};
const exists = (rel) => fs.access(at(rel)).then(() => true, () => false);

beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-restore-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

async function failedRefresh() {
  const snap = await createUpdateSnapshot({ projectRoot: root });
  const journal = new InstallJournal(at('.claude/ukit/.ukit/install.json'));
  await journal.begin({ version: '9.0.0', planned: [], created: [{ p: 'new/kept.md', h: sha('ukit') }, { p: 'new/changed.md', h: sha('ukit') }] });
  await write('new/kept.md', 'ukit');
  await write('new/changed.md', 'owner');
  return snap;
}

describe('restore after a refresh that failed before writing its ledger', () => {
  it('removes new files still holding the written bytes and names the others', async () => {
    const snap = await failedRefresh();
    const result = await restoreUpdateSnapshot({ projectRoot: root, snapshotDir: snap.dir });
    expect(await exists('new/kept.md')).toBe(false);
    expect(await exists('new/changed.md')).toBe(true);
    expect(result.remaining).toEqual(['new/changed.md']);
  });

  it('ignores a list left by an earlier run', async () => {
    await failedRefresh();
    const later = await createUpdateSnapshot({ projectRoot: root, now: Date.now() + 60_000 });
    await restoreUpdateSnapshot({ projectRoot: root, snapshotDir: later.dir });
    expect(await exists('new/kept.md')).toBe(true);
  });
});
