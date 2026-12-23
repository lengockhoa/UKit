// Shared by the autoPermissionHooks*.test.js files: hook paths, runners and the disposable project.
import { beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { evaluateAutoAllowBash } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';
import { evaluateVerificationGuard } from '../../template_project/.claude/ukit/runtime/verification-guard-core.mjs';

export const PROJECT_ROOT = path.resolve(process.cwd());
export const AUTO_ALLOW_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'auto-allow-bash.mjs');
export const AUTO_PRUNE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-prune-bash.sh');
export const VERIFICATION_GUARD_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'verification-guard.mjs');
export const RESET_SCRIPT = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');

export const RUNTIME_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
export let tmpDir;
// Bulk cases call the hook cores in-process (same functions the CLI entries run); calls marked `{ boundary: true }`
// (<=2 per hook) still go through the real CLI process, stdio and exit code.
export async function inProcess(scriptPath, { env, input }) {
  const root = env?.CLAUDE_PROJECT_DIR || process.cwd();
  let payload = {};
  try { payload = JSON.parse(input || '{}'); } catch {}
  const deadlineMs = Number.parseInt(env?.UKIT_HOOK_DEADLINE_MS || '', 10) || (scriptPath === AUTO_ALLOW_HOOK ? 8000 : 3000);
  if (scriptPath === AUTO_ALLOW_HOOK) {
    return { status: 0, stdout: await evaluateAutoAllowBash({ payload, projectRoot: root, env, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
  }
  return { status: 0, stdout: await evaluateVerificationGuard({ payload, projectRoot: root, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
}


export async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

export async function runHookSync(scriptPath, { cwd, env, input = '', boundary = false }) {
  if (!boundary && (scriptPath === AUTO_ALLOW_HOOK || scriptPath === VERIFICATION_GUARD_HOOK)) { await inProcess(scriptPath, { env, input }); return; }
  execFileSync(scriptPath, [], {
    cwd,
    env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

export async function runHookResult(scriptPath, { cwd, env, input = '', boundary = false }) {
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
export const STALL_KILL_MS = 8000;
export const SLOW_FS_PRELOAD = path.join(PROJECT_ROOT, 'tests', 'hooks', 'fixtures', 'slow-sync-fs-preload.cjs');

export function runHookBounded(scriptPath, { args = [], cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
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

export async function runInlineNodeBounded(program, { cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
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
export const VERIFICATION_NODE_PROGRAM = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'verification-guard-core.mjs');

export async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** Every case of the calling file gets its own project in `tmpDir`. */
export function useProjectDir() {
  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-auto-perm-'));
    await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });
}
