import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMemory } from '../../src/cli/commands/memory.js';

describe('memory --user add/update flags', () => {
  let dir;
  let home;
  let log;
  const out = () => log.mock.calls.map((c) => c.join(' ')).join('\n');
  const run = (...argv) => runMemory({ projectRoot: dir, homeDir: home, argv: ['--user', ...argv] });
  const addOne = async () => {
    await run('add', 'original note text');
    log.mockClear();
    await run('list');
    return out().split(' ')[0];
  };
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh537-mem-'));
    home = await fs.mkdtemp(path.join(os.tmpdir(), 'bh537-mem-home-'));
    process.exitCode = 0;
    log = vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(async () => {
    log.mockRestore();
    process.exitCode = 0;
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(home, { recursive: true, force: true });
  });

  it('update --text stores the text without the flag name', async () => {
    const id = await addOne();
    await run('update', id, '--text', 'brand new text');
    log.mockClear();
    await run('list');
    expect(out()).toContain('— brand new text');
    expect(out()).not.toContain('--text');
  });

  it('add --text stores the text without the flag name', async () => {
    await run('add', '--text', 'flagged text');
    log.mockClear();
    await run('list');
    expect(out()).toContain('— flagged text');
  });

  it('update --status bogus is rejected and leaves the record active', async () => {
    const id = await addOne();
    log.mockClear();
    await run('update', id, '--status', 'bogus');
    expect(out()).toMatch(/rejected: invalid-record/);
    expect(out()).not.toMatch(/Updated/);
    expect(process.exitCode).toBe(1);
    log.mockClear();
    await run('list');
    expect(out()).toContain('/active]');
  });

  it('update --scope bogus is rejected instead of becoming repo', async () => {
    const id = await addOne();
    log.mockClear();
    await run('update', id, '--scope', 'bogus');
    expect(out()).toMatch(/rejected: invalid-record/);
    expect(process.exitCode).toBe(1);
  });
});
