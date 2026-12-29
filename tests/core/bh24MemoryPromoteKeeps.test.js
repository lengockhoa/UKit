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
async function project(name, records) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-promote-'));
  roots.push(root);
  await fs.mkdir(path.join(root, '.claude/ukit'), { recursive: true });
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name }));
  await save(root, records);
  return root;
}
async function save(root, records) {
  const dir = path.join(root, '.ukit/storage/memory/v2');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'records.json'), JSON.stringify({ schemaVersion: 2, generation: 1, tombstones: [], records }));
}
async function promote(root) {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await runMemory({ projectRoot: root, homeDir: root, argv: ['promote'] });
  } finally {
    log.mockRestore();
  }
  return fs.readFile(path.join(root, 'docs/MEMORY.md'), 'utf8');
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('memory promote keeps rules that are already listed', () => {
  it('after the project is renamed', async () => {
    const root = await project('shop', [rule('mem_aaaaaaaaaaaa', 'Refunds within seven days')]);
    const first = await promote(root);
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'shop-v2' }));
    expect(await promote(root)).toBe(first);
  });

  it('in a copy of the project whose store never held them', async () => {
    const root = await project('shop', [rule('mem_aaaaaaaaaaaa', 'Refunds within seven days')]);
    await promote(root);
    await save(root, [rule('mem_bbbbbbbbbbbb', 'Orders expire after thirty minutes')]);
    const next = await promote(root);
    expect(next).toContain('mem:mem_aaaaaaaaaaaa');
    expect(next).toContain('mem:mem_bbbbbbbbbbbb');
    expect(await promote(root)).toBe(next);
  });

  it('but drops a listed rule this store has archived', async () => {
    const root = await project('shop', [rule('mem_aaaaaaaaaaaa', 'Refunds within seven days')]);
    await promote(root);
    await save(root, [rule('mem_aaaaaaaaaaaa', 'Refunds within seven days', { status: 'archived' })]);
    expect(await promote(root)).not.toContain('mem:mem_aaaaaaaaaaaa');
  });
});
