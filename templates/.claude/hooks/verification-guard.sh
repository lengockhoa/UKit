#!/bin/bash
# PreToolUse hook: enforce routed verification execution policy so AI stays index-first
# and does not jump to blanket verification when targeted evidence already exists.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; Node gets a path, never the payload.
  ukit_stage_hook_input 2097152 truncate || exit 0
else
  # Runtime helper missing (pre-install tree): bounded inline staging keeps the
  # advisory/fail-open behavior below alive with a capped payload file.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  head -c 2097153 > "$UKIT_INPUT_FILE" 2>/dev/null
  cat >/dev/null 2>&1
  if [ "$(wc -c < "$UKIT_INPUT_FILE" | tr -d '[:space:]')" -gt 2097152 ]; then
    truncate -s 2097152 "$UKIT_INPUT_FILE" 2>/dev/null
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
STATE_FILE="$PROJECT_ROOT/.claude/ukit/skill-router-state.json"
ROUTE_CACHE_FILE="$PROJECT_ROOT/.claude/ukit/route-cache.json"
PROGRESS_FILE="$PROJECT_ROOT/.claude/ukit/verification-progress.json"

INPUT_FILE="$UKIT_INPUT_FILE" STATE_FILE="$STATE_FILE" ROUTE_CACHE_FILE="$ROUTE_CACHE_FILE" PROGRESS_FILE="$PROGRESS_FILE" node <<'NODE'
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(value, null, 2) + '\n');
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {}
    throw error;
  }
}

// TASK-015: lock waits poll asynchronously. The old blocking shared-memory
// sleep froze the event loop, so the unref'd deadline timer above could never
// fire while waiting — a contended lock held the hook past its own 3s
// self-deadline. setTimeout-based sleeps keep the loop live.
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function readLockOwner(lockPath) {
  const owner = readJson(path.join(lockPath, 'owner'), null);
  return owner && Number.isInteger(owner.pid) && typeof owner.token === 'string'
    ? owner
    : null;
}

// mkdir-based lock, protocol-compatible with runtime token-utils withFileLock.
// Async now (see sleep above): the single-syscall mkdir/stat/write critical
// section stays synchronous, only the contention backoff awaits. Fail-open
// after 5s: this hook must never hang a PreToolUse chain, and a lost progress
// entry only costs one repeated advisory.
async function withLock(lockPath, fn) {
  const staleMs = 10000;
  const maxWaitMs = 5000;
  const startedAt = Date.now();
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  let held = false;
  while (!held) {
    try {
      fs.mkdirSync(path.dirname(lockPath), { recursive: true });
      fs.mkdirSync(lockPath);
      try {
        fs.writeFileSync(path.join(lockPath, 'owner'), JSON.stringify({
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
      if (!error || error.code !== 'EEXIST') return fn();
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
      await sleep(3 + Math.floor(Math.random() * 9));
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

function normalizeCommand(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function formatCompactCommandList(values, {
  limit = 2,
  separator = ' | ',
  empty = 'none',
} = {}) {
  const normalized = unique((values || []).map(normalizeCommand).filter(Boolean));
  if (normalized.length === 0) {
    return empty;
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join(separator)}${separator}+${remaining} more`
    : shown.join(separator);
}

function stripShellQuotes(value) {
  return String(value || '').replace(/^['"]|['"]$/g, '');
}

function compactHelperHint(command) {
  if (typeof command !== 'string' || !command.trim()) return '';

  const normalized = command.trim().replace(/\s+/g, ' ');
  const scriptMatch = normalized.match(/^node\s+([^\s]+)(?:\s+(.*))?$/i);
  if (!scriptMatch) return normalized.length > 96 ? normalized.slice(0, 93) + '...' : normalized;

  const scriptName = scriptMatch[1].split('/').pop() || scriptMatch[1];
  const rest = scriptMatch[2] || '';
  const targetMatch = rest.match(/--target\s+("[^"]+"|'[^']+'|\S+)/);
  const typeMatch = rest.match(/--type\s+(\S+)/);
  const parts = [scriptName];
  if (targetMatch) parts.push('target=' + stripShellQuotes(targetMatch[1]));
  if (typeMatch) parts.push('type=' + typeMatch[1]);
  return parts.join(' ');
}

function looksTargetedTestCommand(command) {
  return (
    /\.(test|spec)\.[a-z0-9]+/i.test(command)
    || /(^|\s)(tests?|specs?)\//i.test(command)
    || /(--runTestsByPath|--testPathPattern|--grep|--filter)\b/i.test(command)
  );
}

function isBroadTestCommand(command) {
  if (!command) return false;
  if (looksTargetedTestCommand(command)) return false;
  return [
    /^yarn test(?:\s|$)/i,
    /^pnpm test(?:\s|$)/i,
    /^bun test(?:\s|$)/i,
    /^npm test(?:\s|$)/i,
    /^npm run test(?:\s|$)/i,
    /^vitest(?:\s|$)/i,
    /^npx vitest(?:\s|$)/i,
    /^jest(?:\s|$)/i,
    /^npx jest(?:\s|$)/i,
  ].some((pattern) => pattern.test(command));
}

function isVerificationCommand(command) {
  if (!command) return false;
  if (isBroadTestCommand(command) || looksTargetedTestCommand(command)) return true;
  return [
    /^yarn lint(?:\s|$)/i,
    /^pnpm lint(?:\s|$)/i,
    /^bun lint(?:\s|$)/i,
    /^npm run lint(?:\s|$)/i,
    /^yarn typecheck(?:\s|$)/i,
    /^pnpm typecheck(?:\s|$)/i,
    /^bun typecheck(?:\s|$)/i,
    /^npm run typecheck(?:\s|$)/i,
    /^tsc(?:\s|$)/i,
  ].some((pattern) => pattern.test(command));
}

function isExplicitBroadVerificationRequest(promptText) {
  const text = String(promptText || '').toLowerCase();
  return [
    /run (the )?full test suite/,
    /run all tests/,
    /full verification/,
    /verify everything/,
    /run the whole suite/,
    /run broad verification/,
    /full suite/,
    /chạy (?:toàn bộ|full) test/,
    /chạy hết test/,
    /chạy full test suite/,
    /verify toàn bộ/,
    /kiểm tra toàn bộ/,
    // Plan-driven execution prompts often authorize the plan's final broad
    // verification without spelling it as "full test suite".
    /(?:run|execute|implement|do)\b.*\bfull\b.*\b(?:prd\s+)?plan\b/,
    /\bfull\b.*\b(?:prd\s+)?plan\b.*\b(?:verify|verification|test|tests)\b/,
    /(?:chạy|lam|làm|thực hiện|triển khai)\b.*\bfull\b.*\b(?:prd|plan|ke hoach|kế hoạch)\b/,
    /\bfull\b.*\b(?:prd|plan|ke hoach|kế hoạch)\b.*\b(?:verify|verification|test|tests|kiểm tra)\b/,
  ].some((pattern) => pattern.test(text));
}

function collectRecentPromptTexts(state, routeCache, maxAgeMs) {
  const prompts = [
    state?.routingContext?.lastExplicitUserPromptText,
    state?.routingContext?.promptText,
  ];
  const now = Date.now();

  for (const entry of routeCache?.entries ?? []) {
    const updatedAt = Number(entry?.updatedAt ?? entry?.ts ?? 0);
    if (Number.isFinite(updatedAt) && updatedAt > 0 && now - updatedAt > maxAgeMs) {
      continue;
    }
    prompts.push(
      entry?.routingContext?.lastExplicitUserPromptText,
      entry?.routingContext?.promptText,
    );
  }

  return unique(prompts.map((prompt) => String(prompt || '').trim()).filter(Boolean));
}

function hasRecentExplicitBroadVerificationRequest(state, routeCache, maxAgeMs) {
  return collectRecentPromptTexts(state, routeCache, maxAgeMs)
    .some((promptText) => isExplicitBroadVerificationRequest(promptText));
}

function collectRecentRouteSummaries(routeCache, maxAgeMs) {
  const now = Date.now();
  const summaries = [];

  for (const entry of routeCache?.entries ?? []) {
    const updatedAt = Number(entry?.updatedAt ?? entry?.ts ?? 0);
    if (Number.isFinite(updatedAt) && updatedAt > 0 && now - updatedAt > maxAgeMs) {
      continue;
    }
    if (entry?.routeSummary && typeof entry.routeSummary === 'object') {
      summaries.push(entry.routeSummary);
    }
  }

  return summaries;
}

function collectAttemptedCommands(progress, {
  currentFingerprint = null,
  maxAgeMs,
} = {}) {
  const now = Date.now();
  const attempted = [];
  const progressUpdatedAt = Number(progress?.updatedAt ?? 0);
  const legacyProgressIsFresh = Number.isFinite(progressUpdatedAt)
    && progressUpdatedAt > 0
    && now - progressUpdatedAt <= maxAgeMs;

  if (progress?.fingerprint === currentFingerprint || legacyProgressIsFresh) {
    attempted.push(...(progress?.attemptedCommands ?? []));
  }

  for (const entry of progress?.recentAttempts ?? []) {
    const ts = Number(entry?.ts ?? 0);
    if (Number.isFinite(ts) && ts > 0 && now - ts <= maxAgeMs) {
      attempted.push(entry.command);
    }
  }

  return new Set(attempted.map(normalizeCommand).filter(Boolean));
}

function hasCompletedRecentTargetedLane({
  routeCache,
  attemptedCommands,
  command,
  maxAgeMs,
} = {}) {
  const normalizedCommand = normalizeCommand(command);
  if (!isBroadTestCommand(normalizedCommand)) {
    return false;
  }

  return collectRecentRouteSummaries(routeCache, maxAgeMs).some((summary) => {
    const mode = summary?.policyMode;
    if (mode !== 'auto-run-targeted' && mode !== 'auto-run-targeted-then-fallback') {
      return false;
    }

    const recentPrimary = unique((summary?.primaryCommands ?? []).map(normalizeCommand));
    if (recentPrimary.length === 0 || !recentPrimary.every((item) => attemptedCommands.has(item))) {
      return false;
    }

    const recentFallbacks = unique((summary?.fallbackCommands ?? []).map(normalizeCommand));
    const recentPreferred = unique((summary?.preferredOrder ?? []).map(normalizeCommand));
    return recentFallbacks.includes(normalizedCommand)
      || recentPreferred.includes(normalizedCommand)
      || recentPrimary.includes(normalizedCommand);
  });
}

function advise(message) {
  // This hook is intentionally advisory. The executable hard gates are the completion
  // ledger, context hard-cap, protected-file, and destructive-command guards; turning
  // a verification-order recommendation into an exit-2 refusal gave a stale opt-in env
  // variable a way to freeze a run before it could diagnose or land its current change.
  fs.writeSync(1, `${message.replace(/^BLOCKED:/, 'ADVISORY:')}\n`);
  process.exit(0);
}

// TASK-015: the whole flow runs in an async IIFE so the lock acquire can be
// awaited (async polling) before the policy checks; every path still ends in
// exit 0 — this hook is advisory by design.
(async () => {
let rawInput = '';
try { rawInput = fs.readFileSync(process.env.INPUT_FILE || '', 'utf8'); } catch {}
const payload = (() => {
  try {
    return JSON.parse(rawInput || '{}');
  } catch {
    return {};
  }
})();
const command = normalizeCommand(payload?.tool_input?.command || payload?.command || '');
if (!command) {
  process.exit(0);
}

const statePath = process.env.STATE_FILE;
const progressPath = process.env.PROGRESS_FILE;
const state = readJson(statePath, null);
const routeCache = readJson(process.env.ROUTE_CACHE_FILE, null);
const recommendation = state?.verificationRecommendation ?? null;
const routeSummary = state?.routeSummary ?? null;
const helpers = state?.helpers ?? null;
const policy = recommendation?.executionPolicy ?? null;
const policyMode = routeSummary?.policyMode ?? policy?.policyMode ?? null;
const stateAgeMs = typeof state?.ts === 'number' ? Date.now() - state.ts : Infinity;
const STATE_FRESH_MS = 30 * 60 * 1000; // 30 minutes

if (!recommendation && !routeSummary) {
  process.exit(0);
}

// Stale state — do not enforce policy from old route context
// Only apply when ts is explicitly present (current state format)
if (typeof state?.ts === 'number' && stateAgeMs > STATE_FRESH_MS) {
  process.exit(0);
}

const primaryCommands = unique((
  routeSummary?.primaryCommands?.length
    ? routeSummary.primaryCommands
    : recommendation?.commands ?? (
      routeSummary?.nextActionType === 'run-primary-verification'
        ? [routeSummary.nextActionCommand]
        : []
    )
).map(normalizeCommand));
const fallbackCommands = unique((
  routeSummary?.fallbackCommands?.length
    ? routeSummary.fallbackCommands
    : recommendation?.fallbackCommands ?? (
      routeSummary?.nextActionType === 'run-fallback-verification'
        ? [routeSummary.nextActionCommand]
        : []
    )
).map(normalizeCommand));
const preferredOrder = unique((
  routeSummary?.preferredOrder?.length
    ? routeSummary.preferredOrder
    : policy?.preferredOrder ?? [...primaryCommands, ...fallbackCommands]
).map(normalizeCommand));

if (!policyMode && primaryCommands.length === 0 && fallbackCommands.length === 0) {
  process.exit(0);
}

const progress = readJson(progressPath, {});
const attemptedCommands = collectAttemptedCommands(progress, {
  currentFingerprint: state?.fingerprint || null,
  maxAgeMs: STATE_FRESH_MS,
});

async function persistAttempt(commandText) {
  const normalizedCommandText = normalizeCommand(commandText);
  attemptedCommands.add(normalizedCommandText);
  const now = Date.now();
  // Locked re-read + merge: parallel subagents record attempts concurrently, and a
  // stale-snapshot rewrite would silently drop their entries — the guard would then keep
  // advising instead of allowing, re-litigating verification order forever.
  await withLock(`${progressPath}.lock`, async () => {
    const current = readJson(progressPath, {});
    const mergedAttempts = new Set(collectAttemptedCommands(current, {
      currentFingerprint: state?.fingerprint || null,
      maxAgeMs: STATE_FRESH_MS,
    }));
    for (const command of attemptedCommands) {
      mergedAttempts.add(command);
    }
    const recentAttempts = [
      ...(current?.recentAttempts ?? []),
      { command: normalizedCommandText, ts: now },
    ]
      .map((entry) => ({
        command: normalizeCommand(entry?.command),
        ts: Number(entry?.ts ?? now),
      }))
      .filter((entry) => entry.command && Number.isFinite(entry.ts) && now - entry.ts <= STATE_FRESH_MS)
      .filter((entry, index, list) => (
        list.findLastIndex((candidate) => candidate.command === entry.command) === index
      ));
    writeJsonAtomic(progressPath, {
      fingerprint: state?.fingerprint || null,
      updatedAt: now,
      attemptedCommands: [...mergedAttempts],
      recentAttempts,
    });
  });
}

const isPrimaryCommand = primaryCommands.includes(command);
const explicitBroadRequested = hasRecentExplicitBroadVerificationRequest(state, routeCache, STATE_FRESH_MS);
const isFallbackCommand = fallbackCommands.includes(command);
const isTargetedVerification = looksTargetedTestCommand(command);
if (!isPrimaryCommand && !isFallbackCommand && !isVerificationCommand(command)) {
  process.exit(0);
}

const helperSource = routeSummary?.helperHint
  || helpers?.verificationHelperHint
  || compactHelperHint(recommendation?.helperCommand || '')
  || '';
const helperCommand = helperSource ? ` Helper: ${helperSource}` : '';
const missingPrimary = primaryCommands.filter((item) => !attemptedCommands.has(item));
const recentTargetedLaneCompleted = hasCompletedRecentTargetedLane({
  routeCache,
  attemptedCommands,
  command,
  maxAgeMs: STATE_FRESH_MS,
});
const preferredText = formatCompactCommandList(preferredOrder, { separator: ' -> ' });
const missingPrimaryText = formatCompactCommandList(missingPrimary);

if (isTargetedVerification) {
  await persistAttempt(command);
  process.exit(0);
}

if (policyMode === 'confirm-then-broad' && isBroadTestCommand(command) && !explicitBroadRequested && !recentTargetedLaneCompleted) {
  advise(
    `BLOCKED: Ask the user before broad verification. Routed policy is confirm-then-broad because the index could not localize related tests confidently.${helperCommand}`,
  );
}

if ((policyMode === 'auto-run-targeted' || policyMode === 'auto-run-targeted-then-fallback') && !isPrimaryCommand && missingPrimary.length > 0) {
  advise(
    `BLOCKED: Run targeted verification first. Routed policy is ${policyMode} and the preferred first command(s) are: ${missingPrimaryText}.${helperCommand}`,
  );
}

if (policyMode === 'auto-run-targeted' && !explicitBroadRequested && !isPrimaryCommand) {
  advise(
    `BLOCKED: Broader verification is not the default for this routed context. Stay with targeted verification unless the user explicitly requests a full suite. Preferred order: ${preferredText}.${helperCommand}`,
  );
}

if (policyMode === 'auto-run-targeted-then-fallback' && !explicitBroadRequested && isVerificationCommand(command) && !isPrimaryCommand && !isFallbackCommand) {
  advise(
    `BLOCKED: Follow the routed verification order. This command is outside the recommended fallback lane. Preferred order: ${preferredText}.${helperCommand}`,
  );
}

if (policyMode === 'docs-light' && !explicitBroadRequested && isBroadTestCommand(command)) {
  advise(
    `BLOCKED: Docs-focused change detected. Broad test runs are not the default for docs-light verification. Ask first if a full suite is still required.${helperCommand}`,
  );
}

if (isPrimaryCommand) {
  await persistAttempt(command);
  process.exit(0);
}

if (isFallbackCommand || isVerificationCommand(command)) {
  await persistAttempt(command);
}

process.exit(0);
})().catch((err) => {
  // Advisory hook: an unexpected error (including a rejected lock) must never
  // turn into a non-zero exit — degrade to a bounded diagnostic and exit 0.
  try {
    fs.writeSync(2, `verification-guard: unexpected error (${err?.message ?? err})\n`);
  } catch {}
  process.exit(0);
});
NODE

exit $?
