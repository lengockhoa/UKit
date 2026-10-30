#!/bin/bash
# PreToolUse hook: enforce routed verification execution policy so AI stays index-first
# and does not jump to blanket verification when targeted evidence already exists.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; Node gets a path, never the payload.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "verification-guard"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "verification-guard"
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
    printf '%s\n' '{"systemMessage":"UKit verification-guard: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
STATE_FILE="$PROJECT_ROOT/.claude/ukit/skill-router-state.json"
ROUTE_CACHE_FILE="$PROJECT_ROOT/.claude/ukit/route-cache.json"
PROGRESS_FILE="$PROJECT_ROOT/.claude/ukit/verification-progress.json"

INPUT_FILE="$UKIT_INPUT_FILE" STATE_FILE="$STATE_FILE" ROUTE_CACHE_FILE="$ROUTE_CACHE_FILE" PROGRESS_FILE="$PROGRESS_FILE" UKIT_RUNTIME_DIR="$SCRIPT_DIR/../ukit/runtime" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE'
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
const LOCK_STARTED_AT = Date.now();
// SPEC §8: a timed-out gate silently passes work it never evaluated — announce the
// degrade (fail-open posture kept: still exit 0).
setTimeout(() => {
  try {
    process.stdout.write(JSON.stringify({
      systemMessage: `UKit verification-guard: evaluation exceeded its ${HOOK_DEADLINE_MS}ms deadline; this command was allowed without verification tracking.`,
    }) + '\n', () => {
      // The degrade line must be flushed BEFORE the kill, and process.exit() cannot
      // be used here: a wedged fs op parks a libuv threadpool thread and atexit
      // teardown waits for it forever. SIGKILL is the only guaranteed escape; the
      // wrapper exits 0 regardless of node status (advisory contract).
      try { process.kill(process.pid, 'SIGKILL'); } catch {}
    });
  } catch {
    try { process.kill(process.pid, 'SIGKILL'); } catch {}
  }
}, HOOK_DEADLINE_MS).unref();
// TASK-015 fix round 1: the awaitable fs surface. Every state/progress read and
// the atomic progress mutation is awaited so the unref'd self-deadline above can
// always preempt it; synchronous fs calls park the event loop instead.
const fs = require('fs').promises;
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');

async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(value, null, 2) + '\n');
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {}
    throw error;
  }
}

// TASK-015: lock waits poll asynchronously. The old blocking shared-memory
// sleep froze the event loop, so the unref'd deadline timer above could never
// fire while waiting — a contended lock held the hook past its own 3s
// self-deadline. TASK-028: the lock itself is the shared runtime async-lock
// utility (same mkdir/owner protocol as token-utils withFileLock, jittered
// async backoff, no blocking shared-memory wait), so this hook carries no
// inline lock copy.
let lockModulePromise = null;
function loadLockModule() {
  if (!lockModulePromise) {
    lockModulePromise = (async () => {
      const runtimeDir = process.env.UKIT_RUNTIME_DIR || '';
      const modulePath = runtimeDir ? path.join(runtimeDir, 'async-lock.mjs') : '';
      if (!modulePath) return null;
      try {
        await fs.access(modulePath);
        return await import(pathToFileURL(modulePath).href);
      } catch {
        return null;
      }
    })();
  }
  return lockModulePromise;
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

// F-15: execution-ledger.mjs mirrors this list in its own
// isExplicitBroadVerificationRequest — the completion gate honors the same
// explicit-broad signal when classifying a scope='broad' receipt. Keep both in sync.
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
  process.stdout.write(`${message.replace(/^BLOCKED:/, 'ADVISORY:')}\n`);
  process.exit(0);
}

// TASK-015 fix round 1: the whole flow runs in an async IIFE and every
// deadline-scoped filesystem operation yields to the event loop. Synchronous
// reads/writes park the loop and make the self-deadline un-fireable.
(async () => {
  const rawInput = await readTextSafe(process.env.INPUT_FILE || '');
  const payload = (() => {
    try {
      return JSON.parse(rawInput || '{}');
    } catch {
      return {};
    }
  })();

  async function readTextSafe(filePath) {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch {
      return '';
    }
  }
const command = normalizeCommand(payload?.tool_input?.command || payload?.command || '');
if (!command) {
  process.exit(0);
}

const statePath = process.env.STATE_FILE;
const progressPath = process.env.PROGRESS_FILE;
let state = await readJson(statePath, null);
// Advisory reader: a pending or unconfirmed route publication is an interrupted write, not a route.
if (state && state.sessionId) {
  const owner = String(state.sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  const committed = await readJson(path.join(process.env.PROJECT_ROOT || '', '.ukit', 'storage', 'cache', 'route-state', `${owner}.json`), {});
  if (state.routePublicationIncomplete || committed.routePublicationIncomplete
    || (state.routePersistenceRevision && committed.routePersistenceRevision !== state.routePersistenceRevision)) state = null;
}
const routeCache = await readJson(process.env.ROUTE_CACHE_FILE, null);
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

// --- BL-010 (TASK-008): small-feature done-criteria receipt classes ------------
// On a `fastPathKind: small-feature` route the guard observes the two
// done-criteria receipt classes (wired-into-usage, surface-check) and records
// the latest status as an advisory `playbook-finding` receipt in the
// exec-ledger. Findings never block (P2 GO gate `false-block = 0`) — docs-only
// or non-feature routes skip the whole block.
const runtimeDir = process.env.UKIT_RUNTIME_DIR || '';
let ledgerModulePromise = null;
function loadLedgerModule() {
  if (!ledgerModulePromise) {
    ledgerModulePromise = (async () => {
      const modulePath = runtimeDir ? path.join(runtimeDir, 'execution-ledger.mjs') : '';
      if (!modulePath) return null;
      try {
        await fs.access(modulePath);
        return await import(pathToFileURL(modulePath).href);
      } catch {
        return null;
      }
    })();
  }
  return ledgerModulePromise;
}

const NEW_SOURCE_FILE_RE = /\.(jsx?|tsx?|mjs|cjs|vue|svelte|css|scss|sass|less|html)$/i;

// `git status --porcelain` positions: untracked entries start '??', index-staged
// adds start 'A'. Both are "component-create" candidates for the wiring check.
// W2-D06: async execFile — a wedged git (slow index lock, network fs) must not
// park the event loop inside the armed deadline block the way a synchronous exec did.
// SIGKILL keeps the child bound hard even for a TERM-ignoring process.
async function readGitChangedPaths(projectRoot) {
  return new Promise((resolve) => {
    try {
      execFile('git', ['status', '--porcelain', '--untracked-files=all'], {
        cwd: projectRoot,
        encoding: 'utf8',
        timeout: 1500,
        killSignal: 'SIGKILL',
        stdio: ['ignore', 'pipe', 'ignore'],
      }, (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        resolve(String(stdout).split('\n').map((line) => line.trim()).filter(Boolean));
      });
    } catch {
      resolve(null);
    }
  });
}

async function readSessionLedger(projectRoot, payload, ledgerModule) {
  try {
    if (ledgerModule && typeof ledgerModule.readExecutionLedger === 'function') {
      return await ledgerModule.readExecutionLedger(projectRoot, payload);
    }
  } catch {}
  try {
    const sessionId = String(payload?.session_id || payload?.sessionId || 'default')
      .trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
    return await readJson(path.join(
      projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`,
    ), null);
  } catch {
    return null;
  }
}

async function observeSmallFeatureDoneCriteria({ projectRoot, payload, state }) {
  const route = state?.routeSummary;
  if (!route || (route.fastPathKind !== 'small-feature' && route.playbookId !== 'small-feature')) {
    return;
  }
  const ledgerModule = await loadLedgerModule();
  const ledger = await readSessionLedger(projectRoot, payload, ledgerModule);
  const gitLines = await readGitChangedPaths(projectRoot);
  const newSourceFiles = gitLines === null ? [] : gitLines
    .filter((line) => (line.startsWith('??') || line.startsWith('A')) && NEW_SOURCE_FILE_RE.test(line))
    .map((line) => line.replace(/^(..)\s+/, ''))
    // Rename lines carry "old -> new"; keep the destination only.
    .map((entry) => entry.split(' -> ').pop());
  const existingFileChanges = gitLines === null ? [] : gitLines
    .filter((line) => !line.startsWith('??') && /^[MDRCTU]/.test(line));
  const hasBuildEvidence = ledger?.writeAttempted === true || newSourceFiles.length > 0;
  if (!hasBuildEvidence) return;

  const observations = [];
  // wired-into-usage: a created component with no change to any tracked file is
  // the named cheat — nothing reaches it. Only observed when git answers; an
  // absent repo yields no finding rather than a fabricated one.
  if (gitLines !== null) {
    if (newSourceFiles.length > 0 && existingFileChanges.length === 0) {
      observations.push({
        class: 'wired-into-usage',
        status: 'missing',
        detail: `new source file ${newSourceFiles[0]} with no tracked-file wiring edit`,
        file: newSourceFiles[0],
      });
    } else if (newSourceFiles.length > 0) {
      observations.push({
        class: 'wired-into-usage',
        status: 'satisfied',
        detail: `new source file ${newSourceFiles[0]} plus ${existingFileChanges.length} tracked change(s)`,
        file: newSourceFiles[0],
      });
    }
  }
  // surface-check: build-pass proves nothing — a verification receipt must land.
  observations.push({
    class: 'surface-check',
    status: ledger?.verificationAttempted === true ? 'satisfied' : 'missing',
    detail: ledger?.verificationAttempted === true
      ? 'verification attempted on this ledger'
      : 'no verification receipt recorded yet',
  });

  if (!ledgerModule || typeof ledgerModule.recordLedgerEvent !== 'function') return;
  for (const observation of observations) {
    try {
      await ledgerModule.recordLedgerEvent(
        {
          type: 'receipt',
          receipt: {
            ts: Date.now(),
            kind: 'playbook-finding',
            success: true,
            class: observation.class,
            status: observation.status,
            detail: observation.detail,
            file: observation.file || null,
          },
        },
        {
          projectRoot,
          payload,
          harness: process.env.UKIT_HARNESS || 'claude',
          routeState: state,
          deadlineMs: Math.min(800, Math.max(200, HOOK_DEADLINE_MS - 400)),
        },
      );
    } catch {
      // Advisory finding — a failed write must never affect the command path.
    }
  }
}

await observeSmallFeatureDoneCriteria({
  projectRoot: process.env.PROJECT_ROOT || process.cwd(),
  payload,
  state,
});

// --- BL-014 (TASK-C85-014): verification-map recipe findings ---------------
// The guard consults the same verification-map the stop gate consumes: the
// artifact class of the current change resolves a recipe whose
// evidenceRequired[] classes become `recipe-evidence` playbook-finding
// receipts (latest status banked per class). Unclassifiable diffs and
// missing/malformed maps yield NO recipe → existing behavior unchanged.
// Findings stay advisory — the guard never hard-blocks.
const UKIT_INDEX_DIR = path.join(runtimeDir || '.', '..', 'index');
let verificationMapModulePromise = null;
function loadVerificationMapModule() {
  if (!verificationMapModulePromise) {
    verificationMapModulePromise = (async () => {
      const modulePath = path.join(UKIT_INDEX_DIR, 'verification-map.mjs');
      try {
        await fs.access(modulePath);
        return await import(pathToFileURL(modulePath).href);
      } catch {
        return null;
      }
    })();
  }
  return verificationMapModulePromise;
}

async function observeVerificationRecipe({ projectRoot, payload, state }) {
  const route = state?.routeSummary;
  const playbookId = route?.playbookId || null;
  if (!playbookId) return; // no playbook route → no recipe consult at all
  const mapModule = await loadVerificationMapModule();
  if (!mapModule) return;

  const gitLines = await readGitChangedPaths(projectRoot);
  if (gitLines === null) return; // no git answer → no classification, no recipe
  const changedPaths = gitLines.map((line) => line.replace(/^(..)\s+/, ''));
  const artifactClass = mapModule.classifyArtifactClass(changedPaths);
  if (!artifactClass) return; // unknown class → pre-map behavior (case 5)

  const map = await mapModule.loadVerificationMap({ projectRoot });
  if (!map) return; // absent/malformed map → fail closed, no recipe
  const recipe = await mapModule.recipeForArtifact({ playbookId, artifactClass, map });
  if (!recipe || !Array.isArray(recipe.evidenceRequired) || recipe.evidenceRequired.length === 0) {
    return; // recipe resolved but demands nothing (e.g. docs)
  }

  const ledgerModule = await loadLedgerModule();
  const ledger = await readSessionLedger(projectRoot, payload, ledgerModule);
  if (!ledgerModule || typeof ledgerModule.recordLedgerEvent !== 'function') return;

  for (const requiredClass of recipe.evidenceRequired) {
    const satisfied = mapModule.receiptEvidenceSatisfied(requiredClass, ledger || {});
    try {
      await ledgerModule.recordLedgerEvent(
        {
          type: 'receipt',
          receipt: {
            ts: Date.now(),
            kind: 'playbook-finding',
            success: true,
            class: requiredClass,
            status: satisfied ? 'satisfied' : 'missing',
            detail: satisfied
              ? `recipe ${artifactClass}: receipt class ${requiredClass} satisfied`
              : `recipe ${artifactClass}: receipt class ${requiredClass} not yet evidenced — check: ${recipe.check || 'run the recipe check'}${recipe.fallback ? `; fallback: ${recipe.fallback}` : ''}`,
          },
        },
        {
          projectRoot,
          payload,
          harness: process.env.UKIT_HARNESS || 'claude',
          routeState: state,
          deadlineMs: Math.min(800, Math.max(200, HOOK_DEADLINE_MS - 400)),
        },
      );
    } catch {
      // Advisory finding — a failed write must never affect the command path.
    }
  }
}

await observeVerificationRecipe({
  projectRoot: process.env.PROJECT_ROOT || process.cwd(),
  payload,
  state,
});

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

const progress = await readJson(progressPath, {});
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
  const mutation = async () => {
    const current = await readJson(progressPath, {});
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
    await writeJsonAtomic(progressPath, {
      fingerprint: state?.fingerprint || null,
      updatedAt: now,
      attemptedCommands: [...mergedAttempts],
      recentAttempts,
    });
  };
  const lockModule = await loadLockModule();
  if (lockModule && typeof lockModule.withAsyncLock === 'function') {
    // TASK-028: the acquisition budget derives from the remaining hook deadline minus
    // a cleanup reserve, capped at a short slice — a contended lock can never hold
    // this hook near its own 3s deadline. On busy/abort the persist is SKIPPED, not
    // written unlocked: the progress file is advisory and the next uncontended run
    // re-records the attempt.
    const deadlineMs = lockModule.lockBudgetMs({
      hookDeadlineMs: HOOK_DEADLINE_MS,
      startedAt: LOCK_STARTED_AT,
    });
    const outcome = await lockModule.withAsyncLock(progressPath, { deadlineMs }, mutation);
    if (!outcome.ok) return;
    return;
  }
  // Degraded install (runtime module missing): advisory progress file — keep the
  // pre-utility unlocked persist so the advisory lane stays lively.
  await mutation();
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
  // SPEC §8: the degrade is emitted on stdout too — stderr alone may never reach
  // the user, and a wedged gate must not look identical to a clean pass.
  try {
    process.stdout.write(JSON.stringify({
      systemMessage: `UKit verification-guard: unexpected error (${err?.message ?? err}); command allowed without verification tracking.`,
    }) + '\n');
  } catch {}
  try {
    process.stderr.write(`verification-guard: unexpected error (${err?.message ?? err})\n`);
  } catch {}
  process.exit(0);
});
NODE

# Advisory hook: the deadline may SIGKILL node past a wedged fs op — the hook
# contract is still always-exit-0 regardless of the child status.
exit 0
