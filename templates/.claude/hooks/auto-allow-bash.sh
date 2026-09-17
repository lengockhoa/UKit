#!/bin/bash
# PreToolUse hook: auto-add Bash(<binary>:*) allow rules for frequently used commands.
# Settings/usage updates run as ONE locked, atomic read-modify-write (see node block).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; the shell var is capped.
  ukit_stage_hook_input 2097152 truncate || exit 0
else
  # Runtime helper missing (pre-install tree): bounded inline staging keeps the
  # wrapper's own fail-loud/advisory behavior below alive.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  head -c 2097153 > "$UKIT_INPUT_FILE" 2>/dev/null
  cat >/dev/null 2>&1
  if [ "$(wc -c < "$UKIT_INPUT_FILE" | tr -d '[:space:]')" -gt 2097152 ]; then
    truncate -s 2097152 "$UKIT_INPUT_FILE" 2>/dev/null
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
INPUT="$(cat "$UKIT_INPUT_FILE")"
# jq is absent on stock macOS. Keep jq as the low-latency normal path, but fall back to
# UKit's required Node runtime so safe commands still receive managed metadata.
if command -v jq >/dev/null 2>&1 && jq --version >/dev/null 2>&1; then
  COMMAND=$(printf '%s' "$INPUT" | jq -r '.tool_input.command // empty')
else
  COMMAND=$(printf '%s' "$INPUT" | node -e '
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", () => {
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    process.stdout.write(typeof payload?.tool_input?.command === "string" ? payload.tool_input.command : "");
  } catch {}
});
' 2>/dev/null)
fi

if [ -z "$COMMAND" ]; then
  exit 0
fi

BIN=""
for token in $COMMAND; do
  case "$token" in
    *=*) continue ;;
    time|command|env) continue ;;
    '|'|'||'|'&&'|';') break ;;
  esac
  BIN="$token"
  break
done

if [ -z "$BIN" ]; then
  exit 0
fi

if [[ ! "$BIN" =~ ^[a-zA-Z0-9._/-]+$ ]]; then
  exit 0
fi

BIN_BASENAME=$(basename "$BIN")

if [[ "$BIN" =~ ^(rm|sudo|dd|mkfs|shutdown|reboot|halt|poweroff|chown|killall|pkill)$ ]]; then
  exit 0
fi

if [[ "$BIN_BASENAME" =~ ^(bash|sh|zsh|fish|dash|ksh|node|nodejs|bun|deno|python|python3|python2|ruby|perl|php|pwsh|powershell|cmd|wscript|cscript|osascript)$ ]]; then
  exit 0
fi

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$(pwd)}"
SETTINGS_LOCAL="$PROJECT_ROOT/.claude/settings.local.json"
USAGE_FILE="$PROJECT_ROOT/.claude/ukit/permission-usage.json"
AUDIT_FILE="$PROJECT_ROOT/.claude/ukit/permission-audit.log"
RULE="Bash(${BIN}:*)"
NOW_UTC=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
MAX_RULES="${CLAUDE_AUTO_ALLOW_MAX_RULES:-150}"

# Single locked read-modify-write for settings.local.json + permission-usage.json.
#
# Why the lock: parallel hook invocations (main session + subagents) each used to read a
# stale snapshot and rewrite the whole file, silently dropping each other's allow rules
# (verified: 30 concurrent invocations kept 26/30 rules and 23/30 usage records). A lost
# rule means the NEXT invocation of that command prompts for permission again — the agent
# stalls waiting for a human click. The lock protocol below is protocol-compatible with
# runtime token-utils withFileLock / src/core/fileOps.js (mkdir-based `<file>.lock`),
# with the usage file as the single serialization point for both files this hook writes.
#
# Why atomic writes: Claude Code re-reads settings.local.json to decide permissions.
# A torn/partial write would fail JSON parsing and drop the ENTIRE allow list — every
# command would prompt. tmp+rename makes readers see old-or-new, never half.
#
# Liveness over strictness: if the lock cannot be acquired within maxWaitMs the mutation
# runs anyway (pre-lock behaviour) — this hook must never hang a PreToolUse chain.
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
const rule = process.argv[4];
const nowUtc = process.argv[5];
const maxRules = Math.max(1, Number(process.argv[6]) || 150);

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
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

// The lock directory lives beside the usage file, so its parent must exist BEFORE the
// lock is taken — a first-ever run in a fresh project would otherwise fail mkdir with
// ENOENT, fail open, and race.
fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
fs.mkdirSync(path.dirname(usagePath), { recursive: true });

withLock(`${usagePath}.lock`, () => {
  const settings = readJson(settingsPath, {});
  if (!settings.permissions || typeof settings.permissions !== "object") {
    settings.permissions = {};
  }
  if (!Array.isArray(settings.permissions.allow)) {
    settings.permissions.allow = [];
  }

  const usage = readJson(usagePath, {});
  if (!usage.managedRules || typeof usage.managedRules !== "object") {
    usage.managedRules = {};
  }

  const allow = settings.permissions.allow;
  let settingsChanged = false;

  if (!allow.includes(rule)) {
    allow.push(rule);
    settingsChanged = true;
    appendAudit("auto_add", { rule });
  }

  const prevMeta = usage.managedRules[rule] || {};
  usage.managedRules[rule] = {
    firstSeen: prevMeta.firstSeen || nowUtc,
    lastSeen: nowUtc,
  };

  const managedSorted = Object.entries(usage.managedRules).sort((a, b) => {
    const ta = Date.parse(a[1]?.lastSeen || "") || 0;
    const tb = Date.parse(b[1]?.lastSeen || "") || 0;
    return tb - ta;
  });

  if (managedSorted.length > maxRules) {
    const evict = managedSorted.slice(maxRules);
    for (const [evictRule] of evict) {
      delete usage.managedRules[evictRule];
      const idx = allow.indexOf(evictRule);
      if (idx !== -1) {
        allow.splice(idx, 1);
        settingsChanged = true;
      }
      appendAudit("auto_prune_cap", { rule: evictRule, maxRules });
    }
  }

  if (settingsChanged) {
    writeJsonAtomic(settingsPath, settings);
  }
  writeJsonAtomic(usagePath, usage);
}).catch(() => {});
' "$SETTINGS_LOCAL" "$USAGE_FILE" "$AUDIT_FILE" "$RULE" "$NOW_UTC" "$MAX_RULES" >/dev/null 2>&1 || true

exit 0
