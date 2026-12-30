import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { runMemory } from '../../src/cli/commands/memory.js';

// The `memory learn` preview names the command that writes what it showed; it
// used to always print `--apply` alone, so `--git` candidates were never written.
let root;
let homeDir;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5315-learn-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5315-home-'));
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }));
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'memory'), { recursive: true });
  await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ memory: { enabled: true } }));
  const env = {
    ...process.env,
    HOME: homeDir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const git = (...args) => execFileSync('git', args, { cwd: root, env, timeout: 10000, stdio: 'ignore' });
  git('init', '-q');
  await fs.mkdir(path.join(root, 'src'));
  for (let i = 0; i < 3; i += 1) {
    await fs.writeFile(path.join(root, 'src', 'a.js'), `${i}\n`);
    git('add', '-A');
    git('commit', '-qm', `fix: a ${i}`);
  }
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

async function capture(argv) {
  const lines = [];
  const spy = vi.spyOn(console, 'log').mockImplementation((...args) => lines.push(args.join(' ')));
  try {
    await runMemory({ projectRoot: root, homeDir, argv });
  } finally {
    spy.mockRestore();
  }
  return lines.join('\n');
}

describe('memory learn preview hint', () => {
  it('repeats --git so the printed command writes the previewed candidate', async () => {
    const preview = await capture(['learn', '--git']);
    expect(preview).toContain('reedit:src/a.js');
    const hint = preview.match(/Run `ukit memory (learn [^`]+)`/)?.[1];
    expect(hint).toBe('learn --apply --git');
    const applied = await capture(hint.split(' '));
    expect(applied).toMatch(/proposed 1\b/);
  });

  it('repeats --min and --project values', async () => {
    const preview = await capture(['learn', '--git', '--min', '2', '--project', 'demo']);
    expect(preview).toContain('Run `ukit memory learn --apply --git --min 2 --project demo`');
  });

  it('keeps the plain hint when no scope flag was given', async () => {
    const preview = await capture(['learn']);
    expect(preview).toContain('Run `ukit memory learn --apply` to write pending candidates.');
  });
});
