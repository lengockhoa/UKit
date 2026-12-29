import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { uninstallUkit } from '../../src/core/uninstall.js';

const BACKUPS = '.claude/ukit/.ukit/backups/.claude';
let root;

async function write(rel, text) {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
  return file;
}

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('uninstall and the copies of an owner file', () => {
  it.each([
    ['removes a copy the restored file already holds', 'owner\n', false],
    ['keeps a copy that differs from it', 'older\n', true],
  ])('%s', async (_name, copied, stays) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24copies-'));
    await write('.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', files: [] }));
    await write('.claude/settings.local.json', 'owner\n');
    const copies = [
      await write(`${BACKUPS}/settings.local.json.1.edited.bak`, copied),
      await write('.claude/settings.local.json.ukit-backup', copied),
    ];
    const result = await uninstallUkit({ projectRoot: root });
    for (const copy of copies) expect(await fs.access(copy).then(() => true, () => false)).toBe(stays);
    expect(result.preservedOwnerEdited.includes(copies[0])).toBe(stays);
  });
});
