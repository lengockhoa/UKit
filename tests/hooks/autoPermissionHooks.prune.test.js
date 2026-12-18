import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { closeSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { evaluateAutoAllowBash } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';
import { evaluateVerificationGuard } from '../../template_project/.claude/ukit/runtime/verification-guard-core.mjs';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = path.resolve(process.cwd());
const AUTO_ALLOW_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'auto-allow-bash.mjs');
const AUTO_PRUNE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-prune-bash.sh');
const VERIFICATION_GUARD_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'verification-guard.mjs');
const RESET_SCRIPT = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');

const RUNTIME_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
let tmpDir;
// Bulk cases call the hook cores in-process (same functions the CLI entries run); calls marked `{ boundary: true }`
// (<=2 per hook) still go through the real CLI process, stdio and exit code.
async function inProcess(scriptPath, { env, input }) {
  const root = env?.CLAUDE_PROJECT_DIR || process.cwd();
  let payload = {};
  try { payload = JSON.parse(input || '{}'); } catch {}
  const deadlineMs = Number.parseInt(env?.UKIT_HOOK_DEADLINE_MS || '', 10) || (scriptPath === AUTO_ALLOW_HOOK ? 8000 : 3000);
  if (scriptPath === AUTO_ALLOW_HOOK) {
    return { status: 0, stdout: await evaluateAutoAllowBash({ payload, projectRoot: root, env, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
  }
  return { status: 0, stdout: await evaluateVerificationGuard({ payload, projectRoot: root, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
}


async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function runHookSync(scriptPath, { cwd, env, input = '', boundary = false }) {
  if (!boundary && (scriptPath === AUTO_ALLOW_HOOK || scriptPath === VERIFICATION_GUARD_HOOK)) { await inProcess(scriptPath, { env, input }); return; }
  execFileSync(scriptPath, [], {
    cwd,
    env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function runHookResult(scriptPath, { cwd, env, input = '', boundary = false }) {
  if (!boundary && (scriptPath === AUTO_ALLOW_HOOK || scriptPath === VERIFICATION_GUARD_HOOK)) return inProcess(scriptPath, { env, input });
  try {
    const stdout = execFileSync(scriptPath, [], {
      cwd,
      env,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    return {
      status: 0,
      stdout,
      stderr: '',
    };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

// TASK-015 fix round 1 (R4.5 review): a stalled project filesystem is modelled by
// making hook-authored SYNCHRONOUS fs calls busy-wait. A blocking call cannot be
// preempted by the hook's unref'd self-deadline timer because the loop never
// turns; the awaited fs/promises equivalents are untouched and stay fast. The
// preload deliberately excludes Node's own module loader (its readFileSync is a
// platform property, not a hook decision), so only hook source is slowed.
//
// The test-side kill bound turns a starved hook into a failed assertion instead
// of a stuck suite. A preload is required because the sync calls the finding
// names are indistinguishable from the async ones by signature alone.
const STALL_KILL_MS = 8000;
const SLOW_FS_PRELOAD = path.join(PROJECT_ROOT, 'tests', 'hooks', 'fixtures', 'slow-sync-fs-preload.cjs');

function runHookBounded(scriptPath, { args = [], cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
  const startedAt = Date.now();
  try {
    const stdout = execFileSync(scriptPath, args, {
      cwd,
      env,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
    });

    return { status: 0, stdout, stderr: '', elapsedMs: Date.now() - startedAt, timedOut: false };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
      elapsedMs: Date.now() - startedAt,
      timedOut: error.code === 'ETIMEDOUT' || error.signal === 'SIGKILL',
    };
  }
}

async function runInlineNodeBounded(program, { cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
  const inputFile = path.join(cwd, 'hook-input.json');
  await fs.writeFile(inputFile, input, 'utf8');
  return runHookBounded(process.execPath, {
    args: [program],
    cwd,
    env: {
      ...env,
      INPUT_FILE: inputFile,
      PROJECT_ROOT: cwd,
    },
    timeoutMs,
  });
}

// The guard logic lives in the runtime core module (CLI entry: INPUT_FILE + PROJECT_ROOT env).
const VERIFICATION_NODE_PROGRAM = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'verification-guard-core.mjs');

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
