# hook-input.sh — bounded stdin staging for UKit hook wrappers.
#
# H01 fix: wrappers must never materialize unbounded stdin in a shell
# variable before any deadline is armed. Source this file, stage stdin
# through ukit_stage_hook_input, then hand UKIT_INPUT_FILE (a path, never
# the payload) to Node or read a bounded view via command substitution.
#
# R4.5 fix (critical): staging itself is bounded. The previous version read the
# capped prefix and then drained stdin with an unconditional `cat > /dev/null`,
# so a producer that opens the pipe and never closes it held every migrated hook
# — including the fail-closed security gate — open indefinitely, and the
# security gate's deadline could not even start. Staging now:
#   1. copies at most max_bytes + 1 bytes in the BACKGROUND, and
#   2. waits for that copy with a hard staging bound (UKIT_HOOK_STAGE_MS,
#      default 2000). At the bound the reader is killed, so the helper always
#      returns inside the bound — a slow producer can never stall a hook. The
#      default stays under the 3s hook-chain budget so even the fail-closed
#      refusal returns before the harness gives up on this hook.
#
# Contract on a bounded stall (UKIT_HOOK_INPUT_STALLED=1, UKIT_INPUT_TRUNCATED=1):
#   refuse              -> return 2 (fail-closed; an uninspected payload must
#                          never be treated as a clean scan)
#   truncate/temp-file  -> return 0 with a short/empty staged payload, which is
#                          already the consumers' documented degrade path
# An empty staged file must therefore never be interpreted as "no findings"
# by a fail-closed hook — it is a refusal.
#
# The duplicating read descriptor is deliberately left OPEN for the producer:
# we stop waiting on it, we never force a write-side EPIPE.
#
# Usage:
#   source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh"
#   trap ukit_cleanup_hook_input EXIT
#   ukit_stage_hook_input 2097152 truncate || exit 0
#
# Policies:
#   truncate  — keep at most max_bytes; UKIT_INPUT_TRUNCATED=1 on overflow
#   temp-file — same bound; the staged file is the payload transport
#   refuse    — return 2 without staging when stdin exceeds max_bytes
#
# refuse is reserved for fail-closed security hooks (sensitive-data-guard):
# it returns 2 silently and never echoes payload bytes.

ukit_stage_hook_input() {
  local max_bytes="$1" policy="${2:-truncate}"
  local dir file size stage_ms stage_s reader waiter rc
  stage_ms="${UKIT_HOOK_STAGE_MS:-2000}"
  case "$stage_ms" in
    ''|*[!0-9]*) stage_ms=2000 ;;
  esac
  [ "$stage_ms" -gt 0 ] 2>/dev/null || stage_ms=2000
  # `sleep` counts in SECONDS, the bound is configured in milliseconds.
  printf -v stage_s '%d.%03d' $((stage_ms / 1000)) $((stage_ms % 1000))
  dir="$(mktemp -d "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")" || return 1
  file="$dir/payload"
  # Dedicated read descriptor: the background reader must not race with the
  # wrapper's own stdin consumers, and it must stay open for the producer. With
  # no stdin at all (invoked with fd 0 closed) the dup fails; fall back to the
  # reader's own stdin, which then reads an empty payload — the documented
  # "nothing to scan" posture, never a stall.
  # (the redirection on `exec` itself keeps its "Bad file descriptor" off stderr)
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c $((max_bytes + 1)) <&8 > "$file" 2>/dev/null &
    reader=$!
  else
    head -c $((max_bytes + 1)) > "$file" 2>/dev/null &
    reader=$!
  fi
  # Watchdog in a subshell: `wait` on a non-child pid only errors, so this is
  # the portable way to bound the reader on bash 3.2 (macOS). Its own stdio is
  # redirected to the null device so it can never hold the hook's output pipes
  # open (which would stall the harness's close-after-earliest-eof contract).
  # The copy of this shell that becomes the watchdog still carries the caller's EXIT
  # trap until it has reset it; a kill in that instant runs the cleanup twice. The
  # marker is part of the copy, so its cleanup does nothing.
  UKIT_HOOK_FORKING=1
  ( sleep "$stage_s" 2>/dev/null; kill -9 "$reader" 2>/dev/null ) <&- >/dev/null 2>&1 &
  waiter=$!
  UKIT_HOOK_FORKING=0
  wait "$reader" 2>/dev/null
  rc=$?
  kill "$waiter" 2>/dev/null
  wait "$waiter" 2>/dev/null
  UKIT_HOOK_INPUT_STALLED=0
  if [ "$rc" -ne 0 ]; then
    UKIT_HOOK_INPUT_STALLED=1
    if [ "$policy" = "refuse" ]; then
      # Fail-closed: an unstaged payload was never inspected, and 1 is a
      # *non-blocking* hook error — the gate would let unscannable input through.
      exec 8<&-
      rm -rf "$dir"
      UKIT_INPUT_FILE=""
      UKIT_INPUT_TRUNCATED=0
      return 2
    fi
  fi
  # Stop waiting on a producer that may hold the pipe open forever, and drop our
  # read descriptor while the producer keeps its own write end (never an EPIPE).
  exec 8<&-
  size="$(wc -c < "$file" | tr -d '[:space:]')"
  # `rc != 0` here means the staged read was cut off by the staging bound before
  # EOF: completeness cannot be proven, so the payload is flagged truncated even
  # when the bytes that did arrive are under the cap. Consumers already degrade
  # on a short payload; `refuse` never reaches this point.
  UKIT_INPUT_TRUNCATED=0
  [ "$rc" -ne 0 ] && UKIT_INPUT_TRUNCATED=1
  if [ "$size" -gt "$max_bytes" ]; then
    case "$policy" in
      refuse)
        rm -rf "$dir"
        UKIT_INPUT_FILE=""
        return 2
        ;;
      truncate|temp-file)
        truncate -s "$max_bytes" "$file" 2>/dev/null || { rm -rf "$dir"; return 1; }
        UKIT_INPUT_TRUNCATED=1
        ;;
      *)
        rm -rf "$dir"
        return 1
        ;;
    esac
  fi
  UKIT_INPUT_FILE="$file"
  return 0
}

# BUG-C21-01 (SPEC §8 announcement contract): a staged truncation or staging
# stall means the hook is about to inspect an INCOMPLETE payload. Gated hooks
# must announce that instead of silently passing on input they never fully
# read:
#   ukit_input_degraded                    — predicate: staging cut the payload
#   ukit_emit_input_degraded <posture> <hook-name>
#       failclosed → PreToolUse "ask" decision JSON on stdout, then exit 2
#                    (fail-closed gates defer the uninspectable call to a human)
#       advisory   → systemMessage degrade notice on stdout, then exit 0
# Both shapes use the §8 contract keys only; payload bytes are never echoed.
ukit_input_degraded() {
  [ "${UKIT_INPUT_TRUNCATED:-0}" = "1" ] || [ "${UKIT_HOOK_INPUT_STALLED:-0}" = "1" ]
}

# TASK-223 (HK-401): ALL PreToolUse structured permission decisions emit through
# this one helper. The JSON shape is harness-agnostic, but the exit code is NOT:
#   direct Claude Code (UKIT_HOOK_CHAIN_RUNNER unset) — a non-zero exit means the
#     harness DISCARDS stdout, so a decision JSON + exit 2 is dead text rendered
#     as a bare "hook error" with no human-approval path. Emit the JSON and exit 0
#     so `deny`/`ask` actually reaches the permission pipeline. Under
#     permissions.defaultMode=bypassPermissions `ask` is auto-approved (probe
#     verdict 2026-09-20), so refusal call sites pass `deny` directly — the host
#     surfaces a proper "denied" instead of a hook error, still fail-closed.
#   omp chain (UKIT_HOOK_CHAIN_RUNNER=1, exported by hook-chain-runner.mjs) — the
#     bridge parses hookSpecificOutput ONLY when the child exits 2; exit 0
#     short-circuits to {block:false} and would turn every gate fail-open. Emit
#     the JSON and exit 2 exactly as before.
# stderr still carries the BLOCKED line on every path — the model needs the
# block reason regardless of which stdout contract the harness honors.
ukit_emit_permission_decision() {
  local decision="${1:-ask}" reason="${2:-UKit deferred this tool call to a human decision.}"
  printf '%s\n' "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"${decision}\",\"permissionDecisionReason\":\"${reason}\"}}"
  echo "BLOCKED: ${reason}" >&2
  if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then
    exit 2
  fi
  exit 0
}

ukit_emit_input_degraded() {
  local posture="${1:-advisory}" hook_name="${2:-hook}"
  if [ "$posture" = "failclosed" ]; then
    ukit_emit_permission_decision ask "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so ${hook_name} cannot prove it safe. UKit defers this to a human decision."
  fi
  printf '%s\n' "{\"systemMessage\":\"UKit ${hook_name}: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input.\"}"
  exit 0
}

# TASK-003 (salvage verdicts from truncated payloads): when the staged payload
# is flagged truncated/stalled, a gated hook may still recover a DECISION-RELEVANT
# field if that field's value is provably COMPLETE — the closing quote AND a
# following `,`/`}` boundary must appear before the cut. Anything else (cut
# inside the string, EOF right after the quote, malformed prefix, missing key)
# is unrecoverable: callers map that to `deny`, never `ask` (bypassPermissions
# auto-approves `ask` on the direct host = gates silently skipped).
#
# Contract:
#   ukit_salvage_tool_field <json-file> <dotted-field>
#     stdout: the decoded string value (single line may contain \n escapes
#             decoded — the value itself is written raw)
#     exit 0 — field recovered AND proven complete
#     exit 3 — unrecoverable / incomplete / malformed / non-string value
#   Budget: UKIT_SALVAGE_BUDGET_MS (default 3000) bounds the node process; the
#   file is already capped by staging (≤2MiB), so no unbounded reads.
#   Single string fields only — this is a salvage step, not a JSON repairer.
ukit_salvage_tool_field() {
  UKIT_SALVAGE_FILE="$1" UKIT_SALVAGE_FIELD="$2" \
  UKIT_SALVAGE_BUDGET_MS="${UKIT_SALVAGE_BUDGET_MS:-3000}" node <<'UKIT_SALVAGE_NODE'
const budget = Number.parseInt(process.env.UKIT_SALVAGE_BUDGET_MS || '3000', 10) || 3000;
setTimeout(() => process.exit(3), budget).unref();
const fs = require('fs');
const fail = () => process.exit(3);
let data;
try {
  data = fs.readFileSync(process.env.UKIT_SALVAGE_FILE || '', 'utf8');
} catch {
  fail();
}
const dotted = String(process.env.UKIT_SALVAGE_FIELD || '').split('.').filter(Boolean);
if (!data || data[0] !== '{' || dotted.length === 0 || dotted.length > 4) fail();

const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const skipWs = (s, i) => { while (i < s.length && isWs(s[i])) i += 1; return i; };
// End index of the string literal starting at `start` (which must be `"`), or -1
// when the string is cut before its closing quote.
const scanStringEnd = (s, start) => {
  for (let i = start + 1; i < s.length; i += 1) {
    const c = s[i];
    if (c === '\\') { i += 1; continue; }
    if (c === '"') return i;
  }
  return -1;
};
// Closing brace matching the `{` at `open` (string-aware), or -1 if unclosed.
const matchBrace = (s, open) => {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (c === '"') {
      const end = scanStringEnd(s, i);
      if (end === -1) return -1;
      i = end;
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
};
// Index of the closer matching the `{`/`[` at `open` (string-aware, mixed
// brackets), or -1 when unclosed/mismatched. A strict mismatch also aborts:
// depth bookkeeping past it would be meaningless.
const matchEnclosure = (s, open) => {
  const stack = [];
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (c === '"') {
      const end = scanStringEnd(s, i);
      if (end === -1) return -1;
      i = end;
      continue;
    }
    if (c === '{' || c === '[') { stack.push(c); continue; }
    if (c === '}' || c === ']') {
      const top = stack.pop();
      if ((c === '}' && top !== '{') || (c === ']' && top !== '[')) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
};
// BUG-C90-14 (FR-002): find `"key"` at THIS object's depth inside [lo, hi) —
// the region bounds are the parent object's braces, so every candidate here is
// top-level by construction. A same-named key inside a NESTED value (object or
// array) must be skipped structurally, never matched: the previous flat
// indexOf scan let `{"nested":{"command":"echo hi"},"command":"rm -rf /"}`
// salvage "echo hi" instead of the real outer field (fail-open on the deny
// gates). Returns the index of the key's `:` or -1.
const findKey = (s, key, lo, hi) => {
  const needle = `"${key}"`;
  for (let i = lo; i < hi; i += 1) {
    const c = s[i];
    if (c === '"') {
      if (s.startsWith(needle, i)) {
        const colon = skipWs(s, i + needle.length);
        if (colon < hi && s[colon] === ':') return colon;
      }
      const end = scanStringEnd(s, i);
      if (end === -1) return -1; // truncated string — nothing provable beyond
      i = end;
      continue;
    }
    if (c === '{' || c === '[') {
      const close = matchEnclosure(s, i);
      if (close === -1 || close >= hi) return -1;
      i = close;
    }
  }
  return -1;
};

// The scan region is INSIDE the current object: [lo, hi) bounds the braces, so
// start after the opening `{` (data[0] === '{' is guaranteed above).
let regionLo = 1;
let regionHi = data.length;
for (let k = 0; k < dotted.length; k += 1) {
  const colon = findKey(data, dotted[k], regionLo, regionHi);
  if (colon === -1) fail();
  const vstart = skipWs(data, colon + 1);
  if (vstart >= data.length) fail();
  const last = k === dotted.length - 1;
  const c = data[vstart];
  if (!last) {
    if (c !== '{') fail();
    const close = matchBrace(data, vstart);
    // An unclosed parent object still bounds the search to what arrived; the
    // leaf's own boundary proof below decides completeness.
    regionLo = vstart + 1;
    regionHi = close === -1 ? data.length : close;
    continue;
  }
  if (c !== '"') fail(); // string fields only
  const end = scanStringEnd(data, vstart);
  if (end === -1) fail(); // cut inside the value — never trust a partial field
  const after = skipWs(data, end + 1);
  if (after >= data.length) fail(); // closed quote but no boundary proof — err closed
  const boundary = data[after];
  if (boundary !== ',' && boundary !== '}') fail();
  try {
    process.stdout.write(JSON.parse(data.slice(vstart, end + 1)));
  } catch {
    fail();
  }
  process.exit(0);
}
fail();
UKIT_SALVAGE_NODE
}

ukit_cleanup_hook_input() {
  # TASK-019: emit the telemetry finish marker while the staged payload file
  # still exists (its mtime is the envelope start). Strictly advisory — the
  # marker never touches the hook's exit status, stdout, or stderr. The hook's
  # own exit status is captured BEFORE this function's conditionals reset $?.
  local __ukit_tel_rc=$?
  [ "${UKIT_HOOK_FORKING:-0}" = "1" ] && return 0
  if [ "${UKIT_TEL_ARMED:-}" = "1" ] && command -v ukit_hook_telemetry_finish >/dev/null 2>&1; then
    UKIT_TEL_RC="$__ukit_tel_rc" ukit_hook_telemetry_finish
  fi
  if [ -n "${UKIT_INPUT_FILE:-}" ] && [ -f "$UKIT_INPUT_FILE" ]; then
    rm -f "$UKIT_INPUT_FILE"
    rmdir "$(dirname "$UKIT_INPUT_FILE")" 2>/dev/null || true
  fi
  UKIT_INPUT_FILE=""
  UKIT_INPUT_TRUNCATED=0
  UKIT_HOOK_INPUT_STALLED=0
}
