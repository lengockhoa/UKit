import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { editHintFor } from '../../template_project/.claude/ukit/runtime/memory-lanes.mjs';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('edit hints in a long-used project', () => {
  it('still attaches the notes of the edited file when records.json is larger than 2 MB', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-large-'));
    roots.push(root);
    const dir = path.join(root, '.ukit/storage/memory/v2');
    await fs.mkdir(dir, { recursive: true });
    // scope 'branch' is not repo-bound, so eligibility does not depend on a project registry here.
    const base = { type: 'derived_fact', scope: 'branch', status: 'active', trust_tier: 'verified', project_id: null };
    const records = [{ ...base, id: 'mem_target000000', text: 'src/a.js must round half up' }];
    for (let i = 0; i < 4000; i += 1) {
      records.push({ ...base, id: `mem_${String(i).padStart(12, '0')}`, text: `Webhook ${i} is retried three times ${'x'.repeat(500)}` });
    }
    const file = path.join(dir, 'records.json');
    await fs.writeFile(file, JSON.stringify({ records }));
    expect((await fs.stat(file)).size).toBeGreaterThan(2 * 1024 * 1024);
    const hint = await editHintFor({
      projectRoot: root,
      target: 'src/a.js',
      config: { memoryV2: { eligibility: { stage: 'default' } } },
      deps: { loadEditGraph: async () => null, neighboursOf: () => null },
    });
    expect(hint.memoryIds).toEqual(['record:mem_target000000']);
  });
});
