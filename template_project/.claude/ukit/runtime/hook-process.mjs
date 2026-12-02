// hook-process.mjs — process-tree-aware child runner for UKit hook chains.
//
// TASK-016 (PLAN §2 H03): `spawnSync(..., { timeout })` only signals the DIRECT
// child. A bash wrapper that timed out that way left every Node grandchild it
// had spawned alive; the recorded orphan had to be reaped by the harness. This
// runner closes that gap:
//   - On POSIX the child is spawned DETACHED, so it leads its own process
//     group and `kill(-pid)` reaches every descendant, no matter how deep.
//   - The deadline is a bounded TERM → KILL sequence: group SIGTERM first
//     (graceful hooks can flush), then — after a bounded grace — group SIGKILL.
//     A descendant that escapes its group cannot be signalled by this runner, so
//     the hard-settle backstop destroys the runner-owned streams before resolving;
//     an escapee can never extend this runner's wall-clock bound.
//   - The child exiting exactly as the escalation fires is the expected race:
//     every group signal swallows ESRCH and never turns it into a failure.
//   - On Windows there are no POSIX process groups; the degradation is
//     explicit (GROUP_KILL_SUPPORTED=false, direct-child kill only) and never
//     assumes group semantics.
//
// Contract (TASK-016 Interfaces):
//   runHookProcess({command, args, input, deadlineMs, maxBuffer, spawnImpl, ...}) ->
//     Promise<{code, signal, stdout, stderr, failureKind, elapsedMs, spawnFailed, errorCode}>
//   failureKind: 'none' | 'deadline' | 'signal' | 'overflow' | 'error'
//     'deadline' — this runner killed the child because the deadline expired
//     'signal'   — the child died from a signal this runner did not send
//     'overflow' — captured output exceeded maxBuffer; the tree was culled
//     'error'    — the child never spawned (ENOENT and friends)
//   spawnFailed: true only when the process was NEVER started — derived from child
//     event order (an 'error' with no preceding 'spawn' event, or spawn() throwing
//     synchronously), never from timing. An 'error' after 'spawn' is not a spawn failure.
//   errorCode: the error's `code` (ENOENT, EINVAL, EPIPE, ...) or null.
//   spawnImpl: injectable spawn function (default child_process.spawn) for tests.
//
// Windows .sh launching (resolveHookCommand / resolveWindowsBash):
//   Windows cannot exec a `.sh` file directly, so on win32 a `.sh` hook is launched
//   through an ABSOLUTE Git Bash path (never a bare `bash`, which Windows would look up
//   in the child cwd first). Script paths are passed with forward slashes. POSIX spawns
//   the script directly, unchanged. UKIT_HOOK_SHELL_PLATFORM overrides the platform seen
//   by resolveHookCommand only (tests/diagnostics); UKIT_BASH_BIN overrides the bash path.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// POSIX only. Windows kill() targets the direct child; process groups do not
// exist there, so pretending otherwise would be a silent, wrong assumption.
export const GROUP_KILL_SUPPORTED = process.platform !== 'win32';

// Bounded TERM → KILL grace. Long enough for a flush, short enough that a
// hook chain budget stays predictable.
export const KILL_GRACE_MS = 500;

// After the KILL escalation the child is expected to die promptly; this hard
// cap only exists so an unkillable (D-state) child can never hang the chain
// runner past its own budget.
const HARD_SETTLE_SLACK_MS = 2000;

// Error codes meaning "the launcher itself could not be started".
export const SPAWN_UNAVAILABLE_CODES = new Set([
  'ENOENT',
  'EINVAL',
  'EACCES',
  'EPERM',
  'ENOEXEC',
  'EFTYPE',
]);

/** Windows path -> forward slashes, so bash's dirname/$0 logic works. */
export function toBashPath(p) {
  return String(p).replace(/\\/g, '/');
}

const win32 = path.win32;

function safeExists(exists, candidate) {
  try {
    return Boolean(exists(candidate));
  } catch {
    return false;
  }
}

/**
 * Locate Git Bash on Windows. Returns an absolute path or null — never a bare
 * or relative name (Windows resolves bare names in the child cwd first, which
 * would let a planted bash.exe in a cloned repo run).
 */
export function resolveWindowsBash({ env = process.env, exists = fs.existsSync } = {}) {
  const override = env.UKIT_BASH_BIN;
  if (typeof override === 'string' && override && win32.isAbsolute(override)) return override;

  const probe = (candidate) =>
    typeof candidate === 'string' &&
    candidate !== '' &&
    win32.isAbsolute(candidate) &&
    safeExists(exists, candidate);

  const claude = env.CLAUDE_CODE_GIT_BASH_PATH;
  if (probe(claude)) return claude;

  const defaults = [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
  ];
  if (typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA) {
    defaults.push(win32.join(env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'));
  }
  for (const candidate of defaults) {
    if (probe(candidate)) return candidate;
  }

  const trimSlash = (p) => p.replace(/\\+$/, '').toLowerCase();
  const system32 = trimSlash(win32.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32'));
  const rawPath = env.PATH ?? env.Path ?? '';
  for (const rawEntry of String(rawPath).split(';')) {
    const entry = rawEntry.trim().replace(/^"+|"+$/g, '').trim();
    if (!entry || !win32.isAbsolute(entry)) continue;
    const norm = trimSlash(win32.normalize(entry));
    if (norm === system32 || norm.endsWith('\\microsoft\\windowsapps')) continue;
    const candidate = win32.join(entry, 'bash.exe');
    if (safeExists(exists, candidate)) return candidate;
  }
  return null;
}

/**
 * Decide how to launch a hook script. win32 + `.sh` -> Git Bash (command may be
 * null when none was found); everything else spawns the script directly.
 */
export function resolveHookCommand(
  scriptPath,
  { env = process.env, platform = env.UKIT_HOOK_SHELL_PLATFORM || process.platform, exists = fs.existsSync } = {},
) {
  if (typeof scriptPath !== 'string') return { command: '', args: [], viaBash: false };
  if (platform === 'win32' && /\.sh$/i.test(scriptPath)) {
    return {
      command: resolveWindowsBash({ env, exists }),
      args: [toBashPath(scriptPath)],
      viaBash: true,
    };
  }
  return { command: scriptPath, args: [], viaBash: false };
}

/**
 * Signal a process GROUP by pid (negative-pid kill). Swallows ESRCH — the
 * child may have exited between arming the timer and this call, or the pid may
 * simply not be a group leader — and never assumes pid === pgid.
 * Returns true only when the group signal was delivered.
 */
export function signalProcessTree(pid, signal) {
  if (!GROUP_KILL_SUPPORTED || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(-pid, signal);
    return true;
  } catch (err) {
    if (err && err.code === 'ESRCH') return false; // tree already gone — the race is harmless
    // EPERM / sandbox oddities: fall back to the direct child, still never throw.
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
}

// A capture cut at maxBuffer can end inside a multibyte code point; decoding it as-is
// leaves a trailing U+FFFD in the replayed diagnostic. Drop the dangling partial sequence
// (overflow only: a complete capture is decoded untouched).
function decodeCapture(buf, overflowed) {
  if (!overflowed || buf.length === 0) return buf.toString('utf8');
  let lead = buf.length - 1;
  let back = 0;
  while (lead > 0 && back < 3 && (buf[lead] & 0xc0) === 0x80) { lead -= 1; back += 1; }
  const b = buf[lead];
  if (b >= 0xc0) {
    const need = b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2;
    if (buf.length - lead < need) return buf.subarray(0, lead).toString('utf8');
  }
  return buf.toString('utf8');
}

export function runHookProcess({
  command,
  args = [],
  input = '',
  deadlineMs = 0,
  maxBuffer = 2 * 1024 * 1024,
  cwd,
  env = process.env,
  graceMs = KILL_GRACE_MS,
  spawnImpl = spawn,
}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let child;
    try {
      child = spawnImpl(command, args, {
        cwd,
        env,
        // Detached ONLY on POSIX: the child becomes a group leader so the whole
        // tree dies together. Windows never gets a group assumption.
        detached: GROUP_KILL_SUPPORTED,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      resolve({
        code: 1,
        signal: null,
        stdout: '',
        stderr: String(err?.message || err),
        failureKind: 'error',
        elapsedMs: Date.now() - startedAt,
        spawnFailed: true,
        errorCode: err?.code ?? null,
      });
      return;
    }

    const pid = child.pid;
    let settled = false;
    let deadlineFired = false;
    let hardSettled = false;
    let overflowed = false;
    let spawnError = null;
    let spawned = false;
    let spawnFailed = false;
    let stdoutBuf = Buffer.alloc(0);
    let stderrBuf = Buffer.alloc(0);
    const stdoutRef = { value: stdoutBuf };
    const stderrRef = { value: stderrBuf };
    let deadlineTimer = null;
    let killTimer = null;
    let hardTimer = null;

    const clearTimers = () => {
      for (const timer of [deadlineTimer, killTimer, hardTimer]) {
        if (timer) clearTimeout(timer);
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimers();
      let code = child.exitCode ?? null;
      let signal = child.signalCode ?? null;
      if (spawnError) {
        code = 1;
        signal = null;
      }
      const failureKind = spawnError
        ? 'error'
        : overflowed
          ? 'overflow'
          : hardSettled
            ? 'deadline'
            : code === null && deadlineFired
              ? 'deadline'
              : code === null && signal
              ? 'signal'
              : 'none';
      resolve({
        code,
        signal,
        stdout: decodeCapture(stdoutRef.value, overflowed),
        stderr: decodeCapture(stderrRef.value, overflowed),
        failureKind,
        elapsedMs: Date.now() - startedAt,
        spawnFailed,
        errorCode: spawnError?.code ?? null,
      });
    };

    const termTree = () => {
      if (!signalProcessTree(pid, 'SIGTERM')) {
        // No group to signal (non-POSIX, or the group is already gone).
        try {
          child.kill('SIGTERM');
        } catch {
          // already gone
        }
      }
    };
    const killTree = () => {
      if (!signalProcessTree(pid, 'SIGKILL')) {
        try {
          child.kill('SIGKILL');
        } catch {
          // already gone
        }
      }
    };

    // Cull the tree the moment output can no longer be honored (spawnSync's
    // ENOBUFS analogue): overflow is the root cause and wins the classification.
    const cullOnOverflow = () => {
      if (overflowed) return;
      overflowed = true;
      killTree();
    };

    const capture = (bufRef, chunk) => {
      if (overflowed) return;
      bufRef.value = Buffer.concat([bufRef.value, chunk]);
      if (bufRef.value.length > maxBuffer) {
        bufRef.value = bufRef.value.subarray(0, maxBuffer);
        cullOnOverflow();
      }
    };

    child.stdout.on('error', () => {});
    child.stderr.on('error', () => {});
    child.stdout.on('data', (chunk) => capture(stdoutRef, chunk));
    child.stderr.on('data', (chunk) => capture(stderrRef, chunk));

    // A hook may exit without draining stdin (EPIPE) — that is the hook's
    // choice, never a runner failure.
    child.stdin.on('error', () => {});
    if (input) {
      try {
        child.stdin.write(input);
      } catch {
        // swallowed: mirrored by the stdin 'error' handler above
      }
    }
    child.stdin.end();

    // Bounded TERM → KILL. TERM first so graceful hooks can flush; KILL after
    // the grace so nothing, however stubborn, survives the deadline. A
    // non-positive deadlineMs means "no deadline" — the caller opted out, and
    // no timer is armed at all.
    const hasDeadline = Number.isFinite(deadlineMs) && deadlineMs > 0;

    if (hasDeadline) {
      deadlineTimer = setTimeout(() => {
        deadlineFired = true;
        termTree();
        killTimer = setTimeout(killTree, Math.max(0, graceMs));
      }, deadlineMs);

      // Expected never to fire: close settles first. Kept as the bound that
      // guarantees the chain runner itself can never hang.
      hardTimer = setTimeout(() => {
        // A descendant may have escaped the process group (for example by calling
        // setsid()) and still hold an inherited stdout/stderr pipe open. SIGKILL on
        // the original group cannot reach that process, and waiting for `close` would
        // therefore defeat the wall-clock bound. The runner owns these stream objects:
        // destroy them before settling so an escaped writer cannot keep this process
        // alive. The result is deliberately still a deadline failure, not a clean exit.
        hardSettled = true;
        killTree();
        for (const stream of [child.stdin, child.stdout, child.stderr]) {
          try {
            stream?.destroy();
          } catch {
            // Stream teardown is best-effort; the bounded result must still resolve.
          }
        }
        finish();
      }, deadlineMs + Math.max(0, graceMs) + HARD_SETTLE_SLACK_MS);
    }

    // Event order, not timing, tells "never started" from "failed after start".
    child.once('spawn', () => {
      spawned = true;
    });
    child.on('error', (err) => {
      // Spawn failures (ENOENT and friends) emit 'error' without 'close'.
      if (!spawnError) {
        spawnError = err;
        spawnFailed = !spawned;
      }
      finish();
    });
    child.on('close', () => {
      finish();
    });
  });
}
