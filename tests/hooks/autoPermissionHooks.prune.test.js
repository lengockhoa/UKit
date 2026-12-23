import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AUTO_PRUNE_HOOK, readJson, runHookSync, tmpDir, useProjectDir } from './_autoPermissionHarness.js';

useProjectDir();

describe('auto-prune-bash hook', () => {
  it('prunes stale managed rules by TTL', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(old:*)', 'Bash(new:*)'],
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
            'Bash(old:*)': { lastSeen: '2020-01-01T00:00:00Z' },
            'Bash(new:*)': { lastSeen: '2999-01-01T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await runHookSync(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        CLAUDE_AUTO_ALLOW_TTL_DAYS: '30',
      },
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).not.toContain('Bash(old:*)');
    expect(settings.permissions.allow).toContain('Bash(new:*)');

    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(old:*)']).toBeUndefined();
    expect(usage.managedRules['Bash(new:*)']).toBeTruthy();

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"auto_prune_ttl"');
  });

  // LA-02: SessionStart sanitizes denylisted rules earlier UKit versions minted, but
  // only with proven UKit provenance — owner-authored/unproven rules stay.
  it('sanitizes proven denylisted auto-minted rules at session start and keeps owner/unproven rules', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      settingsPath,
      JSON.stringify({ permissions: { allow: ['Bash(cd:*)', 'Bash(for:*)', 'Bash(while:*)', 'Bash(ls:*)'] } }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      usagePath,
      JSON.stringify({
        managedRules: {
          'Bash(cd:*)': { firstSeen: '2999-01-01T00:00:00Z', lastSeen: '2999-01-01T00:00:00Z', added: true },
          'Bash(while:*)': { lastSeen: '2999-01-01T00:00:00Z' },
          'Bash(ls:*)': { lastSeen: '2999-01-01T00:00:00Z', added: true },
        },
      }, null, 2) + '\n',
      'utf8',
    );

    await runHookSync(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    const settings = await readJson(settingsPath);
    // proven + denylisted -> removed
    expect(settings.permissions.allow).not.toContain('Bash(cd:*)');
    // denylisted but owner/unproven (no record / legacy record without added) -> kept
    expect(settings.permissions.allow).toContain('Bash(for:*)');
    expect(settings.permissions.allow).toContain('Bash(while:*)');
    // proven but NOT denylisted -> kept
    expect(settings.permissions.allow).toContain('Bash(ls:*)');
  });

  it('does not reclaim a stale-looking permission lock owned by a live process', async () => {
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
    const lockPath = `${usagePath}.lock`;
    const owner = { pid: process.pid, token: 'live-pruner-token', ts: Date.now() };
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify({ permissions: { allow: [] } }));
    await fs.writeFile(usagePath, JSON.stringify({ managedRules: {} }));
    await fs.mkdir(lockPath);
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify(owner));
    const stale = new Date(Date.now() - 60_000);
    await fs.utimes(lockPath, stale, stale);

    await runHookSync(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    expect(await readJson(path.join(lockPath, 'owner'))).toEqual(owner);
  }, 10_000);
});
