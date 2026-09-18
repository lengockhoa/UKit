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
# Bounded stdin (H01) — fail-closed overflow: an oversized payload is REFUSED
# (silent exit 2, nothing staged, nothing echoed). The gate never truncates
# unknown overflow and never materializes it in a shell variable.
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  ukit_stage_hook_input 2097152 refuse
  STAGE_RC=$?
  if [ "$STAGE_RC" -ne 0 ]; then
    exit "$STAGE_RC"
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
    # (exit 2 blocks; 1 would be a non-blocking hook error).
    rm -f "$UKIT_INPUT_FILE"
    exit 2
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" SCRIPT_PATH="$SCRIPT_PATH" UKIT_HOOK_DEADLINE_MS="${UKIT_HOOK_DEADLINE_MS:-3000}" node <<'NODE'
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

let rawInput = '';
try { rawInput = fs.readFileSync(process.env.INPUT_FILE || '', 'utf8'); } catch {}
const payload = (() => {
  try {
    const parsed = JSON.parse(rawInput);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
})();

const projectRoot = process.env.PROJECT_ROOT || process.cwd();

function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

const config = readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'config.json'), null);
if (config && config.security && config.security.sensitiveDataGate === false) {
  process.exit(0);
}

const allowlist = readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'security', 'allowlist.json'), null) || {};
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
NODE

exit $?
