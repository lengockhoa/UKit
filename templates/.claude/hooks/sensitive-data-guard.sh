#!/bin/bash
# PreToolUse (Read|Grep|Bash) + UserPromptSubmit hook: sensitive-data gate.
#
# Blocks sensitive data — API keys, private keys, credentials, secret files —
# from being sent to the AI. Detection is format-true only (owner directive
# "chặn khi thấy rõ" after repeated false positives): a text match must itself
# BE a credential — a vendor-formatted key, a private key block, or a JWT.
# Keyword-assignment guessing and loose bearer matching are gone on purpose;
# code, config snippets, hashes and encoded blobs flow. Detection covers three
# egress channels into model context:
#   1. Read/Grep of secret files (.env*, *.pem, id_rsa, credentials.json, ...)
#   2. Bash commands that dump secrets (cat .env, bare `env`, curl -u user:pass,
#      URL-embedded credentials, any high-confidence token in the command text)
#   3. UserPromptSubmit prompt text containing high-confidence secret patterns;
#      complete machine-generated envelopes are delivered with a redacted advisory
#
# FAIL-CLOSED on detection (exit 2). Never echoes the detected value — only a
# redacted preview plus a truncated sha256 (12 hex chars: enough for the human
# to verify, not enough for the model to forge an allowlist entry).
#
# User escape hatches (explicit human action only):
#   - security.sensitiveDataGate=false in .ukit/storage/config.json disables the gate
#   - .ukit/storage/security/allowlist.json { values: [sha256...], paths: [...] }
#     approves exact secrets / file paths (protect-files.sh blocks model edits there)
#
# Fails open only when there is nothing to scan (malformed stdin, no channel):
# a broken gate must not brick every session, but every real detection blocks.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOOK_DIR="$SCRIPT_DIR"
SCRIPT_PATH="$HOOK_DIR/../ukit/runtime/sensitive-value-scanner.mjs"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
# Bounded stdin (H01). TASK-003: staging uses `truncate` so a cut payload can be
# SALVAGED — when the decision-relevant field is provably complete the guard
# runs the real scan on it; when it cannot be recovered the gate refuses
# fail-closed (exit 2 + §8 systemMessage, never `ask`: bypassPermissions
# auto-approves `ask` on the direct host — review R1-1).
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  ukit_stage_hook_input 2097152 truncate
  STAGE_RC=$?
  if [ "$STAGE_RC" -ne 0 ]; then
    # BUG-C21-02: a fail-closed refusal must never be a SILENT block — emit the
    # §8 reason (labels only, no payload bytes) so the user sees why it stopped.
    # Any non-zero rc is fail-closed: rc=1 is a staging infra failure and a bare
    # exit 1 is a *non-blocking* hook error that would let unscanned input pass.
    printf '%s\n' '{"systemMessage":"UKit sensitive-data gate blocked this call: the payload could not be staged within bounds (oversized or stalled stdin), so it was never scanned. Fail-closed — reduce the payload or check for a stalled producer."}'
    echo 'BLOCKED (sensitive data gate): payload could not be staged within bounds; never scanned (fail-closed).' >&2
    exit 2
  fi
  # TASK-003 degraded-path salvage: recover hook_event_name + the channel's
  # scanned field (prompt for UserPromptSubmit; tool_name + the decision field
  # for PreToolUse Read/Grep/Bash). Every salvage step must prove its field
  # COMPLETE; any failure refuses fail-closed — a partial field is never
  # scanned (a truncated dangerous shape could parse benign = fail-open).
  if ukit_input_degraded; then
    __ukit_salvage_fail() {
      printf '%s\n' '{"systemMessage":"UKit sensitive-data gate blocked this call: the tool-call payload was truncated or stalled during stdin staging and its scanned field could not be recovered intact, so it was never scanned. Fail-closed — reduce the payload or check for a stalled producer."}'
      echo 'BLOCKED (sensitive data gate): truncated/stalled payload; scanned field unrecoverable — refused fail-closed.' >&2
      exit 2
    }
    UKIT_SALVAGED_EVENT="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "hook_event_name")" || __ukit_salvage_fail
    UKIT_SALVAGED_TOOL_NAME=""
    UKIT_SALVAGED_FIELD_NAME=""
    UKIT_SALVAGED_FIELD_VALUE=""
    case "$UKIT_SALVAGED_EVENT" in
      UserPromptSubmit)
        UKIT_SALVAGED_FIELD_NAME="prompt"
        UKIT_SALVAGED_FIELD_VALUE="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "prompt")" || __ukit_salvage_fail
        ;;
      PreToolUse)
        UKIT_SALVAGED_TOOL_NAME="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_name")" || __ukit_salvage_fail
        case "$UKIT_SALVAGED_TOOL_NAME" in
          Read) UKIT_SALVAGED_FIELD_NAME="file_path" ;;
          Grep) UKIT_SALVAGED_FIELD_NAME="path" ;;
          Bash) UKIT_SALVAGED_FIELD_NAME="command" ;;
          *) __ukit_salvage_fail ;;
        esac
        UKIT_SALVAGED_FIELD_VALUE="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_input.$UKIT_SALVAGED_FIELD_NAME")" || __ukit_salvage_fail
        ;;
      *) __ukit_salvage_fail ;;
    esac
    UKIT_SALVAGE_ACTIVE=1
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
    # Fail-closed: an unstaged/oversized payload was never inspected
    # (exit 2 blocks; 1 would be a non-blocking hook error). BUG-C21-02: the
    # refusal announces its §8 reason — a silent block is indistinguishable
    # from a stall in the UI.
    rm -f "$UKIT_INPUT_FILE"
    printf '%s\n' '{"systemMessage":"UKit sensitive-data gate blocked this call: the payload could not be staged within bounds (oversized or stalled stdin), so it was never scanned. Fail-closed — reduce the payload or check for a stalled producer."}'
    echo 'BLOCKED (sensitive data gate): payload could not be staged within bounds; never scanned (fail-closed).' >&2
    exit 2
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" SCRIPT_PATH="$SCRIPT_PATH" UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" UKIT_SALVAGE_ACTIVE="${UKIT_SALVAGE_ACTIVE:-0}" UKIT_SALVAGED_EVENT="${UKIT_SALVAGED_EVENT:-}" UKIT_SALVAGED_TOOL_NAME="${UKIT_SALVAGED_TOOL_NAME:-}" UKIT_SALVAGED_FIELD_NAME="${UKIT_SALVAGED_FIELD_NAME:-}" UKIT_SALVAGED_FIELD_VALUE="${UKIT_SALVAGED_FIELD_VALUE:-}" node <<'NODE'
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
// BUG-C21-03 (chosen posture: FAIL-CLOSED, parity with the staging refusal):
// a wedged scan must never pass an uninspected payload. The deadline emits a
// redacted §8 degrade reason and exits 2 — never a silent exit-0 pass.
setTimeout(() => {
  try {
    process.stdout.write(`${JSON.stringify({
      systemMessage: 'UKit sensitive-data gate timed out before finishing its scan; blocked fail-closed rather than pass an uninspected payload.',
    })}\n`);
  } catch {}
  try {
    // stderr mirror: piped stdout is async and process.exit() can truncate the
    // pending write — without this the block can arrive with no visible reason.
    process.stderr.write('BLOCKED (sensitive data gate): scan timed out; blocked fail-closed rather than pass an uninspected payload.\n');
  } catch {}
  process.exit(2);
}, HOOK_DEADLINE_MS).unref();
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { createHash } = require('crypto');

// BUG-C21-04: every fs call below is async — a sync read on a stalled mount
// parks the event loop and the deadline above could never fire.
void (async () => {
let rawInput = '';
try { rawInput = await fsp.readFile(process.env.INPUT_FILE || '', 'utf8'); } catch {}
const payload = (() => {
  try {
    const parsed = JSON.parse(rawInput);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
})();

// TASK-003: on the degraded path the staged prefix cannot parse, so the shell
// handed us the provably-COMPLETE salvaged fields — reconstruct just enough
// payload for the normal channel scan below.
if (process.env.UKIT_SALVAGE_ACTIVE === '1' && process.env.UKIT_SALVAGED_EVENT) {
  payload.hook_event_name = process.env.UKIT_SALVAGED_EVENT;
  if (process.env.UKIT_SALVAGED_EVENT === 'PreToolUse' && process.env.UKIT_SALVAGED_TOOL_NAME) {
    payload.tool_name = process.env.UKIT_SALVAGED_TOOL_NAME;
    payload.tool_input = {};
    if (process.env.UKIT_SALVAGED_FIELD_NAME) {
      payload.tool_input[process.env.UKIT_SALVAGED_FIELD_NAME] = process.env.UKIT_SALVAGED_FIELD_VALUE;
    }
  } else if (process.env.UKIT_SALVAGED_EVENT === 'UserPromptSubmit') {
    payload.prompt = process.env.UKIT_SALVAGED_FIELD_VALUE;
  }
}

const projectRoot = process.env.PROJECT_ROOT || process.cwd();

async function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(await fsp.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

const config = await readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'config.json'), null);
if (config && config.security && config.security.sensitiveDataGate === false) {
  process.exit(0);
}

const allowlist = (await readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'security', 'allowlist.json'), null)) || {};
const allowedValueHashes = new Set(
  Array.isArray(allowlist.values) ? allowlist.values.filter((v) => typeof v === 'string') : [],
);
const allowedPaths = Array.isArray(allowlist.paths) ? allowlist.paths.filter((p) => typeof p === 'string') : [];

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function pathAllowed(filePath) {
  const normalized = String(filePath).replace(/\\/g, '/').trim();
  let relative = normalized;
  try {
    relative = path.relative(projectRoot, normalized);
  } catch {
    // keep normalized
  }
  return allowedPaths.some((allowed) => allowed === normalized || allowed === relative);
}

// --- high-confidence secret value scan (TASK-039: shared runtime module) ---
// The token-pattern definitions and matching live in the shared runtime
// module ukit/runtime/sensitive-value-scanner.mjs (manifest requires:
// ukit-runtime-scripts) — there is deliberately NO local pattern copy here, so
// the hook and the PROJECT_IMPORTANT renderer can never drift apart. File/path
// classification and Bash command shapes stay in this hook.
// Leak-safety: the scanner returns labels only — never a value, excerpt, or
// hash — so blocked-prompt previews can no longer print a value's truncated
// sha256; the redacted block message says the value is withheld instead.
const SCANNER_PATH = process.env.SCRIPT_PATH || '';
let scannerModule = null;
let scannerTried = false;
async function loadScanner() {
  if (scannerTried) return scannerModule;
  scannerTried = true;
  try {
    const { pathToFileURL } = require('url');
    scannerModule = await import(pathToFileURL(SCANNER_PATH).href);
  } catch {
    scannerModule = null;
  }
  return scannerModule;
}

// The gate is fail-closed on detection AND on scanner availability: a missing
// or crashing scanner must never silently bypass a channel that could carry a
// secret (the module is shipped by ukit-runtime-scripts, which the manifest
// declares this hook requires). Same redacted block shape as a detection.
function blockScannerUnavailable() {
  process.stderr.write(
    'BLOCKED (sensitive data gate unavailable): the shared scanner module '
    + 'ukit/runtime/sensitive-value-scanner.mjs is missing or failed to load, '
    + 'so this payload cannot be proven clean. Run `ukit install` to restore it.\n',
  );
  process.stdout.write(`${JSON.stringify({
    systemMessage: 'UKit blocked this call: the sensitive-data scanner module is unavailable (fail-closed). Run `ukit install`.',
  })}\n`);
  process.exit(2);
}

// --- secret file classification ---
function classifySecretFile(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const normalized = filePath.replace(/\\/g, '/').trim();
  const rawBase = normalized.split('/').pop();
  if (!rawBase) return null;
  const base = rawBase.toLowerCase();
  if (base.endsWith('.env.example')) return null;
  if (base === '.env' || base.startsWith('.env.')) return 'dotenv/secret env file';
  if (base.endsWith('.pub') || base.endsWith('.public')) return null;
  if (/^id_(rsa|dsa|ecdsa|ed25519)(\.|$)/.test(base)) return 'SSH private key';
  if (/\.(pem|key|p12|pfx|keystore|jks)$/.test(base)) return 'key/certificate file';
  if (/^credentials\.(json|ya?ml|txt|ini)$/.test(base)) return 'credentials file';
  if (/^service[_-]?account.*\.json$/.test(base)) return 'service-account key file';
  if (base === '.npmrc' || base === '.netrc' || base === '.htpasswd') return 'credentials file';
  if (/^secrets?\.(json|ya?ml|txt|ini|env)$/.test(base)) return 'secrets file';
  if (/(^|\/)\.aws\/credentials$/i.test(normalized)) return 'AWS credentials file';
  return null;
}

// --- bash command shapes that dump secrets ---
const DUMP_VERBS = new Set([
  'cat', 'head', 'tail', 'less', 'more', 'zless', 'zcat', 'xxd', 'strings',
  'base64', 'od', 'hexdump', 'bat', 'grep', 'egrep', 'fgrep', 'rg', 'awk', 'sed',
]);

function scanBashShapes(command) {
  const found = [];
  const segments = command.split(/\|\||&&|;|\||\n/);
  for (const rawSegment of segments) {
    const segment = rawSegment.trim();
    if (!segment) continue;
    const tokens = segment.split(/\s+/);
    const head = tokens[0].replace(/^["']+|["']+$/g, '');

    if ((head === 'env' || head === 'printenv' || head === 'history') && tokens.length === 1) {
      found.push({ label: `bare \`${head}\` dumps environment/history (may contain tokens)`, value: segment });
      continue;
    }
    if (head === 'export' && (tokens[1] === '-p' || tokens[1] === '--print')) {
      found.push({ label: 'bare `export -p` dumps all environment variables', value: segment });
      continue;
    }

    if (DUMP_VERBS.has(head)) {
      for (const token of tokens.slice(1)) {
        const cleaned = token.replace(/^["']+|["',:]+$/g, '');
        const kind = classifySecretFile(cleaned);
        if (kind && !pathAllowed(cleaned)) {
          found.push({ label: `${head} reads ${kind}`, value: cleaned, isPath: true });
        }
      }
    }

    // `-u/--user user:pass` is only credentials on tools that authenticate with it.
    // The same flag shape on docker/runuser/chown (`--user 1000:1000`, a uid:gid pair)
    // is NOT a secret — matching it anyway false-positives every containerised test run.
    const headBase = head.replace(/^.*\//, '');
    const CRED_USER_TOOLS = new Set(['curl', 'wget', 'ftp', 'lftp', 'aria2c', 'http', 'https']);
    const inlineUser = /(^|\s)(-u|--user)\s+["']?([^\s"':]+):([^\s"']+)/.exec(segment);
    if (inlineUser && CRED_USER_TOOLS.has(headBase)) {
      // Even on credential tools, a purely numeric pair is a uid:gid, not a password.
      const numericIds = /^\d+$/.test(inlineUser[3]) && /^\d+$/.test(inlineUser[4]);
      if (!numericIds) {
        found.push({ label: 'curl/wget inline credentials (-u user:password)', value: segment });
      }
    }
    if (/https?:\/\/[^\s/@'"]+:[^\s/@'"]+@/.test(segment)) {
      found.push({ label: 'URL with embedded credentials (user:pass@host)', value: segment });
    }
  }
  return found;
}

// --- channel wiring ---
const event = String(payload.hook_event_name || '');
const toolName = String(payload.tool_name || '');
const toolInput = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};

const textChannels = [];
const filePathChannels = [];
let bashCommand = null;

if (event === 'UserPromptSubmit') {
  const prompt = [payload.prompt, payload.user_prompt, payload.text].find(
    (candidate) => typeof candidate === 'string' && candidate.trim(),
  );
  if (prompt) textChannels.push({ channel: 'prompt', text: prompt });
} else if (event === 'PreToolUse') {
  if (toolName === 'Read' && typeof toolInput.file_path === 'string') {
    filePathChannels.push(toolInput.file_path);
  } else if (toolName === 'Grep') {
    if (typeof toolInput.path === 'string' && toolInput.path.trim()) filePathChannels.push(toolInput.path);
    if (typeof toolInput.pattern === 'string') textChannels.push({ channel: 'grep pattern', text: toolInput.pattern });
  } else if (toolName === 'Bash' && typeof toolInput.command === 'string') {
    bashCommand = toolInput.command;
  }
} else {
  process.exit(0);
}

// --- collect findings (async: the value scan delegates to the shared module) ---
void (async () => {
const findings = [];

for (const filePath of filePathChannels) {
  const kind = classifySecretFile(filePath);
  if (kind && !pathAllowed(filePath)) {
    findings.push({ label: `Read of ${kind}`, preview: filePath, hashSource: filePath });
  }
}

// The value scan needs the shared scanner module only when a text/bash
// channel exists to scan; a pure secret-file Read verdict never depends on it.
const needsScanner = textChannels.length > 0 || bashCommand;
let scanner = null;
if (needsScanner) {
  scanner = await loadScanner();
  if (!scanner || typeof scanner.scanText !== 'function') {
    blockScannerUnavailable();
  }
}
const gateEnabled = scanner ? scanner.isSensitiveDataGateEnabled(config) !== false : true;
const allowlistHashes = scanner ? scanner.loadSensitiveAllowlist({ security: { allowlist } }) : [];

function scanTextLabels(text) {
  let verdict;
  try {
    verdict = scanner.scanText(text, { allowlistHashes, gateEnabled });
  } catch {
    blockScannerUnavailable();
  }
  return verdict && Array.isArray(verdict.labels) ? verdict.labels : [];
}

const seenLabels = new Set();
for (const { channel, text } of textChannels) {
  for (const label of scanTextLabels(text)) {
    const key = `${channel}:${label}`;
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);
    findings.push({ label: `${label} in ${channel}` });
  }
}

if (bashCommand) {
  for (const finding of scanBashShapes(bashCommand)) {
    if (finding.isPath) {
      findings.push({ label: `bash command touches ${finding.label}`, preview: finding.value });
      continue;
    }
    if (allowedValueHashes.has(sha256(finding.value))) continue;
    findings.push({ label: `${finding.label} in bash command`, value: finding.value });
  }
  for (const label of scanTextLabels(bashCommand)) {
    const key = `bash:${label}`;
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);
    findings.push({ label: `${label} in bash command` });
  }
}

if (findings.length === 0) {
  process.exit(0);
}

// --- machine-generated envelope lane (UserPromptSubmit only) ---
// Harness plumbing (<task-notification>, <system-reminder>,
// <cross-session-message>) legitimately carries fixture/log content through
// the prompt channel — test tokens quoted in task bodies, CI logs, agent
// results. Blocking it silently drops the notification and stalls pipelines
// ("Waiting for N background agents"). These envelopes flow with a redacted
// advisory: labels + counts only, never values. Everything a human types —
// and every other event/channel — stays fail-closed below.
const MACHINE_ENVELOPE_RE = /^(?:task-notification|system-reminder|cross-session-message)$/i;
function isCompleteMachineEnvelope(text) {
  const trimmed = String(text || '').trim();
  const opening = /^<([a-z-]+)(?:\s[^>]*)?>/i.exec(trimmed);
  if (!opening || !MACHINE_ENVELOPE_RE.test(opening[1])) return false;
  const tag = opening[1];
  const closing = new RegExp(`</${tag}>$`, 'i');
  return closing.test(trimmed);
}
const promptText = textChannels.length > 0 ? textChannels[0].text : null;
if (event === 'UserPromptSubmit' && promptText && isCompleteMachineEnvelope(promptText)) {
  const labels = [...new Set(findings.map((f) => f.label))];
  process.stdout.write(`${JSON.stringify({
    systemMessage: `UKit sensitive-data gate: ${findings.length} secret-shaped value(s) inside a machine-generated notification (${labels.slice(0, 3).join('; ')}${labels.length > 3 ? '; …' : ''}). Delivered without blocking — treat as fixture/log plumbing, not a typed secret. Never repeat the values in your reply.`,
  })}\n`);
  process.exit(0);
}

// --- block message: redacted previews only, never the secret itself ---
// The shared scanner returns labels only, so value findings can no longer show
// a truncated sha256 — the value stays withheld entirely (leak-safe contract).
function describeFinding(finding) {
  const where = finding.preview ? `${finding.preview}` : '(value withheld)';
  return `  - ${finding.label}: ${where}`;
}

const lines = [
  `BLOCKED (sensitive data): ${findings.length} potential secret(s) detected. Nothing was sent to the AI.`,
  ...findings.map(describeFinding),
  'Detection is format-true only: a match must itself be a vendor-formatted key,',
  'a private key block, a JWT, or a credentials file. Code, prose, hashes and',
  'encoded blobs are not blocked. To proceed, the USER can choose one of:',
  '  1. Redact the secret (placeholder like <API_KEY>) and retry.',
  '  2. Approve it explicitly: add the full sha256 (shasum -a 256 of the value) or the file path',
  '     to .ukit/storage/security/allowlist.json — that file is protected from AI edits.',
  '  3. Disable the gate: security.sensitiveDataGate=false in .ukit/storage/config.json (not recommended).',
  'Never repeat or guess the detected value in your reply. Ask the user instead.',
];
process.stderr.write(`${lines.join('\n')}\n`);
// stderr reaches the model; the user needs a stop reason they can actually see. Emit a
// structured systemMessage (redacted — labels only, never the matched value) so a
// sensitive-data block never looks like a silent stall in the UI.
process.stdout.write(`${JSON.stringify({
  systemMessage: `UKit blocked this call: ${findings.length} potential secret(s) detected (${findings.map((f) => f.label).slice(0, 3).join('; ')}${findings.length > 3 ? '; …' : ''}). Redact the value, allowlist its sha256, or ask the user to decide.`,
})}\n`);
process.exit(2);
})();
})();
NODE

NODE_RC=$?
# BUG-C21-03: a node crash (any non-blocking non-zero exit) means the payload
# was never fully scanned — fail-closed parity: announce + block, never a
# silent non-blocking hook error.
if [ "$NODE_RC" -ne 0 ] && [ "$NODE_RC" -ne 2 ]; then
  printf '%s\n' '{"systemMessage":"UKit sensitive-data gate crashed before finishing its scan; blocked fail-closed rather than pass an uninspected payload. Run `ukit install` if this repeats."}'
  echo "BLOCKED (sensitive data gate): scanner process exited $NODE_RC; payload never inspected (fail-closed)." >&2
  exit 2
fi
exit "$NODE_RC"
