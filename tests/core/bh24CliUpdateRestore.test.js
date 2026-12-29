import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../src/core/updateSafety.js';
import { describeInterruption, journalPathFor, readJournal } from '../../src/core/installJournal.js';

const created = [];

afterEach(async () => {
  while (created.length) await fs.rm(created.pop(), { recursive: true, force: true });
});

const failedRun = (controllerPid) => ({
  schemaVersion: 1, status: 'in-progress', phase: 'apply', pruned: [], planned: [],
  operation: { id: 'update-0000aaaa', kind: 'update', controllerPid, pid: controllerPid + 1 },
});

// A project whose refresh failed after the snapshot, then restored.
async function restoreAfter({ before = null, controllerPid = process.pid } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24cli-'));
  created.push(root);
  const ledger = path.join(root, '.claude', 'ukit', '.ukit', 'install.json');
  await fs.mkdir(path.dirname(ledger), { recursive: true });
  await fs.writeFile(ledger, JSON.stringify({ tool: 'ukit', files: [] }));
  if (before) await fs.writeFile(journalPathFor(ledger), JSON.stringify(before));
  const { dir } = await createUpdateSnapshot({ projectRoot: root });
  await fs.writeFile(journalPathFor(ledger), JSON.stringify(failedRun(controllerPid)));
  const result = await restoreUpdateSnapshot({ projectRoot: root, snapshotDir: dir });
  const journal = await readJournal(ledger);
  return { result, journal, interruption: describeInterruption(journal) };
}

describe('update snapshot restore and the install journal', () => {
  it('no longer reports the rolled-back refresh as an unfinished install', async () => {
    const { result, journal, interruption } = await restoreAfter();
    expect(journal).toMatchObject({ status: 'in-progress', phase: 'apply', restored: true });
    expect(result.ok).toBe(true);
    expect(interruption).toBe(null);
  });

  it('keeps an interruption that was there before the update', async () => {
    const { interruption } = await restoreAfter({ before: failedRun(1) });
    expect(interruption.phase).toBe('apply');
  });

  it('keeps the journal of another run', async () => {
    const { interruption } = await restoreAfter({ controllerPid: process.pid + 7 });
    expect(interruption.phase).toBe('apply');
  });
});
