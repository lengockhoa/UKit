import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync } from 'node:child_process';

// TASK-008 (C79-10): auto-prune-bash used to run its settings/usage mutation
// UNLOCKED whenever lock acquisition hit a non-EEXIST error or its wait budget
// expired — a fail-OPEN policy on the same sensitive state its sibling
// auto-allow-bash writes fail-closed through the shared withAsyncLock contract.
// These cases pin the fail-closed contract: busy lock, acquire error, and a
// missing runtime module must all leave both files byte-identical with exit 0.
const PROJECT_ROOT = path.resolve(process.cwd());
const AUTO_ALLOW_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-allow-bash.sh');
const AUTO_PRUNE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-prune-bash.sh');
const FAIL_MKDIR_PRELOAD = path.join(
  PROJECT_ROOT,
  'tests',
  'hooks',
  'fixtures',
  'fail-lock-mkdir-preload.cjs',
);

let tmpDir;

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function runHookSync(scriptPath, { cwd, env, input = '', timeout = 30000 }) {
  execFileSync(scriptPath, [], {
    cwd,
    env,
    input,
    timeout,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function runHookResult(scriptPath, { cwd, env, input = '', timeout = 30000 }) {
  try {
    const stdout = execFileSync(scriptPath, [], {
      cwd,
      env,
      input,
      timeout,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

// Settings/usage state both failing paths must leave untouched: one stale rule
// due for TTL pruning (so a writing pass has observable work) plus one fresh.
async function seedPermissionState({ staleRule = 'Bash(stalebin:*)' } = {}) {
  const settingsPath = path.join(tmpDir, '.claude', 'settings.local.json');
  const usagePath = path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json');
  const auditPath = path.join(tmpDir, '.claude', 'ukit', 'permission-audit.log');
  await fs.mkdir(path.dirname(usagePath), { recursive: true });
  await fs.writeFile(
    settingsPath,
    JSON.stringify(
      { permissions: { allow: [staleRule, 'Bash(freshbin:*)'] } },
      null,
      2,
    ) + '\n',
  );
  await fs.writeFile(
    usagePath,
    JSON.stringify(
      {
        managedRules: {
          [staleRule]: { lastSeen: '2020-01-01T00:00:00Z' },
          'Bash(freshbin:*)': { lastSeen: '2999-01-01T00:00:00Z' },
        },
      },
      null,
      2,
    ) + '\n',
  );
  return { settingsPath, usagePath, auditPath, staleRule };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prune-lock-'));
  await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('auto-prune-bash fail-closed lock (TASK-008)', () => {
  it('acquires the usage lock, prunes stale rules, and releases the lock', async () => {
    const { settingsPath, usagePath, auditPath } = await seedPermissionState();

    runHookSync(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).not.toContain('Bash(stalebin:*)');
    expect(settings.permissions.allow).toContain('Bash(freshbin:*)');

    const usage = await readJson(usagePath);
    expect(usage.managedRules['Bash(stalebin:*)']).toBeUndefined();
    expect(usage.managedRules['Bash(freshbin:*)']).toBeTruthy();
    expect(usage.lastPruneAt).toBeTruthy();

    const auditRaw = await fs.readFile(auditPath, 'utf8');
    expect(auditRaw).toContain('"event":"auto_prune_ttl"');

    // Lock released after the critical section.
    await expect(fs.access(`${usagePath}.lock`)).rejects.toThrow();
  });

  it('writes nothing when the lock stays held past the acquisition budget', async () => {
    const { usagePath, settingsPath, staleRule } = await seedPermissionState();
    const lockPath = `${usagePath}.lock`;
    // Live-holder lock: owned by THIS live test process with no pstart stamp, so
    // no pid-reuse probe can prove it gone, and mtime well past the stale
    // threshold so any fail-open path would still see a "reclaimable" lock.
    const owner = { pid: process.pid, token: 'held-by-test', ts: Date.now() };
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify(owner));
    const stale = new Date(Date.now() - 60_000);
    await fs.utimes(lockPath, stale, stale);

    const result = runHookResult(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    expect(result.status).toBe(0);
    // Fail closed: the mutation must NOT run unlocked — nothing is pruned.
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain(staleRule);
    const usage = await readJson(usagePath);
    expect(usage.managedRules[staleRule]).toBeTruthy();
    // The live holder's lock was neither stolen nor released under it.
    expect(await readJson(path.join(lockPath, 'owner'))).toEqual(owner);
  }, 15_000);

  it('writes nothing when lock acquisition fails non-EEXIST', async () => {
    const { settingsPath, usagePath, staleRule } = await seedPermissionState();

    const result = runHookResult(AUTO_PRUNE_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} -r ${FAIL_MKDIR_PRELOAD}`,
      },
    });

    expect(result.status).toBe(0);
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain(staleRule);
    const usage = await readJson(usagePath);
    expect(usage.managedRules[staleRule]).toBeTruthy();
  }, 15_000);

  it('fails closed when the shared async-lock module is unavailable', async () => {
    // A hooks dir with NO sibling ../ukit/runtime — the degraded-install case.
    const hooksDir = path.join(tmpDir, 'bare-install', '.claude', 'hooks');
    await fs.mkdir(hooksDir, { recursive: true });
    const hookCopy = path.join(hooksDir, 'auto-prune-bash.sh');
    await fs.copyFile(AUTO_PRUNE_HOOK, hookCopy);
    await fs.chmod(hookCopy, constants.S_IRWXU | constants.S_IRGRP | constants.S_IXGRP | constants.S_IROTH | constants.S_IXOTH);

    const { settingsPath, usagePath, staleRule } = await seedPermissionState();

    const result = runHookResult(hookCopy, {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    });

    expect(result.status).toBe(0);
    const settings = await readJson(settingsPath);
    expect(settings.permissions.allow).toContain(staleRule);
    const usage = await readJson(usagePath);
    expect(usage.managedRules[staleRule]).toBeTruthy();
    expect(await pathExists(`${usagePath}.lock`)).toBe(false);
  }, 15_000);

  it('serializes concurrent prune + allow writers on the shared lock', async () => {
    const { settingsPath, usagePath, staleRule } = await seedPermissionState();
    const commands = ['ukitcmd1 --arg', 'ukitcmd2 --arg', 'ukitcmd3 --arg', 'ukitcmd4 --arg'];

    const runAllow = (command) =>
      new Promise((resolve, reject) => {
        const child = execFile(
          AUTO_ALLOW_HOOK,
          [],
          { cwd: tmpDir, env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir } },
          (error) => (error ? reject(error) : resolve()),
        );
        child.stdin?.end(JSON.stringify({ tool_input: { command } }));
      });
    const runPrune = () =>
      new Promise((resolve, reject) => {
        execFile(
          AUTO_PRUNE_HOOK,
          [],
          { cwd: tmpDir, env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir } },
          (error) => (error ? reject(error) : resolve()),
        );
      });

    await Promise.all([runPrune(), runPrune(), ...commands.map(runAllow)]);

    const settings = await readJson(settingsPath);
    const usage = await readJson(usagePath);

    // The prune pass ran exactly once effectively: stale rule gone.
    expect(settings.permissions.allow).not.toContain(staleRule);
    expect(usage.managedRules[staleRule]).toBeUndefined();
    // Every allow writer's rule survived — none dropped by a torn rewrite.
    for (const command of commands) {
      const rule = `Bash(${command.split(' ')[0]}:*)`;
      expect(settings.permissions.allow).toContain(rule);
      expect(usage.managedRules[rule]).toBeTruthy();
    }
    await expect(fs.access(`${usagePath}.lock`)).rejects.toThrow();
  }, 30_000);
});
