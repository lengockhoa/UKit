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

NOW_UTC=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

node -e '
// Deadline must exceed the bounded lock wait in this block (maxWaitMs = 5000) so the
// watchdog can never fire while the mutation is still legally waiting for the lock.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 8000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const settingsPath = process.argv[1];
const usagePath = process.argv[2];
const auditPath = process.argv[3];
const ttlDays = Math.max(1, Number(process.argv[4]) || 30);
const nowUtc = process.argv[5];
const cutoff = Date.now() - ttlDays * 24 * 60 * 60 * 1000;

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(value, null, 2) + "\n");
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {}
    throw error;
  }
}

function appendAudit(event, payload) {
  fs.appendFileSync(auditPath, JSON.stringify({ ts: nowUtc, event, ...payload }) + "\n");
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

function readLockOwner(lockPath) {
  const owner = readJson(path.join(lockPath, "owner"), null);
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
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      fs.mkdirSync(lockPath);
      try {
        fs.writeFileSync(path.join(lockPath, "owner"), JSON.stringify({
          pid: process.pid,
          token: ownerToken,
          ts: Date.now(),
        }));
      } catch (error) {
        try {
          fs.rmSync(lockPath, { recursive: true, force: true });
        } catch {}
        throw error;
      }
      held = true;
    } catch (error) {
      if (!error || error.code !== "EEXIST") return fn();
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > staleMs) {
          const owner = readLockOwner(lockPath);
          if (!owner || !isPidAlive(owner.pid)) {
            try {
              fs.rmSync(lockPath, { recursive: true, force: true });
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
      const owner = readLockOwner(lockPath);
      if (owner?.token === ownerToken) {
        try {
          fs.rmSync(lockPath, { recursive: true, force: true });
        } catch {}
      }
    }
  }
}

withLock(`${usagePath}.lock`, async () => {
  const settings = readJson(settingsPath);
  const usage = readJson(usagePath);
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
    appendAudit("auto_prune_ttl", { rule, ttlDays });
  }

  usage.lastPruneAt = nowUtc;

  if (changedSettings) {
    writeJsonAtomic(settingsPath, settings);
  }
  writeJsonAtomic(usagePath, usage);

  if (prunedCount > 0) {
    appendAudit("auto_prune_summary", { prunedCount, ttlDays });
  }
}).catch(() => {});
' "$SETTINGS_LOCAL" "$USAGE_FILE" "$AUDIT_FILE" "$TTL_DAYS" "$NOW_UTC" >/dev/null 2>&1 || true

exit 0
