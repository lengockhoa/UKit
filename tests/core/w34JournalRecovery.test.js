import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { pruneObsoleteManagedPaths } from '../../src/core/runInstallPipeline.js';
import { InstallJournal, readJournal, describeInterruption, journalPathFor, recordGlobalRollback } from '../../src/core/installJournal.js';

let root; let meta; let warns;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const A = '.claude/skills/old-a/SKILL.md';
const B = '.claude/skills/old-b/SKILL.md';
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-w34-jr-'));
  meta = path.join(root, '.claude/ukit/.ukit/install.json');
  warns = [];
  vi.spyOn(console, 'warn').mockImplementation((m) => warns.push(String(m)));
});
afterEach(async () => { delete process.env.UKIT_TEST_FAULT_AT; vi.restoreAllMocks(); await fs.rm(root, { recursive: true, force: true }); });

const put = async (rel, c) => { const a = path.join(root, rel); await fs.mkdir(path.dirname(a), { recursive: true }); await fs.writeFile(a, c); return a; };
const exists = (rel) => fs.access(path.join(root, rel)).then(() => true, () => false);
const prune = (files, journal, backupRoot = path.join(root, 'bk')) => pruneObsoleteManagedPaths({
  installMetaData: { tool: 'ukit', files }, projectRoot: root, managedRelativePaths: new Set(), backupRoot, journal,
});

describe('removals go through the journal and a restore point', () => {
  // V5-11 #82
  it('a prune writes a backup and a journal intent before unlinking, and refuses to delete without a restore point', async () => {
    await put(A, 'a-orig');
    const j = new InstallJournal(meta);
    await j.begin({ version: '5.0.0', planned: [] });
    const refused = await prune([{ p: A, h: sha('a-orig') }], j, null);
    expect(refused.removed).toBe(0);
    expect(await exists(A)).toBe(true);
    expect(warns.join('\n')).toMatch(/refusing to delete a managed file without a restore point/);
    expect((await readJournal(meta)).pruned).toEqual([]);
    const r = await prune([{ p: A, h: sha('a-orig') }], j);
    expect(r.paths).toEqual([A]);
    const backups = await fs.readdir(path.join(root, 'bk', '.claude/skills/old-a'));
    expect(backups).toHaveLength(1);
    expect(await fs.readFile(path.join(root, 'bk', '.claude/skills/old-a', backups[0]), 'utf8')).toBe('a-orig');
    expect((await readJournal(meta)).pruned).toEqual([{ p: A, h: sha('a-orig'), done: true }]);
  });
});

describe('interruption checkpoints are durable and attributable', () => {
  // V5-11 #91
  it('each checkpoint persists phase, version, start time, planned writes and prune entries before the next effect', async () => {
    const j = new InstallJournal(meta);
    process.env.UKIT_TEST_FAULT_AT = 'apply';
    await j.begin({ version: '5.0.0', planned: ['CLAUDE.md', '.claude/settings.json'] });
    await expect(j.phase('apply')).rejects.toThrow('UKIT_TEST_FAULT: interrupted at apply');
    const disk = await readJournal(meta);
    expect(disk).toMatchObject({ status: 'in-progress', phase: 'apply', version: '5.0.0', planned: ['CLAUDE.md', '.claude/settings.json'] });
    expect(Number.isNaN(Date.parse(disk.startedAt))).toBe(false);
    const d = describeInterruption(disk);
    expect(d).toEqual({ interrupted: true, phase: 'apply', startedAt: disk.startedAt, version: '5.0.0', plannedWrites: 2, prunedPaths: [] });
  });

  // V5-11 #90
  it('prunes done by an earlier interrupted run stay attributed across two further interruptions', async () => {
    const run1 = new InstallJournal(meta);
    await run1.begin({ version: '5.0.0', planned: [] });
    await run1.pruneIntent(A, sha('a'));
    await run1.pruneDone(A);
    await run1.pruneIntent(B, sha('b')); // killed before unlink completed
    const run2 = new InstallJournal(meta, await readJournal(meta));
    await run2.begin({ version: '5.0.1', planned: [] });
    const run3 = new InstallJournal(meta, await readJournal(meta));
    await run3.begin({ version: '5.0.2', planned: [] });
    const disk = await readJournal(meta);
    expect(disk.version).toBe('5.0.2');
    expect(disk.pruned).toEqual([{ p: A, h: sha('a'), done: true }]);
    expect(run3.alreadyPruned.has(A)).toBe(true);
    expect(run3.alreadyPruned.has(B)).toBe(false);
    expect(describeInterruption(disk).prunedPaths).toEqual([A]);
  });

  // V5-11 #88
  it('recovery keeps the failure semantics: an unfinished intent is retried only through the hash gate, a done one never again', async () => {
    const crashed = new InstallJournal(meta);
    await crashed.begin({ version: '5.0.0', planned: [] });
    await crashed.pruneIntent(A, sha('a'));
    await crashed.pruneDone(A);
    await crashed.pruneIntent(B, sha('b'));
    await put(A, 'a'); // owner recreated A with identical bytes
    await put(B, 'b'); // B was not removed yet: still UKit bytes
    const resumed = new InstallJournal(meta, await readJournal(meta));
    await resumed.begin({ version: '5.0.0', planned: [] });
    const r = await prune([{ p: A, h: sha('a') }, { p: B, h: sha('b') }], resumed);
    expect(r.paths).toEqual([B]);
    expect(await exists(A)).toBe(true);
    expect(await exists(B)).toBe(false);
  });

  // V5-11 #97
  it('a completed run leaves no journal, so the next run does not treat unchanged state as interrupted', async () => {
    const j = new InstallJournal(meta);
    await j.begin({ version: '5.0.0', planned: ['x'] });
    await j.pruneIntent(A, null);
    await j.pruneDone(A);
    await j.complete();
    await expect(fs.access(journalPathFor(meta))).rejects.toThrow();
    const next = new InstallJournal(meta, await readJournal(meta));
    expect(next.alreadyPruned.size).toBe(0);
    expect(describeInterruption(await readJournal(meta))).toBeNull();
  });

  // V5-11 #95
  it('an unreadable journal keeps a clear interrupted status with unknown phase instead of blocking or passing as clean', async () => {
    await fs.mkdir(path.dirname(journalPathFor(meta)), { recursive: true });
    await fs.writeFile(journalPathFor(meta), '\u0000garbage');
    const j = await readJournal(meta);
    expect(j).toMatchObject({ corrupt: true, status: 'in-progress' });
    expect(describeInterruption(j)).toEqual({ interrupted: true, phase: 'unknown', startedAt: null, version: null, plannedWrites: 0, prunedPaths: [] });
    expect(new InstallJournal(meta, j).alreadyPruned.size).toBe(0);
  });

  // V5-11 #91
  it('a global rollback record never masks a still-interrupted install', async () => {
    const j = new InstallJournal(meta);
    await j.begin({ version: '5.0.1', planned: [] });
    await recordGlobalRollback(meta, { from: '5.0.1', to: '5.0.0', ok: true });
    const disk = await readJournal(meta);
    expect(disk.status).toBe('in-progress');
    expect(describeInterruption(disk)).toMatchObject({ interrupted: true, version: '5.0.1' });
    expect(disk.globalRollback).toMatchObject({ from: '5.0.1', to: '5.0.0', ok: true });
  });
});
