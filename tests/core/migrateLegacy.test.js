import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { cleanupLegacyPaths } from '../../src/core/migrateLegacy.js';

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

describe('cleanupLegacyPaths', () => {
  it('removes legacy ukit/ sub-paths when they exist', async () => {
    await createFile('ukit/mcp/server.py');
    await createFile('ukit/.env.example');
    await createFile('ukit/.ukit/install.json');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit/mcp')).toBe(false);
    expect(await exists('ukit/.env.example')).toBe(false);
    expect(await exists('ukit/.ukit')).toBe(false);
  });

  it('removes ukit/ root when empty after clearing known sub-paths', async () => {
    // Only UKit-known files — should leave ukit/ empty → remove it
    await createFile('ukit/mcp/server.py');
    await createFile('ukit/.env.example');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('ukit')).toBe(false);
  });

  it('DOES NOT remove ukit/ when it contains user files (P0 safety)', async () => {
    await createFile('ukit/mcp/server.py');    // UKit-owned, removed
    await createFile('ukit/my-notes.txt');     // User file, must survive

    await cleanupLegacyPaths(tmpDir);

    // mcp/ sub-path removed, but ukit/ itself preserved (non-empty)
    expect(await exists('ukit/mcp')).toBe(false);
    expect(await exists('ukit/my-notes.txt')).toBe(true);
    expect(await exists('ukit')).toBe(true);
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

  it('removes legacy colon-named commands', async () => {
    await createFile('.claude/commands/ukit:fix.md');
    await createFile('.claude/commands/ukit:build.md');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('.claude/commands/ukit:fix.md')).toBe(false);
    expect(await exists('.claude/commands/ukit:build.md')).toBe(false);
  });

  it('removes AGENT.md legacy rename', async () => {
    await createFile('AGENT.md');

    await cleanupLegacyPaths(tmpDir);

    expect(await exists('AGENT.md')).toBe(false);
  });

  it('returns cleaned count', async () => {
    await createFile('ukit/.env.example');
    await createFile('.claude/skills/delivery.md');

    const result = await cleanupLegacyPaths(tmpDir);

    // .env.example + delivery.md removed (2), ukit/ root also removed since now empty (3)
    expect(result.cleaned).toBe(3);
  });
});
