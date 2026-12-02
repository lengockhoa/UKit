#!/bin/bash
# PreToolUse hook: auto-add Bash(<binary>:*) allow rules for frequently used commands.
# Settings/usage updates run as ONE locked, atomic read-modify-write (see node block).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; the shell var is capped.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "auto-allow-bash"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "auto-allow-bash"
else
  # Runtime helper missing (pre-install tree): the SAME bounded staging,
  # inline - `cat >/dev/null` used to block forever on a producer that never
  # closes the pipe (R4.5). Read cap+1 in the background, bound the wait.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c 2097153 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  else
    head -c 2097153 > "$UKIT_INPUT_FILE" 2>/dev/null &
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
  __ukit_size="$(wc -c < "$UKIT_INPUT_FILE" 2>/dev/null | tr -d '[:space:]')"
  if [ "$__ukit_stage_rc" -ne 0 ] || [ "$__ukit_size" -gt 2097152 ]; then
    # BUG-C21-01 fallback parity (SPEC §8): a truncated/stalled staged payload
    # must be announced, never silently acted on — same shape as the helper
    # path's ukit_emit_input_degraded.
    rm -f "$UKIT_INPUT_FILE"
    UKIT_INPUT_FILE=""
    printf '%s\n' '{"systemMessage":"UKit auto-allow-bash: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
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

# Binary resolution: a small shell-word scanner (NOT `for token in $COMMAND`).
# Leading env assignments (`NAME=value`) are skipped as WHOLE shell words — the
# value may be '...'/"..." quoted or a $(...)/`...` substitution containing
# spaces, which plain whitespace splitting cut in half and minted junk such as
# Bash(HEAD:*) or Bash(-td:*). If the first command word cannot be determined
# confidently (unbalanced quote/substitution, leading operator, redirection,
# subshell) BIN stays empty: nothing is minted and the normal permission prompt
# applies, which is always safe. Pure bash, 3.2 compatible (no globbing involved,
# so no `set -f` is needed either).
__ukit_scan_sq() { # I is after the opening '
  local rest="${COMMAND:I}"
  case "$rest" in
    *"'"*) rest="${rest%%\'*}"; I=$((I + ${#rest} + 1)); return 0 ;;
  esac
  return 1
}
__ukit_scan_bt() { # I is after the opening backtick
  local c
  while [ "$I" -lt "$N" ]; do
    c="${COMMAND:I:1}"
    case "$c" in
      '\') I=$((I + 2)) ;;
      '`') I=$((I + 1)); return 0 ;;
      *) I=$((I + 1)) ;;
    esac
  done
  return 1
}
# I is AT a `$`. Only three forms are understood: `$(...)`, a plain `$NAME`-style
# expansion, and a simple `${NAME}`. Everything else whose end this scanner
# cannot prove — `${x:- a b }` (spaces/quotes/braces inside), `$[ ... ]`, and
# outside double quotes ANSI-C/locale quoting ($'..\'..' / $"..") — returns 1,
# so nothing is minted. $1 = "dq" when scanning inside double quotes, where
# `$'` and `$"` are a literal dollar.
# Name classes are spelled out: a locale-collated `[A-Za-z]` range also matches
# letters such as `É`, which bash itself never accepts in a variable name.
__ukit_n1='abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_'
__ukit_simple_brace_re="^[\$][{][${__ukit_n1}][${__ukit_n1}0123456789]*[}]"
__ukit_assign_re="^[${__ukit_n1}][${__ukit_n1}0123456789]*[+]?="
__ukit_scan_dollar() {
  case "${COMMAND:I+1:1}" in
    '(') I=$((I + 2)); __ukit_scan_paren || return 1 ;;
    '{')
      if [[ "${COMMAND:I}" =~ $__ukit_simple_brace_re ]]; then
        I=$((I + ${#BASH_REMATCH[0]}))
      else
        return 1
      fi
      ;;
    '[') return 1 ;;
    "'"|'"')
      [ "${1:-}" = "dq" ] || return 1
      I=$((I + 1))
      ;;
    *) I=$((I + 1)) ;;
  esac
  return 0
}
__ukit_scan_dq() { # I is after the opening "
  local c
  while [ "$I" -lt "$N" ]; do
    c="${COMMAND:I:1}"
    case "$c" in
      '\') I=$((I + 2)) ;;
      '"') I=$((I + 1)); return 0 ;;
      '`') I=$((I + 1)); __ukit_scan_bt || return 1 ;;
      '$') __ukit_scan_dollar dq || return 1 ;;
      *) I=$((I + 1)) ;;
    esac
  done
  return 1
}
__ukit_scan_paren() { # I is after an opening ( — consume through its matching )
  # Not a full parser: constructs whose `)`/quote does not delimit what this
  # scanner assumes — anything __ukit_scan_dollar rejects, a `#` (comment), a
  # heredoc (`<<`), and `case` patterns (`a)`) — make it give up (return 1 →
  # nothing is minted) rather than guess where the substitution ends.
  local c start=$I
  while [ "$I" -lt "$N" ]; do
    c="${COMMAND:I:1}"
    case "$c" in
      ')')
        I=$((I + 1))
        case "${COMMAND:start:I-start}" in
          *case*) return 1 ;;
        esac
        return 0
        ;;
      '#') return 1 ;;
      '<') [ "${COMMAND:I+1:1}" = "<" ] && return 1; I=$((I + 1)) ;;
      '$') __ukit_scan_dollar || return 1 ;;
      '(') I=$((I + 1)); __ukit_scan_paren || return 1 ;;
      "'") I=$((I + 1)); __ukit_scan_sq || return 1 ;;
      '"') I=$((I + 1)); __ukit_scan_dq || return 1 ;;
      '`') I=$((I + 1)); __ukit_scan_bt || return 1 ;;
      '\') I=$((I + 2)) ;;
      *) I=$((I + 1)) ;;
    esac
  done
  return 1
}

# Bounded scan: the per-character substring scan is quadratic in the command
# length (a 100 KB assignment value stalled the hook for 45s+). Only the first
# 4096 characters are scanned; if the first command word is not fully resolved
# inside that window, nothing is minted.
BIN=""
__ukit_cut=0
if [ "${#COMMAND}" -gt 4096 ]; then
  COMMAND="${COMMAND:0:4096}"
  __ukit_cut=1
fi
N=${#COMMAND}
I=0
while :; do
  while [ "$I" -lt "$N" ]; do
    case "${COMMAND:I:1}" in
      ' '|'	') I=$((I + 1)) ;;
      *) break ;;
    esac
  done
  [ "$I" -ge "$N" ] && break
  case "${COMMAND:I:1}" in
    ';'|'|'|'&'|'('|')'|'<'|'>'|'
') break ;;
  esac
  __ukit_ws=$I
  __ukit_ok=1
  while [ "$I" -lt "$N" ]; do
    __ukit_c="${COMMAND:I:1}"
    case "$__ukit_c" in
      ' '|'	'|';'|'|'|'&'|'('|')'|'<'|'>'|'
') break ;;
      '\') I=$((I + 2)) ;;
      "'") I=$((I + 1)); __ukit_scan_sq || { __ukit_ok=0; break; } ;;
      '"') I=$((I + 1)); __ukit_scan_dq || { __ukit_ok=0; break; } ;;
      '`') I=$((I + 1)); __ukit_scan_bt || { __ukit_ok=0; break; } ;;
      '$') __ukit_scan_dollar || { __ukit_ok=0; break; } ;;
      *) I=$((I + 1)) ;;
    esac
  done
  [ "$__ukit_ok" -eq 1 ] || break
  # The word ran into the scan window's edge: it may continue past it.
  if [ "$__ukit_cut" -eq 1 ] && [ "$I" -ge "$N" ]; then break; fi
  __ukit_word="${COMMAND:__ukit_ws:I-__ukit_ws}"
  if [[ "$__ukit_word" =~ $__ukit_assign_re ]]; then
    continue
  fi
  # An all-digit word glued to a redirection operator is a file-descriptor prefix
  # (`2>&1 ls`, `2>/dev/null cmd`), not a binary — minting Bash(2:*) was junk.
  case "$__ukit_word" in
    *[!0-9]*|'') ;;
    *) case "${COMMAND:I:1}" in '<'|'>') break ;; esac ;;
  esac
  # The wrapper may be spelled by path (`/usr/bin/env ls`, `/usr/bin/time ls`): the basename
  # decides, otherwise Bash(/usr/bin/env:*) is minted and allows ANY command through env.
  case "${__ukit_word##*/}" in
    time|command|env) continue ;;
  esac
  BIN="$__ukit_word"
  break
done

if [ -z "$BIN" ]; then
  exit 0
fi

# A leading dash is an option of a skipped wrapper (`command -v`, `env -i`,
# `time -p`) or leftover junk, never a binary — never mint it.
case "$BIN" in
  -*) exit 0 ;;
esac

if [[ ! "$BIN" =~ ^[a-zA-Z0-9._/-]+$ ]]; then
  exit 0
fi

BIN_BASENAME=$(basename "$BIN")

if [[ "$BIN_BASENAME" =~ ^(rm|sudo|dd|mkfs|shutdown|reboot|halt|poweroff|chown|killall|pkill)$ ]]; then
  exit 0
fi

# UKIT:AUTO-ALLOW:DENYLIST:BEGIN v1
# Single source of truth for basenames that must never be auto-minted as
# Bash(<token>:*) allow rules. reset-auto-permissions.mjs --sanitize parses
# these three assignments out of this block (between the BEGIN/END markers),
# so the hook and the sanitizer share ONE definition and cannot drift. Tokens
# are matched as whole words against the BASENAME, so `./cd` / `/bin/cd` are
# denied exactly like `cd`.
#
#   UKIT_DENY_SHELL_CONSTRUCT — shell reserved words, control constructs and
#                               compound openers (`{`, `}`, `[[`, `]]`, `!` are
#                               already rejected by the BIN charset check
#                               above; they are listed so the contract
#                               survives a charset widening), plus the
#                               `builtin` executor, which wraps ANY builtin
#                               (eval/source included).
#   UKIT_DENY_STATE_BUILTIN   — builtins that only mutate shell state or the
#                               shell's own process/context (cd included —
#                               it resolves nothing runnable). Ordinary
#                               builtin NAME twins that are real binaries
#                               (/usr/bin/test, /bin/echo, /usr/bin/printf,
#                               /bin/pwd) are deliberately NOT listed — they
#                               keep minting.
#   UKIT_DENY_WRAPPER         — executables that launch an arbitrary operand
#                               (W2-D02). They are NOT in the token-skip list
#                               above: skipping would resolve BIN to the
#                               operand token (`timeout 30 ls` → BIN=30,
#                               `ssh host ls` → BIN=host) and mint a nonsense
#                               wildcard rule.
#
# `time` is deliberately NOT denylisted: it stays in the token-skip list
# above so `time ls` keeps resolving to the real operand binary (`ls`).
# Denial is fail-open: the command falls back to the normal permission
# prompt (exit 0, nothing minted).
UKIT_DENY_SHELL_CONSTRUCT='for while until if then else elif fi do done case esac select function coproc { } [[ ]] ! builtin'
UKIT_DENY_STATE_BUILTIN='cd pushd popd source . exec export set unset alias trap declare typeset local readonly let shopt umask ulimit wait return exit shift break continue'
UKIT_DENY_WRAPPER='eval nice timeout xargs ssh su chroot docker sudo doas watch stdbuf noglob nohup setsid caffeinate'
# UKIT:AUTO-ALLOW:DENYLIST:END

# Exact whole-word match on the basename (quoted token, space-padded on both
# sides) — deny outright, nothing is minted.
if [[ " $UKIT_DENY_SHELL_CONSTRUCT " == *" "$BIN_BASENAME" "* ]] \
  || [[ " $UKIT_DENY_STATE_BUILTIN " == *" "$BIN_BASENAME" "* ]] \
  || [[ " $UKIT_DENY_WRAPPER " == *" "$BIN_BASENAME" "* ]]; then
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
# stalls waiting for a human click. The lock is the shared runtime async-lock utility
# (TASK-028): protocol-compatible with runtime token-utils withFileLock /
# src/core/fileOps.js (mkdir-based `<file>.lock` + owner file), with the usage file as
# the single serialization point for both files this hook writes.
#
# Why atomic writes: Claude Code re-reads settings.local.json to decide permissions.
# A torn/partial write would fail JSON parsing and drop the ENTIRE allow list — every
# command would prompt. tmp+rename makes readers see old-or-new, never half.
#
# TASK-028 fail-closed policy: the acquisition budget derives from the remaining hook
# deadline minus a cleanup reserve, capped at a short slice, so a contended lock can
# never hold this hook near its own deadline. On busy/abort the mutation is SKIPPED —
# sensitive permission state is never written unlocked, and the command simply falls
# back to the normal permission prompt (the pre-UKit behaviour, always safe).
UKIT_RUNTIME_DIR="$SCRIPT_DIR/../ukit/runtime" node -e '
// Deadline must exceed the derived lock budget in this block (remaining deadline minus
// reserve, capped at a short slice) so the watchdog can never fire while the mutation
// is still legally waiting for the lock.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 8000;
const LOCK_STARTED_AT = Date.now();
setTimeout(() => {
  // A wedged fs op (fifo/NFS as a state file) parks a libuv threadpool thread and
  // the atexit teardown of process.exit()/reallyExit() waits for it forever — the
  // deadline can only escape by killing itself. The bash call is `|| true`-masked,
  // so the observable contract stays "exit 0".
  try { process.kill(process.pid, "SIGKILL"); } catch {}
}, HOOK_DEADLINE_MS).unref();
const fsp = require("fs").promises;
const path = require("path");
const { pathToFileURL } = require("url");

const settingsPath = process.argv[1];
const usagePath = process.argv[2];
const auditPath = process.argv[3];
const rule = process.argv[4];
const nowUtc = process.argv[5];
const maxRules = Math.max(1, Number(process.argv[6]) || 150);

async function pathExists(filePath) {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJson(filePath, fallback) {
  if (!(await pathExists(filePath))) return fallback;
  try {
    return JSON.parse(await fsp.readFile(filePath, "utf8"));
  } catch {
    return fallback;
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

async function applyMutation() {
  const settings = await readJson(settingsPath, {});
  if (!settings.permissions || typeof settings.permissions !== "object") {
    settings.permissions = {};
  }
  if (!Array.isArray(settings.permissions.allow)) {
    settings.permissions.allow = [];
  }

  const usage = await readJson(usagePath, {});
  if (!usage.managedRules || typeof usage.managedRules !== "object") {
    usage.managedRules = {};
  }

  const allow = settings.permissions.allow;
  let settingsChanged = false;
  let usageChanged = false;

  let added = false;
  if (!allow.includes(rule)) {
    allow.push(rule);
    settingsChanged = true;
    added = true;
    await appendAudit("auto_add", { rule });
  }

  // LA-02: provenance is recorded ONLY when the hook itself added the rule. A
  // rule that already existed in settings.local.json is user-authored —
  // writing a managedRules record for it falsely attributed an owner rule to
  // UKit (reset/sanitizer would then delete it). Already-managed rules keep
  // their lastSeen fresh for TTL pruning, and legacy records (no `added`
  // flag) are never laundered into proven ones by mere usage.
  const prevMeta = usage.managedRules[rule];
  if (added) {
    usage.managedRules[rule] = {
      firstSeen:
        prevMeta && typeof prevMeta === "object" && prevMeta.firstSeen
          ? prevMeta.firstSeen
          : nowUtc,
      lastSeen: nowUtc,
      added: true,
      addedBy: "auto-allow-bash/prov2",
    };
    usageChanged = true;
  } else if (prevMeta && typeof prevMeta === "object" && prevMeta.lastSeen !== nowUtc) {
    usage.managedRules[rule] = { ...prevMeta, lastSeen: nowUtc };
    usageChanged = true;
  }
  // else: the rule pre-existed with no managed record — leave it unrecorded.

  const managedSorted = Object.entries(usage.managedRules).sort((a, b) => {
    const ta = Date.parse(a[1]?.lastSeen || "") || 0;
    const tb = Date.parse(b[1]?.lastSeen || "") || 0;
    return tb - ta;
  });

  if (managedSorted.length > maxRules) {
    const evict = managedSorted.slice(maxRules);
    for (const [evictRule] of evict) {
      delete usage.managedRules[evictRule];
      usageChanged = true;
      const idx = allow.indexOf(evictRule);
      if (idx !== -1) {
        allow.splice(idx, 1);
        settingsChanged = true;
      }
      await appendAudit("auto_prune_cap", { rule: evictRule, maxRules });
    }
  }

  if (settingsChanged) {
    await writeJsonAtomic(settingsPath, settings);
  }
  if (usageChanged) {
    await writeJsonAtomic(usagePath, usage);
  }
}

(async () => {
  // The lock directory lives beside the usage file, so its parent must exist BEFORE
  // the lock is taken — a first-ever run in a fresh project would otherwise fail
  // mkdir with ENOENT.
  await fsp.mkdir(path.dirname(settingsPath), { recursive: true });
  await fsp.mkdir(path.dirname(usagePath), { recursive: true });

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
    // Degraded install (runtime module missing): fail closed. Writing permission
    // state unlocked silently dropped allow rules under concurrency; skipping only
    // costs the normal permission prompt for this one command.
    return;
  }
  // The default 1.2s slice is shorter than the queue a burst of parallel hooks builds on a
  // loaded host, so waiters gave up "busy" and lost their rule (measured: 194 busy drops in
  // 165 bursts of 30). A longer slice is still BOUNDED — lockBudgetMs takes the min with the
  // remaining hook deadline minus the cleanup reserve — and exhaustion stays fail-closed.
  const deadlineMs = lockModule.lockBudgetMs({
    hookDeadlineMs: HOOK_DEADLINE_MS,
    startedAt: LOCK_STARTED_AT,
    maxWaitMs: 3000,
  });
  const outcome = await lockModule.withAsyncLock(usagePath, { deadlineMs }, applyMutation);
  if (!outcome.ok) {
    // busy or aborted: fail closed — write nothing unlocked, exit 0. The drop is journaled
    // (reason + waited ms only — never the rule or command) so a lost allow rule is
    // diagnosable instead of silent.
    if (typeof lockModule.journalDroppedLockMutation === "function") {
      await lockModule.journalDroppedLockMutation(usagePath, { reason: outcome.reason, waitedMs: outcome.waitedMs });
    }
    return;
  }
})().catch(async (error) => {
  // A throw inside the locked mutation (e.g. atomic rename failure) is also a dropped rule.
  // Record only the errno-style code, never the message (it can embed paths/rule text).
  try {
    const code = /^[A-Z0-9_]{2,24}$/.test(String(error && error.code)) ? error.code : "UNKNOWN";
    const lockModule = await import(pathToFileURL(path.join(process.env.UKIT_RUNTIME_DIR || "", "async-lock.mjs")).href);
    await lockModule.journalDroppedLockMutation(process.argv[2], { reason: "error:" + code, waitedMs: Date.now() - LOCK_STARTED_AT });
  } catch {}
});
' "$SETTINGS_LOCAL" "$USAGE_FILE" "$AUDIT_FILE" "$RULE" "$NOW_UTC" "$MAX_RULES" >/dev/null 2>&1 || true

exit 0
