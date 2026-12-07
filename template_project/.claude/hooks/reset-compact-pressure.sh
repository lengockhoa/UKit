#!/bin/bash
# SessionStart hook: clear THIS session's compact pressure record at session start.
#
# compact-pressure.json stores one record per session id (see compact-threshold.mjs).
# sessionTokens accumulates within a record, so a record left over from a previous
# session would keep counting against this one — eventually crossing
# compact.hardCapTokens and blocking Edit/Write/Bash even when actual context is tiny.
# Clearing the calling session's record at start makes the counter measure THIS session,
# and gives the gate a guaranteed escape hatch: restarting the session always clears a
# stuck gate, with no manual file surgery.
#
# Session-scoped (P1 fix): an earlier version deleted the whole file, which also erased
# the pressure history of any OTHER live session in this project — that session silently
# lost its near-cap warnings and could run into the real context cap. Now only the
# calling session's record is removed; sibling records and the legacy flat file content
# are preserved.
#
# Always exits 0 -- a failure here must never prevent a session from starting.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
PRESSURE_FILE="$PROJECT_ROOT/.ukit/storage/cache/compact-pressure.json"

if [ ! -f "$PRESSURE_FILE" ]; then
  exit 0
fi

# O1 (TASK-009): armed AFTER the no-pressure-file short-circuit above, so the
# common "nothing to reset" start stays unmeasured while real resets get timed.
# W2-D05 (TASK-C91-005): stdin is staged through the shared bounded path — the
# hook used to wait on the producer's EOF inside node, so a pipe held open
# parked every SessionStart reset. Payload completeness is proven by staging;
# a stalled/truncated payload degrades (announced, skipped) rather than acting
# on input it never fully read — the whole-file escape hatch still works via a
# CLOSED empty stdin, which stages cleanly.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
  # shellcheck source=/dev/null
  source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  ukit_stage_hook_input 65536 truncate
  __ukit_reset_stage_rc=$?
  if [ "$__ukit_reset_stage_rc" -ne 0 ] || ukit_input_degraded; then
    ukit_emit_input_degraded advisory "reset-compact-pressure"
  fi
else
  # Runtime helper missing (pre-install tree): the SAME bounded staging,
  # inline — cap+1 in the background, bounded wait, never a bare EOF wait.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c 65537 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  else
    head -c 65537 > "$UKIT_INPUT_FILE" 2>/dev/null &
  fi
  __ukit_reader=$!
  __ukit_stage_ms="${UKIT_HOOK_STAGE_MS:-2000}"
  case "$__ukit_stage_ms" in
    ''|*[!0-9]*) __ukit_stage_ms=2000 ;;
  esac
  [ "$__ukit_stage_ms" -gt 0 ] 2>/dev/null || __ukit_stage_ms=2000
  printf -v __ukit_stage_s '%d.%03d' $((__ukit_stage_ms / 1000)) $((__ukit_stage_ms % 1000))
  ( sleep "$__ukit_stage_s" 2>/dev/null; kill -9 "$__ukit_reader" 2>/dev/null ) <&- >/dev/null 2>&1 &
  __ukit_waiter=$!
  wait "$__ukit_reader" 2>/dev/null
  __ukit_stage_rc=$?
  kill "$__ukit_waiter" 2>/dev/null
  wait "$__ukit_waiter" 2>/dev/null
  exec 8<&-
  if [ "$__ukit_stage_rc" -ne 0 ]; then
    rm -f "$UKIT_INPUT_FILE"
    UKIT_INPUT_FILE=""
    printf '%s\n' '{"systemMessage":"UKit reset-compact-pressure: session payload stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

# The lock directory lives beside the state file; its parent exists because the file does.
node -e '
// Deadline must exceed the bounded lock wait in this block (maxWaitMs = 5000) so the
// watchdog can never fire while the mutation is still legally waiting for the lock.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 8000;

// SPEC §8: this hook is the documented escape hatch for a stuck compact gate, so a
// failure must be announced — a silent failure leaves the gate bricked with no hint.
function emitDegrade(reason) {
  try {
    process.stdout.write(JSON.stringify({
      systemMessage: `UKit reset-compact-pressure: ${reason}`,
    }) + "\n");
  } catch {}
}

setTimeout(() => {
  emitDegrade("reset exceeded its deadline; the compact-pressure record may still be stale — restarting the session retries the reset.");
  process.exit(0);
}, HOOK_DEADLINE_MS).unref();
const crypto = require("crypto");
const fsp = require("fs").promises;
const path = require("path");

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

async function readLockOwner(lockPath) {
  try {
    const owner = JSON.parse(await fsp.readFile(path.join(lockPath, "owner"), "utf8"));
    return Number.isInteger(owner?.pid) && typeof owner.token === "string" ? owner : null;
  } catch {
    return null;
  }
}

async function withLock(lockPath, fn) {
  const staleMs = 10000;
  // Default 5s; UKIT_PRESSURE_LOCK_WAIT_MS (positive integer) can only shorten it (clamped to 5000) for tests/operators.
  const envWait = Number.parseInt(process.env.UKIT_PRESSURE_LOCK_WAIT_MS ?? "", 10);
  const maxWaitMs = Number.isInteger(envWait) && envWait > 0 ? Math.min(envWait, 5000) : 5000;
  const startedAt = Date.now();
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString("hex")}`;
  // W2-D04: a read-modify-write that could not take the lock must NOT run
  // unlocked — a half-read pressure file torn under a concurrent writer is how
  // sibling records get lost. The escape hatch survives ONLY as an explicit,
  // operator-chosen override: UKIT_PRESSURE_RESET_FORCE=1.
  const force = process.env.UKIT_PRESSURE_RESET_FORCE === "1";
  let held = false;
  while (!held) {
    try {
      await fsp.mkdir(lockPath);
      try {
        await fsp.writeFile(path.join(lockPath, "owner"), JSON.stringify({
          pid: process.pid,
          token: ownerToken,
          ts: Date.now(),
        }));
      } catch (error) {
        try {
          await fsp.rm(lockPath, { recursive: true, force: true });
        } catch {}
        throw error;
      }
      held = true;
    } catch (error) {
      if (!error || error.code !== "EEXIST") {
        // Non-contention failure (EACCES, ENOSPC, EPERM on mkdir/owner write):
        // retrying will not help — fail closed, or run unlocked only when the
        // operator explicitly forced it.
        if (!force) {
          throw new Error(`could not acquire pressure lock (${error?.code ?? error})`);
        }
        return fn();
      }
      try {
        const stat = await fsp.stat(lockPath);
        if (Date.now() - stat.mtimeMs > staleMs) {
          const owner = await readLockOwner(lockPath);
          if (!owner || !isPidAlive(owner.pid)) {
            try {
              await fsp.rm(lockPath, { recursive: true, force: true });
              continue;
            } catch {}
          }
        }
      } catch {}
      if (Date.now() - startedAt > maxWaitMs) {
        if (!force) {
          throw new Error(`pressure lock held past the ${maxWaitMs} ms wait bound`);
        }
        return fn();
      }
      await new Promise((resolve) => setTimeout(resolve, 3 + Math.floor(Math.random() * 9)));
    }
  }
  try {
    return await fn();
  } finally {
    if (held) {
      const owner = await readLockOwner(lockPath);
      if (owner?.token === ownerToken) {
        try {
          await fsp.rm(lockPath, { recursive: true, force: true });
        } catch {}
      }
    }
  }
}

// W2-D05: the payload arrives as a STAGED file (bounded by the shell wrapper),
// never a live stdin stream — a producer that holds the pipe open cannot park
// this hook waiting on EOF.
const inputFile = process.argv[2];
(async () => {
  // Async on purpose — a sync read on a stalled mount would park the deadline timer.
  const payload = await (async () => {
    try {
      const raw = await fsp.readFile(inputFile, "utf8");
      return JSON.parse(raw || "{}");
    } catch {
      return {};
    }
  })();
  const sessionId = typeof payload.session_id === "string" ? payload.session_id.trim() : "";
  // TASK-008 fix round: the pressure writer keys records by payload.session_id,
  // and hosts that omit session_id on prompt/tool events (omp) now send the
  // transcript path as the session key. When session_start DOES carry a real id
  // but the writers did not, the record lives under the transcript key — delete
  // both so the targeted reset cannot silently miss. Transcript paths are
  // unique per session, so this can never touch a sibling record.
  const transcriptKey = typeof payload.transcript_path === "string" ? payload.transcript_path.trim() : "";
  const pressurePath = process.argv[1];

  try {
    await withLock(`${pressurePath}.lock`, async () => {
      const raw = await (async () => {
        try {
          return JSON.parse(await fsp.readFile(pressurePath, "utf8"));
        } catch {
          return null;
        }
      })();
      if (!raw || typeof raw !== "object") {
        try {
          await fsp.rm(pressurePath, { force: true });
        } catch {}
        return;
      }

      // Without a session id (unknown caller) keep the old whole-file reset: this hook is
      // the documented escape hatch for a bricked gate, and it must stay one.
      if (!sessionId || !raw.sessions || typeof raw.sessions !== "object") {
        try {
          await fsp.rm(pressurePath, { force: true });
        } catch {}
        return;
      }

      const sessions = { ...raw.sessions };
      delete sessions[sessionId];
      if (transcriptKey && transcriptKey !== sessionId) {
        delete sessions[transcriptKey];
      }
      const newest = Object.entries(sessions)
        .sort(([, a], [, b]) => (b?.updatedAt ?? 0) - (a?.updatedAt ?? 0))[0]?.[1] ?? null;
      const tempPath = `${pressurePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      try {
        await fsp.writeFile(
          tempPath,
          JSON.stringify({
            ...(newest && typeof newest === "object" ? newest : {}),
            updatedAt: newest?.updatedAt ?? Date.now(),
            v: 2,
            sessions,
          }, null, 2) + "\n",
        );
        await fsp.rename(tempPath, pressurePath);
      } catch (error) {
        try {
          await fsp.rm(tempPath, { force: true });
        } catch {}
        throw error;
      }
    });
    process.exit(0);
  } catch (error) {
    emitDegrade(`reset skipped or failed (${error?.message ?? error}); the compact-pressure record may still be stale — restarting the session retries the reset.`);
    process.exit(0);
  }
})();
' "$PRESSURE_FILE" "$UKIT_INPUT_FILE" 2>/dev/null || true

exit 0
