import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runMemory } from '../../src/cli/commands/memory.js';

const roots = [];
const rule = (id, text, extra = {}) => ({
  id, type: 'project_rule', scope: 'repo', text, provenance: 'manual', confidence: 0.9, created_by: 'agent',
  created_at: 1000, status: 'active', project_id: 'shop', meta: {}, schema_version: 2, evidence: [], revision: 1,
  supersedes: [], ...extra,
});
async function project(records) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-purge-'));
  roots.push(root);
  await fs.mkdir(path.join(root, '.claude/ukit'), { recursive: true });
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'shop' }));
  const dir = path.join(root, '.ukit/storage/memory/v2');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'records.json'), JSON.stringify({ schemaVersion: 2, generation: 1, tombstones: [], records }));
  return root;
}
async function memory(root, ...argv) {
  const lines = [];
  const log = vi.spyOn(console, 'log').mockImplementation((line) => lines.push(String(line)));
  try {
    await runMemory({ projectRoot: root, homeDir: root, argv });
  } finally {
    log.mockRestore();
  }
  return lines.join('\n');
}
const stored = (root) => fs.readFile(path.join(root, '.ukit/storage/memory/v2/records.json'), 'utf8');

afterEach(async () => {
  process.exitCode = 0;
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('memory purge and forget act on exactly the record named', () => {
  it('purge by an older id also removes the line in docs/MEMORY.md', async () => {
    const root = await project([rule('r-5', 'Refunds within seven days')]);
    await memory(root, 'promote');
    await memory(root, 'purge', 'r-5');
    expect(await fs.readFile(path.join(root, 'docs/MEMORY.md'), 'utf8')).not.toContain('Refunds within seven days');
  });

  it.each(['purge', 'forget'])('%s refuses an id that names a readable and a newer record', async (op) => {
    const root = await project([
      rule('r-5', 'Refunds within seven days'),
      rule('r-5', 'Invoices use the net price', { type: 'type_from_a_newer_build' }),
    ]);
    const before = await stored(root);
    const output = await memory(root, op, 'r-5');
    expect(output).toContain('matches 2 records');
    expect(output).toContain('Invoices use the net price');
    expect(process.exitCode).toBe(1);
    expect(await stored(root)).toBe(before);
  });

  it('forget accepts a stored id that holds a colon, as purge does', async () => {
    const root = await project([rule('note:9', 'Refunds within seven days')]);
    expect(await memory(root, 'forget', 'note:9')).toContain('Forgot note:9');
    expect(await stored(root)).toContain('"forgotten"');
  });

  it('purge names the backup that still holds the text', async () => {
    const root = await project([rule('mem_aaaaaaaaaaaa', 'Refunds within seven days')]);
    await memory(root, 'backup');
    expect(await memory(root, 'purge', 'mem_aaaaaaaaaaaa')).toContain('project-records.json');
  });
});
