import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { uninstallUkit } from '../../src/core/uninstall.js';

let root;
const write = async (rel, text) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), text);
};
const exists = (rel) => fs.lstat(path.join(root, rel)).then(() => true, () => false);

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-index-'));
  await write('.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', files: [] }));
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('uninstall and .cache/index', () => {
  it('removes the index UKit built and nothing else under .cache', async () => {
    await write('.cache/index/meta.json', '{"schemaVersion":16}');
    await write('.cache/index/symbols.json', '[]');
    await write('.cache/other/keep', 'x');
    await uninstallUkit({ projectRoot: root });
    expect(await exists('.cache/index')).toBe(false);
    expect(await exists('.cache/other/keep')).toBe(true);
  });

  it('keeps a .cache/index UKit did not build', async () => {
    await write('.cache/index/mine.db', 'x');
    await uninstallUkit({ projectRoot: root });
    expect(await exists('.cache/index/mine.db')).toBe(true);
  });
});
