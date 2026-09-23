#!/bin/bash
# SessionStart hook: prune stale Bash auto-allow rules from settings.local.json.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SETTINGS_LOCAL="$PROJECT_ROOT/.claude/settings.local.json"
USAGE_FILE="$PROJECT_ROOT/.claude/ukit/permission-usage.json"
AUDIT_FILE="$PROJECT_ROOT/.claude/ukit/permission-audit.log"
TTL_DAYS="${CLAUDE_AUTO_ALLOW_TTL_DAYS:-30}"

if [ ! -f "$SETTINGS_LOCAL" ] || [ ! -f "$USAGE_FILE" ]; then
  exit 0
fi

# O1 (TASK-009): armed AFTER the missing-state short-circuit above, so the
# nothing-to-prune path stays as free as it is today and only real work is measured.
# This hook stages no stdin (SPEC §14), so it owns its own EXIT trap: the trap
# returns the status it captured and the always-exit-0 posture is unchanged.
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

NOW_UTC=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

node -e '
// Deadline must exceed the bounded lock wait in this block (maxWaitMs = 5000) so the
// watchdog can never fire while the mutation is still legally waiting for the lock.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 8000;

// SPEC §8: a failed prune abandons configured work — announce it (success stays silent).
// Unpruned rules are harmless (stale entries simply never match again), so degrade is
// advisory-only and still exits 0.
function emitDegrade(reason) {
  try {
    process.stdout.write(JSON.stringify({
      systemMessage: `UKit auto-prune-bash: ${reason}`,
    }) + "\n");
  } catch {}
}

setTimeout(() => {
  emitDegrade("prune exceeded its deadline; stale Bash auto-allow rules were not pruned this session — the next session retries.");
  process.exit(0);
}, HOOK_DEADLINE_MS).unref();
const crypto = require("crypto");
const fsp = require("fs").promises;
const path = require("path");

const settingsPath = process.argv[1];
const usagePath = process.argv[2];
const auditPath = process.argv[3];
const ttlDays = Math.max(1, Number(process.argv[4]) || 30);
const nowUtc = process.argv[5];
const cutoff = Date.now() - ttlDays * 24 * 60 * 60 * 1000;

async function readJson(filePath) {
  try {
    return JSON.parse(await fsp.readFile(filePath, "utf8"));
  } catch {
    return null;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fsp.writeFile(tempPath, JSON.stringify(value, null, 2) + "\n");
    await fsp.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fsp.rm(tempPath, { force: true });
    } catch {}
    throw error;
  }
}

async function appendAudit(event, payload) {
  await fsp.appendFile(auditPath, JSON.stringify({ ts: nowUtc, event, ...payload }) + "\n");
}

// BUG-C23-12: permission-audit.log was append-only (auto-allow-bash + this hook both
// append; only an explicit reset ever truncated it). Bound: this prune pass rewrites
// the log keeping only lines with ts >= cutoff (same TTL window as rule pruning, so
// the audit trail for every retained rule survives). Unparseable/missing-ts lines are
// dropped; a missing or unreadable log is a no-op.
async function pruneAuditLog() {
  let raw;
  try {
    raw = await fsp.readFile(auditPath, "utf8");
  } catch {
    return;
  }
  const kept = raw
    .split("\n")
    .filter((line) => {
      if (!line.trim()) return false;
      let ts = NaN;
      try {
        ts = Date.parse(JSON.parse(line)?.ts || "");
      } catch {
        ts = NaN;
      }
      return Number.isFinite(ts) && ts >= cutoff;
    });
  const tempPath = `${auditPath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await fsp.writeFile(tempPath, kept.length ? kept.join("\n") + "\n" : "");
  await fsp.rename(tempPath, auditPath);
}

// Same lock point as auto-allow-bash.sh (<usage>.lock): the two hooks serialize their
// settings/usage rewrites against each other and against parallel invocations. Atomic
// writes because Claude Code re-reads settings.local.json — a torn write would drop the
// ENTIRE allow list and every command would prompt again. Fail-open after 5s: a hook
// must never hang the chain.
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
  const owner = await readJson(path.join(lockPath, "owner"));
  return owner && Number.isInteger(owner.pid) && typeof owner.token === "string"
    ? owner
    : null;
}

async function withLock(lockPath, fn) {
  const staleMs = 10000;
  const maxWaitMs = 5000;
  const startedAt = Date.now();
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString("hex")}`;
  let held = false;
  while (!held) {
    try {
      await fsp.mkdir(path.dirname(lockPath), { recursive: true });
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

withLock(`${usagePath}.lock`, async () => {
  // Rotate the audit log inside the same lock as the rule prune: both are
  // read-modify-write passes on files these two hooks share.
  await pruneAuditLog();

  const settings = await readJson(settingsPath);
  const usage = await readJson(usagePath);
  if (!settings || !usage) return;
  if (!settings.permissions || typeof settings.permissions !== "object") return;
  if (!Array.isArray(settings.permissions.allow)) return;
  if (!usage.managedRules || typeof usage.managedRules !== "object") return;

  const allow = settings.permissions.allow;
  let changedSettings = false;
  let prunedCount = 0;

  for (const [rule, meta] of Object.entries(usage.managedRules)) {
    const lastSeen = Date.parse(meta?.lastSeen || "");
    if (!Number.isFinite(lastSeen) || lastSeen >= cutoff) continue;

    const idx = allow.indexOf(rule);
    if (idx !== -1) {
      allow.splice(idx, 1);
      changedSettings = true;
    }
    delete usage.managedRules[rule];
    prunedCount += 1;
    await appendAudit("auto_prune_ttl", { rule, ttlDays });
  }

  usage.lastPruneAt = nowUtc;

  if (changedSettings) {
    await writeJsonAtomic(settingsPath, settings);
  }
  await writeJsonAtomic(usagePath, usage);

  if (prunedCount > 0) {
    await appendAudit("auto_prune_summary", { prunedCount, ttlDays });
  }
}).catch((error) => {
  emitDegrade(`prune failed (${error?.message ?? error}); stale Bash auto-allow rules were not pruned this session — the next session retries.`);
  process.exit(0);
});
' "$SETTINGS_LOCAL" "$USAGE_FILE" "$AUDIT_FILE" "$TTL_DAYS" "$NOW_UTC" 2>/dev/null || true

exit 0
