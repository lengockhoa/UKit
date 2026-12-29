import { createHash } from 'node:crypto';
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
const alias = `mem_${createHash('sha1').update('r-5').digest('hex').slice(0, 12)}`;
const newer = { type: 'type_from_a_newer_build' };
const storeFile = (root) => path.join(root, '.ukit/storage/memory/v2/records.json');
const write = (root, records) => fs.writeFile(storeFile(root), JSON.stringify({ schemaVersion: 2, generation: 1, tombstones: [], records }));
const stored = async (root) => JSON.parse(await fs.readFile(storeFile(root), 'utf8')).records;
async function project(records) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-copies-'));
  roots.push(root);
  await fs.mkdir(path.join(root, '.claude/ukit'), { recursive: true });
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'shop' }));
  await fs.mkdir(path.dirname(storeFile(root)), { recursive: true });
  await write(root, records);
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

afterEach(async () => {
  process.exitCode = 0;
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('memory purge names only recovery copies', () => {
  it.each([
    ['a short text', 'use tab'],
    ['a text a live record also contains', 'Refunds within seven days'],
  ])('never names the live store for %s', async (_, text) => {
    const root = await project([rule('mem_aaaaaaaaaaaa', text), rule('mem_bbbbbbbbbbbb', `${text} in every case`)]);
    const output = await memory(root, 'purge', 'mem_aaaaaaaaaaaa');
    expect(output).not.toContain('records.json');
    expect(output).not.toContain('still in');
  });

  it('names no file for a record without text', async () => {
    const root = await project([rule('mem_aaaaaaaaaaaa', undefined, newer), rule('mem_bbbbbbbbbbbb', 'Prices include tax')]);
    expect(await memory(root, 'purge', 'mem_aaaaaaaaaaaa')).not.toContain('still in');
  });

  it('names the backup of a short text', async () => {
    const root = await project([rule('mem_aaaaaaaaaaaa', 'use tab')]);
    await memory(root, 'backup');
    expect(await memory(root, 'purge', 'mem_aaaaaaaaaaaa')).toContain('project-records.json');
  });

  it('does not name a backup that only holds a longer text', async () => {
    const root = await project([rule('mem_bbbbbbbbbbbb', 'use tab width four')]);
    await memory(root, 'backup');
    await write(root, [rule('mem_aaaaaaaaaaaa', 'use tab')]);
    expect(await memory(root, 'purge', 'mem_aaaaaaaaaaaa')).not.toContain('still in');
  });

  it('names the backup after purging an archived episode', async () => {
    const text = 'Session s1: writeOk, verify=ok, 1 receipts, last command n/a';
    const root = await project([rule('mem_aaaaaaaaaaaa', text, { type: 'episode' })]);
    await memory(root, 'archive-episodes');
    const output = await memory(root, 'purge', 'mem_aaaaaaaaaaaa');
    expect(output).toContain('from the episode archive');
    expect(output).toContain('project-records.json');
  });
});

describe('two records that read as one id', () => {
  it.each([
    ['the second is unreadable', {}, newer],
    ['both are unreadable', newer, newer],
  ])('purge refuses when %s', async (_, first, second) => {
    const root = await project([rule('r-5', 'Refunds within seven days', first), rule(alias, 'Invoices use the net price', second)]);
    for (const id of ['r-5', alias]) {
      expect(await memory(root, 'purge', id)).toContain('change one of the two ids');
    }
    expect((await stored(root)).map((r) => r.text)).toEqual(['Refunds within seven days', 'Invoices use the net price']);
  });

  it('forget project:<name> reports the pair and forgets the other records', async () => {
    const root = await project([
      rule('r-5', 'Refunds within seven days'),
      rule(alias, 'Invoices use the net price'),
      rule('mem_cccccccccccc', 'Prices include tax'),
    ]);
    const output = await memory(root, 'forget', 'project:shop');
    expect(output).toContain('(stored as r-5)');
    expect(output).toContain('they were not changed');
    expect((await stored(root)).map((r) => r.status)).toEqual(['active', 'active', 'archived']);
  });

  it('forget takes a record stored under a text shaped like project:<name>', async () => {
    const root = await project([rule('project:x', 'Refunds within seven days')]);
    expect(await memory(root, 'forget', 'project:x')).toContain('Forgot project:x');
    expect((await stored(root))[0].reason).toBe('forgotten');
  });
});
