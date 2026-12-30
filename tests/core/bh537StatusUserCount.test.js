import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { countMemoryItems } from '../../src/core/memory/store.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';

describe('countMemoryItems user count', () => {
  let dir;
  let home;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh537-cnt-'));
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'bh537-cnt-home-'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  });

  it('counts notes added to the user-level store', async () => {
    const res = await mutateMemory({ kind: 'user', homeDir: home }, {
      op: 'add',
      actor: 'agent',
      payload: { type: 'derived_fact', scope: 'user', text: 'prefer short answers', provenance: 'cli', createdBy: 'cli' },
    });
    expect(res.status).toBe('ok');
    const counts = await countMemoryItems(dir, { homeDir: home });
    expect(counts.userCount).toBe(1);
  });

  it('does not count a forgotten user note', async () => {
    const res = await mutateMemory({ kind: 'user', homeDir: home }, {
      op: 'add',
      actor: 'agent',
      payload: { type: 'derived_fact', scope: 'user', text: 'prefer long answers', provenance: 'cli', createdBy: 'cli' },
    });
    await mutateMemory({ kind: 'user', homeDir: home }, { op: 'forget', payload: { id: res.record.id } });
    const counts = await countMemoryItems(dir, { homeDir: home });
    expect(counts.userCount).toBe(0);
  });
});
