import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportMemory, proposePatternCandidate } from '../../src/core/memory/store.js';
import { addRecord } from '../../src/core/memory/storeV2.js';

const made = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function project() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'x2-export-'));
  const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'x2-export-home-'));
  made.push(root, homeDir);
  return { root, homeDir };
}

describe('ukit memory export', () => {
  it('lists the records the user/project/session shape has no place for', async () => {
    const { root, homeDir } = await project();
    await proposePatternCandidate(root, 'demo', { text: 'run the migration before seeding' }, { homeDir });
    await addRecord(root, { type: 'derived_fact', scope: 'repo', text: 'the updater verifies signatures', provenance: 'tech-intel:abc', createdBy: 'tech-intel' }, { homeDir });
    await addRecord(root, { type: 'procedure', scope: 'repo', text: 'rebuild the index then restart', createdBy: 'test', projectId: 'demo' }, { homeDir });
    await addRecord(root, { type: 'project_rule', scope: 'repo', text: 'use yarn', createdBy: 'test', projectId: 'demo' }, { homeDir });

    const data = await exportMemory(root, { homeDir });

    expect(data.otherRecords.map((record) => record.text).sort()).toEqual([
      'rebuild the index then restart',
      'run the migration before seeding',
      'the updater verifies signatures',
    ]);
  });

  it('lists a candidate that is held for review', async () => {
    const { root, homeDir } = await project();
    await addRecord(root, { type: 'project_rule', scope: 'repo', text: 'always use tabs for indentation in source', createdBy: 'test', projectId: 'demo' }, { homeDir });
    await proposePatternCandidate(root, 'demo', { text: 'always use tabs for indentation in source' }, { homeDir });

    const data = await exportMemory(root, { homeDir });

    expect(data.otherRecords.map((record) => record.text)).toContain('always use tabs for indentation in source');
  });

  it('adds no list when every record has its place', async () => {
    const { root, homeDir } = await project();
    await addRecord(root, { type: 'project_rule', scope: 'repo', text: 'use yarn', createdBy: 'test', projectId: 'demo' }, { homeDir });

    const data = await exportMemory(root, { homeDir });

    expect(Object.keys(data)).toEqual(['user', 'projects', 'sessions']);
  });
});
