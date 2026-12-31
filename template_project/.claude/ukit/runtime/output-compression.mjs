#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildCompactMachineKey,
  buildRuntimePaths,
  compressMarkdownLines,
  estimateTokenCount,
  readJson,
  readPromptCacheEntry,
  recordCompaction,
  withFileLock,
  writeJson,
  writePromptCacheEntry,
} from './token-utils.mjs';
import { isSensitiveDataGateEnabled, loadSensitiveAllowlist, redactText } from './sensitive-value-scanner.mjs';
import { updateCompactPressureFromOutput } from './compact-threshold.mjs';
import { boundBashResult } from './bash-result-bound.mjs';
import { FAILED_TEST_PATTERNS, failedTestPatterns, stripAnsi } from './failure-lines.mjs';

// Hook-context self-deadline (2.4.1 orphan-leak class): the compress-output hook passes
// UKIT_HOOK_DEADLINE_MS so a wedged read can never orphan this process past the hook
// budget. Non-hook usage never sets it and is never self-killed.
// SPEC §8 degrade channel: stdout is the only surface the hook consumer reliably
// shows the user; stderr is model-facing. writeSync(1) because a same-tick
// process.exit() can discard a buffered async write on a pipe.
// In-proc steps never write fd 1 (runner verdict channel); they install a sink instead.
let messageSink = null;
export function setCompressionMessageEmitter(fn) { messageSink = typeof fn === 'function' ? fn : null; }
function emitSystemMessage(text) {
  if (messageSink) { messageSink(`${JSON.stringify({ systemMessage: text })}\n`); return; }
  try {
    fsSync.writeSync(1, `${JSON.stringify({ systemMessage: text })}\n`);
  } catch { /* stdout already gone */ }
}

// 3.5.10 context-budget fix: on Claude Code, plain PostToolUse stdout is only ADDED
// context — the full raw Bash output still reached the model and `savedTokens` was
// fictional. `hookSpecificOutput.updatedToolOutput` replaces the tool output before it
// is sent to the model; its value must match the Bash tool_response shape
// ({stdout, stderr, interrupted, isImage}). omp keeps plain text (its bridge already
// swaps Bash content for hook stdout); Codex has no PostToolUse replacement, so plain
// text there too. Replacement is only allowed when the output stays recoverable (secret values are
// masked in the stored log, which its header and the `Tee log:` line then say):
// a failing command whose tee persist failed (no rawPath) falls back to add-context.
function resolveHookHarness(payload) {
  const fromPayload = typeof payload?.ukit_harness === 'string' ? payload.ukit_harness.trim() : '';
  if (fromPayload) return fromPayload;
  const fromEnv = typeof process.env.UKIT_HARNESS === 'string' ? process.env.UKIT_HARNESS.trim() : '';
  return fromEnv || 'claude-code';
}

const holdsLog = (text, rawPath) => typeof rawPath === 'string' && rawPath !== '' && text.includes(`Tee log: ${rawPath}`);

// Tokens this output adds to the live context, for compact pressure: the summary when
// buildCompressedHookOutput puts it in place of the output (omp, Claude Code, recoverable),
// the raw output otherwise.
export function outputContextTokens(payload, summary, rawPath, { tokensBefore, tokensAfter } = {}) {
  const replaced = /^(?:omp|claude|claude-code)$/.test(resolveHookHarness(payload)) && holdsLog(String(summary ?? ''), rawPath);
  return replaced ? tokensAfter : tokensBefore;
}

export function buildCompressedHookOutput(payload, summary, { rawPath = '' } = {}) {
  const text = String(summary ?? '');
  const harness = resolveHookHarness(payload);
  // Quality first: only replace when the summary itself carries the recovery line for
  // a persisted tee log. A failed tee persist (rawPath '') or a summary that could not
  // fit the hint keeps the add-context behaviour so the raw output still reaches the
  // model — failing commands included.
  const recoverable = holdsLog(text, rawPath);
  // omp puts this text in the place of the output, so without a log nothing may stand in for it.
  if (harness === 'omp') return recoverable ? text : '';
  if (harness !== 'claude-code' && harness !== 'claude') return text;
  // The log exists but the summary is as long as the output: beside it, it would only repeat it.
  if (!recoverable) return rawPath && payload?.tool_response ? '' : text;
  const original = payload?.tool_response && typeof payload.tool_response === 'object'
    && !Array.isArray(payload.tool_response)
    ? payload.tool_response
    : {};
  const updatedToolOutput = {
    ...original,
    stdout: text,
    stderr: '',
    interrupted: typeof original.interrupted === 'boolean' ? original.interrupted : false,
    isImage: false,
  };
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      updatedToolOutput,
    },
  });
}

// BUG-C23-10: bare `.catch(() => {})` swallowed every sweep failure — a
// persistent EACCES/ENOSPC on .ukit meant silent non-convergence of the tee/
// backlog bound (live dir observed at 2,417 files). Announce the first failure
// and then every 25th, C22 rate-limit posture.
let sweepFailureCount = 0;
export function noteSweepFailure(error) {
  sweepFailureCount += 1;
  if (sweepFailureCount !== 1 && sweepFailureCount % 25 !== 0) return null;
  const message =
    `UKit output-compression: tee cache sweep failed (${sweepFailureCount} failure(s) so far) — `
    + `the preserved output is safe but the backlog bound may lag. Cause: ${error?.message || error}`;
  emitSystemMessage(message);
  return message;
}

const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);
if (Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
  setTimeout(() => {
    // BUG-C23-04: deadline expiry abandons configured compression work — a
    // degrade, and §8(ii) requires it be announced before the exit.
    emitSystemMessage(
      `UKit output-compression exceeded its ${HOOK_DEADLINE_MS}ms hook deadline — `
      + 'tool output passed through uncompressed this call (likely stalled filesystem). '
      + 'If this repeats, check the .ukit volume or raise UKIT_HOOK_DEADLINE_MS.',
    );
    process.exit(0);
  }, HOOK_DEADLINE_MS).unref();
}

const DEFAULT_MAX_OUTPUT_TOKENS = 600;
const DEFAULT_MAX_OUTPUT_LINES = 40;
const DEFAULT_OUTPUT_HISTORY_MAX_ENTRIES = 25;
const RAW_OUTPUT_SAVE_MIN_TOKENS = 600;
const RAW_OUTPUT_SAVE_MIN_SAVED_TOKENS = 250;
const GENERIC_NOISE_PATTERNS = [
  /^[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]/,
  /^\[[=\-#>\s]{6,}\]/,
  /^progress[:\s]/i,
  /^download(ed|ing)?\b/i,
  /^debug\b/i,
  /^[.+-]{16,}$/,
  /^[╭╰│─└┌┬┴├┤┼\s]+$/u,
  /^\.+$/,
];
const GENERIC_IMPORTANT_PATTERNS = [
  /\b(error|fail(?:ed)?|warning|assertionerror|exception|fatal)\b/i,
  /(^|\s)(tests?|specs?)\//i,
  /(^|\s)(src|app|lib|docs|ukit|\.claude|\.codex)\//i,
  /(^|\s)at\s+.*:\d+:\d+/i,
  /\b(Test Files|Tests|Duration|Start at|Summary|Ran all)\b/i,
  /^stderr\s*\|/i,
  /^stdout\s*\|/i,
  /^\s*[✓✗×❯]/,
  /^\s*FAIL(?:ED)?\s+/i,
  /^\s*E\s+/,
];
const GENERIC_ANCHOR_PATTERNS = [
  /\b(error|fail(?:ed)?|assertionerror|exception|fatal)\b/i,
  /(^|\s)(tests?|specs?)\//i,
  /(^|\s)(src|app|lib|docs|ukit|\.claude|\.codex)\//i,
  /(^|\s)at\s+.*:\d+:\d+/i,
  /\b(Test Files|Tests|Duration|Start at|Summary|Ran all)\b/i,
  /^stderr\s*\|/i,
  /^\s*[✗×❯]/,
  /^\s*FAIL(?:ED)?\s+/i,
  /^\s*AssertionError:/i,
];
// Run totals that carry no `Tests:` label or `=` rule; without them a summary shows no verdict.
const RUN_TOTAL_PATTERNS = [
  /^\s*(?:=+ )?\d+ (?:passed|failed|skipped|deselected|xfailed|xpassed|errors?|warnings?)\b.* in [\d.]+s\b/i, // pytest
  /^\s*\d+ (?:passed|failed|flaky|skipped|did not run|interrupted)(?: \([\d.]+\w+\))?\s*$/, // playwright
  /^\s*(?:Ran \d+ tests? in |OK(?: \([^)]*\))?$|FAILED \()/, // python unittest
  /^\s*(?:ok|FAIL)\s+\S+\s+(?:\(cached\)|[\d.]+s\b)/, // go test
  /^\s*(?:ℹ|#) (?:tests|pass|fail) \d+\s*$/, // node:test
  /^\s*\d+ (?:passing|failing|pending)\b/, // mocha
  /^\s*test result: /, // cargo
  /^\s*Found \d+ errors?\b/, // tsc
  /^\s*(?:Test Suites|Tests):\s+\d.*\btotal\b/, // jest
  /^\s*(?:Test Files|Tests)\s+\d+ (?:passed|failed|skipped|todo)\b/, // vitest
  /^\s*(?:Passed|Failed)!\s+-\s+Failed:\s*\d/, // dotnet test
  /^\s*(?:Total tests|Passed|Failed|Skipped): \d+\s*$/, // dotnet vstest logger
  /^\s*(?:\[\w+\]\s*)?BUILD (?:SUCCESS(?:FUL)?|FAIL(?:ED|URE))\b/, // gradle, maven
  /^\s*\d+ tests? completed, \d+ failed/, // gradle
  /^\s*(?:\[\w+\]\s*)?Tests run: \d+, Failures: \d+, Errors: \d+, Skipped: \d+\s*$/, // maven totals, not per class
  /^\s*(?:FAILURES!|ERRORS!|Tests: \d+, Assertions: \d+)/, // phpunit
  /^\s*\d+ examples?, \d+ failures?\b/, // rspec
  /^\s*npm (?:notice|warn) (?:total files|package size|unpacked size):/, // npm pack, npm publish
];
const GENERIC_TAIL_PATTERNS = [
  ...RUN_TOTAL_PATTERNS,
  /^\s*(Test Files|Tests|Duration|Start at)\b/i,
  /^\s*=+ .* in [0-9.]+s =+\s*$/i,
  /^\s*short test summary info\b/i,
];
const OUTPUT_PROFILES = [
  {
    id: 'paths',
    commandPatterns: [
      /\brg\s+--files\b/i,
      /\bgit\s+ls-files\b/i,
      /(?:^|\s)(?:find|fd)\b/i,
      /(?:^|\s)tree\b/i,
      /\bls\b[^\n]*\s-R(?:\s|$)/i,
    ],
    importantPatterns: [],
    anchorPatterns: [],
    tailPatterns: [],
    noisePatterns: [],
  },
  {
    id: 'search',
    commandPatterns: [
      /(?:^|\s)(?:rg|ripgrep)\b/i,
      /(?:^|\s)grep\b/i,
      /\bgit\s+grep\b/i,
    ],
    importantPatterns: [],
    anchorPatterns: [],
    tailPatterns: [],
    noisePatterns: [],
  },
  {
    id: 'package-install',
    commandPatterns: [
      /\b(?:npm|pnpm|yarn|bun)\b.*\b(?:install|add|ci|update)\b/i,
    ],
    importantPatterns: [
      /\b(?:deprecated|unmet peer|peer dependenc(?:y|ies)|ignored build scripts|approve-builds)\b/i,
      /\b(?:vulnerab(?:ility|ilities)|audited \d+ packages|added \d+ packages|removed \d+ packages|changed \d+ packages)\b/i,
      /\b(?:npm ERR!|ERR_PNPM|ELIFECYCLE|ERESOLVE|ENOENT|EACCES)\b/i,
      /^Packages:\s*[+~-]?\d+/i,
      /^Done in\b/i,
    ],
    anchorPatterns: [
      /\b(?:deprecated|unmet peer|peer dependenc(?:y|ies)|ignored build scripts)\b/i,
      /\b(?:vulnerab(?:ility|ilities)|npm ERR!|ERR_PNPM|ELIFECYCLE|ERESOLVE|ENOENT|EACCES)\b/i,
      /^Packages:\s*[+~-]?\d+/i,
      /^Done in\b/i,
    ],
    tailPatterns: [
      /^Done in\b/i,
    ],
    noisePatterns: [
      /^Progress:\s/i,
      /^\+\+\++$/,
      /^\s*(?:dependencies|devDependencies|optionalDependencies):\s*$/i,
      /^[+]\s+\S+/,
    ],
  },
  {
    id: 'test-runner',
    commandPatterns: [
      /\b(?:vitest|jest|mocha|ava|pytest|py\.test)\b/i,
      /\b(?:npm|pnpm|yarn|bun)\s+test\b/i,
    ],
    importantPatterns: [
      /^\s*FAIL(?:ED)?\b/i,
      /^\s*PASS\b/i,
      /^\s*AssertionError:/i,
      /^\s*short test summary info\b/i,
    ],
    anchorPatterns: [
      /^\s*FAIL(?:ED)?\b/i,
      /^\s*AssertionError:/i,
      /^\s*short test summary info\b/i,
    ],
    tailPatterns: [
      /^\s*short test summary info\b/i,
      /^\s*=+ .* in [0-9.]+s =+\s*$/i,
    ],
    noisePatterns: [
      /^\s*collected \d+ items?\s*$/i,
    ],
  },
  {
    id: 'git',
    commandPatterns: [
      /\bgit\s+status\b/i,
      /\bgit\s+diff\b/i,
    ],
    importantPatterns: [
      /^(?:M|A|D|R|C|UU|\?\?)\s+/,
      /\bfiles? changed\b/i,
      /\binsertions?\(\+\)/i,
      /\bdeletions?\(-\)/i,
      /^diff --git\b/i,
    ],
    anchorPatterns: [
      /^(?:M|A|D|R|C|UU|\?\?)\s+/,
      /\bfiles? changed\b/i,
      /\binsertions?\(\+\)/i,
      /\bdeletions?\(-\)/i,
    ],
    tailPatterns: [
      /\bfiles? changed\b/i,
      /\binsertions?\(\+\)/i,
      /\bdeletions?\(-\)/i,
    ],
    noisePatterns: [],
  },
  {
    id: 'docker-logs',
    commandPatterns: [
      /\bdocker(?:\s+compose)?\s+logs\b/i,
    ],
    importantPatterns: [
      /\b(error|exception|warn|fatal|traceback|exited with code)\b/i,
      /^[a-z0-9_.-]+(?:-\d+)?\s+\|/i,
    ],
    anchorPatterns: [
      /\b(error|exception|fatal|traceback|exited with code)\b/i,
      /^[a-z0-9_.-]+(?:-\d+)?\s+\|.*\b(error|exception|fatal|traceback)\b/i,
    ],
    tailPatterns: [],
    noisePatterns: [
      /^Attaching to\b/i,
    ],
  },
];

async function readStdin() {
  if (process.stdin.isTTY) return '';

  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function splitLines(value) {
  return joinLintPositions(stripAnsi(value)
    .split(/\r?\n|\r/) // a lone CR redraws a progress line: an error after it is its own line
    .map((line) => line.trimEnd()));
}

// eslint and stylelint print a file name, then `  12:5  error  text` rows. Alone, such a row does
// not say which file it is in and equals the same row of another file, so each gets its file.
const LINT_ROW_RE = /^\s+(?=\d+:\d+\s)/;
function joinLintPositions(lines) {
  if (!lines.some((line) => LINT_ROW_RE.test(line))) return lines;
  let file = '';
  return lines.map((line, index) => {
    if (LINT_ROW_RE.test(line)) return file ? line.replace(LINT_ROW_RE, `${file}:`) : line;
    file = '';
    if (/^\S/.test(line) && /\.\w{1,10}$/.test(line) && LINT_ROW_RE.test(lines[index + 1] ?? '')) {
      file = line;
      return '';
    }
    return line;
  });
}

function normalizeLineForDedupe(line) {
  return String(line ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function matchesAnyPattern(line, patterns = []) {
  return patterns.some((pattern) => pattern.test(line));
}

export function detectOutputProfile(command) {
  const commandText = String(command ?? '').trim();
  return OUTPUT_PROFILES.find((profile) => matchesAnyPattern(commandText, profile.commandPatterns)) ?? null;
}

function escapeRegExp(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildProjectRootVariants(projectRoot) {
  const trimmed = String(projectRoot ?? '').trim();
  if (!trimmed) {
    return [];
  }

  const resolved = path.resolve(trimmed).replace(/[\\/]+$/g, '');
  return [...new Set([
    resolved,
    resolved.replace(/\\/g, '/'),
    resolved.replace(/\//g, '\\'),
  ].filter(Boolean))];
}

// Compiled once per projectRoot: this runs once per output line, and rebuilding the
// variants + two RegExps per line dominated large-output compression (~40% of time).
const rootShortenerCache = new Map();
function getRootShorteners(projectRoot) {
  const key = String(projectRoot ?? '');
  let entry = rootShortenerCache.get(key);
  if (!entry) {
    entry = buildProjectRootVariants(projectRoot).map((variant) => {
      const escaped = escapeRegExp(variant);
      return {
        variant,
        withSep: new RegExp(`(?<![\\w./\\\\-])${escaped}(?:[\\\\/])`, 'g'),
        bare: new RegExp(`(?<![\\w./\\\\-])${escaped}(?=$|[\\s)'":])`, 'g'),
      };
    });
    if (rootShortenerCache.size > 16) rootShortenerCache.clear();
    rootShortenerCache.set(key, entry);
  }
  return entry;
}

function shortenProjectRootSegments(value, projectRoot) {
  let next = String(value ?? '');
  if (!next.trim()) {
    return next;
  }

  for (const { variant, withSep, bare } of getRootShorteners(projectRoot)) {
    if (!next.includes(variant)) continue;
    next = next.replace(withSep, '').replace(bare, '.');
  }

  return next;
}

function normalizeRuntimeRelativePath(filePath) {
  return String(filePath ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

function buildRawOutputRecoveryReason({ exitCode = null, tokensBefore = 0, savedTokens = 0 } = {}) {
  if (Number.isFinite(Number(exitCode)) && Number(exitCode) !== 0) {
    return 'failure';
  }
  if (Number(tokensBefore) >= RAW_OUTPUT_SAVE_MIN_TOKENS) {
    return 'large-output';
  }
  if (Number(savedTokens) >= RAW_OUTPUT_SAVE_MIN_SAVED_TOKENS) {
    return 'high-savings';
  }
  return null;
}

function sanitizeFileComponent(value, { fallback = 'output', maxLength = 48 } = {}) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength);
  return normalized || fallback;
}

function buildRecoveryFileName({
  command = '',
  summary = '',
  profile = 'generic',
  exitCode = null,
  contentHash = '',
} = {}) {
  const slug = sanitizeFileComponent(String(command).split(/\s+/).slice(0, 3).join('-'), {
    fallback: sanitizeFileComponent(profile, { fallback: 'output', maxLength: 16 }),
    maxLength: 24,
  });
  const fingerprint = buildCompactMachineKey('tool-output-recovery-v1', {
    command: String(command ?? '').trim(),
    summary: String(summary ?? '').trim(),
    profile: String(profile ?? 'generic').trim(),
    exitCode: exitCode !== null && exitCode !== undefined && Number.isFinite(Number(exitCode)) ? Number(exitCode) : null,
    // C90-05: bind the name to the bytes it stores. The older inputs let two
    // compressions of the same command compressing to the same summary (the
    // normal retry loop) collide at the tee dir and overwrite each other.
    contentHash: String(contentHash ?? ''),
  }).split(':').at(-1)?.replace(/[^a-z0-9_-]/gi, '-').slice(0, 16) || 'recovery';
  return `${slug}-${fingerprint}.log`;
}

const MASKED_NOTE = '(secret values masked)';
const MASKED_LOG_LINE = 'Note: secret values are masked in this log; run the command again for the exact output.';

function buildRawOutputText({ command = '', stdout = '', stderr = '', exitCode = null } = {}) {
  const sections = [
    `Command: ${String(command ?? '').trim() || 'unknown command'}`,
  ];

  if (exitCode !== null && exitCode !== undefined && Number.isFinite(Number(exitCode))) { // Number(null) is 0
    sections.push(`Exit code: ${Number(exitCode)}`);
  }

  sections.push('');

  if (String(stdout ?? '').length > 0) {
    sections.push('--- stdout ---');
    sections.push(String(stdout));
    sections.push('');
  }

  if (String(stderr ?? '').length > 0) {
    sections.push('--- stderr ---');
    sections.push(String(stderr));
    sections.push('');
  }

  return `${sections.join('\n').trimEnd()}\n`;
}

function buildRecoveryHintSummary(summary, rawPath, { tokensBefore = 0, masked = false, lineCount = 0 } = {}) {
  // TASK-003 fix round 1: a failed tee persist returns rawPath='' — never emit a
  // dangling `- Tee log: ` hint that points at nothing. Label avoids "Full output:"
  // because agents misread a path-shaped hint as an artifact:// pointer (omp).
  if (!rawPath) return null;
  const summaryLines = String(summary ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (summaryLines.length === 0) {
    return null;
  }
  // A cut list looks like a short one, so the reader is told.
  const partial = lineCount > summaryLines.length - 1;
  const recoveryLine = `- Tee log: ${rawPath}${partial ? ' (whole output; above is only a part)' : ''}${masked ? ` ${MASKED_NOTE}` : ''}`;

  // Only a line that reports no failure and no total makes room for the hint. Without one the
  // summary is as long as the output, and the output itself is kept.
  for (let drop = summaryLines.length; drop >= 1; drop -= 1) {
    if (drop < summaryLines.length && isVerdictLine(summaryLines[drop].replace(/^- (?:stderr: )?/, ''))) continue;
    const candidate = [...summaryLines.slice(0, drop), ...summaryLines.slice(drop + 1), recoveryLine].join('\n');
    if (estimateTokenCount(candidate) < tokensBefore) return candidate;
  }
  return null;
}

// --- tee/ cache bound (BUG-C21-07, FR-006) -----------------------------------
// persistRawOutput used to write one preserved-output file per compression and
// nothing ever deleted from tee/ (live dir: 3,642 files / 26M). The bound below
// mirrors the hook-payload-store sweep pattern: sweeps are SAMPLED off the hot
// path (default ~1/16 writes, UKIT_TEE_SWEEP_PROBABILITY to force/disable) and
// BOUNDED — at most TEE_SWEEP_MAX_ENTRIES stats and TEE_SWEEP_MAX_REMOVALS
// unlinks per sweep, so a pre-existing oversized dir is amortized down instead
// of stalling a single PostToolUse.
const TEE_SWEEP_PROBABILITY_DEFAULT = 1 / 16;
const TEE_SWEEP_MAX_ENTRIES = 128;
const TEE_SWEEP_MAX_REMOVALS = 64;
const TEE_MAX_FILES = 500;
const TEE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function teeSweepProbabilityFromEnv() {
  const raw = Number(process.env.UKIT_TEE_SWEEP_PROBABILITY);
  if (!Number.isFinite(raw)) return TEE_SWEEP_PROBABILITY_DEFAULT;
  return Math.min(1, Math.max(0, raw));
}

// sweepTeeCache(dir, {now, maxAgeMs, maxFiles, maxEntries, maxRemovals}) ->
//   { sampled, scanned, removed }
//
// Removes entries older than maxAgeMs; if the directory still exceeds maxFiles
// (count from the single readdir listing), removes the oldest scanned entries —
// capped by maxRemovals — so each sampled sweep makes bounded progress toward
// the count cap on a pre-existing oversized dir.
export async function sweepTeeCache(dir, {
  now = Date.now,
  maxAgeMs = TEE_MAX_AGE_MS,
  maxFiles = TEE_MAX_FILES,
  maxEntries = TEE_SWEEP_MAX_ENTRIES,
  maxRemovals = TEE_SWEEP_MAX_REMOVALS,
  random = Math.random,
} = {}) {
  let dirents;
  try {
    dirents = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return { sampled: true, scanned: 0, removed: 0 };
  }
  // Eligible-file count comes from the dirents (one bounded readdir, no per-name
  // stat) so the count cap is enforceable even when maxFiles > maxEntries —
  // BUG-C22-10: capping `scanned` at maxEntries made `entries.length` an
  // under-count and `overflow` was always 0. Expected drain: each sampled sweep
  // removes up to maxRemovals, so a backlog of B files converges after
  // ~ceil(B/maxRemovals) sweeps (~16x that many writes at the default 1/16
  // sampling); the 7d age cutoff drains the remainder only when new writes keep
  // arriving — a stopped writer converges at ~ceil(B/maxRemovals) sweeps and no
  // faster, since sweeps are sampled off the write path (BUG-C23-10, FR-006).
  const eligibleNames = [];
  for (const dirent of dirents) {
    if (dirent.isFile()) eligibleNames.push(dirent.name);
  }
  const cutoff = now() - maxAgeMs;
  const entries = [];
  let scanned = 0;
  // Circular window at a random start so expired files beyond the first
  // maxEntries readdir names are still reached (BUG-1: the head slice never
  // age-pruned the tail). Non-finite random() falls back to start 0.
  const L = eligibleNames.length;
  const r = random();
  const start = L > maxEntries
    ? Math.min(L - 1, Math.max(0, Math.floor((Number.isFinite(r) ? r : 0) * L)))
    : 0;
  const windowSize = Math.min(maxEntries, L);
  for (let i = 0; i < windowSize; i += 1) {
    const name = eligibleNames[(start + i) % L];
    scanned += 1;
    try {
      const stats = await fs.stat(path.join(dir, name));
      if (stats.isFile()) entries.push({ name, mtimeMs: stats.mtimeMs });
    } catch { /* raced away — fine */ }
  }
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
  // Overflow counts eligible FILES only — foreign entries (non-matching names,
  // dirs) inflate the dir listing and would evict real entries while the dir is
  // actually under the cap.
  const overflow = Math.max(0, eligibleNames.length - maxFiles);
  let removed = 0;
  for (const entry of entries) {
    if (removed >= maxRemovals) break;
    if (removed < overflow || entry.mtimeMs < cutoff) {
      try {
        await fs.rm(path.join(dir, entry.name), { force: true });
        removed += 1;
      } catch { /* raced away — fine */ }
    }
  }
  return { sampled: true, scanned, removed };
}

// Sampled gate identical in shape to maybeSweepStalePayloads: only ~1 in 16
// writes pays for a bounded sweep at all. UKIT_TEE_SWEEP_PROBABILITY (clamped to
// [0,1]) forces or disables sweeping without editing code.
export async function maybeSweepTeeCache(dir, {
  probability,
  random = Math.random,
  ...options
} = {}) {
  const p = Number.isFinite(probability)
    ? Math.min(1, Math.max(0, probability))
    : teeSweepProbabilityFromEnv();
  if (random() >= p) return { sampled: false, scanned: 0, removed: 0 };
  return sweepTeeCache(dir, { ...options, random });
}

// One log holds one run and is never changed afterwards: its name carries the hash of its content,
// and an earlier message (maybe of another session) still cites it. Replaced in one step so that
// no reader sees half a log. Returns the stored size, 0 when not stored.
async function writeTeeLog(absolutePath, rawText) {
  const tempPath = `${absolutePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(tempPath, rawText, 'utf8');
    await fs.rename(tempPath, absolutePath);
    return Buffer.byteLength(rawText, 'utf8');
  } catch {
    await fs.rm(tempPath, { force: true }).catch(() => {});
    // Windows refuses to replace a file that is open; the same output is then already stored.
    const stored = await fs.readFile(absolutePath, 'utf8').catch(() => '');
    return stored === rawText ? Buffer.byteLength(rawText, 'utf8') : 0;
  }
}

async function persistRawOutput(projectRoot, {
  command = '',
  summary = '',
  profile = 'generic',
  stdout = '',
  stderr = '',
  exitCode = null,
  logText = '',
} = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const teeCacheDir = runtimePaths.teeCacheDir ?? path.join(runtimePaths.cacheRoot, 'tee');
  const fileName = buildRecoveryFileName({
    command,
    summary,
    profile,
    exitCode,
    contentHash: crypto.createHash('sha256')
      .update(String(stdout ?? ''))
      .update('\0')
      .update(String(stderr ?? ''))
      .digest('hex'),
  });
  const absolutePath = path.join(teeCacheDir, fileName);
  const storedBytes = await writeTeeLog(absolutePath, logText);
  if (!storedBytes) {
    // TASK-003 / FR-006: an unwritable tee dir (EACCES, ENOSPC, EEXIST on a
    // non-dir, …) must degrade to "no raw file" — never reject the caller's
    // compression result.
    return { rawSaved: false, rawPath: '', rawBytes: 0 };
  }
  // Bounded, sampled tee/ prune (BUG-C21-07): advisory only — a sweep failure
  // must never lose the preserved output this call just wrote. BUG-C23-10: a
  // persistent failure (EACCES/ENOSPC) still surfaces as a bounded degrade.
  await maybeSweepTeeCache(teeCacheDir).catch(noteSweepFailure);

  return {
    rawSaved: true,
    rawPath: normalizeRuntimeRelativePath(path.relative(projectRoot, absolutePath)),
    rawBytes: storedBytes,
  };
}

// Per-profile pattern lists are concatenated once: these predicates run once per
// output line, and spreading two arrays per call dominated large-output time.
const classifierPatternCache = new WeakMap();
const NO_PROFILE = {};
function classifierPatterns(profile, kind, generic, profileKey) {
  const owner = profile ?? NO_PROFILE;
  let byKind = classifierPatternCache.get(owner);
  if (!byKind) { byKind = {}; classifierPatternCache.set(owner, byKind); }
  return byKind[kind] ?? (byKind[kind] = [...generic, ...(profile?.[profileKey] ?? [])]);
}

function isProgressNoise(line, profile = null) {
  const normalized = String(line ?? '').trim();
  if (!normalized) return true;
  return matchesAnyPattern(normalized, classifierPatterns(profile, 'noise', GENERIC_NOISE_PATTERNS, 'noisePatterns'));
}

function isImportantLine(line, profile = null) {
  const normalized = String(line ?? '').trim();
  if (!normalized) return false;
  return matchesAnyPattern(normalized, classifierPatterns(profile, 'important', GENERIC_IMPORTANT_PATTERNS, 'importantPatterns'));
}

function isAnchorLine(line, profile = null) {
  const normalized = String(line ?? '').trim();
  if (!normalized) return false;
  return matchesAnyPattern(normalized, classifierPatterns(profile, 'anchor', GENERIC_ANCHOR_PATTERNS, 'anchorPatterns'));
}

function isTailSummaryLine(line, profile = null) {
  const normalized = String(line ?? '').trim();
  if (!normalized) return false;
  return matchesAnyPattern(normalized, classifierPatterns(profile, 'tail', GENERIC_TAIL_PATTERNS, 'tailPatterns'));
}

// Output and commands are quoted, so only blank runs are folded: `yarn test:unit` and `:app:build`
// must stay as they are. A double blank stays too: in `git status --short`, `M  a.js` is staged
// and `M a.js` (trimmed from ` M a.js`) is not.
function foldLine(line) {
  return String(line ?? '').trim().replace(/\s+/g, (blanks) => (blanks === '  ' ? blanks : ' '));
}

// `repeatsFrom`: lines at or after this index are context-search groups; they may repeat each other (two hits with the same
// text in different groups are both kept) but never repeat a line before the index (the header or an anchor).
function buildCompactedSummaryLines(lines, { maxTokens = DEFAULT_MAX_OUTPUT_TOKENS, maxLines = DEFAULT_MAX_OUTPUT_LINES, forceFirstCount = 1, repeatsFrom = Infinity } = {}) {
  const hardTokenCap = Math.max(maxTokens, Math.ceil(maxTokens * 2));
  const sourceLines = Array.isArray(lines) ? lines : [];
  const selected = [];
  let usedTokens = 0;
  let nonEmptyCount = 0;

  const seenBefore = new Set();
  for (const [index, line] of sourceLines.entries()) {
    const compressed = foldLine(line);
    if (!compressed) continue;

    const dedupeKey = compressed.toLowerCase();
    const inGroups = index >= repeatsFrom;
    if (seenBefore.has(dedupeKey)) continue;

    const tokens = estimateTokenCount(compressed);
    const forceLine = nonEmptyCount < forceFirstCount;
    const wouldExceedLines = nonEmptyCount >= maxLines;

    if (wouldExceedLines || (!forceLine && selected.length > 0 && (usedTokens + tokens) > maxTokens)) {
      break;
    }

    const selectedLine = forceLine && (usedTokens + tokens) > hardTokenCap
      ? truncateToTokenBudget(compressed, hardTokenCap - usedTokens)
      : compressed;
    const selectedTokens = estimateTokenCount(selectedLine);

    if (!selectedLine) {
      break;
    }

    selected.push(selectedLine);
    if (!inGroups) seenBefore.add(dedupeKey);
    usedTokens += selectedTokens;
    nonEmptyCount += 1;
  }

  if (selected.length === 0 && sourceLines.length > 0) {
    return compressMarkdownLines(sourceLines, { maxTokens, maxLines, preserveFirstLine: true });
  }

  return selected;
}

function truncateToTokenBudget(line, maxTokens) {
  if (maxTokens <= 0) return '';
  const maxChars = Math.max(1, (maxTokens * 4) - 4);
  const value = String(line ?? '');
  if (value.length <= maxChars) return value;
  let end = Math.max(1, maxChars - 1);
  // Never cut between the halves of a surrogate pair (emoji): a lone high surrogate is invalid UTF-16.
  if (end < value.length && /[\ud800-\udbff]/.test(value[end - 1] ?? '') && /[\udc00-\udfff]/.test(value[end] ?? '')) end -= 1;
  return `${value.slice(0, Math.max(1, end)).trimEnd()}…`;
}

function findMissingAnchors(summary, anchorLines) {
  const summaryText = String(summary ?? '').toLowerCase();
  return anchorLines.filter((line) => {
    const compressed = foldLine(line).toLowerCase();
    return compressed && !summaryText.includes(compressed);
  });
}

function uniqueLines(lines) {
  const seen = new Set();
  const unique = [];
  for (const line of lines) {
    const normalized = normalizeLineForDedupe(line);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(String(line ?? '').trim());
  }
  return unique;
}

function looksLikeSearchPath(filePath) {
  const normalized = String(filePath ?? '').trim();
  if (!normalized) return false;
  return /[\\/]/.test(normalized) || normalized.startsWith('.') || /\.(?:[a-z0-9]{1,10})(?:$|:)/i.test(normalized);
}

function parseSearchMatchLine(line) {
  const trimmed = String(line ?? '').trim().replace(/^stderr:\s*/i, '');
  if (!trimmed) return null;

  let match = trimmed.match(/^(.+?):(\d+):(\d+):(.*)$/);
  if (match && looksLikeSearchPath(match[1])) {
    return {
      rawLine: trimmed,
      filePath: match[1],
      anchor: `${match[1]}:${match[2]}:${match[3]}`,
    };
  }

  match = trimmed.match(/^(.+?):(\d+):(.*)$/);
  if (match && looksLikeSearchPath(match[1])) {
    return {
      rawLine: trimmed,
      filePath: match[1],
      anchor: `${match[1]}:${match[2]}`,
    };
  }

  match = trimmed.match(/^(.+?):(.*)$/);
  if (match && looksLikeSearchPath(match[1])) {
    return {
      rawLine: trimmed,
      filePath: match[1],
      anchor: match[1],
    };
  }

  return null;
}

const CONTEXT_KEEP_TOKENS = 350;
const CONTEXT_KEEP_LINES = 28;

// Split a shell command into pipelines of stages of words, honouring quotes and backslash escapes (a `|` inside
// `'foo|bar'` is part of the pattern). A single unquoted `|` joins stages of one pipeline; `||`, `;`, `&`, `&&`, `(`, `)`
// and newlines start an independent command. `2>&1` / `&>` are redirections, not separators.
function shellPipelines(command) {
  const pipelines = [[[]]];
  const stages = () => pipelines.at(-1);
  let word = null;
  let quote = null;
  const endWord = () => { if (word !== null) { stages().at(-1).push(word); word = null; } };
  const text = String(command ?? '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === '\\' && quote === '"' && i + 1 < text.length) { i += 1; word += text[i]; } else word += ch;
    } else if (ch === "'" || ch === '"') { quote = ch; word ??= ''; }
    else if (ch === '\\' && i + 1 < text.length) { i += 1; word = (word ?? '') + text[i]; }
    else if (/\s/.test(ch) && ch !== '\n') endWord();
    else if (ch === '&' && (text[i - 1] === '>' || text[i - 1] === '<' || text[i + 1] === '>')) word = (word ?? '') + ch;
    else if (ch === '|' && text[i + 1] !== '|' && text[i - 1] !== '|') {
      endWord();
      if (stages().at(-1).length > 0) stages().push([]);
      if (text[i + 1] === '&') i += 1; // `|&` pipes stderr too
    } else if (ch === '\n' && stages().at(-1).length === 0 && stages().length > 1) { /* a newline after `|` continues the pipeline */ }
    else if (/[|;&()\n]/.test(ch)) { endWord(); if (stages().some((stage) => stage.length > 0)) pipelines.push([[]]); }
    else word = (word ?? '') + ch;
  }
  endWord();
  return pipelines.map((stagesOf) => stagesOf.filter((stage) => stage.length > 0)).filter((stagesOf) => stagesOf.length > 0);
}

// The arguments of a grep/rg/git grep stage, or null when the stage is not a search.
function searchStageArgs(words) {
  const base = (word) => word.replace(/^.*\//, '').toLowerCase();
  for (let i = 0; i < words.length; i += 1) {
    const name = base(words[i]);
    if (/^(?:e|f)?grep$/.test(name)) return { args: words.slice(i + 1), rg: false };
    if (/^(?:rg|ripgrep)$/.test(name)) return { args: words.slice(i + 1), rg: true };
    if (name === 'git') {
      let j = i + 1;
      while (j < words.length && words[j].startsWith('-')) j += /^-[cC]$/.test(words[j]) ? 2 : 1;
      return words[j] === 'grep' ? { args: words.slice(j + 1), rg: false } : null;
    }
    // only wrappers may precede the search command (`xargs grep`, `sudo rg`, `FOO=1 grep`); `sort -C` or `ls` are not searches
    if (!/^(?:xargs|sudo|command|time|nice|env|exec|nohup)$/.test(name) && !words[i].startsWith('-') && !/^\w+=/.test(words[i])) return null;
  }
  return null;
}

// Short options that take a value, so the rest of the bundle (or the next word) is that value, never more options:
// `rg -j4` is a thread count, `rg -M100` a column limit, `-g'*.css'` a glob. -A/-B/-C take a number too, but they ARE the answer.
const GREP_VALUE_FLAGS = 'efmdD';
const RG_VALUE_FLAGS = 'efmjMgtTrE';

function contextInArgs({ args, rg }) {
  const valueFlags = rg ? RG_VALUE_FLAGS : GREP_VALUE_FLAGS;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--') return false;
    if (/^--(?:after-|before-)?context(?:=|$)/.test(arg)) return true;
    if (/^--(?:regexp|file|max-count|threads|glob|type|type-not|replace|max-columns)$/.test(arg)) { i += 1; continue; }
    if (/^-\d+$/.test(arg)) return true;
    if (arg.startsWith('--') || !arg.startsWith('-') || arg === '-') continue;
    for (let k = 1; k < arg.length; k += 1) {
      const c = arg[k];
      if (c === 'A' || c === 'B' || c === 'C') return true;
      if (valueFlags.includes(c)) { if (k === arg.length - 1) i += 1; break; }
    }
  }
  return false;
}

// `grep -A/-B/-C N`, `rg -C N`, `--context=N`, `-N`: the command asked for the lines around each hit. In a `|` pipeline only
// the last grep/rg stage counts: it produces the output (`git -C dir grep` names a directory; `sort -C` is not a search).
// Independent commands (`;`, `&&`, `||`, newline) each write to stdout, so any of them asking for context counts.
export function searchContextRequested(command) {
  return shellPipelines(command).some((pipeline) => {
    const searches = pipeline.map(searchStageArgs).filter(Boolean);
    return searches.length > 0 && contextInArgs(searches.at(-1));
  });
}

// Context output is groups of lines separated by `--`; a group is the hit with the lines around it.
function buildSearchContextSelection(lines) {
  const groups = [[]];
  for (const line of lines) {
    const trimmed = String(line ?? '').trim().replace(/^stderr:\s*/i, '');
    if (!trimmed) continue;
    if (trimmed === '--') { if (groups.at(-1).length > 0) groups.push([]); continue; }
    groups.at(-1).push(trimmed);
  }
  const filled = groups.filter((group) => group.length > 0);
  if (filled.length === 0) return null;
  const matchOf = (group) => {
    const hit = group.map(parseSearchMatchLine).find((entry) => entry && /^.+?:\d+(?::\d+)?:/.test(entry.rawLine)) ?? group.map(parseSearchMatchLine).find(Boolean);
    return hit ?? null;
  };
  const kept = [];
  let tokens = 0;
  let rows = 0;
  let at = 0;
  for (; at < filled.length; at += 1) {
    const cost = estimateTokenCount(filled[at].join('\n'));
    const size = filled[at].length + (kept.length > 0 ? 1 : 0);
    if (kept.length > 0 && (tokens + cost > CONTEXT_KEEP_TOKENS || rows + size > CONTEXT_KEEP_LINES)) break;
    kept.push(filled[at]);
    tokens += cost;
    rows += size;
  }
  const rest = filled.slice(at).map(matchOf).filter(Boolean);
  const anchors = uniqueLines(rest.map((match) => match.anchor));
  const shown = anchors.slice(0, 3);
  const keptLines = kept.flatMap((group, index) => (index > 0 ? ['--', ...group] : group));
  return {
    keepRepeats: true,
    anchorLines: uniqueLines(kept.map((group) => matchOf(group)?.rawLine).filter(Boolean)),
    candidateLines: [
      ...keptLines,
      ...(shown.length > 0 ? [`Match anchors: ${shown.join(', ')}${anchors.length > shown.length ? `, +${anchors.length - shown.length} more` : ''}`] : []),
    ],
  };
}

function buildSearchResultSelection(lines) {
  const matches = [];
  const extras = [];
  const seenRaw = new Set();
  for (const line of lines) {
    const trimmed = String(line ?? '').trim();
    if (!trimmed) continue;
    const parsed = parseSearchMatchLine(trimmed);
    if (parsed) {
      const key = normalizeLineForDedupe(parsed.rawLine);
      if (!seenRaw.has(key)) {
        seenRaw.add(key);
        matches.push(parsed);
      }
      continue;
    }

    if (/^Binary file .* matches$/i.test(trimmed) || /^\d+\s+matches?$/i.test(trimmed)) {
      extras.push(trimmed);
    }
  }
  if (matches.length === 0) {
    return null;
  }
  const detailedMatches = [];
  const usedDetailedKeys = new Set();
  const seenDetailedFiles = new Set();
  for (const match of matches) {
    if (detailedMatches.length >= 2) break;
    if (seenDetailedFiles.has(match.filePath)) continue;
    detailedMatches.push(match);
    usedDetailedKeys.add(normalizeLineForDedupe(match.rawLine));
    seenDetailedFiles.add(match.filePath);
  }

  for (const match of matches) {
    if (detailedMatches.length >= 2) break;
    const key = normalizeLineForDedupe(match.rawLine);
    if (usedDetailedKeys.has(key)) continue;
    detailedMatches.push(match);
    usedDetailedKeys.add(key);
  }
  const remainingAnchors = uniqueLines(
    matches
      .filter((match) => !usedDetailedKeys.has(normalizeLineForDedupe(match.rawLine)))
      .map((match) => match.anchor),
  );
  const shownAnchors = remainingAnchors.slice(0, 3);
  const remainingAnchorCount = Math.max(0, remainingAnchors.length - shownAnchors.length);

  return {
    anchorLines: uniqueLines([
      ...detailedMatches.map((match) => match.rawLine),
      ...remainingAnchors.slice(0, 6),
    ]),
    candidateLines: uniqueLines([
      ...detailedMatches.map((match) => match.rawLine),
      shownAnchors.length > 0
        ? `Match anchors: ${shownAnchors.join(', ')}${remainingAnchorCount > 0 ? `, +${remainingAnchorCount} more` : ''}`
        : null,
      ...extras.slice(0, 1),
    ].filter(Boolean)),
  };
}

function parsePathListLine(line) {
  const trimmed = String(line ?? '').trim().replace(/^stderr:\s*/i, '');
  if (!trimmed || /[:*?"<>|]$/.test(trimmed) || /\s{2,}/.test(trimmed)) return null;
  if (!(/[\\/]/.test(trimmed) || trimmed.startsWith('.') || /\.[a-z0-9]{1,10}$/i.test(trimmed))) return null;
  return trimmed;
}

function cleanStructuredPathSegment(value) {
  return String(value ?? '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .replace(/[\\/]+$/g, '');
}

function normalizeStructuredPath(parts) {
  return (Array.isArray(parts) ? parts : [parts])
    .flatMap((part) => String(part ?? '').split(/[\\/]/))
    .map((segment) => segment.trim())
    .filter(Boolean)
    .join('/');
}

function filterLeafStructuredPaths(paths) {
  const uniquePaths = uniqueLines(paths);
  const parentPaths = new Set();

  for (const filePath of uniquePaths) {
    const parts = String(filePath ?? '').split('/').filter(Boolean);
    while (parts.length > 1) {
      parts.pop();
      parentPaths.add(parts.join('/'));
    }
  }

  const leafPaths = uniquePaths.filter((filePath) => !parentPaths.has(filePath));
  return leafPaths.length > 0 ? leafPaths : uniquePaths;
}

function buildTreePathList(lines) {
  const paths = [];
  const stack = [];
  let rootOffset = 0;

  for (const line of lines) {
    const raw = String(line ?? '')
      .replace(/^stderr:\s*/i, '')
      .trimEnd();
    const trimmed = raw.trim();
    if (!trimmed || /^\d+\s+directories?,\s+\d+\s+files?$/i.test(trimmed)) continue;

    if (trimmed === '.' || trimmed === './') {
      stack.length = 0;
      rootOffset = 0;
      continue;
    }

    const branchMatch = raw.match(/^((?:[│ ]{4})*)(?:[├└]── )(.+)$/u);
    if (branchMatch) {
      const depth = Math.floor(branchMatch[1].length / 4) + rootOffset;
      const name = cleanStructuredPathSegment(branchMatch[2]);
      if (!name || name === '.' || name === '..') continue;
      stack[depth] = name;
      stack.length = depth + 1;
      const filePath = normalizeStructuredPath(stack);
      if (filePath) paths.push(filePath);
      continue;
    }

    if (/^[│├└]/u.test(trimmed) || /:$/.test(trimmed) || /^total\s+\d+/i.test(trimmed)) {
      continue;
    }

    const name = cleanStructuredPathSegment(trimmed);
    if (!name || name === '.' || name === '..') continue;
    stack[0] = name;
    stack.length = 1;
    rootOffset = 1;
    const filePath = normalizeStructuredPath(stack);
    if (filePath) paths.push(filePath);
  }

  return filterLeafStructuredPaths(paths);
}

function buildRecursiveListingPathList(lines) {
  const sectionDirs = new Set();
  const paths = [];
  let currentDir = null;

  for (const line of lines) {
    const trimmed = String(line ?? '')
      .trim()
      .replace(/^stderr:\s*/i, '');
    if (!trimmed || /^total\s+\d+/i.test(trimmed)) continue;

    const sectionMatch = trimmed.match(/^(.+):$/);
    if (sectionMatch) {
      const sectionPath = cleanStructuredPathSegment(sectionMatch[1]);
      if (!sectionPath) continue;
      currentDir = sectionPath === '.'
        ? '.'
        : normalizeStructuredPath(sectionPath);
      if (currentDir && currentDir !== '.') {
        sectionDirs.add(currentDir);
      }
      continue;
    }

    if (!currentDir || trimmed === '.' || trimmed === '..') continue;

    const entryName = cleanStructuredPathSegment(trimmed);
    if (!entryName) continue;

    const filePath = currentDir === '.'
      ? normalizeStructuredPath([entryName])
      : normalizeStructuredPath([currentDir, entryName]);
    if (filePath) {
      paths.push(filePath);
    }
  }

  const leafPaths = uniqueLines(paths.filter((filePath) => !sectionDirs.has(filePath)));
  return leafPaths.length > 0 ? leafPaths : uniqueLines(paths);
}

function extractPathCandidates(lines) {
  const treePaths = buildTreePathList(lines);
  const recursivePaths = buildRecursiveListingPathList(lines);
  const directPaths = uniqueLines(lines.map((line) => parsePathListLine(line)).filter(Boolean));
  const hasRecursiveSections = lines.some((line) => /^.+:\s*$/.test(String(line ?? '').trim().replace(/^stderr:\s*/i, '')));

  if (hasRecursiveSections && recursivePaths.length > 0) {
    return recursivePaths;
  }
  if (treePaths.length > 0 && treePaths.length >= recursivePaths.length && treePaths.length >= directPaths.length) {
    return treePaths;
  }
  if (recursivePaths.length > 0 && recursivePaths.length >= directPaths.length) {
    return recursivePaths;
  }
  return directPaths;
}

function getPathAreaKey(filePath) {
  const parts = String(filePath ?? '').split(/[\\/]/).filter(Boolean);
  if (parts[0] === '.') parts.shift();
  if (parts.length === 0) return String(filePath ?? '');
  if (parts[0] === 'docs') return 'docs';
  if (parts.length >= 2 && ['src', 'tests', 'test', 'app', 'lib'].includes(parts[0])) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

function getPathTopLevelKey(filePath) {
  const parts = String(filePath ?? '').split(/[\\/]/).filter(Boolean);
  if (parts[0] === '.') parts.shift();
  return parts[0] || String(filePath ?? '');
}

function buildPathListSelection(lines) {
  const paths = extractPathCandidates(lines);
  if (paths.length === 0) return null;
  if (paths.length <= 6) return { anchorLines: paths, candidateLines: paths };

  const detailedPaths = [];
  const usedAreas = new Set();
  for (const filePath of paths) {
    const areaKey = getPathAreaKey(filePath);
    if (usedAreas.has(areaKey)) continue;
    detailedPaths.push(filePath);
    usedAreas.add(areaKey);
    if (detailedPaths.length >= 4) break;
  }
  for (const filePath of paths) {
    if (detailedPaths.length >= 4) break;
    if (detailedPaths.includes(filePath)) continue;
    detailedPaths.push(filePath);
  }

  const remainingPaths = paths.filter((filePath) => !detailedPaths.includes(filePath));
  const shownAnchors = [];
  const shownAnchorTopLevels = new Set();
  for (const filePath of remainingPaths) {
    const topLevelKey = getPathTopLevelKey(filePath);
    if (shownAnchorTopLevels.has(topLevelKey)) continue;
    shownAnchors.push(filePath);
    shownAnchorTopLevels.add(topLevelKey);
    if (shownAnchors.length >= 2) break;
  }
  for (const filePath of remainingPaths) {
    if (shownAnchors.length >= 2) break;
    if (shownAnchors.includes(filePath)) continue;
    shownAnchors.push(filePath);
  }

  return {
    anchorLines: uniqueLines([...detailedPaths, ...shownAnchors]),
    candidateLines: uniqueLines([
      ...detailedPaths,
      shownAnchors.length > 0
        ? `Path anchors: ${shownAnchors.join(', ')}${remainingPaths.length > shownAnchors.length ? `, +${remainingPaths.length - shownAnchors.length} more` : ''}`
        : null,
    ].filter(Boolean)),
  };
}

function parseGitChangeLine(line) {
  const trimmed = String(line ?? '').trim().replace(/^stderr:\s*/i, '');
  if (!trimmed) return null;

  const statusMatch = trimmed.match(/^([ MADRCU?]{1,2})\s+(.+)$/);
  if (statusMatch && looksLikeSearchPath(statusMatch[2].split(' -> ').at(-1))) {
    const status = statusMatch[1].replace(/\s+/g, ' ').trim() || '?';
    const filePath = statusMatch[2].split(' -> ').at(-1);
    return { rawLine: trimmed, anchor: `${status} ${filePath}`, filePath, kind: 'status' };
  }

  const statMatch = trimmed.match(/^(.+?)\s+\|\s+\d+\s+[+\-]+$/);
  if (statMatch && looksLikeSearchPath(statMatch[1].trim())) {
    const filePath = statMatch[1].trim();
    return { rawLine: trimmed, anchor: filePath, filePath, kind: 'stat' };
  }

  const filePath = parsePathListLine(trimmed);
  return filePath ? { rawLine: filePath, anchor: filePath, filePath, kind: 'path' } : null;
}

function buildGitSelection(lines) {
  const summaryLines = uniqueLines(lines.filter((line) => /\bfiles? changed\b|\binsertions?\(\+\)|\bdeletions?\(-\)/i.test(String(line ?? '').trim())));
  const entries = [];
  const seen = new Set();
  for (const line of lines) {
    const entry = parseGitChangeLine(line);
    if (!entry) continue;
    const key = normalizeLineForDedupe(entry.rawLine);
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(entry);
  }
  if (entries.length === 0 || (entries.length <= 4 && summaryLines.length <= 1)) return null;

  const detailed = [];
  const addDetailed = (predicate) => {
    const entry = entries.find((item) => !detailed.includes(item) && predicate(item));
    if (entry) detailed.push(entry);
  };
  addDetailed((item) => /^(?:src|app|lib)\//.test(item.filePath));
  if (summaryLines.length > 0) addDetailed((item) => /^(?:src|app|lib)\//.test(item.filePath));
  addDetailed((item) => /^(?:tests?|specs?)\//.test(item.filePath));
  if (summaryLines.length === 0) addDetailed((item) => /^docs\//.test(item.filePath));
  while (detailed.length < 3) {
    const entry = entries.find((item) => !detailed.includes(item));
    if (!entry) break;
    detailed.push(entry);
  }

  const remaining = entries.filter((item) => !detailed.includes(item));
  const shownAnchor = remaining.find((item) => /^docs\//.test(item.filePath)) || remaining[0] || null;
  return {
    anchorLines: uniqueLines([...detailed.map((item) => item.rawLine), ...(shownAnchor ? [shownAnchor.anchor] : []), ...summaryLines]),
    candidateLines: uniqueLines([
      ...detailed.map((item) => item.rawLine),
      shownAnchor ? `Changed paths: ${shownAnchor.anchor}${remaining.length > 1 ? `, +${remaining.length - 1} more` : ''}` : null,
      ...summaryLines,
    ].filter(Boolean)),
  };
}

const SOURCE_POSITION_RE = /:\d+:\d+|\(\d+,\d+\)/;
const FAILURE_LINE_RE = /(?:error|exception|fatal)\s*:|\berror\s+[A-Z]+\d+|^(?:stderr:\s*)?\s*(?:error\b|fatal\b|fail(?:ed)?\b)/i;

function selectCandidateLines(lines, profile = null, { searchContext = false } = {}) {
  if (profile?.id === 'git') {
    const gitSelection = buildGitSelection(lines);
    if (gitSelection) return gitSelection;
  }
  if (profile?.id === 'paths') {
    const pathSelection = buildPathListSelection(lines);
    if (pathSelection) return pathSelection;
  }
  if (profile?.id === 'search') {
    const searchSelection = (searchContext && buildSearchContextSelection(lines)) || buildSearchResultSelection(lines);
    if (searchSelection) {
      return searchSelection;
    }
  }

  const important = [];
  const anchors = [];
  const fallback = [];
  const tail = [];
  const seen = new Set();
  const hasFailureSignal = lines.some((line) => /\b(error|fail(?:ed)?|assertionerror|exception|fatal)\b/i.test(String(line ?? '')));

  for (const line of lines) {
    const trimmed = String(line ?? '').trim();
    const normalized = normalizeLineForDedupe(trimmed);
    if (!normalized || seen.has(normalized)) continue;

    const progressNoise = isProgressNoise(trimmed, profile);
    const importantLine = isImportantLine(trimmed, profile);
    const anchorLine = isAnchorLine(trimmed, profile);
    const shouldDropOnFailure = hasFailureSignal && (/^\s*(?:RUN|PASS)\b/i.test(trimmed) || /^\s*✓\s+/i.test(trimmed) || /^stdout\s*\|/i.test(trimmed));

    if (anchorLine && !shouldDropOnFailure) {
      anchors.push(trimmed);
      important.push(trimmed);
      seen.add(normalized);
      continue;
    }

    if (importantLine && !shouldDropOnFailure) {
      important.push(trimmed);
      seen.add(normalized);
      continue;
    }

    if (!progressNoise && !shouldDropOnFailure && fallback.length < 3) {
      fallback.push(trimmed);
      seen.add(normalized);
    }
  }

  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const trimmed = String(lines[index] ?? '').trim();
    // Cheap tail test first (it implies a non-empty line); the dedupe/noise checks
    // below only decide the outcome for lines that are tail candidates, and a
    // non-candidate line never changes `tail`, `seen` or the 4-line stop.
    if (isTailSummaryLine(trimmed, profile)) {
      const normalized = normalizeLineForDedupe(trimmed);
      if (normalized && !seen.has(normalized) && !isProgressNoise(trimmed, profile)) {
        tail.unshift(trimmed);
        seen.add(normalized);
      }
    }
    if (tail.length >= 4) break;
  }

  // Only six anchors are guaranteed: each failure, with the location line right after it, goes
  // before lines that merely name a path.
  const failures = [];
  anchors.forEach((line, index) => {
    if (!FAILURE_LINE_RE.test(line)) return;
    failures.push(line);
    const next = anchors[index + 1];
    if (next && !FAILURE_LINE_RE.test(next) && SOURCE_POSITION_RE.test(next)) failures.push(next);
  });
  const failureFirst = [...failures, ...anchors];

  return {
    // Six anchors are guaranteed; run totals are kept even when failures fill all six.
    anchorLines: uniqueLines([
      ...uniqueLines([...failureFirst, ...tail]).slice(0, 6),
      // Read from the raw lines: a total that also looks "important" never reaches `tail`.
      ...lines.map((line) => String(line ?? '').trim())
        .filter((line) => matchesAnyPattern(line.replace(/^stderr:\s*/, ''), RUN_TOTAL_PATTERNS)).slice(-6),
    ]),
    candidateLines: uniqueLines([...important, ...tail, ...fallback]),
  };
}

const MAX_FAILED_TEST_NAMES = 40;
const MAX_FAILED_TEST_CHARS = 3000;

function collectFailedTestNames(lines) {
  const texts = lines.map((line) => String(line ?? '').replace(/^stderr:\s*/, '').trim());
  const patterns = failedTestPatterns(texts);
  const names = new Set();
  for (const text of texts) {
    for (const pattern of patterns) {
      const name = pattern.exec(text)?.[1]?.trim();
      if (!name) continue;
      if (!/^\d+ problems?\b/.test(name)) names.add(name);
      break;
    }
  }
  // Some runners print a failure twice, once bare and once behind its suite; count it once.
  const qualified = new Set([...names].map((name) => / [›>] ([^›>]+)$/.exec(name)?.[1]).filter(Boolean));
  return [...names].filter((name) => !qualified.has(name));
}

function mentionsName(text, name) {
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    if (!/\w/.test(text[at + name.length] ?? '')) return true;
  }
  return false;
}

// Appended after the line and token limits: which tests failed is what the next step needs.
function appendFailedTestNames(summary, lines) {
  const missing = collectFailedTestNames(lines).filter((name) => !mentionsName(summary, name));
  if (missing.length === 0) return summary;
  const shown = [];
  let chars = 0;
  for (const name of missing.slice(0, MAX_FAILED_TEST_NAMES)) {
    const line = `- Failed test: ${name.slice(0, 200)}`;
    chars += line.length;
    if (chars > MAX_FAILED_TEST_CHARS) break;
    shown.push(line);
  }
  const more = missing.length - shown.length;
  return [summary, ...shown, ...(more > 0 ? [`- +${more} more failed tests`] : [])].join('\n');
}

// A line that says what went wrong.
const CAUSE_PATTERNS = [
  FAILURE_LINE_RE,
  /(?:Error|Exception|Interrupt)(?: \[\w+\])?(?::|$)/, // TypeError: x, java.io.IOException: x
  /\bpanic: |panicked at |^E {2,}\S|^expect\(|Failed asserting that|\bassertion\b.{0,200}\bfailed\b/i,
  /undefined reference to |command not found|No such file or directory|Permission denied|Access is denied|is not recognized as /i,
  /Segmentation fault|core dumped|^Killed\b|^Aborted\b|out of memory|\btimed out\b|Execution failed for /i,
  /^CONFLICT \(|! \[(?:remote )?rejected\]|^\S*make(?:\[\d+\])?: \*\*\*|^npm (?:error|ERR!) (?!A complete log)|^#?\S* ?\[(?:ERROR|FATAL)\]/,
];
// `main.go:12:3: undefined: x`, `a.py:12:80: E501 line too long`: a finding without the word "error".
const FINDING_RE = /^(?:vet: )?[^\s:()]*\.\w{1,10}(?::\d+(?::\d+)?|\(\d+,\d+\)):?\s+(?!(?:\w*warning|note|info)\b)\S/i;
const PASSED_LINE_RE = /^(?:[✓✔√]|ok \d|PASS(?:ED)?\b|\[?(?:INFO|DEBUG)\b)|(?:\.\.\. ok|\bPASSED)$/;
// Lines near a cause that locate it or show its values.
const CAUSE_POSITION_RE = /[^\s"'():]\.\w{1,10}(?::\d+|\(\d+,\d+\)|", line \d+)/;
const FOREIGN_FRAME_RE = /node_modules|\bnode:|-packages[\\/]|[\\/]lib[\\/]python|^at (?:java|javax|jdk|sun|kotlin|scala)\b|\.cargo[\\/]|[\\/]rustc[\\/]|[\\/]vendor[\\/]|[\\/]go[\\/]src[\\/]|<frozen /;
const CAUSE_VALUE_RE = /^(?:(?:expected|received|actual|got|want|left|right|detail|hint)\b[^:]{0,40}:|[-+]\s*[^\s+-])/i;
const CAUSE_REACH = 15;
const MAX_CAUSE_CHARS = 300;

function isVerdictLine(text) {
  return [CAUSE_PATTERNS, FAILED_TEST_PATTERNS, RUN_TOTAL_PATTERNS, GENERIC_TAIL_PATTERNS].some((patterns) => matchesAnyPattern(text, patterns))
    || FINDING_RE.test(text) || CAUSE_POSITION_RE.test(text) || /^\+\d+ more /.test(text);
}

// Each cause with up to two places in the project and six value lines, as rows of `texts`.
function collectCauses(texts, passed) {
  // In a run that passed, `a.js:3: TODO` is a listing, not a finding.
  const isCause = texts.map((text) => text !== '' && !PASSED_LINE_RE.test(text)
    && (matchesAnyPattern(text, CAUSE_PATTERNS) || (!passed && FINDING_RE.test(text))));
  const blocks = [];
  let traceStart = -1;
  isCause.forEach((cause, index) => {
    if (texts[index].startsWith('Traceback (most recent call last)')) traceStart = index;
    if (!cause) return;
    const rows = [index];
    const isPlace = (at) => {
      const text = texts[at].slice(0, 500);
      return CAUSE_POSITION_RE.test(text) && !FOREIGN_FRAME_RE.test(text);
    };
    if (traceStart >= 0) { // Python prints the frames first, the failing one last
      for (let at = index - 1; at > traceStart && rows.length < 3; at -= 1) {
        if (texts[at].startsWith('File ') && isPlace(at)) rows.unshift(at);
      }
      traceStart = -1;
    }
    let places = 0;
    let values = 0;
    for (let at = index + 1; at <= index + CAUSE_REACH && at < texts.length && !isCause[at]; at += 1) {
      if (values < 6 && CAUSE_VALUE_RE.test(texts[at])) { rows.push(at); values += 1; }
      else if (places < 2 && isPlace(at)) { rows.push(at); places += 1; }
    }
    blocks.push({ cause: index, rows });
  });
  return blocks;
}

function cutAroundCause(text) {
  if (text.length <= MAX_CAUSE_CHARS) return text;
  const at = Math.max(0, ...CAUSE_PATTERNS.map((pattern) => text.search(pattern)));
  const start = Math.max(0, Math.min(at - 60, text.length - MAX_CAUSE_CHARS));
  return `${start > 0 ? '…' : ''}${text.slice(start, start + MAX_CAUSE_CHARS).toWellFormed()}${start + MAX_CAUSE_CHARS < text.length ? '…' : ''}`;
}

// Appended after the limits like the test names: the causes the summary dropped, the run totals and
// the last lines, which say how the run ended. Causes that do not fit are counted.
function appendCauses(summary, { stdoutLines, stderrLines, profile, maxTokens, maxLines, exitCode, cleanExit }) {
  // Search hits, file lists and git listings quote other text; only their stderr is about the run.
  const listing = ['search', 'paths', 'git'].includes(profile?.id);
  const texts = [...(listing ? [] : stdoutLines), ...stderrLines].map((line) => line.trim());
  const shown = summary.split('\n').map((line) => line.replace(/^- (?:stderr: )?/, ''));
  const shownKeys = new Set(shown.map((line) => foldLine(line).toLowerCase()));
  const isShown = (text) => shownKeys.has(foldLine(text).toLowerCase())
    || (text.length > MAX_CAUSE_CHARS && shown.some((line) => line.length > 100 && foldLine(text).startsWith(line.slice(0, 100))));
  const blocks = collectCauses(texts, cleanExit)
    // The list of failed tests already names it; a reason after ` - ` is still worth its line.
    .filter(({ cause }) => texts[cause].includes(' - ') || !matchesAnyPattern(texts[cause], FAILED_TEST_PATTERNS));
  // The list of failed tests has counted its numbered rows already.
  const named = summary.includes('\n- Failed test: ') ? /^(?:$|\d+\) )/ : /^$/;
  const last = [];
  if (!listing) {
    const wanted = blocks.length === 0 && Number(exitCode) > 0 ? 8 : 3;
    for (let at = texts.length - 1; at >= 0 && last.length < wanted; at -= 1) {
      if (!isProgressNoise(texts[at], profile) && !named.test(texts[at]) && !matchesAnyPattern(texts[at], FAILED_TEST_PATTERNS)) last.unshift(at);
    }
  }
  const totals = texts.flatMap((text, at) => (matchesAnyPattern(text, RUN_TOTAL_PATTERNS) ? [at] : [])).slice(-6);
  // The end of the run first, then causes from the start: a flood of errors must not push it out.
  const queue = [...blocks.slice(-2), { rows: last }, { rows: totals }, ...blocks.slice(0, -2)];
  // A caller that asked for a very small summary gets no line over its limits.
  const small = maxLines < 20 || maxTokens < 200;
  let lineRoom = Math.max(maxLines - shown.length, small ? 0 : maxLines);
  let charRoom = Math.max(maxTokens * 8 - summary.length, small ? 0 : 400);
  const picked = new Set();
  const pickedTexts = new Set();
  let left = 0;
  let findingsOnly = true;
  let full = false;
  for (const { cause, rows } of queue) {
    const fresh = rows.filter((row) => !picked.has(row) && !pickedTexts.has(texts[row]) && !isShown(texts[row]));
    if (fresh.length === 0) continue;
    // A place or value without its cause above it could belong to any of them.
    if (cause !== undefined && !fresh.includes(cause) && !picked.has(cause)) fresh.push(cause);
    const size = fresh.reduce((sum, row) => sum + Math.min(texts[row].length, MAX_CAUSE_CHARS) + 3, 0);
    full ||= fresh.length > lineRoom || size > charRoom;
    if (full) {
      if (cause !== undefined) { left += 1; findingsOnly &&= !matchesAnyPattern(texts[cause], CAUSE_PATTERNS); }
      continue;
    }
    lineRoom -= fresh.length;
    charRoom -= size;
    for (const row of fresh) { picked.add(row); pickedTexts.add(texts[row]); }
  }
  const rows = [...picked].sort((a, b) => a - b).map((row) => `- ${cutAroundCause(texts[row])}`);
  return [summary, ...rows, ...(left > 0 && !small ? [`- +${left} more ${findingsOnly ? 'findings' : 'error lines'}`] : [])].join('\n');
}

const GIT_STAT_TOTAL = /^\d+ files? changed\b/;
const MAX_GIT_STAT_TOTALS = 40;

// Every `N files changed` line, tagged with its commit; appended after the limits like test names.
function appendGitStatTotals(summary, command, lines) {
  if (!/\bgit\b/.test(command)) return summary;
  let commit = '';
  const totals = [];
  for (const line of lines) {
    const text = String(line ?? '').replace(/^stderr:\s*/, '');
    // Commit messages are indented, so only git's own header lines start at column 0.
    commit = /^(?:commit )?([0-9a-f]{7,40})\b/.exec(text)?.[1].slice(0, 9) ?? commit;
    const total = text.trim();
    if (GIT_STAT_TOTAL.test(total)) totals.push({ commit, total });
  }
  const missing = totals
    .map(({ commit: id, total }) => (id ? `- ${id}: ${total}` : `- ${total}`))
    .filter((row, i) => totals[i].commit ? !summary.includes(row) : !summary.includes(totals[i].total));
  if (missing.length === 0) return summary;
  const more = missing.length - MAX_GIT_STAT_TOTALS;
  return [summary, ...missing.slice(0, MAX_GIT_STAT_TOTALS), ...(more > 0 ? [`- +${more} more commit totals`] : [])].join('\n');
}

export function compressToolOutput({
  command = '',
  stdout = '',
  stderr = '',
  exitCode = null,
  hostSaysPassed = false,
  maxTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  maxLines = DEFAULT_MAX_OUTPUT_LINES,
  projectRoot = null,
} = {}) {
  const commandText = String(command ?? '').trim();
  const displayCommand = shortenProjectRootSegments(commandText, projectRoot).trim() || commandText;
  const profile = detectOutputProfile(displayCommand);
  const stdoutLines = splitLines(stdout).map((line) => shortenProjectRootSegments(line, projectRoot));
  const stderrLines = splitLines(stderr).map((line) => shortenProjectRootSegments(line, projectRoot));
  const allLines = [
    ...stdoutLines,
    ...stderrLines.map((line) => (line.trim() ? `stderr: ${line}` : line)),
  ];
  const rawText = [commandText, stdout, stderr].filter(Boolean).join('\n');
  const { candidateLines, anchorLines, keepRepeats } = selectCandidateLines(allLines, profile, { searchContext: profile?.id === 'search' && searchContextRequested(commandText) });
  const headerLine = `- Recent command: ${displayCommand || 'unknown command'}${exitCode === null || exitCode === undefined ? '' : ` (exit ${exitCode})`}`;
  const compactedLines = buildCompactedSummaryLines([headerLine, ...candidateLines.map((line) => `- ${line}`)], {
    maxTokens,
    maxLines,
    repeatsFrom: keepRepeats ? 1 : Infinity,
  });
  let summary = compactedLines.join('\n').trim();
  const missingAnchors = findMissingAnchors(summary, anchorLines);

  if (missingAnchors.length > 0) {
    const anchorFirstSummary = buildCompactedSummaryLines([
      headerLine,
      ...anchorLines.map((line) => `- ${line}`),
      ...candidateLines.map((line) => `- ${line}`),
    ], {
      maxTokens,
      maxLines,
      forceFirstCount: Math.min(1 + anchorLines.length, 5),
      repeatsFrom: keepRepeats ? 1 + anchorLines.length : Infinity,
    }).join('\n').trim();

    if (findMissingAnchors(anchorFirstSummary, anchorLines).length === 0) {
      summary = anchorFirstSummary;
    } else {
      const compactHeaderLine = `- Cmd: ${displayCommand || 'unknown'}${exitCode === null || exitCode === undefined ? '' : ` (exit ${exitCode})`}`;
      summary = buildCompactedSummaryLines([
        compactHeaderLine,
        ...anchorLines.map((line) => `- ${line}`),
      ], {
        maxTokens,
        maxLines,
        forceFirstCount: Math.min(1 + anchorLines.length, 5),
      }).join('\n').trim();
    }
  }

  summary = appendFailedTestNames(summary, allLines);
  summary = appendGitStatTotals(summary, commandText, allLines);
  // `eslint . | cat`, `eslint . || true` and `eslint . & wait` end with 0 whatever eslint found; `2>&1` and `&&` do not hide it.
  const cleanExit = (hostSaysPassed || (exitCode !== null && exitCode !== undefined && Number(exitCode) === 0)) && !/[|;]|(?<![&<>])&(?![&>])/.test(command);
  summary = appendCauses(summary, { stdoutLines, stderrLines, profile, maxTokens, maxLines, exitCode, cleanExit });

  const tokensBefore = estimateTokenCount(rawText);
  const tokensAfter = estimateTokenCount(summary);

  return {
    summary,
    tokensBefore,
    tokensAfter,
    savedTokens: Math.max(0, tokensBefore - tokensAfter),
    command: displayCommand,
    exitCode,
    profile: profile?.id ?? 'generic',
  };
}

function extractCommand(payload) {
  return String(payload?.tool_input?.command || payload?.command || '').trim();
}

function extractExitCode(payload) {
  const candidates = [
    payload?.tool_output?.exitCode,
    payload?.tool_output?.exit_code,
    payload?.tool_result?.exitCode,
    payload?.tool_result?.exit_code,
    payload?.tool_response?.exitCode,
    payload?.tool_response?.exit_code,
    payload?.exitCode,
    payload?.exit_code,
  ];
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined || candidate === '') continue; // Number(null) is 0, a false success
    const value = Number(candidate);
    if (Number.isFinite(value)) return value;
  }
  return null;
}

// FR-M5-004 (TASK-C97-014): child identity is a top-level, nonempty, trimmed string
// `agent_id` OR `agent_type` — the same documented subagent marker skill-router.sh
// reads for its sidechain guard. Nested output text that merely contains marker
// words is never authority, and missing/blank/nonstring markers fall through to the
// existing main-session accounting unchanged.
function isChildToolPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  return [payload.agent_id, payload.agent_type].some(
    (marker) => typeof marker === 'string' && marker.trim() !== '',
  );
}

function extractText(payload, preferredKeys = []) {
  const queue = [payload];
  const seen = new Set();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);

    for (const key of preferredKeys) {
      if (typeof current[key] === 'string' && current[key].trim()) {
        return current[key];
      }
    }

    for (const value of Object.values(current)) {
      if (typeof value === 'string' && value.trim() && preferredKeys.length === 0) {
        return value;
      }
      if (value && typeof value === 'object') {
        queue.push(value);
      }
    }
  }

  return '';
}

function normalizeOutputHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const command = typeof entry.command === 'string' ? entry.command.trim() : '';
  const summary = typeof entry.summary === 'string' ? entry.summary.trim() : '';
  if (!command || !summary) return null;
  const rawPath = typeof entry.rawPath === 'string' ? normalizeRuntimeRelativePath(entry.rawPath) : '';
  const rawBytes = Number(entry.rawBytes);
  const recoveryReason = typeof entry.recoveryReason === 'string' ? entry.recoveryReason.trim() : '';
  const truncated = typeof entry.truncated === 'boolean' ? entry.truncated : false;

  return {
    ...entry,
    command,
    summary,
    timestamp: Number.isFinite(Number(entry.timestamp)) ? Number(entry.timestamp) : Date.now(),
    tokensBefore: Number.isFinite(Number(entry.tokensBefore)) ? Number(entry.tokensBefore) : 0,
    tokensAfter: Number.isFinite(Number(entry.tokensAfter)) ? Number(entry.tokensAfter) : 0,
    savedTokens: Number.isFinite(Number(entry.savedTokens)) ? Number(entry.savedTokens) : 0,
    rawSaved: Boolean(entry.rawSaved),
    rawPath,
    rawBytes: Number.isFinite(rawBytes) ? rawBytes : 0,
    recoveryReason: recoveryReason || null,
    truncated,
  };
}

function buildOutputHistoryDedupeKey(entry) {
  return [
    String(entry?.command ?? '').trim(),
    // Reinjection shows a session only its own rows, so another session's run never replaces one.
    String(entry?.sessionId ?? ''),
    // Only the tee path may differ: a different FAIL line or test count is a different result.
    String(entry?.summary ?? '').split(/\r?\n/).map((line) => line.trim())
      .filter((line) => line && !/^- (?:Full output|Tee log):\s+/i.test(line))
      .join('\n'),
  ].join('\n').trim().toLowerCase();
}

export function normalizeOutputHistoryDocument(raw) {
  const candidates = Array.isArray(raw?.entries)
    ? raw.entries
    : Array.isArray(raw)
      ? raw
      : [];

  return {
    entries: candidates
      .map((entry) => normalizeOutputHistoryEntry(entry))
      .filter(Boolean)
      .sort((left, right) => (right.timestamp ?? 0) - (left.timestamp ?? 0))
      .slice(0, DEFAULT_OUTPUT_HISTORY_MAX_ENTRIES),
  };
}

export async function appendOutputHistory(projectRoot, entry) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  // The read-merge-write cycle runs under the state-file lock: concurrent tool-output
  // captures (parallel subagents fire hooks in separate processes) otherwise read the
  // same old history and overwrite each other, leaving only one survivor entry.
  return withFileLock(runtimePaths.outputHistoryPath, async () => {
    const current = normalizeOutputHistoryDocument(await readJson(runtimePaths.outputHistoryPath, { entries: [] }));
    const normalizedEntry = normalizeOutputHistoryEntry(entry);
    if (!normalizedEntry) return current;
    const normalizedKey = buildOutputHistoryDedupeKey(normalizedEntry);
    const dedupedExistingEntries = current.entries.filter((candidate) => !(
      buildOutputHistoryDedupeKey(candidate) === normalizedKey
    ));

    const nextDocument = normalizeOutputHistoryDocument({
      entries: [normalizedEntry, ...dedupedExistingEntries],
    });
    await writeJson(runtimePaths.outputHistoryPath, nextDocument);
    return nextDocument;
  });
}

// A summary may be reused only while its log exists (7-day / 500-file sweep) and holds this very
// output: the same summary can stand for different output (the difference was in a dropped line).
function teeLogHolds(projectRoot, rawPath, rawText) {
  if (!rawPath) return true;
  try {
    return fsSync.readFileSync(path.resolve(projectRoot, rawPath), 'utf8') === rawText;
  } catch {
    return false;
  }
}

// Reusable only when the stored summary is exactly what this run would print: the fresh summary,
// or the fresh summary with the recovery line (which may trim lines to fit) for the stored path.
async function findOutputHistoryEntry(projectRoot, command, summary, { tokensBefore, lineCount }, logText) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const current = normalizeOutputHistoryDocument(await readJson(runtimePaths.outputHistoryPath, { entries: [] }));
  return current.entries.find((candidate) => candidate.command === String(command ?? '').trim()
    && (candidate.summary === summary
      || candidate.summary === buildRecoveryHintSummary(summary, candidate.rawPath, { tokensBefore, lineCount }))
    && teeLogHolds(projectRoot, candidate.rawPath, logText)) ?? null;
}

function shouldCompress(config) {
  return Boolean(config?.tokenPipeline?.outputCompression);
}

// 3.5.11 quality fix: since 3.5.10 a summary REPLACES the Bash output on Claude Code.
// For commands whose output is the content the model asked to read (cat/sed -n/head/
// git diff …), for output already bounded by a trailing head/tail/sed stage, and for
// chained commands (`a; b && c`) whose sections the line picker cannot keep apart, a
// lossy summary drops source text or misfiles sections — quality > token savings, so
// these pass through untouched.
const VERBATIM_READ_HEADS = new Set([
  'cat', 'sed', 'head', 'tail', 'nl', 'bat', 'less', 'more', 'jq', 'diff', 'awk', 'cut',
]);
const VERBATIM_GIT_SUBCOMMANDS = new Set(['show', 'diff', 'blame', 'cat-file']);
const BOUNDING_TAIL_STAGES = new Set(['head', 'tail', 'sed']);

function splitShellCommand(command) {
  const segments = [];
  let current = '';
  let ops = [];
  let quote = '';
  const text = String(command ?? '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < text.length) { current += ch + text[i + 1]; i += 1; continue; }
      if (ch === quote) quote = '';
      current += ch;
      continue;
    }
    if (ch === '\\' && i + 1 < text.length) { current += ch + text[i + 1]; i += 1; continue; }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === '#' && /^$|[\s;&|(]/.test(text[i - 1] ?? '')) { // a comment: an apostrophe in it opens no quote
      while (i + 1 < text.length && text[i + 1] !== '\n') i += 1;
      current += '#';
      continue;
    }
    const two = text.slice(i, i + 2);
    if (two === '&&' || two === '||') { segments.push(current); ops.push(two); current = ''; i += 1; continue; }
    if (ch === ';' || ch === '\n' || ch === '|') { segments.push(current); ops.push(ch === '|' ? '|' : ';'); current = ''; continue; }
    current += ch;
  }
  segments.push(current);
  return { segments: segments.map((s) => s.trim()), ops };
}

function segmentWords(segment) {
  const words = segment.replace(/^[({\s]+/, '').split(/\s+/).filter(Boolean);
  const isAssign = (w) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w);
  const last = words.length - 1;
  let at = 0; // where the command starts; an index, so a long run of wrappers is read once
  for (;;) {
    while (at <= last && isAssign(words[at])) at += 1;
    // Transparent wrappers: `sudo cat f` / `time cat f` read exactly like `cat f`.
    while (at < last && /^(?:sudo|time|command|env|nohup|builtin|exec)$/.test(words[at].replace(/^.*\//, ''))) {
      at += 1;
      while (at < last && (words[at].startsWith('-') || isAssign(words[at]))) at += 1;
    }
    if (!/^g?timeout$/.test(words[at] ?? '')) break;
    let limit = at + 1;
    while (limit <= last && !(/^[\d.]+[smhd]?$/.test(words[limit]) && !/^-[ks]$/.test(words[limit - 1]))) limit += 1;
    if (limit > last) break;
    at = limit + 1;
  }
  return words.slice(at);
}

const isReadHead = (word) => VERBATIM_READ_HEADS.has(String(word ?? '').replace(/^.*\//, ''));

// `… | xargs cat` and `find … -exec cat {} +` print file contents just as `cat` does.
function readsThroughLauncher(stage) {
  const words = segmentWords(stage);
  const head = (words[0] || '').replace(/^.*\//, '');
  if (head === 'find') return words.some((w, i) => /^-(?:exec|execdir|ok|okdir)$/.test(w) && isReadHead(words[i + 1]));
  if (head !== 'xargs') return false;
  let at = 1;
  while (words[at]?.startsWith('-')) at += /^(?:-[nPILdEsJRSa]|--(?:max-args|max-procs|max-chars|delimiter|arg-file))$/.test(words[at]) ? 2 : 1;
  return isReadHead(words[at]);
}

// Options whose value is the next word: a `-p` or `-c` there is text to search for, not a flag.
const GIT_LOG_VALUE_OPTIONS = new Set([
  '-n', '--max-count', '--skip', '--grep', '--author', '--committer', '--since', '--until',
  '--after', '--before', '--date', '-S', '-G', '-O', '--output',
]);

// Does this git subcommand print patch text? `-s`/`--no-patch` turns it off until a later `-p`;
// `-c`, `--cc`, `-L` and `--remerge-diff` only print one when no listing format replaces it.
function gitPrintsPatch(sub, args) {
  if (sub === 'format-patch') return args.includes('--stdout');
  if (!(sub === 'log' || sub === 'whatchanged' || sub === 'reflog' || (sub === 'stash' && args[0] === 'list'))) return false;
  let asked = false;
  let implied = false;
  let quiet = false;
  let listing = false;
  for (let i = 0; i < args.length && args[i] !== '--'; i += 1) {
    const word = args[i];
    if (GIT_LOG_VALUE_OPTIONS.has(word)) i += 1;
    // These replace the patch whatever else is asked.
    else if (word === '--name-only' || word === '--name-status') return false;
    else if (word === '-s' || word === '--no-patch') { quiet = true; asked = false; }
    // Short flags cluster: `-pU1`, `-up`.
    else if (word === '--patch' || /^(?:-[pu]|-U\d|--unified(?:$|=)|--patch-with|--binary$)/.test(word)) { asked = true; quiet = false; }
    else if (/^(?:-c$|--cc$|--remerge-diff$|-L)/.test(word)) {
      implied = true;
      if (word === '-L') i += 1;
    } else if (/^--(?:stat|numstat|shortstat|summary|dirstat|raw)\b/.test(word)) listing = true;
  }
  return asked || (implied && !quiet && !listing);
}

export function isVerbatimOutputCommand(command) {
  const { segments, ops } = splitShellCommand(command);
  // Group pipe stages into pipelines; drop `cd …` navigation pipelines.
  const pipelines = [];
  let stages = [segments[0]];
  for (let i = 0; i < ops.length; i += 1) {
    if (ops[i] === '|') stages.push(segments[i + 1]);
    else { pipelines.push(stages); stages = [segments[i + 1]]; }
  }
  pipelines.push(stages);
  const meaningful = pipelines
    .map((p) => p.filter(Boolean))
    .filter((p) => p.length > 0 && !(p.length === 1 && segmentWords(p[0])[0] === 'cd'));
  if (meaningful.length > 1) return true;
  if (meaningful.length === 0) return false;
  const pipeline = meaningful[0];
  const first = segmentWords(pipeline[0]);
  const head = (first[0] || '').replace(/^.*\//, '');
  if (isReadHead(head) || readsThroughLauncher(pipeline[pipeline.length - 1])) return true;
  if (head === 'git') {
    // Skip git global options (`-C <dir>`, `-c k=v`, `--git-dir=..`) to reach the real subcommand.
    const rest = first.slice(1);
    let at = 0;
    while (at < rest.length) {
      if (rest[at] === '-C' || rest[at] === '-c' || rest[at] === '--git-dir' || rest[at] === '--work-tree') at += 2;
      else if (rest[at].startsWith('-')) at += 1;
      else break;
    }
    const sub = rest[at];
    const listingOnly = first.some((w) => /^--(stat|numstat|shortstat|name-only|name-status)\b/.test(w));
    if (VERBATIM_GIT_SUBCOMMANDS.has(sub) && !listingOnly) return true;
    // Quoted values stay one word, so `--grep "fix -p"` is not read as a flag.
    const words = pipeline[0].match(/(?:[^\s"']+|"(?:\\.|[^"\\])*"|'[^']*')+/g) ?? [];
    // The shell removes quotes around a whole word: `"-p"` is the flag -p.
    const args = words.slice(words.indexOf(sub) + 1).map((w) => w.replace(/^(["'])(.*)\1$/, '$2'));
    if (gitPrintsPatch(sub, args)) return true;
  }
  if (pipeline.length > 1) {
    const last = segmentWords(pipeline[pipeline.length - 1]);
    if (BOUNDING_TAIL_STAGES.has((last[0] || '').replace(/^.*\//, ''))) return true;
  }
  return false;
}

// Field telemetry #11 (2026-11-20): a numerically ranked cluster list (~50 lines) came back
// reordered with its middle dropped — the line picker lifts "important" lines ahead of the
// rest, which destroys the order a ranked/sorted table IS. rtk-ai/rtk (#582) reports the
// same lesson: summarising content whose structure is the information costs more turns than
// it saves. A count-ranked table (≥ 8 lines led by a number, ≥ 60% of lines, sorted
// monotonically) up to RANKED_TABLE_MAX_TOKENS passes through raw. The configured
// outputMaxTokens budget still governs every other output.
const RANKED_TABLE_MAX_TOKENS = 6000;
// R6-10: a rank prefix `N.` / `N)` counts too ("  1.     38  class…"), and a multi-section report
// (sections split by non-numbered header lines, numbering restarting per section) is ranked when
// every contiguous numbered run is itself monotonic.
const RANKED_LINE_RE = /^\s*(\d+(?:\.\d+)?)(?:\s|[:|,x×.)]|$)/;
export function isPassThroughOutput(text) {
  const lines = String(text ?? '').split('\n').filter((l) => l.trim());
  if (estimateTokenCount(String(text ?? '')) > RANKED_TABLE_MAX_TOKENS) return false;
  const runs = [];
  let run = null;
  let numbered = 0;
  for (const line of lines) {
    const m = RANKED_LINE_RE.exec(stripAnsi(line));
    if (!m) { run = null; continue; }
    if (!run) { run = []; runs.push(run); }
    run.push(Number(m[1]));
    numbered += 1;
  }
  if (numbered < 8 || numbered < lines.length * 0.6) return false;
  return runs.every((nums) => {
    let asc = true; let desc = true;
    for (let i = 1; i < nums.length; i += 1) {
      if (nums[i] < nums[i - 1]) asc = false;
      if (nums[i] > nums[i - 1]) desc = false;
    }
    return asc || desc;
  });
}

// Structured output (`curl … | jq .`, `gh api`, `kubectl get -o json`) is data whose structure IS the content: the line
// picker would keep `"id": 0` next to another record's `"name"`. A whole stdout that parses as one JSON object/array stays verbatim.
export function isJsonDocument(text) {
  const t = stripAnsi(String(text ?? '')).trim();
  if (t.length < 2 || !/^[[{][^]*[\]}]$/.test(t)) return false;
  try { return typeof JSON.parse(t) === 'object'; } catch { return false; }
}

function mergeDeep(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return override === undefined ? base : override;
  }

  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && merged[key] && typeof merged[key] === 'object' && !Array.isArray(merged[key])) {
      merged[key] = mergeDeep(merged[key], value);
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

async function loadRuntimeConfig(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  return mergeDeep({
    tokenPipeline: {
      outputCompression: true,
      promptCache: true,
      outputMaxTokens: DEFAULT_MAX_OUTPUT_TOKENS,
      outputMaxLines: DEFAULT_MAX_OUTPUT_LINES,
    },
  }, await readJson(runtimePaths.configPath, {}));
}

// FR-001: the hook's local merge does not run schema validation — a malformed
// value ("abc", -5) must fall back to the default, never throw or disable the
// skip-small fast path.
function positiveNumberOrDefault(value, fallback) {
  return (typeof value === 'number' && Number.isFinite(value) && value > 0) ? value : fallback;
}

async function main() {
  const rawInput = await readStdin();
  const payload = (() => {
    try {
      return JSON.parse(rawInput || '{}');
    } catch {
      return {};
    }
  })();
  const out = await compressHookPayload(payload, { projectRoot: process.env.CLAUDE_PROJECT_DIR || process.cwd() });
  if (out) process.stdout.write(out);
}

// Kept word for word up to tokenPipeline.maxResultCharacters; beyond it the middle stays on disk.
async function boundVerbatimResult(payload, { config, ...rest }) {
  const { cacheRoot } = buildRuntimePaths(rest.projectRoot);
  const redaction = { storedCopy: true, gateEnabled: isSensitiveDataGateEnabled(config), allowlistHashes: loadSensitiveAllowlist(config) };
  const bounded = await boundBashResult(payload, {
    ...rest, config, cacheRoot, harness: resolveHookHarness(payload), store: writeTeeLog, redact: (text) => redactText(text, redaction).text,
  });
  if (bounded) await maybeSweepTeeCache(path.join(cacheRoot, 'tee')).catch(noteSweepFailure);
  return bounded;
}

// Shared by the CLI and hooks/compress-output.mjs; returns hook stdout or '' (pass-through).
export async function compressHookPayload(payload, { projectRoot } = {}) {
  payload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  projectRoot = projectRoot || process.cwd();
  const config = await loadRuntimeConfig(projectRoot);
  // FR-M5-004 (TASK-C97-014): resolved once from the parsed payload and applied at
  // BOTH raw-output pressure updates below. Deliberately NOT an early exit — the
  // compression, cache, history, tee and hard-cap paths all keep running for a child.
  const isChildOutput = isChildToolPayload(payload);
  // Session-scoped pressure bookkeeping: output tokens must land in the calling
  // session's record, never a sibling session's.
  const sessionConfig = {
    ...config,
    sessionId: typeof payload.session_id === 'string' && payload.session_id.trim()
      ? payload.session_id.trim()
      : undefined,
  };
  if (!shouldCompress(config)) {
    return '';
  }

  const command = extractCommand(payload);
  if (!command) {
    return '';
  }

  // Claude Code carries Bash output under `tool_response`; omp/legacy payloads under
  // tool_output/tool_result.
  const toolOutputSource = payload?.tool_output ?? payload?.tool_response ?? payload?.tool_result ?? payload;
  const stdout = extractText(toolOutputSource, ['stdout', 'output', 'result']);
  const stderr = extractText(toolOutputSource, ['stderr', 'error']);
  const exitCode = extractExitCode(payload);
  // Claude Code never sends an exit code here; it reports a failed command with another event.
  const hostSaysPassed = exitCode === null && resolveHookHarness(payload).startsWith('claude') && payload.hook_event_name === 'PostToolUse'
    && payload.tool_response?.interrupted === false && !payload.tool_response.returnCodeInterpretation;
  if (!stdout.trim() && !stderr.trim()) {
    return '';
  }
  // The host shows such a stdout as a picture; any text in its place loses it.
  if (toolOutputSource?.isImage === true) {
    return '';
  }

  // FR-003 skip-small fast path: when the raw output already fits the configured
  // budget, exit before the prompt-cache lookup, tee write, and history append —
  // compressing it would cost a re-read that outweighs the savings.
  const outputMaxTokens = positiveNumberOrDefault(
    config?.tokenPipeline?.outputMaxTokens, DEFAULT_MAX_OUTPUT_TOKENS);
  const outputMaxLines = positiveNumberOrDefault(
    config?.tokenPipeline?.outputMaxLines, DEFAULT_MAX_OUTPUT_LINES);
  const rawText = [command, stdout, stderr].filter(Boolean).join('\n');
  if (estimateTokenCount(rawText) <= outputMaxTokens) {
    return '';
  }

  // 3.5.11: content reads, bounded pipelines and chained commands pass through raw.
  // 3.5.14 (#11): count-ranked tables pass through raw (their order is the content).
  // A patch is exact text whatever printed it (`gh pr diff`, `git stash show -p`).
  if (isVerbatimOutputCommand(command) || isPassThroughOutput(stdout) || isJsonDocument(stdout) || stripAnsi(stdout).startsWith('diff --git ')) {
    return boundVerbatimResult(payload, { command, stdout, exitCode, config, projectRoot });
  }

  // Nothing written under .ukit keeps a secret value. The summary the model gets now is left as
  // it was: the model ran the command, and a masked value could hide what the run was about.
  const redaction = { storedCopy: true, gateEnabled: isSensitiveDataGateEnabled(config), allowlistHashes: loadSensitiveAllowlist(config) };
  // UTF-16 output hides a value behind a NUL after every character: search it without them too,
  // and store the readable, masked text when that finds one.
  const scrub = (value) => {
    const redacted = redactText(String(value ?? ''), redaction).text;
    if (!redacted.includes('\0')) return redacted;
    const plain = redacted.replaceAll('\0', '');
    const plainRedacted = redactText(plain, redaction).text;
    return plainRedacted === plain ? redacted : plainRedacted;
  };
  const rawLogText = buildRawOutputText({ command, stdout, stderr, exitCode });
  let logText = scrub(rawLogText);
  const masked = logText !== rawLogText;
  // Whoever reads the log must know it is not the exact output.
  if (masked) logText = logText.replace('\n', `\n${MASKED_LOG_LINE}\n`);

  const requestKey = buildCompactMachineKey('tool-output-v1', {
    command,
    stdoutHash: buildCompactMachineKey('stdout', stripAnsi(stdout)),
    stderrHash: buildCompactMachineKey('stderr', stripAnsi(stderr)),
    exitCode,
    hostSaysPassed,
    maxTokens: outputMaxTokens,
    maxLines: outputMaxLines,
  });

  if (config?.tokenPipeline?.promptCache) {
    const cached = await readPromptCacheEntry(projectRoot, requestKey, { touch: true });
    if (cached?.content && teeLogHolds(projectRoot, cached.metadata?.rawPath, logText)) {
      const cachedCommand = scrub(cached.metadata?.command ?? command).trim();
      const cachedDisplayCommand = shortenProjectRootSegments(cachedCommand, projectRoot).trim() || cachedCommand;
      const cachedProfile = typeof cached.metadata?.profile === 'string' && cached.metadata.profile.trim()
        ? cached.metadata.profile.trim()
        : (detectOutputProfile(cachedDisplayCommand)?.id ?? 'generic');
      await appendOutputHistory(projectRoot, {
        sessionId: sessionConfig.sessionId,
        timestamp: Date.now(),
        command: cachedCommand,
        profile: cachedProfile,
        summary: String(cached.content),
        tokensBefore: cached.tokensBefore ?? 0,
        tokensAfter: cached.tokensAfter ?? 0,
        savedTokens: cached.savedTokens ?? 0,
        exitCode,
        rawSaved: Boolean(cached.metadata?.rawSaved),
        rawPath: cached.metadata?.rawPath ?? '',
        rawBytes: cached.metadata?.rawBytes ?? 0,
        recoveryReason: cached.metadata?.recoveryReason ?? null,
        truncated: Boolean(cached.metadata?.truncated),
      });
      // FR-M5-004: a subagent's raw output must not be charged to its parent's
      // compact pressure. Suppress ONLY this pressure write — cache/history/tee
      // writes above, the summary on stdout below, and every safety gate are untouched.
      if (!isChildOutput) {
        await updateCompactPressureFromOutput(projectRoot, {
          timestamp: Date.now(),
          command: cachedCommand,
          profile: cachedProfile,
          summary: String(cached.content),
          tokensBefore: cached.tokensBefore ?? 0,
          tokensAfter: cached.tokensAfter ?? 0,
          savedTokens: cached.savedTokens ?? 0,
          contextTokens: outputContextTokens(payload, String(cached.content), cached.metadata?.rawPath ?? '', cached),
          exitCode,
        }, sessionConfig);
      }
      return buildCompressedHookOutput(payload, String(cached.content), {
        rawPath: cached.metadata?.rawPath ?? '',
      });
    }
  }

  const result = compressToolOutput({
    command,
    stdout,
    stderr,
    exitCode,
    hostSaysPassed,
    maxTokens: outputMaxTokens,
    maxLines: outputMaxLines,
    projectRoot,
  });

  const storedCommand = scrub(result.command);
  const lineCount = [stdout, stderr].reduce((sum, text) => sum + (text.trim() ? text.trimEnd().split('\n').length : 0), 0);
  const historyMatch = await findOutputHistoryEntry(projectRoot, storedCommand, result.summary, { tokensBefore: result.tokensBefore, lineCount }, logText);
  if (historyMatch && historyMatch.summary.includes(MASKED_NOTE) === masked) {
    await appendOutputHistory(projectRoot, {
      sessionId: sessionConfig.sessionId,
      timestamp: Date.now(),
      command: historyMatch.command,
      profile: historyMatch.profile,
      summary: historyMatch.summary,
      tokensBefore: historyMatch.tokensBefore,
      tokensAfter: historyMatch.tokensAfter,
      savedTokens: historyMatch.savedTokens,
      exitCode,
      rawSaved: historyMatch.rawSaved,
      rawPath: historyMatch.rawPath,
      rawBytes: historyMatch.rawBytes,
      recoveryReason: historyMatch.recoveryReason,
      truncated: historyMatch.truncated,
    });
    if (!isChildOutput) {
      await updateCompactPressureFromOutput(projectRoot, {
        ...historyMatch,
        timestamp: Date.now(),
        exitCode,
        contextTokens: outputContextTokens(payload, String(historyMatch.summary), historyMatch.rawPath, historyMatch),
      }, sessionConfig);
    }
    return buildCompressedHookOutput(payload, String(historyMatch.summary), {
      rawPath: historyMatch.rawPath,
    });
  }

  const recoveryReason = buildRawOutputRecoveryReason({
    exitCode,
    tokensBefore: result.tokensBefore,
    savedTokens: result.savedTokens,
  });
  let rawOutputMetadata = {
    rawSaved: false,
    rawPath: '',
    rawBytes: 0,
    recoveryReason: null,
    truncated: false,
  };

  if (recoveryReason) {
    rawOutputMetadata = {
      ...rawOutputMetadata,
      ...(await persistRawOutput(projectRoot, {
        command: scrub(command),
        summary: result.summary,
        profile: result.profile,
        stdout,
        stderr,
        exitCode,
        logText,
      })),
      recoveryReason,
    };
    const summaryWithRecoveryHint = buildRecoveryHintSummary(result.summary, rawOutputMetadata.rawPath, {
      tokensBefore: result.tokensBefore,
      masked,
      lineCount,
    });
    if (summaryWithRecoveryHint) {
      result.summary = summaryWithRecoveryHint;
      result.tokensAfter = estimateTokenCount(result.summary);
      result.savedTokens = Math.max(0, result.tokensBefore - result.tokensAfter);
    }
  }
  // Without a log to go back to, omp and Claude Code show the whole output: nothing was saved.
  if (/^(?:omp|claude|claude-code)$/.test(resolveHookHarness(payload)) && !holdsLog(result.summary, rawOutputMetadata.rawPath)) {
    result.tokensAfter = result.tokensBefore;
    result.savedTokens = 0;
  }
  const storedSummary = scrub(result.summary);
  await appendOutputHistory(projectRoot, {
    sessionId: sessionConfig.sessionId,
    timestamp: Date.now(),
    command: storedCommand,
    profile: result.profile,
    summary: storedSummary,
    tokensBefore: result.tokensBefore,
    tokensAfter: result.tokensAfter,
    savedTokens: result.savedTokens,
    exitCode,
    ...rawOutputMetadata,
  });
  await recordCompaction(projectRoot, {
    timestamp: Date.now(),
    source: 'tool-output',
    tokensBefore: result.tokensBefore,
    tokensAfter: result.tokensAfter,
    savedTokens: result.savedTokens,
    metadata: { command: storedCommand, exitCode },
  });
  // FR-M5-004: same suppression on the fresh path — a child's raw output never
  // charges the parent's compact estimate; compression, history, tee, the recovery
  // anchor and every downstream gate keep their existing behavior.
  if (!isChildOutput) {
    await updateCompactPressureFromOutput(projectRoot, {
      timestamp: Date.now(),
      command: storedCommand,
      profile: result.profile,
      summary: storedSummary,
      tokensBefore: result.tokensBefore,
      tokensAfter: result.tokensAfter,
      savedTokens: result.savedTokens,
      contextTokens: outputContextTokens(payload, result.summary, rawOutputMetadata.rawPath, result),
      exitCode,
    }, sessionConfig);
  }

  if (config?.tokenPipeline?.promptCache && storedSummary === result.summary) {
    await writePromptCacheEntry(projectRoot, {
      requestKey,
      kind: 'tool-output',
      updatedAt: Date.now(),
      tokensBefore: result.tokensBefore,
      tokensAfter: result.tokensAfter,
      savedTokens: result.savedTokens,
      content: storedSummary,
      metadata: {
        command: storedCommand,
        exitCode,
        profile: result.profile,
        rawSaved: rawOutputMetadata.rawSaved,
        rawPath: rawOutputMetadata.rawPath,
        rawBytes: rawOutputMetadata.rawBytes,
        recoveryReason: rawOutputMetadata.recoveryReason,
        truncated: rawOutputMetadata.truncated,
      },
    });
  }

  return buildCompressedHookOutput(payload, result.summary, {
    rawPath: rawOutputMetadata.rawPath,
  });
}

// BUG-C23-13: only run main() on direct CLI invocation — an unguarded bottom
// call executes on ANY import(), reading the importer's stdin and exiting its
// process. Guard shape matches compact-threshold.mjs.
const isDirectRunMain = () => {
  if (!process.argv[1]) return false;
  try {
    const a = path.resolve(process.argv[1]);
    return pathToFileURL(a).href === import.meta.url || pathToFileURL(fsSync.realpathSync(a)).href === import.meta.url;
  } catch { return false; }
};
if (isDirectRunMain()) {
  main().catch((error) => {
    console.error('[UKit] Failed to compress tool output:', error?.message || String(error));
    // BUG-C23-01: stderr alone is invisible to the hook consumer — the §8
    // announce contract requires a stdout systemMessage on the crash path too.
    emitSystemMessage(
      'UKit output-compression failed before it could compress this tool output; '
      + 'the raw output was passed through uncompressed. Run `ukit doctor` if this repeats.',
    );
    process.exitCode = 1;
  });
}
