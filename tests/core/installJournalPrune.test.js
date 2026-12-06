import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';
import { InstallJournal, readJournal, describeInterruption, journalPathFor } from '../../src/core/installJournal.js';

let root; let meta;
const sha = (s) => createHash('sha256').update(s).digest('hex');
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-m5-jr-'));
  meta = path.join(root, '.claude/ukit/.ukit/install.json');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });

const put = async (rel, c) => { const a = path.join(root, rel); await fs.mkdir(path.dirname(a), { recursive: true }); await fs.writeFile(a, c); return a; };
const prune = (installMetaData, journal) => pruneObsoleteManagedPaths({
  installMetaData: { tool: 'ukit', ...installMetaData }, projectRoot: root,
  managedRelativePaths: new Set(), backupRoot: path.join(root, 'bk'), journal,
});
const REL = '.claude/skills/old/SKILL.md';

describe('M5-S3 tombstoned paths in prune', () => {
  it('never deletes an owner-recreated file at a tombstoned path, even with matching hash', async () => {
    const abs = await put(REL, 'orig');
    const r = await prune({ files: [{ p: REL, t: 'f', h: sha('orig') }], tombstones: [{ p: REL, h: sha('orig'), v: '1', t: 't' }] });
    expect(r.removed).toBe(0);
    expect(await fs.readFile(abs, 'utf8')).toBe('orig');
  });
});

describe('M5-S4 journal', () => {
  it('write-ahead: intent persisted, then complete removes the journal', async () => {
    const j = new InstallJournal(meta);
    await j.begin({ version: '1', planned: ['a'] });
    const onDisk = await readJournal(meta);
    expect(onDisk.status).toBe('in-progress');
    expect(describeInterruption(onDisk)).toMatchObject({ interrupted: true, plannedWrites: 1 });
    await j.complete();
    expect(await readJournal(meta)).toBeNull();
  });
  it('no leftover journal => no interruption', () => {
    expect(describeInterruption(null)).toBeNull();
    expect(describeInterruption({ status: 'complete' })).toBeNull();
  });
  it('prune records intent+done in the journal', async () => {
    await put(REL, 'orig');
    const j = new InstallJournal(meta);
    await j.begin({ version: '1', planned: [] });
    const r = await prune({ files: [{ p: REL, t: 'f', h: sha('orig') }] }, j);
    expect(r.removed).toBe(1);
    expect((await readJournal(meta)).pruned).toEqual([{ p: REL, h: sha('orig'), done: true }]);
  });
  it('resume never re-deletes a path a crashed run already pruned (owner recreated it)', async () => {
    const crashed = new InstallJournal(meta);
    await crashed.begin({ version: '1', planned: [] });
    await crashed.pruneIntent(REL, sha('orig'));
    await crashed.pruneDone(REL);
    const leftover = await readJournal(meta);
    const abs = await put(REL, 'orig');
    const resumed = new InstallJournal(meta, leftover);
    await resumed.begin({ version: '2', planned: [] });
    const r = await prune({ files: [{ p: REL, t: 'f', h: sha('orig') }] }, resumed);
    expect(r.removed).toBe(0);
    expect(await fs.readFile(abs, 'utf8')).toBe('orig');
    expect((await readJournal(meta)).pruned.map((e) => e.p)).toEqual([REL]);
  });
  it('un-done intent (crash mid-unlink) is retried but still hash-gated', async () => {
    const crashed = new InstallJournal(meta);
    await crashed.begin({ version: '1', planned: [] });
    await crashed.pruneIntent(REL, sha('orig'));
    const leftover = await readJournal(meta);
    const abs = await put(REL, 'owner edit');
    const resumed = new InstallJournal(meta, leftover);
    await resumed.begin({ version: '2', planned: [] });
    const r = await prune({ files: [{ p: REL, t: 'f', h: sha('orig') }] }, resumed);
    expect(r.removed).toBe(0);
    expect(await fs.readFile(abs, 'utf8')).toBe('owner edit');
  });
  it('corrupt journal reads as interrupted, not a crash', async () => {
    await fs.mkdir(path.dirname(journalPathFor(meta)), { recursive: true });
    await fs.writeFile(journalPathFor(meta), '{nope');
    expect(describeInterruption(await readJournal(meta))).toMatchObject({ interrupted: true, phase: 'unknown' });
  });
});
