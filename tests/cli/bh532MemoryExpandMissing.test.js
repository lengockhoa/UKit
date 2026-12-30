// @test-size small
// `ukit memory expand <id>` for an id nothing readable carries fails (exit 1) instead of printing an empty block.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runMemory } from '../../src/cli/commands/memory.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-expand-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-expand-home-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ name: 'demo-project' }));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0',
    agent: 'claude-code',
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 120, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
  }, null, 2));
  process.exitCode = 0;
});

afterEach(async () => {
  vi.restoreAllMocks();
  process.exitCode = 0;
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('memory expand of an unknown id', () => {
  it('prints no empty block, names no id, and exits 1', async () => {
    const out = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => out.push(a.join(' ')));
    const err = [];
    vi.spyOn(console, 'error').mockImplementation((...a) => err.push(a.join(' ')));

    await runMemory({ projectRoot: tmpDir, homeDir, argv: ['expand', 'mem_doesnotexist'] });

    expect(out.join('\n')).not.toContain('relatedItems');
    expect(err.join('\n')).toContain('No memory item with that id is readable here');
    expect(err.join('\n')).not.toContain('mem_doesnotexist');
    expect(process.exitCode).toBe(1);
  });

  it('list, search and recall say so when the record store is damaged', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'), '{trunc');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const err = [];
    vi.spyOn(console, 'error').mockImplementation((...a) => err.push(a.join(' ')));

    for (const argv of [['list'], ['search', 'anything'], ['recall', 'anything']]) {
      err.length = 0;
      await runMemory({ projectRoot: tmpDir, homeDir, argv });
      expect(err.join('\n'), argv[0]).toContain('memory store is damaged');
    }
  });
});
