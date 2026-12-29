import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runMemory } from '../../src/cli/commands/memory.js';
import { exportMemory, listPendingPatternCandidates } from '../../src/core/memory/store.js';
import { addRecord } from '../../src/core/memory/storeV2.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

const made = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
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

describe('ukit memory export leaves prose and other paths alone', () => {
  it('masks colon, JSON and unclosed values, not calls, plain words or a path inside another', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-export-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-export-home-'));
    made.push(root, homeDir);
    const texts = [
      `${key} = getPassword() in login`,
      `the form says ${key}: required`,
      `db ${key}: ${value}`,
      `{"${key}":"${value}"} is the fixture`,
      `local ${key}="${value} and on`,
      `served from /srv${homeDir}/app`,
      `copied /tmp/a,${homeDir}/b`,
      `[a /tmp/x](${homeDir}/y)`,
    ];
    for (const text of texts) {
      await addRecord(root, { type: 'procedure', scope: 'repo', text, createdBy: 'test', projectId: 'demo' }, { homeDir });
    }

    const data = await exportMemory(root, { homeDir });

    expect(data.otherRecords.map((record) => record.text).sort()).toEqual([
      `${key} = getPassword() in login`,
      `the form says ${key}: required`,
      `db ${key}: [REDACTED:password]`,
      `{"${key}":[REDACTED:password]} is the fixture`,
      `local ${key}=[REDACTED:password]`,
      `served from /srv${homeDir}/app`,
      'copied /tmp/a,~/b',
      '[a /tmp/x](~/y)',
    ].sort());
  });
});

describe('ukit memory propose after the export is scrubbed', () => {
  it('masks a password of many megabytes in an old user memory file', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-large-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-large-home-'));
    made.push(root, homeDir);
    const { userMemoryPath } = buildRuntimePaths(root);
    const rules = [`${key}=${'a1'.repeat(4 * 1024 * 1024)}`];
    await fs.mkdir(path.dirname(userMemoryPath), { recursive: true });
    await fs.writeFile(userMemoryPath, JSON.stringify({ preferences: {}, rules }));

    const data = await exportMemory(root, { homeDir });

    expect(data.user.rules).toEqual([`${key}=[REDACTED:password]`]);
  });

  it('still sees an approved note with a home path as a duplicate', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-propose-'));
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'x4-propose-home-'));
    made.push(root, homeDir);
    await fs.mkdir(path.join(root, '.ukit'), { recursive: true });
    const text = `always read the deploy notes in ${homeDir}/work/clients/acme/deploy.md first`;
    const run = (...argv) => runMemory({ projectRoot: root, homeDir, argv: [...argv, '--project', 'demo'] });
    const exitCode = process.exitCode;
    try {
      await run('propose', text);
      const [candidate] = await listPendingPatternCandidates(root, 'demo', { homeDir });
      await run('approve', candidate.id);
      await run('propose', text);

      expect(process.exitCode).toBe(1);
      expect(await listPendingPatternCandidates(root, 'demo', { homeDir })).toEqual([]);
    } finally {
      process.exitCode = exitCode;
    }
  });
});
