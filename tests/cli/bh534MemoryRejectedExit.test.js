import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMemory } from '../../src/cli/commands/memory.js';

describe('memory --user add with an invalid field', () => {
  let dir;
  let home;
  let log;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh534-rej-'));
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'bh534-rej-home-'));
    process.exitCode = 0;
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(async () => {
    log.mockRestore();
    process.exitCode = 0;
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  });

  it('exits non-zero and names the fields to check', async () => {
    await runMemory({ projectRoot: dir, homeDir: home, argv: ['--user', 'add', '--type', 'bogus', 'x'] });
    const out = log.mock.calls.map((c) => c.join(' ')).join('\n');
    expect(out).toMatch(/rejected: invalid-record/);
    expect(out).not.toMatch(/\(unknown\)/);
    expect(process.exitCode).toBe(1);
  });

  it('a valid add still exits 0', async () => {
    await runMemory({ projectRoot: dir, homeDir: home, argv: ['--user', 'add', 'hello world note'] });
    expect(process.exitCode ?? 0).toBe(0);
  });
});
