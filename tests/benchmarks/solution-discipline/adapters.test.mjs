import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  claudeCodeAdapter,
  ompAdapter,
  codexAdapter,
  runArm,
} from './drivers.mjs';

// C77-FR09: adapter argv builders must produce --help-verified argv arrays
// (claude 2.1.261 / omp v18.3.0 probed this cycle; codex absent = honest).
// Everything here stays argv-only: no shell strings, no real CLI spawns.

let workspaceDir;

beforeAll(() => {
  workspaceDir = mkdtempSync(join(tmpdir(), 'ukit-bench-adapters-'));
});

afterAll(() => {
  if (workspaceDir && existsSync(workspaceDir)) {
    rmSync(workspaceDir, { recursive: true, force: true });
  }
});

const fakeSettings = '/tmp/ukit-bench-fake-global/settings.json';
const prompt = 'fix the failing test in src/index.js';

describe('solution-discipline verified host adapters', () => {
  it('claudeCodeAdapter produces the --help-verified argv (claude 2.1.261)', () => {
    const argv = claudeCodeAdapter.argvForRun({
      globalSettingsPath: fakeSettings,
      prompt,
    });

    expect(argv).toEqual([
      'claude',
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'dontAsk',
      '--permission-prompts',
      'none',
      '--settings',
      fakeSettings,
      prompt,
    ]);
    // Flags were verified against `claude --help`; event schema was not.
    expect(claudeCodeAdapter.realCliVerified).toBe('help-probed');
  });

  it('ompAdapter produces the --help-verified argv (omp v18.3.0)', () => {
    const argv = ompAdapter.argvForRun({ profileName: 'ukit-bench', prompt });

    expect(argv).toEqual([
      'omp',
      '-p',
      '--mode',
      'json',
      '--no-session',
      '--auto-approve',
      '--profile',
      'ukit-bench',
      prompt,
    ]);
    expect(ompAdapter.realCliVerified).toBe('help-probed');
  });

  it('ompAdapter falls back to the ukit-bench profile', () => {
    const argv = ompAdapter.argvForRun({ prompt });
    expect(argv[argv.indexOf('--profile') + 1]).toBe('ukit-bench');
    expect(argv[argv.length - 1]).toBe(prompt);
  });

  it('codexAdapter stays honest: unprobed, argvForRun throws', () => {
    expect(codexAdapter.realCliVerified).toBe(false);
    expect(() => codexAdapter.argvForRun({ prompt })).toThrow(
      /codex not on PATH.*unprobed/i,
    );
  });

  it('argvForRun never returns shell strings', () => {
    for (const argv of [
      claudeCodeAdapter.argvForRun({ globalSettingsPath: fakeSettings, prompt }),
      ompAdapter.argvForRun({ prompt }),
    ]) {
      expect(Array.isArray(argv)).toBe(true);
      for (const part of argv) expect(typeof part).toBe('string');
      // Prompt is one discrete argv element — never concatenated with flags.
      expect(argv.filter((p) => p === prompt)).toHaveLength(1);
    }
  });

  it('runArm accepts adapter-shaped argv through assertArgv (spawned echo probe)', async () => {
    // Feed the adapter argv as *args* to a node echo process: proves argv
    // elements (including the user prompt) survive spawn untouched.
    const adapterArgv = claudeCodeAdapter.argvForRun({
      globalSettingsPath: fakeSettings,
      prompt,
    });
    const result = await runArm({
      command: [process.execPath, '-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))'],
      args: adapterArgv,
      workspaceDir,
      timeoutMs: 2000,
      taskId: 'F00',
      arm: 'A',
      attempt: 0,
    });

    expect(result.raw.spawnError).toBeUndefined();
    expect(JSON.parse(result.raw.stdout)).toEqual(adapterArgv);
  });
});
