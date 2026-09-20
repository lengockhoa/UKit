#!/bin/bash
# PreToolUse hook: Block dangerous bash commands
# Matched on: Bash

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
    # TASK-003: `deny`, not `ask` — ask auto-approves under bypassPermissions.
    ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so dangerous-command gate cannot prove it safe."
  fi
# BUG-C21-01 / TASK-003: a truncated/stalled staged payload used to be announced
# as a blanket `ask` — but `ask` auto-approves under bypassPermissions (direct
# host) = the gate silently skipped. Now the degraded path first attempts a
# bounded salvage of tool_input.command: a COMPLETE recovered command still gets
# the normal verdict below; an unrecoverable/incomplete one is refused with
# `deny` (the only verdict both hosts treat as closed — review R1-1).
if ukit_input_degraded; then
  if UKIT_SALVAGED_COMMAND="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_input.command")"; then
    UKIT_SALVAGE_ACTIVE=1
  else
    ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the command could not be recovered, so dangerous-command gate cannot prove it safe."
  fi
fi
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
    # TASK-223 + TASK-003: same emit shape as ukit_emit_permission_decision —
    # under a direct host the JSON only reaches the permission pipeline on exit
    # 0; the omp chain needs exit 2 (marker exported by hook-chain-runner.mjs).
    # The decision is `deny`, never `ask`: bypassPermissions auto-approves ask.
    printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so dangerous-command gate cannot prove it safe."}}'
    echo "BLOCKED: dangerous-command gate could not inspect a truncated/stalled payload; refused fail-closed." >&2
    if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then exit 2; fi
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
if [ "${UKIT_SALVAGE_ACTIVE:-0}" = "1" ]; then
  # TASK-003: degraded path already recovered a COMPLETE command — skip the
  # normal extraction (the staged prefix would not parse anyway).
  COMMAND="$UKIT_SALVAGED_COMMAND"
else
INPUT="$(cat "$UKIT_INPUT_FILE")"
# jq is not installed on stock macOS. Keep jq as the low-latency normal path, but use
# UKit's required Node runtime as a fallback so its absence cannot silently disable the gate.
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
fi

if [ -z "$COMMAND" ]; then
  exit 0
fi

# A command like `grep "rm -rf" file.sh` or `echo "rm -rf /"` merely mentions the
# text of a dangerous pattern as data — it does not execute it. Naively substring-matching
# the raw command line false-positives on any search/print of that text. Scrub quoted
# spans before pattern-matching, but ONLY when the invoked command is a pure text tool
# AND its output cannot reach a shell (no piping into bash/sh/zsh/eval/xargs), since
# `echo "rm -rf /" | bash` really does execute the quoted text.
SAFE_TEXT_CMD_REGEX='^(grep|egrep|fgrep|rg|ag|awk|sed|echo|printf|cat)$'
PIPE_TO_SHELL_REGEX='\|[[:space:]]*(bash|sh|zsh|eval|xargs)([[:space:]]|$)'

CMD_HEAD=$(echo "$COMMAND" | sed -E 's/^[[:space:]]*//' | awk '{print $1}' | xargs -I{} basename {} 2>/dev/null)

SCAN_COMMAND="$COMMAND"
if echo "$CMD_HEAD" | grep -qE "$SAFE_TEXT_CMD_REGEX" && ! echo "$COMMAND" | grep -qE "$PIPE_TO_SHELL_REGEX"; then
  SCAN_COMMAND=$(printf '%s' "$COMMAND" | sed -E "s/'[^']*'/'Q'/g; s/\"[^\"]*\"/\"Q\"/g")
fi

# Dangerous patterns to block
DANGEROUS_PATTERNS=(
  "rm -rf /"
  "rm -rf ~"
  "rm -rf \\.?\\.([[:space:]]|$)"
  "git push --force"
  "git push -f "
  "git reset --hard"
  "git clean -fd"
  "git checkout \."
  "git restore \."
  "> /dev/sda"
  "mkfs\."
  ":(){ :|:& };:"
  "dd if=/dev/"
)

# Dangerous detections surface as a structured decision (stdout JSON). TASK-223:
# emission is centralized in ukit_emit_permission_decision — exit 0 on the direct
# host (where a non-zero exit would discard the JSON as a bare "hook error"),
# exit 2 inside the omp chain (whose bridge only parses stdout on code 2).
# Probe verdict (2026-09-20, spec step 4): this repo runs
# permissions.defaultMode=bypassPermissions, where an exit-0 `ask` auto-approves —
# dead for refusals. So the direct host gets `deny` (a proper denied surface, still
# fail-closed); the omp chain keeps `ask` (the host boundary prompts the human).
# The raw command and the matched pattern are NEVER echoed — arguments and comments can
# carry secrets, and the pattern text itself restates the dangerous command.
emit_dangerous_decision() {
  REASON="$1"
  if command -v ukit_emit_permission_decision >/dev/null 2>&1; then
    if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then
      ukit_emit_permission_decision ask "$REASON"
    else
      ukit_emit_permission_decision deny "$REASON"
    fi
  fi
  # Helper unavailable (pre-install tree): keep the safe inline parity — the
  # direct host gets deny + exit 0, the chain gets ask + exit 2.
  if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then
    printf '%s\n' "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"ask\",\"permissionDecisionReason\":\"$REASON\"}}"
    echo "BLOCKED: $REASON" >&2
    exit 2
  fi
  printf '%s\n' "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"deny\",\"permissionDecisionReason\":\"$REASON\"}}"
  echo "BLOCKED: $REASON" >&2
  exit 0
}

for pattern in "${DANGEROUS_PATTERNS[@]}"; do
  if echo "$SCAN_COMMAND" | grep -qE "$pattern"; then
    emit_dangerous_decision "Dangerous command pattern detected; it could cause irreversible damage. UKit defers this to a human decision."
  fi
done

# Handle rm commands: allow safe cleanup targets only, defer everything else to a human.
# Direct rm invocations are parsed per shell segment (`;`, `&`, `|` split) with per-target
# allowlist evaluation: split flags (`rm -r -f`, `rm --force -r`) register, and one
# allowlisted word can never legitimise a sibling target (`rm -rf dist /`). A whole-command
# fallback still catches rm inside wrapped/quoted contexts (`bash -c "rm -r -f /x"`) and
# flags placed after targets (`rm src -rf`), where segment parsing cannot see rm as a head.
SAFE_DELETE_REGEX='(^|[[:space:]])(\./)?(dist|build|coverage|\.next|\.nuxt|\.turbo|tmp|temp|\.cache|node_modules)(/|[[:space:]]|$)'
UNSAFE_TARGET_REGEX='(^|[[:space:]])(/|~|\.\.?($|/)|\.($|/))'
SAFE_ONE_TARGET_REGEX='^(\./)?(dist|build|coverage|\.next|\.nuxt|\.turbo|tmp|temp|\.cache|node_modules)(/.*)?$'
UNSAFE_ONE_TARGET_REGEX='^(/.*|~|~/.*|\.\.|\.\./.*|\.)$'
RM_WORD_REGEX=$'(^|[;&|[:space:]"\x27])rm([[:space:]"\x27]|$)'

# TASK-013 / SPEC §10: canonical-path containment for the name allowlist. A
# target that passes SAFE_ONE_TARGET_REGEX must ALSO resolve inside
# realpath(projectRoot) — a `dist` symlinked outside the project (or a `..`
# segment) downgrades the segment to the generic verdict, never allow.
#
# ukit_canonical_path mirrors GNU `realpath -m` semantics portably:
#   1. `realpath -m` (GNU/coreutils) when supported;
#   2. ONE documented fallback — stock macOS `realpath` cannot resolve
#      nonexistent paths, so resolve the deepest existing ancestor and append
#      the lexical remainder (equivalent for containment);
#   3. `realpath` itself absent → empty output → fail closed (unresolved-
#      generic), never silently allow.
ukit_canonical_path() {
  __u_p="$1"
  __u_out=$(realpath -m -- "$__u_p" 2>/dev/null) && [ -n "$__u_out" ] && { printf '%s' "$__u_out"; return 0; }
  __u_rest=""
  while [ -n "$__u_p" ] && [ "$__u_p" != "/" ] && [ ! -e "$__u_p" ] && [ ! -L "$__u_p" ]; do
    __u_rest="/${__u_p##*/}${__u_rest}"
    __u_p="${__u_p%/*}"
  done
  [ -z "$__u_p" ] && __u_p="/"
  __u_out=$(realpath -- "$__u_p" 2>/dev/null) || return 1
  printf '%s%s' "$__u_out" "$__u_rest"
}

# Project-root canonical prefix, resolved once before the segment loop. Targets
# are interpreted relative to the project root (the host's rm cwd), not the
# hook's own cwd. An unresolvable root fails closed: no allowlist target can
# prove containment against an unknown root.
UKIT_PROJECT_ROOT_CANON=$(ukit_canonical_path "${CLAUDE_PROJECT_DIR:-$PWD}")

RM_VERDICT_UNSAFE=0
RM_VERDICT_GENERIC=0
RM_DIRECT_SEEN=0
set -f
while IFS= read -r segment; do
  [ -n "$segment" ] || continue
  seg_head=$(printf '%s' "$segment" | sed -E 's/^[[:space:]]*//' | awk '{print $1}' | xargs -I{} basename {} 2>/dev/null)
  [ "$seg_head" = "rm" ] || continue
  seg_flags=$(printf '%s' "$segment" | awk '{for(i=2;i<=NF;i++){if($i=="--")break;if($i ~ /^-/)printf "%s\n",$i;else break}}')
  seg_has_r=0
  seg_has_f=0
  for flag in $seg_flags; do
    case "$flag" in
      --recursive) seg_has_r=1 ;;
      --force) seg_has_f=1 ;;
      --*) ;;
      -*) case "$flag" in *[rR]*) seg_has_r=1 ;; esac
          case "$flag" in *f*) seg_has_f=1 ;; esac ;;
    esac
  done
  [ "$seg_has_r" -eq 1 ] && [ "$seg_has_f" -eq 1 ] || continue
  RM_DIRECT_SEEN=1
  seg_targets=$(printf '%s' "$segment" | awk '{saw=0;for(i=2;i<=NF;i++){if(!saw){if($i=="--"){saw=1;continue}if($i ~ /^-/)continue;saw=1;printf "%s\n",$i}else if($i !~ /^-/)printf "%s\n",$i}}')
  seg_all_safe=1
  seg_any_unsafe=0
  for target in $seg_targets; do
    # Strip ONE trailing slash so `dist/` matches the allowlist — but never shrink a
    # bare `/` (or `~`) to an empty string, which would silently dodge the unsafe check.
    if [ "${#target}" -gt 1 ]; then target="${target%/}"; fi
    if printf '%s' "$target" | grep -qE "$UNSAFE_ONE_TARGET_REGEX"; then
      seg_any_unsafe=1
      seg_all_safe=0
    elif printf '%s' "$target" | grep -qE "$SAFE_ONE_TARGET_REGEX"; then
      # Containment gate (TASK-013): the allowlisted NAME is not enough — the
      # canonical target must live inside the canonical project root. `..`
      # segments and unresolvable/missing realpath fail closed to generic.
      case "$target" in
        *..*) seg_all_safe=0 ;;
        *)
          case "$target" in /*) __t_abs="$target" ;; *) __t_abs="$UKIT_PROJECT_ROOT_CANON/$target" ;; esac
          __t_canon=$(ukit_canonical_path "$__t_abs")
          if [ -z "$UKIT_PROJECT_ROOT_CANON" ] || [ -z "$__t_canon" ]; then
            seg_all_safe=0
          else
            case "$__t_canon" in
              "$UKIT_PROJECT_ROOT_CANON"/*) : ;;
              *) seg_all_safe=0 ;;
            esac
          fi
          ;;
      esac
    else
      seg_all_safe=0
    fi
  done
  if [ "$seg_any_unsafe" -eq 1 ]; then RM_VERDICT_UNSAFE=1
  elif [ "$seg_all_safe" -eq 0 ]; then RM_VERDICT_GENERIC=1
  fi
done <<SEGMENTS
$(printf '%s' "$SCAN_COMMAND" | tr ';&|' '\n\n\n')
SEGMENTS
set +f

if [ "$RM_DIRECT_SEEN" -eq 0 ] && echo "$SCAN_COMMAND" | grep -qE "$RM_WORD_REGEX" \
  && echo "$SCAN_COMMAND" | grep -qE "(^|[[:space:]])--recursive|(^|[[:space:]])-[a-zA-Z]*[rR]" \
  && echo "$SCAN_COMMAND" | grep -qE "(^|[[:space:]])--force|(^|[[:space:]])-[a-zA-Z]*f"; then
  # Unsafe wins over the allowlist here: a safe word elsewhere in the line must never
  # legitimise an absolute/home/parent target we can also see.
  if echo "$SCAN_COMMAND" | grep -qE "$UNSAFE_TARGET_REGEX"; then
    RM_VERDICT_UNSAFE=1
  elif ! echo "$SCAN_COMMAND" | grep -qE "$SAFE_DELETE_REGEX"; then
    RM_VERDICT_GENERIC=1
  fi
fi

if [ "$RM_VERDICT_UNSAFE" -eq 1 ]; then
  emit_dangerous_decision "Unsafe delete target detected; recursive force-delete could cause irreversible damage. UKit defers this to a human decision."
elif [ "$RM_VERDICT_GENERIC" -eq 1 ]; then
  emit_dangerous_decision "Recursive force-delete outside safe cleanup targets (dist/build/coverage/.next/.nuxt/.turbo/tmp/.cache/node_modules) is destructive. UKit defers this to a human decision."
fi

exit 0
