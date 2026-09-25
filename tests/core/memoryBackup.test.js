import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { readRecordStore } from '../../src/core/memory/recordStore.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';
import { buildUserPaths } from '../../src/core/userPaths.js';
import {
  createBackup,
  restoreBackup,
  diagnoseStore,
} from '../../src/core/memory/storeBackup.js';

let projectRoot;
let homeDir;
const paths = () => buildRuntimePaths(projectRoot);
const projectTarget = () => ({ kind: 'project', projectRoot });

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2));
}

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function addRecord(text) {
  const res = await mutateMemory(projectTarget(), {
    op: 'add',
    payload: { type: 'project_rule', scope: 'repo', text, createdBy: 'tester' },
  });
  expect(res.status).toBe('ok');
  return res.record;
}

async function hashTree(dir) {
  const out = {};
  async function walk(d) {
    let entries = [];
    try {
      entries = await fs.readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else out[p] = crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
    }
  }
  await walk(dir);
  return out;
}

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-backup-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-home-'));
  await writeJson(paths().configPath, { memoryV2: { autoMigrate: false } });
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('storeBackup — backup/restore/diagnose (M04-J1c)', () => {
  it('case 1: backup → wipe → restore roundtrip; manifest sha256 matches copied file', async () => {
    await addRecord('alpha rule');
    await addRecord('beta rule');

    const { backupDir, manifest } = await createBackup({ projectRoot });
    expect(manifest.version).toBe(1);
    const entry = manifest.stores.find((s) => s.kind === 'project');
    expect(entry.recordCount).toBe(2);
    const copied = await fs.readFile(path.join(backupDir, entry.file));
    expect(crypto.createHash('sha256').update(copied).digest('hex')).toBe(entry.sha256);

    await fs.rm(paths().memoryV2RecordsPath, { force: true });
    const res = await restoreBackup(backupDir, { projectRoot });
    expect(res.restored).toBe(2);
    const doc = await readRecordStore(paths().memoryV2RecordsPath);
    expect(doc.records.map((r) => r.text).sort()).toEqual(['alpha rule', 'beta rule']);
  });

  it('case 2: record purged after backup stays purged after restore (tombstone precedence)', async () => {
    const rec = await addRecord('purge me');
    const { backupDir } = await createBackup({ projectRoot });
    const purged = await mutateMemory(projectTarget(), {
      op: 'purge', payload: { id: rec.id },
    });
    expect(purged.status).toBe('ok');

    const res = await restoreBackup(backupDir, { projectRoot });
    expect(res.restored).toBe(0);
    const doc = await readRecordStore(paths().memoryV2RecordsPath);
    expect(doc.records.find((r) => r.id === rec.id)).toBeUndefined();
    expect(doc.records.find((r) => r.text === 'purge me')).toBeUndefined();
  });

  it('case 3: restore onto corrupt records.json quarantines first, then merges', async () => {
    await addRecord('survivor');
    const { backupDir } = await createBackup({ projectRoot });
    await fs.mkdir(paths().memoryV2Dir, { recursive: true });
    await fs.writeFile(paths().memoryV2RecordsPath, '{not json!!!');

    const res = await restoreBackup(backupDir, { projectRoot });
    expect(res.restored).toBe(1);
    const quarantineDir = path.join(paths().memoryV2Dir, 'quarantine');
    const quarantined = await fs.readdir(quarantineDir);
    expect(quarantined.length).toBeGreaterThan(0);
    const doc = await readRecordStore(paths().memoryV2RecordsPath);
    expect(doc.records.map((r) => r.text)).toEqual(['survivor']);
  });

  it('case 4: restoring the same backup twice is idempotent', async () => {
    await addRecord('once only');
    const { backupDir } = await createBackup({ projectRoot });
    await fs.rm(paths().memoryV2RecordsPath, { force: true });

    const first = await restoreBackup(backupDir, { projectRoot });
    expect(first.restored).toBe(1);
    const afterFirst = await fs.readFile(paths().memoryV2RecordsPath);
    const second = await restoreBackup(backupDir, { projectRoot });
    expect(second.restored).toBe(0);
    expect(second.plan.find((p) => p.kind === 'project').action).toBe('noop');
    const afterSecond = await fs.readFile(paths().memoryV2RecordsPath);
    expect(afterSecond.equals(afterFirst)).toBe(true);
  });

  it('case 5: dry-run returns a plan and writes nothing', async () => {
    await addRecord('dry run record');
    const { backupDir } = await createBackup({ projectRoot });
    await fs.rm(paths().memoryV2RecordsPath, { force: true });
    const before = await hashTree(paths().memoryRoot);

    const res = await restoreBackup(backupDir, { projectRoot, dryRun: true });
    expect(res.plan.length).toBeGreaterThan(0);
    expect(res.plan.find((p) => p.kind === 'project').action).toBe('dry-run');
    expect(await hashTree(paths().memoryRoot)).toEqual(before);
    expect(await pathExists(paths().memoryV2RecordsPath)).toBe(false);
  });

  it('case 6: malformed backup file is skipped in the plan, never written, never throws', async () => {
    await addRecord('keep me');
    const { backupDir, manifest } = await createBackup({ projectRoot });
    const entry = manifest.stores.find((s) => s.kind === 'project');
    await fs.writeFile(path.join(backupDir, entry.file), 'sabotaged bytes');
    await fs.rm(paths().memoryV2RecordsPath, { force: true });

    const res = await restoreBackup(backupDir, { projectRoot });
    const planEntry = res.plan.find((p) => p.kind === 'project');
    expect(planEntry.action).toBe('skip');
    expect(await pathExists(paths().memoryV2RecordsPath)).toBe(false);
  });

  it('case 7: diagnoseStore reports typed states + counts + quarantine + hint, read-only', async () => {
    // missing
    const missing = await diagnoseStore({ projectRoot });
    const mProj = missing.stores.find((s) => s.kind === 'project');
    expect(mProj.state).toBe('missing');
    expect(mProj.hint).toBeTruthy();

    // ok
    await addRecord('diag record');
    const ok = await diagnoseStore({ projectRoot });
    const oProj = ok.stores.find((s) => s.kind === 'project');
    expect(oProj.state).toBe('ok');
    expect(oProj.recordCount).toBe(1);
    expect(oProj.generation).toBeGreaterThan(0);

    // corrupt — diagnose must not mutate (no quarantine created by diagnose)
    await fs.writeFile(paths().memoryV2RecordsPath, '###corrupt###');
    const before = await hashTree(paths().memoryRoot);
    const bad = await diagnoseStore({ projectRoot });
    const bProj = bad.stores.find((s) => s.kind === 'project');
    expect(bProj.state).toBe('corrupt');
    expect(bProj.hint).toBeTruthy();
    expect(await hashTree(paths().memoryRoot)).toEqual(before);

    // user store included when homeDir given
    const withUser = await diagnoseStore({ projectRoot, homeDir });
    expect(withUser.stores.find((s) => s.kind === 'user').state).toBe('missing');
  });

  it('case 8: backup copies are mode 0600', async () => {
    await addRecord('secret-ish');
    const { backupDir, manifest } = await createBackup({ projectRoot });
    const entry = manifest.stores.find((s) => s.kind === 'project');
    const stat = await fs.stat(path.join(backupDir, entry.file));
    expect(stat.mode & 0o777).toBe(0o600);
  });

  it('extra: includeUser backs up the user store too', async () => {
    const userPaths = buildUserPaths({ homeDir });
    const userAdd = await mutateMemory({ kind: 'user', homeDir }, {
      op: 'add',
      payload: { type: 'derived_fact', scope: 'user', text: 'likes tabs', createdBy: 'tester' },
    });
    expect(userAdd.status).toBe('ok');
    const { manifest } = await createBackup({ projectRoot, homeDir, includeUser: true });
    const userEntry = manifest.stores.find((s) => s.kind === 'user');
    expect(userEntry.recordCount).toBe(1);
    expect(userPaths.memoryV2RecordsPath).toBeTruthy();
  });
});
