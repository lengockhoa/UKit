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

# O1 (TASK-009): armed AFTER the no-pressure-file short-circuit above, so the common
# "nothing to reset" start stays unmeasured while real resets get timed. This hook
# stages no stdin (SPEC §14), so it owns its EXIT trap; the trap restores the captured
# status and the always-exit-0 posture below is unchanged.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
if [ "${UKIT_TEL_ARMED:-}" = "1" ]; then
  ukit_hook_telemetry_arm
  __ukit_tel_finish() {
    local __ukit_tel_rc=$?
    if [ "${UKIT_TEL_ARMED:-}" = "1" ] && command -v ukit_hook_telemetry_finish >/dev/null 2>&1; then
      UKIT_TEL_RC="$__ukit_tel_rc" UKIT_TEL_EVENT="SessionStart" ukit_hook_telemetry_finish
    fi
    return "$__ukit_tel_rc"
  }
  trap __ukit_tel_finish EXIT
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
  const maxWaitMs = 5000;
  const startedAt = Date.now();
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString("hex")}`;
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
      if (!error || error.code !== "EEXIST") return fn();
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
      if (Date.now() - startedAt > maxWaitMs) break;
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

const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", () => {
  const payload = (() => {
    try {
      return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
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

  withLock(`${pressurePath}.lock`, async () => {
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
  }).catch((error) => {
    emitDegrade(`reset failed (${error?.message ?? error}); the compact-pressure record may still be stale — restarting the session retries the reset.`);
    process.exit(0);
  });
});
' "$PRESSURE_FILE" 2>/dev/null || true

exit 0
