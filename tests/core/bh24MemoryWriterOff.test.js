import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { listPendingPatternCandidates, proposePatternCandidate, resolvePatternCandidate } from '../../src/core/memory/store.js';

let root;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

describe('approve / reject with the memory writer switched off', () => {
  it.each(['approve', 'reject'])('%s fails instead of reporting a change that did not happen', async (decision) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-off-'));
    const homeDir = path.join(root, 'home');
    await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true });
    // The first proposal creates records.json, so the second goes to the v2 store.
    await proposePatternCandidate(root, 'demo', { text: 'Keep database migrations reversible and tested' }, { homeDir });
    const candidate = await proposePatternCandidate(root, 'demo', { text: 'Run the linter before every commit' }, { homeDir });
    await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ memoryV2: { writer: { stage: 'off' } } }));

    await expect(resolvePatternCandidate(root, 'demo', candidate.id, decision, { homeDir })).rejects.toThrow('was not changed');
    expect((await listPendingPatternCandidates(root, 'demo')).map((c) => c.id)).toContain(candidate.id);
  });
});
