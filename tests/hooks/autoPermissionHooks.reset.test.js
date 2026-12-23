import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { RESET_SCRIPT, readJson, tmpDir, useProjectDir } from './_autoPermissionHarness.js';

const execFileAsync = promisify(execFile);
useProjectDir();

describe('reset-auto-permissions script', () => {
  it('removes all managed rules from settings.local and usage metadata', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(yarn:*)', 'Bash(custom:*)', 'Bash(keep:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(yarn:*)': { lastSeen: '2024-01-01T00:00:00Z' },
            'Bash(custom:*)': { lastSeen: '2024-01-01T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await execFileAsync('node', [RESET_SCRIPT], {
      cwd: tmpDir,
      env: {
        ...process.env,
      },
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);

    const usage = await readJson(usagePath);
    expect(usage.managedRules).toEqual({});

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"manual_reset"');
  });

  it('clears usage metadata even when settings.local has no matching allow rules', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(keep:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(stale-a:*)': { lastSeen: '2024-01-01T00:00:00Z' },
            'Bash(stale-b:*)': { lastSeen: '2024-01-01T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await execFileAsync('node', [RESET_SCRIPT], {
      cwd: tmpDir,
      env: {
        ...process.env,
      },
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toEqual(['Bash(keep:*)']);

    const usage = await readJson(usagePath);
    expect(usage.managedRules).toEqual({});
  });
});
