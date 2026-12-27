import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pruneDeselectedAdapters } from '../../src/cli/commands/install.js';

let root;
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-prune-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('removing a deselected adapter', () => {
  it('keeps a copy of a file the owner edited', async () => {
    const write = async (rel, text) => {
      await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await fs.writeFile(path.join(root, rel), text);
    };
    await write('.omp/config.yml', 'mine: 1\n');
    await write('.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', files: [{ p: '.omp/config.yml', t: 'file', h: 'other' }] }));
    await pruneDeselectedAdapters({
      projectRoot: root,
      optionalToolKeys: ['codex'],
      io: { input: { isTTY: true }, output: { isTTY: true } },
      createInterface: () => ({ question: async () => 'y', close() {} }),
    });
    await expect(fs.access(path.join(root, '.omp/config.yml'))).rejects.toThrow();
    const dir = path.join(root, '.claude/ukit/.ukit/backups/.omp');
    const [backup] = await fs.readdir(dir);
    expect(await fs.readFile(path.join(dir, backup), 'utf8')).toBe('mine: 1\n');
  });
});
