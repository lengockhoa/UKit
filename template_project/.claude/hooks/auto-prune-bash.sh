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

# Single locked read-modify-write for settings.local.json + permission-usage.json —
# the same serialization point auto-allow-bash.sh uses (<usage>.lock). See the
# auto-allow header for the full rationale: a stale-snapshot rewrite can silently
# drop allow rules, and Claude Code re-reads settings.local.json so a torn write
# would drop the ENTIRE allow list.
#
# TASK-008 fail-closed policy (same as auto-allow-bash, TASK-028): the acquisition
# budget derives from the remaining hook deadline minus a cleanup reserve, capped
# at a short slice. On busy/abort — or a missing runtime module on a degraded
# install — the mutation is SKIPPED (fail closed): sensitive permission state is
# never written unlocked. The old inline lock ran fn() UNLOCKED on non-EEXIST
# errors and after maxWaitMs (C79-10).
UKIT_RUNTIME_DIR="$SCRIPT_DIR/../ukit/runtime" node -e '
// Deadline must exceed the derived lock budget in this block (remaining deadline
// minus reserve, capped at a short slice) so the watchdog can never fire while
// the mutation is still legally waiting for the lock.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 8000;
const LOCK_STARTED_AT = Date.now();

// SPEC §8: a failed prune abandons configured work — announce it (success stays silent).
// Unpruned rules are harmless (stale entries simply never match again), so degrade is
// advisory-only and still exits 0.
function emitDegrade(reason, onDone) {
  try {
    process.stdout.write(
      JSON.stringify({ systemMessage: `UKit auto-prune-bash: ${reason}` }) + "\n",
      () => { try { onDone?.(); } catch {} },
    );
  } catch {
    try { onDone?.(); } catch {}
  }
}

setTimeout(() => {
  emitDegrade("prune exceeded its deadline; stale Bash auto-allow rules were not pruned this session — the next session retries.", () => {
    // The degrade line must be flushed BEFORE the kill, and process.exit() cannot
    // be used here: a wedged fs op parks a libuv threadpool thread and atexit
    // teardown waits for it forever. SIGKILL is the only guaranteed escape; the
    // bash call is `|| true`-masked, so the observable contract stays "exit 0".
    try { process.kill(process.pid, "SIGKILL"); } catch {}
  });
}, HOOK_DEADLINE_MS).unref();

const fsp = require("fs").promises;
const path = require("path");
const { pathToFileURL } = require("url");

const settingsPath = process.argv[1];
const usagePath = process.argv[2];
const auditPath = process.argv[3];
const ttlDays = Math.max(1, Number(process.argv[4]) || 30);
const nowUtc = process.argv[5];
const cutoff = Date.now() - ttlDays * 24 * 60 * 60 * 1000;

async function pathExists(filePath) {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJson(filePath) {
  try {
    return JSON.parse((await fsp.readFile(filePath, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    // Keep CRLF, never write a BOM: nothing shows that a host reads settings.json with one.
    const eol = (await fsp.readFile(filePath, "utf8").catch(() => "")).includes("\r\n") ? "\r\n" : "\n";
    await fsp.writeFile(tempPath, (JSON.stringify(value, null, 2) + "\n").replace(/\n/g, eol));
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

async function pruneMutation() {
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
}

(async () => {
  // Fail-closed shared lock (TASK-008, same contract as auto-allow-bash.sh):
  // the lock lives beside the usage file, and a degraded install without the
  // runtime module must SKIP the prune rather than write permission state
  // unlocked — unpruned rules are harmless, torn/lost writes are not.
  const runtimeDir = process.env.UKIT_RUNTIME_DIR || "";
  const lockModulePath = runtimeDir ? path.join(runtimeDir, "async-lock.mjs") : "";
  let lockModule = null;
  if (lockModulePath && (await pathExists(lockModulePath))) {
    try {
      lockModule = await import(pathToFileURL(lockModulePath).href);
    } catch {
      lockModule = null;
    }
  }
  if (!lockModule || typeof lockModule.withAsyncLock !== "function") {
    // Degraded install (runtime module missing): fail closed — skip the write,
    // exit 0, retry next session.
    return;
  }
  const deadlineMs = lockModule.lockBudgetMs({
    hookDeadlineMs: HOOK_DEADLINE_MS,
    startedAt: LOCK_STARTED_AT,
  });
  const outcome = await lockModule.withAsyncLock(usagePath, { deadlineMs }, pruneMutation);
  if (!outcome.ok) {
    // busy or aborted: fail closed — write nothing unlocked, exit 0.
    return;
  }
})().catch((error) => {
  emitDegrade(`prune failed (${error?.message ?? error}); stale Bash auto-allow rules were not pruned this session — the next session retries.`);
  process.exit(0);
});
' "$SETTINGS_LOCAL" "$USAGE_FILE" "$AUDIT_FILE" "$TTL_DAYS" "$NOW_UTC" 2>/dev/null || true

# LA-02: remove denylisted auto-minted rules (cd/for/while/...) that earlier UKit
# versions wrote. The sanitizer removes ONLY rules with proven UKit provenance
# (managedRules added:true or an audit auto_add event) AND a token in the shared
# auto-allow denylist; owner-authored and unproven rules stay. It takes the same
# usage lock, fails closed, and never blocks the session (exit 0 regardless).
SANITIZER="$SCRIPT_DIR/../ukit/index/reset-auto-permissions.mjs"
if [ -f "$SANITIZER" ] && command -v node >/dev/null 2>&1; then
  (cd "$PROJECT_ROOT" && node "$SANITIZER" --sanitize --quiet) >/dev/null 2>&1 || true
fi

exit 0
