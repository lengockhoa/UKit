import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { runUninstall } from '../../src/cli/commands/uninstall.js';

let dir;
beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-un-')); });
afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

const write = async (rel, content) => {
  await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
  await fs.writeFile(path.join(dir, rel), content);
};
const read = (rel) => fs.readFile(path.join(dir, rel), 'utf8');
const ledger = (files, extra = {}) => write('.claude/ukit/.ukit/install.json', JSON.stringify({ tool: 'ukit', files, ...extra }));

describe('uninstall keeps owner content', () => {
  it('keeps a CLAUDE.md that install merged into the owner file (no recorded hash)', async () => {
    await ledger([{ p: 'CLAUDE.md', t: 'config' }], { managedSections: { 'CLAUDE.md': { '## A': 'x' } } });
    await write('CLAUDE.md', 'owner rules\n');
    const result = await uninstallUkit({ projectRoot: dir });
    expect(await read('CLAUDE.md')).toBe('owner rules\n');
    expect(result.preservedOwnerEdited).toContain(path.join(dir, 'CLAUDE.md'));
  });

  it('keeps the .edited.bak copies and removes the rest of the state directory', async () => {
    await ledger([]);
    const kept = '.claude/ukit/.ukit/backups/.claude/settings.json.1.edited.bak';
    await write(kept, 'mine');
    await write('.claude/ukit/.ukit/backups/.claude/other.2.bak', 'ukit');
    await uninstallUkit({ projectRoot: dir });
    expect(await read(kept)).toBe('mine');
    await expect(fs.access(path.join(dir, '.claude/ukit/.ukit/install.json'))).rejects.toThrow();
    await expect(fs.access(path.join(dir, '.claude/ukit/.ukit/backups/.claude/other.2.bak'))).rejects.toThrow();
  });

  it('names the kept files in dry-run and real runs', async () => {
    await ledger([{ p: '.claude/hooks/a.mjs', t: 'hook', h: '0'.repeat(64) }]);
    await write('.claude/hooks/a.mjs', 'edited');
    const lines = [];
    const log = console.log;
    console.log = (line) => lines.push(String(line));
    try {
      await runUninstall({ projectRoot: dir, argv: ['--dry-run'] });
      await runUninstall({ projectRoot: dir, argv: [] });
    } finally {
      console.log = log;
    }
    expect(lines.filter((line) => line.includes('.claude/hooks/a.mjs') || line.includes('.claude\\hooks\\a.mjs'))).toHaveLength(2);
  });
});
