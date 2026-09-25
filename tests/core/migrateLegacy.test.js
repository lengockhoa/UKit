import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  cleanupLegacyPaths,
  migrateLegacyRuntimeRoot,
} from '../../src/core/migrateLegacy.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-migrate-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function createFile(relPath) {
  const full = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, 'content');
  return full;
}

async function createDir(relPath) {
  const full = path.join(tmpDir, relPath);
  await fs.mkdir(full, { recursive: true });
  return full;
}

async function exists(relPath) {
  try {
    await fs.access(path.join(tmpDir, relPath));
    return true;
  } catch {
    return false;
  }
}

describe('migrateLegacyRuntimeRoot', () => {
  it('moves the legacy runtime root from ukit/ to .ukit/ when target paths are free', async () => {
    await createFile('ukit/README.md');
    await createFile('ukit/storage/config.json');
    await createFile('ukit/storage/cache/output-history.json');

    const result = await migrateLegacyRuntimeRoot(tmpDir);

    expect(result).toEqual({ migrated: true, moved: 2, skipped: 0 });
    expect(await exists('.ukit/README.md')).toBe(true);
    expect(await exists('.ukit/storage/config.json')).toBe(true);
    expect(await exists('.ukit/storage/cache/output-history.json')).toBe(true);
    expect(await exists('ukit')).toBe(false);
  });

  it('preserves unknown files under legacy ukit/ while still moving runtime entries', async () => {
    await createFile('ukit/README.md');
    await createFile('ukit/storage/config.json');
    await createFile('ukit/custom-notes.txt');

    const result = await migrateLegacyRuntimeRoot(tmpDir);

    expect(result).toEqual({ migrated: true, moved: 2, skipped: 0 });
    expect(await exists('.ukit/README.md')).toBe(true);
    expect(await exists('.ukit/storage/config.json')).toBe(true);
    expect(await exists('ukit/custom-notes.txt')).toBe(true);
    expect(await exists('ukit')).toBe(true);
  });

  it('does not overwrite existing .ukit runtime entries', async () => {
    await createFile('ukit/README.md');
    await createFile('ukit/storage/config.json');
    await createFile('.ukit/README.md');
    await createFile('.ukit/storage/config.json');

    const result = await migrateLegacyRuntimeRoot(tmpDir);

    expect(result).toEqual({ migrated: false, moved: 0, skipped: 2 });
    expect(await exists('ukit/README.md')).toBe(true);
    expect(await exists('ukit/storage/config.json')).toBe(true);
    expect(await exists('.ukit/README.md')).toBe(true);
    expect(await exists('.ukit/storage/config.json')).toBe(true);
  });
});

describe('cleanupLegacyPaths', () => {
  it('removes legacy ukit/ sub-paths when they exist', async () => {
    await createFile('ukit/scripts/setup-mcp.sh');
    await createFile('ukit/.env.example');
    await createFile('ukit/.ukit/install.json');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit/scripts/setup-mcp.sh')).toBe(false);
    expect(await exists('ukit/.env.example')).toBe(false);
    expect(await exists('ukit/.ukit')).toBe(false);
  });

  it('removes ukit/ root when empty after clearing known sub-paths', async () => {
    await createFile('ukit/scripts/setup-mcp.sh');
    await createFile('ukit/.env.example');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit')).toBe(false);
  });

  it('DOES NOT remove ukit/ when it contains user files (P0 safety)', async () => {
    await createFile('ukit/scripts/setup-mcp.sh');    // UKit-owned, removed
    await createFile('ukit/mcp/custom.txt');        // User file, must survive
    await createFile('ukit/my-notes.txt');           // User file, must survive

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit/scripts/setup-mcp.sh')).toBe(false);
    expect(await exists('ukit/mcp/custom.txt')).toBe(true);
    expect(await exists('ukit/my-notes.txt')).toBe(true);
    expect(await exists('ukit')).toBe(true);
  });

  it('P0: preserves unknown ukit directories with user content', async () => {
    await createFile('ukit/mcp/server.py');
    await createFile('ukit/mcp/notes.txt'); // user file, should remain

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit/mcp')).toBe(true);
    expect(await exists('ukit/mcp/notes.txt')).toBe(true);
    expect(await exists('ukit/scripts/setup-mcp.sh')).toBe(false);
  });

  it('is safe when ukit/ does not exist', async () => {
    await expect(cleanupLegacyPaths(tmpDir)).resolves.not.toThrow();
  });

  it('removes legacy flat-file skill paths', async () => {
    await createFile('.claude/skills/delivery.md');
    await createFile('.claude/skills/frontend.md');
    await createFile('.claude/skills/backend-api.md');
    await createFile('.claude/skills/postgres.md');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('.claude/skills/delivery.md')).toBe(false);
    expect(await exists('.claude/skills/frontend.md')).toBe(false);
    expect(await exists('.claude/skills/backend-api.md')).toBe(false);
    expect(await exists('.claude/skills/postgres.md')).toBe(false);
  });

  it('P0: does NOT remove AGENT.md (cannot distinguish UKit-generated from user-owned)', async () => {
    await createFile('AGENT.md');

    await cleanupLegacyPaths(tmpDir);

    // AGENT.md must survive — deleting it unconditionally is P0 data loss.
    expect(await exists('AGENT.md')).toBe(true);
  });

  it('P0: does not remove user files inside ukit/scripts/', async () => {
    await createFile('ukit/scripts/custom.sh'); // user-owned, must survive
    await createFile('ukit/scripts/setup-mcp.sh'); // UKit-owned, should be removed

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit/scripts/setup-mcp.sh')).toBe(false);
    expect(await exists('ukit/scripts/custom.sh')).toBe(true);
  });

  it('P0: does not remove user files inside legacy ukit/.ukit/', async () => {
    await createFile('ukit/.ukit/install.json'); // legacy UKit-owned
    await createFile('ukit/.ukit/custom-state.json'); // user-owned, must survive

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit/.ukit/install.json')).toBe(false);
    expect(await exists('ukit/.ukit/custom-state.json')).toBe(true);
    expect(await exists('ukit/.ukit')).toBe(true);
  });

  it('P0: does not remove a real directory that happens to use a legacy flat-file skill path name', async () => {
    await createFile('.claude/skills/delivery.md/custom-notes.txt');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('.claude/skills/delivery.md/custom-notes.txt')).toBe(true);
    expect(await exists('.claude/skills/delivery.md')).toBe(true);
  });

  it('returns cleaned count', async () => {
    await createFile('ukit/.env.example');
    await createFile('.claude/skills/delivery.md');

    const result = await cleanupLegacyPaths(tmpDir);

    // .env.example + delivery.md removed (2), ukit/ root also removed since now empty (3)
    expect(result.cleaned).toBe(3);
  });
});

// ── M04-01: runMigration dry-run plan / idempotency / unreadable≠empty ──
// (cases 8–10 — memory v1→v2 store migration, src/core/memory/migrate.js)

const memDir = () => path.join(tmpDir, '.ukit', 'storage', 'memory');
const v2Dir = () => path.join(memDir(), 'v2');
const markerPath = () => path.join(v2Dir(), 'migrated-from-v1.json');
const recordsPath = () => path.join(v2Dir(), 'records.json');

async function writeJsonRel(relPath, data) {
  const target = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(data, null, 2));
}

async function seedLegacyMemory() {
  await writeJsonRel('.ukit/storage/memory/user.json', {
    preferences: { response_style: 'concise' },
    rules: ['quality first'],
    updatedAt: 1713650000000,
  });
  await writeJsonRel('.ukit/storage/memory/projects/p1.json', {
    id: 'p1',
    conventions: ['conventional commits'],
    activeRules: ['no console.log'],
    decisions: [{ what: 'Use PostgreSQL', why: 'ACID', when: 1713650000000 }],
    updatedAt: 1713651000000,
  });
  await writeJsonRel('.ukit/storage/memory/sessions/s1.json', {
    id: 's1',
    projectId: 'p1',
    startedAt: 1713650000000,
    taskDescription: 'Implement auth',
    outcome: 'done',
  });
}

async function hashTree(dir) {
  const crypto = await import('node:crypto');
  const hash = crypto.createHash('sha1');
  let entries = [];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 'absent';
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    hash.update(e.name);
    if (e.isDirectory()) hash.update(await hashTree(p));
    else if (e.isFile()) hash.update(await fs.readFile(p));
  }
  return hash.digest('hex');
}

describe('memory v1→v2 runMigration plan (M04-01)', () => {
  it('case 8: dryRun returns the full per-record plan and writes nothing', async () => {
    const { runMigration } = await import('../../src/core/memory/migrate.js');
    await seedLegacyMemory();
    const before = await hashTree(memDir());

    const result = await runMigration(tmpDir, { dryRun: true });

    expect(Array.isArray(result.plan)).toBe(true);
    expect(result.plan.length).toBe(result.migrated + result.skipped);
    for (const entry of result.plan) {
      expect(entry.id).toMatch(/^v1-[0-9a-f]{40}$/);
      expect(typeof entry.source).toBe('string');
      expect(['add', 'skip', 'conflict', 'tombstoned']).toContain(entry.action);
      expect(typeof entry.reason).toBe('string');
    }
    expect(result.backupDir).toBeNull();
    expect(await hashTree(memDir())).toBe(before);
    expect(await exists('.ukit/storage/memory/v2')).toBe(false);
  });

  it('case 9: runMigration ×3 → identical records, no duplicates, marker written once', async () => {
    const { runMigration } = await import('../../src/core/memory/migrate.js');
    await seedLegacyMemory();

    const first = await runMigration(tmpDir);
    expect(first.migrated).toBeGreaterThan(0);
    const doc1 = await fs.readFile(recordsPath(), 'utf8');
    const marker1 = await fs.readFile(markerPath(), 'utf8');

    const second = await runMigration(tmpDir);
    expect(second.migrated).toBe(0);
    expect(await fs.readFile(recordsPath(), 'utf8')).toBe(doc1);
    expect(await fs.readFile(markerPath(), 'utf8')).toBe(marker1);

    // Force a re-run past the marker: fingerprint+id dedupe must still
    // produce a byte-identical store (no duplicates, no write on no-op).
    await fs.rm(markerPath());
    const third = await runMigration(tmpDir);
    expect(third.migrated).toBe(0);
    const doc3 = JSON.parse(await fs.readFile(recordsPath(), 'utf8'));
    expect(doc3.records).toEqual(JSON.parse(doc1).records);
    const ids = doc3.records.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('case 10: corrupt legacy json → counted skipped, needsMigration stays true', async () => {
    const { runMigration, needsMigration } = await import('../../src/core/memory/migrate.js');
    await seedLegacyMemory();
    const corruptPath = path.join(memDir(), 'projects', 'broken.json');
    await fs.writeFile(corruptPath, '{not valid json');

    expect(await needsMigration(tmpDir)).toBe(true);
    const result = await runMigration(tmpDir, { dryRun: true });
    expect(result.skipped).toBeGreaterThanOrEqual(1);
    const skipEntries = result.plan.filter((p) => p.action === 'skip');
    expect(skipEntries.some((p) => p.source === 'broken.json')).toBe(true);
    // corrupt source is never treated as empty — migration still needed
    expect(await needsMigration(tmpDir)).toBe(true);
  });
});
