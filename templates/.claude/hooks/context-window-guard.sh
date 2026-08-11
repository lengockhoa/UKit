#!/bin/bash
# UserPromptSubmit hook: warn BEFORE the request is sent when the live context is close
# to the model's real window.
#
# Why this exists, and why context-hardcap-gate.sh could not do it:
#   "Your input exceeds the context window of this model" is an API-level rejection. It
#   happens when the request is SENT, before the model emits any tool call. A PreToolUse
#   hook only runs when a tool call is already about to execute, so it is structurally
#   incapable of preventing that error — it can only ever block the next Edit/Write AFTER
#   the context is already oversized. UserPromptSubmit is the one event that runs before
#   the turn, which makes it the only place this check can do any good.
#
# Why it measures the transcript instead of compact-pressure.json:
#   estimatedTotalTokens is UKit's own running approximation, advanced only by a couple of
#   runtime modules. Nothing feeds it file Reads, tool results, images, or subagent
#   reports — i.e. the largest contributors — so it can read ~30k while the real context
#   is nearly full. transcript_path is the actual conversation on disk.
#
# ADVISORY ONLY — always exit 0, never exit 2. Blocking the prompt would not prevent the
# overflow (the context is already accumulated) and would strand the user with no way
# forward, since /compact itself has to send the transcript and fails the same way. A
# loud early warning is the thing that actually helps: it arrives while compacting or
# starting a fresh session still works.

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT="$INPUT" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE' || true
const fs = require('fs');
const path = require('path');

// Reading more than this per prompt is not worth the latency. Reading only the TAIL is
// also the safe direction: if the last compact boundary is older than the tail, we count
// the whole tail as live context, which over-estimates and warns earlier.
const MAX_READ_BYTES = 24 * 1024 * 1024;

// Chars-per-token. Calibrated against a real 2843-line transcript: whole-file bytes read
// ~1.44M "tokens" (constant false alarms), while message content after the last compact
// boundary read ~145k for a session that did in fact need compacting right after.
const CHARS_PER_TOKEN = 4;

const payload = (() => {
  try {
    const parsed = JSON.parse(process.env.INPUT || '');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
})();

const projectRoot = process.env.PROJECT_ROOT;
const transcriptPath = typeof payload.transcript_path === 'string' ? payload.transcript_path.trim() : '';
if (!transcriptPath) process.exit(0);

function readTail(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size <= MAX_READ_BYTES) {
    return { text: fs.readFileSync(filePath, 'utf8'), truncated: false };
  }
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(MAX_READ_BYTES);
    fs.readSync(fd, buf, 0, MAX_READ_BYTES, stat.size - MAX_READ_BYTES);
    return { text: buf.toString('utf8'), truncated: true };
  } finally {
    fs.closeSync(fd);
  }
}

// The cap the rest of UKit already agrees on, so one config key tunes both this warning
// and context-hardcap-gate.sh. Default mirrors compact-threshold.mjs.
function loadHardCap() {
  try {
    const raw = fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8');
    const value = JSON.parse(raw)?.compact?.hardCapTokens;
    if (Number.isFinite(value) && value > 0) return value;
  } catch { /* fall through to the default */ }
  return 160_000;
}

let text;
let truncated;
try {
  ({ text, truncated } = readTail(transcriptPath));
} catch {
  // Transcript unreadable (first prompt of a session, permissions, races). Nothing to
  // measure and nothing worth reporting.
  process.exit(0);
}

const lines = text.split('\n').filter(Boolean);
if (truncated) lines.shift(); // a tail read almost certainly split the first line

// Everything before the last compact boundary is already summarised away and is NOT in
// the live context. Counting it is what makes naive file-size estimates useless.
let start = 0;
for (let i = lines.length - 1; i >= 0; i -= 1) {
  if (!lines[i].includes('compact_boundary')) continue;
  try {
    const entry = JSON.parse(lines[i]);
    if (entry?.type === 'system' && entry?.subtype === 'compact_boundary') {
      start = i + 1;
      break;
    }
  } catch { /* not a usable boundary line */ }
}

let contentChars = 0;
let sidechainEntries = 0;
for (let i = start; i < lines.length; i += 1) {
  let entry;
  try {
    entry = JSON.parse(lines[i]);
  } catch {
    continue;
  }
  // Subagent traffic lives in its own context window, not the main one. Count it
  // separately: it is a leading indicator of the "many teammates at once" blow-up, but
  // adding it to the main estimate would overstate the main window.
  if (entry?.isSidechain) {
    sidechainEntries += 1;
    continue;
  }
  if (entry?.type !== 'user' && entry?.type !== 'assistant' && entry?.type !== 'attachment') continue;
  try {
    contentChars += JSON.stringify(entry.message ?? entry.attachment ?? '').length;
  } catch { /* unserialisable entry */ }
}

const estimatedTokens = Math.round(contentChars / CHARS_PER_TOKEN);
const hardCap = loadHardCap();
const ratio = estimatedTokens / hardCap;

if (ratio < 0.8) process.exit(0);

const pct = Math.round(ratio * 100);
const lines_out = [];
if (ratio >= 1) {
  lines_out.push(`UKIT CONTEXT ALERT — live context ~${estimatedTokens.toLocaleString()} tokens, at/over the ${hardCap.toLocaleString()} cap (${pct}%).`);
  lines_out.push('The next few turns risk "Your input exceeds the context window of this model".');
  lines_out.push('Act now: /compact, or finish this thread and start a fresh session.');
  lines_out.push('If /compact itself already failed, the context is too large to summarise —');
  lines_out.push('a new session is the only way out. Work committed to disk is not lost.');
} else {
  lines_out.push(`UKIT CONTEXT WARNING — live context ~${estimatedTokens.toLocaleString()} tokens (${pct}% of the ${hardCap.toLocaleString()} cap).`);
  lines_out.push('Wrap up or /compact soon, while compacting still works.');
}
if (sidechainEntries > 0) {
  lines_out.push(`Note: ${sidechainEntries} subagent entries in this stretch. Each teammate carries its own`);
  lines_out.push('context window, and every finished report is injected back here — running many at');
  lines_out.push('once is the fastest way to overflow this session.');
}

process.stdout.write(`${lines_out.join('\n')}\n`);
process.exit(0);
NODE

exit 0
