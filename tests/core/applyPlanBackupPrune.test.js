import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pruneOldBackups, BACKUP_MAX_FILES } from '../../src/core/applyPlan.js';

// TASK-067 — BUG-C22-19: every `overwrite_with_backup` write appended a
// timestamped `.bak` under `.claude/ukit/.ukit/backups/` and no code path ever
// removed them (239 live files at census). The writer path now carries a
// bounded, amortized pruner: keep the newest N and nothing older than the TTL.

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c22-backups-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function seedBak(relDir, name, ageMs) {
  const dir = relDir ? path.join(tmpDir, relDir) : tmpDir;
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.bak`);
  await fs.writeFile(file, 'SECRET-CONTENTS-SHOULD-STAY-ON-DISK');
  const past = new Date(Date.now() - ageMs);
  await fs.utimes(file, past, past);
  return file;
}

describe('BUG-C22-19 pruneOldBackups bounds .claude/ukit/.ukit/backups/', () => {
  it('prunes files beyond the count cap, keeping the newest', async () => {
    const now = Date.now();
    // 120 files: 110 fresh + 10 stale. Cap at 100 → only the newest 100 survive.
    for (let i = 0; i < 110; i += 1) {
      await seedBak('', `fresh-${String(i).padStart(3, '0')}.${i}`, (110 - i) * 1000);
    }
    for (let i = 0; i < 10; i += 1) {
      await seedBak('', `stale-${i}`, 10 * 24 * 60 * 60 * 1000);
    }

    const result = await pruneOldBackups(tmpDir, { maxFiles: 100, maxAgeMs: 30 * 24 * 60 * 60 * 1000, now });

    const remaining = (await fs.readdir(tmpDir)).filter((n) => n.endsWith('.bak'));
    expect(remaining.length).toBeLessThanOrEqual(100);
    expect(result.removed).toBe(20);
    // Newest survive (fresh-109 was seeded 1s old; fresh-000 was 110s old).
    expect(remaining).toContain('fresh-109.109.bak');
    expect(remaining).not.toContain('fresh-000.0.bak');
  });

  it('prunes files older than the age bound even under the count cap', async () => {
    const old = 40 * 24 * 60 * 60 * 1000;
    const fresh = 1 * 24 * 60 * 60 * 1000;
    await seedBak('', 'ancient', old);
    await seedBak('', 'recent', fresh);

    const result = await pruneOldBackups(tmpDir, { maxFiles: 10, maxAgeMs: 30 * 24 * 60 * 60 * 1000 });

    expect(result.removed).toBe(1);
    const remaining = await fs.readdir(tmpDir);
    expect(remaining).toEqual(['recent.bak']);
  });

  it('reaches nested relPath dirs (backup layout mirrors project paths)', async () => {
    await seedBak('.claude', 'settings.json.old', 40 * 24 * 60 * 60 * 1000);
    const result = await pruneOldBackups(tmpDir, { maxFiles: 10, maxAgeMs: 30 * 24 * 60 * 60 * 1000 });
    expect(result.removed).toBe(1);
    await expect(fs.readdir(path.join(tmpDir, '.claude'))).resolves.toEqual([]);
  });

  it('tolerates a missing backups dir (fresh install)', async () => {
    const missing = path.join(tmpDir, 'nope');
    const result = await pruneOldBackups(missing);
    expect(result).toEqual({ scanned: 0, removed: 0 });
  });

  it('non-.bak files are never touched', async () => {
    await fs.writeFile(path.join(tmpDir, 'keep.txt'), 'user file');
    await seedBak('', 'ancient', 40 * 24 * 60 * 60 * 1000);
    await pruneOldBackups(tmpDir, { maxFiles: 0, maxAgeMs: 0 });
    const remaining = await fs.readdir(tmpDir);
    expect(remaining).toEqual(['keep.txt']);
  });

  it('protected same-run backups survive the cap even when over maxFiles (CI real-v3-upgrade regression 2026-12-21)', async () => {
    // CI regression shape: a v3→candidate update replaced >BACKUP_MAX_FILES files,
    // all .baks landed within the same few ms, mtime ties made the newest-first
    // sort arbitrary, and the prune deleted the just-written CLAUDE.md backup.
    // Deterministic here: the protected file is the OLDEST (sorts last, so it is
    // definitely in the over-count removal set) and must still survive.
    const others = [];
    for (let i = 0; i < 3; i += 1) {
      others.push(await seedBak('', `fresh-${i}`, i * 10));
    }
    const protectedOne = await seedBak('', 'CLAUDE.md.1797860460970', 60 * 1000); // oldest → sorts last
    const result = await pruneOldBackups(tmpDir, { maxFiles: 2, maxAgeMs: 30 * 24 * 60 * 60 * 1000, protect: new Set([path.resolve(protectedOne)]) });
    expect(result.removed).toBe(1); // fresh-2 (over-cap, non-protected) is pruned; the protected oldest is not
    const remaining = new Set(await fs.readdir(tmpDir));
    expect(remaining.has('CLAUDE.md.1797860460970.bak')).toBe(true);
    expect(remaining.size).toBe(3); // 2 newest fresh kept + protected (over cap by design)
  });

  it('the backup of an owner-edited file outlives the count cap of later installs, but not the age bound', async () => {
    const mine = await seedBak('.claude/skills/next-step', 'SKILL.md.1.edited', 60_000);
    const old = await seedBak('.claude/skills/next-step', 'SKILL.md.0.edited', 40 * 24 * 60 * 60 * 1000);
    for (let i = 0; i < 12; i += 1) await seedBak('', `ukit-own-${i}`, 1000);
    await pruneOldBackups(tmpDir, { maxFiles: 5 });
    const left = await fs.readdir(tmpDir);
    expect(left.filter((n) => n.startsWith('ukit-own-'))).toHaveLength(5);
    await expect(fs.access(mine)).resolves.toBeUndefined();
    await expect(fs.access(old)).rejects.toThrow();
  });

  it('default cap constant is the documented bound', () => {
    expect(BACKUP_MAX_FILES).toBe(100);
  });
});
