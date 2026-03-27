import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = path.resolve(process.cwd());
const AUTO_ALLOW_HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'auto-allow-bash.sh');
const AUTO_PRUNE_HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'auto-prune-bash.sh');
const RESET_SCRIPT = path.join(PROJECT_ROOT, 'templates', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');

let tmpDir;

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

function runHookSync(scriptPath, { cwd, env, input = '' }) {
  execFileSync(scriptPath, [], {
    cwd,
    env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-auto-perm-'));
  await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('auto-allow-bash hook', () => {
  it('adds allow rule, usage metadata, and audit entry for safe command', async () => {
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'pnpm test' },
      }),
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain('Bash(pnpm:*)');

    const usage = await readJson(path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json'));
    expect(usage.managedRules['Bash(pnpm:*)']).toBeTruthy();
    expect(usage.managedRules['Bash(pnpm:*)'].firstSeen).toBeTruthy();
    expect(usage.managedRules['Bash(pnpm:*)'].lastSeen).toBeTruthy();

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"auto_add"');
    expect(auditRaw).toContain('Bash(pnpm:*)');
  });

  it('does not auto-allow dangerous command binaries', async () => {
    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'rm -rf dist' },
      }),
    });

    const settingsExists = await pathExists(path.join(tmpDir, '.claude', 'settings.local.json'));
    expect(settingsExists).toBe(false);
  });

  it('enforces max managed rule cap with LRU pruning', async () => {
    const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
    const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');

    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await fs.writeFile(
      usagePath,
      JSON.stringify(
        {
          managedRules: {
            'Bash(old-a:*)': { firstSeen: '2020-01-01T00:00:00Z', lastSeen: '2020-01-01T00:00:00Z' },
            'Bash(old-b:*)': { firstSeen: '2020-01-02T00:00:00Z', lastSeen: '2020-01-02T00:00:00Z' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    await fs.writeFile(
      settingsPath,
      JSON.stringify(
        {
          permissions: {
            allow: ['Bash(old-a:*)', 'Bash(old-b:*)'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    runHookSync(AUTO_ALLOW_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        CLAUDE_AUTO_ALLOW_MAX_RULES: '2',
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain('Bash(yarn:*)');
    expect(settings.permissions.allow.length).toBe(2);

    const usage = await readJson(usagePath);
    expect(Object.keys(usage.managedRules).length).toBe(2);
    expect(usage.managedRules['Bash(yarn:*)']).toBeTruthy();

    const auditRaw = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log'), 'utf8');
    expect(auditRaw).toContain('"event":"auto_prune_cap"');
  });
});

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

    runHookSync(AUTO_PRUNE_HOOK, {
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
});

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
