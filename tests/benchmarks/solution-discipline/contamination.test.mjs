import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { claudeCodeAdapter, ompAdapter, runArm } from './drivers.mjs';

// C77-FR10 contamination sentinel: benchmark runs must be isolated from the
// operator's real global host config. A fake global config dir carrying a
// sentinel marker stands in for ~/.claude / ~/.omp; adapter argv must point
// at the fake paths only, and a spawned probe must observe a fake HOME —
// this test NEVER reads or writes the real ~/.claude or ~/.omp.

const SENTINEL = 'ukit-bench-sentinel-DO-NOT-USE-REAL-CONFIG';

let root;
let workspaceDir;
let fakeGlobalDir;
let fakeHome;
let fakeSettingsPath;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'ukit-bench-contam-'));
  workspaceDir = join(root, 'workspace');
  fakeGlobalDir = join(root, 'fake-global');
  fakeHome = join(root, 'fake-home');
  for (const dir of [workspaceDir, fakeGlobalDir, fakeHome]) {
    mkdirSync(dir, { recursive: true });
  }
  // Fake global config carrying a marker that would poison a run if a real
  // config file were loaded instead.
  fakeSettingsPath = join(fakeGlobalDir, 'settings.json');
  writeFileSync(
    fakeSettingsPath,
    JSON.stringify({ permissionMode: SENTINEL, env: { UKIT_BENCH_SENTINEL: SENTINEL } }, null, 2),
  );
});

afterAll(() => {
  if (root && existsSync(root)) rmSync(root, { recursive: true, force: true });
});

describe('contamination sentinel (fake global config isolation)', () => {
  it('adapter argv carries the fake global config path', () => {
    const claudeArgv = claudeCodeAdapter.argvForRun({
      globalSettingsPath: fakeSettingsPath,
      prompt: 'p',
    });
    expect(claudeArgv[claudeArgv.indexOf('--settings') + 1]).toBe(fakeSettingsPath);

    const ompArgv = ompAdapter.argvForRun({ profileName: 'ukit-bench', prompt: 'p' });
    // omp isolation is by profile name, not a config path.
    expect(ompArgv[ompArgv.indexOf('--profile') + 1]).toBe('ukit-bench');
  });

  it('no argv element contains a literal real-home config path', () => {
    const argvs = [
      claudeCodeAdapter.argvForRun({ globalSettingsPath: fakeSettingsPath, prompt: 'p' }),
      ompAdapter.argvForRun({ prompt: 'p' }),
    ];
    for (const argv of argvs) {
      for (const part of argv) {
        expect(part).not.toContain('~/.claude');
        expect(part).not.toContain('~/.omp');
        expect(part).not.toContain('/.claude/');
        expect(part).not.toContain('/.omp/');
      }
    }
  });

  it('a spawned probe observes a tmp HOME, never the real home', async () => {
    const realHome = process.env.HOME;
    try {
      process.env.HOME = fakeHome;
      const result = await runArm({
        command: [process.execPath, '-e', 'process.stdout.write(String(process.env.HOME))'],
        workspaceDir,
        timeoutMs: 2000,
        taskId: 'F00',
        arm: 'sentinel',
        attempt: 0,
      });

      expect(result.raw.stdout).toBe(fakeHome);
      expect(result.raw.stdout).not.toBe(realHome);
      expect(result.raw.spawnError).toBeUndefined();
    } finally {
      process.env.HOME = realHome;
    }
  });

  it('fake global config is under tmp, outside any real home dotfile dir', () => {
    expect(fakeSettingsPath.startsWith(root)).toBe(true);
    expect(existsSync(fakeSettingsPath)).toBe(true);
  });
});
