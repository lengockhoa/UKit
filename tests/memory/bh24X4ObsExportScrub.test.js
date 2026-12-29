import fs from 'fs-extra';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exportMemory } from '../../src/core/memory/store.js';
import { addRecord } from '../../src/core/memory/storeV2.js';

const made = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => fs.remove(dir)));
});

const key = ['pass', 'word'].join('');
const value = ['hun', 'ter2xyz'].join('');

describe('ukit memory export hides what the write gate lets through', () => {
  it('masks short password values and writes the home folder as ~', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-export-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-export-home-'));
    made.push(root, homeDir);
    const texts = [
      `the dev db uses ${key}=${value}`,
      `DB_${key.toUpperCase()}="${value} more" in .env`,
      `notes live in ${homeDir}/clients/acme.md`,
      `pass ${key}=process.env.DB_PW to connect`,
      `${homeDir}-old is another folder`,
    ];
    for (const text of texts) {
      await addRecord(root, { type: 'procedure', scope: 'repo', text, createdBy: 'test', projectId: 'demo' }, { homeDir });
    }

    const data = await exportMemory(root, { homeDir });

    expect(data.otherRecords.map((record) => record.text).sort()).toEqual([
      `the dev db uses ${key}=[REDACTED:password]`,
      `DB_${key.toUpperCase()}=[REDACTED:password] in .env`,
      'notes live in ~/clients/acme.md',
      `pass ${key}=process.env.DB_PW to connect`,
      `${homeDir}-old is another folder`,
    ].sort());
  });
});
