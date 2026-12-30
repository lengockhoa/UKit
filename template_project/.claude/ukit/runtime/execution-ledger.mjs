#!/usr/bin/env node
import { ordersPublication, publicationScope, analyzeTaskIntent, applyTaskSemantics } from '../index/publication-intent.mjs';
import { planRequiredEvidence } from '../index/execution-contracts.mjs';

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { primaryCheckout, readBoundWorktree } from './safe-patch-core.mjs';
import { withAsyncLock, LOCK_MAX_SLICE_MS } from './async-lock.mjs';
import { cronOperationReceipt, bashOperationReceipt, releaseOperationReceipt, preservesNativeOperationExit } from './cron-operation-adapter.mjs';
import * as playbookExecution from './playbook-execution.mjs';
import { executedTests } from './mission/test-selection.mjs';
import { failureLineTest } from './failure-lines.mjs';
import { operationCompletionPolicy, foldOperationEvidence, compactOperation, conditionalAbsenceGoal, contractOperationGoals, operationAttempted } from './operation-evidence.mjs';
// Optional sibling: a missing/broken sol-review.mjs (partial install, staged sandbox) must never make the
// completion evaluator fail to load — the Sol gate is simply inactive then (activation needs that module anyway).
let solObligations = () => null;
let markSolTaskComplete = () => false;
try { ({ solObligations, markSolTaskComplete = () => false } = await import('./sol-review.mjs')); } catch { /* sol-review unavailable */ }

// Hook-context self-deadline (2.4.1 orphan-leak class): armed ONLY on direct
// CLI invocation (see isDirectRun below) — never at import time. An import-time
// process.exit timer races the importer's own §8-announcing deadline and exits
// the host hook silently (BUG-C23-04 class regression).

const LEDGER_VERSION = 1;
const RESUME_INTENT_VERSION = 1;
// Cross-session reuse bound only. A same-session compaction restore (`compact: true` read)
// ignores age: multi-hour runs compact long after the intent's PreCompact write.
const RESUME_INTENT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RECEIPTS = 24;
// TASK-005 (FR-005): bounded OutcomeRecord dedupe slot — a resumable-run
// pointer (interrupted run) emits `outcome.observed` once per task; replays
// and resume folds are seen via this list, never re-emitted.
const MAX_LEDGER_OUTCOMES = 16;
const MAX_SOURCE_FILES = 16;
const MAX_CONTINUATIONS = 6;
// A malformed stdin payload crashes `--evaluate-stop` before a route/session can be read, so
// the only identity available is the project root. Count consecutive crashes there and, once
// this bounded budget is exhausted, release LOUD (naming the crash + `ukit install`) instead of
// blocking forever on a corrupt hook input. A successful evaluate resets the count. Mirrors
// MAX_CONTINUATIONS style — a hard-coded module const, deliberately not a config knob.
const MAX_GATE_CRASHES = 3;
// Two adjacent identical failed verifications (no edit attempt between them) are a loop;
// vibecode routes — which bypass the cap and every reentrant valve — additionally get a
// cumulative escape after the same verification failed this many times across edits.
const VERIFICATION_LOOP_STREAK = 2;
const VIBECODE_VERIFICATION_FAILURE_LIMIT = 4;
const MAX_TRACKED_VERIFICATIONS = 8;
// TASK-026 vibecode liveness circuit breaker (H18): vibecode bypasses MAX_CONTINUATIONS,
// so an evidence-free Stop loop had NO absolute escape — the verification-loop blocker only
// fires when a check actually fails. This ceiling bounds consecutive PROGRESS-FREE
// continuations; past it, vibecode releases exactly like the ordinary cap (one final
// notice, then a loud capped stop naming the missing evidence). It never fabricates
// completion. Genuinely new verifiable progress (see progressDigest) resets the counter,
// so a run that keeps producing real evidence stays autonomous indefinitely.
const VIBECODE_NO_PROGRESS_CAP = 20;
// hook-chain-runner.mjs gives every hook script a 4s child budget, and omp blocks Edit|Write
// when a chain script is killed. Waiting longer than that for a contended lock got the
// recording hook killed mid-chain (receipt lost, edit blocked). Locking is FAIL-CLOSED
// (TASK-027): the acquisition budget is the short 1.2s slice from async-lock (callers may
// derive a tighter deadline budget); when it expires the callback is NEVER run unlocked —
// the event is journaled beside the ledger and reconciled by the next acquired lock.
function withLedgerLock(target, { signal, deadlineMs } = {}, fn) {
  return withAsyncLock(target, { signal, deadlineMs: deadlineMs ?? LOCK_MAX_SLICE_MS }, fn);
}
const IMPLEMENT_MODES = new Set([
  'tiny-fix',
  'local-fix',
  'local-build',
  'shared-edit',
  'find-cause',
  'map-impact',
]);

function safeSegment(value) {
  return String(value || 'default')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96) || 'default';
}

function firstDefined(values) {
  return values.find((value) => value !== undefined && value !== null);
}

function explicitSessionId(value = {}) {
  const candidate = firstDefined([
    value.session_id,
    value.sessionId,
  ]);
  const normalized = candidate === undefined || candidate === null ? '' : String(candidate).trim();
  return normalized || null;
}

function sessionIdentity(payload = {}) {
  const sessionId = explicitSessionId(payload);
  if (sessionId) return safeSegment(sessionId);

  const transcriptPath = firstDefined([
    payload.transcript_path,
    payload.transcriptPath,
  ]);
  if (transcriptPath) {
    return `transcript-${crypto.createHash('sha256').update(String(transcriptPath)).digest('hex').slice(0, 20)}`;
  }
  return 'default';
}

// TASK-C85-016 (BL-016): bounded identity string for the per-pair receipt
// fields (implementer/reviewer/reviewVerdict). Model/role ids are short
// strings; anything else collapses to null so OutcomeRecord fields stay
// nullable-clean.
function pairIdentity(value) {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, 96)
    : null;
}

function ledgerPath(projectRoot, payload = {}) {
  return path.join(
    projectRoot,
    '.ukit',
    'storage',
    'cache',
    'exec-ledger',
    `${sessionIdentity(payload)}.json`,
  );
}

function crashCounterPath(projectRoot) {
  return path.join(
    projectRoot,
    '.ukit',
    'storage',
    'cache',
    'exec-ledger',
    'gate-crash-counter.json',
  );
}

// --- exec-ledger dir bound (BUG-C21-11, FR-006) -------------------------------
// One ledger file per session identity plus journals/quarantines used to
// accumulate forever (no GC, no sweep). The sweep is SAMPLED off the mutation
// path (~1/16 locked writes, UKIT_LEDGER_SWEEP_PROBABILITY to force/disable)
// and BOUNDED — <= maxEntries stats and <= maxRemovals unlinks per sweep, so a
// pre-existing oversized dir is amortized down instead of stalling a hook.
// Count-cap removals only touch files older than LEDGER_COUNT_CAP_MIN_AGE_MS so
// a live session's ledger/journal is never evicted by recency ordering.
const LEDGER_SWEEP_PROBABILITY_DEFAULT = 1 / 16;
const LEDGER_SWEEP_MAX_ENTRIES = 128;
const LEDGER_SWEEP_MAX_REMOVALS = 64;
const LEDGER_MAX_FILES = 200;
const LEDGER_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const LEDGER_COUNT_CAP_MIN_AGE_MS = 24 * 60 * 60 * 1000;

function ledgerSweepProbabilityFromEnv() {
  const raw = Number(process.env.UKIT_LEDGER_SWEEP_PROBABILITY);
  if (!Number.isFinite(raw)) return LEDGER_SWEEP_PROBABILITY_DEFAULT;
  return Math.min(1, Math.max(0, raw));
}

// sweepExecLedgerDir(dir, {now, maxAgeMs, maxFiles, maxEntries, maxRemovals}) ->
//   { scanned, removed }
//
// Removes ledger/journal/quarantine files older than maxAgeMs; while the dir
// exceeds maxFiles, removes the oldest scanned entries that are ALSO older than
// LEDGER_COUNT_CAP_MIN_AGE_MS — fresh files for live sessions are never evicted.
export async function sweepExecLedgerDir(dir, {
  now = Date.now,
  maxAgeMs = LEDGER_MAX_AGE_MS,
  maxFiles = LEDGER_MAX_FILES,
  maxEntries = LEDGER_SWEEP_MAX_ENTRIES,
  maxRemovals = LEDGER_SWEEP_MAX_REMOVALS,
  random = Math.random,
} = {}) {
  let dirents;
  try {
    dirents = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return { scanned: 0, removed: 0 };
  }
  const cutoff = now() - maxAgeMs;
  const countCapCutoff = now() - LEDGER_COUNT_CAP_MIN_AGE_MS;
  // BUG-C22-12: eligible count comes from the dirents (one bounded readdir, no
  // per-name stat) so the count cap is enforceable even though
  // maxFiles > maxEntries — capping `scanned` first made `entries.length` an
  // under-count and `overflow` was always 0.
  const eligibleNames = [];
  for (const dirent of dirents) {
    if (dirent.isFile()) eligibleNames.push(dirent.name);
  }
  const entries = [];
  // FR-002 (BUG-2): scan a circular window of at most maxEntries names from a
  // random start so files past the first maxEntries are eventually pruned.
  const total = eligibleNames.length;
  const rawStart = total > maxEntries ? Math.floor(random() * total) : 0;
  const start = Number.isFinite(rawStart) ? Math.min(total - 1, Math.max(0, rawStart)) : 0;
  const limit = Math.min(maxEntries, total);
  let scanned = 0;
  for (let i = 0; i < limit; i += 1) {
    const name = eligibleNames[(start + i) % total];
    scanned += 1;
    try {
      const stats = await fs.stat(path.join(dir, name));
      if (stats.isFile()) entries.push({ name, mtimeMs: stats.mtimeMs });
    } catch { /* raced away — fine */ }
  }
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
  // Overflow counts eligible FILES only — foreign entries (`.lock` dirs, other
  // state files sharing the dir) inflate the dir listing and would evict real
  // ledgers while the dir is actually under the cap.
  const overflow = Math.max(0, eligibleNames.length - maxFiles);
  let removed = 0;
  for (const entry of entries) {
    if (removed >= maxRemovals) break;
    const stale = entry.mtimeMs < cutoff;
    const evictable = entry.mtimeMs < countCapCutoff;
    // Journals/quarantines are the ONLY copy of a fail-closed event until
    // drained, and the crash counter is stuck-loop state — evicting them by
    // recency silently loses receipts the protocol promises to keep. They
    // still age out via the 30d stale cutoff, never via the count cap.
    const receiptProtected = entry.name.endsWith('.journal')
      || entry.name.endsWith('.quarantine')
      || entry.name === 'gate-crash-counter.json';
    if (stale || (removed < overflow && evictable && !receiptProtected)) {
      try {
        await fs.rm(path.join(dir, entry.name), { force: true });
        removed += 1;
      } catch { /* raced away — fine */ }
    }
  }
  return { scanned, removed };
}

// Sampled gate — by default only ~1 in 16 ledger mutations pays for a bounded
// sweep at all. Advisory: a sweep failure must never lose a ledger event.
// BUG-C23-10: a bare `catch {}` around the sweep swallowed every failure — a
// persistent EACCES/ENOSPC meant silent non-convergence of the exec-ledger dir
// bound. Announce the first failure and then every 25th, C22 rate-limit
// posture. writeSync(1) because a same-tick exit can drop a buffered write.
let sweepFailureCount = 0;
// TASK-004 (C40, SPEC §FR-004): in-proc chain steps must never write fd 1 —
// their messages have to travel back through the step's returned stdout so the
// runner routes them into the right channel. record-execution.mjs sets this
// emitter for the duration of its call and resets it in `finally`; when unset,
// the legacy writeSync(1) posture is unchanged for .sh/CLI callers.
let ledgerMessageEmitter = null;
export function setLedgerMessageEmitter(fn) {
  ledgerMessageEmitter = typeof fn === 'function' ? fn : null;
}
export function noteSweepFailure(error) {
  sweepFailureCount += 1;
  if (sweepFailureCount !== 1 && sweepFailureCount % 25 !== 0) return null;
  const message =
    `UKit execution-ledger: dir sweep failed (${sweepFailureCount} failure(s) so far) — `
    + `the committed event is safe but the backlog bound may lag. Cause: ${error?.message || error}`;
  const line = `${JSON.stringify({ systemMessage: message })}\n`;
  if (ledgerMessageEmitter) {
    try {
      ledgerMessageEmitter(line);
    } catch { /* an emitter failure never loses the ledger event */ }
    return message;
  }
  try {
    fsSync.writeSync(1, line);
  } catch { /* stdout already gone */ }
  return message;
}

export async function maybeSweepExecLedgerDir(dir, {
  probability,
  random = Math.random,
  ...options
} = {}) {
  const p = Number.isFinite(probability)
    ? Math.min(1, Math.max(0, probability))
    : ledgerSweepProbabilityFromEnv();
  if (random() >= p) return { sampled: false, scanned: 0, removed: 0 };
  return { sampled: true, ...(await sweepExecLedgerDir(dir, { ...options, random })) };
}

function resumeIntentPath(projectRoot, sessionId) {
  return path.join(
    projectRoot,
    '.ukit',
    'storage',
    'cache',
    'resume-intents',
    `${safeSegment(sessionId)}.json`,
  );
}

async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

// Parallel writers in one process (subagent Stop hooks, concurrent receipts) used to share
// a single `pid`-suffixed temp path: one rename removed the file under the other and the
// writer crashed with ENOENT mid-hook. Make every write's temp path unique.
let atomicWriteCounter = 0;
async function writeTextAtomic(filePath, text) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  atomicWriteCounter += 1;
  const tempPath = `${filePath}.${process.pid}-${atomicWriteCounter}-${Math.random().toString(16).slice(2)}.tmp`;
  await fs.writeFile(tempPath, text, 'utf8');
  await fs.rename(tempPath, filePath);
}

async function writeJsonAtomic(filePath, value) {
  await writeTextAtomic(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

export async function readRouteState(projectRoot, payload = {}) {
  const state = await readJson(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'), null);
  const sessionId = explicitSessionId(payload);
  const stateSessionId = explicitSessionId(state || {});
  if (!state || !sessionId) {
    // The shared file is single-slot: with no shared file there is still a per-session record.
    return sessionId ? readSessionRouteState(projectRoot, sessionId) : state;
  }
  if (stateSessionId === sessionId) {
    const sidecar = await readSessionRouteState(projectRoot, sessionId);
    // A pending marker means a publication was in flight and never committed, whether or not the shared
    // document carries a revision. A legacy shared document (no revision) otherwise has no metadata to check.
    if (sidecar?.routePublicationIncomplete) return { sessionId, routePublicationIncomplete: true };
    if (state.routePersistenceRevision && (!sidecar || sidecar.routePersistenceRevision !== state.routePersistenceRevision)) {
      return { sessionId, routePublicationIncomplete: true };
    }
    return state;
  }
  // Shared file missing an owner or owned by another session (a concurrent session routed
  // after this one): recover this session's own record instead of declaring the route lost.
  return readSessionRouteState(projectRoot, sessionId);
}

// Field #14 recovery: the session sidecar is missing, but the shared single-slot route file may still
// hold THIS session's task (unstamped by an older router, or re-stamped by a concurrent session that
// routed afterwards). The session ledger records the taskInstanceId it was opened under; a shared
// route carrying that exact id is the same task, so adopt it (in memory only) rather than declaring
// the route lost. Task ids are unique per route, so a different task is never adopted.
export async function recoverRouteStateFromLedger(projectRoot, payload = {}, ledger = {}) {
  try {
    const taskId = ledger?.taskInstanceId;
    const sessionId = explicitSessionId(payload);
    if (!taskId || !sessionId) return null;
    const shared = await readJson(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'), null);
    if (!shared || shared.routePublicationIncomplete || shared.taskInstanceId !== taskId) return null;
    return { ...shared, sessionId };
  } catch { return null; }
}

export function ownerStopActive(state, payload = {}) {
  const control = state?.ownerControl;
  if (!control || control.kind !== 'stop') return false;
  const sessionId = explicitSessionId(payload);
  const owner = explicitSessionId(control) || explicitSessionId(state || {});
  return Boolean(sessionId && owner && sessionId === owner);
}

// The router step may time out on the prompt that lifts a STOP and leave its marker; the mission journal still holds that later order.
async function resumedSince(projectRoot, id, ts) {
  try { return (await import('./mission/plan.mjs')).ownerResumedAfter(projectRoot, id, ts); } catch { return false; }
}

export async function ownerStopGovernsStart(projectRoot, sessionIds = []) {
  const ids = [...new Set((Array.isArray(sessionIds) ? sessionIds : [sessionIds])
    .filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim()))];
  for (const id of ids) {
    const probe = { session_id: id };
    const raw = await readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safeSegment(id)}.json`), null);
    const state = raw && ownerStopActive(raw, probe) ? raw : await readRouteState(projectRoot, probe);
    if (ownerStopActive(state, probe) && !(await resumedSince(projectRoot, id, state.ownerControl.ts))) return true;
  }
  return false;
}

// Per-session route-state sidecar (written by skill-router.sh and route-task.mjs next to the
// shared single-slot file). Owner is re-verified from the embedded sessionId, so a misfiled or
// tampered record can never be adopted by another session.
export async function readSessionRouteState(projectRoot, sessionId) {
  const id = String(sessionId || '').trim();
  if (!id) return null;
  const state = await readJson(
    path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safeSegment(id)}.json`),
    null,
  );
  if (!state || explicitSessionId(state) !== id) return null;
  if (state.routePublicationIncomplete === true) return { sessionId: id, routePublicationIncomplete: true };
  return state;
}

// Returns the bounded single-hop predecessor link (null otherwise) when an owner prompt explicitly resumes the previous checkpoint: it carries resume wording AND names
// something only that checkpoint owns (a background job id recorded in the previous task's ledger, or a
// commit sha that is the current HEAD / appears in the previous owner prompt). Never true for a new task.
//
// `interjection: true` (3.5.23 field fix, ledger-task-ownership-mismatch): an owner message that carries NO new
// order of its own (a question, complaint or note sent mid-task) is not new work, so it links the task that owns
// the live ledger without resume wording. The router decides "no new order"; adoption still goes through
// reconcilePredecessorLedger (stale verdict => nothing adopted; operation proofs never carry). The ledger may
// still be keyed to the previous task's own predecessor when no receipt landed between two interjections.
export async function checkpointPredecessorLink(projectRoot, payload = {}, promptText = '', previous = {}, { interjection = false } = {}) {
  try {
    const text = String(promptText || '');
    const folded = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/gi, 'd').toLowerCase();
    if (!previous?.taskInstanceId) return null;
    if (interjection) {
      const ledger = await readExecutionLedger(projectRoot, payload);
      if (!ledger?.taskInstanceId || !ledger.sessionKey) return null;
      const owner = ledger.taskInstanceId === previous.taskInstanceId
        || (previous.predecessor?.predecessorTaskInstanceId === ledger.taskInstanceId
          && previous.predecessor?.predecessorSessionKey === ledger.sessionKey);
      return owner ? { predecessorTaskInstanceId: ledger.taskInstanceId, predecessorSessionKey: ledger.sessionKey, workspace: projectRoot } : null;
    }
    if (!/\b(?:continue|resume|tiep tuc|lam tiep|checkpoint)\b/.test(folded)) return null;
    const ledger = await readExecutionLedger(projectRoot, payload);
    if (!ledger || ledger.taskInstanceId !== previous.taskInstanceId) return null;
    const link = { predecessorTaskInstanceId: previous.taskInstanceId, predecessorSessionKey: ledger.sessionKey, workspace: projectRoot };
    const ids = new Set((ledger.receipts || []).map((r) => r?.backgroundTaskId).filter(Boolean));
    const escapeRe = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if ([...ids].some((id) => new RegExp(`(?:^|[^A-Za-z0-9_-])${escapeRe(String(id))}(?![A-Za-z0-9_-])`).test(text))) return link;
    const head = gitOutput(['rev-parse', 'HEAD'], projectRoot);
    const prior = String(previous.routingContext?.lastExplicitUserPromptText || '');
    for (const sha of text.match(/\b[0-9a-f]{7,40}\b/g) || []) {
      // A commit reference has hex letters AND digits (never a date/number), exists as a commit here, and is
      // either HEAD or a word-bounded token of the previous owner prompt. Fail closed on any git error.
      if (!/[a-f]/.test(sha) || !/\d/.test(sha)) continue;
      if (!gitOutput(['rev-parse', '--verify', '--quiet', `${sha}^{commit}`], projectRoot)) continue;
      const inPrior = new RegExp(`(?:^|[^0-9a-f])${sha}(?![0-9a-f])`, 'i').test(prior);
      if ((head && head.startsWith(sha)) || inPrior) return link;
    }
    return null;
  } catch { return null; }
}

export async function readExecutionLedger(projectRoot, payload = {}) {
  const target = ledgerPath(projectRoot, payload);
  return mergeContinuationSidecar(await readJson(target, null), target);
}

function promptKeyFromText(promptText) {
  const normalized = String(promptText || '').trim();
  if (!normalized) return null;
  return `prompt-${crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 20)}`;
}

// A conditional-predicate projection (resolveConditionalContract) is ephemeral: it rewrites
// lastExplicitUserPromptText only for obligation evaluation and records the authoritative owner
// prompt here, so every identity (prompt key, continuation/resume ownership) stays bound to it.
function authoritativePromptText(routeState) {
  const ctx = routeState?.routingContext;
  return ctx?.ephemeralProjection ? ctx.ephemeralProjection.authoritativePromptText : ctx?.lastExplicitUserPromptText;
}

function explicitPromptKey(routeState = {}) {
  return promptKeyFromText(authoritativePromptText(routeState));
}

export function hasUnfinishedCompletion(state = {}, ledger = {}, { cwd } = {}) {
  ledger = effectiveRequestLedger(state, ledger, cwd);
  if (state?.routeSummary?.executionContract?.taskKind) {
    const result = evaluateCompletion({ state, ledger, cwd });
    return result.complete !== true && (result.missingEvidence || []).length > 0 && !ledger.blocker;
  }
  if (ledger?.blocker) return false;
  const mode = state?.routeSummary?.executionMode || state?.routeSummary?.approachSelector?.executionMode;
  if (!IMPLEMENT_MODES.has(mode)) return false;
  const required = requiredEvidence(state);
  if (required.length === 0) return false;
  // USER-REPORTED (2026-10-01): default posture is answer/plan/review — a
  // prompt that never ordered a mutation, or an explicit plan-only request,
  // must not mint unfinished write/verification debt even when it was
  // misrouted into a mutating mode (see evaluateCompletion's
  // 'no-mutation-order' valve). A real edit attempt keeps the debt.
  const readOnlyPrompt = state?.routingContext?.mutationOrder === false
    || state?.routingContext?.planOnly === true;
  const effectiveRequired = readOnlyPrompt && ledger?.writeAttempted !== true
    ? required.filter((item) => item !== 'write-evidence' && item !== 'verification-evidence')
    : required;
  const unfinished = effectiveRequired.some((item) => !evidenceSatisfied(item, ledger, state));
  if (unfinished) return true;
  // TASK-009 (BL-011): a bug-fix route is also unfinished while its floor is
  // missing — the generic evidence alone never releases a bug fix.
  if (state?.routeSummary?.playbookId === BUGFIX_PLAYBOOK_ID && state.routeSummary.executionContract?.taskKind !== 'READ_ONLY' && !sourceEditDone(ledger)
    && !ownerNamedProseDocEditOnly(ledger, state)) {
    return bugFixFloorMissing(bugFixFloorStatus(ledger, BUGFIX_PLAYBOOK_ID, cwd)).length > 0;
  }
  return false;
}

function resumeSessionHash(sessionId) {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 32);
}

export async function readResumableExecution(projectRoot, payload = {}) {
  const sessionId = explicitSessionId(payload);
  if (!sessionId) return null;
  const state = await readRouteState(projectRoot, payload);
  const ledger = await readExecutionLedger(projectRoot, payload);
  const promptKey = explicitPromptKey(state || {});
  if (!state || !ledger || !ledger.sessionId || ledger.sessionId !== sessionId
    || ledger.sessionKey !== safeSegment(sessionId) || !ledger.requestKey
    || !ledger.promptKey || !promptKey || ledger.promptKey !== promptKey
    || !hasUnfinishedCompletion(state, ledger, { cwd: projectRoot })) {
    return null;
  }
  return { state, ledger, sessionId };
}

export async function readResumeIntent(projectRoot, payload = {}, { consume = false, now = Date.now(), compact = false } = {}) {
  const sessionId = explicitSessionId(payload);
  if (!sessionId) return null;
  const intent = await readJson(resumeIntentPath(projectRoot, sessionId), null);
  if (!intent || intent.version !== RESUME_INTENT_VERSION) return null;
  if (intent.sessionKey !== safeSegment(sessionId) || intent.sessionHash !== resumeSessionHash(sessionId)) return null;
  if (!intent.promptKey || !intent.requestKey) return null;
  // The file is keyed by session id and re-checked against sessionHash above, so a compact
  // read is same-session by construction: age is irrelevant there.
  if (!compact && (!Number.isFinite(intent.expiresAt) || intent.expiresAt <= now)) return null;
  if (intent.cwd && intent.cwd !== projectRoot) return null;

  const state = await readRouteState(projectRoot, payload);
  const ledger = await readExecutionLedger(projectRoot, payload);
  const promptKey = explicitPromptKey(state || {});
  // Identity is session + promptKey, NOT requestKey. The router re-keys requestKey on
  // every tool call (commandText/targetFile are part of the key), so requiring requestKey
  // equality invalidated the intent after the FIRST tool call between the gate block and
  // the compaction — the post-compact session then had no continuation instruction and
  // sat idle silently. hasUnfinishedCompletion still re-validates against the CURRENT
  // ledger evidence, so a request that finished meanwhile consumes nothing and never
  // resumes; a genuinely different prompt produces a different promptKey and stays dead.
  if (!state || !ledger || ledger.sessionId !== sessionId
    || ledger.sessionKey !== safeSegment(sessionId)
    || ((state.taskInstanceId || intent.taskInstanceId)
      && (!state.taskInstanceId || state.taskInstanceId !== intent.taskInstanceId || ledger.taskInstanceId !== intent.taskInstanceId))
    || promptKey !== intent.promptKey
    || ledger.promptKey !== intent.promptKey
    || !hasUnfinishedCompletion(state, ledger, { cwd: projectRoot })) {
    return null;
  }
  if (consume) {
    await fs.rm(resumeIntentPath(projectRoot, sessionId), { force: true });
  }
  return intent;
}

// Durable mission snapshot persisted at PreCompact so the post-compaction session can
// re-orient without the host summary: goal, contract, evidence, next step, git state.
function resumeIntentSnapshot(state, ledger, cwd) {
  const routing = state?.routingContext || {};
  const goal = String(routing.lastExplicitUserPromptText ?? routing.promptText ?? '').slice(0, 4000);
  const contract = state?.routeSummary?.executionContract?.taskKind
    || state?.routeSummary?.taskKind || state?.routeSummary?.executionMode || null;
  let unmet = [];
  let reason = '';
  try {
    if (state?.routeSummary?.executionContract?.taskKind) {
      const verdict = evaluateCompletion({ state, ledger, cwd });
      unmet = verdict.missingEvidence || [];
      reason = String(verdict.reason || '').slice(0, 400);
    } else {
      unmet = requiredEvidence(state).filter((item) => !evidenceSatisfied(item, ledger, state));
    }
  } catch { /* snapshot is best-effort; the identity fields above stay authoritative */ }
  const observed = [ledger?.sourceSucceeded && 'source-read', ledger?.writeSucceeded && 'write-receipt',
    ledger?.verificationSucceeded && 'verification-receipt'].filter(Boolean);
  const dirty = gitOutputRaw(['status', '--porcelain'], cwd);
  return {
    goal,
    contract,
    observedEvidence: observed,
    unmetEvidence: unmet.slice(0, 12),
    nextStep: unmet.length
      ? `Produce the missing evidence (${unmet.slice(0, 6).join(', ')}) for the goal above${reason ? ` — ${reason}` : ''}`
      : 'Re-check completion evidence against the goal, then finish or continue the next missing milestone',
    git: { head: gitOutputRaw(['rev-parse', 'HEAD'], cwd), dirtyFiles: dirty ? dirty.split('\n').length : 0 },
  };
}

export async function writeResumeIntent(projectRoot, payload = {}, { now = Date.now() } = {}) {
  const sessionId = explicitSessionId(payload);
  if (!sessionId) return null;
  const state = await readRouteState(projectRoot, payload);
  const ledger = await readExecutionLedger(projectRoot, payload);
  const promptKey = explicitPromptKey(state || {});
  if (!state || !ledger || ledger.sessionId !== sessionId || !promptKey
    || ledger.promptKey !== promptKey || !ledger.requestKey || !hasUnfinishedCompletion(state, ledger, { cwd: projectRoot })) {
    return null;
  }
  const intent = {
    version: RESUME_INTENT_VERSION,
    sessionKey: safeSegment(sessionId),
    sessionHash: resumeSessionHash(sessionId),
    promptKey,
    taskInstanceId: state.taskInstanceId || null,
    requestKey: ledger.requestKey,
    routeFingerprint: state.fingerprint || null,
    cwd: projectRoot,
    ...resumeIntentSnapshot(state, ledger, projectRoot),
    createdAt: now,
    expiresAt: now + RESUME_INTENT_TTL_MS,
  };
  await writeJsonAtomic(resumeIntentPath(projectRoot, sessionId), intent);
  return intent;
}

// ─── Gate-continuation provenance ───────────────────────────────────────────
// A blocking Stop gate has its reason re-injected by the harness as the next prompt. That is the gate's own voice,
// not a user order; the router treats this envelope shape as an inert echo (route-task.mjs).
const GATE_CONTINUATION_PREFIX = /^UKit completion gate:/;
// The exact diagnostics tail evaluateCompletion appends to every gate reason. The
// observed=/unmet=/cover= fields are optional in the shape so gate text emitted by an
// older runtime (bare accepted-count/rejected tail) still binds.
const GATE_CONTINUATION_DIAGNOSTICS = /\s\[task=\S+ contract=\S+ accepted-count=\d+ rejected=[^\]\s]*(?:\sobserved=[^\]\s]*)?(?:\sunmet=[^\]\s]*)?(?:\scover=\d+\/\d+)?\]\s*$/;
const GATE_CONTINUATION_MAX_CHARS = 2000;

export function isCompletionGateContinuationText(text) {
  const value = String(text ?? '').trim();
  if (!value || value.length > GATE_CONTINUATION_MAX_CHARS) return false;
  return GATE_CONTINUATION_PREFIX.test(value) && GATE_CONTINUATION_DIAGNOSTICS.test(value);
}

function explicitError(payload = {}) {
  return [
    payload.isError,
    payload.is_error,
    payload.interrupted,
    payload.tool_output?.interrupted,
    payload.tool_result?.interrupted,
    payload.tool_response?.interrupted,
    payload.tool_output?.isError,
    payload.tool_output?.is_error,
    payload.tool_result?.isError,
    payload.tool_result?.is_error,
    payload.tool_response?.isError,
    payload.tool_response?.is_error,
    // omp tool details carry their own error flag (eval cells, bash timeouts).
    payload.details?.isError,
    payload.tool_output?.details?.isError,
    payload.tool_result?.details?.isError,
  ].some((value) => value === true);
}

// omp tool results do not all spell the exit code the same way: bash details
// carry `exitCode` (non-zero only), other producers serialize `exit_code`, and
// eval results report per-cell codes under `details.cells[].exitCode`. A missed
// shape used to journal a failed verification as exitCode null → success, so
// evidence never satisfied and the Stop gate bounced to the cap.
function detailsExitCode(details) {
  if (!details || typeof details !== 'object') return null;
  for (const value of [details.exitCode, details.exit_code]) {
    // Number(null) === 0 — a JSON `"exitCode": null` must fall through to the
    // next probe (exit_code, then cells[]), never journal as a successful exit.
    if (value === undefined || value === null) continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  const cells = Array.isArray(details.cells) ? details.cells : [];
  let lastCode = null;
  for (const cell of cells) {
    const number = Number(cell?.exitCode ?? cell?.exit_code);
    if (!Number.isFinite(number)) continue;
    if (number !== 0) return number;
    lastCode = number;
  }
  return lastCode;
}

const EXIT_FIELDS = ['exitCode', 'exit_code'];
const RESULT_CONTAINERS = ['tool_response', 'tool_output', 'tool_result'];

// F-4: true when the payload carries a native result that cannot be trusted as an exit proof.
// Absent exit codes are NOT malformed (Claude Code success responses omit them).
function malformedNativeExitPayload(payload = {}) {
  const invalidExit = (value) => value === null || !Number.isFinite(Number(value)) || typeof value === 'boolean' || (typeof value === 'string' && value.trim() === '');
  const objects = [payload];
  for (const key of RESULT_CONTAINERS) {
    if (!Object.hasOwn(payload, key)) continue;
    const container = payload[key];
    if (container === null || Array.isArray(container) || !['object', 'string'].includes(typeof container)) return true;
    if (typeof container === 'string') {
      // bare-string results are legitimate only for omp/tool_output text; tool_response must be structured
      if (key === 'tool_response') return true;
      continue;
    }
    objects.push(container);
  }
  return objects.some((obj) => EXIT_FIELDS.some((field) => Object.hasOwn(obj, field) && invalidExit(obj[field])));
}

// Structured host evidence of a timeout: Claude Code's Bash tool reports a killed-on-timeout call as a
// PostToolUseFailure whose host-generated `error` reads "[Exit code N\n]Command timed out after Ns". The
// text is the host's own error field (never the command), anchored so command output cannot spoof it.
// Exit 137/143 alone stay unclassified (137 is also OOM-kill).
const HOST_TIMEOUT_ERROR_RE = /^(?:Exit code \d+\s*\n)?Command timed out after \d+(?:\.\d+)?m?s\b/;
function hostTimedOut(payload = {}) {
  return payload.hook_event_name === 'PostToolUseFailure' && typeof payload.error === 'string'
    && HOST_TIMEOUT_ERROR_RE.test(payload.error.trim());
}

function extractExitCode(payload = {}) {
  const candidates = [
    payload.tool_output?.exitCode,
    payload.tool_output?.exit_code,
    payload.tool_result?.details?.exitCode,
    payload.tool_result?.details?.exit_code,
    payload.tool_result?.exitCode,
    payload.tool_result?.exit_code,
    payload.tool_response?.exitCode,
    payload.tool_response?.exit_code,
    payload.exitCode,
    payload.exit_code,
    // omp details shapes: the bridge mirrors event.details under BOTH
    // tool_output.details and tool_result.details, and eval results nest the
    // real code under details.cells[].
    detailsExitCode(payload.tool_output?.details),
    detailsExitCode(payload.tool_result?.details),
    detailsExitCode(payload.details),
    detailsExitCode(payload.tool_response?.details),
    detailsExitCode(payload.tool_output),
    detailsExitCode(payload.tool_result),
  ];
  for (const value of candidates) {
    // Number(null) === 0 — a JSON `"exitCode": null` (or a details probe that
    // found nothing) must read as "no code", never as a successful exit.
    if (value === undefined || value === null) continue;
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

const SHELL_BODY_CONSUMERS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'source', '.', 'eval', 'xargs', 'sudo', 'exec', 'nohup', 'time', 'command', ['e', 'nv'].join('')]);

function withoutInertHeredocBodies(command) {
  const text = String(command || '');
  if (!text.includes('<<')) return text;
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    out.push(line);
    const heredocs = [];
    const insideQuote = quoteCursor(line);
    for (const m of line.matchAll(/<<(-?)[ \t]*(?:(['"])([^'"\n]+)\2|([A-Za-z_][A-Za-z0-9_]*))/g)) {
      if (line[m.index - 1] === '<' || line[m.index + 2] === '<' || insideQuote(m.index)) continue;
      heredocs.push({ strip: m[1] === '-', delimiter: m[3] ?? m[4], quoted: Boolean(m[2]), index: m.index });
    }
    if (!heredocs.length) continue;
    const words = line.slice(0, heredocs[0].index).split(/\|\||&&|[|;&(]/).pop().trim().split(/\s+/)
      .filter((w) => w && !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
    const shellConsumer = SHELL_BODY_CONSUMERS.has((words[0] || '').replace(/^.*\//, ''));
    for (const heredoc of heredocs) {
      const body = [];
      let closed = false;
      while (i + 1 < lines.length) {
        i += 1;
        const candidate = heredoc.strip ? lines[i].replace(/^\t+/, '') : lines[i];
        if (candidate === heredoc.delimiter) { closed = true; break; }
        body.push(lines[i]);
      }
      if (shellConsumer) {
        for (const l of body) out.push(l); // a spread of many lines can overflow the stack
      } else if (!heredoc.quoted) {
        for (const sub of substitutionsIn(body.join('\n'))) out.push(sub);
      }
      if (closed) out.push(heredoc.delimiter);
    }
  }
  return out.join('\n');
}

// Recognize runner presence separately from exit proof. A trailing echo of `$?`
// can report a status in text but cannot make the wrapper's exit authoritative.
// Blank out quoted literals so `echo '(jest passed)'` / `git commit -m "run yarn test"` do not
// look like a runner invocation. A `bash|sh|zsh -c '<script>'` wrapper really executes its
// quoted script, so that script is tested on its own (bounded recursion).
function maskQuotedLiterals(text) {
  let out = '';
  let quote = null;
  let escaped = false;
  for (const char of text) {
    if (escaped) { escaped = false; if (!quote) out += char; continue; }
    if (char === '\\' && quote !== "'") { escaped = true; if (!quote) out += char; continue; }
    if (quote) { if (char === quote) { quote = null; out += char; } continue; }
    if (char === "'" || char === '"') { quote = char; out += char; continue; }
    out += char;
  }
  return out;
}

// "Is `index` inside a quote?" for indexes asked in rising order: the line is read once, not once per question.
function quoteCursor(text) {
  let quote = null;
  let escaped = false;
  let i = 0;
  return (index) => {
    for (; i < index; i += 1) {
      const char = text[i];
      if (escaped) { escaped = false; continue; }
      if (char === '\\' && quote !== "'") { escaped = true; continue; }
      if (quote) { if (char === quote) quote = null; continue; }
      if (char === "'" || char === '"') quote = char;
    }
    return quote !== null;
  };
}

const SHELL_C_WRAPPER = /(?:^|[\s;&|({])(?:ba|z|da|k)?sh\s+(?:-o\s+\w+\s+|-[a-z]+\s+)*-[a-z]*c\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)")/gi;

// Keep executable substitutions visible even inside double quotes; single-quoted
// examples are inert. Recognition only records UNPROVEN — it never executes shell text.
function executableSubstitutions(command) {
  return substitutionsIn(String(command || '').replace(/'[^']*'/g, ''));
}

// Each `$(…)` up to its first `)` and each backtick pair. A pattern would read to the end again for every unclosed `$(`.
function substitutionsIn(text) {
  const found = [];
  const lastParen = text.lastIndexOf(')');
  const opener = /\$\(|`/g;
  for (let m; (m = opener.exec(text));) {
    const from = m.index + m[0].length;
    const close = m[0] === '`' ? text.indexOf('`', from) : from > lastParen ? -1 : text.indexOf(')', from);
    if (close < 0) continue;
    found.push(text.slice(m.index, close + 1));
    opener.lastIndex = close + 1;
  }
  return found;
}

// Verification evidence comes from the word(s) that EXECUTE (the runner invocation), never from
// arguments, paths, comments, heredoc bodies or quoted strings: `grep -n pytest f`, `ls .bin/vitest`
// and `sed -n 1,5p tests/jest.js` ran no verifier. Each simple command is reduced to its command
// word (env assignments / time / sudo / timeout wrappers skipped) and judged on its own.
const TEST_RUNNER_WORDS = new Set(['vitest', 'jest', 'mocha', 'ava', 'pytest', 'py.test']);
const CHECK_RUNNER_WORDS = new Set(['tsc', 'eslint', 'biome', 'ruff', 'mypy']);
const PY_RUNNER_MODULES = new Set(['pytest', 'py.test', 'mypy', 'ruff']);
const PM_WORDS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const PM_SCRIPT = /^(test(?::[\w:.-]+)?|lint|typecheck|check|build|release:verify)$/;
const UNIT_KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', '(', 'time', 'command', 'exec', 'nohup', 'builtin', 'coproc', 'setsid', 'corepack']);
// Leading options are skipped; an option known to take a value (`yarn --cwd DIR vitest`, `timeout -s KILL 60 yarn test`) also drops that value.
function dropOptions(list, valueFlags) {
  const copy = list.slice();
  while (copy.length && /^-/.test(copy[0])) {
    const flag = copy.shift();
    if (valueFlags.has(flag) && copy.length) copy.shift();
  }
  return copy;
}
const PM_VALUE_FLAGS = new Set(['--cwd', '-C', '--dir', '--prefix', '--filter', '-F', '-w', '--workspace']);
const NPX_VALUE_FLAGS = new Set(['-p', '--package']);
const PM_SUBCOMMAND_VALUE_FLAGS = new Set([...PM_VALUE_FLAGS, ...NPX_VALUE_FLAGS]);

function runnerWordKind(word) {
  const base = String(word || '').replace(/^.*\//, '').replace(/\.(?:c|m)?js$/, '');
  if (TEST_RUNNER_WORDS.has(base.toLowerCase())) return 'test';
  if (CHECK_RUNNER_WORDS.has(base.toLowerCase())) return 'check';
  return null;
}

// `test-unit` is a test script, `test-data-seed` is not: a hyphen suffix counts only when it names a kind of test.
const HYPHEN_TEST_SCRIPT = /^test[-_](?:unit|units|integration|int|e2e|ci|all|smoke|coverage|cov|components?|api|ui|functional|acceptance|node|browser)$/;
function pmScriptKind(script, added = true) {
  if (added && HYPHEN_TEST_SCRIPT.test(script)) return 'test';
  if (!PM_SCRIPT.test(script)) return null;
  const isTest = /^(?:test|release:verify)$/.test(script) || (/^test:/.test(script) && !NON_TEST_SCRIPT_SUFFIX.test(script.slice(5)));
  return isTest ? 'test' : 'check';
}

// The verify verbs of the other toolchains projectDeclaresTestCommand() knows: without them a Go, Rust, JVM, .NET, Ruby or PHP
// project is held to a test run that no command of its own could ever prove. [test verbs, check verbs, options that take a value]
const TOOL_VERBS = {
  cargo: [['test', 'nextest'], ['check', 'clippy', 'build'], ['--color', '--config', '-Z', '-C', '--manifest-path']],
  go: [['test'], ['vet', 'build'], ['-C']],
  deno: [['test'], ['check', 'lint'], ['--config', '-c']],
  dotnet: [['test'], ['build'], []],
  swift: [['test'], ['build'], ['--package-path']],
  mix: [['test'], ['compile'], []],
  rails: [['test'], [], []],
  make: [['test', 'check'], ['lint'], ['-C', '-f', '-I', '-o', '-W']],
  mvn: [['test', 'verify', 'install', 'package'], ['compile'], ['-f', '--file', '-pl', '--projects', '-P', '-s', '--settings']],
  gradle: [['test', 'check', 'build'], ['assemble', 'classes'], ['-p', '--project-dir', '-b', '-c']],
};
TOOL_VERBS.mvnw = TOOL_VERBS.mvn;
TOOL_VERBS.gradlew = TOOL_VERBS.gradle;
// Asking a runner about itself (version, help, what it WOULD run) ends in 0 without checking anything.
// The "--" is factored out: these names are only recognised here; asking a framework for its tests stays in the engine.
const NO_RUN_FLAGS = /^--(?:help|version|collect-only|co|listTests|list-tests|showConfig|print-config|init|dry-run|no-run)$/;
function toolVerbKind(head, rest) {
  const [tests, checks, valued] = TOOL_VERBS[head];
  const words = dropOptions(rest[0]?.startsWith('+') ? rest.slice(1) : rest, new Set(valued));
  // `go test -list|-c|-n|-h` prints names or plans and still ends with `ok <pkg>`.
  if (head === 'go' && rest.some((a) => /^-{1,2}(?:test\.)?(?:list|c|n|h)(?:=|$)/.test(a))) return null;
  // `-run` with `-bench` is how benchmarks are run alone: the package still prints `ok` with no test run.
  if (head === 'go' && ['run', 'bench'].every((flag) => rest.some((a) => new RegExp(`^-{1,2}(?:test\\.)?${flag}(?:=|$)`).test(a)))) return null;
  if (head === 'make' && rest.some((a) => /^(?:-n|-q|--just-print|--question)$/.test(a))) return null;
  // mvn and gradle take several goals in one call: `mvn clean test`.
  const verbs = (/^(?:mvnw?|gradlew?|make)$/.test(head) ? words : words.slice(0, 1)).map((w) => w.replace(/^(?::[\w-]+)*:/, ''));
  if (verbs.some((v) => tests.includes(v))) return words.some((w) => /^-D(?:skipTests|maven\.test\.skip)/.test(w)) ? 'check' : 'test';
  return verbs.some((v) => checks.includes(v)) ? 'check' : null;
}
function asksOnly(runner, args) {
  if (args.some((a) => NO_RUN_FLAGS.test(a))) return true;
  if (/^(?:tsc|jest|vitest|eslint)$/.test(runner) && args.includes('-v')) return true;
  if (/^(?:tsc|jest|vitest|eslint|mocha|ava|pytest|py\.test|ruff|mypy|biome|unittest)$/.test(runner) && args.includes('-h')) return true;
  if (/^(?:pytest|py\.test|mocha|ruff|mypy)$/.test(runner) && args.includes('-V')) return true;
  if (/^py(?:test|\.test)$/.test(runner) && args.some((a) => a === '--fixtures' || a === '--markers')) return true;
  if ((runner === 'jest' && args.includes('--clearCache')) || (runner === 'mocha' && args.includes('--list-files'))) return true;
  return runner === 'vitest' && (args[0] === 'list' || args[0] === 'init');
}

// Runners whose verb decides. `nx affected` stays out: with nothing affected it runs no task and still exits 0.
const SUB_TOOLS = new Set(['playwright', 'cypress', 'ng', 'turbo', 'nx']);
const taskKind = (task) => (/^e2e(?:$|:)/.test(task) ? 'test' : pmScriptKind(task));
function subToolKind(tool, args) {
  if (args.some((a) => NO_RUN_FLAGS.test(a) || /^--(?:list|ui|dry|graph)(?:=|$)/.test(a))) return null;
  if (tool === 'playwright') return args[0] === 'test' ? 'test' : null;
  if (tool === 'cypress') return args[0] === 'run' ? 'test' : null;
  let tasks = args.slice(0, 1);
  if (tool === 'turbo') {
    const words = dropOptions(args, new Set(['--filter', '-F', '--concurrency', '--cwd']));
    tasks = (words[0] === 'run' ? words.slice(1) : words);
    const end = tasks.findIndex((a) => a.startsWith('-'));
    if (end >= 0) tasks = tasks.slice(0, end);
  } else if (tool === 'nx' && args[0] === 'run') {
    tasks = [String(args[1] || '').split(':')[1] || ''];
  } else if (tool === 'nx' && args[0] === 'run-many') {
    tasks = [];
    for (let i = 1; i < args.length; i += 1) {
      const inline = args[i].match(/^(?:-t|--targets?)=(.+)$/);
      if (inline) tasks.push(...inline[1].split(','));
      else if (/^(?:-t|--targets?)$/.test(args[i])) while (args[i + 1] && !args[i + 1].startsWith('-')) tasks.push(...args[i += 1].split(','));
    }
  }
  const kinds = tasks.map(taskKind);
  return kinds.includes('test') ? 'test' : kinds.includes('check') ? 'check' : null;
}
// Programs that only set the environment of the command after them (their options that take a value).
const EXEC_WRAPPERS = {
  'cross-env': new Set(),
  nice: new Set(['-n', '--adjustment']),
  stdbuf: new Set(['-i', '-o', '-e']),
  'xvfb-run': new Set(['-n', '--server-num', '-s', '--server-args', '-e', '--error-file', '-f', '--auth-file', '-p', '--xauth-protocol', '-w', '--wait']),
};

// Returns 'test' | 'check' | null for one simple command (already quote-masked).
// `added = false` leaves out the runners and wrappers that count only with a test count in their output.
function simpleCommandVerifierKind(tokens, added = true) {
  let t = tokens.slice();
  for (;;) {
    while (t.length && (UNIT_KEYWORDS.has(t[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0]) || /^[({]+$/.test(t[0]))) t.shift();
    if (t[0] && /^[({]/.test(t[0]) && !t[0].startsWith('$(')) t[0] = t[0].replace(/^[({]+/, '');
    if (!t[0]) return null;
    const head = t[0].replace(/^.*\//, '');
    if (head === 'env') {
      t.shift();
      while (t.length && (/^-/.test(t[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0]))) {
        const flag = t.shift();
        if (/^(?:-u|--unset|-C|--chdir|-S|--split-string)$/.test(flag) && t.length) t.shift();
      }
      continue;
    }
    if (head === 'timeout' || (added && head === 'gtimeout')) { t = dropOptions(t.slice(1), new Set(['-s', '--signal', '-k', '--kill-after'])); t.shift(); continue; }
    if (added && Object.hasOwn(EXEC_WRAPPERS, head)) { t = dropOptions(t.slice(1), EXEC_WRAPPERS[head]); continue; }
    if (head === 'sudo') { t = dropOptions(t.slice(1), new Set(['-u', '--user', '-g', '--group'])); continue; }
    break;
  }
  const head = t[0].replace(/^.*\//, '').replace(added ? /\.(?:cmd|exe|bat)$/i : /(?!)/, '');
  const rest = t.slice(1);
  const direct = runnerWordKind(head);
  if (direct) return asksOnly(head, rest) ? null : direct;
  if (rest.some((a) => NO_RUN_FLAGS.test(a))) return null;
  if (added && Object.hasOwn(TOOL_VERBS, head)) return toolVerbKind(head, rest);
  if (added && SUB_TOOLS.has(head)) return subToolKind(head, rest);
  if (added && /^(?:rspec|phpunit|pest|ctest)$/.test(head)) return 'test';
  if (added && head === 'bundle' && rest[0] === 'exec') return simpleCommandVerifierKind(rest.slice(1), added);
  if (added && head === 'php' && rest[0] === 'artisan') return rest[1] === 'test' ? 'test' : null;
  if (PM_WORDS.has(head)) {
    let r = dropOptions(rest, PM_VALUE_FLAGS);
    if (r[0] === 'workspace' && r.length > 2) r = dropOptions(r.slice(2), PM_VALUE_FLAGS);
    if (r[0] === 'run' || r[0] === 'run-script' || r[0] === 'exec' || r[0] === 'dlx' || r[0] === 'x') r = dropOptions(r.slice(1), PM_SUBCOMMAND_VALUE_FLAGS);
    if (!r[0]) return null;
    if (head === 'npm' && (added && (r[0] === 't' || r[0] === 'tst'))) return 'test';
    if (added && SUB_TOOLS.has(r[0])) return subToolKind(r[0], r.slice(1));
    if (added && Object.hasOwn(EXEC_WRAPPERS, r[0])) return simpleCommandVerifierKind(r, added);
    const word = runnerWordKind(r[0]);
    if (word) return asksOnly(r[0].replace(/^.*\//, ''), r.slice(1)) ? null : word;
    return pmScriptKind(r[0], added);
  }
  if (head === 'npx' || head === 'bunx' || head === 'pnpx') {
    const r = dropOptions(rest, NPX_VALUE_FLAGS);
    if (added && SUB_TOOLS.has(r[0])) return subToolKind(r[0], r.slice(1));
    if (added && r[0] && Object.hasOwn(EXEC_WRAPPERS, r[0])) return simpleCommandVerifierKind(r, added);
    const word = r[0] ? runnerWordKind(r[0]) : null;
    return word && !asksOnly(r[0].replace(/^.*\//, ''), r.slice(1)) ? word : null;
  }
  if (/^python[\d.]*$/.test(head)) {
    // Only a `-m MOD` among the interpreter's own leading options runs a module: after a script
    // path or `-c CODE`, `-m pytest` is just an argument to that program.
    let mod = null;
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i];
      if (arg === '-m') { mod = rest[i + 1] || null; break; }
      if (arg === '-W' || arg === '-X') { i += 1; continue; }
      if (arg === '-c' || arg === '-' || arg === '--' || !/^-/.test(arg)) break;
    }
    if (!mod) return null;
    if (asksOnly(mod, rest.slice(rest.indexOf(mod) + 1))) return null;
    if (mod === 'pytest' || mod === 'py.test' || (added && mod === 'unittest')) return 'test';
    return PY_RUNNER_MODULES.has(mod) ? 'check' : null;
  }
  if (['uv', 'poetry', 'pipenv', 'pdm', 'hatch', 'rye', 'pipx'].includes(head)) {
    const at = rest.indexOf('run');
    return at >= 0 ? simpleCommandVerifierKind(dropOptions(rest.slice(at + 1), new Set(['--with', '--python', '-p'])), added) : null;
  }
  if (head === 'node') {
    for (let i = 0; i < rest.length; i += 1) {
      const arg = rest[i];
      if (arg === '--test') return 'test';
      if (added && arg === '--run') return pmScriptKind(rest[i + 1] || '');
      if (arg === '--check') return 'check';
      if (/^(?:-e|-p|--eval|--print)$/.test(arg)) return null; // inline code: later words are its argv
      if (/^(?:-r|--require|--import|--loader|--experimental-loader|-C|--conditions)$/.test(arg)) { i += 1; continue; }
      if (/^-/.test(arg)) continue;
      if (/(?:^|\/)test-batches\.mjs$/.test(arg)) {
        const mode = rest.slice(i + 1).find((a) => !/^-/.test(a));
        return !mode || mode === 'run' ? 'test' : null;
      }
      return asksOnly(arg.replace(/^.*\//, '').replace(/\.(?:c|m)?js$/, ''), rest.slice(i + 1)) ? null : runnerWordKind(arg);
    }
  }
  return null;
}

// `mvn -DskipTests package`, `gradle build -x test`: told to leave the tests out, so a count in its output is not its own.
function skipsTests(tokens) {
  const words = tokens.map((t) => t.replace(/^.*\//, ''));
  if (words.some((w) => /^mvnw?(?:\.cmd)?$/i.test(w))) return tokens.some((w) => /^-D(?:skipTests|maven\.test\.skip)(?:=true)?$/.test(w));
  return words.some((w) => /^gradlew?(?:\.bat)?$/i.test(w))
    && tokens.some((w, i) => /^(?:-x|--exclude-task)$/.test(w) && /(?:^|:)(?:test|check)$/.test(tokens[i + 1] || ''));
}

function classifyVerifierCommand(command, depth = 0) {
  // `runs`: some verifier in the command was not told to skip its tests.
  const result = { any: false, test: false, base: false, runs: false };
  const raw = withoutInertHeredocBodies(command).trim();
  if (!raw) return result;
  const merge = (inner) => { if (inner.any) result.any = true; if (inner.test) result.test = true; if (inner.base) result.base = true; if (inner.runs) result.runs = true; };
  if (depth < 2) {
    for (const sub of executableSubstitutions(raw)) {
      merge(classifyVerifierCommand(sub.slice(sub.startsWith('$(') ? 2 : 1, -1), depth + 1));
    }
    const insideQuote = quoteCursor(raw);
    for (const match of raw.matchAll(SHELL_C_WRAPPER)) {
      // A wrapper that is itself inside a quoted literal (`git commit -m "sh -c 'yarn test'"`) ran nothing.
      if (insideQuote(match.index)) continue;
      merge(classifyVerifierCommand(match[1] ?? match[2] ?? '', depth + 1));
    }
  }
  const units = verificationShellUnits(raw) || raw.split(/\|\||&&|[;&|\n]/).map((text) => ({ text: text.trim() }));
  for (const unit of units) {
    if (!unit.text) continue;
    const tokens = maskQuotedLiterals(unit.text).trim().replace(/[)}\s]+$/, '').split(/\s+/);
    const kind = simpleCommandVerifierKind(tokens);
    if (kind) { result.any = true; if (kind === 'test') result.test = true; if (!skipsTests(tokens)) result.runs = true; }
    if (simpleCommandVerifierKind(tokens, false)) result.base = true;
  }
  return result;
}

// `npm test --if-present` in a package without that script exits 0 having run nothing. Only one bare package-manager call in
// the directory that holds its own package.json is judged; any other shape keeps the usual reading.
function skippedAbsentScript(command, cwd) {
  let line = String(command || '').replace(/\s+2>&1\s*$/, '').trim();
  // `cd pkg && CI=1 npm test --if-present` is the same single call, made in that directory.
  for (let cd; (cd = line.match(/^cd\s+([\w@%+=:,./-]+)\s*&&\s*/));) { cwd = path.resolve(cwd, cd[1]); line = line.slice(cd[0].length); }
  line = line.replace(/^(?:(?:env|cross-env)\s+)?(?:[A-Za-z_]\w*=[\w@%+=:,./-]*\s+)+/, '');
  const words = line.split(/\s+/);
  const at = words.indexOf('--if-present');
  if (at < 0 || words.slice(0, at).includes('--') || /[;&|<>$`()\n]/.test(words.join(' '))) return false;
  if (words.some((w) => /^(?:--prefix|--workspaces?|-w|--filter|-F|-C|--dir|--cwd|--recursive|-r)(?:=|$)/.test(w))) return false;
  const [pm, first, second] = words.filter((w) => w !== '--if-present');
  if (!PM_WORDS.has(pm)) return false;
  const viaRun = first === 'run' || first === 'run-script';
  if (pm === 'bun' && !viaRun) return false;
  const script = viaRun ? second : (pm === 'npm' && (first === 't' || first === 'tst') ? 'test' : first);
  if (!script || script.startsWith('-')) return false;
  try {
    const scripts = JSON.parse(fsSync.readFileSync(path.join(cwd, 'package.json'), 'utf8').replace(/^\uFEFF/, ''))?.scripts;
    return !Object.hasOwn(scripts || {}, script);
  } catch { return false; }
}

function isVerificationCommand(command, depth = 0) {
  return classifyVerifierCommand(command, depth).any;
}

// A runner known only by name proves nothing by exit 0 (`-DskipTests`, `--list`, an empty suite): its pass counts when
// the output names at least one executed test. A failure always counts.
function countsAsVerification(command, failed, output) {
  const found = classifyVerifierCommand(command);
  return found.base || (found.any && (failed || (found.runs && executedTests(output) > 0)));
}

// Some runners print their summary on stderr (unittest).
function bashAllText(response) {
  return [bashStdoutText(response), typeof response?.stderr === 'string' ? response.stderr : ''].filter(Boolean).join('\n');
}

// A light check: a command that ran the changed code or its service, so a call that succeeded and shows no failure
// is the proof the owner needs that the edit works. It never mints a typed verdict (release and close-check keep the
// strict record); it only lets the END of the turn through. A pure read (cat, grep, ls, git diff) never counts.
const LIGHT_SOURCE_FILE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|rb|php|c|cc|cpp|h|hpp|cs|swift|sh|bash|vue|svelte|lua|dart|scala|ex|exs)$/i;
const LIGHT_RUNNER = /^(?:\w+=\S*\s+)*(?:node(?:js)?|deno|bun|tsx|ts-node|python[\d.]*|ruby|php|perl|bash|sh|go\s+run|cargo\s+run|dotnet\s+run|java|npx\s+\S+|\.{0,2}\/\S+)(?=\s|$)/;
const LIGHT_SERVICE = /^(?:\w+=\S*\s+)*(?:curl|wget|http|https|xh)\s/;
const LIGHT_SYNTAX_ONLY = /(?:^|\s)(?:--check|--version|-v|--help|-h|-n|-m\s+(?:py_compile|compileall)|-c\s+['"]?\s*(?:import\s+sys|pass)\b)(?:\s|$)/;
// Inline code that only reads (open().read(), readFileSync with nothing required or spawned) ran nothing of the change.
function inlineCodeReadOnly(unit) {
  const m = /^(?:\w+=\S*\s+)*(python[\d.]*|node(?:js)?)\s+(?:-\w+\s+)*(?:-[cep]|--eval|--print)\s+(['"])([\s\S]*)/.exec(unit);
  if (!m) return false;
  const body = m[3];
  if (m[1].startsWith('python')) return /\bopen\s*\(|\.read(?:_text|_bytes)?\s*\(/.test(body) && !/\bimport\b|\bexec\s*\(|\beval\s*\(|subprocess|\bos\.system/.test(body);
  return /readFile|createReadStream/.test(body) && !/require\(\s*['"`](?!(?:node:)?(?:fs|path|os|util)['"`])|import\(|child_process|execSync|spawn|\beval\s*\(/.test(body);
}
function lightCheckShape(command, depth = 0) {
  const text = String(command || '').trim();
  if (!text || text.length > 4000 || depth > 1) return null;
  // `bash -c '...'` is judged by what it runs.
  const wrapped = /^(?:bash|sh|zsh)\s+-\w*c\s+(['"])([\s\S]*)\1\s*$/.exec(text);
  if (wrapped) return lightCheckShape(wrapped[2], depth + 1);
  // A fallback (`|| true`) or a background `&` hides the exit status of the code the check ran.
  const bare = text.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""').replace(/\d*>&\d*|&>/g, ' ');
  if (/\|\||(?:^|[^&])&(?!&)/.test(bare)) return null;
  let shape = null;
  for (const stage of text.split(/&&|\|\||;|\||\n/)) {
    const unit = stage.trim();
    if (!unit) continue;
    if (/^(?:\w+=\S*\s+)*(?:bash|sh|zsh)\s+-\w*c\b/.test(unit) || /^(?:\w+=\S*\s+)*node(?:js)?\s+(?:-\S+\s+)*-c(?:\s|$)/.test(unit) || inlineCodeReadOnly(unit)) continue;
    if (classifyVerifierCommand(unit).any) return 'verifier';
    if (LIGHT_SERVICE.test(unit) && /(?:https?:\/\/|localhost|127\.0\.0\.1|\[::1\])/.test(unit)) shape = 'service';
    else if (LIGHT_RUNNER.test(unit) && !LIGHT_SYNTAX_ONLY.test(unit)) shape ||= 'file';
  }
  return shape;
}
function lightCheckTouches(command, files = []) {
  const text = String(command || '');
  return files.some((file) => {
    const clean = String(file || '').replace(/^bash-workspace:/, '').replace(/\\/g, '/');
    const base = clean.split('/').pop() || '';
    if (!base) return false;
    if (text.includes(clean) || text.includes(base)) return true;
    const stem = base.replace(/\.[^.]+$/, '');
    return stem.length >= 3 && new RegExp(`(?:^|[^\\w-])${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(text);
  });
}
// A test run whose exit status is unproven is trusted only by what it printed: printed passes below the printed total are a
// failure ('short'); output cut by grep/head/awk/sed that shows no totals proves nothing ('filtered').
function unprovenOutputShortfall(command, text) {
  const num = (m) => (m ? Number(m[1]) : null);
  const pass = num(/\bpass(?:ed)?\s*[:=]?\s*(\d+)/i.exec(text)) ?? num(/(\d+)\s+passed/i.exec(text));
  const total = num(/\btests?\s*[:=]?\s*(\d+)/i.exec(text)) ?? num(/(\d+)\s+total\b/i.exec(text));
  if (pass !== null && total !== null && pass < total) return 'short';
  if (/\|\s*(?:grep|egrep|head|awk|sed)\b/.test(String(command || '')) && (pass === null || total === null)) return 'filtered';
  return null;
}
function lightOutputFailed(response) {
  const lines = bashAllText(response).split(/\r?\n/);
  const failed = failureLineTest(lines);
  return lines.some((line) => failed(line));
}
function isLightSourceEdit(receipt) {
  if (receipt?.kind !== 'write' || receipt.success !== true || typeof receipt.file !== 'string') return false;
  const file = receipt.file.replace(/^bash-workspace:/, '');
  return LIGHT_SOURCE_FILE.test(file) && !isBookkeepingWrite(file);
}
function foldLightProof(previous, receipt, sequence) {
  const lp = { editSeq: 0, files: [], checkSeq: 0, failSeq: 0, ...(previous || {}) };
  if (isLightSourceEdit(receipt)) {
    lp.editSeq = sequence;
    lp.files = [...new Set([...(lp.files || []), receipt.file.replace(/^bash-workspace:/, '')])].slice(-20);
  } else if (receipt?.kind === 'verification' || receipt?.kind === 'workspace') {
    if (receipt.lightFailed === true) lp.failSeq = sequence;
    else if (receipt.lightCheck) {
      if (receipt.lightCheck === 'verifier' || receipt.lightCheck === 'service' || lightCheckTouches(receipt.command, lp.files)) lp.checkSeq = sequence;
    }
  }
  return lp;
}
function lightProofHolds(ledger) {
  const lp = ledger?.lightProof;
  return Boolean(lp) && lp.editSeq > 0 && lp.checkSeq > lp.editSeq && lp.checkSeq > (lp.failSeq || 0);
}
// A light check that is itself a typed runner carries its verdict: when the code changed after it (a commit or an edit no
// receipt saw), that verdict is stale and the check no longer proves the code that ends the turn.
function lightCheckVerdictStale(ledger, cwd) {
  const last = [...(ledger?.receipts || [])].reverse().find((receipt) => receipt?.lightCheck);
  return Boolean(last?.verdict) && verdictCurrent(last.verdict, { cwd }).status === 'stale';
}
function sourceEditDone(ledger) {
  // A ledger written before lightProof existed (an in-flight session at update) is read from its receipt window.
  return Number(ledger?.lightProof?.editSeq || 0) > 0 || (ledger?.receipts || []).some((receipt) => isLightSourceEdit(receipt));
}
// "Fix the typo in README" / "add an Installation section to README.md": the whole change is prose the owner named, and no
// runnable check proves prose. Every successful write of the turn (UKit bookkeeping aside) is a prose document whose name the
// owner's own request carries, and no code or Bash workspace change happened; anything else keeps the normal rules.
const PROSE_DOC_FILE = /\.(?:md|mdx|markdown|txt|rst|adoc)$/i;
const WELL_KNOWN_DOC_STEM = /^(?:readme|changelog|contributing|license|licence|authors|notice|security|code_of_conduct|history|changes)$/;
function ownerNamedProseDocEditOnly(ledger, state) {
  if (Number(ledger?.lightProof?.editSeq || 0) > 0) return false;
  const prompt = String(state?.routingContext?.lastExplicitUserPromptText ?? state?.routingContext?.promptText ?? '').toLowerCase();
  if (!prompt) return false;
  const written = (ledger?.receipts || []).filter((r) => r?.kind === 'write' && r.success === true)
    .map((r) => String(r.file ?? '').replace(/\\/g, '/')).filter((file) => !isBookkeepingWrite(file));
  if (!written.length) return false;
  return written.every((file) => {
    if (!PROSE_DOC_FILE.test(file) || file.startsWith('bash-workspace:')) return false;
    const base = file.split('/').pop().toLowerCase();
    const stem = base.replace(PROSE_DOC_FILE, '');
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Named as a file (with its extension), or by a conventional doc name alone ("the README"); a bare word that only
    // happens to equal a doc's stem ("the pay bug" vs docs/pay.md) never counts.
    const ext = WELL_KNOWN_DOC_STEM.test(stem) ? `(?:${esc(base.slice(stem.length))})?` : esc(base.slice(stem.length));
    return new RegExp(`(?:^|[^\\w.-])${esc(stem)}${ext}(?![\\w-])`).test(prompt);
  });
}

// "The work is done when node check.js passes": a program the owner names as THE check of this request counts as a test, whatever
// its name. Only the owner's own words name it, and only a command that ends in exactly that program — alone or after `&&` —
// carries its exit status.
const OWNER_CHECK = /(?:^|[\s"'`(:])((?:node|deno run|bun|python[\d.]*|ruby|php|perl|bash|sh|make|go run|cargo run)(?:[ \t]+[\w@%+=:,./-]+){1,6}|\.\/[\w@%+=:,./-]+(?:[ \t]+[\w@%+=:,./-]+){0,6})/giu;
const PASSES = /^["'`]?\s+(?:(?:must|has to|should|phải)\s+)?(?:pass(?:es)?|succeeds?|exits? (?:with )?(?:0|zero)|(?:is|runs?) (?:green|clean)|chạy (?:qua|được|đạt)|thành công|xanh|đạt|pass)(?![\p{L}])/iu;
function ownerNamedChecks(promptText) {
  const text = String(promptText || '').slice(0, 20_000); const found = new Set();
  for (const m of text.matchAll(OWNER_CHECK)) {
    // The words after the program ("passes") are matched greedily with it: give them back one at a time.
    const at = m.index + m[0].length - m[1].length; const words = m[1].split(/[ \t]+/);
    for (let n = words.length; n >= 1; n -= 1) { const cmd = words.slice(0, n).join(' '); if ((n > 1 || cmd.startsWith('./')) && PASSES.test(text.slice(at + cmd.length))) { found.add(cmd); break; } }
  }
  return found;
}
function runsOwnerCheck(command, state) {
  const named = ownerNamedChecks(state?.routingContext?.lastExplicitUserPromptText ?? state?.routingContext?.promptText); if (!named.size) return false;
  const units = verificationShellUnits(String(command || '').trim())?.filter((u) => u.text) ?? [];
  return units.length > 0 && units.slice(0, -1).every((u) => u.separator === '&&') && ['', ';'].includes(units.at(-1).separator)
    && named.has(units.at(-1).text.split(/\s+/).join(' '));
}

// Bounded shell exit-proof recognition, not a shell interpreter. Keep separators so a
// later echo/OR/background job cannot turn a child runner failure into verification PASS.
function verificationShellUnits(command) {
  const units = [];
  let buffer = '';
  let quote = null;
  let escaped = false;
  const close = (separator) => { units.push({ text: buffer.trim(), separator }); buffer = ''; };
  for (let i = 0; i < command.length; i += 1) {
    const char = command[i];
    if (escaped) { escaped = false; buffer += char; continue; }
    if (char === '\\' && quote !== "'") { escaped = true; buffer += char; continue; }
    if (quote) { if (char === quote) quote = null; buffer += char; continue; }
    if (char === "'" || char === '"') { quote = char; buffer += char; continue; }
    // The last character of `buffer`, read from the command: looking at a growing string copies it each time.
    const prev = buffer ? command[i - 1] : '';
    if (char === '#' && (!buffer || /\s/.test(prev))) {
      while (i < command.length && command[i] !== '\n') i += 1;
      if (i < command.length) close(';');
      continue;
    }
    if (char === '&' && (prev === '<' || prev === '>' || command[i + 1] === '>')) { buffer += char; continue; }
    if (char === '|' || char === '&') {
      const next = command[i + 1];
      const separator = next === char ? char + next : char === '|' && next === '&' ? '|&' : char;
      close(separator);
      if (separator.length === 2) i += 1;
      continue;
    }
    if (char === ';' || char === '\n' || char === '\r') { close(';'); continue; }
    buffer += char;
  }
  if (quote || escaped) return null;
  if (buffer.trim()) close('');
  return units.filter((unit) => unit.text || unit.separator !== ';');
}

// `ukit mission verify ... --run` executes the command itself and reads its exit status, so any command is a check there as
// long as that status is its own: `{ stage, by }` names the part whose failure is lost and what loses it, else null.
const CHECK_STAGE = /^(?:(?:[ef]?grep|rg|test|diff|cmp)(?:\s|$)|\[\[?\s|jq\s+(?:\S+\s+)*?(?:-\w*e\w*|--exit-status)(?:\s|$))/;
const INERT_STAGE = /^(?:echo|printf|cat|yes|true|:)(?:\s|$)/;
const OUTPUT_FILTER = /^(?:cat|tee|tail|head|sed|awk|sort|uniq|wc|tr|cut|column|less|more|jq|xargs|echo|printf|true|:)(?:\s|$)/;
const SETUP_STAGE = /^(?:(?:cd|export|set|unset|pushd|popd|echo|printf|shopt|umask|source|mkdir|\.)(?:\s|$)|for\s+\w+\s+in\s|(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s*)+$)/;
const INSTALL_STAGE = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:ci|i|install)(?:\s|$)|yarn$|pip3?\s+install\s)/; // a check after a failed install fails by itself
export function maskedRunStage(command, depth = 0) {
  // The stricter reading knows `exit ${PIPESTATUS[n]}` and finished loops, but not what a shell wrapper runs or a block skips.
  const wrapped = /(?:^|[\s/])(?:bash|sh|zsh|dash|ksh)\s+-/.test(command);
  const structured = /(?:^|[\s;&|({])(?:if|for|while|until|case|select|function)\s|\(\s*\)|\(\s*!\s|(?:^|[\s;&|({])exit(?:\s+0+)?\s*(?:&&|[;\n])/.test(command);
  if (!wrapped && !structured && maskedVerificationStage(command, 0, { attested: true }) === null) return null;
  const inner = []; // substitutions are read apart: their separators are not the command's
  const text = withoutSubstitutions(withoutInertHeredocBodies(String(command ?? '')).trim(), inner)
    .replace(/(^|[\s;&|(!])\[\[\s[^\]\n]*\]\]/g, '$1[[ x ]]');
  const said = (s) => s.replace(/\$UKIT_SUB_(\d+)_/g, (_, n) => inner[Number(n)]).slice(0, 120);
  const lost = (stage, by) => ({ stage: said(stage), by: said(by) });
  const ranInside = inner.find((s) => isVerificationCommand(s.replace(/^\$\(|^`|[)`]$/g, '')));
  if (ranInside) return lost(ranInside, 'the substitution around it');
  return hiddenStageIn(text, { errexit: false, pipefail: false, depth, said, lost });
}
// Shell blocks. A block that only prepares (echo, tests, installs) is read as preparation. One that holds the check must run it
// on every path that can end in 0: an `if` needs an `else` that checks or fails, a loop must stop at the first failure and have
// something to loop over, and `case` is not followed.
const BLOCK_OPENS = /^(?:if|for|while|until|case|select)(?:\s|$|\()/;
const BLOCK_CLOSES = /^(?:fi|done|esac)(?![\w./-])/;
const BLOCK_WORDS = /^(?:(?:[({!]|then|else|elif|do)(?:\s+|$)|[({](?=\S)|[^\s()'"]+\)\s*(?!$))+/;
const BLOCK_FILLER = /^(?:(?:sleep|date|ls|read|true|false|wait|exit|break|continue|return|local)(?:\s|$)|$)/;
const LEAVES_WITH_ZERO = /^(?:exit(?!\s+0*[1-9])|break|continue|return(?!\s+0*[1-9]))(?:\s|$)/;
const FAILS = /^(?:exit\s+0*[1-9]\d*|false)$/;
const UNIT_BARE = (u) => (u?.text || '').replace(/^(?:[({]\s*)+/, '').replace(/(?:\s+\}|\))+$/, '').trim();
const BLOCK_STEP = (u) => { let t = (u?.text || '').trim(); for (let w; (w = BLOCK_WORDS.exec(t));) t = t.slice(w[0].length); return UNIT_BARE({ text: t }); };
const unitsText = (units) => units.map((u) => `${u.text}${u.separator || ';'}`).join(' ').replace(/;$/, '');
const preparesOnly = (step) => BLOCK_FILLER.test(step) || INERT_STAGE.test(step) || CHECK_STAGE.test(step) || SETUP_STAGE.test(step) || INSTALL_STAGE.test(step) || BLOCK_CLOSES.test(step);

// Reads the block at units[from..to]: { prepares } or { proves } (its status is the check's), or { hidden } (stage + by).
function readShellBlock(block, ctx, followed, atEnd) {
  const { lost } = ctx; const leaves = !atEnd && !ctx.subshell; // `exit 1` in it ends the whole command
  const steps = block.map((u) => BLOCK_STEP(u).replace(/^(?:if|while|until)\s+(?:!\s+)?/, '').replace(/^case\s+.*?\sin(?:\s+\(?[^()]*\)\s*|$)/, '')).filter((t) => !/^(?:for|case|select)(?:\s|\()/.test(t));
  const work = steps.find((t) => !preparesOnly(t));
  const zeroExit = steps.find((t) => LEAVES_WITH_ZERO.test(t) && (/^(?:exit|return)/.test(t) || work));
  const kind = /^\w+/.exec(block[0].text)[0];
  if (!atEnd && work && steps.some((t) => /^set\s+\+[a-z]*e/.test(t))) return { hidden: lost(work, 'set +e') };
  if (!atEnd && ctx.errexit) { // `set -e` does not stop on an && list that failed before its last command, not even at the end of a block
    for (let n = 0; n < block.length; n += 1) {
      const first = n; while (block[n]?.separator === '&&') n += 1;
      const listed = block[n]?.separator === '||' ? undefined : block.slice(first, n).map(BLOCK_STEP).find((t) => !preparesOnly(t));
      if (listed) return { hidden: lost(listed, '; what follows the block') };
    }
  }
  if (zeroExit) return { hidden: lost(work ?? zeroExit, zeroExit) };
  if (!work && followed) return { prepares: true };
  const shown = work ?? steps.find((t) => CHECK_STAGE.test(t)) ?? steps[0] ?? kind;

  // the pieces between the block's own words, each as [word, units]
  const parts = [[kind, []]]; let open = 0;
  const words = kind === 'if' ? /^(then|elif|else|fi)(?![\w./-])\s*/ : /^(do|done)(?![\w./-])\s*/;
  block.forEach((u, n) => {
    let t = u.text; if (n === 0) t = t.slice(kind.length).trim();
    const word = open === 0 && n > 0 ? words.exec(t) : null;
    if (word) { t = t.slice(word[0].length); parts.push([word[1], []]); }
    const step = BLOCK_STEP({ text: t });
    if (BLOCK_OPENS.test(step)) open += 1; else if (BLOCK_CLOSES.test(step) && open > 0) open -= 1;
    if (t) parts.at(-1)[1].push({ text: t, separator: u.separator });
  });
  const body = (part) => unitsText(part[1]);
  const sub = (textIn, over = {}) => hiddenStageIn(textIn, { ...ctx, ...over });
  const checks = (part) => part[1].some((u) => { const t = BLOCK_STEP(u).replace(/^(?:if|while|until)\s+/, ''); return !preparesOnly(t) || CHECK_STAGE.test(t); });
  const fails = (part) => Boolean(part?.[1].length) && FAILS.test(UNIT_BARE(part[1].at(-1))) && !/^(?:&&|\|\|?)$/.test(part[1].at(-2)?.separator ?? '');
  const holdsWork = (part) => part[1].some((u) => !preparesOnly(BLOCK_STEP(u)));
  const cond = parts[0]; const condRuns = holdsWork([kind, cond[1].map((u) => ({ ...u, text: u.text.replace(/^!\s+/, '') }))]);
  const inverted = /^!\s/.test(cond[1][0]?.text ?? ''); const alone = cond[1].length === 1;

  if (kind === 'if') {
    const last = parts.findLast(([word]) => word === 'else');
    const single = !parts.some(([word]) => word === 'elif');
    if (single && alone && (condRuns || !work)) { // the condition is the check: the side taken when it fails must fail
      const failSide = inverted ? parts[1] : last; const okSide = inverted ? last : parts[1];
      if (fails(failSide) && (!okSide || !holdsWork(okSide) || sub(body(okSide)) === null)) return { proves: true, prepares: leaves && !(okSide && holdsWork(okSide)) && /^exit/.test(UNIT_BARE(failSide[1].at(-1))) };
      if (condRuns) return { hidden: lost(shown, 'the if around it') };
    }
    if (condRuns) return { hidden: lost(shown, 'the if around it') };
    // a preparing step whose failure stops the script proves nothing, and hides nothing when a check follows
    if (!last) return ctx.errexit && followed && !steps.some((t) => classifyVerifierCommand(t).test) ? { prepares: true } : { hidden: lost(shown, 'an if without an else') };
    // every way through must run a check of the same kind: `else node -v` tests nothing
    const isTest = (t) => Boolean(classifyVerifierCommand(t)?.test);
    const wanted = steps.some(isTest) ? isTest : steps.some((t) => isVerificationCommand(t)) ? isVerificationCommand : null;
    const runsWanted = (part) => !wanted || part[1].some((u) => wanted(BLOCK_STEP(u).replace(/^(?:if|while|until)\s+(?:!\s+)?/, '')));
    for (const part of parts.filter(([word]) => word === 'then' || word === 'else')) {
      if (fails(part)) continue;
      const hidden = sub(body(part)); if (hidden) return { hidden };
      if (!(work ? holdsWork(part) && runsWanted(part) : checks(part))) return { hidden: lost(shown, `${part[0]} ${body(part)}`.trim()) };
    }
    return { proves: true };
  }
  const loop = parts.find(([word]) => word === 'do');
  if ((kind === 'while' || kind === 'until') && loop && alone && inverted === (kind === 'while') && !holdsWork(loop) && !steps.some((t) => LEAVES_WITH_ZERO.test(t))) return { proves: true, prepares: followed };
  if (kind === 'for' && loop && checks(loop)) {
    const list = /^\s*\w+\s+in\s+(.*)$/.exec(cond[1][0]?.text ?? '')?.[1];
    if (list !== undefined && list.split(/\s+/).every((w) => /^["']?\$/.test(w))) return { hidden: lost(shown, 'a loop over a list that may be empty') };
    if (!ctx.errexit) { // only the last round decides, unless each failure leaves
      const hidden = sub(`${body(loop)}; UKIT_NEXT_ROUND`);
      if (hidden) return { hidden: hidden.by === '; UKIT_NEXT_ROUND' ? { stage: `do ${hidden.stage}`, by: '; done' } : hidden };
    }
    const hidden = sub(body(loop)); if (hidden) return { hidden };
    return { proves: true, prepares: leaves && !ctx.errexit };
  }
  return { hidden: lost(shown, `the ${kind} around it`) };
}

function foldShellBlocks(units, ctx) {
  const out = []; const names = units.map((u) => /^(?:function\s+([\w-]+)|([\w-]+)\s*\(\s*\))/.exec(UNIT_BARE(u))).map((m) => m?.[1] ?? m?.[2]);
  let { errexit } = ctx; const subshell = ctx.subshell || units.some((u) => /^[({!\s]*\(/.test(u.text));
  for (let i = 0; i < units.length; i += 1) {
    if (names[i]) { // a function runs only when it is called
      let to = i; while (to < units.length - 1 && !/(?:^|\s)\}$/.test(units[to].text)) to += 1;
      const inside = unitsText(units.slice(i, to + 1)).replace(/^(?:function\s+)?[\w-]+\s*(?:\(\s*\))?\s*;?\s*\{?\s*/, '').replace(/\s*;?\s*\}$/, '');
      const called = units.slice(to + 1).some((u) => BLOCK_STEP(u).split(/\s/)[0] === names[i]);
      if (!called) { if (to === units.length - 1 || isVerificationCommand(inside)) return { hidden: ctx.lost(inside, 'a function that is never called') }; } else {
        const hidden = hiddenStageIn(inside, { ...ctx, errexit }); if (hidden) return { hidden };
      }
      out.push({ text: 'export UKIT_BLOCK', separator: units[to].separator }); i = to; continue;
    }
    const set = /^set\s+(.*)$/.exec(UNIT_BARE(units[i]))?.[1];
    if (set && /(?:^|\s)-[a-z]*e|-o\s+errexit/.test(set)) errexit = true; else if (set && /(?:^|\s)\+[a-z]*e/.test(set)) errexit = false;
    const lead = /^(?:[({]\s*|!\s+)*/.exec(units[i].text)[0];
    if (!BLOCK_OPENS.test(units[i].text.slice(lead.length))) { out.push(units[i]); continue; }
    let to = i; let open = 0;
    for (; to < units.length; to += 1) {
      const step = BLOCK_STEP(units[to]);
      if (BLOCK_OPENS.test(step)) open += 1; else if (BLOCK_CLOSES.test(step) && (open -= 1) === 0) break;
    }
    if (to === units.length) { out.push(units[i]); continue; } // unfinished: the shell itself refuses it
    const block = units.slice(i, to + 1).map((u) => ({ ...u })); block[0].text = block[0].text.slice(lead.length);
    const tail = /(?:\s+\}|\))*$/.exec(block.at(-1).text)[0]; block.at(-1).text = block.at(-1).text.slice(0, block.at(-1).text.length - tail.length);
    const next = units.slice(to + 1).find((u) => !/^[)}\s]*$/.test(u.text));
    const goesOn = /^(?:;|&&)$/.test(units[to].separator) && Boolean(next);
    const read = readShellBlock(block, { ...ctx, errexit, subshell }, goesOn && !(INERT_STAGE.test(UNIT_BARE(next)) && units.slice(to + 1).every((u) => INERT_STAGE.test(UNIT_BARE(u)) || !UNIT_BARE(u))), !goesOn);
    if (read.hidden) return read;
    out.push({ text: `${lead}${read.prepares ? 'export UKIT_BLOCK' : `UKIT_BLOCK_${ctx.blocks.push(unitsText(block)) - 1}_`}${tail}`, separator: units[to].separator }); i = to;
  }
  return { units: out };
}

function hiddenStageIn(text, outer) {
  const { depth } = outer; const blocks = outer.blocks ?? [];
  const said = (part) => outer.said(part.replace(/UKIT_BLOCK_(\d+)_/g, (_, n) => blocks[Number(n)])); const lost = (stage, by) => ({ stage: said(stage), by: said(by) });
  const plain = verificationShellUnits(text);
  if (!plain) return lost(text, 'an unclosed quote');
  const folded = foldShellBlocks(plain, { ...outer, blocks, lost });
  if (folded.hidden) return folded.hidden;
  const { units } = folded;
  const bare = (u) => (u?.text || '').replace(/^(?:[({]\s*)+/, '').replace(/(?:\s+\}|\))+$/, '').trim();
  const closes = (u) => /^[)}\s]*$/.test(u?.text || '');
  const subshell = units.some((u) => /^\(/.test(u.text));
  let { errexit, pipefail } = outer; const shells = []; // `set` inside ( ) ends with it
  for (let i = 0; i < units.length; i += 1) {
    const first = i;
    const opened = /^(?:[({]\s*)*/.exec(units[i].text)[0].split('(').length - 1; for (let n = 0; n < opened; n += 1) shells.push([errexit, pipefail]);
    while (/^\|&?$/.test(units[i].separator) && i + 1 < units.length) i += 1;
    const stages = units.slice(first, i + 1).map(bare); const last = stages.at(-1); const { separator } = units[i];
    const inverted = /^!\s/.test(stages[0]); if (inverted) stages[0] = stages[0].replace(/^!\s+/, '');
    const whole = stages.length > 1 ? stages.join(' | ') : stages[0]; const deciding = stages.at(-1);
    if (/^set\s/.test(last)) {
      if (/\s-[a-z]*e/.test(last) || /-o\s+errexit/.test(last)) errexit = true; else if (/\s\+[a-z]*e/.test(last)) errexit = false;
      if (/\s-[a-z]*o\s+pipefail/.test(last)) pipefail = true; else if (/\s\+[a-z]*o\s+pipefail/.test(last)) pipefail = false;
    }
    if (inverted && !CHECK_STAGE.test(deciding)) return lost(whole, '!');
    if (stages.length > 1 && !pipefail) {
      const runner = stages.slice(0, -1).find((s) => isVerificationCommand(s));
      const decides = CHECK_STAGE.test(deciding) || (stages.slice(0, -1).every((s) => INERT_STAGE.test(s)) && !OUTPUT_FILTER.test(deciding));
      if (runner || !decides) return lost(runner ?? stages.slice(0, -1).join(' | '), `| ${deciding}`);
    }
    const wrapper = /^(?:\w+=\S*\s+)*(?:bash|sh|zsh|dash|ksh)\s+((?:-[a-z]*o\s+\w+\s+|-[a-z]+\s+)*-[a-z]*c)\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)")/.exec(deciding);
    if (wrapper && depth < 3) {
      const flags = wrapper[1].replace(/pipefail/g, '');
      const hidden = maskedRunStage(`${/-[a-z]*e/.test(flags) ? 'set -e; ' : ''}${/pipefail/.test(wrapper[1]) ? 'set -o pipefail; ' : ''}${said(wrapper[2] ?? wrapper[3].replace(/\\(["\\$`])/g, '$1'))}`, depth + 1);
      if (hidden) return hidden;
    }
    const shut = /(?:\s+\}|\))*$/.exec(units[i].text)[0].split(')').length - 1; for (let n = 0; n < shut && shells.length; n += 1) [errexit, pipefail] = shells.pop();
    if (separator === '&') return lost(whole, '&');
    if (separator === '||') {
      let k = i + 1;
      while (/^(?:echo|printf)(?:\s|$)/.test(bare(units[k])) && /^(?:;|&&)$/.test(units[k].separator)) k += 1;
      const other = bare(units[k]);
      if (/^(?:exit\s+0*[1-9]\d*|false)$/.test(other)) { if (/^exit/.test(other) && !subshell) i = k; continue; }
      if (CHECK_STAGE.test(deciding) && CHECK_STAGE.test(bare(units[i + 1]))) continue; // one of two checks is enough
      return lost(whole, `|| ${bare(units[i + 1])}`);
    }
    const next = units.slice(i + 1).find((u) => !closes(u));
    if (/^exit(?:\s+0+)?$/.test(last) && next) { const skipped = units.slice(i + 1).map(bare).find((t) => !preparesOnly(t)); if (skipped) return lost(skipped, last); } // it leaves before the check
    // "npm test && echo ok; echo done": the failure of an && list is lost to what follows, with or without `set -e`
    if (separator === ';' && next && SETUP_STAGE.test(last) && units[first - 1]?.separator === '&&') {
      let k = first - 1; while (units[k - 1]?.separator === '&&') k -= 1;
      const work = units.slice(k, first).map(bare).find((t) => !preparesOnly(t));
      if (work) return lost(work, `; ${bare(next)}`);
    }
    if (separator === ';' && next && !SETUP_STAGE.test(last) && !(INSTALL_STAGE.test(last) && !INERT_STAGE.test(bare(next)) && !/^(?:exit|ls|true)(?:\s|$)/.test(bare(next))) && !/^exit(?:\s+"?\$\?"?)?$/.test(bare(next))
      && !(errexit && !inverted && units[first - 1]?.separator !== '&&')) return lost(whole, `; ${bare(next)}`);
  }
  return null;
}
function withoutSubstitutions(text, found) {
  let out = ''; let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\' && quote !== "'") { out += text.slice(i, i + 2); i += 1; continue; }
    if (quote === "'") { if (c === "'") quote = null; out += c; continue; }
    if (c === '"') quote = quote ? null : '"'; else if (c === "'" && !quote) quote = "'";
    let end = -1;
    if (c === '`') end = text.indexOf('`', i + 1);
    else if (c === '$' && text[i + 1] === '(') {
      let q = null;
      for (let k = i + 1, open = 0; k < text.length && end < 0; k += 1) {
        if (text[k] === '\\' && q !== "'") { k += 1; continue; }
        if (q) { if (text[k] === q) q = null; continue; }
        if (/['"]/.test(text[k])) q = text[k];
        else if (text[k] === '(') open += 1;
        else if (text[k] === ')' && (open -= 1) === 0) end = k;
      }
    }
    if (end < 0) { out += c; continue; }
    out += `$UKIT_SUB_${found.push(text.slice(i, end + 1)) - 1}_`; i = end;
  }
  return out;
}

function maskedVerificationStage(command, depth = 0, options = {}) {
  const text = withoutInertHeredocBodies(command).trim();
  if (executableSubstitutions(text).length) return text;
  const units = verificationShellUnits(text);
  if (!units?.length || depth > 2) return text;
  const attestedIdx = options?.attested
    ? units.findIndex((u) => u.text && !/^(?:cd|set|export|unset|pushd|popd)(?:\s|$)/.test(u.text)
      && !/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)\s*)+$/.test(u.text))
    : -1;
  let pipefail = false;
  let sawRunner = false;
  let lastRunner = null;
  // Attribution only: name the runner whose status is unproven and, separately, the consumer that masks it.
  const hit = (consumer) => {
    if (options?.detail && !options.detail.consumer) {
      options.detail.runner = lastRunner && lastRunner !== consumer ? lastRunner : null;
      options.detail.consumer = consumer;
    }
    return consumer;
  };
  for (let i = 0; i < units.length; i += 1) {
    const unit = units[i];
    const plain = maskQuotedLiterals(unit.text);
    // Unsupported flow may skip a runner or discard an earlier iteration's failure.
    // Parens, braces and `if` are not interpreted here. A sequential consumer must not
    // turn the status of an earlier runner into PASS, even when it prints that status.
    if (sawRunner && units[i - 1]?.separator === ';' && !/^[)}]+$/.test(plain)) return hit(unit.text);
    // Command position only: `vitest -t case` is an argument, not a loop.
    if (/^(?:\[|(?:for|while|until|case|function|done|test|coproc|setsid)\b)/.test(plain)) {
      // R8-1: a test or a loop that finishes BEFORE any runner cannot change the runner's status.
      // Masking stays when the runner sits inside the loop (condition or body) or the loop never closes.
      let benign = false;
      if (!sawRunner) {
        if (/^(?:\[|test\b)/.test(plain)) benign = true;
        else if (/^done\b/.test(plain)) benign = true;
        else if (/^(?:for|while|until)\b/.test(plain)) {
          const end = units.findIndex((u, k) => k > i && /^done\b/.test(maskQuotedLiterals(u.text)));
          benign = end > i && !units.slice(i, end).some((u) => isVerificationCommand(u.text.replace(/^(?:while|until|do|then)\s+/, '')));
        }
      }
      if (!benign || unit.separator === '||' || unit.separator === '&') return hit(unit.text);
      continue;
    }
    // A later `exit 0`/`true`/`:` replaces the runner's status; a leading `!` inverts it.
    if (sawRunner && /^(?:exit\s+0|true|:)$/.test(plain)) return hit(unit.text);
    if (/^!\s/.test(plain) && (i === attestedIdx || isVerificationCommand(unit.text))) return hit(unit.text);
    if (unit.separator === '||' || unit.separator === '&') return hit(unit.text);
    const enable = /^set\s+-(?:[a-z]*o)\s+pipefail$/.test(plain);
    const disable = /^set\s+\+(?:[a-z]*o)\s+pipefail$/.test(plain);
    if (enable || disable) pipefail = enable;
    const knownRunner = isVerificationCommand(unit.text);
    let runner = knownRunner || i === attestedIdx;
    // Only an entire simple shell wrapper can inherit the inner script's proof.
    const wrapper = unit.text.match(/^(?:bash|sh|zsh|dash|ksh)\s+(?:-o\s+\w+\s+|-[a-z]+\s+)*(-[a-z]*c)\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)")$/);
    if (knownRunner && wrapper) {
      if (maskedVerificationStage(wrapper[2] ?? wrapper[3] ?? '', depth + 1)) return hit(unit.text);
    } else if (knownRunner && /(?:^|\s)(?:bash|sh|zsh|dash|ksh)\s/.test(plain)) return hit(unit.text);
    if (runner) { sawRunner = true; lastRunner = unit.text; }
    if (unit.separator === '|' || unit.separator === '|&') {
      if (runner && !pipefail) {
        // A single runner's immediate Bash PIPESTATUS read can propagate its status.
        let end = i;
        while (units[end]?.separator === '|' || units[end]?.separator === '|&') end += 1;
        const proof = units[end + 1];
        const expected = `exit ${'${'}PIPESTATUS[${i - (units.slice(0, i).findLastIndex((u) => u.separator !== '|' && u.separator !== '|&') + 1)}]}`;
        if (units[end]?.separator !== ';' || proof?.text !== expected || proof.separator
          || units.slice(i + 1, end + 1).some((u) => isVerificationCommand(u.text))) {
          if (options?.detail && !options.detail.consumer) { options.detail.runner = unit.text; options.detail.consumer = units[i + 1]?.text || null; }
          return unit.text;
        }
        return null;
      }
      continue;
    }
  }
  return sawRunner ? null : text;
}

// `runner > log 2>&1; echo "exit=$?"` and zsh `runner | tail; echo "exit=${pipestatus[1]}"`: a status echoed
// IMMEDIATELY after the runner IS its status. Accepted only when: the echo is the LAST unit, holds exactly one status
// reference and no other expansion, the reference points at the single runner (bash PIPESTATUS 0-based, zsh pipestatus
// 1-based; `$?` only after a non-pipeline runner), the command before the echo is itself unmasked, and the LAST stdout
// line is exactly the echo literal with a number. Anything else returns null: "unproven" (fail closed).
const STATUS_ECHO_RE = /^echo\s+(?:"([^"$`\\]*)(\$\?|\$\{\?\}|\$\{PIPESTATUS\[(\d)\]\}|\$\{pipestatus\[(\d)\]\})([^"$`\\]*)"|([^\s"'$`\\;|&<>()]*)(\$\?|\$\{\?\}|\$\{PIPESTATUS\[(\d)\]\}|\$\{pipestatus\[(\d)\]\})([^\s"'$`\\;|&<>()]*))$/;
function bashStdoutText(response) {
  if (typeof response === 'string') return response;
  if (!response || typeof response !== 'object' || Array.isArray(response)) return '';
  for (const key of ['stdout', 'output', 'content']) if (typeof response[key] === 'string') return response[key];
  return '';
}
function printedRunnerStatus(command, toolResponse) {
  const text = String(command || '').trim();
  if (!text || /\n/.test(text) || executableSubstitutions(text).length) return null;
  const units = verificationShellUnits(text);
  if (!units || units.length < 2) return null;
  const echo = units[units.length - 1];
  const m = STATUS_ECHO_RE.exec(echo.text);
  if (!m || echo.separator) return null;
  const before = m[1] ?? m[6] ?? '';
  const ref = m[2] ?? m[7];
  const after = m[5] ?? m[10] ?? '';
  const bashIdx = m[3] ?? m[8];
  const zshIdx = m[4] ?? m[9];
  const end = units.length - 2;
  if (units[end].separator !== ';') return null;
  let start = end;
  while (start > 0 && (units[start - 1].separator === '|' || units[start - 1].separator === '|&')) start -= 1;
  let stage;
  if (bashIdx !== undefined) stage = Number(bashIdx);
  else if (zshIdx !== undefined) stage = Number(zshIdx) - 1;
  else if ((ref === '$?' || ref === '${?}') && start === end) stage = 0;
  else if (ref === '$?' || ref === '${?}') {
    // D1: `set -o pipefail; runner | tail; echo EXIT=$?` — with pipefail ENABLED before the pipe, `$?` is
    // non-zero whenever the runner fails, so it carries the runner's status. Accept only when the whole
    // prefix + pipeline is itself unmasked (maskedVerificationStage honours the pipefail state).
    const runners = [];
    for (let i = start; i <= end; i += 1) if (isVerificationCommand(units[i].text)) runners.push(i);
    if (runners.length !== 1) return null;
    const pipeline = [...units.slice(0, end).map((u) => `${u.text} ${u.separator}`), units[end].text].join(' ');
    if (maskedVerificationStage(pipeline) !== null) return null;
    stage = runners[0] - start;
    const lines = bashStdoutText(toolResponse).replace(/\s+$/, '').split(/\r?\n/);
    const last = lines[lines.length - 1] ?? '';
    if (!last.startsWith(before) || !last.endsWith(after)) return null;
    const digits = last.slice(before.length, last.length - after.length);
    return /^\d{1,3}$/.test(digits) ? Number(digits) : null;
  }
  if (!(stage >= 0) || start + stage > end) return null;
  const runner = units[start + stage];
  if (!isVerificationCommand(runner.text)) return null;
  for (let i = start; i <= end; i += 1) if (i !== start + stage && isVerificationCommand(units[i].text)) return null;
  // The prefix plus the runner alone must already be an unmasked verification command.
  const head = [...units.slice(0, start).map((u) => `${u.text} ${u.separator}`), runner.text].join(' ');
  if (maskedVerificationStage(head) !== null) return null;
  const lines = bashStdoutText(toolResponse).replace(/\s+$/, '').split(/\r?\n/);
  const last = lines[lines.length - 1] ?? '';
  if (!last.startsWith(before) || !last.endsWith(after)) return null;
  const digits = last.slice(before.length, last.length - after.length);
  return /^\d{1,3}$/.test(digits) ? Number(digits) : null;
}

// Background wrapper `<runner> > FILE 2>&1; echo <TAG>=$? >> FILE`: the host footer only covers the echo, but the
// echo prints the runner's status into FILE. Recognise exactly that shape (one runner, same FILE, nothing else),
// read at most the last 4 KB of a regular file, and reuse printedRunnerStatus on the final `<TAG>=<n>` line.
// Anything else (other shape, missing/unreadable/non-regular file) returns null and stays unproven.
const BG_LOG_WRAPPER_RE = /^(.+?)\s+>\s*([^\s"'$`\\;|&<>()]+)\s+2>&1\s*;\s*(echo\s+"?[A-Za-z_][A-Za-z0-9_-]*=\$\?"?)\s*>>\s*([^\s"'$`\\;|&<>()]+)$/;
const BG_LOG_TAIL_BYTES = 4096;
function backgroundLogWrapper(command) {
  const text = String(command || '').trim();
  if (!text || /\n/.test(text)) return null;
  const m = BG_LOG_WRAPPER_RE.exec(text);
  if (!m || m[2] !== m[4] || !isVerificationCommand(m[1]) || /[>]/.test(m[1])) return null;
  return { file: m[2], synthetic: `${m[1]} > ${m[2]} 2>&1; ${m[3]}` };
}
function backgroundLogStatus(projectRoot, command) {
  const wrap = backgroundLogWrapper(command);
  if (!wrap) return null;
  let fd = null;
  try {
    fd = fsSync.openSync(path.resolve(projectRoot, wrap.file), fsSync.constants.O_RDONLY | (fsSync.constants.O_NONBLOCK || 0));
    const st = fsSync.fstatSync(fd);
    if (!st.isFile()) return null;
    const len = Math.min(st.size, BG_LOG_TAIL_BYTES);
    const buf = Buffer.alloc(len);
    fsSync.readSync(fd, buf, 0, len, st.size - len);
    return printedRunnerStatus(wrap.synthetic, buf.toString('utf8'));
  } catch { return null; } finally { if (fd !== null) try { fsSync.closeSync(fd); } catch { /* ignore */ } }
}

// Announce through the in-proc hook emitter only (never fd 1 from library callers).
// Host launch acknowledgement of a backgrounded Bash call (Claude Code: structured
// `backgroundTaskId`, or the fixed "running in background" text). Structured field first.
// Claude Code reports a non-zero Bash exit as PostToolUseFailure and never attaches an exit code to a
// successful result, so its clean PostToolUse (a real `interrupted: false` result, no background launch, no
// return-code interpretation such as grep's "No matches found") is the host's proof of exit 0. Any other
// host, or a response without that exact shape, keeps the fail-closed rule.
function hostProvesCleanBashExit(harness, payload, response) {
  if (harness === 'omp') return ompForegroundCleanExit(payload, response);
  return harness === 'claude-code' && payload?.hook_event_name === 'PostToolUse'
    && response && typeof response === 'object' && !Array.isArray(response)
    && response.interrupted === false && !response.backgroundTaskId && !response.returnCodeInterpretation;
}

function ompForegroundCleanExit(payload, response) {
  if (payload?.hook_event_name !== 'PostToolUse') return false;
  const out = payload.tool_output;
  if (!out || typeof out !== 'object' || out.isError !== false) return false;
  const details = out.details;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return false;
  if (details.async || ompAsyncRunning(details) || ompAsyncRunning(response)) return false;
  if (EXIT_FIELDS.some((f) => Object.hasOwn(details, f) || Object.hasOwn(out, f) && out[f] !== undefined)) return false;
  if (response && typeof response === 'object' && (response.backgroundTaskId || isBackgroundLaunchAck(response))) return false;
  return true;
}

function ompAsyncRunning(response) {
  const info = response?.async ?? response?.details?.async;
  return info && typeof info === 'object' && info.state === 'running' ? (String(info.jobId || '') || 'omp-async') : null;
}

function isOmpBackgroundId(id) {
  return typeof id === 'string' && (/^bg_\d+$/.test(id) || id === 'omp-async');
}

function isBackgroundLaunchAck(response) {
  if (response && typeof response === 'object' && !Array.isArray(response)) {
    if (typeof response.backgroundTaskId === 'string' && response.backgroundTaskId) return true;
    if (ompAsyncRunning(response)) return true;
    if (response.exitCode !== undefined && response.exitCode !== null) return false;
    return isBackgroundLaunchAck(response.stdout ?? response.output ?? response.content);
  }
  return typeof response === 'string'
    && /^\s*Command running in background with ID: \S+/.test(response);
}

// Id of the host background task a launch acknowledgement names (structured field first).
function backgroundTaskIdOf(response) {
  if (response && typeof response === 'object' && !Array.isArray(response)) {
    if (typeof response.backgroundTaskId === 'string' && response.backgroundTaskId) return response.backgroundTaskId;
    const job = ompAsyncRunning(response);
    if (job) return job;
    return backgroundTaskIdOf(response.stdout ?? response.output ?? response.content);
  }
  const m = typeof response === 'string' ? /^\s*Command running in background with ID: ([A-Za-z0-9_-]+)/.exec(response) : null;
  return m ? m[1] : null;
}

function flattenText(value, depth = 0) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || depth > 4) return '';
  if (Array.isArray(value)) return value.map((v) => flattenText(v, depth + 1)).join('\n');
  return ['content', 'text', 'stdout', 'output', 'file'].map((k) => flattenText(value[k], depth + 1)).filter(Boolean).join('\n');
}

// The host words a finished shell "completed (exit code 0)" and a failed one "failed with exit code 1".
const HOST_EXIT_RE = /(?:\(|\bwith )exit code (-?\d+)/;

// Exit status the HOST reported for a background task: a `<task-notification>` delivered as a queue event or a
// plain user turn. Tool results (runner-controlled text, including a Read of the output file) never count.
function hostCompletionExit(transcriptPath, id) {
  if (!transcriptPath || !id) return null;
  let raw;
  try { raw = fsSync.readFileSync(transcriptPath, 'utf8'); } catch { return null; }
  const marker = `<task-id>${id}</task-id>`;
  let found = null;
  for (const line of raw.split('\n')) {
    if (!line.includes(marker)) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    let text = null;
    if (o?.type === 'queue-operation' && o.operation === 'enqueue' && typeof o.content === 'string') text = o.content;
    else if (o?.type === 'user' && typeof o.message?.content === 'string') text = o.message.content;
    if (!text || !text.trimStart().startsWith('<task-notification>')) continue;
    if (!text.includes(marker)) continue;
    const m = HOST_EXIT_RE.exec(text);
    if (m) found = Number(m[1]);
  }
  return found;
}

// One transcript pass for every host task-notification (same acceptance rules as hostCompletionExit;
// ANY notification, with or without an exit code, ends the pending state), memoized per (path, mtimeMs, size) so repeated Stop checks do not re-read the file.
const HOST_SCAN_CACHE = [];
function scanHostNotifications(transcriptPath) {
  const empty = { notified: new Set(), exits: new Map(), outputs: new Map(), asyncAgents: new Map() };
  if (!transcriptPath) return empty;
  let st;
  try { st = fsSync.statSync(transcriptPath); } catch { return empty; }
  const hit = HOST_SCAN_CACHE.find((e) => e.path === transcriptPath && e.mtimeMs === st.mtimeMs && e.size === st.size);
  if (hit) return hit.scan;
  let raw;
  try { raw = fsSync.readFileSync(transcriptPath, 'utf8'); } catch { return empty; }
  const scan = { notified: new Set(), exits: new Map(), outputs: new Map(), asyncAgents: new Map() };
  for (const line of raw.split('\n')) {
    const asyncLaunch = line.includes('"async_launched"');
    if (!asyncLaunch && !line.includes('<task-id>')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    // Field telemetry #1 (2026-11-20): Claude Code background subagents (`Agent` with run_in_background) are
    // host-written `toolUseResult: { isAsync, status: 'async_launched', agentId }` tool results, finished by the
    // same <task-notification> as a background shell. 149 of 487 Stop blocks fired while such an agent was still
    // running — blocking cannot produce its result, so it gets the same bounded WAIT as a background shell.
    const tur = o?.type === 'user' ? o.toolUseResult : null;
    if (asyncLaunch && tur && tur.isAsync === true && tur.status === 'async_launched'
      && typeof tur.agentId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(tur.agentId)) {
      scan.asyncAgents.set(tur.agentId, Date.parse(o.timestamp) || 0);
      continue;
    }
    let text = null;
    if (o?.type === 'queue-operation' && o.operation === 'enqueue' && typeof o.content === 'string') text = o.content;
    else if (o?.type === 'user' && typeof o.message?.content === 'string') text = o.message.content;
    if (!text || !text.trimStart().startsWith('<task-notification>')) continue;
    const exit = HOST_EXIT_RE.exec(text);
    const outputFile = /<output-file>([^<]+)<\/output-file>/.exec(text)?.[1]?.trim();
    for (const m of text.matchAll(/<task-id>([^<]*)<\/task-id>/g)) {
      scan.notified.add(m[1]);
      if (exit) scan.exits.set(m[1], Number(exit[1]));
      if (outputFile) scan.outputs.set(m[1], outputFile);
    }
  }
  HOST_SCAN_CACHE.unshift({ path: transcriptPath, mtimeMs: st.mtimeMs, size: st.size, scan });
  HOST_SCAN_CACHE.length = Math.min(HOST_SCAN_CACHE.length, 2);
  return scan;
}

// A host-backgrounded run completes OUTSIDE any tool event the hooks see (a task-notification system
// event). The supported capture is the host-written task output file: when the agent Reads
// `.../tasks/<id>.output` and its LAST line is the host footer `[exited with code N]`, that status is the
// runner's exit status. It is bound to the launch receipt by `backgroundTaskId` (same task ledger, so a
// completion for another task/session finds no launch), counted once, and judged against the tree that
// was tested at LAUNCH. A bare "passed" line, a partial read, or a path whose id has no launch is no proof.
async function backgroundCompletionFor({ projectRoot, payload, toolInput, toolResponse, routeState = null }) {
  const file = String(toolInput?.file_path || toolInput?.path || '');
  const id = /[\\/]tasks[\\/]([A-Za-z0-9_-]+)\.output$/.exec(file)?.[1];
  if (!id) return null;
  const tail = flattenText(toolResponse).replace(/\s+$/, '');
  const footer = /\[exited with code (-?\d+)\]$/.exec(tail);
  if (!footer) return { rejected: 'no-exit-footer' };
  // The footer lives in a file the runner can write to, so it is only a cross-check. The authority is the
  // host's own task-notification in the session transcript (a runner cannot write there).
  const hostExit = hostCompletionExit(payload?.transcript_path || payload?.transcriptPath, id);
  if (hostExit === null) return { rejected: 'no-host-notification' };
  if (hostExit !== Number(footer[1])) return { rejected: 'host-footer-mismatch' };
  const raw = await readExecutionLedger(projectRoot, payload);
  // A launch minted by the linked single-hop predecessor (same session + workspace) belongs to the successor.
  const ledger = raw && routeState?.taskInstanceId && raw.taskInstanceId !== routeState.taskInstanceId
    ? (predecessorLinkMatches({ ...routeState, sessionId: routeState.sessionId || explicitSessionId(payload) }, raw, projectRoot) ? raw : null)
    : raw;
  const receipts = ledger?.receipts || [];
  const launch = receipts.find((r) => r.kind === 'verification' && r.backgroundTaskId === id && !r.backgroundCompletion);
  if (!launch) return { rejected: 'no-matching-launch' };
  if (receipts.some((r) => r.backgroundCompletion === id)) return { rejected: 'duplicate-completion' };
  let mtime = null;
  try { mtime = fsSync.statSync(file).mtimeMs; } catch { return { rejected: 'output-file-missing' }; }
  if (mtime + 2000 < launch.ts) return { rejected: 'output-predates-launch' };
  let exitCode = Number(footer[1]);
  let masked = Boolean(maskedVerificationStage(launch.command));
  if (masked && exitCode === 0) {
    const printed = backgroundLogStatus(projectRoot, launch.command);
    if (printed !== null) { masked = false; exitCode = printed; }
  }
  const success = exitCode === 0 && !masked;
  const lv = launch.verdict || {};
  const kind = masked ? 'unproven' : success ? (isTestGateCommand(launch.command) ? 'test-verified' : 'check-only') : 'failed';
  return {
    kind: 'verification', command: launch.command, success, exitCode, backgroundCompletion: id,
    ...(masked ? { exitStatusUnproven: true } : {}),
    ...(launch.scope ? { scope: launch.scope } : {}),
    ...(launch.folder ? { folder: launch.folder } : {}),
    ...(launch.workspaceFp ? { workspaceFp: launch.workspaceFp } : {}),
    verdict: { ...lv, kind, evidence: launch.command, verifier: lv.verifier || 'self', ts: new Date().toISOString() },
  };
}

// The agent may look at a finished job with `cat` or simply trust the host's notification; the result is just as
// real. At Stop, every launch the host has reported finished is ingested through the SAME path as a Read of its
// output file (host exit, footer cross-check, masking, predecessor, duplicate and launch-tree rules unchanged).
async function ingestHostBackgroundCompletions(projectRoot, payload) {
  const scan = scanHostNotifications(payload?.transcript_path || payload?.transcriptPath);
  if (scan.exits.size === 0) return 0;
  const receipts = (await readExecutionLedger(projectRoot, payload))?.receipts || [];
  const done = new Set(receipts.map((r) => r.backgroundCompletion).filter(Boolean));
  let ingested = 0;
  for (const launch of receipts) {
    const id = launch.kind === 'verification' && !launch.backgroundCompletion ? launch.backgroundTaskId : null;
    const file = id && !done.has(id) && scan.exits.has(id) ? scan.outputs.get(id) : null;
    if (!file || !path.isAbsolute(file)) continue;
    done.add(id);
    let content;
    try {
      const fd = fsSync.openSync(file, 'r');
      try {
        const { size } = fsSync.fstatSync(fd);
        const buf = Buffer.alloc(Math.min(size, 4096));
        fsSync.readSync(fd, buf, 0, buf.length, size - buf.length);
        content = buf.toString('utf8');
      } finally { fsSync.closeSync(fd); }
    } catch { continue; }
    const recorded = await recordExecutionReceipt({ projectRoot, harness: process.env.UKIT_HARNESS || 'claude-code', toolName: 'Read',
      payload: { ...payload, hook_event_name: 'PostToolUse', tool_name: 'Read', tool_use_id: `host-exit-${id}`,
        tool_input: { file_path: file }, tool_response: { file: { content } } } });
    if (recorded && !recorded.rejected) ingested += 1;
  }
  return ingested;
}

// Derive ONE concrete rerun for a masked runner (tail/grep/tee, "; echo exit=$?") and offer it only when this same
// classifier proves it unmasked; otherwise null and the caller keeps the generic wording. Guidance, never proof.
// Label of a verification command in a gate message: whole when short, otherwise both ends, since the masking
// wrapper sits at the end. Single line, backticks neutralised so the label cannot break out of its code span.
export function verificationCommandLabel(command, max = 240) {
  const text = String(command || '').replace(/\s+/g, ' ').trim().replace(/`/g, "'");
  if (text.length <= max) return text;
  const tail = Math.floor(max / 3);
  return `${text.slice(0, max - tail - 3)} … ${text.slice(-tail)}`;
}

function provableRerunCommand(command) {
  const original = String(command || '').trim();
  if (!original || original.length > 400 || /\n/.test(original)) return null;
  try {
    const detail = {};
    const stage = maskedVerificationStage(original, 0, { detail });
    if (!stage) return null;
    const candidates = [];
    // Pipe without pipefail: the same command keeps its output filter and gains the runner's status.
    // R8-2: only consumers that always exit 0 are safe to pair with pipefail; `grep` exits 1 on no match,
    // so pipefail would turn a pass into a failure. Anything else falls through to the bare runner.
    const alwaysZero = (() => {
      const rest = original.slice(original.indexOf(detail.runner || '') + (detail.runner || '').length);
      const consumers = rest.split(/\|&?/).slice(1).map((c) => c.trim().split(/\s+/)[0]);
      return consumers.length > 0 && consumers.every((c) => /^(?:tail|head|cut|sed|wc|cat|tee|sort|uniq)$/.test(c));
    })();
    if (detail.runner && stage === detail.runner && alwaysZero) candidates.push(`set -o pipefail; ${original}`);
    // Sequential consumer / status echo: the command up to and including the runner is the proof.
    // The leading part (`cd pkg &&`, env assignments) is kept — the bare runner would run elsewhere.
    const at = detail.runner ? original.indexOf(detail.runner) : -1;
    if (at >= 0) {
      const head = original.slice(0, at + detail.runner.length).trim();
      const count = (re) => (head.match(re) || []).length;
      const balanced = count(/\(/g) === count(/\)/g) && count(/\{/g) === count(/\}/g)
        && count(/"/g) % 2 === 0 && count(/'/g) % 2 === 0 && count(/`/g) % 2 === 0;
      // A second runner after this one would be dropped by the suggestion: offer nothing then.
      const rest = original.slice(at + detail.runner.length).replace(/^[\s;&|]+/, '');
      if (balanced && !(rest && isVerificationCommand(rest))) candidates.push(head);
    }
    for (const candidate of candidates) {
      if (candidate.length <= 400 && isVerificationCommand(candidate) && maskedVerificationStage(candidate) === null) return candidate;
    }
  } catch { /* guidance is best-effort */ }
  return null;
}

function noteUnprovenExitStatus(stage, detail = null, command = null) {
  if (!ledgerMessageEmitter) return;
  const rerun = provableRerunCommand(command);
  const named = detail?.runner
    ? `runner \`${detail.runner}\`${detail.consumer ? ` (masked by \`${detail.consumer}\`, which is not the runner)` : ''}` : `\`${stage}\``;
  const message =
    `UKit execution-ledger: runner exit status is unproven for ${named} — `
    + 'the shell wrapper may mask or skip the runner; it is NOT counted as passing verification. '
    + (rerun ? `Run exactly this instead, once: \`${rerun}\` — ` : '')
    + 'Re-run the bare verification command in the same workspace, in the foreground (a host background launch acknowledgement carries no exit status), without loops or status-swallowing consumers.';
  try {
    ledgerMessageEmitter(`${JSON.stringify({ systemMessage: message })}\n`);
  } catch { /* an emitter failure never loses the ledger event */ }
}

function compactReceipt(receipt) {
  const compact = {
    ts: receipt.ts,
    kind: receipt.kind,
    success: receipt.success,
  };
  for (const key of ['toolName', 'toolUseId', 'file', 'command', 'exitCode', 'exitProof', 'ownerCheck', 'scope', 'error', 'verdict', 'evidence', 'evidenceSurface', 'class', 'status', 'detail', 'operation', 'transportSuccess', 'taskInstanceId', 'sessionKey', 'sequence', 'exitStatusUnproven', 'backgroundTaskId', 'backgroundCompletion', 'agentId', 'agentType', 'contentSha', 'timedOut', 'folder', 'lightCheck', 'lightFailed']) {
    if (receipt[key] !== undefined && receipt[key] !== null && receipt[key] !== '') {
      compact[key] = key === 'operation' ? compactOperation(receipt[key]) : receipt[key];
    }
  }
  return compact;
}

// --- Typed verdicts (SPEC-typed-verdicts §2) -----------------------------------
// One optional verdict record rides the ledger entry — additive, no new store.
// kind: 'live-verified' | 'test-verified' | 'check-only' | 'blocked' | 'failed'
//     | 'unproven'.
// 'unproven' is a masked wrapper exit 0 (pipe/`sh -c` consumer): the runner may have
// passed or failed — the receipt proves NEITHER, so it is never a satisfying kind
// (fail-closed) and never a definite 'failed'. Currency is proven by headSha + baseSha
// + patch-id, not by commit messages or a green check from an older SHA.
const VERDICT_KINDS = new Set(['live-verified', 'test-verified', 'check-only', 'blocked', 'failed', 'unproven']);
const VERDICT_SATISFYING_KINDS = new Set(['test-verified', 'live-verified']);
const MAX_VERDICT_HISTORY = 8;

// One `--evaluate-stop` run asks git the same read-only questions many times (HEAD up to 8x, the content
// fingerprint up to 4x at 4 spawns each: ~31 spawns per stop). Under load that alone exceeded the
// coordinator's evaluator budget, and the stop was reported as an evaluator failure (telemetry: 205+ blocks,
// rising monthly). The memo exists ONLY inside one evaluate-stop process (enabled by runEvaluateStop), which
// never mutates the work tree: same question, same instant, same answer. Receipt capture and every other
// entry point stay unmemoized. A null (git failure) is memoized too: it stays fail-closed.
let gitMemo = null;
function memoGit(key, compute) {
  if (!gitMemo) return compute();
  if (gitMemo.has(key)) return gitMemo.get(key);
  const value = compute();
  gitMemo.set(key, value);
  return value;
}
function gitOutput(args, cwd) { return memoGit(`out\0${cwd}\0${args.join('\0')}`, () => gitOutputRaw(args, cwd)); }
function gitOutputRaw(args, cwd) {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    return String(out).trim() || null;
  } catch {
    return null;
  }
}

// A Bash command may run in a sibling worktree of the session's repo (`cd ../repo-wt && ...`),
// so the session root's fingerprint never moves for work done there. Only a LEADING `cd <dir>`
// that lands in a checkout sharing this repo's git common dir redirects the fingerprint; an
// unrelated repo, a missing dir or any git failure keeps the session root (fail-closed).
// The router stamps CODE_IMPLEMENTATION on every mutating lane, so the read-only valves must
// treat it like an absent kind; MIXED/OPERATIONAL/CONFIGURATION keep their own evidence.
// A stamped CODE_IMPLEMENTATION only opens a valve when the prompt carried no mutation order.
function plainCodeContract(contract, state) {
  if (!contract?.taskKind) return true;
  return contract.taskKind === 'CODE_IMPLEMENTATION'
    && (state?.routingContext?.mutationOrder === false || state?.routingContext?.planOnly === true);
}

function bashWorkspaceScope(command, projectRoot, shellCwd, sessionKey) {
  const here = { root: projectRoot, foreign: false };
  const match = String(command || '').match(/^\s*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|<>$`~]+))\s*(?:&&|;)/);
  // The host reports the shell's cwd: a session that already `cd`-ed into a linked worktree
  // runs bare commands there, with no leading `cd` to parse.
  const cwdDir = typeof shellCwd === 'string' && path.isAbsolute(shellCwd) ? shellCwd : null;
  if ((!match && !cwdDir) || !projectRoot) return here;
  const real = (dir) => { try { return fsSync.realpathSync(dir); } catch { return null; } };
  // The shell stands in the project's own primary checkout and the command moves nowhere: that is `here`.
  if (!match && cwdDir && real(cwdDir) && real(cwdDir) === real(projectRoot) && primaryCheckout(cwdDir) === real(cwdDir)) return here;
  const commonDir = (dir) => {
    const out = gitOutput(['rev-parse', '--git-common-dir'], dir);
    return out ? real(path.resolve(dir, out)) : null;
  };
  const sessionCommon = commonDir(projectRoot);
  // A session outside any git repo has no checkout family to compare against: keep the
  // pre-existing command-text behaviour rather than inventing a foreign verdict.
  if (!sessionCommon) return here;
  const target = real(match ? path.resolve(cwdDir || projectRoot, match[1] || match[2] || match[3]) : cwdDir);
  const top = target ? gitOutput(['rev-parse', '--show-toplevel'], target) : null;
  if (!top || commonDir(target) !== sessionCommon) return { root: projectRoot, foreign: true };
  const topReal = real(top);
  if (!topReal || topReal === real(projectRoot)) return here;
  const bound = readBoundWorktree(projectRoot, cwdDir, sessionKey);
  if (bound && topReal !== bound) return { root: projectRoot, foreign: true };
  return { root: topReal, foreign: false };
}

// A git call that may act on another repository or work tree. Its receipt still counts for the completion gate, but it
// cannot close a mission requirement: anything this cannot read as this project's own tree is "elsewhere".
function gitRunsElsewhere(command, toolInput, shellCwd, projectRoot) {
  const text = String(command || '');
  if (/--git-dir|--work-tree|\bGIT_(?:DIR|WORK_TREE)=/.test(text)) return true;
  const top = (dir) => { try { const out = gitOutput(['rev-parse', '--show-toplevel'], dir); return out ? fsSync.realpathSync(out) : null; } catch { return null; } };
  const home = top(projectRoot);
  let at = typeof shellCwd === 'string' && path.isAbsolute(shellCwd) ? shellCwd : projectRoot;
  if (!home || top(at) !== home) return true;
  for (const key of ['workdir', 'cwd']) if (typeof toolInput?.[key] === 'string' && top(path.resolve(at, toolInput[key])) !== home) return true;
  for (const move of text.matchAll(/(?:(?:^|[;&|\n(])\s*(cd|pushd)|\bgit(?:\s+(?:-c\s+\S+|--no-pager))*\s+-C)(?=\s|$)\s*/g)) {
    const arg = /^(?:"([^"$`\\]*)"|'([^']*)'|([^\s;&|<>$`~()"'\\]+))/.exec(text.slice(move.index + move[0].length));
    const dir = arg ? path.resolve(at, arg[1] ?? arg[2] ?? arg[3]) : null;
    if (!dir || top(dir) !== home) return true;
    if (move[1]) at = dir;
  }
  return false;
}

// Whether every test run in this command was aimed at another repository (`npm --prefix ../x test`, `make -C x test`,
// `cd x`): its pass says nothing about this tree. Only a directory this can read says so: a linked worktree, a submodule,
// a nested folder and a plain directory count as this project, and so does a variable in front of a long-known runner.
const DIR_OPTION = /(?:^|\s)(?:--prefix|--cwd|--dir|--manifest-path|--project-dir|--directory|-C)(?:=|\s+)("[^"]*"|'[^']*'|[^\s"']+)/g;
const REDIRECT = /(?:\d+|&)?(?:>>?\|?|<{1,3})(?:&\d+|&-|\s*(?:"[^"]*"|'[^']*'|[^\s;&|<>()]+))/g;
const RUNNER_WORD = /(?:^|\/)(?:npm|yarn|pnpm|bun|npx|node|deno|jest|vitest|mocha|ava|pytest|python[\d.]*|tox|go|cargo|make|mvnw?|gradlew?|phpunit|rspec|rake|bundle|swift|dotnet|ctest|mix|flutter|dart)$/;
function testRunsElsewhere(command, toolInput, shellCwd, root) {
  const real = (dir) => { try { const full = fsSync.realpathSync(dir); return fsSync.statSync(full).isDirectory() ? full : path.dirname(full); } catch { return null; } };
  // null: git says there is no repository. undefined: git did not finish (timeout, spawn failure), so nothing is known.
  const ask = (dir, flag) => {
    try {
      const out = execFileSync('git', ['rev-parse', flag], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
      return out ? real(path.resolve(dir, out)) : null;
    } catch (error) { return typeof error?.status === 'number' ? null : undefined; }
  };
  const own = real(root);
  if (!own) return false;
  // The primary checkout is read from the file system: an ordinary test run in the project starts no git process.
  const ownTop = primaryCheckout(own) ?? ask(own, '--show-toplevel');
  let ownCommon;
  const under = (dir, base) => dir === base || dir.startsWith(base + path.sep);
  // true: another repository. false: this project. null: cannot be read.
  const outside = (word, from) => {
    const text = String(word).replace(/^["']|["']$/g, '').replace(/^\$\{?(?:CLAUDE_PROJECT_DIR\}?)/, own).replace(/^\$\{?PWD\}?/, from).replace(/^~(?=\/|$)/, os.homedir());
    if (/[$`]/.test(text)) return null;
    const dir = real(path.resolve(from, text));
    if (!dir) return false;
    if (!ownTop) return !under(dir, own);
    if (under(dir, ownTop)) return false;
    const top = ask(dir, '--show-toplevel');
    if (top === undefined) return !under(dir, own); // only the path can still prove it is this project
    if (!top || under(top, ownTop)) return false;
    const common = ask(dir, '--git-common-dir');
    return !common || common !== (ownCommon ??= ask(own, '--git-common-dir'));
  };
  let at = typeof shellCwd === 'string' && path.isAbsolute(shellCwd) ? shellCwd : own;
  for (const key of ['workdir', 'cwd']) if (typeof toolInput?.[key] === 'string') at = path.resolve(at, toolInput[key]);
  let away = outside(at, at);
  const subshells = []; const pushed = [];
  let runs = 0;
  let elsewhere = 0;
  for (const part of String(command || '').replace(REDIRECT, ' ').split(/&&|\|\||[;\n|]/)) {
    const bare = part.replace(/"[^"]*"|'[^']*'|\$\([^()]*\)/g, '');
    for (let n = bare.split('(').length - 1; n > 0; n -= 1) subshells.push({ at, away });
    const step = part.trim().replace(/^[({\s]+/, '').replace(/[)}\s]+$/, '');
    const move = step.match(/^(cd|pushd)\s+("[^"]*"|'[^']*'|\S+)/);
    if (move) {
      if (move[1] === 'pushd') pushed.push({ at, away });
      away = outside(move[2], at);
      at = path.resolve(at, move[2].replace(/^["']|["']$/g, ''));
    } else if (/^popd\b/.test(step)) {
      ({ at, away } = pushed.pop() ?? { at, away });
    } else {
      const found = classifyVerifierCommand(step);
      if (found.any) {
        runs += 1;
        const head = step.split(/\s--(?:\s|$)/)[0];
        const words = head.split(/\s+/);
        const named = [...head.matchAll(DIR_OPTION)].map((m) => m[1]);
        if (/(?:^|\/)gradlew?\s/.test(head)) named.push(...[...head.matchAll(/\s-p\s+(\S+)/g)].map((m) => m[1]));
        if (/(?:^|\/)mvnw?\s/.test(head)) named.push(...[...head.matchAll(/\s(?:-f|--file)\s+(\S+)/g)].map((m) => m[1]));
        const first = words.findIndex((w) => RUNNER_WORD.test(w));
        named.push(...words.filter((w, i) => i > Math.max(0, first) && /^["']?(?:\.\.\/|\/)/.test(w) && !words[i - 1].startsWith('-')));
        const hits = [away, ...named.map((w) => outside(w, at))];
        if (hits.includes(true) || (!found.base && hits.includes(null))) elsewhere += 1;
      }
    }
    for (let n = bare.split(')').length - 1; n > 0 && subshells.length; n -= 1) ({ at, away } = subshells.pop());
  }
  return runs > 0 && runs === elsewhere;
}

// The folder a Bash command was typed in, relative to the project (in a linked worktree: to the same project folder
// inside it). '' is the project root, and also a host that names no folder. `ukit mission verify` compares it, because the same words in another folder are another check.
function runFolder(toolInput, shellCwd, projectRoot, workspaceRoot) {
  let dir = typeof shellCwd === 'string' && path.isAbsolute(shellCwd) ? shellCwd : projectRoot;
  // Only `set` and `export` lines may stand before the `cd`: they move nothing.
  const match = String(toolInput.command || '').match(/^\s*(?:(?:set|export)[ \t]+(?:[^;&|\n<>$`()"']|"[^"\n$`]*"|'[^'\n]*')+(?:;|&&|\n)\s*)*cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|<>$`~]+))\s*(?:&&|;|\n)/);
  const own = [toolInput.cwd, toolInput.workdir].find((value) => typeof value === 'string' && value.trim()); // omp, Codex
  // An absolute `cd` runs in the same place from anywhere, and the text names it.
  if (match && /^(?:~|[\\/]|[A-Za-z]:)/.test(match[1] || match[2] || match[3])) return '';
  if (own) dir = path.resolve(dir, own.replace(/^~(?=$|[\\/])/, () => os.homedir()));
  else if (match) {
    // A host may report the folder the leading `cd` moved to; the command text already carries that move.
    const moved = path.normalize(match[1] || match[2] || match[3]).replace(/[\\/]+$/, '');
    if (!/^\.\.(?=$|[\\/])/.test(moved) && dir.endsWith(`${path.sep}${moved}`)) dir = dir.slice(0, -(moved.length + 1));
  }
  const real = (value) => { try { return fsSync.realpathSync(value); } catch { return path.resolve(value); } };
  // The project need not be the git top level, and `verify` measures from the project.
  const home = real(workspaceRoot) === real(projectRoot) ? real(projectRoot)
    : path.join(real(workspaceRoot), gitOutput(['rev-parse', '--show-prefix'], projectRoot) || '');
  const typed = real(dir);
  // A leading `cd` can lead into another checkout than the one it was typed in; the typed one counts.
  const inHome = !/^\.\.(?=$|[\\/])/.test(path.relative(home, typed));
  return path.relative(match && !inHome ? real(projectRoot) : home, typed).split(path.sep).join('/');
}

// Verifiable Bash-mutation evidence: a Bash command is never a write by itself. It counts
// only when the TRACKED git workspace fingerprint (HEAD + content hash of `git diff HEAD`)
// differs from the one recorded at the previous receipt. Any git failure, timeout or
// oversize diff yields null, and null never creates evidence (fail-closed). Untracked files
// are deliberately excluded: runtime state under .ukit/ would otherwise look like a change.
function workspaceFingerprint(cwd) { return memoGit(`ws\0${cwd}`, () => workspaceFingerprintRaw(cwd)); }
function workspaceFingerprintRaw(cwd) {
  if (!cwd) return null;
  try {
    const run = (args) => execFileSync('git', args, {
      cwd,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 1500,
      maxBuffer: 16 * 1024 * 1024,
    });
    const head = String(run(['rev-parse', 'HEAD'])).trim();
    if (!head) return null;
    const diffHash = crypto.createHash('sha256').update(run(['diff', 'HEAD', '--no-ext-diff'])).digest('hex');
    return `${head.slice(0, 12)}:${diffHash.slice(0, 16)}`;
  } catch {
    return null;
  }
}

// New files git does not track yet: path, size and mtime of everything not ignored, minus agent runtime folders,
// living docs, generated output, process droppings and scratch text. Kept apart from `workspaceFp` (release preflight and
// playbook records compare that one). Null = unknown, and unknown never creates evidence.
const UNTRACKED_NOT_WORK = /^(?:\.ukit|\.claude|\.codex|\.omp|\.agents|\.cache|docs\/memory)\/|(?:^|\/)(?:node_modules|dist|build|out|target|coverage|tmp|__pycache__|\.[\w-]*cache)\/|\.(?:log|txt|out|tmp|pid|pyc|lock|sqlite\w*|db)(?:-\w+)?$/;
const UNTRACKED_MAX = 2000;
function untrackedFingerprint(cwd) {
  if (!cwd) return null;
  return memoGit(`untracked\0${cwd}`, () => {
    try {
      const files = String(execFileSync('git', ['ls-files', '-o', '--exclude-standard', '-z'], {
        cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500, maxBuffer: 4 * 1024 * 1024,
      })).split('\0').filter((p) => p && !fingerprintExcluded(p) && !UNTRACKED_NOT_WORK.test(p)).sort();
      if (files.length > UNTRACKED_MAX) return null;
      const hash = crypto.createHash('sha256');
      for (const p of files) {
        let st = null;
        try { st = fsSync.lstatSync(path.join(cwd, p)); } catch { /* gone meanwhile */ }
        if (st) hash.update(`${p}\0${st.size}\0${st.mtimeMs}\0`);
      }
      return hash.digest('hex').slice(0, 16);
    } catch { return null; }
  });
}

// What the checkout looks like when a request starts. The router stores it with the new task, so the FIRST shell
// command of that task can be credited with the files it wrote (otherwise it would only seed the comparison).
export function captureWorkspaceBaseline(cwd) {
  const fp = workspaceFingerprint(cwd);
  return fp ? { fp, untracked: untrackedFingerprint(cwd) } : null;
}

// Verification currency excludes UKit's mutable receipts/router state and the living
// bookkeeping docs (never test inputs; the project rules REQUIRE agents to update them after
// work, so counting them made every wrap-up edit invalidate a still-valid verdict). Source,
// tests and every other doc stay in the fingerprint.
const VERIFICATION_FINGERPRINT_EXCLUDES = [
  ':(exclude).ukit/storage/**',
  ':(exclude).claude/ukit/skill-router-state.json',
  ':(exclude)docs/WORKLOG.md',
  ':(exclude)docs/STATUS.md',
  ':(exclude)docs/TASKS.md',
  ':(exclude)docs/MEMORY.md',
];

// Content fingerprint: path -> blob map of the WORKING TREE (index blobs, overridden by the real bytes of
// modified/untracked files), bookkeeping excluded. Unlike HEAD+diff it is identical before and after
// committing the same content, so a commit/push of already-verified work does not stale a verdict.
// A read-only git view; null whenever it cannot be proven (no git, oversized, odd paths).
const CONTENT_FP_MAX_HASHED = 5000;
function fingerprintExcluded(file) {
  const p = String(file).replace(/\\/g, '/');
  return p.startsWith('.ukit/storage/') || p === '.claude/ukit/skill-router-state.json'
    || ['docs/WORKLOG.md', 'docs/STATUS.md', 'docs/TASKS.md', 'docs/MEMORY.md'].includes(p);
}

// A write to UKit's own bookkeeping (living docs, runtime state) is housekeeping the project rules
// REQUIRE after every task; it is never the implementation an implementation contract asks for.
// `bash-workspace:` is the prefix of fingerprint-derived Bash write receipts.
function isBookkeepingWrite(file) {
  const p = String(file ?? '').replace(/^bash-workspace:/, '').replace(/\\/g, '/');
  return /(^|\/)docs\/(WORKLOG|STATUS|TASKS|MEMORY)\.md$/.test(p)
    || /(^|\/)\.ukit\/storage\//.test(p)
    || /(^|\/)\.claude\/ukit\/skill-router-state\.json$/.test(p);
}

// A bookkeeping write counts as the requested write only when the user's own request names that file.
function promptNamesBookkeeping(state) {
  const prompt = String(state?.routingContext?.lastExplicitUserPromptText ?? state?.routingContext?.promptText ?? '');
  return /\b(WORKLOG|STATUS|TASKS|MEMORY)\.md\b|\.ukit\/storage|skill-router-state/i.test(prompt);
}

// Per-file form: naming STATUS.md does not make a WORKLOG.md edit the requested write.
function promptNamesBookkeepingFile(state, file) {
  const p = String(file ?? '').replace(/^bash-workspace:/, '').replace(/\\/g, '/');
  const prompt = String(state?.routingContext?.lastExplicitUserPromptText ?? state?.routingContext?.promptText ?? '');
  const doc = p.match(/(?:^|\/)docs\/(WORKLOG|STATUS|TASKS|MEMORY)\.md$/);
  if (doc) return new RegExp(`\\b${doc[1]}\\.md\\b`, 'i').test(prompt);
  return promptNamesBookkeeping(state);
}

// Field #7/#13 (greenfield/brownfield onboarding): a project that declares NO test command
// cannot ever produce a test-verified verdict, so demanding one blocks Stop forever (9Router:
// no package.json, verified with `node --check`). Detection is cheap and conservative —
// any recognizable test surface keeps the strict test-verified requirement.
const NPM_DEFAULT_TEST = /no test specified/i;
const testSurfaceMemo = new Map();
export function projectDeclaresTestCommand(cwd) {
  const root = path.resolve(cwd || process.cwd());
  if (testSurfaceMemo.has(root)) return testSurfaceMemo.get(root);
  const exists = (rel) => { try { return fsSync.existsSync(path.join(root, rel)); } catch { return false; } };
  const read = (rel) => { try { return fsSync.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };
  let found = false;
  const pkgRaw = read('package.json');
  if (pkgRaw) {
    try {
      const scripts = JSON.parse(pkgRaw.replace(/^\uFEFF/, ''))?.scripts || {};
      found = Object.entries(scripts).some(([name, body]) => /^test(?::|$)/.test(name) && !NPM_DEFAULT_TEST.test(String(body)));
    } catch { found = true; } // unreadable manifest: stay strict
  }
  if (!found) {
    found = ['pytest.ini', 'tox.ini', 'conftest.py', 'go.mod', 'Cargo.toml', 'phpunit.xml', 'phpunit.xml.dist', 'build.gradle', 'build.gradle.kts', 'pom.xml', 'mix.exs', 'Gemfile']
      .some(exists)
      || /\[tool\.pytest|\[tool:pytest/.test(read('pyproject.toml') + read('setup.cfg'))
      || /^test\s*:/m.test(read('Makefile'))
      || ['tests', 'test', '__tests__', 'spec'].some((dir) => {
        try { return fsSync.statSync(path.join(root, dir)).isDirectory(); } catch { return false; }
      });
  }
  testSurfaceMemo.set(root, found);
  return found;
}

function contentFingerprint(cwd) { return memoGit(`content\0${cwd}`, () => contentFingerprintRaw(cwd)); }
function contentFingerprintRaw(cwd) {
  if (!cwd) return null;
  try {
    const opts = { cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000, maxBuffer: 64 * 1024 * 1024 };
    const list = (args) => String(execFileSync('git', args, opts)).split('\0').filter(Boolean);
    const blobs = new Map();
    for (const line of list(['ls-files', '-s', '-z'])) {
      const m = line.match(/^\d+ ([0-9a-f]+) \d\t([\s\S]*)$/);
      if (m) blobs.set(m[2], m[1]);
    }
    const toHash = [];
    for (const file of [...list(['ls-files', '-m', '-z']), ...list(['ls-files', '-o', '--exclude-standard', '-z'])]) {
      if (fingerprintExcluded(file)) continue;
      if (/[\n\r]/.test(file)) return null;
      let stat = null;
      try { stat = fsSync.lstatSync(path.resolve(cwd, file)); } catch { /* deleted */ }
      if (stat && (stat.isFile() || stat.isSymbolicLink())) toHash.push(file);
      else blobs.delete(file);
    }
    if (toHash.length > CONTENT_FP_MAX_HASHED) return null;
    if (toHash.length > 0) {
      const hashes = String(execFileSync('git', ['hash-object', '--stdin-paths'], { ...opts, stdio: ['pipe', 'pipe', 'ignore'], input: `${toHash.join('\n')}\n` })).split('\n').filter(Boolean);
      if (hashes.length !== toHash.length) return null;
      toHash.forEach((file, i) => blobs.set(file, hashes[i]));
    }
    const hash = crypto.createHash('sha256');
    for (const file of [...blobs.keys()].filter((f) => !fingerprintExcluded(f)).sort()) hash.update(`${file}\0${blobs.get(file)}\n`);
    return hash.digest('hex');
  } catch { return null; }
}

function verificationDirtyFingerprint(cwd) { return memoGit(`dirty\0${cwd}`, () => verificationDirtyFingerprintRaw(cwd)); }
function verificationDirtyFingerprintRaw(cwd) {
  try {
    const paths = ['.', ...VERIFICATION_FINGERPRINT_EXCLUDES];
    const options = { cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500, maxBuffer: 16 * 1024 * 1024 };
    const diff = execFileSync('git', ['diff', 'HEAD', '--no-ext-diff', '--', ...paths], options);
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', ...paths], options);
    const hash = crypto.createHash('sha256').update(diff);
    let bytes = diff.length + untracked.length;
    for (const file of untracked.toString('utf8').split('\0').filter(Boolean).sort()) {
      const absolute = path.resolve(cwd, file);
      const stat = fsSync.lstatSync(absolute);
      bytes += stat.size;
      if (bytes > options.maxBuffer || (!stat.isFile() && !stat.isSymbolicLink())) return null;
      const content = stat.isSymbolicLink() ? fsSync.readlinkSync(absolute) : fsSync.readFileSync(absolute);
      hash.update(`\0${file}\0`).update(content);
    }
    return hash.digest('hex');
  } catch { return null; }
}

// A workspace delta cannot be attributed to the Bash call that happened to observe it: a
// background process or a subagent may have changed the tree in between. The classifier below
// only ever REMOVES credit — a command it recognises as strictly read-only never receives a
// delta write (the delta is absorbed into the baseline). It never grants credit by itself;
// unrecognised commands are merely eligible, and their write stays tier "inferred".
const READ_ONLY_BASH = new Set([
  'ls', 'cat', 'head', 'tail', 'wc', 'pwd', 'echo', 'printf', 'grep', 'rg', 'cd', 'which',
  'stat', 'file', 'diff', 'sort', 'uniq', 'date', 'env', 'true', 'test', '[', 'basename', 'dirname',
]);
// One command that edits in place and then runs the tests is a verification receipt; its own edit still counts as a
// write when the tree moved, also when the test part failed.
const IN_PLACE_EDIT = /(?:^|[;&|\n]\s*)(?:g?sed|perl|ruby)\s+(?:-\S+\s+)*(?:-[a-zA-Z]*i|--in-place)|(?:^|[;&|\n]\s*)(?:git\s+apply|patch)\s/;
// The same for an inline script that writes a file (node -e / python heredoc) and for `cat > file <<`.
const INLINE_SCRIPT_EDIT = /(?:^|[;&|\n]\s*)(?:(?:node|bun|python3?)\s+(?:-\S+\s+)*(?:-[ec]|-|<<)[\s\S]*?(?:\b(?:writeFile|appendFile)(?:Sync)?\(|\.write_(?:text|bytes)\(|\bopen\([^()\n]*,\s*(?:mode\s*=\s*)?["'][wax])|cat\s+>{1,2}\s*[^\s&|;<]+\s*<<)/;
const READ_ONLY_GIT = new Set(['status', 'diff', 'log', 'show', 'rev-parse', 'ls-files', 'blame', 'describe', 'merge-base']);

function isReadOnlyBashCommand(command) {
  const text = String(command || '').trim();
  if (!text || /[>`]|\$\(|<\(|\btee\b|\s-i\b|--in-place|-exec\b|-delete\b/.test(text)) return false;
  return text.split(/&&|\|\||;|\||&|\n/).every((segment) => {
    const words = segment.trim().split(/\s+/).filter(Boolean);
    while (words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0])) words.shift();
    if (words.length === 0) return false;
    // An option that names an output file / sets state makes an otherwise read-only tool mutate.
    if (words.some((w) => /^--(?:output|set)(?:=|$)/.test(w) || (words[0] === 'sort' && /^-[a-zA-Z]*o/.test(w)) || (words[0] === 'date' && /^-[a-zA-Z]*s/.test(w)))) return false;
    // `env` only prints the environment when it wraps no command.
    if (words[0] === 'env' && words.length > 1) return false;
    if (words[0] === 'git') return READ_ONLY_GIT.has(words.find((w, i) => i > 0 && !w.startsWith('-')) || '');
    return READ_ONLY_BASH.has(words[0]);
  });
}

// A diff whose changed paths are all tests/docs/lint-format config is
// stale-but-recoverable: one rebuild at current head restores currency.
const RECOVERABLE_DIFF_PATH = /(^|\/)(docs\/|[^/]*\.md$)|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)(tests?|specs?|__tests__)\/|(?:^|\/)\.?eslint|\.prettierrc|biome\.json|\.editorconfig|tsconfig.*\.json$/i;

function isRecoverableDiffPath(filePath) {
  return RECOVERABLE_DIFF_PATH.test(String(filePath || '').replace(/\\/g, '/'));
}

// `git diff` names changed files in `diff --git a/<old> b/<new>` headers — parse them
// instead of spending a third git call on --name-only.
// A patch this file parses: the user's colour, prefix and external-diff settings must not reshape it.
function plainDiff(range, cwd) { return gitOutput(['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', range], cwd); }

function diffChangedPaths(diffText) {
  const paths = new Set();
  for (const line of String(diffText || '').split('\n')) {
    const match = line.match(/^diff --git a\/(.+) b\/(.+)$/);
    if (match) {
      paths.add(match[1]);
      paths.add(match[2]);
    }
  }
  return [...paths];
}

function gitPatchId(diffText) {
  if (!diffText) return null;
  try {
    const out = execFileSync('git', ['patch-id', '--stable'], {
      input: diffText,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 5000,
    });
    return String(out).trim().split(/\s+/)[0] || null;
  } catch {
    return null;
  }
}

// SPEC §2.2 — is this verdict still valid at the current head?
// Returns { status, current, headSha } where status is one of:
//   'current' | 'stale' | 'stale-recoverable' | 'untracked' (no git / no sha data).
// `reason` names WHY a stale verdict is stale: 'workspace-changed' (same HEAD, tracked/untracked
// content differs from what was verified) vs 'head-moved'.
// Cost: rev-parse plus a bounded diff/untracked snapshot for new verdicts;
// when head moved, the existing diff/patch-id comparison also applies.
export function verdictCurrent(verdict, { cwd = process.cwd() } = {}) {
  if (!verdict || typeof verdict !== 'object') {
    return { status: 'untracked', current: false, headSha: null };
  }
  if (verdict.workspaceRoot) {
    // Verified inside a sibling checkout: judge currency there. A checkout that has since been
    // removed proves nothing — stale, never fail-open.
    if (!fsSync.existsSync(verdict.workspaceRoot)) {
      return { status: 'stale', current: false, headSha: null };
    }
    cwd = verdict.workspaceRoot;
  }
  const currentHead = gitOutput(['rev-parse', 'HEAD'], cwd);
  if (verdict.contentFp && verdict.dirtyFp && contentFingerprint(cwd) === verdict.contentFp) {
    // Same verified content (e.g. the verified work was committed/pushed since): still current.
    return { status: 'current', current: true, headSha: currentHead };
  }
  if (verdict.headSha && Object.hasOwn(verdict, 'dirtyFp') && (!verdict.dirtyFp || verificationDirtyFingerprint(cwd) !== verdict.dirtyFp)) {
    return { status: 'stale', current: false, headSha: currentHead, reason: 'workspace-changed' };
  }
  if (!currentHead) {
    // No git repo (or git unavailable): currency cannot be proven either way —
    // null-safe per spec non-goals; do not invent staleness on lanes without git.
    return { status: 'untracked', current: true, headSha: null };
  }
  if (!verdict.headSha) {
    return { status: 'untracked', current: true, headSha: currentHead };
  }
  if (verdict.headSha === currentHead) {
    return { status: 'current', current: true, headSha: currentHead };
  }
  // Head moved. With no base/patch-id recorded there is nothing to compare — stale.
  if (!verdict.baseSha || !verdict.patchId) {
    return { status: 'stale', current: false, headSha: currentHead, reason: 'head-moved' };
  }
  const diff = plainDiff(`${verdict.baseSha}..${currentHead}`, cwd);
  const patchId = gitPatchId(diff);
  if (patchId && patchId === verdict.patchId) {
    // Rebase/reorder only — same patch, still current.
    return { status: 'current', current: true, headSha: currentHead };
  }
  // Recoverability is judged on the delta SINCE the verdict (headSha..HEAD): when
  // only tests/docs/lint-config moved, one rebuild at current head restores currency.
  const delta = plainDiff(`${verdict.headSha}..${currentHead}`, cwd);
  const changed = diffChangedPaths(delta);
  if (changed.length > 0 && changed.every(isRecoverableDiffPath)) {
    return { status: 'stale-recoverable', current: false, headSha: currentHead };
  }
  return { status: 'stale', current: false, headSha: currentHead };
}

// Mint the verdict record for a verification receipt. Explicit payload fields win
// (a hook or subagent can attest its own kind/verifier); otherwise the kind is
// derived from the command shape — test runners prove `test-verified`, a run that
// only type-checks/lints is honestly `check-only`.
// Package-script gates that actually execute tests: `test`, `test:<suite>` and the
// project's `release:verify` gate. Static-check / fixture-mutating variants
// (`test:types`, `test:lint`, `test:update-snapshots`, `test:watch`, ...) stay check-only.
const NON_TEST_SCRIPT_SUFFIX = /(?:^|:)(?:types?|typecheck|tsc|lint|format|fmt|snapshots?|update[\w-]*|watch|coverage-?report|clean|setup|fixtures?)(?::|$)/i;

function isTestGateCommand(command) {
  return classifyVerifierCommand(command).test;
}

function mintVerificationVerdict(receipt, payload, projectRoot, sessionRoot = projectRoot) {
  const supplied = payload?.verdict && typeof payload.verdict === 'object' ? payload.verdict : {};
  const cwd = projectRoot || payload?.cwd || process.cwd();
  const headSha = supplied.headSha || gitOutput(['rev-parse', 'HEAD'], cwd);
  const baseSha = supplied.baseSha !== undefined
    ? supplied.baseSha
    : (headSha ? gitOutput(['merge-base', 'HEAD', '@{upstream}'], cwd) : null);
  let patchId = supplied.patchId || null;
  if (!patchId && headSha && baseSha) {
    patchId = gitPatchId(plainDiff(`${baseSha}..${headSha}`, cwd));
  }
  let kind = supplied.kind;
  if (!VERDICT_KINDS.has(kind)) {
    // A masked wrapper exit 0 proves the runner's status neither way: its own kind,
    // never 'failed' (the runner may have passed) and never a satisfying kind.
    if (receipt.exitStatusUnproven === true) kind = 'unproven';
    else if (receipt.success !== true) kind = 'failed';
    else kind = receipt.ownerCheck || isTestGateCommand(receipt.command) ? 'test-verified' : 'check-only';
  }
  return {
    kind,
    // The sibling checkout the verification ran in (absent for the session root): currency is
    // judged against THAT checkout's HEAD, never the session root's.
    ...(sessionRoot && projectRoot !== sessionRoot ? { workspaceRoot: projectRoot } : {}),
    evidence: supplied.evidence || receipt.command || null,
    verifier: supplied.verifier || 'self',
    headSha: headSha || null,
    baseSha: baseSha || null,
    patchId,
    ...(headSha ? { dirtyFp: verificationDirtyFingerprint(cwd), contentFp: contentFingerprint(cwd) } : {}),
    ts: supplied.ts || new Date().toISOString(),
  };
}

/**
 * Target-aware matching between a receipt's file and a routed expected file. Both sides
 * may disagree about absolute vs relative spelling (hook payloads carry absolute paths,
 * the router carries repo-relative ones), so exact equality, path-suffix, and bare-name
 * matches all count.
 */
function fileMatchesExpected(receiptFile, expectedFile) {
  if (!receiptFile || !expectedFile) return false;
  const receipt = String(receiptFile).replace(/\\/g, '/').replace(/^\.\//, '');
  const expected = String(expectedFile).replace(/\\/g, '/').replace(/^\.\//, '');
  if (receipt === expected) return true;
  if (receipt.endsWith(`/${expected}`) || expected.endsWith(`/${receipt}`)) return true;
  if (!expected.includes('/')) {
    const base = receipt.split('/').pop();
    return base === expected;
  }
  return false;
}

// Piping a verification command into a read-only consumer (`yarn test 2>&1 | tail -6`) is
// the standard idiom for trimming output. The FIRST pipe segment is still the planned
// verification, so it may mint targeted evidence — but only when every later segment is a
// benign text consumer. Anything that can reinterpret or execute output (sh, xargs, tee)
// keeps the receipt broad.
const BENIGN_OUTPUT_CONSUMERS = new Set([
  'tail', 'head', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'sed', 'cat',
  'awk', 'cut', 'wc', 'sort', 'uniq', 'tr', 'nl',
]);

function isBenignOutputConsumer(segment) {
  const firstWord = String(segment || '').trim().split(/\s+/)[0] || '';
  return BENIGN_OUTPUT_CONSUMERS.has(firstWord);
}

function terminalShellCommandUnit(command) {
  const text = String(command || '').trim();
  if (!text) return null;

  let quote = null;
  let escaped = false;
  let pipeBuffer = '';
  let currentPipes = [];
  const segments = [];

  const closePipe = () => {
    const trimmed = pipeBuffer.trim();
    if (!trimmed) return null;
    currentPipes.push(trimmed);
    pipeBuffer = '';
    return trimmed;
  };
  const closeSegment = () => {
    if (!closePipe()) return false;
    segments.push(currentPipes);
    currentPipes = [];
    return true;
  };
  // Redirections (`> file`, `2>&1`, `>> x`, `&> y`, `< in`) modify the current command's
  // streams; they are consumed so the fd digits/paths do not corrupt the unit text.
  const skipRedirectionTarget = (index) => {
    let next = index;
    while (next < text.length && /\s/.test(text[next])) next += 1;
    while (
      next < text.length
      && !/\s/.test(text[next])
      && !'&|;()<>`\n\r'.includes(text[next])
    ) next += 1;
    return next;
  };
  // A redirection's leading IO number (`2>&1`, `2> err.log`, `3< in`) belongs to the stream
  // operator, not to the command: drop a trailing digit run ONLY when it is the whole
  // current shell word (preceded by whitespace or the start of the buffer). The scanner
  // only reaches redirections outside quotes, so a quoted literal (`-t "2" > out`) ends in
  // a quote character and is never stripped; an ordinary numeric argument separated from
  // the operator by whitespace (`--testTimeout 2 > out`, `-n 2 > out`) keeps its digits.
  const stripIoNumber = () => {
    let end = pipeBuffer.length;
    while (end > 0 && /\d/.test(pipeBuffer[end - 1])) end -= 1;
    if (end === pipeBuffer.length || (end > 0 && !/\s/.test(pipeBuffer[end - 1]))) return;
    pipeBuffer = pipeBuffer.slice(0, end);
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (escaped) {
      escaped = false;
      pipeBuffer += char;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      pipeBuffer += char;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      pipeBuffer += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      pipeBuffer += char;
      continue;
    }

    // This deliberately recognizes only simple top-level `&&` chains and pipes into
    // benign consumers. Other shell control/grouping syntax can mask a terminal
    // command's status, so it must remain broad rather than targeted evidence.
    if (char === ';' || char === '`' || char === '(' || char === ')' || char === '\n' || char === '\r') {
      return null;
    }
    if (char === '$' && text[index + 1] === '(') return null;
    if (char === '>' || char === '<') {
      stripIoNumber();
      let next = index + 1;
      if (text[next] === '>' && char === '>') next += 1;
      if (text[next] === '&') next += 1;
      index = skipRedirectionTarget(next) - 1;
      continue;
    }
    if (char === '&' && text[index + 1] === '>') {
      let next = index + 2;
      if (text[next] === '>') next += 1;
      index = skipRedirectionTarget(next) - 1;
      continue;
    }
    if (char === '|') {
      if (text[index + 1] === '|') return null;
      if (!closePipe()) return null;
      continue;
    }
    if (char === '&') {
      if (text[index + 1] !== '&') return null;
      if (!closeSegment()) return null;
      index += 1;
      continue;
    }
    pipeBuffer += char;
  }

  if (quote || escaped) return null;
  if (!closeSegment()) return null;

  const terminalSegment = segments[segments.length - 1];
  if (terminalSegment.length > 1) {
    const consumers = terminalSegment.slice(1);
    if (!consumers.every((consumer) => isBenignOutputConsumer(consumer))) {
      return null;
    }
  }
  return terminalSegment[0];
}

function matchesRoutedCommand(command, routedCommand) {
  const receipt = terminalShellCommandUnit(command);
  const routed = String(routedCommand || '').trim();
  if (!receipt || !routed) return false;
  // Prefix match must end on a word boundary: `yarn test` is not `yarn test:e2e`, `a.test.js` is not `a.test.js2`.
  const extends_ = (longer, shorter) => longer === shorter || (longer.startsWith(shorter) && /\s/.test(longer[shorter.length]));
  // A receipt SHORTER than the routed command is the broader run (`yarn vitest run` vs a routed single file) — never targeted.
  return extends_(receipt, routed);
}

function routedVerificationCommands(routeSummary = {}) {
  const preferred = Array.isArray(routeSummary?.preferredOrder) ? routeSummary.preferredOrder : [];
  const primary = Array.isArray(routeSummary?.primaryCommands) ? routeSummary.primaryCommands : [];
  return preferred.length > 0 ? preferred : primary;
}

function appendReceipt(receipts, receipt) {
  return [...(receipts || []), compactReceipt(receipt)].slice(-MAX_RECEIPTS);
}

// TASK-026: monotone request-scoped progress bank; receipt-window eviction must never
// turn replayed writes/verifications into new progress. Hashed keys never evict within
// a request; reads never count. Derived from ledger alone, including journal replay.
const EVIDENCE_BANK_KEY_LENGTH = 16;
const BANK_FIELDS = { write: 'bankedWrites', verification: 'bankedVerifications' };

function evidenceBankKey(target) {
  return crypto.createHash('sha256').update(String(target)).digest('hex').slice(0, EVIDENCE_BANK_KEY_LENGTH);
}

function bankedEvidenceTarget(receipt) {
  if (!receipt || receipt.success !== true) return null;
  if (receipt.kind === 'write') return receipt.file ? String(receipt.file) : null;
  if (receipt.kind === 'verification') {
    return receipt.command ? (terminalShellCommandUnit(receipt.command) || String(receipt.command)) : null;
  }
  return null;
}

function seedBankFromReceipts(ledger = {}, field) {
  const bank = {};
  const receipts = Array.isArray(ledger?.receipts) ? ledger.receipts : [];
  for (const receipt of receipts) {
    const target = bankedEvidenceTarget(receipt);
    if (!target || BANK_FIELDS[receipt.kind] !== field) continue;
    bank[evidenceBankKey(target)] = true;
  }
  return bank;
}

// A ledger written before the bank existed is migrated from the receipt window it still
// carries: an in-flight run must not re-count already-seen evidence as new progress.
function evidenceBank(ledger = {}, field) {
  const bank = ledger?.[field];
  if (bank && typeof bank === 'object' && !Array.isArray(bank)) return bank;
  return seedBankFromReceipts(ledger, field);
}

// Returns the next bank when `target` is genuinely NEW, or null when it is already banked
// (a replay — never progress).
function bankEvidence(ledger, field, target) {
  const bank = evidenceBank(ledger, field);
  const key = evidenceBankKey(target);
  if (bank[key] === true) return null;
  return { ...bank, [key]: true };
}

function progressDigest(ledger = {}) {
  return crypto.createHash('sha256')
    .update(JSON.stringify({
      writes: Object.keys(evidenceBank(ledger, 'bankedWrites')).sort(),
      verifications: Object.keys(evidenceBank(ledger, 'bankedVerifications')).sort(),
    }))
    .digest('hex');
}

// A re-key within the same logical request must not drop the evidence the request
// already produced — that turned one finished task into a cap-exhausted forced stop.
// A genuinely different prompt keeps a clean slate so old work never satisfies a new
// request's completion gate.
function carriedEvidenceLedger(fresh, current) {
  if (!current || (fresh.taskInstanceId || current.taskInstanceId
    ? !fresh.taskInstanceId || fresh.taskInstanceId !== current.taskInstanceId
    : !fresh.promptKey || !current.promptKey || current.promptKey !== fresh.promptKey)) {
    return fresh;
  }
  return {
    ...fresh,
    taskStartedAt: Number.isFinite(current.taskStartedAt) ? current.taskStartedAt : (fresh.taskStartedAt ?? null),
    // The task-scoped clock and per-job/pointer markers belong to the same request: a re-key that
    // restarted startedAt made pendingAsyncAgent() ignore an agent launched before the re-key, and
    // dropping waitReleasedFor re-released WAIT for a job already released once.
    startedAt: Number.isFinite(current.startedAt) ? current.startedAt : fresh.startedAt,
    waitReleasedFor: current.waitReleasedFor || fresh.waitReleasedFor || undefined,
    resumableRun: current.resumableRun || fresh.resumableRun || undefined,
    stopProgressFingerprint: current.stopProgressFingerprint || fresh.stopProgressFingerprint || undefined,
    releasePreflight: current.releasePreflight || fresh.releasePreflight || undefined,
    lastContinuationAt: Math.max(Number(fresh.lastContinuationAt || 0), Number(current.lastContinuationAt || 0)) || undefined,
    ...(current.scopeRef ? { scopeRef: current.scopeRef } : {}),
    ...(current.priorScopes ? { priorScopes: current.priorScopes } : {}),
    parentSessionId: current.parentSessionId || fresh.parentSessionId || null,
    taskPrompt: current.taskPrompt || fresh.taskPrompt || null,
    operationBank: current.operationBank || {},
    receiptSequence: current.receiptSequence || 0,
    sourceSucceeded: fresh.sourceSucceeded || current.sourceSucceeded === true,
    stateObserved: fresh.stateObserved === true || current.stateObserved === true,
    stateProof: mergeStateProof(fresh.stateProof, current.stateProof),
    // targeted-verification evidence (2.3.0) must survive the same re-key carry as the
    // coarse flags, or the stricter gates re-demand evidence mid-request — the exact
    // stall this carry exists to prevent.
    targetedVerificationSucceeded: fresh.targetedVerificationSucceeded
      || current.targetedVerificationSucceeded === true,
    sourceFiles: [...new Set([...(current.sourceFiles || []), ...(fresh.sourceFiles || [])])]
      .slice(-MAX_SOURCE_FILES),
    // Workspace baseline for Bash-mutation attribution: same-prompt re-keys keep it (the router
    // re-keys on every tool call); a different prompt returns `fresh` above and re-seeds.
    workspaceFp: current.workspaceFp || fresh.workspaceFp || null,
    workspaceUntracked: current.workspaceUntracked || fresh.workspaceUntracked || null,
    workspaceFps: { ...(current.workspaceFps || {}), ...(fresh.workspaceFps || {}) },
    inferredWrite: fresh.inferredWrite === true || current.inferredWrite === true,
    directWrite: fresh.directWrite === true || current.directWrite === true,
    writeAttempted: fresh.writeAttempted || current.writeAttempted === true,
    writeSucceeded: fresh.writeSucceeded || current.writeSucceeded === true,
    // undefined (a ledger written before this field existed) keeps the legacy any-write behavior.
    conditionalRuntimeWrite: fresh.conditionalRuntimeWrite === true || current.conditionalRuntimeWrite === true,
    substantiveWrite: fresh.substantiveWrite === true || current.substantiveWrite === true
      ? true
      : (current.substantiveWrite === undefined && current.writeSucceeded === true ? undefined : false),
    verificationAttempted: fresh.verificationAttempted || current.verificationAttempted === true,
    verificationSucceeded: fresh.verificationSucceeded || current.verificationSucceeded === true,
    lightProof: Math.max(fresh.lightProof?.editSeq || 0, fresh.lightProof?.checkSeq || 0, fresh.lightProof?.failSeq || 0) >= Math.max(current.lightProof?.editSeq || 0, current.lightProof?.checkSeq || 0, current.lightProof?.failSeq || 0)
      ? (fresh.lightProof || current.lightProof || null) : current.lightProof,
    verificationFailed: fresh.verificationFailed || current.verificationFailed === true,
    // Typed verdicts belong to the same logical request: a re-key must keep the latest
    // verdict and its history or the gate would re-demand verification mid-request.
    verdict: fresh.verdict || current.verdict || null,
    verdictHistory: [...(current.verdictHistory || []), ...(fresh.verdictHistory || [])]
      .slice(-MAX_VERDICT_HISTORY),
    receipts: [...(current.receipts || [])].slice(-MAX_RECEIPTS),
    // The continuation budget belongs to the same logical request (promptKey), so a re-key
    // must keep counting toward the cap. Resetting it here made the cap unreachable and the
    // Stop gate loop forever on harnesses without a stop_hook_active valve.
    continuationCount: Math.max(Number(fresh.continuationCount || 0), Number(current.continuationCount || 0)),
    // The vibecode liveness breaker (TASK-026) belongs to the same logical request: a
    // same-prompt re-key must keep the no-progress streak, or a re-key mid-loop would
    // grant a fresh escape budget. A genuinely different prompt returns `fresh` above,
    // which starts the breaker at zero.
    noProgressCount: Math.max(Number(fresh.noProgressCount || 0), Number(current.noProgressCount || 0)),
    lastProgressDigest: current.lastProgressDigest || fresh.lastProgressDigest || null,
    // The evidence bank is monotone and request-scoped, so a same-prompt re-key must keep
    // it: dropping it would let every already-banked target count as NEW progress again.
    bankedWrites: { ...evidenceBank(current, 'bankedWrites'), ...evidenceBank(fresh, 'bankedWrites') },
    bankedVerifications: {
      ...evidenceBank(current, 'bankedVerifications'),
      ...evidenceBank(fresh, 'bankedVerifications'),
    },
    continuationRequestKey: current.continuationRequestKey || fresh.continuationRequestKey || null,
    notified: fresh.notified === true || current.notified === true,
    // Finite-handback markers are task-keyed (marker.task) and survive same-task re-keys.
    lastBlockState: current.lastBlockState || fresh.lastBlockState || null,
    handback: current.handback || fresh.handback || null,
    // Verification-loop tracking and any minted blocker belong to the same logical request
    // too — dropping a blocker on re-key would resume the exact loop it recorded.
    failedVerificationStreak: current.failedVerificationStreak || null,
    playbookId: fresh.playbookId || current.playbookId || null,
    playbookReason: fresh.playbookReason || current.playbookReason || null,
    taskType: fresh.taskType || current.taskType || null,
    playbookTrace: current.playbookTrace || fresh.playbookTrace || null,
    // The bug-fix floor bank is monotone request-scoped evidence — a same-prompt
    // re-key must keep it or the gate would re-demand repro receipts mid-request.
    bugFixFloor: current.bugFixFloor || fresh.bugFixFloor || null,
    // TASK-008: the playbook-finding bank is request-scoped like the floor —
    // a same-prompt re-key must keep the latest per-class statuses.
    playbookFindings: current.playbookFindings || fresh.playbookFindings || null,
    // Round 5: the delegated-run state is request-scoped like the floor (this carry is
    // reached only for the SAME taskInstanceId / promptKey — never across tasks).
    playbookRun: current.playbookRun || fresh.playbookRun || null,
    delegationViolations: current.delegationViolations || fresh.delegationViolations || null,
    verificationFailureCounts: current.verificationFailureCounts || {},
    blocker: current.blocker || null,
    // Journal bookkeeping belongs to the file, not the request: the dedupe memory must
    // survive a re-key or replayed journal events would be applied twice (TASK-027).
    // Outcome-emit dedupe rides the same request carry — a same-prompt re-key
    // must not re-emit an INTERRUPTED record it already wrote.
    outcomes: [...(current.outcomes || []), ...(fresh.outcomes || [])].slice(-MAX_LEDGER_OUTCOMES),
    journalSeen: current.journalSeen || [],
    journalQuarantined: current.journalQuarantined || 0,
    lastJournalQuarantineAt: current.lastJournalQuarantineAt || null,
  };
}

// The router rebuilds requestKey per tool call (commandText/targetFile are part of the
// key), so requestKey changes mid-request on every verification command — and a subagent's
// Edit can additionally re-classify executionMode/taskType for the same user prompt. The
// logical request identity is therefore the prompt text alone: hash it so completion
// evidence survives any re-key/re-route within one request without leaking across requests.
// States with no recorded prompt text get no identity and never carry evidence.
function evidencePromptKey(routeState) {
  const promptText = String(authoritativePromptText(routeState) || '').trim();
  if (!promptText) return null;
  return `prompt-${crypto.createHash('sha256').update(promptText).digest('hex').slice(0, 20)}`;
}
export { evidencePromptKey };

// Episode spool (3.5.1): when a task's ledger is replaced by a different task, the outgoing
// task's compact episode inputs are appended to `<ledger>.episodes` (bounded, async, advisory).
// The store write stays in the CLI/SessionEnd/backfill consumer (src/core/memory/episodes.js).
const EPISODE_SPOOL_MAX = 32;
function boundedPrompt(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240) || null;
}
async function spoolOutgoingEpisode(target, current, next) {
  try {
    if (!current?.taskInstanceId || current.taskInstanceId === next?.taskInstanceId
      || next?.adoptedFrom === current.taskInstanceId) return;
    const receipts = Array.isArray(current.receipts) ? current.receipts : [];
    const writes = receipts.filter((r) => r?.kind === 'write' && r.success === true && typeof r.file === 'string');
    if (writes.length === 0 && current.writeSucceeded !== true) return;
    const lastVerification = receipts.filter((r) => r?.kind === 'verification').slice(-1);
    const compact = [...writes.slice(-12), ...lastVerification].map((r) => ({
      kind: r.kind,
      success: r.success === true,
      ...(typeof r.file === 'string' ? { file: r.file.slice(0, 300) } : {}),
      ...(typeof r.command === 'string' ? { command: r.command.slice(0, 300) } : {}),
    }));
    const spoolPath = `${target}.episodes`;
    const list = await readJson(spoolPath, []);
    const kept = (Array.isArray(list) ? list : []).filter((e) => e?.taskInstanceId !== current.taskInstanceId);
    kept.push({
      sessionKey: current.sessionKey,
      sessionId: current.sessionId || null,
      taskInstanceId: current.taskInstanceId,
      taskPrompt: boundedPrompt(current.taskPrompt),
      startedAt: current.taskStartedAt ?? null,
      endedAt: Date.now(),
      writeSucceeded: true,
      verificationAttempted: current.verificationAttempted === true || lastVerification.length > 0,
      verificationSucceeded: current.verificationSucceeded === true,
      blocker: current.blocker ? String(current.blocker.reason || current.blocker.code || current.blocker).slice(0, 80) : null,
      receipts: compact,
    });
    await writeJsonAtomic(spoolPath, kept.slice(-EPISODE_SPOOL_MAX));
  } catch { /* advisory: a spool failure never changes the ledger event */ }
}

function freshLedger(payload, routeState, harness) {
  return {
    version: LEDGER_VERSION,
    taskPrompt: boundedPrompt(authoritativePromptText(routeState)),
    sessionKey: sessionIdentity(payload),
    sessionId: payload.session_id || payload.sessionId || null,
    transcriptPath: payload.transcript_path || payload.transcriptPath || null,
    parentSessionId: typeof payload.ukit_parent_session_id === 'string' && payload.ukit_parent_session_id
      ? safeSegment(payload.ukit_parent_session_id) : null,
    harness,
    requestKey: routeState?.requestKey || null,
    promptKey: evidencePromptKey(routeState),
    taskInstanceId: routeState?.taskInstanceId || null,
    routeFingerprint: routeState?.fingerprint || null,
    // TASK-009 (BL-011): the routed playbook rides the ledger so the bug-fix
    // completion floor can classify repro receipts at apply time — including
    // journaled replays, where no route state is passed.
    playbookId: routeState?.routeSummary?.playbookId || null,
    // Bug-fix completion floor bank: monotone, request-scoped, never evicted by
    // the receipt window. null until the first floor receipt lands.
    bugFixFloor: null,
    // TASK-008 (BL-010): latest-per-class playbook-finding statuses, banked
    // outside the evictable receipt window.
    playbookFindings: null,
    // Playbook trace bookkeeping: the routed selection reason, the route's
    // proportionality signal, and the derived bounded step trace (persisted at
    // receipt-apply time). null until a playbook is routed.
    playbookReason: null,
    taskType: null,
    playbookTrace: null,
    sourceSucceeded: false,
    stateObserved: false,
    stateProof: null,
    sourceFiles: [],
    writeAttempted: false,
    writeSucceeded: false,
    substantiveWrite: false,
    verificationAttempted: false,
    verificationSucceeded: false,
    verificationFailed: false,
    receipts: [],
    ...(routeState?.workspaceBaseline?.fp && routeState.workspaceBaseline.taskInstanceId === routeState.taskInstanceId
      ? { workspaceFp: routeState.workspaceBaseline.fp, workspaceUntracked: routeState.workspaceBaseline.untracked || null } : {}),
    receiptSequence: 0,
    operationBank: {},
    blocker: null,
    verdict: null,
    verdictHistory: [],
    continuationCount: 0,
    noProgressCount: 0,
    lastProgressDigest: null,
    // Monotone verifiable-progress bank (TASK-026 fix round 1): request-scoped, never
    // evicted, so replaying banked evidence can never look like new progress.
    bankedWrites: {},
    bankedVerifications: {},
    notified: false,
    // TASK-005 (FR-005): OutcomeRecord dedupe ledger ({verdict, runKey, at}).
    // Emitted-once for INTERRUPTED survives re-keys via carriedEvidenceLedger.
    outcomes: [],
    startedAt: Date.now(),
    taskStartedAt: Date.now(),
    updatedAt: Date.now(),
  };
}

// TASK-027: fail-closed ledger lock. Acquired: reconcile journal by eventId, apply,
// atomically commit within caller deadline. Expired/aborted: never touch main ledger;
// append once to route-scoped JSONL. Session ownership, record/quarantine/seen caps,
// single O_APPEND records and torn-line quarantine bound replay. Whitelisted receipt
// metadata only: never prompt bodies or tool output.
const JOURNAL_VERSION = 1;
const MAX_JOURNAL_SEEN = 64;
const MAX_JOURNAL_RECORDS = 128;
const MAX_JOURNAL_QUARANTINE_LINES = 32;
const LEDGER_EVENT_TYPES = new Set(['receipt', 'continuation', 'notified', 'stop-progress', 'resumable-run', 'wait-released', 'handback']);
// Per-task state markers for the finite handback: `lastBlockState` = state fingerprint at the last BLOCK,
// `handback` = state fingerprint whose single handback was delivered. Both are keyed to the task.
function stateMarker(event) {
  const ok = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;
  return ok(event?.stateFp) && ok(event?.taskKey) ? { task: event.taskKey, fp: event.stateFp, ...(event.opOnly === true ? { op: true } : {}) } : null;
}
function applyHandbackToLedger(ledger, event) {
  const marker = stateMarker(event);
  return marker ? { ...ledger, handback: marker, updatedAt: Date.now() } : ledger;
}
const MAX_WAIT_RELEASES = 8;
function applyWaitReleased(ledger, event) {
  const id = typeof event?.jobId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(event.jobId) ? event.jobId : null;
  if (!id) return ledger;
  const prior = Array.isArray(ledger.waitReleasedFor) ? ledger.waitReleasedFor : [];
  return prior.includes(id) ? ledger : { ...ledger, waitReleasedFor: [...prior, id].slice(-MAX_WAIT_RELEASES), updatedAt: Date.now() };
}
const RECEIPT_KINDS = new Set(['source', 'state', 'write', 'verification', 'playbook-finding', 'workspace', 'operation', 'handback', 'review']);

function journalPathFor(target) {
  return `${target}.journal`;
}

function journalQuarantinePathFor(target) {
  return `${journalPathFor(target)}.quarantine`;
}

// F-4: the continuation counter is STATE, not a journal row. When the journal is
// full (or its lock unavailable) a continuation/notified event used to be rejected
// outright, so MAX_CONTINUATIONS fired several bounces late — or never while the
// ledger lock stayed contended. Rejected counter events land in this small sidecar
// instead; readExecutionLedger merges it into the view every evaluator sees, and
// the next committed ledger write folds it in and removes it.
function continuationSidecarPathFor(target) {
  return `${target}.continuations.json`;
}

// Overlay sidecar counter state onto the ledger when the sidecar is newer than the
// ledger's last continuation. A sidecar at or behind the ledger is already folded
// (or written for a superseded request) and is ignored — never double-counted.
// When the main file is absent the sidecar IS the counter state: returning null
// hid every tick from evaluators and the next committed write deleted the sidecar
// unread, so the cap fired late. A sidecar without counter state still yields null
// — the no-ledger contract is preserved.
async function mergeContinuationSidecar(ledger, target) {
  let sidecar = null;
  try {
    sidecar = JSON.parse(await fs.readFile(continuationSidecarPathFor(target), 'utf8'));
  } catch {
    return ledger;
  }
  if (!sidecar || typeof sidecar !== 'object') return ledger;
  if (ledger && (ledger.taskInstanceId || sidecar.taskInstanceId)
    && (!ledger.taskInstanceId || ledger.taskInstanceId !== sidecar.taskInstanceId)) return ledger;
  const sidecarAt = Number(sidecar.lastContinuationAt) || 0;
  if (!ledger) {
    const hasState = sidecarAt > 0
      || Number(sidecar.continuationCount) > 0
      || sidecar.notified === true;
    if (!hasState) return null;
    return {
      requestKey: sidecar.requestKey ?? null,
      taskInstanceId: sidecar.taskInstanceId || null,
      promptKey: sidecar.promptKey ?? null,
      continuationRequestKey: sidecar.requestKey ?? null,
      continuationCount: Number(sidecar.continuationCount) || 0,
      noProgressCount: Number(sidecar.noProgressCount) || 0,
      lastProgressDigest: sidecar.lastProgressDigest ?? null,
      notified: sidecar.notified === true,
      lastBlockState: sidecar.lastBlockState ?? null,
      lastContinuationAt: sidecarAt,
      updatedAt: Number(sidecar.updatedAt) || sidecarAt,
    };
  }
  const ledgerAt = Number(ledger.lastContinuationAt) || 0;
  if (!(sidecarAt > ledgerAt)) return ledger;
  return {
    ...ledger,
    continuationCount: Number(sidecar.continuationCount) || 0,
    noProgressCount: Number(sidecar.noProgressCount) || 0,
    continuationRequestKey: sidecar.requestKey ?? ledger.continuationRequestKey ?? null,
    lastProgressDigest: sidecar.lastProgressDigest ?? ledger.lastProgressDigest ?? null,
    notified: ledger.notified === true || sidecar.notified === true,
    lastBlockState: sidecar.lastBlockState ?? ledger.lastBlockState ?? null,
    lastContinuationAt: sidecarAt,
    updatedAt: Math.max(Number(ledger.updatedAt) || 0, sidecarAt),
  };
}

// Best-effort counter tick for a continuation/notified event the journal rejected. Reads the merged ledger view (main
// file + sidecar) so consecutive ticks accumulate while the main lock is busy. The RMW runs under the sidecar lock,
// the only lock taken here, so it cannot deadlock with main→journal. A busy lock or failed write → { ok: false } and
// the caller reports the rejection; never an unlocked write.
async function bumpContinuationSidecar(target, event, { signal, deadlineMs } = {}) {
  const sidecarPath = continuationSidecarPathFor(target);
  const outcome = await withAsyncLock(
    sidecarPath,
    { signal, deadlineMs: deadlineMs ?? LOCK_MAX_SLICE_MS },
    async () => {
      try {
        const stored = (await mergeContinuationSidecar(await readJson(target, null), target)) || {};
        const base = event.taskInstanceId && stored.taskInstanceId !== event.taskInstanceId
          ? { taskInstanceId: event.taskInstanceId } : stored;
        const applied = event.type === 'notified'
          ? { ...base, notified: true, ...(stateMarker(event) ? { lastBlockState: stateMarker(event) } : {}), updatedAt: Date.now() }
          : applyContinuationToLedger(base, event);
        // The merge gate requires sidecarAt > ledgerAt. A notified tick inherits the
        // base stamp unchanged, so it must be bumped past the base it was computed
        // from — otherwise the tick is invisible to every evaluator and the cap's
        // final notice loops forever while contention persists. The +1 floor also
        // covers a continuation landing in the same millisecond as the base stamp.
        const baseAt = Number(base.lastContinuationAt) || 0;
        const stampedAt = Math.max(Number(applied.lastContinuationAt) || 0, baseAt + 1);
        await writeJsonAtomic(sidecarPath, {
          requestKey: event?.requestKey ?? applied.requestKey ?? applied.continuationRequestKey ?? null,
          promptKey: event?.promptKey ?? applied.promptKey ?? null,
          taskInstanceId: event?.taskInstanceId || applied.taskInstanceId || null,
          continuationCount: Number(applied.continuationCount) || 0,
          noProgressCount: Number(applied.noProgressCount) || 0,
          lastProgressDigest: applied.lastProgressDigest ?? null,
          notified: applied.notified === true,
          lastBlockState: applied.lastBlockState ?? null,
          lastContinuationAt: stampedAt,
          updatedAt: Date.now(),
        });
        return { ok: true };
      } catch {
        return { ok: false };
      }
    },
  );
  return outcome.ok === true ? outcome.value : { ok: false };
}

// Receipts that carry task-owned semantics: they must belong to the live task or be
// rejected (operation proof; Round 5 worker handbacks and review decisions).
const TASK_OWNED_RECEIPT_KINDS = new Set(['operation', 'handback', 'review', 'delegation-violation']);

// Bounded content digest of a file a worker wrote (change fingerprint input). Null on any
// read failure or a file over the cap — a missing digest only weakens, never fabricates.
function fileContentSha(file) {
  try {
    const stat = fsSync.statSync(file);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return null;
    return crypto.createHash('sha256').update(fsSync.readFileSync(file)).digest('hex').slice(0, 16);
  } catch {
    return null;
  }
}

function newEventId() {
  return `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}`;
}

const JOURNAL_RECEIPT_FIELDS = ['ts', 'ownerCheck', 'kind', 'toolName', 'toolUseId', 'success', 'exitCode', 'exitProof', 'file', 'command', 'scope', 'workspaceFp', 'workspaceUntracked', 'workspaceRoot', 'workspaceHeadTs', 'bashReadOnly', 'bashEdits', 'exitStatusUnproven', 'backgroundTaskId', 'backgroundCompletion', 'detail', 'operation', 'transportSuccess', 'taskInstanceId', 'sessionKey', 'sequence', 'agentId', 'agentType', 'contentSha', 'timedOut', 'handback', 'review', 'verdict', 'folder', 'lightCheck', 'lightFailed'];

// TASK-009 (BL-011): evidence attestations are whitelisted verbatim — class /
// surface / result / claim, the ARCH §Evidence Schema fields a receipt may
// carry — because a journaled bug-fix receipt must replay with its floor
// evidence intact. The nested whitelist bounds the journal record the same way
// the flat one bounds the receipt.
const JOURNAL_EVIDENCE_FIELDS = ['class', 'surface', 'result', 'claim'];

function sanitizeEvidenceForJournal(evidence) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return null;
  const clean = {};
  for (const key of JOURNAL_EVIDENCE_FIELDS) {
    const value = evidence[key];
    if (value === undefined || value === null || value === '') continue;
    clean[key] = String(value).slice(0, 400);
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

// The verification verdict is minted from LIVE git/workspace state at record time and cannot be
// re-minted at replay (the state may have moved on), so it travels with the journaled receipt.
// Fixed keys, bounded strings; an unknown kind is dropped (replay then stays pending, fail-safe).
// Currency is still judged by verdictCurrent at assessment time, so a replayed stale verdict is
// rejected exactly like a live one.
const JOURNAL_VERDICT_FIELDS = ['workspaceRoot', 'evidence', 'verifier', 'headSha', 'baseSha', 'patchId', 'dirtyFp', 'contentFp', 'ts'];
function sanitizeVerdictForJournal(verdict) {
  if (!verdict || typeof verdict !== 'object' || Array.isArray(verdict) || !VERDICT_KINDS.has(verdict.kind)) return null;
  const clean = { kind: verdict.kind };
  for (const key of JOURNAL_VERDICT_FIELDS) {
    if (typeof verdict[key] === 'string' && verdict[key]) clean[key] = verdict[key].slice(0, 400);
    else if (verdict[key] === null && (key === 'headSha' || key === 'baseSha' || key === 'patchId')) clean[key] = null;
  }
  return clean;
}

function sanitizeReceiptForJournal(receipt) {
  const clean = {};
  for (const key of JOURNAL_RECEIPT_FIELDS) {
    if (receipt && receipt[key] !== undefined && receipt[key] !== null && receipt[key] !== '') {
      clean[key] = key === 'operation' ? compactOperation(receipt[key])
        : key === 'verdict' ? sanitizeVerdictForJournal(receipt[key]) : receipt[key];
      if (clean[key] === null) delete clean[key];
    }
  }
  const evidence = sanitizeEvidenceForJournal(receipt && receipt.evidence);
  if (evidence) clean.evidence = evidence;
  return clean;
}

// TASK-007 (M04.1, FR-015): the resumable-run event carries a bounded pointer to
// the C10 record — never the record itself (it lives under .ukit/storage/runs/).
// Whitelisted fields only, each coerced to a bounded string/number so a journal
// record can never carry prompt text or unbounded payloads.
const JOURNAL_RUN_FIELDS = ['taskId', 'taskBoundary', 'stage', 'status', 'updatedAt'];
const JOURNAL_RUN_FIELD_MAX = 160;

function sanitizeRunForJournal(run) {
  if (!run || typeof run !== 'object' || Array.isArray(run)) return null;
  const clean = {};
  for (const key of JOURNAL_RUN_FIELDS) {
    const value = run[key];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) clean[key] = value;
      continue;
    }
    clean[key] = String(value).slice(0, JOURNAL_RUN_FIELD_MAX);
  }
  return typeof clean.taskId === 'string' && clean.taskId ? clean : null;
}

function buildJournalRecord({ event, eventId, payload, routeState }) {
  return {
    v: JOURNAL_VERSION,
    eventId,
    ts: Date.now(),
    sessionKey: sessionIdentity(payload),
    sessionId: explicitSessionId(payload),
    requestKey: routeState?.requestKey ?? null,
    taskInstanceId: routeState?.taskInstanceId || null,
    promptKey: evidencePromptKey(routeState),
    type: event.type,
    event: event.type === 'receipt'
      ? { receipt: sanitizeReceiptForJournal(event.receipt), vibecode: event.vibecode === true }
      : event.type === 'resumable-run'
        ? { run: sanitizeRunForJournal(event.run) }
        : { ...event, type: undefined },
  };
}

async function appendJournalRecord(target, record, { signal, deadlineMs } = {}) {
  const journalPath = journalPathFor(target);
  try {
    // Serialize the bounded-cap check with every producer. The main ledger lock is
    // intentionally unavailable here (that is why this path is running), but a
    // journal-local lock prevents concurrent read/check/append flows from exceeding
    // the cap. A busy journal-local lock rejects the new event and leaves the existing
    // unreconciled evidence untouched.
    const outcome = await withAsyncLock(
      journalPath,
      { signal, deadlineMs: deadlineMs ?? LOCK_MAX_SLICE_MS },
      async () => {
        let existing = null;
        try {
          existing = await fs.readFile(journalPath, 'utf8');
        } catch (error) {
          if (error?.code !== 'ENOENT') return { ok: false, reason: 'journal-unavailable' };
        }
        // Never rewrite or trim an unlocked journal: a concurrent drain may be relying on
        // its prefix, and trimming would silently destroy unreconciled evidence. Once the
        // bounded producer queue is full, apply backpressure and reject this event while
        // preserving every record for the next lock holder to reconcile.
        const lines = existing === null
          ? []
          : existing.split('\n').filter((line) => line.trim());
        if (lines.length >= MAX_JOURNAL_RECORDS) return { ok: false, reason: 'journal-full' };
        // A producer killed mid-append leaves an unterminated tail; this record must not be glued to it.
        const lead = existing && !existing.endsWith('\n') ? '\n' : '';
        await fs.appendFile(journalPath, `${lead}${JSON.stringify(record)}\n`, 'utf8');
        return { ok: true };
      },
    );
    if (!outcome.ok) return { ok: false, reason: 'journal-unavailable' };
    return outcome.value;
  } catch {
    return { ok: false, reason: 'journal-unavailable' };
  }
}

function parseJournalRecord(line, expectedSessionKey) {
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    return null;
  }
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  if (record.v !== JOURNAL_VERSION) return null;
  if (typeof record.eventId !== 'string' || !record.eventId) return null;
  if (record.sessionKey !== expectedSessionKey) return null; // route-scoped
  if (!LEDGER_EVENT_TYPES.has(record.type)) return null;
  if (!record.event || typeof record.event !== 'object') return null;
  if (record.type === 'receipt') {
    const receipt = record.event.receipt;
    if (!receipt || typeof receipt !== 'object' || !RECEIPT_KINDS.has(receipt.kind)) return null;
  }
  if (record.type === 'resumable-run') {
    const run = record.event.run;
    if (!run || typeof run !== 'object' || typeof run.taskId !== 'string' || !run.taskId) {
      return null;
    }
  }
  return record;
}

async function quarantineJournalLines(target, lines) {
  const quarantinePath = journalQuarantinePathFor(target);
  try {
    await fs.mkdir(path.dirname(quarantinePath), { recursive: true });
    let existing = '';
    try {
      existing = await fs.readFile(quarantinePath, 'utf8');
    } catch {
      existing = '';
    }
    const stamped = lines.map((line) => `${new Date().toISOString()} ${line}`);
    const kept = [...existing.split('\n').filter((line) => line.trim()), ...stamped]
      .slice(-MAX_JOURNAL_QUARANTINE_LINES);
    await writeTextAtomic(quarantinePath, `${kept.join('\n')}\n`);
  } catch {
    // Quarantine write failed: the malformed lines are still consumed from the journal
    // and the ledger's quarantine report records the loss. Never crash the caller.
  }
}

// Uniform applier: returns { ledger, value } or null when the record is unappliable
// (the caller quarantines it instead of applying it).
function applyJournalRecord(ledger, record, projectRoot) {
  const sameTask = ledger.taskInstanceId || record.taskInstanceId
    ? Boolean(ledger.taskInstanceId && ledger.taskInstanceId === record.taskInstanceId)
    : Boolean(ledger.requestKey && ledger.requestKey === record.requestKey && (ledger.promptKey || null) === (record.promptKey || null));
  if (!sameTask) return null;
  if (record.type === 'receipt') {
    return applyReceiptToLedger(ledger, record.event?.receipt, { vibecode: record.event?.vibecode === true, projectRoot });
  }
  if (record.type === 'continuation') {
    return { ledger: applyContinuationToLedger(ledger, record.event), value: null };
  }
  if (record.type === 'notified') {
    return { ledger: { ...ledger, notified: true, ...(stateMarker(record.event) ? { lastBlockState: stateMarker(record.event) } : {}), updatedAt: Date.now() }, value: null };
  }
  if (record.type === 'handback') {
    return { ledger: applyHandbackToLedger(ledger, record.event), value: null };
  }
  if (record.type === 'wait-released') {
    return { ledger: applyWaitReleased(ledger, record.event), value: null };
  }
  if (record.type === 'resumable-run') {
    return { ledger: applyResumableRunToLedger(ledger, record.event?.run), value: null };
  }
  if (record.type === 'stop-progress') {
    return applyStopProgressToLedger(ledger);
  }
  return null;
}

// Read the journal and apply every unseen record onto `ledger` IN MEMORY. The journal is
// consumed only after the caller's ledger write lands (commit()), so a crash anywhere
// before that leaves the journal intact and the records re-apply idempotently by eventId.
async function drainJournal(target, { ledger, payload, signal, deadlineMs, projectRoot }) {
  const journalPath = journalPathFor(target);
  let text = null;
  try {
    text = await fs.readFile(journalPath, 'utf8');
  } catch {
    return { ledger, applied: 0, quarantined: 0, commit: null };
  }
  if (!text) return { ledger, applied: 0, quarantined: 0, commit: null };

  const expectedSessionKey = sessionIdentity(payload);
  const seen = new Set(Array.isArray(ledger.journalSeen) ? ledger.journalSeen : []);
  const malformed = [];
  let next = ledger;
  let applied = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue; // structural newline
    const record = parseJournalRecord(line, expectedSessionKey);
    if (!record) {
      malformed.push(line);
      continue;
    }
    if (seen.has(record.eventId)) continue; // idempotent replay
    const result = applyJournalRecord(next, record, projectRoot);
    if (!result) {
      malformed.push(line);
      continue;
    }
    next = result.ledger;
    seen.add(record.eventId);
    applied += 1;
  }
  if (malformed.length > 0) {
    await quarantineJournalLines(target, malformed);
    next = {
      ...next,
      journalQuarantined: Number(next.journalQuarantined || 0) + malformed.length,
      lastJournalQuarantineAt: Date.now(),
    };
  }
  next = { ...next, journalSeen: [...seen].slice(-MAX_JOURNAL_SEEN) };

  // Consume the drained records, preserving anything appended while we held the lock:
  // journal writers append only, so a fresh read is our snapshot plus a suffix.
  // The fresh-read + remainder-write/`rm` runs under the SAME journal-local lock that
  // serializes producers in appendJournalRecord — an acknowledged `journaled` append
  // can never land inside the read→replace window and be silently deleted. Lock order
  // is safe (main→journal only): appenders take the journal lock precisely because the
  // main lock was unavailable, so no appender ever holds journal while waiting on main.
  const commit = async () => {
    const outcome = await withAsyncLock(
      journalPath,
      { signal, deadlineMs: deadlineMs ?? LOCK_MAX_SLICE_MS },
      async () => {
        let fresh = null;
        try {
          fresh = await fs.readFile(journalPath, 'utf8');
        } catch {
          return;
        }
        if (!fresh.startsWith(text)) return; // rotated/rewritten under us: retry on the next drain
        const remainder = fresh.slice(text.length);
        try {
          if (remainder.trim()) await writeTextAtomic(journalPath, remainder);
          else await fs.rm(journalPath, { force: true });
        } catch {
          // Leftover consumed lines drain again as seen ids on the next lock — no duplication.
        }
      },
    );
    if (!outcome.ok) {
      // Journal-local lock stayed busy: leave the journal intact. The consumed lines
      // re-drain as `seen` ids on the next acquired lock — no duplication, no loss.
    }
  };
  return { ledger: next, applied, quarantined: malformed.length, commit };
}

// Playbook trace: deterministic, bounded receipt-derived progress, no LLM/new store.
// loaded = playbook Read; stepsDone = step-map evidence; stepsSkipped = justified
// non-essential simple/trivial work; outputs = written targets; verification =
// pending/passed/failed/n/a. Persist at receipt-apply time to survive window eviction.
// Ledger session/request ownership prevents another task's evidence satisfying steps.

const PLAYBOOK_TRACE_EVIDENCE_MAX = 200;
const MAX_PLAYBOOK_OUTPUTS = 8;
const PROPORTIONATE_JUSTIFICATION = 'proportionate: simple task';
const PROPORTIONATE_TASK_TYPES = new Set(['simple', 'trivial']);

// Per-playbook step maps. `derive` names the receipt shape that evidences the
// step: 'pre-fail' (a failed verification before the first write), 'pre-source'
// (a Read/Grep/Glob of a non-playbook file before the first write), 'write'
// (the first write receipt), 'post-verify' (a passing verification receipt
// after the first write). `essential: false` marks the pre-work a proportionate
// (simple/trivial) route may skip — the fix/implement and verify core never
// auto-skips. Playbooks outside this map keep the trace bookkeeping (loaded,
// outputs, reason) but invent no requirements.
const PLAYBOOK_STEP_MAPS = {
  'bug-fix': [
    { id: 'reproduce', derive: 'pre-fail', essential: true },
    { id: 'locate', derive: 'pre-source', essential: false },
    { id: 'fix', derive: 'write', essential: true },
    { id: 'verify', derive: 'post-verify', essential: true },
  ],
  // Round 5: the step contract lives once, in playbook-execution.mjs; conditional steps
  // (integrate-verify / review) are filtered out of the unconditional trace below.
  'feature-implementation': playbookExecution.FEATURE_IMPLEMENTATION_STEPS,
  migration: [
    { id: 'schema-inspect', derive: 'pre-source', essential: false },
    { id: 'write', derive: 'write', essential: true },
    { id: 'verify', derive: 'post-verify', essential: true },
  ],
};

function playbookStepsFor(playbookId) {
  const steps = playbookId ? PLAYBOOK_STEP_MAPS[String(playbookId)] : null;
  return Array.isArray(steps) ? steps.filter((step) => !step.conditional) : [];
}

function boundedTraceText(value) {
  const text = String(value ?? '').trim();
  return text ? text.slice(0, PLAYBOOK_TRACE_EVIDENCE_MAX) : null;
}

function isPlaybookRead(file, playbookId) {
  if (!file || !playbookId) return false;
  const normalized = String(file).replace(/\\/g, '/');
  return normalized === `playbooks/${playbookId}.md`
    || normalized.endsWith(`/playbooks/${playbookId}.md`);
}

/**
 * Derive the playbook trace for `playbookId` from the ledger's own evidence.
 * Pure and deterministic: identical ledger in, identical trace out. A null
 * playbookId yields the not-applicable trace (no requirements) — the greeting /
 * informational shape.
 */
export function buildPlaybookTrace(ledger = {}, playbookId = null, priorTrace = null) {
  const id = playbookId || null;
  if (!id) {
    return {
      playbookId: null,
      reason: 'not-applicable',
      selectedAt: null,
      requiredSteps: [],
      stepsDone: [],
      stepsSkipped: [],
      outputs: [],
      verification: 'n/a',
      loaded: false,
    };
  }
  const receipts = Array.isArray(ledger.receipts) ? ledger.receipts : [];
  const steps = playbookStepsFor(id);
  // A failed Edit/Write changed nothing: only a SUCCESSFUL write anchors the fix step / post-fix verification.
  const firstWriteIndex = receipts.findIndex((receipt) => receipt?.kind === 'write' && receipt.success !== false);
  const stepEvidence = new Map();
  let loaded = false;
  let anyVerificationFailed = false;
  const outputs = [];

  receipts.forEach((receipt, index) => {
    if (!receipt || typeof receipt !== 'object') return;
    if (receipt.kind === 'source') {
      if (receipt.success === false) return; // a failed Read/Grep located nothing
      const playbookRead = isPlaybookRead(receipt.file, id);
      if (playbookRead) loaded = true;
      const beforeWrite = firstWriteIndex === -1 || index < firstWriteIndex;
      // The playbook file itself is process, not target code — it loads the
      // trace but never satisfies a locate/analog-search step.
      if (beforeWrite && !playbookRead && !stepEvidence.has('pre-source')) {
        stepEvidence.set('pre-source', { at: receipt.ts, evidence: boundedTraceText(receipt.file) });
      }
      return;
    }
    if (receipt.kind === 'write') {
      if (receipt.success === false) return;
      const file = boundedTraceText(receipt.file);
      if (file && !outputs.includes(file) && outputs.length < MAX_PLAYBOOK_OUTPUTS) {
        outputs.push(file);
      }
      if (!stepEvidence.has('write')) {
        stepEvidence.set('write', { at: receipt.ts, evidence: boundedTraceText(receipt.file) });
      }
      return;
    }
    if (receipt.kind === 'verification') {
      const evidence = { at: receipt.ts, evidence: boundedTraceText(receipt.command) };
      // Exit status unproven (masked wrapper / background ack): proves neither a failure nor a pass.
      if (receipt.exitStatusUnproven === true) return;
      if (receipt.success !== true) {
        anyVerificationFailed = true;
        if ((firstWriteIndex === -1 || index < firstWriteIndex) && !stepEvidence.has('pre-fail')) {
          stepEvidence.set('pre-fail', evidence);
        }
        return;
      }
      if (firstWriteIndex !== -1 && index > firstWriteIndex && !stepEvidence.has('post-verify')) {
        stepEvidence.set('post-verify', evidence);
      }
    }
  });

  const stepsDone = [];
  const stepsSkipped = [];
  for (const step of steps) {
    const hit = stepEvidence.get(step.derive);
    if (hit) {
      stepsDone.push({
        id: step.id,
        at: hit.at ?? null,
        ...(hit.evidence ? { evidence: hit.evidence } : {}),
      });
    } else if (step.essential === false && PROPORTIONATE_TASK_TYPES.has(ledger.taskType)) {
      stepsSkipped.push({ id: step.id, justification: PROPORTIONATE_JUSTIFICATION });
    }
  }
  // Monotone: the receipt window is capped (MAX_RECEIPTS), so a step proven earlier in the task may have
  // had its receipt evicted. A prior trace of the SAME playbook keeps its done steps/outputs (field #17:
  // false "missing: analog-search, verify" after long runs).
  let priorVerified = false;
  if (priorTrace && priorTrace.playbookId === id) {
    const have = new Set(stepsDone.map((step) => step.id));
    for (const done of Array.isArray(priorTrace.stepsDone) ? priorTrace.stepsDone : []) {
      if (done?.id && steps.some((step) => step.id === done.id) && !have.has(done.id)) {
        stepsDone.push(done);
        const at = stepsSkipped.findIndex((skip) => skip.id === done.id);
        if (at !== -1) stepsSkipped.splice(at, 1);
      }
    }
    stepsDone.sort((x, y) => steps.findIndex((st) => st.id === x.id) - steps.findIndex((st) => st.id === y.id));
    for (const out of Array.isArray(priorTrace.outputs) ? priorTrace.outputs : []) {
      if (typeof out === 'string' && !outputs.includes(out) && outputs.length < MAX_PLAYBOOK_OUTPUTS) outputs.push(out);
    }
    priorVerified = priorTrace.verification === 'passed';
    if (priorTrace.loaded === true) loaded = true;
  }
  const verification = steps.length === 0
    ? 'n/a'
    : stepEvidence.has('post-verify') || priorVerified ? 'passed'
      : anyVerificationFailed ? 'failed'
        : 'pending';
  return {
    playbookId: id,
    reason: boundedTraceText(ledger.playbookReason) || 'routed',
    selectedAt: Number.isFinite(ledger.startedAt) ? ledger.startedAt : receipts[0]?.ts ?? null,
    requiredSteps: steps.map((step) => step.id),
    stepsDone,
    stepsSkipped,
    outputs,
    verification,
    loaded,
  };
}

/** Required steps neither done nor proportionately skipped — the advisory list. */
export function playbookTraceMissingSteps(trace = {}) {
  const done = new Set((Array.isArray(trace.stepsDone) ? trace.stepsDone : []).map((step) => step?.id));
  const skipped = new Set((Array.isArray(trace.stepsSkipped) ? trace.stepsSkipped : []).map((step) => step?.id));
  return (Array.isArray(trace.requiredSteps) ? trace.requiredSteps : [])
    .filter((id) => !done.has(id) && !skipped.has(id));
}

/** 'playbook bug-fix: 3/4 steps, missing: verify' — null for no-playbook traces. */
export function formatPlaybookTrace(trace = {}) {
  if (!trace || !trace.playbookId) return null;
  const required = Array.isArray(trace.requiredSteps) ? trace.requiredSteps : [];
  const missing = playbookTraceMissingSteps(trace);
  const base = `playbook ${trace.playbookId}: ${(Array.isArray(trace.stepsDone) ? trace.stepsDone : []).length}/${required.length} steps`;
  return missing.length > 0 ? `${base}, missing: ${missing.join(', ')}` : base;
}

/**
 * Status/reporting view for `ukit status` and the `--playbook-status` CLI:
 * routed playbook id, the persisted trace, and its one-line summary.
 */
export async function playbookStatus(projectRoot, payload = {}) {
  const state = await readRouteState(projectRoot, payload);
  const ledger = (await readExecutionLedger(projectRoot, payload)) || {};
  const playbookId = state?.routeSummary?.playbookId || ledger?.playbookId || null;
  const trace = buildPlaybookTrace(ledger, playbookId);
  return {
    playbookId,
    playbookReason: ledger?.playbookReason || state?.routeSummary?.playbookReason || null,
    taskType: ledger?.taskType || state?.routeSummary?.taskType || null,
    trace,
    summary: formatPlaybookTrace(trace),
    ...(playbookId === playbookExecution.FEATURE_PLAYBOOK_ID
      ? { acceptance: evaluateFeatureAcceptance({ state: state || {}, ledger, cwd: projectRoot }) }
      : {}),
  };
}

// TASK-009 (BL-011): bug-fix floor requires failing repro-before + passing repro-after
// on the SAME surface and a named root cause. Unreproduced defects stay INCONCLUSIVE
// with attempt count/forensics follow-on; no invented pass. Explicit {class,surface,
// result,claim} evidence comes from payload/tool_input or leading UKIT_EVIDENCE env.
// Otherwise failed verification derives repro-before; later same-surface success
// derives repro-after. Stamp derived classes onto receipts. ledger.bugFixFloor is
// monotone request-scoped; seen stamps make journal/eval replay idempotent despite
// receipt-window eviction.
const BUGFIX_PLAYBOOK_ID = 'bug-fix';
const BUGFIX_REPRO_BEFORE = 'repro-before';
const BUGFIX_REPRO_AFTER = 'repro-after';
const BUGFIX_FLOOR_SEEN_CAP = 32;
// Root-cause classes: the mechanism attestation carries the named cause in
// `claim` (ARCH §Done Criteria: instrumentation/behavioral-check for the named
// mechanism; `root-cause` attested directly is accepted too).
const BUGFIX_ROOT_CAUSE_CLASSES = new Set(['root-cause', 'instrumentation', 'behavioral-check']);
const BUGFIX_FLOOR_CLASSES = new Set([
  BUGFIX_REPRO_BEFORE,
  BUGFIX_REPRO_AFTER,
  ...BUGFIX_ROOT_CAUSE_CLASSES,
]);
const EVIDENCE_RESULTS = new Set(['pass', 'fail', 'inconclusive']);
const EVIDENCE_FIELD_MAX = 400;

function emptyBugFixFloor() {
  return {
    seen: [],
    reproAttempts: 0,
    // surface -> true: the original failure reproduced verbatim on it.
    reproBefore: {},
    // surface -> true: the same surface went green after the fix.
    reproAfter: {},
    rootCause: null,
  };
}

// A receipt's floor surface is its attested surface verbatim, else the
// terminal-shell identity of its command — env-var prefixes (the
// UKIT_EVIDENCE attestation channel) never change the surface of a command.
function bugFixReceiptSurface(receipt) {
  const attested = receipt?.evidence?.surface;
  if (typeof attested === 'string' && attested) return attested;
  const command = String(receipt?.command || '').trim();
  if (!command) return null;
  const stripped = command.replace(/^(?:[A-Za-z_][A-Za-z0-9_]*=(?:'[^']*'|"(?:\\.|[^"\\])*"|[^\s'"])+\s+)+/, '');
  return terminalShellCommandUnit(stripped) || stripped;
}

// The class a receipt carries for the floor: an attested floor class wins;
// otherwise, on a bug-fix ledger only, the verification outcome itself is the
// evidence — a failed run is repro-before, a pass over a failed surface is
// repro-after. `failureCounts` must be the per-surface failure map observed
// BEFORE this receipt applies (the live path passes
// `ledger.verificationFailureCounts`; the eval fold passes a counter it builds
// while walking the receipt window in order).
function bugFixReceiptClass(receipt, floor, failureCounts = {}, playbookId = null) {
  const attested = receipt?.evidence?.class;
  if (typeof attested === 'string' && BUGFIX_FLOOR_CLASSES.has(attested)) return attested;
  if (playbookId !== BUGFIX_PLAYBOOK_ID || receipt?.kind !== 'verification' || receipt?.evidence) {
    return null;
  }
  if (receipt.exitStatusUnproven === true || receipt.backgroundTaskId) return null;

  if (receipt.success === true) {
    const surface = bugFixReceiptSurface(receipt);
    if (
      surface
      && (floor.reproBefore[surface] === true || Number(failureCounts[surface]) > 0)
    ) {
      return BUGFIX_REPRO_AFTER;
    }
    return null;
  }
  // A failed verification on a bug-fix ledger IS the reproduced old failure —
  // verbatim, no attestation needed.
  return BUGFIX_REPRO_BEFORE;
}

// Fold one receipt into the floor bank. Idempotent per surface+class: replayed
// journal records and the eval-time window fold can run over the same receipt
// without double counting. A `repro-after` only banks on a surface with a
// confirmed `repro-before` — a passing run on an unrelated surface is not the
// fix-proof the playbook demands (same-surface rule, verbatim).
function foldBugFixReceipt(floor, receipt, playbookId = null, failureCounts = {}) {
  const cls = bugFixReceiptClass(receipt, floor, failureCounts, playbookId);
  if (!cls) return floor;
  const surface = bugFixReceiptSurface(receipt);
  // The dedupe stamp identifies one receipt, not one surface: every recorded
  // repro attempt counts toward the INCONCLUSIVE report, while a replayed
  // journal record (same receipt) folds idempotently.
  const stamp = `${cls}:${surface || '-'}:${receipt?.toolUseId ?? receipt?.ts ?? ''}`;
  if (floor.seen.includes(stamp)) return floor;
  const next = { ...floor, seen: [...floor.seen, stamp].slice(-BUGFIX_FLOOR_SEEN_CAP) };
  if (cls === BUGFIX_REPRO_BEFORE) {
    // Every recorded attempt counts toward the INCONCLUSIVE report; only a
    // verbatim FAIL confirms the defect reproduced.
    next.reproAttempts += 1;
    const result = receipt?.evidence?.result;
    if (result === 'fail' || (receipt?.success !== true && result !== 'pass' && result !== 'inconclusive')) {
      next.reproBefore = { ...next.reproBefore, ...(surface ? { [surface]: true } : {}) };
    }
    return next;
  }
  if (cls === BUGFIX_REPRO_AFTER) {
    const result = receipt?.evidence?.result;
    const reproduced = surface !== null && next.reproBefore[surface] === true;
    if (
      surface !== null
      && reproduced
      && (result === 'pass' || (receipt?.success === true && result !== 'fail' && result !== 'inconclusive'))
    ) {
      next.reproAfter = { ...next.reproAfter, [surface]: true };
    }
    return next;
  }
  // Root-cause classes: the claim names the mechanism; an unattributed
  // attestation does not satisfy the floor.
  const claim = receipt?.evidence?.claim;
  if (typeof claim === 'string' && claim.trim()) {
    next.rootCause = String(claim).slice(0, EVIDENCE_FIELD_MAX);
  }
  return next;
}

// The eval-side view: the bank is authoritative, and receipts still inside the
// window are folded through the same rules so a fixture ledger that never ran
// recordExecutionReceipt (no bank) is judged identically. Per-surface failure
// counts are rebuilt by walking the window in order.
function bugFixFloorStatus(ledger = {}, playbookId = null, cwd = null) {
  const floor = ledger.bugFixFloor || emptyBugFixFloor();
  const delegated = cwd && playbookId === BUGFIX_PLAYBOOK_ID ? delegatedVerificationReceipts(ledger, cwd) : [];
  if (delegated.length > 0) {
    const own = Array.isArray(ledger.receipts) ? ledger.receipts : [];
    ledger = { ...ledger, receipts: [...own, ...delegated].sort((a, b) => (a.ts || 0) - (b.ts || 0)) };
  }
  const counts = {};
  let merged = {
    ...floor,
    seen: [...floor.seen],
    reproBefore: { ...floor.reproBefore },
    reproAfter: { ...floor.reproAfter },
  };
  for (const receipt of Array.isArray(ledger.receipts) ? ledger.receipts : []) {
    merged = foldBugFixReceipt(merged, receipt, playbookId, counts);
    if (receipt?.kind === 'verification') {
      const surface = bugFixReceiptSurface(receipt);
      if (surface) {
        if (receipt.success === true) delete counts[surface];
        else counts[surface] = Number(counts[surface] || 0) + 1;
      }
    }
  }
  return merged;
}

function bugFixFloorMissing(floor) {
  const missing = [];
  if (Object.values(floor.reproBefore).every((value) => value !== true)) {
    missing.push('repro-before');
  }
  if (Object.values(floor.reproAfter).every((value) => value !== true)) {
    missing.push('repro-after');
  }
  if (!floor.rootCause) missing.push('root-cause');
  return missing;
}

// Mint the class onto the receipt (verbatim evidence) and fold it. Runs before
// appendReceipt so the derived class is kept inside the receipt window too.
function applyBugFixFloorReceipt(ledger, receipt) {
  if (ledger?.playbookId !== BUGFIX_PLAYBOOK_ID) return receipt;
  const cls = bugFixReceiptClass(
    receipt,
    ledger.bugFixFloor || emptyBugFixFloor(),
    ledger.verificationFailureCounts || {},
    ledger.playbookId,
  );
  if (cls && !receipt.evidence?.class) {
    receipt = {
      ...receipt,
      evidence: {
        ...(receipt.evidence && typeof receipt.evidence === 'object' ? receipt.evidence : {}),
        class: cls,
      },
    };
  }
  return receipt;
}

// Folds the workspace fingerprint into the ledger, then applies the receipt itself. A
// successful Bash receipt whose fingerprint moved since the last receipt is additionally
// applied as a synthetic write (fingerprint equality is the only evidence — never the
// command text). A first observation only seeds the baseline.
function applyReceiptToLedger(ledger, receipt, options = {}) {
  if (!receipt || typeof receipt !== 'object' || !RECEIPT_KINDS.has(receipt.kind)) return null;
  const fp = typeof receipt.workspaceFp === 'string' && receipt.workspaceFp ? receipt.workspaceFp : null;
  let base = ledger;
  if (fp) {
    // One baseline per checkout: the session root keeps `workspaceFp`; a sibling worktree the
    // command ran in is keyed by its path, so work in one checkout is never compared against
    // another checkout's fingerprint.
    const rootKey = typeof receipt.workspaceRoot === 'string' && receipt.workspaceRoot ? receipt.workspaceRoot : null;
    const prior = rootKey ? ledger?.workspaceFps?.[rootKey] || null : ledger?.workspaceFp || null;
    base = rootKey
      ? { ...ledger, workspaceFps: { ...(ledger?.workspaceFps || {}), [rootKey]: fp } }
      : { ...ledger, workspaceFp: fp, workspaceUntracked: receipt.workspaceUntracked || ledger?.workspaceUntracked || null };
    const newFiles = Boolean(!rootKey && receipt.workspaceUntracked && ledger?.workspaceUntracked
      && receipt.workspaceUntracked !== ledger.workspaceUntracked);
    if (rootKey) {
      const keys = Object.keys(base.workspaceFps);
      for (const key of keys.slice(0, Math.max(0, keys.length - 8))) delete base.workspaceFps[key];
    }
    // First sight of a linked worktree: no baseline to diff, so credit only a HEAD commit newer
    // than this session's ledger (never a historical commit, never a read-only command).
    const firstSeenNewCommit = Boolean(rootKey && !prior && receipt.workspaceHeadTs > 0
      && ledger?.startedAt > 0 && receipt.workspaceHeadTs >= Math.floor(ledger.startedAt / 1000) * 1000); // %ct has 1 s resolution
    if ((firstSeenNewCommit || newFiles || (prior && prior !== fp)) && receipt.toolName === 'Bash'
      && ((receipt.kind === 'workspace' && receipt.success === true && receipt.bashReadOnly !== true) || (receipt.kind === 'verification' && receipt.bashEdits === true))) {
      const applied = applyReceiptCore(base, {
        ts: receipt.ts,
        kind: 'write',
        toolName: 'Bash',
        toolUseId: receipt.toolUseId,
        success: true,
        exitCode: receipt.exitCode,
        file: `bash-workspace:${fp}${newFiles ? `:${receipt.workspaceUntracked}` : ''}`,
        detail: 'bash-workspace-delta',
        ...(receipt.agentId ? { agentId: receipt.agentId, agentType: receipt.agentType } : {}),
      }, options);
      if (applied) base = applied.ledger;
    }
  }
  if (receipt.kind === 'workspace') {
    // A check-shaped Bash call is the one workspace receipt that moves state: it is ordered after the edits it checks.
    if (receipt.lightCheck || receipt.lightFailed) {
      const sequence = Number(base.receiptSequence || 0) + 1;
      base = { ...base, receiptSequence: sequence, lightProof: foldLightProof(base.lightProof, receipt, sequence) };
    }
    return { ledger: base, value: null };
  }
  return applyReceiptCore(base, receipt, options);
}

function applyReceiptCore(ledger, receipt, { vibecode = false, projectRoot } = {}) {
  if (!receipt || typeof receipt !== 'object' || !RECEIPT_KINDS.has(receipt.kind)) return null;
  const next = { ...ledger, receiptSequence: Number(ledger.receiptSequence || 0) + 1 };
  if (receipt.kind === 'delegation-violation') {
    // delegation-gate.mjs refused a main-thread source write while delegation is required and not
    // performed. Counted per task ledger (a new task starts from a fresh ledger); the limit-th one
    // mints the visible sticky blocker the Stop gate ends the run on. Never enters the receipt
    // window and never clears or replaces an existing blocker.
    const count = Number(ledger.delegationViolations?.count || 0) + 1;
    const blocked = count >= playbookExecution.DELEGATION_VIOLATION_LIMIT;
    next.delegationViolations = { count, blocked, lastTs: receipt.ts ?? Date.now(), lastTarget: receipt.target ?? null };
    if (blocked && !next.blocker) {
      next.blocker = {
        kind: 'delegation-required',
        visible: true,
        detail: `the feature-implementation Playbook requires the coding to be delegated to the Tier 2 worker, but the orchestrator tried to write source ${count} times without dispatching one (delegation-required-not-performed) — dispatch the worker via the Agent tool or report this blocker.`,
        ts: Date.now(),
      };
    }
    next.updatedAt = Date.now();
    return { ledger: next, value: null };
  }
  if (receipt.kind === 'operation') receipt = { ...receipt, sequence: next.receiptSequence };
  if (['write', 'verification', 'workspace'].includes(receipt.kind)) next.lightProof = foldLightProof(ledger.lightProof, receipt, next.receiptSequence);
  if (receipt.kind === 'operation' && receipt.success === true && receipt.operation?.scope) next.stateObserved = true;
  if (receipt.kind === 'operation' && receipt.success === true && receipt.operation?.scope) next.stateProof = foldStateProof(next.stateProof, { role: receipt.toolName === 'CronDelete' ? 'stop' : 'observe', terminal: false, targets: receipt.operation?.target ? [String(receipt.operation.target).toLowerCase()] : [] }, next.receiptSequence);
  if (receipt.kind === 'operation') {
    next.operationBank = foldOperationEvidence(ledger.operationBank, receipt, ledger);
  }
  if (receipt.elsewhere) next.gitElsewhere = true;
  if (receipt.releasePreflight) next.releasePreflight = { ...receipt.releasePreflight, sequence: next.receiptSequence };
  if (receipt.kind === 'write' && receipt.success) next.releasePreflight = null;
  if (receipt.kind === 'state') {
    next.stateObserved = next.stateObserved === true || receipt.success === true;
    if (receipt.success === true) next.stateProof = foldStateProof(next.stateProof, receipt, next.receiptSequence);
  } else if (receipt.kind === 'source') {
    next.sourceSucceeded = next.sourceSucceeded || receipt.success;
    if (receipt.success && receipt.file) {
      next.sourceFiles = [...new Set([...(next.sourceFiles || []), receipt.file])].slice(-MAX_SOURCE_FILES);
    }
  } else if (receipt.kind === 'write') {
    next.writeAttempted = true;
    next.writeSucceeded = next.writeSucceeded || receipt.success;
    if (receipt.success && isConditionalRuntimeWrite(receipt, receipt.workspaceRoot || projectRoot)) next.conditionalRuntimeWrite = true;
    if (receipt.success && receipt.file && !isBookkeepingWrite(receipt.file)) next.substantiveWrite = true;
    else if (next.substantiveWrite === undefined) next.substantiveWrite = false;
    // Evidence tier: a fingerprint-derived Bash delta is inferred (supporting) evidence; only a
    // tool-attributed Edit/Write is direct.
    if (receipt.detail === 'bash-workspace-delta') next.inferredWrite = true;
    else if (receipt.success) next.directWrite = true;
    // A mutation attempt between failures breaks the "no change in between" loop shape.
    if (next.failedVerificationStreak) next.failedVerificationStreak = null;
    // TASK-026 fix round 1: bank the FIRST successful write to this target. Later replays of
    // a banked target are no-ops, so recency eviction of the receipt window can never make a
    // rotation of already-seen targets look like new progress.
    if (receipt.success && receipt.file) {
      const banked = bankEvidence(next, 'bankedWrites', String(receipt.file));
      if (banked) next.bankedWrites = banked;
    }
  } else if (receipt.kind === 'verification') {
    // The targeted/broad scope is resolved at receipt time from the routed plan and
    // travels with the receipt, so a journaled replay needs no route state.
    if (receipt.scope === 'targeted') {
      next.targetedVerificationSucceeded = next.targetedVerificationSucceeded || receipt.success;
    }
    next.verificationAttempted = true;
    next.verificationSucceeded = next.verificationSucceeded || receipt.success;
    // SPEC-typed-verdicts §2: an UNPROVEN run (masked wrapper exit 0) is neither a pass
    // nor a definite failure — it must not grow failure counts, the loop streak or a
    // blocker, and it never moves `verificationFailed`. Only a PROVEN non-zero exit is a
    // definite failure; fail-closed acceptance is unchanged (only a current
    // test-verified/live-verified verdict ever satisfies the gate).
    const unproven = receipt.exitStatusUnproven === true;
    next.verificationFailed = next.verificationFailed || (!receipt.success && !unproven);
    // TASK-026 fix round 1: bank the FIRST successful run of this command (same
    // terminal-shell identity the loop tracker uses), so rerunning a banked check is a
    // replay — never progress — regardless of receipt-window eviction.
    if (receipt.success && receipt.command) {
      const banked = bankEvidence(
        next,
        'bankedVerifications',
        terminalShellCommandUnit(receipt.command) || String(receipt.command),
      );
      if (banked) next.bankedVerifications = banked;
    }
    // SPEC-typed-verdicts §2.1: the latest verdict is the ledger's verdict; superseded
    // ones are kept in a bounded history so "one rebuild restores currency" has data.
    if (receipt.verdict && typeof receipt.verdict === 'object') {
      const history = Array.isArray(next.verdictHistory) ? next.verdictHistory : [];
      const merged = [...history, ...(next.verdict ? [next.verdict] : [])];
      let kept = merged.slice(-MAX_VERDICT_HISTORY);
      // A later failed/unproven/check-only run must never push the last satisfying (real PASS)
      // verdict out of the bounded window — currency, not recency of failures, decides it.
      if (!kept.some((v) => VERDICT_SATISFYING_KINDS.has(v?.kind))
        && !VERDICT_SATISFYING_KINDS.has(receipt.verdict.kind)) {
        const lastPass = [...merged].reverse().find((v) => VERDICT_SATISFYING_KINDS.has(v?.kind));
        if (lastPass) kept = [lastPass, ...kept.slice(1)];
      }
      next.verdictHistory = kept;
      next.verdict = receipt.verdict;
    }

    // Verification-loop tracking. `terminalShellCommandUnit` gives the loop identity:
    // the same failing check rerun — `setup && yarn test` and `yarn test 2>&1 | tail`
    // both count as the same command (redirection IO numbers are stripped), while a
    // different check resets the streak.
    const fingerprint = terminalShellCommandUnit(receipt.command) || receipt.command;
    const counts = { ...(next.verificationFailureCounts || {}) };
    if (receipt.success) {
      delete counts[fingerprint];
      next.verificationFailureCounts = counts;
      if (next.failedVerificationStreak?.fingerprint === fingerprint) {
        next.failedVerificationStreak = null;
      }
      // A valid, newer pass of the SAME check clears its OWN verification-loop blocker:
      // same terminal-shell identity the tracker minted it with, applied to this task's
      // ledger in receive order (a replayed older event is deduped by journalSeen, and a
      // foreign task never reaches this ledger — recordLedgerEvent rejects
      // receipt-task-mismatch and a new task re-keys to a fresh ledger). Unrelated
      // command evidence never clears another check's blocker; an unproven or failed
      // run (success:false) never clears anything, so the exhausted-retry blocker still
      // ends the run instead of inviting an automatic recovery loop.
      if (next.blocker?.kind === 'verification-loop' && next.blocker.command === fingerprint) {
        next.blocker = null;
      }
    } else if (!unproven) {
      const streakFingerprint = next.failedVerificationStreak?.fingerprint;
      const streakCount = streakFingerprint === fingerprint
        ? Number(next.failedVerificationStreak.count || 0) + 1
        : 1;
      next.failedVerificationStreak = { fingerprint, count: streakCount };
      counts[fingerprint] = Number(counts[fingerprint] || 0) + 1;
      const trackedKeys = Object.keys(counts);
      if (trackedKeys.length > MAX_TRACKED_VERIFICATIONS) {
        for (const key of trackedKeys.slice(0, trackedKeys.length - MAX_TRACKED_VERIFICATIONS)) {
          delete counts[key];
        }
      }
      next.verificationFailureCounts = counts;

      const shortCommand = fingerprint.length > 80 ? `${fingerprint.slice(0, 77)}…` : fingerprint;
      if (streakCount >= VERIFICATION_LOOP_STREAK) {
        next.blocker = {
          kind: 'verification-loop',
          visible: true,
          detail: `verification "${shortCommand}" failed ${streakCount} times in a row with no edit in between — this is a loop, not progress. Report the failing output as a concrete blocker instead of rerunning it.`,
          command: fingerprint,
          ts: Date.now(),
        };
      } else if (vibecode && counts[fingerprint] >= VIBECODE_VERIFICATION_FAILURE_LIMIT) {
        next.blocker = {
          kind: 'verification-loop',
          visible: true,
          detail: `verification "${shortCommand}" failed ${counts[fingerprint]} times in continuous (vibecode) execution — report the failing output as a concrete blocker instead of retrying.`,
          command: fingerprint,
          ts: Date.now(),
        };
      }
    }
  }
  // TASK-008 (BL-010): advisory playbook-finding receipts — the latest status
  // per receipt class is banked on `playbookFindings` so consumers never have
  // to re-fold an evictable receipt window. An identical-status repeat is a
  // no-op (the window is not flooded); a status change replaces the entry.
  if (receipt.kind === 'playbook-finding') {
    const cls = typeof receipt.class === 'string' ? receipt.class : null;
    if (!cls) {
      next.receipts = appendReceipt(next.receipts, receipt);
      next.updatedAt = Date.now();
      return { ledger: next, value: null };
    }
    const prior = ledger?.playbookFindings?.[cls];
    if (prior && prior.status === receipt.status) {
      return { ledger: next, value: null };
    }
    next.playbookFindings = {
      ...(ledger?.playbookFindings && typeof ledger.playbookFindings === 'object'
        ? ledger.playbookFindings
        : {}),
      [cls]: {
        status: receipt.status ?? null,
        detail: receipt.detail ?? null,
        file: receipt.file ?? null,
        ts: receipt.ts ?? Date.now(),
      },
    };
    next.receipts = appendReceipt(next.receipts, receipt);
    next.updatedAt = Date.now();
    return { ledger: next, value: null };
  }
  // Round 5: feature-implementation run state (worker attribution, change barrier,
  // integration verification, handbacks, review decision). Banked outside the evictable
  // receipt window; handback/review receipts live only here and never enter the window.
  if (ledger?.playbookId === playbookExecution.FEATURE_PLAYBOOK_ID) {
    next.playbookRun = playbookExecution.foldPlaybookRun(ledger.playbookRun, receipt, {
      seq: next.receiptSequence,
      bookkeeping: receipt.kind === 'write' && isBookkeepingWrite(receipt.file),
    });
    if (receipt.kind === 'handback' || receipt.kind === 'review') {
      next.updatedAt = Date.now();
      return { ledger: next, value: null };
    }
  } else if (receipt.kind === 'handback' || receipt.kind === 'review') {
    // Not a feature-implementation run: these kinds mean nothing here.
    return { ledger: next, value: null };
  }
  // TASK-009 (BL-011): fold the receipt into the bug-fix floor bank before it
  // enters the (evictable) receipt window. The fold runs on the pre-update
  // verificationFailureCounts: a pass over a surface whose failure is still
  // recorded is the repro-after the floor demands. Bug-fix ledgers only —
  // non-bug-fix ledgers never grow the field.
  if (ledger?.playbookId === BUGFIX_PLAYBOOK_ID) {
    receipt = applyBugFixFloorReceipt(ledger, receipt);
    next.bugFixFloor = foldBugFixReceipt(
      ledger.bugFixFloor || emptyBugFixFloor(),
      receipt,
      ledger.playbookId,
      ledger.verificationFailureCounts || {},
    );
  }

  next.receipts = appendReceipt(next.receipts, receipt);
  // Playbook trace: re-derived from the ledger's own receipts on every applied
  // receipt (live and journaled replay alike) so the persisted record never
  // shows an evictable window. Only playbook-routed ledgers grow the field.
  if (next.playbookId) {
    next.playbookTrace = buildPlaybookTrace(next, next.playbookId, ledger?.playbookTrace);
  }
  next.updatedAt = Date.now();
  return { ledger: next, value: null };
}

function applyContinuationToLedger(ledger, event) {
  // Mirror evaluateCompletion's staleness rule (see incrementContinuation): a count
  // minted by an earlier request must not carry into the new request's budget, or the
  // cap fires early. Same-prompt re-keys are the same request and keep counting.
  const stale = event?.requestKey
    && ledger?.continuationRequestKey
    && ledger.continuationRequestKey !== event.requestKey
    && !(event?.promptKey && ledger.promptKey && event.promptKey === ledger.promptKey);
  // TASK-026 vibecode liveness breaker: compare the verifiable-progress digest against
  // the one banked at the previous continuation. The digest is computed over the MONOTONE
  // evidence bank (see progressDigest), so it moves only when genuinely NEW write/test
  // evidence landed since — replaying already-banked evidence, however much receipt-window
  // churn surrounds it, leaves the digest unchanged and the streak growing. A moved digest
  // resets the streak for the current route. The very first continuation has no banked
  // digest and never counts as no-progress.
  const digest = progressDigest(ledger);
  const progressed = ledger?.lastProgressDigest !== digest;
  return {
    ...ledger,
    continuationCount: (stale ? 0 : Number(ledger?.continuationCount || 0)) + 1,
    noProgressCount: progressed ? 0 : Number(ledger?.noProgressCount || 0) + 1,
    lastProgressDigest: digest,
    ...(stateMarker(event) ? { lastBlockState: stateMarker(event) } : {}),
    ...(event?.requestKey ? { continuationRequestKey: event.requestKey } : {}),
    lastContinuationAt: Date.now(),
    updatedAt: Date.now(),
  };
}

// The reentrant-stop fingerprint is computed at APPLICATION time from the ledger's own
// receipts (not at mint time), so a journal replay after further receipts compares
// against the then-current shape — a stale replay errs toward "not reentrant", i.e. one
// extra recovery attempt, which is the safe direction.
function applyStopProgressToLedger(ledger) {
  const receipts = Array.isArray(ledger.receipts) ? ledger.receipts : [];
  const fingerprint = `${receipts.length}:${receipts[receipts.length - 1]?.ts || 0}`;
  const reentrant = typeof ledger.stopProgressFingerprint === 'string'
    && ledger.stopProgressFingerprint === fingerprint;
  return {
    ledger: { ...ledger, stopProgressFingerprint: fingerprint, updatedAt: Date.now() },
    value: { reentrant },
  };
}

// TASK-007 (FR-015): the resumable-run event lands as a bounded pointer on the
// ledger — newest updatedAt wins so a journaled replay can never resurrect a
// superseded record pointer.
function applyResumableRunToLedger(ledger, run) {
  if (!run || typeof run !== 'object' || typeof run.taskId !== 'string' || !run.taskId) {
    return ledger;
  }
  const incomingAt = Number.isFinite(run.updatedAt) ? run.updatedAt : Date.now();
  const currentAt = Number.isFinite(ledger?.resumableRun?.updatedAt)
    ? ledger.resumableRun.updatedAt
    : -Infinity;
  if (incomingAt < currentAt) return ledger;
  return {
    ...ledger,
    resumableRun: { ...run, updatedAt: incomingAt },
    updatedAt: Date.now(),
  };
}

// --- Single-hop predecessor reconciliation --------------------------------------------------------
// The router mints a fresh task id for an owner prompt that explicitly resumes the previous checkpoint and
// records `{predecessorTaskInstanceId, predecessorSessionKey, workspace}` on the new route. Only that exact
// link lets the successor see the predecessor's evidence, and only when the session and workspace match.
// Verification evidence additionally has to be content-current (`verdictCurrent`): a commit-only change
// keeps it, a real source/test change invalidates it. Operation receipts are never adopted (they are bound
// to the minting task); a background launch is, so its native completion can still be ingested.
function predecessorLinkMatches(state, ledger, cwd) {
  const link = state?.predecessor;
  if (!link || !ledger || !state?.taskInstanceId || !ledger.taskInstanceId || !cwd) return false;
  if (ledger.taskInstanceId === state.taskInstanceId) return false;
  const stateSession = state.sessionId ? safeSegment(state.sessionId) : null;
  return link.predecessorTaskInstanceId === ledger.taskInstanceId
    && Boolean(link.predecessorSessionKey) && link.predecessorSessionKey === ledger.sessionKey
    && Boolean(stateSession) && stateSession === ledger.sessionKey
    && typeof link.workspace === 'string' && path.resolve(link.workspace) === path.resolve(cwd);
}

// V5-09: the ledger names the requirement and owner prompt it works for. Evidence adopted from an earlier task keeps that
// task's reference in `priorScopes`; without a mission the ledger stays as it was.
async function currentScopeRef(projectRoot, payload) {
  try { return (await import('./mission/store.mjs')).readScopeRef(projectRoot, sessionIdentity(payload)); } catch { return null; }
}
function withScopeRef(ledger, scope) {
  if (!ledger || !scope) return ledger;
  const old = ledger.scopeRef; const same = old?.missionId === scope.missionId && old?.promptId === scope.promptId;
  if (same) return ledger;
  return { ...ledger, scopeRef: scope, ...(old ? { priorScopes: [old, ...(ledger.priorScopes || [])].slice(0, 8) } : {}) };
}

function reconcilePredecessorLedger(state, ledger, cwd) {
  if (!predecessorLinkMatches(state, ledger, cwd)) return null;
  // Only a satisfying verdict is a content anchor; a later unproven launch verdict anchors nothing.
  const all = [ledger.verdict, ...(ledger.verdictHistory || [])].filter((v) => v && VERDICT_SATISFYING_KINDS.has(v.kind));
  const verdicts = all.filter((v) => verdictCurrent(v, { cwd }).current === true);
  const verified = verdicts.length > 0;
  // A recorded verdict is the content anchor: if every one is stale the tree really changed since the
  // predecessor's evidence, so nothing is adopted (source, write or verification). With no verdict at all
  // there is no anchor: reads/writes carry, verification does not (fail-closed).
  if (all.length > 0 && !verified) return {
    ...freshLedger({ session_id: ledger.sessionId, transcript_path: ledger.transcriptPath }, state, ledger.harness),
    sessionKey: ledger.sessionKey, receiptSequence: ledger.receiptSequence || 0,
    receipts: (ledger.receipts || []).filter((r) => r?.kind === 'verification' && r.backgroundTaskId && !r.backgroundCompletion).slice(-MAX_RECEIPTS),
    adoptedFrom: ledger.taskInstanceId,
    adoptionStale: true,
    ...(ledger.scopeRef ? { scopeRef: ledger.scopeRef } : {}),
    ...(ledger.priorScopes ? { priorScopes: ledger.priorScopes } : {}),
  };
  const adopted = {
    ...ledger,
    taskInstanceId: state.taskInstanceId,
    requestKey: state.requestKey || ledger.requestKey || null,
    promptKey: evidencePromptKey(state),
    taskPrompt: boundedPrompt(authoritativePromptText(state)),
    routeFingerprint: state.fingerprint || ledger.routeFingerprint || null,
    adoptedFrom: ledger.taskInstanceId,
    adoptionStale: false,
    operationBank: {},
    // Operation observations are task-owned: a predecessor's state observation/receipts never satisfy the
    // successor's state-verification or operation-verification.
    stateObserved: false,
    stateProof: null,
    receipts: (ledger.receipts || []).filter((r) => r?.kind !== 'operation'),
    // A fresh successor task does not inherit predecessor gate blockers: owner STOP and denials live in the route
    // state and are evaluated separately (ownerStopActive / hooks), and a verification-loop blocker is scoped to
    // the task that looped.
    blocker: null,
    failedVerificationStreak: null,
    verificationFailureCounts: {},
    // The continuation budget belongs to the successor's own request: a capped predecessor must not leave the
    // new owner authorization with no budget (the sidecar is task-bound and is ignored for the new id).
    continuationCount: 0,
    continuationRequestKey: null,
    noProgressCount: 0,
    lastProgressDigest: null,
    lastContinuationAt: 0,
    notified: false,
    waitReleasedFor: [],
    verdict: verified ? verdicts[0] : null,
    verdictHistory: verdicts.slice(1, MAX_VERDICT_HISTORY),
  };
  if (!verified) {
    adopted.verificationSucceeded = false;
    adopted.targetedVerificationSucceeded = false;
    adopted.bankedVerifications = {};
  }
  return adopted;
}

// Pending Claude Code background job owned by this (possibly adopted) ledger: launch receipt, no
// completion, no host completion notification yet. omp ids carry no completion protocol and are excluded.
function pendingBackgroundJob(ledger, { unreleasedOnly = false } = {}) {
  const receipts = ledger?.receipts || [];
  const done = new Set(receipts.filter((r) => r?.backgroundCompletion).map((r) => r.backgroundCompletion));
  let scan = null;
  for (const r of [...receipts].reverse()) {
    if (r?.kind !== 'verification' || !r.backgroundTaskId || r.backgroundCompletion) continue;
    if (done.has(r.backgroundTaskId) || isOmpBackgroundId(r.backgroundTaskId)) continue;
    scan ||= scanHostNotifications(ledger.transcriptPath);
    if (scan.exits.has(r.backgroundTaskId) || scan.notified.has(r.backgroundTaskId)) continue;
    if (unreleasedOnly && (ledger.waitReleasedFor || []).includes(r.backgroundTaskId)) continue;
    return r.backgroundTaskId;
  }
  return null;
}

// A host background subagent launched during this task ledger and not yet finished (no task-notification).
// Claude Code only (host-written transcript); other hosts return null and keep their existing behaviour.
function pendingAsyncAgent(ledger, { unreleasedOnly = false } = {}) {
  if (!ledger?.transcriptPath) return null;
  const scan = scanHostNotifications(ledger.transcriptPath);
  const since = Number(ledger.startedAt) || 0;
  let latest = null;
  for (const [id, ts] of scan.asyncAgents) {
    if (scan.notified.has(id) || (since && ts && ts + 2000 < since)) continue;
    if (unreleasedOnly && (ledger.waitReleasedFor || []).includes(id)) continue;
    latest = id;
  }
  return latest;
}

function liveBaseLedger(event, current, payload, routeState, harness, fallbackLedger, projectRoot = null) {
  if (current && routeState?.taskInstanceId && current.taskInstanceId !== routeState.taskInstanceId
    && routeState.predecessor && current.taskInstanceId === routeState.predecessor.predecessorTaskInstanceId) {
    const adopted = reconcilePredecessorLedger({ ...routeState, sessionId: routeState.sessionId || payload.session_id || payload.sessionId },
      current, projectRoot);
    if (adopted && (adopted.sessionKey === sessionIdentity(payload))) return { ...adopted, harness: adopted.harness || harness };
  }
  if (event.type === 'receipt') {
    // A missing/foreign route state must never blank the evidence this session already
    // banked. The shared state slot is single-owner (a parallel subagent re-stamps it),
    // so routeState === null is routine mid-request — rebuilding from fresh there
    // re-demanded every evidence the request had produced and froze the run. Without a
    // live requestKey the only safe move is to keep appending to the current ledger.
    const nextRequestKey = routeState?.requestKey || null;
    // A native operation proof stamped for the routed task can never count in another task's
    // ledger, so it opens that task's ledger (cron tools re-key no request, unlike Bash and Edit).
    const newTaskProof = event.receipt?.operation && routeState?.taskInstanceId
      && event.receipt.taskInstanceId === routeState.taskInstanceId
      && current?.taskInstanceId !== routeState.taskInstanceId;
    if (current && !nextRequestKey && !newTaskProof) return { ...current, harness: current.harness || harness };
    if (!current || current.requestKey !== nextRequestKey
      || (current.taskInstanceId || null) !== (routeState?.taskInstanceId || null)) {
      return carriedEvidenceLedger(freshLedger(payload, routeState, harness), current);
    }
    return { ...current, harness: current.harness || harness };
  }
  if (current && routeState?.taskInstanceId && current.taskInstanceId !== routeState.taskInstanceId) {
    return freshLedger(payload, routeState, harness);
  }
  return current || (fallbackLedger?.sessionKey ? fallbackLedger : null) || freshLedger(payload, routeState, harness);
}

// --- TASK-005 (FR-005, BL-007): outcome.observed terminal emissions ---------
// OutcomeRecord = ARCH §Data Contracts: outcomeId, runId, routeId,
// routeFingerprint, ledgerKey, verdict ∈ OUTCOME_VERDICTS, evidenceIds[],
// cost{latencyMs,rounds}, reviewActions[], enforcement: enforced|advisory,
// ts — plus the TASK-003 session-boot `request_key` join id. The emit module
// (observability-emit.mjs, TASK-003) owns record construction; the ledger
// owns WHEN a terminal event fires.
let observabilityEmitModule = null;

async function loadObservabilityEmit() {
  if (observabilityEmitModule === null) {
    try {
      observabilityEmitModule = await import(
        new URL('./observability-emit.mjs', import.meta.url).href
      );
    } catch {
      observabilityEmitModule = false;
    }
  }
  return observabilityEmitModule === false ? null : observabilityEmitModule;
}

/**
 * Fire-and-forget `outcome.observed` emission (FR-005). `outcome` is the
 * emitter's terminal descriptor ({verdict, source, routeId?, routeFingerprint?,
 * ledgerKey?, runId?, evidenceIds?, cost?, reviewActions?}); the builder stamps
 * outcomeId/ts/enforcement/request_key. NEVER throws and returns null on any
 * failure — a dropped telemetry write must never block a receipt, the Stop
 * gate, or session end (acceptance: emission is fire-and-forget).
 */
export async function emitTerminalOutcome({
  projectRoot,
  outcome,
  payload = {},
  harness = null,
  engine = null,
  env = null,
  deadlineMs,
} = {}) {
  try {
    const emit = await loadObservabilityEmit();
    if (!emit || typeof emit.emitOutcomeObserved !== 'function'
      || typeof emit.buildOutcomeObservedRecord !== 'function') {
      return null;
    }
    const descriptor = outcome && typeof outcome === 'object' ? outcome : {};
    const record = emit.buildOutcomeObservedRecord({
      outcome: { ...descriptor, engine: engine ?? harness ?? descriptor.engine ?? null },
      projectRoot,
      payload: payload && typeof payload === 'object' ? payload : {},
      env: env === null ? process.env : env,
    });
    return await emit.emitOutcomeObserved({
      projectRoot,
      record,
      deadlineMs,
    });
  } catch {
    return null;
  }
}

/**
 * The one locked mutation protocol for the execution ledger (TASK-027). Never mutates
 * the ledger without lock ownership; journals the event when the lock cannot be taken.
 * @param {{ type: string, receipt?: object, vibecode?: boolean, requestKey?: string|null, promptKey?: string|null }} event
 * @param {{ projectRoot: string, payload?: object, harness?: string, signal?: AbortSignal,
 *   deadlineMs?: number, routeState?: object|null, fallbackLedger?: object|null }} options
 * @returns {Promise<{ committed?: boolean, journaled?: boolean, rejected?: boolean,
 *   eventId: string|null, value?: *, drained?: number, quarantined?: number, reason?: string }>}
 */
export async function recordLedgerEvent(event, {
  projectRoot,
  payload = {},
  harness = 'unknown',
  signal,
  deadlineMs,
  routeState = null,
  fallbackLedger = null,
} = {}) {
  if (!projectRoot || !event || !LEDGER_EVENT_TYPES.has(event.type)) {
    return { rejected: true, eventId: null, reason: 'invalid-event' };
  }
  const eventId = newEventId();
  const target = ledgerPath(projectRoot, payload);
  // Hoisted so the post-commit outcome emitter sees the same state snapshot
  // the lock callback evaluated (a fresh read could observe a re-route).
  let lockedRouteState = routeState || await readRouteState(projectRoot, payload);
  if (event.type === 'receipt' && TASK_OWNED_RECEIPT_KINDS.has(event.receipt?.kind)) {
    if (event.receipt.taskInstanceId && event.receipt.taskInstanceId !== lockedRouteState?.taskInstanceId) {
      return { rejected: true, eventId, reason: 'receipt-task-mismatch' };
    }
    event = { ...event, receipt: { ...event.receipt,
      taskInstanceId: lockedRouteState?.taskInstanceId || null, sessionKey: sessionIdentity(payload) } };
  }
  // The descriptor the post-commit emitter must fire (lock-local `value` is
  // nested two levels deep in the lock result — a hoisted ref is clearer).
  let emittedOutcome = null;
  const outcome = await withLedgerLock(target, { signal, deadlineMs }, async () => {
    const liveState = await readRouteState(projectRoot, payload);
    if (lockedRouteState?.taskInstanceId && liveState?.taskInstanceId
      && lockedRouteState.taskInstanceId !== liveState.taskInstanceId) {
      return { committed: false, rejected: true, eventId, reason: 'active-task-changed' };
    }
    const state = liveState || lockedRouteState;
    lockedRouteState = state || null;
    const current = await readExecutionLedger(projectRoot, payload);
    let ledger = withScopeRef(liveBaseLedger(event, current, payload, state, harness, fallbackLedger, projectRoot), await currentScopeRef(projectRoot, payload));
    await spoolOutgoingEpisode(target, current, ledger);
    // Reconcile pending journaled events first — inside this caller's acquired lock and
    // before its own evidence, so a timed-out writer's receipt is never stranded.
    const drained = await drainJournal(target, { ledger, payload, signal, deadlineMs, projectRoot });
    ledger = drained.ledger;
    let value;
    if (event.type === 'receipt') {
      // TASK-009 (BL-011): stamp the routed playbook on the ledger so the floor
      // fold can classify repro receipts at apply time — including journaled
      // replays, where the ledger's own stamp is the only playbook carrier.
      // A lost route state (state null) keeps the stamp the request already had.
      const playbookId = state?.routeSummary?.playbookId || null;
      if (state && ledger.playbookId !== playbookId) {
        ledger = { ...ledger, playbookId };
      }
      // Playbook trace signals: the selection reason and the route's taskType
      // (proportionality) ride the same route summary. Persisted so the trace
      // derives identically on journaled replays, where no route state is passed.
      const playbookReason = state?.routeSummary?.playbookReason || null;
      if (state && playbookReason && ledger.playbookReason !== playbookReason) {
        ledger = { ...ledger, playbookReason };
      }
      const routeTaskType = state?.routeSummary?.taskType || null;
      if (state && routeTaskType && ledger.taskType !== routeTaskType) {
        ledger = { ...ledger, taskType: routeTaskType };
      }
      if (event.receipt.taskInstanceId && event.receipt.taskInstanceId !== state?.taskInstanceId) {
        return { committed: false, rejected: true, eventId, reason: 'receipt-task-mismatch' };
      }
      const stampedReceipt = TASK_OWNED_RECEIPT_KINDS.has(event.receipt.kind)
        ? { ...event.receipt, taskInstanceId: state?.taskInstanceId || null, sessionKey: sessionIdentity(payload) }
        : event.receipt;
      const applied = applyReceiptToLedger(ledger, stampedReceipt, { vibecode: event.vibecode === true, projectRoot });
      if (!applied) return { committed: false, eventId, reason: 'invalid-receipt' };
      ledger = applied.ledger;
      // TASK-005 (FR-005): completion receipts (write/verification terminal
      // fields — source receipts carry no outcome signal) mint a descriptor
      // the CALLER emits: record-execution.mjs for the hook path, the
      // `--record` CLI for direct invocation. Emitted via the shared seam,
      // never inside the lock.
      if (event.receipt?.kind === 'write' || event.receipt?.kind === 'verification') {
        value = {
          outcome: {
            verdict: event.receipt.success === true ? 'VERIFIED' : 'FAILED',
            source: `receipt-${event.receipt.kind}`,
            routeId: state?.requestKey ?? ledger?.requestKey ?? null,
            routeFingerprint: ledger?.routeFingerprint ?? state?.fingerprint ?? null,
            ledgerKey: `sess-${sessionIdentity(payload)}`,
            evidenceIds: event.receipt.toolUseId ? [String(event.receipt.toolUseId).slice(0, 160)] : [],
            cost: { latencyMs: null, rounds: Number.isFinite(ledger?.continuationCount) ? ledger.continuationCount : null },
            reviewActions: [],
            // TASK-C85-016 (BL-016): per-pair tracking — nullable, additive.
            implementer: pairIdentity(event.receipt?.implementer ?? payload.implementer),
            reviewer: pairIdentity(event.receipt?.reviewer ?? payload.reviewer),
            reviewVerdict: pairIdentity(event.receipt?.reviewVerdict ?? payload.reviewVerdict),
          },
        };
      }
    } else if (event.type === 'continuation') {
      ledger = applyContinuationToLedger(ledger, event);
    } else if (event.type === 'notified') {
      ledger = { ...ledger, notified: true, ...(stateMarker(event) ? { lastBlockState: stateMarker(event) } : {}), updatedAt: Date.now() };
    } else if (event.type === 'handback') {
      ledger = applyHandbackToLedger(ledger, event);
    } else if (event.type === 'wait-released') {
      ledger = applyWaitReleased(ledger, event);
    } else if (event.type === 'resumable-run') {
      // TASK-005 (FR-005): a resumable-run pointer is the interrupted-run
      // terminal event — emit `outcome.observed` verdict INTERRUPTED exactly
      // ONCE per task. The ledger's `outcomes` dedupe slot (carried across
      // re-keys by carriedEvidenceLedger) suppresses journal replays and
      // resume-fold re-emissions; `run` pointers that fail to apply never
      // mint an outcome.
      const resumableBefore = ledger?.resumableRun || null;
      ledger = applyResumableRunToLedger(ledger, event.run);
      const resumableApplied = ledger.resumableRun !== resumableBefore;
      const runKey = typeof event.run?.taskId === 'string' && event.run.taskId
        ? String(event.run.taskId).slice(0, 160)
        : null;
      if (resumableApplied && runKey) {
        const prior = Array.isArray(ledger.outcomes) ? ledger.outcomes : [];
        if (!prior.some((entry) => entry?.verdict === 'INTERRUPTED' && entry?.runKey === runKey)) {
          ledger = {
            ...ledger,
            outcomes: [...prior, { verdict: 'INTERRUPTED', runKey, at: Date.now() }]
              .slice(-MAX_LEDGER_OUTCOMES),
          };
          emittedOutcome = {
            verdict: 'INTERRUPTED',
            source: 'resumable-run',
            runId: `run-${runKey.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
            routeId: state?.requestKey ?? ledger?.requestKey ?? null,
            routeFingerprint: ledger?.routeFingerprint ?? state?.fingerprint ?? null,
            ledgerKey: `sess-${sessionIdentity(payload)}`,
            evidenceIds: [],
            cost: { latencyMs: null, rounds: null },
            reviewActions: [],
          };
          value = {
            outcome: {
              verdict: 'INTERRUPTED',
              source: 'resumable-run',
              runId: `run-${runKey.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
              routeId: state?.requestKey ?? ledger?.requestKey ?? null,
              routeFingerprint: ledger?.routeFingerprint ?? state?.fingerprint ?? null,
              ledgerKey: `sess-${sessionIdentity(payload)}`,
              evidenceIds: [],
              cost: { latencyMs: null, rounds: null },
              reviewActions: [],
            },
          };
        }
      }
    } else if (event.type === 'stop-progress') {
      if (!current && drained.applied === 0) {
        // A stop with no ledger at all creates nothing (historic noteStopProgress shape).
        return { committed: true, eventId, value: { reentrant: false }, drained: 0, quarantined: 0 };
      }
      const applied = applyStopProgressToLedger(ledger);
      ledger = applied.ledger;
      value = applied.value;
    }
    await writeJsonAtomic(target, ledger);
    // Consume the journal only after the ledger write landed: a crash before this line
    // leaves the journal intact and the next drain re-applies idempotently by eventId.
    if (drained.commit) await drained.commit();
    // The continuation sidecar was already merged into `current` (and therefore into
    // the ledger just written): its ticks are now durable state, so the sidecar is
    // retired. W3-LED1: the retire runs under the sidecar-local lock and re-merges
    // a tick that landed between the ledger read and the write — removing the
    // sidecar unlocked deleted a durable tick outright. A busy sidecar lock skips
    // the retire entirely: the file re-merges idempotently on the next read
    // (merge gate sidecarAt > ledgerAt, notified OR-ed) and the next commit retires it.
    try {
      await withAsyncLock(
        continuationSidecarPathFor(target),
        { signal, deadlineMs: deadlineMs ?? LOCK_MAX_SLICE_MS },
        async () => {
          const base = await readJson(target, null);
          const remerged = await mergeContinuationSidecar(base, target);
          if (remerged && remerged !== base) {
            await writeJsonAtomic(target, remerged);
          }
          try { await fs.rm(continuationSidecarPathFor(target), { force: true }); } catch {}
        },
      );
    } catch {
      // retire is best-effort post-commit; the sidecar re-merges idempotently
    }
    return { committed: true, eventId, value, drained: drained.applied, quarantined: drained.quarantined };
  });
  if (outcome.ok) {
    // TASK-005 (FR-005): ledger-owned terminal events emit their outcome
    // descriptor after the commit — never inside the lock (the emit runs its
    // own bounded write) and never for the caller-owned receipt path
    // (record-execution.mjs / --record emit those).
    if (event.type === 'resumable-run' && emittedOutcome) {
      try {
        await emitTerminalOutcome({
          projectRoot,
          outcome: emittedOutcome,
          payload,
          harness,
        });
      } catch { /* telemetry must never block the ledger */ }
    }
    // Sampled bounded dir sweep (BUG-C21-11): runs outside the ledger lock so a
    // contended acquisition never pays sweep latency. Advisory — never throws.
    // BUG-C23-10: a persistent failure is still surfaced as a bounded degrade.
    try { await maybeSweepExecLedgerDir(path.dirname(target)); } catch (error) { noteSweepFailure(error); }
    // Field #8: per-session route-state sidecars (cache/route-state/<session>.json) were never
    // pruned (1,513 files in one consumer). Same bounded sampled sweep: 30-day age cap, count
    // cap only for files idle > 24 h, so a live session's route state is never evicted.
    try {
      await maybeSweepExecLedgerDir(path.join(path.dirname(path.dirname(target)), 'route-state'), { maxFiles: 400 });
    } catch (error) { noteSweepFailure(error); }
    return outcome.value;
  }

  // Fail-closed: the acquisition budget expired or the wait aborted. The main ledger is
  // NEVER mutated unlocked — journal the event once; the next acquired lock reconciles it.
  const record = buildJournalRecord({ event, eventId, payload, routeState: lockedRouteState || null });
  const journalResult = await appendJournalRecord(target, record, { signal, deadlineMs });
  if (journalResult.ok) return { journaled: true, eventId };
  // F-4: continuation/notified are counter state, not journal rows — a journal-full
  // (or journal-unavailable) rejection must still advance the counter or
  // MAX_CONTINUATIONS fires late/never. Land the tick in the sidecar the evaluator
  // merges; only a sidecar write failure is a real rejection.
  if (event.type === 'continuation' || event.type === 'notified') {
    const sidecar = await bumpContinuationSidecar(target, { ...event, taskInstanceId: lockedRouteState?.taskInstanceId || null });
    if (sidecar.ok) return { counted: true, eventId, reason: journalResult.reason };
  }
  return { rejected: true, eventId, reason: journalResult.reason };
}

// TASK-009 (BL-011): an evidence attestation rides a receipt as the bounded
// ARCH §Evidence Schema tuple {class, surface, result, claim}. Attestation
// surfaces, checked in order: `payload.evidence` (the `--record` CLI and
// in-proc callers), `payload.tool_input.evidence` (tools that pass extra
// input fields through), and a leading `UKIT_EVIDENCE=class=…;surface=…` env
// assignment on a Bash command (the one channel a model can mint through an
// ordinary Bash call). Values are bounded strings only — no tool output.
function normalizeEvidenceAttestation(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const clean = {};
  for (const key of JOURNAL_EVIDENCE_FIELDS) {
    const field = value[key];
    if (field === undefined || field === null || field === '') continue;
    const text = String(field).slice(0, EVIDENCE_FIELD_MAX);
    if (key === 'result' && !EVIDENCE_RESULTS.has(text)) continue;
    clean[key] = text;
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

function parseCommandEvidence(command) {
  const text = String(command || '').trim();
  const match = text.match(/^UKIT_EVIDENCE=((?:"[^"]*")|(?:'[^']*')|(?:\S+))/);
  if (!match) return null;
  let token = match[1];
  if (
    (token.startsWith('"') && token.endsWith('"'))
    || (token.startsWith("'") && token.endsWith("'"))
  ) {
    token = token.slice(1, -1);
  }
  const fields = {};
  for (const part of token.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      if (!('class' in fields)) fields.class = trimmed;
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    const fieldValue = trimmed.slice(eq + 1).trim();
    if (JOURNAL_EVIDENCE_FIELDS.includes(key) && fieldValue) {
      fields[key] = fieldValue;
    }
  }
  return normalizeEvidenceAttestation(fields);
}

function receiptEvidenceAttestation(payload, toolInput) {
  return (
    normalizeEvidenceAttestation(payload?.evidence)
    || normalizeEvidenceAttestation(toolInput?.evidence)
    || parseCommandEvidence(toolInput?.command)
  );
}

// TASK-027: the receipt is classified (kind, file, command, targeted/broad scope) from the
// advisory route state BEFORE locking — that read is read-only — and then applied through
// recordLedgerEvent, which owns the fail-closed lock/journal protocol.
export async function recordExecutionReceipt({
  projectRoot,
  payload = {},
  toolName = payload.tool_name,
  harness = 'unknown',
  signal,
  deadlineMs,
} = {}) {
  if (!projectRoot || !toolName) return { rejected: true, eventId: null };
  const routeState = await readRouteState(projectRoot, payload);
  const failed = payload.hook_event_name === 'PostToolUseFailure' || explicitError(payload);
  const exitCode = extractExitCode(payload);
  const success = !failed && (exitCode === null || exitCode === 0);
  const toolInput = payload.tool_input || {};
  const evidence = receiptEvidenceAttestation(payload, toolInput);
  const ownerCheck = toolName === 'Bash' && !classifyVerifierCommand(toolInput.command).base && runsOwnerCheck(toolInput.command, routeState);
  const bashScope = toolName === 'Bash'
    ? bashWorkspaceScope(toolInput.command, projectRoot, payload.cwd, payload?.session_id || payload?.sessionId)
    : { root: projectRoot, foreign: false };
  const workspaceRoot = bashScope.root;
  const workspaceFp = workspaceFingerprint(workspaceRoot);
  const receipt = {
    ts: Date.now(),
    toolName,
    toolUseId: payload.tool_use_id || null,
    success,
    exitCode,
  };
  if (toolName === 'Bash' && hostTimedOut(payload)) receipt.timedOut = true;
  const featureRun = routeState?.routeSummary?.playbookId === playbookExecution.FEATURE_PLAYBOOK_ID;

  const policy = routeState?.routeSummary?.executionContract?.releasePolicy;
  if (toolName === 'Bash' && !bashScope.foreign && policy?.kind === 'conditional-release'
    && String(toolInput.command || '').trim() === policy.preflight && Number.isInteger(exitCode)) {
    receipt.releasePreflight = { command: policy.preflight, failed: exitCode !== 0, exitCode,
      taskInstanceId: routeState.taskInstanceId, workspaceFp };
  }
  const toolResponse = payload.tool_response ?? payload.tool_output ?? payload.tool_result;
  // A host-backgrounded Bash call answers immediately with a launch acknowledgement: the
  // command has not finished, so that response carries no exit status. It must never mint
  // verification or operation evidence (completion arrives later, outside this tool event).
  const backgroundLaunchAck = toolName === 'Bash' && isBackgroundLaunchAck(toolResponse);
  const bgCompletion = toolName === 'Read'
    ? await backgroundCompletionFor({ projectRoot, payload, toolInput, toolResponse, routeState }) : null;
  // Every native goal of the contract is tried in order; each adapter only recognizes its own domain's commands
  // (git verbs/ls-remote vs service mutation/deploy script/curl), so a multi-operation task banks both proofs.
  const nativeGoals = contractOperationGoals(routeState?.routeSummary?.executionContract);
  // One receipt per matching goal: `git push && ./deploy.sh` banks git-integrity AND service-runtime proofs.
  const nativeReceipts = backgroundLaunchAck || toolName !== 'Bash' || bashScope.foreign ? []
    : nativeGoals.map((goal) => bashOperationReceipt(toolInput.command, toolResponse, success, goal, { sessionId: explicitSessionId(payload), harness })).filter(Boolean);
  const operationReceipt = backgroundLaunchAck ? null : cronOperationReceipt(toolName, toolInput, toolResponse, success, { sessionId: explicitSessionId(payload), harness })
    || nativeReceipts[0]
    || (toolName === 'Bash' && !bashScope.foreign
      ? releaseOperationReceipt(toolInput.command, toolResponse, success, { sessionId: explicitSessionId(payload), harness, candidate: cleanTreeCandidate(projectRoot) })
      : null);
  if (nativeReceipts.some((r) => r.operation.domain === 'git-integrity')
    && gitRunsElsewhere(toolInput.command, toolInput, payload.cwd, projectRoot)) receipt.elsewhere = true;
  // An absent native exit is not successful execution, even when no error flag was supplied —
  // except where the host's own contract carries the proof (see hostProvesCleanBashExit).
  const exitUnproven = toolName === 'Bash' && (!preservesNativeOperationExit(toolInput.command)
    || malformedNativeExitPayload(payload) || (exitCode === null && !hostProvesCleanBashExit(harness, payload, toolResponse)));
  const extraOperations = operationReceipt === nativeReceipts[0] ? nativeReceipts.slice(1) : [];
  if (bgCompletion && !bgCompletion.rejected) {
    Object.assign(receipt, bgCompletion);
  } else if (operationReceipt) {
    Object.assign(receipt, operationReceipt);
    if (exitUnproven) { receipt.exitStatusUnproven = true; receipt.success = false; }
  } else if (routeState?.routeSummary?.executionContract?.stateVerification === true
    && (STATE_OBSERVATION_TOOLS.has(toolName) || (toolName === 'Bash' && !bashScope.foreign && !isVerificationCommand(toolInput.command)))) {
    receipt.kind = 'state';
    receipt.command = String(toolInput.command || toolInput.task_id || toolInput.shell_id || '').slice(0, 200);
    Object.assign(receipt, stateReceiptShape(toolName, toolInput, toolResponse, routeState.routeSummary.executionContract));
  } else if (toolName === 'Read' || toolName === 'Grep' || toolName === 'Glob') {
    receipt.kind = 'source';
    receipt.file = toolInput.file_path || toolInput.path || null;
  } else if (toolName === 'Edit' || toolName === 'Write') {
    receipt.kind = 'write';
    receipt.file = toolInput.file_path || toolInput.path || toolInput.paths?.[0] || null;
    // External scratch artifacts are not product mutations. Keep them out of write debt/proof entirely;
    // otherwise a /tmp report resurrects implementation obligations on a read-only investigation.
    if (typeof receipt.file === 'string') {
      const relative = path.relative(path.resolve(projectRoot), path.resolve(projectRoot, receipt.file));
      if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        return { rejected: true, eventId: null, reason: 'outside-product-workspace' };
      }
    }
  } else if (toolName === 'Bash' && !bashScope.foreign && !skippedAbsentScript(toolInput.command, payload.cwd || projectRoot)
    && ((countsAsVerification(toolInput.command, !receipt.success || backgroundLaunchAck, bashAllText(toolResponse))
      && !(receipt.success && testRunsElsewhere(toolInput.command, toolInput, payload.cwd, workspaceRoot))) || evidence || ownerCheck)) {
    // TASK-009 (BL-011): a Bash command carrying an evidence attestation
    // records as a verification receipt even when the command is not a known
    // test runner — a repro command, a trace, a one-off check. The typed
    // verdict stays restricted to real verification commands: attestation
    // alone must never mint verification evidence.
    receipt.kind = 'verification';
    receipt.taskInstanceId = routeState?.taskInstanceId || null;
    receipt.sessionKey = sessionIdentity(payload);
    receipt.command = String(toolInput.command || '').trim();
    // A pipe-masked runner status (exit 0 from `| tail`) is not evidence of a pass.
    const recognizedRunner = ownerCheck || countsAsVerification(toolInput.command, !receipt.success || backgroundLaunchAck, bashAllText(toolResponse)); if (ownerCheck) receipt.ownerCheck = true;
    const attestedProgram = Boolean(evidence) && !recognizedRunner;
    const maskDetail = {};
    const maskedStage = !ownerCheck && (recognizedRunner || attestedProgram)
      ? maskedVerificationStage(toolInput.command, 0, { attested: attestedProgram, detail: maskDetail }) : null;
    if (backgroundLaunchAck) receipt.backgroundTaskId = backgroundTaskIdOf(toolResponse);
    if (!backgroundLaunchAck && receipt.success) {
      if (exitCode === 0) receipt.exitProof = 'native-exit';
      else if (exitCode === null && hostProvesCleanBashExit(harness, payload, toolResponse)) receipt.exitProof = 'host-contract';
    }
    if (backgroundLaunchAck && receipt.success) {
      receipt.success = false;
      receipt.exitStatusUnproven = true;
      if (ledgerMessageEmitter) {
        try { ledgerMessageEmitter(`${JSON.stringify({ systemMessage: isOmpBackgroundId(receipt.backgroundTaskId) ? `UKit execution-ledger: UNSUPPORTED_EVIDENCE — omp job ${receipt.backgroundTaskId} has no exit status and cannot count as a pass; run the verification once in the foreground (async:false) for a native exit.` : `UKit execution-ledger: background verification ${receipt.backgroundTaskId || '(unknown id)'} is pending. Wait for the same job; do not launch a duplicate. After the host task-notification, Read its tasks/<id>.output through the final exit footer to ingest completion; Bash/grep does not ingest it.` })}\n`); } catch { /* advisory */ }
      }
    } else if (maskedStage && receipt.success && recognizedRunner
      && (exitCode === 0 || (exitCode === null && hostProvesCleanBashExit(harness, payload, toolResponse)))
      && printedRunnerStatus(toolInput.command, toolResponse) !== null) {
      // The wrapper exited cleanly AND printed the runner's own status as its last line.
      const printed = printedRunnerStatus(toolInput.command, toolResponse);
      receipt.exitCode = printed;
      receipt.exitProof = 'printed-status';
      receipt.success = printed === 0;
    } else if (maskedStage && receipt.success) {
      receipt.success = false;
      receipt.exitStatusUnproven = true;
      noteUnprovenExitStatus(maskedStage, maskDetail, toolInput.command);
    } else if (receipt.success && recognizedRunner && malformedNativeExitPayload(payload)) {
      // F-4: a malformed native payload (exit field present but non-numeric/null, or a result
      // container of the wrong type) is unproven input — fail closed, never mint a passing
      // verification receipt from it. A wholly absent exit code stays host-legitimate.
      receipt.success = false;
      receipt.exitStatusUnproven = true;
      noteUnprovenExitStatus(`${receipt.command} (native exit payload malformed)`);
    } else if (receipt.success && recognizedRunner && executedTests(bashStdoutText(toolResponse)) === 0) {
      // V5-10: a clean exit with every test filtered out or skipped proves nothing.
      receipt.success = false;
      receipt.exitStatusUnproven = true;
      try { ledgerMessageEmitter?.(`${JSON.stringify({ systemMessage: `UKit execution-ledger: \`${receipt.command.slice(0, 160)}\` exited 0 but executed no test (none selected, or all skipped); it is NOT counted as passing verification. Check the file and name filter, then run it again.` })}\n`); } catch { /* an emitter failure never loses the ledger event */ }
    }
    // WS-C routed-verification receipt: a command counts as "targeted" when it matches the
    // routed plan (preferredOrder / primaryCommands). Off-plan verification still records
    // as broad — counted only when the route carried no commands at all. The resolved
    // scope travels with the receipt so a journaled replay needs no route state.
    const routedCommands = routedVerificationCommands(routeState?.routeSummary);
    if (routedCommands.length > 0) {
      const matched = routedCommands.find((cmd) => matchesRoutedCommand(receipt.command, cmd));
      receipt.scope = matched ? 'targeted' : 'broad';
    }
    // SPEC-typed-verdicts §2.1: every verification receipt mints a typed verdict record
    // (kind/evidence/verifier/headSha/baseSha/patchId/ts). Explicit payload.verdict
    // fields win so a hook or subagent verifier can attest its own kind and identity.
    if (recognizedRunner || (attestedProgram && receipt.exitStatusUnproven === true)) {
      receipt.verdict = mintVerificationVerdict(receipt, payload, workspaceRoot, projectRoot);
    }
  } else if (toolName === 'Bash' && (workspaceFp || (!bashScope.foreign && lightCheckShape(toolInput.command)))) {
    // Any other Bash: no evidence of its own. The receipt only carries the workspace
    // fingerprint so a verifiable tracked-file change can be attributed at apply time.
    receipt.kind = 'workspace';
  } else if ((toolName === 'Agent' || toolName === 'Task') && featureRun) {
    // Round 5: a subagent dispatch result is a HANDBACK — a claim plus identity, never
    // evidence by itself. Only a feature-implementation route records it; every other
    // playbook keeps the old untracked rejection (their ledgers are unchanged).
    const handback = playbookExecution.buildHandbackRecord({ toolInput, toolResponse, projectRoot, success });
    if (!handback) return { rejected: true, eventId: null };
    receipt.kind = 'handback';
    // A prompt-carried task marker binds the result to ITS task: a mismatch with the live
    // task is rejected by the task-ownership check in recordLedgerEvent (receipt-task-mismatch).
    if (handback.markerTaskId) receipt.taskInstanceId = handback.markerTaskId;
    delete handback.markerTaskId;
    receipt.handback = handback;
    if (handback.agentId) { receipt.agentId = handback.agentId; receipt.agentType = handback.agentType; }
  } else {
    // Untracked tool: no event, no lock, no write — same as the old unlocked early return.
    return { rejected: true, eventId: null };
  }
  // Round 5: attribute subagent tool receipts to their native agent identity (Claude Code
  // stamps agent_id/agent_type on a subagent's hook payloads). Hosts without it leave the
  // receipt unattributed — the run then reports UNSUPPORTED instead of guessing.
  if (featureRun && receipt.kind !== 'handback') {
    const agentId = playbookExecution.sanitizeAgentId(payload.agent_id);
    if (agentId) {
      receipt.agentId = agentId;
      const agentType = typeof payload.agent_type === 'string' ? payload.agent_type.slice(0, 64) : null;
      if (agentType) receipt.agentType = agentType;
      if (receipt.kind === 'write' && receipt.success && typeof receipt.file === 'string') {
        const digest = fileContentSha(path.resolve(projectRoot, receipt.file));
        if (digest) receipt.contentSha = digest;
      }
    }
  }
  if (receipt.kind === 'write' && receipt.success && typeof receipt.file === 'string' && !receipt.contentSha
    && typeof payload.ukit_parent_session_id === 'string' && payload.ukit_parent_session_id) {
    const digest = fileContentSha(path.resolve(projectRoot, receipt.file));
    if (digest) receipt.contentSha = digest;
  }
  if (toolName === 'Bash' && !bashScope.foreign && !backgroundLaunchAck && (receipt.kind === 'verification' || receipt.kind === 'workspace')) {
    const shape = lightCheckShape(toolInput.command);
    if (shape) {
      if (receipt.exitStatusUnproven === true) {
        // An unproven exit status (piped through tail, masked) says nothing by itself, but what the run PRINTED does: a
        // failure line is still a failure; with no failure line and at least one executed test it counts for the end of the
        // turn only (its strict verdict stays unproven for release and close-check).
        const shortfall = unprovenOutputShortfall(toolInput.command, bashAllText(toolResponse));
        if (lightOutputFailed(toolResponse) || shortfall === 'short') receipt.lightFailed = true;
        else if (receipt.kind === 'verification' && !shortfall && executedTests(bashAllText(toolResponse)) > 0 && !isReadOnlyBashCommand(toolInput.command)) receipt.lightCheck = shape;
      } else if (!success || lightOutputFailed(toolResponse)) receipt.lightFailed = true;
      else if (!isReadOnlyBashCommand(toolInput.command)) receipt.lightCheck = shape;
      if (!receipt.command) receipt.command = String(toolInput.command || '').trim().slice(0, 600);
    }
  }
  if (workspaceFp) {
    // A background completion is judged against the tree that was tested at LAUNCH, never today's tree.
    receipt.workspaceFp = bgCompletion && !bgCompletion.rejected && bgCompletion.workspaceFp ? bgCompletion.workspaceFp : workspaceFp;
    if (workspaceRoot === projectRoot) {
      const untracked = untrackedFingerprint(projectRoot);
      if (untracked) receipt.workspaceUntracked = untracked;
    } else {
      receipt.workspaceRoot = workspaceRoot;
      const ct = Number(gitOutput(['log', '-1', '--format=%ct'], workspaceRoot));
      if (Number.isFinite(ct) && ct > 0) receipt.workspaceHeadTs = ct * 1000;
    }
    if (toolName === 'Bash' && isReadOnlyBashCommand(toolInput.command)) receipt.bashReadOnly = true;
    if (toolName === 'Bash' && [IN_PLACE_EDIT, INLINE_SCRIPT_EDIT].some((edit) => edit.test(String(toolInput.command || '')))) receipt.bashEdits = true;
  }
  if (evidence) {
    receipt.evidence = evidence;
  }
  // A background completion keeps the folder of its launch.
  if (toolName === 'Bash') {
    const folder = runFolder(toolInput, payload.cwd, projectRoot, workspaceRoot);
    if (folder) receipt.folder = folder;
  }

  // TASK-C85-016 (BL-016): additive per-pair tracking fields — the caller
  // (hook payload or a future review lane) attests who implemented, who
  // reviewed, and the verdict. Nullable + bounded; absent → null on the
  // outcome descriptor so old ledgers stay valid.
  receipt.implementer = pairIdentity(payload.implementer ?? toolInput.implementer);
  receipt.reviewer = pairIdentity(payload.reviewer ?? toolInput.reviewer);
  receipt.reviewVerdict = pairIdentity(payload.reviewVerdict ?? toolInput.reviewVerdict);

  const vibecode = routeState?.routeSummary?.autonomyLevel === 'vibecode';
  const recorded = await recordLedgerEvent({ type: 'receipt', receipt, vibecode },
    { projectRoot, payload, harness, signal, deadlineMs, routeState });
  // One receipt event per extra matching goal (same toolUseId). This also bumps receipts.length/receiptSequence,
  // so the handback stateFingerprint counts the call more than once — it can only change the fingerprint, never seal.
  for (const extra of extraOperations) {
    await recordLedgerEvent({ type: 'receipt', vibecode, receipt: { ts: receipt.ts, toolName, toolUseId: receipt.toolUseId, exitCode, ...extra,
      ...(exitUnproven ? { exitStatusUnproven: true, success: false } : {}) } }, { projectRoot, payload, harness, signal, deadlineMs, routeState });
  }
  return recorded;
}

// F-15: mirror of isExplicitBroadVerificationRequest in
// template_project/.claude/hooks/verification-guard.sh — the guard uses this prompt signal to
// let a broad suite run under a targeted policy, so the completion gate must honor the
// same signal when it classifies the resulting broad receipt. Keep both lists in sync.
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

// The route cache strips prompt text (route-task.mjs *ForCache deletes it), so the live
// state is the only place the explicit-broad signal survives for the evaluator.
function explicitBroadVerificationRequested(state = {}) {
  const routingContext = state?.routingContext || {};
  return [
    routingContext.lastExplicitUserPromptText,
    routingContext.promptText,
  ].some((promptText) => isExplicitBroadVerificationRequest(promptText));
}

function requiredEvidence(state = {}) {
  return planRequiredEvidence(state?.routeSummary?.executionContract, state?.routeSummary);
}

function hardExpectedSourceFiles(routeSummary = {}) {
  const expected = Array.isArray(routeSummary?.expectedSourceFiles) ? routeSummary.expectedSourceFiles : [];
  const provenance = routeSummary?.expectedSourceProvenance;
  if (!Array.isArray(provenance) || expected.length === 0) return expected;
  const guesses = new Set(provenance.filter((e) => e && e.source === 'index-guess' && typeof e.file === 'string').map((e) => e.file));
  return guesses.size === 0 ? expected : expected.filter((file) => !guesses.has(file));
}

function delegatedChildLedgers(ledger = {}, cwd) {
  const parentId = ledger?.sessionId;
  const since = ledger?.taskStartedAt;
  if (!cwd || !parentId || !Number.isFinite(since)) return [];
  const dir = path.join(cwd, '.ukit', 'storage', 'cache', 'exec-ledger');
  let names;
  try {
    names = fsSync.readdirSync(dir).filter((n) => n.endsWith('.json'))
      .map((n) => { let t = 0; try { t = fsSync.statSync(path.join(dir, n)).mtimeMs; } catch { /* ignore */ } return [n, t]; })
      .sort((a, b) => b[1] - a[1]).slice(0, 256).map((e) => e[0]);
  } catch { return []; }
  const children = [];
  for (const name of names) {
    let child;
    try {
      const full = path.join(dir, name);
      if (fsSync.statSync(full).size > 4 * 1024 * 1024) continue;
      child = JSON.parse(fsSync.readFileSync(full, 'utf8'));
    } catch { continue; }
    if (!child || child.sessionId === parentId || child.parentSessionId !== safeSegment(parentId)) continue;
    children.push(child);
  }
  return children;
}

function delegatedVerificationReceipts(ledger = {}, cwd) {
  const since = ledger?.taskStartedAt;
  const out = [];
  for (const child of delegatedChildLedgers(ledger, cwd)) {
    const writtenAt = delegatedWriteTimes(ledger, cwd, [child]);
    if (!writtenAt.length) continue;
    const revisionAt = Math.max(...writtenAt.map((w) => w.ts));
    for (const r of Array.isArray(child.receipts) ? child.receipts : []) {
      if (r?.kind !== 'verification' || !(r.ts >= since) || r.workspaceRoot) continue;
      if (r.success === true && !(r.ts > revisionAt)) continue;
      out.push(r);
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

function delegatedWriteTimes(ledger = {}, cwd, children = null) {
  const since = ledger?.taskStartedAt;
  const writes = [];
  for (const child of children || delegatedChildLedgers(ledger, cwd)) {
    for (const r of Array.isArray(child.receipts) ? child.receipts : []) {
      if (r?.kind !== 'write' || r.success !== true || typeof r.file !== 'string' || !r.contentSha) continue;
      if (!(r.ts >= since) || r.workspaceRoot || isBookkeepingWrite(r.file)) continue;
      const abs = path.resolve(cwd, r.file);
      const rel = path.relative(path.resolve(cwd), abs);
      if (!rel || /^\.\.(?=$|[\\/])/.test(rel) || path.isAbsolute(rel)) continue;
      if (fileContentSha(abs) !== r.contentSha) continue;
      writes.push({ file: rel.split(path.sep).join('/'), ts: r.ts });
    }
  }
  return writes;
}

function delegatedWriteFiles(ledger = {}, cwd, children = null) {
  return [...new Set(delegatedWriteTimes(ledger, cwd, children).map((w) => w.file))];
}

const STATE_STOP_TOOLS = new Set(['TaskStop', 'KillShell', 'CronDelete']);
const STATE_CMD_PREFIX = String.raw`(?:(?:[A-Za-z_]\w*=\S*|command|builtin|time|nohup|sudo|exec|xargs|nice|stdbuf|setsid|${'e' + 'nv'})(?:\s+-\S+)*\s+)*`;
const STATE_KILL_CMD_RE = new RegExp(String.raw`(?:^|[;&|(]\s*|\bthen\s+|\bdo\s+)${STATE_CMD_PREFIX}(?:kill|pkill|killall)\b`);
const STATE_KILL0_RE = new RegExp(String.raw`(?:^|[;&|(]\s*)${STATE_CMD_PREFIX}kill\s+-0\b`);
const STATE_PROBE_CMD_RE = /(?:^|[;&|(]\s*|\b(?:sudo|xargs)\s+)(?:ps|pgrep|pstree|jobs|lsof|tmux\s+(?:ls|list-\w+)|screen\s+-ls|launchctl\s+(?:list|print)|systemctl\s+(?:status|is-active|list-\w+)|pm2\s+(?:ls|list|status)|docker\s+(?:ps|inspect)|kill\s+-0|crontab\s+-l|atq)\b/;
function stateConditionOf(toolResponse) {
  let obj = toolResponse;
  if (typeof obj === 'string') { try { obj = JSON.parse(obj); } catch { return null; } }
  if (!obj || typeof obj !== 'object') return null;
  const numeric = (scope, re) => {
    for (const [key, value] of Object.entries(scope)) {
      if (re.test(key) && typeof value === 'number' && Number.isFinite(value)) return value;
    }
    return null;
  };
  for (const scope of [obj, obj.details, obj.task, obj.job]) {
    if (!scope || typeof scope !== 'object') continue;
    const elapsed = numeric(scope, /^(?:elapsed|runtime|running_for|duration)/i);
    const limit = numeric(scope, /^(?:deadline|timeout|time_?limit|max_?(?:runtime|duration|seconds))/i);
    if (elapsed !== null && limit !== null) return elapsed > limit ? 'met' : 'unmet';
  }
  return null;
}
function mergeStateProof(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return { stopSeq: Math.max(a.stopSeq || 0, b.stopSeq || 0), observedAfterStop: a.observedAfterStop || b.observedAfterStop,
    terminalObserved: a.terminalObserved || b.terminalObserved, condition: b.condition ?? a.condition ?? null, boundObserved: a.boundObserved || b.boundObserved, targets: [...new Set([...(a.targets || []), ...(b.targets || [])])] };
}
function foldStateProof(proof, receipt, seq) {
  const prev = proof || { stopSeq: 0, observedAfterStop: false, terminalObserved: false, boundObserved: false, condition: null, targets: [] };
  const next = { ...prev, targets: [...new Set([...(prev.targets || []), ...(receipt.targets || [])])] };
  if (receipt.role === 'stop') { next.stopSeq = seq; next.observedAfterStop = false; next.terminalObserved = false; }
  else {
    if (receipt.bound !== false) {
      next.boundObserved = true;
      if (receipt.condition) next.condition = receipt.condition;
      if (prev.stopSeq > 0 && seq > prev.stopSeq && receipt.terminal === true) next.observedAfterStop = true;
      if (receipt.terminal === true) next.terminalObserved = true;
    }
  }
  return next;
}
const STATE_TERMINAL_STATUS_RE = /^(?:completed?|finished|exited|done|killed|stopped|cancell?ed|terminated|failed|errored|not[ _-]?found|missing|gone)$/i;
const STATE_ID_KEYS = ['id', 'task_id', 'taskId', 'job_id', 'jobId', 'shell_id', 'shellId', 'bash_id', 'bashId', 'agent_id', 'agentId'];
function stateJobRecords(toolInput, toolResponse) {
  let root = toolResponse;
  if (typeof root === 'string') { try { root = JSON.parse(root); } catch { return []; } }
  const records = [];
  const inputId = STATE_ID_KEYS.map((k) => toolInput?.[k]).find((v) => typeof v === 'string' && v);
  const walk = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > 4) return;
    if (Array.isArray(node)) { for (const item of node.slice(0, 200)) walk(item, depth + 1); return; }
    const status = [node.status, node.state].find((v) => typeof v === 'string');
    if (status !== undefined) {
      const id = STATE_ID_KEYS.map((k) => node[k]).find((v) => typeof v === 'string' && v) || (depth === 0 ? inputId : null);
      records.push({ id: id ? id.toLowerCase() : null, terminal: STATE_TERMINAL_STATUS_RE.test(status.trim()) });
      return;
    }
    for (const key of Object.keys(node)) {
      if (/^(?:tasks?|jobs?|shells?|agents?|details|result|results|items|data|processes)$/i.test(key)) walk(node[key], depth + 1);
    }
  };
  walk(root, 0);
  return records;
}
function stateReceiptShape(toolName, toolInput, toolResponse, contract) {
  const command = String(toolInput.command || '');
  const isKill = toolName === 'Bash' && STATE_KILL_CMD_RE.test(command) && !STATE_KILL0_RE.test(command);
  const role = STATE_STOP_TOOLS.has(toolName) || isKill ? 'stop' : 'observe';
  let text = '';
  try { text = (typeof toolResponse === 'string' ? toolResponse : JSON.stringify(toolResponse ?? '')).slice(0, 6000); } catch { text = ''; }
  const inputText = toolName === 'Bash' ? command.replace(/"[^"]*"|'[^']*'/g, ' ') : JSON.stringify(toolInput).slice(0, 2000);
  const haystack = `${inputText} ${text}`.toLowerCase();
  const wanted = contract?.stateTargets || [];
  const targetsSeen = wanted.filter((id) => haystack.includes(id));
  const probesState = toolName !== 'Bash' || STATE_PROBE_CMD_RE.test(command);
  const targets = role === 'observe' && !probesState ? [] : targetsSeen;
  const condition = role === 'observe' && contract?.stateConditionalStop === true ? stateConditionOf(toolResponse) : null;
  const records = role === 'observe' && probesState && toolName !== 'Bash' ? stateJobRecords(toolInput, toolResponse) : [];
  const terminalTargets = [];
  const liveTargets = [];
  let bashAbsent = false;
  for (const id of wanted) {
    const own = records.filter((r) => r.id === id);
    if (own.length === 0) continue;
    (own.every((r) => r.terminal) ? terminalTargets : liveTargets).push(id);
  }
  const idlessTerminal = wanted.length === 0 && records.length > 0 && records.every((r) => r.terminal);
  if (role === 'observe' && probesState && toolName === 'Bash') {
    const out = text.toLowerCase();
    for (const id of targetsSeen) (out.includes(id) ? liveTargets : terminalTargets).push(id);
    bashAbsent = wanted.length === 0 && /\bno such process\b|\bno (?:matching |running )?processes? (?:found|running)\b/.test(out) && !/command not found|permission denied/.test(out);
  }
  const terminal = wanted.length > 0 ? terminalTargets.length > 0 && liveTargets.length === 0 : (idlessTerminal || bashAbsent);
  return { role, condition, terminal, terminalTargets, liveTargets, targets, bound: wanted.length > 0 ? targets.length > 0 : probesState };
}
const STATE_OBSERVATION_TOOLS = new Set(['TaskStop', 'TaskOutput', 'TaskGet', 'TaskList', 'ListAgents', 'CronList', 'CronDelete', 'BashOutput', 'KillShell']);

function evidenceSatisfied(evidence, ledger = {}, state = {}, { cwd, light = false } = {}) {
  const routeSummary = state?.routeSummary || {};
  if (evidence === 'state-verification') {
    const contract = routeSummary.executionContract || {};
    const proof = ledger.stateProof;
    if (ledger.stateObserved !== true || !proof) return false;
    if ((contract.stateTargets || []).some((id) => !(proof.targets || []).includes(id))) return false;
    if (proof.boundObserved !== true) return false;
    if (contract.stateAction === true) return proof.observedAfterStop === true || proof.terminalObserved === true;
    if (contract.stateConditionalStop === true) {
      if (proof.stopSeq > 0) return proof.observedAfterStop === true || proof.terminalObserved === true;
      return proof.terminalObserved === true || proof.condition === 'unmet';
    }
    return true;
  }
  if (evidence === 'release-publication') return releasePublicationMissing(state, ledger, cwd) === null;
  if (evidence === 'report-artifact') {
    const artifact = routeSummary.executionContract?.reportArtifact;
    if (!cwd || typeof artifact !== 'string') return false;
    const target = path.resolve(cwd, artifact);
    const bank = evidenceBank(ledger, 'bankedWrites');
    if (bank[evidenceBankKey(artifact)] !== true && bank[evidenceBankKey(target)] !== true) return false;
    try { return fsSync.statSync(target).isFile() && fsSync.statSync(target).size > 0; } catch { return false; }
  }
  if (evidence === 'operation-verification') {
    const contract = scopedContract(state, ledger);
    // Publication-only contracts have no generic native goal. A retained recipe/legacy
    // class belongs to the same registry-bound postcondition, not an impossible null
    // policy. Never use registry proof to discharge a real Git/service goal.
    if (contract?.publication && !contract.operationGoal) {
      return releasePublicationMissing(state, ledger, cwd) === null;
    }
    return operationCompletionPolicy(contract, null, withGitAuthority(ledger, cwd))?.complete === true;
  }
  if (evidence === 'write-evidence') {
    const expected = hardExpectedSourceFiles(routeSummary);
    const delegated = delegatedWriteFiles(ledger, cwd);
    if (delegated.length > 0) {
      if (expected.length === 0) return true;
      const wanted = new Set(expected.map((f) => (typeof f === 'string' ? path.relative(path.resolve(cwd), path.resolve(cwd, f)).split(path.sep).join('/') : '')));
      if (delegated.some((f) => wanted.has(f))) return true;
    }
    if (routeSummary.executionContract?.taskKind && expected.length) {
      const bank = evidenceBank(ledger, 'bankedWrites');
      return expected.some((file) => typeof file === 'string' && (
        bank[evidenceBankKey(file)] === true
        || (cwd && bank[evidenceBankKey(path.resolve(cwd, file))] === true)
      ));
    }
    // A bookkeeping-only write (WORKLOG/STATUS/TASKS/MEMORY, runtime state) is not the implementation:
    // it satisfies write-evidence only when the request itself names that file.
    if (ledger.writeSucceeded !== true) return false;
    if (ledger.substantiveWrite !== false) return true;
    // Only bookkeeping was written: each written file must itself be named by the request.
    const written = (ledger.receipts || []).filter((r) => r?.kind === 'write' && r.success && r.file).map((r) => r.file);
    return written.length ? written.some((file) => promptNamesBookkeepingFile(state, file)) : promptNamesBookkeeping(state);
  }
  if (evidence === 'verification-evidence') {
    // Only the END of the turn is relaxed (light=true, evaluateCompletionContract): a check that ran after the last source edit,
    // succeeded and shows no failure. Release, close-check and the typed verdict keep the strict rules below.
    if (light && lightProofHolds(ledger) && !lightCheckVerdictStale(ledger, cwd) && !routeSummary.executionContract?.releasePolicy && !routeSummary.executionContract?.publication) return true;
    if (light && ownerNamedProseDocEditOnly(ledger, state) && !routeSummary.executionContract?.releasePolicy && !routeSummary.executionContract?.publication) return true;
    // SPEC-typed-verdicts §2.3: when a verdict record exists it governs — only a
    // CURRENT test-verified/live-verified verdict satisfies the gate. A stale or
    // check-only verdict does not, no matter what the legacy booleans say. With no
    // verdict record the boolean path below is unchanged (backward compatible).
    const verdicts = [ledger.verdict, ...(ledger.verdictHistory || [])].filter(Boolean);
    if (verdicts.length > 0) {
      // #7/#13: with no declared test command a current check-only verdict is the strongest
      // evidence the project can produce; a project with a test surface stays strict.
      const noTestSurface = () => !projectDeclaresTestCommand(verdicts.find((v) => v.workspaceRoot)?.workspaceRoot || cwd);
      return verdicts.some(
        (verdict) => (VERDICT_SATISFYING_KINDS.has(verdict.kind) || (verdict.kind === 'check-only' && noTestSurface()))
          && verdictCurrent(verdict, { cwd }).current === true,
      );
    }
    // WS-C: when the route names concrete verification commands, only a receipt that ran
    // one of them counts — an unrelated `yarn test` no longer satisfies the gate.
    // F-15: unless the user explicitly requested/approved a broad suite — the same
    // prompt signal verification-guard.sh honors — in which case a passing
    // scope='broad' receipt (verificationSucceeded) satisfies the gate too.
    const routedCommands = routedVerificationCommands(routeSummary);
    if (routedCommands.length > 0) {
      return ledger.targetedVerificationSucceeded === true
        || (explicitBroadVerificationRequested(state) && ledger.verificationSucceeded === true);
    }
    return ledger.verificationSucceeded === true;
  }
  if (evidence === 'impact-evidence') {
    // WS-C: when the route names expected source files, a read must cover one of them —
    // ANY read (e.g. docs) no longer satisfies the impact-evidence gate.
    const expectedFiles = hardExpectedSourceFiles(routeSummary);
    if (expectedFiles.length > 0) {
      const readFiles = Array.isArray(ledger.sourceFiles) ? ledger.sourceFiles : [];
      return readFiles.some((file) => expectedFiles.some((expected) => fileMatchesExpected(file, expected)));
    }
    return ledger.sourceSucceeded === true;
  }
  // TASK-C85-014 (BL-014): recipe evidence classes (verification-map.json
  // artifactClasses.<cls>.evidenceRequired) satisfy by receipt attestation /
  // playbook-finding bank — see receiptEvidenceSatisfied below.
  return receiptEvidenceSatisfied(evidence, ledger);
}

// ─── Receipt-class satisfaction (TASK-C85-014 fix round) ────────────────────
// Semantics identical to receiptEvidenceSatisfied in
// ukit/index/verification-map.mjs.
// A shared leaf is impossible — runtime/ must not static-import index/
// (partial installs break: the ledger runs with the reader absent) — so parity
// is enforced by tests/consistency/receiptSatisfactionParity.test.js instead.
// Any `|` alternative satisfies; the playbook-finding bank is latest-wins (a
// later 'missing' finding revokes an earlier 'satisfied' one, and a satisfied
// class survives receipt eviction via the bank). A failed attestation is not
// proof of the class.
export function receiptEvidenceSatisfied(requiredClass, ledger = {}) {
  const token = String(requiredClass || '').trim();
  const alternatives = token
    .split('|')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (alternatives.length === 0) return false;
  const matchesClass = (value) => {
    const cls = typeof value === 'string' ? value.trim() : '';
    return cls === token || alternatives.includes(cls);
  };
  // The banked latest-per-class status governs the receipt window; several
  // banked keys can match one anyOf token, so the newest entry wins. A
  // playbook-finding receipt folds into the bank regardless of its success
  // flag — the receipt scan below mirrors that.
  let bankedTs = -1;
  let bankedStatus = null;
  const bank = ledger?.playbookFindings;
  if (bank && typeof bank === 'object') {
    for (const [key, entry] of Object.entries(bank)) {
      if (!matchesClass(key)) continue;
      const ts = typeof entry?.ts === 'number' ? entry.ts : 0;
      if (ts >= bankedTs) {
        bankedTs = ts;
        bankedStatus = typeof entry?.status === 'string' ? entry.status : null;
      }
    }
  }
  const receipts = Array.isArray(ledger?.receipts) ? ledger.receipts : [];
  let attested = false;
  let scannedStatus = null;
  for (const receipt of receipts) {
    if (!receipt || typeof receipt !== 'object') continue;
    if (receipt.kind === 'playbook-finding') {
      if (matchesClass(receipt.class) && typeof receipt.status === 'string') {
        scannedStatus = receipt.status; // chronological — last write wins
      }
      continue;
    }
    if (receipt.success === false) continue;
    const cls = receipt?.evidence?.class;
    if (typeof cls === 'string' && alternatives.includes(cls.trim())) attested = true;
  }
  if (attested) return true;
  const findingStatus = bankedTs >= 0 ? bankedStatus : scannedStatus;
  return findingStatus === 'satisfied';
}

/** The user reads the last message only: after a continuation it has to stand alone, not answer the gate. */
export const CLOSING_MESSAGE = 'Your next final message replaces the previous one: give the user the whole result in plain words (what was wrong, what changed, what was checked, what is left) and do not mention this gate, receipts or the ledger. If it asks the owner for a decision, repeat in it the finding and the exact proposal the question is about.';

/** The command of the newest failing run that counts as the repro, so the agent can repeat it without guessing its text. */
function reproCommandText(ledger = {}) {
  const run = [...(ledger.receipts || [])].reverse().find((r) => r?.kind === 'verification' && r.success === false && typeof r.command === 'string' && r.command.trim());
  const text = run ? run.command.trim() : '';
  return text && text.length <= 300 && !/[\r\n]/.test(text) ? ` It was: ${text}` : '';
}

const ALREADY_THERE = ' If the requested behaviour is already there, change nothing: run the command that shows it and say so.';

function recoveryInstruction(missingEvidence, ledger = {}, routeSummary = {}, { cwd } = {}) {
  let instruction = null;
  // TASK-009 (BL-011): bug-fix floor instructions take precedence — the fix
  // loop needs the verbatim repro pair and the named mechanism, not more
  // generic write/verify pushes.
  const lastRun = [...(ledger.receipts || [])].reverse().find((r) => r?.kind === 'verification');
  if (lastRun?.exitStatusUnproven === true && isOmpBackgroundId(lastRun.backgroundTaskId) && !lastRun.backgroundCompletion
    && (missingEvidence.includes('repro-before') || missingEvidence.includes('repro-after') || missingEvidence.includes('root-cause'))) {
    instruction = `UNSUPPORTED_EVIDENCE: omp job ${lastRun.backgroundTaskId} has no exit status, so it is neither the failing repro nor the passing re-run. Run the original command once in the foreground (async:false, long enough timeout) for a native exit; do not poll, relaunch, or write docs. The bug-fix obligations are unchanged.`;
  } else if (missingEvidence.includes('repro-before')) {
    instruction = 'Reproduce the original failure verbatim on the defect surface and record it as the repro-before receipt (failing run). Run it as one plain command (no `&&`, `;` or pipe): the run after the fix must be the same text. Never revert, stash or undo a change that already works to get this run.';
  } else if (missingEvidence.includes('repro-after')) {
    instruction = `Re-run the original repro on the same surface after the fix and record the passing repro-after receipt — a different surface or unrelated green check is not the fix-proof. Use the exact text of the failing run, as one plain command.${reproCommandText(ledger)}`;
  } else if (missingEvidence.includes('root-cause')) {
    instruction = 'Record the root cause: attest the named mechanism (UKIT_EVIDENCE root-cause/instrumentation/behavioral-check with claim) — the rejected hypotheses and the surviving mechanism, one line each.';
  }
  if (!instruction && missingEvidence.includes('integration-verification') && !missingEvidence.includes('write-evidence')) {
    instruction = 'Worker changes are not yet verified together: in this session (not inside a worker), run the routed targeted verification once on the integrated state, after the last worker handback, and inspect its result. A worker\'s own pass does not count.';
  }
  const pendingJob = pendingBackgroundJob(ledger); // includes a job whose single WAIT was already released
  const contractKind = String(routeSummary?.executionContract?.taskKind || '').toUpperCase();
  const noSourceOrder = contractKind === 'OPERATIONAL'
    || (Boolean(routeSummary?.executionContract?.operationGoal) && hardExpectedSourceFiles(routeSummary).length === 0);
  if (!instruction && missingEvidence.includes('write-evidence') && (pendingJob || noSourceOrder)) {
    instruction = pendingJob
      ? `Background job ${pendingJob} is still pending: wait for its host task-notification, then Read its tasks/${pendingJob}.output through the exit footer. Do not edit source, do not relaunch the job; reconcile the checkpoint evidence instead.`
      : 'No source change is ordered by this request: do not make an Edit/Write. Reconcile the existing checkpoint evidence or report the handback precisely.';
  } else if (!instruction && missingEvidence.includes('write-evidence')) {
    if (!ledger.sourceSucceeded) {
      instruction = 'Pull one bounded indexed source slice, then make the requested Edit/Write in this continuation.' + ALREADY_THERE;
    } else if (ledger.writeAttempted && !ledger.writeSucceeded) {
      instruction = 'Recover from the failed mutation using the current error, then retry the smallest correct Edit/Write.';
    } else {
      instruction = 'Make the smallest correct Edit/Write now; do not end after more read-only analysis.' + ALREADY_THERE;
    }
  } else if (missingEvidence.includes('verification-evidence')) {
    // SPEC-typed-verdicts §2.3: a verdict record names its own recovery — stale gets
    // the stale-specific instruction, check-only names the missing surface. These
    // take precedence over the generic "run verification" wording below.
    if (!instruction && ledger.verdict && typeof ledger.verdict === 'object') {
      if (ledger.verdict.kind === 'check-only') {
        instruction = 'check-only does not satisfy this lane; verify on the real surface (run the feature / inspect the artifact).';
      } else if (ledger.verdict.kind !== 'unproven') {
        // An UNPROVEN verdict never satisfied the gate, so its currency is irrelevant: the
        // gap is the missing exit status (named below), not a stale head.
        const currency = verdictCurrent(ledger.verdict, { cwd });
        if (currency.current !== true) {
          const sha = ledger.verdict.headSha ? String(ledger.verdict.headSha).slice(0, 12) : 'unknown';
          const cause = currency.reason === 'workspace-changed'
            ? `source/test files changed since it ran at ${sha} (HEAD unchanged or not the cause)`
            : `head moved since ${sha}`;
          instruction = `Verification verdict is stale (${cause}). Re-run the routed verification at current head.`;
        }
      }
    }
    // A pipe-masked run is UNPROVEN, not failed: name the real gap (no provable exit status)
    // instead of telling the model to "fix the failure" of a run that may have passed.
    // Unproven never sets `verificationFailed`, so this must not key off that flag.
    const lastVerification = [...(ledger.receipts || [])].reverse().find((r) => r?.kind === 'verification');
    if (!instruction && lastVerification?.exitStatusUnproven === true) {
      if (isOmpBackgroundId(lastVerification.backgroundTaskId) && !lastVerification.backgroundCompletion) {
        instruction = `UNSUPPORTED_EVIDENCE: omp job ${lastVerification.backgroundTaskId} has no exit status, so it is not a pass. Run the same command once in the foreground (async:false, long enough timeout) for a native exit; do not poll, relaunch in background, or write docs.`;
      } else if (lastVerification.backgroundTaskId && !lastVerification.backgroundCompletion) {
        const id = lastVerification.backgroundTaskId;
        const hostExit = hostCompletionExit(ledger.transcriptPath, id);
        instruction = hostExit === null
          ? `Background verification ${id} has no ingested completion (pending or unsupported host evidence). Wait for the same job and its host task-notification; do not launch a duplicate. Then use Read on its tasks/${id}.output through the final exit footer. Bash/grep does not ingest completion; a footer without a matching host notification is not proof.`
          : `Background verification ${id} has host completion exit ${hostExit}, but no ingested completion receipt. Use Read on its tasks/${id}.output through the final exit footer (Bash/grep does not ingest completion). Do not rerun the completed job just to create evidence. If Read is rejected, check the matching launch, host notification, footer and output-file freshness; never fabricate a receipt.`;
      } else if (lastVerification.backgroundCompletion && backgroundLogWrapper(lastVerification.command)) {
        const wrap = backgroundLogWrapper(lastVerification.command);
        instruction = `Background verification ${lastVerification.backgroundTaskId} finished, but its exit status is unproven (the host footer covers only the echo). Use Read on the log file \`${wrap.file.replace(/`/g, "'")}\` and check its final \`<TAG>=\` line, or rerun the bare runner command once in the foreground. Do not rerun the wrapped form.`;
      } else {
        const rerun = provableRerunCommand(lastVerification.command);
        instruction = `The last verification (\`${verificationCommandLabel(lastVerification.command)}\`) exit status is unproven: its shell wrapper may mask or skip the runner (a pipeline is one possible cause). ${rerun ? `Run exactly this once, in the foreground: \`${rerun.replace(/`/g, "'")}\` — do not repeat the masked form. ` : ''}Run the bare verification command and inspect its exit code; for an actual pipeline, propagate the runner status with \`set -o pipefail\`.`;
      }
    }
    if (!instruction && ledger.verificationFailed) {
      instruction = 'Use the latest failed verification output, fix the failure, and rerun targeted verification.';
    } else if (!instruction) {
      const routedCommands = routedVerificationCommands(routeSummary);
      if (routedCommands.length > 0 && ledger.verificationSucceeded && !ledger.targetedVerificationSucceeded) {
        instruction = `Verification ran but did not match the routed plan (${routedCommands.slice(0, 3).join('; ')}). Run one of those and inspect its result before stopping.`;
      } else {
        instruction = 'Run the routed targeted verification now and inspect its result before stopping.';
      }
    }
  }
  // TASK-C85-014 (BL-014): a missing recipe receipt names the recipe's own
  // check and its capability-negotiated fallback receipt spec — never a
  // fabricated command.
  if (!instruction) {
    const recipe = routeSummary?.verificationRecipe;
    const recipeMissing = missingEvidence.filter((item) =>
      Array.isArray(recipe?.evidenceRequired) && recipe.evidenceRequired.includes(item));
    if (recipeMissing.length > 0) {
      instruction = [
        `The verification-map recipe for artifact class '${recipe.artifactClass || 'unknown'}' requires receipt class ${recipeMissing.join(', ')}.`,
        recipe.check ? `Check: ${recipe.check}` : null,
        recipe.fallback ? `Fallback receipt: ${recipe.fallback}` : null,
      ].filter(Boolean).join(' ');
    }
  }
  // WS-C: the target hint travels with the reason whenever impact evidence is missing and
  // the route names expected files — it must survive branch precedence above.
  if (missingEvidence.includes('impact-evidence')) {
    const expectedFiles = hardExpectedSourceFiles(routeSummary);
    if (expectedFiles.length > 0 && !expectedFiles.some(
      (expected) => (ledger.sourceFiles || []).some((file) => fileMatchesExpected(file, expected))
    )) {
      const hint = `Read the routed target files (${expectedFiles.slice(0, 3).join(', ')}) — reads of unrelated files do not count as impact evidence.`;
      instruction = instruction ? `${instruction} ${hint}` : hint;
    }
  }
  return instruction ?? 'Complete the current routed milestone before stopping.';
}

// Write evidence that exists only as a Bash workspace delta is supporting evidence, labelled so
// consumers never mistake it for tool-attributed proof. It never satisfies verification.
function writeEvidenceTier(ledger = {}) {
  return ledger.inferredWrite === true && ledger.directWrite !== true ? { evidenceTier: 'inferred' } : {};
}

// Lazy: a missing/unloadable intent module must degrade to the strict gate, never crash Stop.
async function resolveStopPhase(transcriptPath) {
  try {
    const mod = await import(new URL('./handoff-intent.mjs', import.meta.url).href);
    return await mod.resolveStopPhase(transcriptPath);
  } catch {
    return null;
  }
}
export { resolveStopPhase };

// Planning artifacts (docs/, tests/) are the only writes a handoff-create session may make.
const PLANNING_WRITE_PATH = /(?:^|\/)(?:docs|tests?)\//;
function wroteOutsidePlanningScope(ledger) {
  return (ledger?.receipts || []).some((r) => r?.kind === 'write'
    && typeof r.file === 'string' && r.file
    && !r.file.startsWith('bash-workspace:')
    && !PLANNING_WRITE_PATH.test(r.file.replace(/\\/g, '/')));
}

/**
 * Command-authority valve (RC-A). `phase` is the session's CURRENT handoff intent from
 * handoff-intent.mjs: 'create' is planning-only, 'review'/'neutral' (review, status, clear)
 * carry no implementation debt unless a write actually happened. The gate must never turn
 * a planning-only session into an "Edit/Write now" instruction. implement/fullstack keep
 * the normal gate. Returns a release decision or null.
 */
function phaseRelease(phase, ledger, missingEvidence) {
  if (!missingEvidence.some((item) => item === 'write-evidence' || item === 'verification-evidence')) return null;
  if (phase === 'create' && !wroteOutsidePlanningScope(ledger)) {
    return {
      continue: false,
      notify: true,
      gateRelease: 'planning-only',
      phase,
      missingEvidence,
      reason: 'UKit completion gate: handoff-create is planning-only, so write/verification evidence is not expected. Stop once the plan, spec and tasks are written; implementation needs /ukit:handoff-implement or /ukit:handoff-fullstack.',
    };
  }
  if ((phase === 'review' || phase === 'neutral') && ledger?.writeAttempted !== true) {
    return {
      continue: false,
      notify: true,
      gateRelease: 'phase-no-mutation',
      phase,
      missingEvidence,
      reason: `UKit completion gate: this ${phase === 'review' ? 'handoff-review' : 'handoff status/clear'} session made no change, so write/verification evidence is not expected. A review fix needs an actual edit plus a passing verification.`,
    };
  }
  return null;
}

// Request identity is the prompt (see evidencePromptKey): the router re-keys requestKey on
// every Edit/Write, so a requestKey mismatch alone must not discard the evidence — and the
// continuation budget — the request already accumulated. A different prompt keeps a clean slate.
// Shared by the completion contract and the playbook advisory so both judge the same
// request-scoped ledger (another prompt's evidence never counts).
function scopedContract(state, ledger) {
  const contract = state?.routeSummary?.executionContract;
  if (!contract?.operationGoal) return contract;
  const session = state?.sessionId || ledger?.sessionId;
  let goal = contract.operationGoal;
  // In-flight contracts retain their original semantics across tool reroutes. Reconcile
  // the conditional-absence correction only for the same native goal; never change
  // targets or discard the contract's existing code/verification obligations.
  if (goal.domain === 'scheduled-job' && goal.desiredState === 'absent'
    && goal.completionSemantics === 'execute-and-verify') {
    if (conditionalAbsenceGoal(state?.routingContext?.lastExplicitUserPromptText, goal.target)) {
      goal = { ...goal, completionSemantics: 'ensure-state' };
    }
  }
  const scoped = (g) => ({ ...g, scope: g.scope || (session ? `session:${session}` : null) });
  return { ...contract, operationGoal: scoped(goal),
    ...(Array.isArray(contract.operationGoals) ? { operationGoals: contract.operationGoals.map((g) => (g && typeof g === 'object' ? scoped(g) : g)) } : {}) };
}

// Gate-time local git truth for the remote-parity proof (cwd-bound, so it lives here, not in the pure evidence module).
function gitAuthority(cwd) {
  if (!cwd) return null;
  const head = gitOutput(['rev-parse', 'HEAD'], cwd);
  const branch = gitOutput(['symbolic-ref', '--short', 'HEAD'], cwd);
  if (!head || !branch) return null;
  const remote = gitOutput(['config', `branch.${branch}.remote`], cwd);
  const remoteUrl = remote ? gitOutput(['config', `remote.${remote}.url`], cwd) : null;
  // gitOutput conflates empty output with failure; cleanliness needs an explicit successful status read.
  let clean = false; let trackedClean = false;
  try {
    const status = execFileSync('git', ['status', '--porcelain'], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000,
    });
    clean = status.trim() === '';
    trackedClean = status.split('\n').every((line) => !line || line.startsWith('?? '));
  } catch { /* an unreadable working tree is not clean */ }
  // Annotated tags are peeled by --points-at; this state corroborates successful native tag execution.
  const tagsAtHead = (gitOutput(['tag', '--points-at', 'HEAD'], cwd) || '').split('\n').map((t) => t.trim()).filter(Boolean).slice(0, 16);
  return { head, branch, remote, remoteUrl, tagsAtHead, clean, trackedClean };
}
function withGitAuthority(ledger, cwd) {
  const gitAuth = ledger && Object.keys(ledger).length ? gitAuthority(cwd) : null;
  return gitAuth ? { ...ledger, gitAuthority: gitAuth } : ledger;
}

function effectiveRequestLedger(state = {}, ledger = {}, cwd = null) {
  if (state?.sessionId && ledger?.sessionId && state.sessionId !== ledger.sessionId) return {};
  if (state?.taskInstanceId || ledger?.taskInstanceId) {
    if (state?.predecessor && state?.taskInstanceId && ledger?.taskInstanceId
      && state.taskInstanceId !== ledger.taskInstanceId) {
      return reconcilePredecessorLedger(state, ledger, cwd) || {};
    }
    return state?.taskInstanceId && state.taskInstanceId === ledger?.taskInstanceId ? ledger : {};
  }
  const sameRequest = !ledger?.requestKey || !state?.requestKey
    || ledger.requestKey === state.requestKey
    || (ledger.promptKey && evidencePromptKey(state) === ledger.promptKey);
  return sameRequest ? ledger : {};
}

// Release postcondition. A request that ORDERS `npm publish` is complete only when trusted receipts
// (real Bash results recorded by the adapter - never agent prose) show the registry serving exactly the
// package.json version, and the local Git state agrees: a local release tag, if present, must DEREFERENCE
// (`^{commit}`, never the annotated tag-object SHA) to HEAD, or to an ancestor of HEAD with no shipped change
// since (publishedReleaseDrifted). A failed/missing publish with no registry proof
// stays missing. A registry that already serves the version counts as published, so a finished release is
// never re-published just to satisfy the gate.
// Release intent comes ONLY from the user's own affirmative order. A prohibition list ("No release, npm publish or CI.",
// "Do not: ... npm publish") keeps its negation across comma/and/or list items and under a prohibition header; only a
// explicit command can end a negated non-release clause, but bare list verbs cannot. Explicit publication
// prohibitions win over positive references elsewhere. Only the task's authoritative prompt is consulted.
// Keep a defect-contingent repair sentence together across soft line wraps. Its
// publication instruction becomes active only after an owned runtime write.
function defectRepairBranches(text) {
  return [...text.matchAll(/(?:^|\n|\.\s+)[ \t]*(?:[-*]|\d+[.)])?\s*((?:neu\s+(?:gap|phat hien|tim thay|co)|if\b)[^.!?]*(?:\.(?!\w)|$))/g)]
    .map((match) => match[1])
    .filter((branch) => !/\n\s*\n/.test(branch)
      && /^(?:neu\s+(?:gap|phat hien|tim thay|co)\s+(?:bug|loi)|if\s+[^,\n]*(?:bug|defect|error)\b)/.test(branch)
      && /\b(?:sua|fix|repair)\b/.test(branch));
}

export function promptOrdersNpmPublish(state = {}) {
  const prompt = state?.routingContext?.lastExplicitUserPromptText || '';
  return ordersPublication(prompt) && !publicationScope(prompt).prohibited;
}

function isConditionalRuntimeWrite(receipt, cwd) {
  if (receipt.kind !== 'write' || receipt.success !== true || !receipt.file || isBookkeepingWrite(receipt.file)) return false;
  // Older inferred Bash deltas have no paths: keep their conservative release demand.
  if (receipt.detail === 'bash-workspace-delta' && /^bash-workspace:/.test(receipt.file)) return true;
  const relative = cwd ? path.relative(path.resolve(cwd), path.resolve(cwd, receipt.file)) : String(receipt.file);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`)) return false;
  return !/^(?:\.ukit|\.cache|node_modules|docs|tests?|fixtures?)(?:[\\/]|$)/.test(relative)
    && !/^tmp(?:[\\/]|$)/.test(relative);
}

// Conditional repair is not a publication order until owned project source actually changes.
// Reuse the affirmative publication parser on the taken branch, including its negation rules.
function conditionalRepairOrdersPublish(state, ledger, cwd) {
  if (ledger?.substantiveWrite !== true || !cwd) return false;
  const text = String(state?.routingContext?.lastExplicitUserPromptText || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[^]*?```|~~~[^]*?~~~/g, '').replace(/^[ \t]*>.*$/gm, '');
  const defectBranches = defectRepairBranches(text);
  const verificationPurpose = /(?:^|\n)[ \t*#_-]*(?:muc tieu|goal|purpose|objective)\s*:[^\n]*\b(?:xac nhan|verify|confirm|validate)\b/.test(text);
  const legacyBranch = verificationPurpose ? text.match(/(?:^|\n|\.\s+)[ \t]*(?:\d+[.)]\s*)?(?:neu\s+co\s+source fix|if\s+(?:there is a\s+)?source fix)\s*:[^\n]*/)?.[0] : null;
  if (!defectBranches.length && !legacyBranch) return false;
  // bankedWrites keys are hashes, never filenames. Keep the runtime-write bit
  // separately so receipt-window eviction cannot activate a report-only branch.
  const projectWrite = ledger.conditionalRuntimeWrite === true
    || (ledger.receipts || []).some((receipt) => isConditionalRuntimeWrite(receipt, cwd));
  if (!projectWrite) return false;
  // Explicit task-wide publication prohibitions still dominate the conditional branch.
  if (/(?:do not|never|khong|chua)\s+(?:npm\s+)?publish\b|\bno\s+(?:release|publication)\b/.test(text)) return false;
  return defectBranches.some((branch) => promptOrdersNpmPublish({ routingContext: {
    lastExplicitUserPromptText: branch.replace(/^[^,\n]*[,\n]\s*/, '').replace(/\s*\n\s*/g, ' '),
  } })) || Boolean(legacyBranch && promptOrdersNpmPublish({ routingContext: {
    lastExplicitUserPromptText: legacyBranch.replace(/^[^:]*:/, 'Run '),
  } }));
}

function cleanTreeCandidate(cwd) {
  const head = gitOutput(['rev-parse', 'HEAD'], cwd);
  if (!head) return null;
  try {
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
    return String(dirty).trim() === '' ? head : null;
  } catch { return null; }
}

function hasNpmTarget(cwd) {
  try { return fsSync.statSync(path.join(cwd || process.cwd(), 'package.json')).isFile(); } catch { return false; }
}

// A routed native deploy (service-runtime goal on an operational/mixed contract) is proven by the operation
// layer (deploy receipt + post-deploy observation), never by the npm registry.
function nativeDeployContract(state) {
  const contract = state?.routeSummary?.executionContract;
  return contractOperationGoals(contract).some((goal) => goal.domain === 'service-runtime')
    && ['OPERATIONAL', 'MIXED'].includes(String(contract.taskKind || '').toUpperCase());
}

function releasePublicationMissing(state, ledger, cwd) {
  const routedPublication = state?.routeSummary?.executionContract?.publication === true
    && ordersPublication(state?.routingContext?.lastExplicitUserPromptText);
  if (!routedPublication && !promptOrdersNpmPublish(state)
    && !conditionalRepairOrdersPublish(state, ledger, cwd)) return null;
  if (nativeDeployContract(state) && (!hasNpmTarget(cwd) || !promptOrdersNpmPublish(state))) return null; // operation-verification owns the native deploy proof
  let pkg = null;
  try { pkg = JSON.parse(fsSync.readFileSync(path.join(cwd || process.cwd(), 'package.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return 'release-publication'; }
  if (!pkg?.name || !pkg?.version) return 'release-publication';
  const release = Object.values(ledger?.operationBank || {}).filter((entry) => entry && typeof entry === 'object');
  const view = release.map((entry) => entry.state).filter((proof) => proof?.operation?.domain === 'release'
    && proof.success === true && proof.operation.complete === true)
    .sort((a, b) => b.sequence - a.sequence)[0];
  const wanted = `published:${pkg.name}@${pkg.version}`;
  const mutation = release.map((entry) => entry.mutation).filter((proof) => proof?.operation?.domain === 'release'
    && proof.operation.target === 'npm-publish' && proof.taskInstanceId === ledger.taskInstanceId
    && proof.sessionKey === ledger.sessionKey).sort((a, b) => b.sequence - a.sequence)[0];
  if (view?.operation?.state !== wanted || view.taskInstanceId !== ledger.taskInstanceId
    || view.sessionKey !== ledger.sessionKey || !view.toolUseId || view.exitStatusUnproven
    || !mutation?.success || mutation.exitStatusUnproven || !mutation.toolUseId || mutation.operation.state !== wanted
    || !Number.isSafeInteger(mutation.sequence) || !Number.isSafeInteger(view.sequence)
    || view.sequence <= mutation.sequence || view.operation.scope !== mutation.operation.scope) return 'release-publication';
  const tagCommit = gitOutput(['rev-parse', '--verify', '--quiet', `v${pkg.version}^{commit}`], cwd);
  const head = gitOutput(['rev-parse', 'HEAD'], cwd);
  const publishedCandidate = mutation.operation.candidate;
  if (!publishedCandidate || !head || !mutation.operation.integrity || view.operation.integrity !== mutation.operation.integrity
    || view.operation.integrityFor !== `${pkg.name}@${pkg.version}`) return 'release-publication';
  if (tagCommit ? tagCommit !== publishedCandidate
    : head && publishedCandidate !== head && publishedReleaseDrifted(pkg, publishedCandidate, head, cwd)) return 'release-publication';
  // A repository that tags its releases (any v<semver> tag exists) must have tagged THIS version: without the
  // tag there is no immutable identity to tie the published artifact to. A repository that never tags keeps
  // the registry receipt as its only proof (the pre-P1 behaviour) instead of being blocked forever.
  if (!tagCommit && head && repoTagsReleases(cwd)) return 'release-publication';
  if (tagCommit && head && (tagCommit !== head || workingTreeShippedChange(pkg, tagCommit, cwd)) && publishedReleaseDrifted(pkg, tagCommit, head, cwd)) return 'release-publication';
  return null;
}

// P1-B: the published release is identified by the IMMUTABLE tag commit, not by the moving HEAD. A later
// commit must not invalidate a verified publication, but HEAD may only be ahead of the tag when (a) the tag
// commit is an ancestor of HEAD, (b) package.json AT THE TAG carries the published version, and (c) nothing
// the package ships changed between tag and HEAD (docs/tests/ledger-only follow-ups are fine; unshipped
// source is not). Every git failure is fail-closed: unknown means drifted.
function gitSucceeds(args, cwd) {
  try {
    execFileSync('git', args, { cwd, stdio: ['ignore', 'ignore', 'ignore'], timeout: 5000 });
    return true;
  } catch { return false; }
}

function packageFilePattern(entry) {
  const negated = entry.startsWith('!');
  let body = (negated ? entry.slice(1) : entry).replace(/^\.?\//, '');
  const dir = body.endsWith('/');
  if (dir) body = body.slice(0, -1);
  const source = body.split('**').map((part) => part.split('*')
    .map((seg) => seg.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')).join('.*');
  return { negated, regex: new RegExp(`^${source}(?:/.*)?$`) };
}

function shippedByPackage(pkg, file) {
  if (/^(?:package\.json|readme(?:\.[a-z]+)?|license(?:\.[a-z]+)?|licence(?:\.[a-z]+)?|changelog(?:\.[a-z]+)?)$/i.test(file)) return true;
  if (!Array.isArray(pkg?.files)) return true; // no allow-list: npm ships everything, so any change is shipped code
  const patterns = pkg.files.filter((entry) => typeof entry === 'string' && entry.trim()).map(packageFilePattern);
  const included = patterns.some((p) => !p.negated && p.regex.test(file));
  return included && !patterns.some((p) => p.negated && p.regex.test(file));
}

function publishedReleaseDrifted(pkg, tagCommit, head, cwd) {
  if (!gitSucceeds(['merge-base', '--is-ancestor', tagCommit, head], cwd)) return true;
  let taggedVersion = null;
  try {
    taggedVersion = JSON.parse(gitOutput(['show', `${tagCommit}:./package.json`], cwd) || 'null')?.version ?? null;
  } catch { return true; }
  if (taggedVersion !== pkg.version) return true;
  let changed = null;
  try {
    changed = execFileSync('git', ['diff', '--relative', '--name-only', '-z', tagCommit, head], { cwd, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return true; }
  if (String(changed).split('\0').filter(Boolean).some((file) => shippedByPackage(pkg, file))) return true;
  return workingTreeShippedChange(pkg, tagCommit, cwd);
}

export const _releaseDriftForTest = { publishedReleaseDrifted, workingTreeShippedChange };

function repoTagsReleases(cwd) {
  const tags = gitOutput(['tag', '--list', 'v[0-9]*'], cwd);
  return Boolean(tags && tags.trim());
}

// Uncommitted edits (tracked or untracked) to shipped files are not the published artifact either.
// A package below the repository root ships only its own folder, named from there (--relative, ./package.json).
function workingTreeShippedChange(pkg, tagCommit, cwd) {
  try {
    const tracked = execFileSync('git', ['diff', '--relative', '--name-only', '-z', tagCommit], { cwd, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    return `${tracked}${untracked}`.split('\0').filter(Boolean).some((file) => shippedByPackage(pkg, file));
  } catch { return true; }
}

// Resolve only explicit package-test predicates from native receipts. Unknown
// predicates, missing currency and evicted receipts remain pending, never false.
// The owner deferred this operation behind a condition ("after the restore passes", "sau khi ... dat", "if ...").
// Bounded clause check over the folded prompt: a clause that names the goal's operation AND a condition word.
const OPERATION_WORDS = { 'service-runtime': /\b(?:deploy|redeploy|restart|trien khai|khoi dong lai|[\w-]+\.sh)\b/, 'git-integrity': /\b(?:commit|push|tag|merge)\b/ };
// Real condition heads only: sequencing ("after they pass", trailing "once/when it is up") and concessive
// "even if" never defer; "(sau) khi ... dat|pass|xong|ok" is conditional on a result.
const DEFERRAL_WORDS = /(?:^|[\s,(:-])(?:only\s+(?:if|when)|if|unless|neu|chi khi|khi nao|(?:sau khi|khi)\s+(?:[^,]{0,60}\s)?(?:dat|pass(?:es)?|xong|ok))\b/;
// "check/see/verify if ..." is a probe question (= whether), not a condition on the operation.
const PROBE_IF = /\b(?:check|see|verify|confirm|find\s+out|ask|xem|kiem\s+tra)\s+(?:whether|if)\b/g;
function operationDeferred(promptText, goal) {
  const words = OPERATION_WORDS[goal?.domain];
  if (!words || typeof promptText !== 'string' || !promptText) return false;
  const folded = promptText.slice(0, 20000).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const named = goal.deployCommand ? goal.deployCommand.toLowerCase() : null;
  return folded.split(/[\n;]+|\.(?=\s|$)/).some((clause) => (named ? clause.includes(named) || words.test(clause) : words.test(clause))
    && DEFERRAL_WORDS.test(clause.replace(/\beven\s+(?:if|when)\b/g, ' ').replace(PROBE_IF, ' ')));
}

function resolveConditionalContract(state, ledger, cwd) {
  const promptText = state?.routingContext?.lastExplicitUserPromptText || '';
  const intent = analyzeTaskIntent({ promptText });
  const obligations = state?.routeSummary?.executionContract?.conditionalObligations || [];
  const replacements = [];
  for (const spanIndex of new Set(obligations.map(action => action.spanIndex))) {
    const span = intent.spans[spanIndex];
    const condition = span?.condition?.replace(/^otherwise:/, '');
    const match = condition?.match(/^if ((?:yarn (?:test(?::[\w:-]+)?|release:verify)|npm run (?:test(?::[\w:-]+)?|release:verify)|npm test)) (passes|fails)$/);
    if (!match || !state.taskInstanceId || !state.sessionId) return null;
    const receipt = [...(ledger.receipts || [])].reverse().find(item => item.command === match[1]);
    if (!receipt || receipt.kind !== 'verification' || receipt.toolName !== 'Bash'
      || receipt.taskInstanceId !== state.taskInstanceId || receipt.sessionKey !== ledger.sessionKey
      || !Number.isInteger(receipt.exitCode) || receipt.exitStatusUnproven || receipt.backgroundTaskId
      || !receipt.verdict?.dirtyFp || !receipt.verdict?.contentFp
      || receipt.verdict.workspaceRoot || !verdictCurrent(receipt.verdict, { cwd }).current) return null;
    const passed = receipt.success === true && receipt.exitCode === 0
      && VERDICT_SATISFYING_KINDS.has(receipt.verdict.kind);
    const failed = receipt.success === false && receipt.exitCode !== 0 && receipt.verdict.kind === 'failed';
    if (!passed && !failed) return null;
    const taken = (match[2] === 'passes' ? passed : failed) !== span.condition.startsWith('otherwise:');
    const consequence = span.condition.startsWith('otherwise:')
      ? span.raw.replace(/^\s*otherwise\s*,?\s*/i, '')
      : span.raw.replace(/^[^,]*,\s*/, '');
    if (consequence === span.raw) return null;
    replacements.push({ ...span, text: taken ? ` ${consequence}` : ' ' });
  }
  if (!replacements.length) return null;
  let activePrompt = promptText;
  for (const span of replacements.sort((a, b) => b.start - a.start)) {
    activePrompt = activePrompt.slice(0, span.start) + span.text + activePrompt.slice(span.end);
  }
  const semantic = analyzeTaskIntent({ promptText: activePrompt }).semantic;
  const { conditionalObligations: _pending, verificationOnly: _verificationOnly,
    statusReport: _statusReport, publication: _publication, operationGoal: _operationGoal, operationGoals: _operationGoals, ...base } = state.routeSummary.executionContract;
  const contract = applyTaskSemantics(base, semantic);
  return { ...state, routingContext: { ...state.routingContext, lastExplicitUserPromptText: activePrompt,
      ephemeralProjection: { authoritativePromptText: promptText } },
    routeSummary: { ...state.routeSummary, executionContract: contract } };
}

function evaluateCompletionContract({ state = {}, ledger = {}, cwd, phase = null } = {}) {
  const routeSummary = state?.routeSummary || {};
  // Explicit vibecode autonomy: the user asked UKit to run one prompt to a finished result,
  // so the completion gate keeps pushing instead of releasing at the continuation cap.
  const vibecode = routeSummary.autonomyLevel === 'vibecode';
  const mode = routeSummary.executionMode || routeSummary.approachSelector?.executionMode || null;
  const evidence = requiredEvidence(state);
  // Request-scoped blocker: the stored session ledger persists until the new request's first
  // receipt re-keys it, so the RAW `ledger.blocker` can still be the PREVIOUS task's escape.
  // Scope the check to the effective request ledger — a stale blocker must never release the
  // new task's gate (its verification debt stays enforced below) — while the current task's
  // own blocker still ends the run truthfully: complete:false + outcome:'blocked', never a
  // fabricated complete and never another continuation loop.
  const requestLedger = effectiveRequestLedger(state, ledger, cwd);
  if (requestLedger?.blocker) {
    // A blocker minted by the gate itself (verification loop) is the run's exit path — it
    // must be user-visible or the release is indistinguishable from a stall. A blocker
    // minted by a permission decision is already named in the model's own reply and stays
    // silent here.
    if (requestLedger.blocker.visible === true) {
      return {
        continue: false,
        notify: true,
        complete: false,
        outcome: 'blocked',
        missingEvidence: [],
        reason: `UKit stopped automatic recovery: ${requestLedger.blocker.detail || 'a recorded blocker ended this run.'}`,
      };
    }
    // An invisible blocker (e.g. a permission decision the model already named in its own
    // reply) must not loop — but it must not end silent either. Release loud so the user can
    // tell a deliberate stop from a stall.
    return {
      continue: false,
      notify: true,
      complete: false,
      outcome: 'blocked',
      missingEvidence: [],
      reason: `UKit stopped automatic recovery: ${requestLedger.blocker.detail || 'a recorded blocker ended this run.'}`,
    };
  }
  // Predicate resolution changes completion obligations only, never permission.
  const conditionalObligations = routeSummary.executionContract?.conditionalObligations;
  if (Array.isArray(conditionalObligations) && conditionalObligations.length > 0) {
    const resolved = resolveConditionalContract(state, requestLedger, cwd);
    if (resolved) return evaluateCompletionContract({ state: resolved, ledger, cwd, phase });
    if (routeSummary.executionContract?.taskKind && routeSummary.executionContract.taskKind !== 'READ_ONLY') {
      const { conditionalObligations: _deferred, publication: _publication, ...permitted } = routeSummary.executionContract;
      permitted.completionEvidence = (permitted.completionEvidence || []).filter((item) => item !== 'release-publication');
      return evaluateCompletionContract({ state: { ...state, routeSummary: { ...routeSummary, executionContract: permitted } }, ledger, cwd, phase });
    }
    return { continue: false, notify: true, complete: false, outcome: 'blocked',
      missingEvidence: ['conditional-predicate'],
      reason: 'UKit conditional obligation unresolved: no native owned predicate resolver is available for this branch. Report the predicate and retained actions; do not infer authorization, request publication evidence, or claim completion from a generic verification receipt.' };
  }
  const publicationOrdered = ordersPublication(state?.routingContext?.lastExplicitUserPromptText);
  if (publicationOrdered && (!state?.routeSummary?.executionContract?.taskKind || state.routeSummary.executionContract.taskKind === 'READ_ONLY')) {
    return { continue: true, notify: true, complete: false, missingEvidence: ['release-publication'],
      reason: 'UKit completion gate: missing release-publication. Publication intent has no valid routed contract; restore routing without publishing or inferring authorization.' };
  }
  if (!state || !state.routeSummary) {
    // No routable state at all: a never-routed session (or a foreign-owned one) is silent
    // success — there is nothing to report. The CLI's lost-route path handles the case where
    // THIS session has ledger activity but the state vanished; callers that pass no state
    // (e.g. the omp bridge for a session it does not own) must not be force-notified.
    // A prompt that ORDERED a mutation but routed no contract (no skill matched) was never
    // verified — release, but say so; read-only/informational prompts stay silent.
    if (state?.routingContext?.mutationOrder === true) {
      return { continue: false, notify: true, complete: false, gateRelease: 'no-routable-contract', missingEvidence: [],
        reason: 'UKit completion gate: this request ordered a change but no completion contract was routed, so nothing was verified. Treat the work as unverified; if it is unfinished, re-send the task in a new message.' };
    }
    return { continue: false, notify: false, complete: false, gateRelease: 'no-routable-contract', missingEvidence: [] };
  }
  // An informational turn (routeSummary/routingContext.executionMode === 'informational') has no completion contract of
  // its own, also when it carries the previous prompt's contract forward: a question can never produce the evidence
  // that contract demands. Release silently; the carried routeSummary stays on disk until a real route replaces it.
  if (
    !routeSummary.executionContract?.taskKind && (mode === 'informational'
    || state?.routingContext?.executionMode === 'informational')
  ) {
    return { continue: false, notify: false, complete: true, missingEvidence: [] };
  }
  // A status/result lookup (READ_ONLY + statusReport) orders no change: there is no write or
  // verification debt to enforce, and exiting here must not hide a mutation contract —
  // statusReport is only ever stamped when the request carried no mutation vocabulary.
  if (routeSummary.executionContract?.taskKind === 'READ_ONLY' && routeSummary.executionContract.statusReport === true) {
    return { continue: false, notify: false, complete: true, missingEvidence: [] };
  }
  if (evidence.length === 0) {
    // A route with no completion evidence has no actionable block reason — blocking would
    // loop unboundedly. Release loud instead of ending indistinguishable from a stall.
    return {
      continue: false,
      notify: true,
      missingEvidence: [],
      reason: 'UKit completion gate: this route carries no completion evidence to verify, so the stop released without checking unfinished work. Send the task again in a new message to re-route it with a completion contract.',
    };
  }

  // Request identity is the prompt (see evidencePromptKey): the router re-keys requestKey on
  // every Edit/Write, so a requestKey mismatch alone must not discard the evidence — and the
  // continuation budget — the request already accumulated. A different prompt keeps a clean slate.
  const effectiveLedger = effectiveRequestLedger(state, ledger, cwd);
  const authorityLedger = withGitAuthority(effectiveLedger, cwd);
  const operationStatus = operationCompletionPolicy(scopedContract(state, effectiveLedger), null, authorityLedger);
  const operationalTask = operationStatus !== null;
  // What the mission gate may close without a test. Stricter than this gate's own proof: the git work happened in this
  // project's tree, a commit left nothing behind there, and nothing but git verbs is taken from a turn that also wrote.
  const goals = operationStatus?.complete ? contractOperationGoals(scopedContract(state, effectiveLedger)) : [];
  const gitGoals = goals.filter((goal) => goal.domain === 'git-integrity');
  const gitVerbs = gitGoals.flatMap((goal) => goal.requiredTargets ?? []);
  const auth = authorityLedger.gitAuthority;
  const ownTree = !gitGoals.length || (!effectiveLedger.gitElsewhere && Boolean(auth) && (!gitVerbs.includes('commit') || auth.clean === true));
  const provenGit = ownTree ? gitVerbs : [];
  // Scheduled jobs, or git verbs the order can be compared with; a release or service order is not closed this way.
  const operationClosable = operationStatus?.complete === true && ownTree && effectiveLedger.writeAttempted !== true && goals.length > 0
    && (goals.every((goal) => goal.domain === 'scheduled-job') || (gitGoals.length === goals.length && gitVerbs.length > 0));
  const missingEvidence = evidence.filter((item) => !evidenceSatisfied(item, effectiveLedger, state, { cwd, light: !operationalTask }));
  // The end was let through by a light check alone: the strict typed verdict is still missing, so this end is recorded
  // unverified (the mission gate and close-check never read it as verified acceptance).
  const lightVerified = evidence.includes('verification-evidence') && !missingEvidence.includes('verification-evidence')
    && !evidenceSatisfied('verification-evidence', effectiveLedger, state, { cwd });
  if (operationalTask && !operationStatus.complete && !missingEvidence.includes('operation-verification')) missingEvidence.push('operation-verification');
  // A READ_ONLY request's deliverable is the reply: it may be answered from Markdown, logs or
  // text already in the prompt, none of which yields a source-read receipt, so impact-evidence
  // is NOT_APPLICABLE to it when no target files were named (request-scoped — never inherited from an earlier edit request in
  // the same session). Any attempted write keeps the obligation: an unauthorized side effect
  // of a read-only request is never treated as irrelevant.
  if (routeSummary.executionContract?.taskKind === 'READ_ONLY' && effectiveLedger.writeAttempted !== true
    && hardExpectedSourceFiles(routeSummary).length === 0) {
    const at = missingEvidence.indexOf('impact-evidence');
    if (at !== -1) missingEvidence.splice(at, 1);
  }
  const releasePolicy = routeSummary.executionContract?.releasePolicy;
  const preflight = effectiveLedger?.releasePreflight;
  if (['MIXED', 'OPERATIONAL'].includes(routeSummary.executionContract?.taskKind)
    && releasePolicy?.kind === 'conditional-release' && preflight?.failed === true
    && preflight.command === releasePolicy.preflight && preflight.taskInstanceId === state.taskInstanceId
    && (!preflight.workspaceFp || preflight.workspaceFp === workspaceFingerprint(cwd))
    && !missingEvidence.some((item) => item !== 'operation-verification' && item !== 'verification-evidence')) {
    return { continue: false, notify: true, complete: false, outcome: 'blocked',
      releaseOutcome: 'RELEASE_NO_GO', missingEvidence: [],
      reason: `RELEASE_NO_GO: owned preflight ${preflight.command} failed (exit ${preflight.exitCode}); publication is prohibited by this task's conditional release policy. No release was completed.` };
  }
  if (releasePolicy?.kind === 'conditional-release'
    && !(preflight?.failed === false && preflight.command === releasePolicy.preflight
      && preflight.taskInstanceId === state.taskInstanceId
      && (!preflight.workspaceFp || preflight.workspaceFp === workspaceFingerprint(cwd)))) {
    missingEvidence.push('release-preflight');
  }
  const releaseMissing = releasePublicationMissing(state, effectiveLedger, cwd);
  if (releaseMissing && !missingEvidence.includes(releaseMissing)) missingEvidence.push(releaseMissing);
  // TASK-009 (BL-011): the bug-fix floor. On a `playbookId: bug-fix` route a
  // green verdict requires verbatim repro-before (fail) + repro-after (pass)
  // receipts on the same surface plus a named root cause in the exec-ledger —
  // symptom-patching without receipts can never release green. Scoped to
  // bug-fix only: every other playbook and plain-mode route keeps the generic
  // completion behavior (false-block = 0 on the P2 gate).
  const playbookId = routeSummary.playbookId || null;
  // A READ_ONLY contract orders no change, so there is no defect to reproduce: never demand the repro/root-cause floor.
  // Owner decision: once a source edit succeeded the end is never refused for repro-before, repro-after or root-cause (advice only).
  if (playbookId === BUGFIX_PLAYBOOK_ID && routeSummary.executionContract?.taskKind !== 'READ_ONLY' && !sourceEditDone(effectiveLedger)
    && !ownerNamedProseDocEditOnly(effectiveLedger, state)) {
    const floor = bugFixFloorStatus(effectiveLedger, playbookId, cwd);
    missingEvidence.push(...bugFixFloorMissing(floor));
    // An unreproducible defect ends INCONCLUSIVE, never a fabricated pass and
    // never an unbounded recovery loop: the defect could not be reproduced in
    // the recorded attempts, so the fix floor is unreachable. The reason names
    // the attempt count and the runtime-forensics follow-on (playbook step 5).
    if (
      floor.reproAttempts > 0
      && Object.values(floor.reproBefore).every((value) => value !== true)
      && Object.values(floor.reproAfter).every((value) => value !== true)
    ) {
      return {
        continue: false,
        notify: true,
        inconclusive: true,
        outcome: 'inconclusive',
        missingEvidence,
        reason: `UKit completion gate: bug-fix INCONCLUSIVE — the defect did not reproduce in ${floor.reproAttempts} recorded repro attempt(s), so the fix floor (verbatim repro-before fail + repro-after pass on the same surface) is unreachable. Report verified-vs-not verbatim, the attempts made, and the runtime-forensics follow-on lane (live symptom). Never claim a fix without the repro pair.`,
      };
    }
    if (missingEvidence.length === 0) {
      return {
        continue: false,
        notify: false,
        complete: true,
        outcome: 'verified',
        missingEvidence: [],
        ...(lightVerified ? { gateRelease: 'light-verified' } : {}),
        ...writeEvidenceTier(effectiveLedger),
      };
    }
  }
  // Round 5: the ONE new hard demand. A delegated feature-implementation run whose workers
  // produced attributed writes owes a passing verification of the INTEGRATED state after the
  // last worker change. Conflicts / missing files / claim-only workers are not fixable by
  // running a command, so they stay acceptance-level (advisory) findings, not Stop demands.
  // Bounded by MAX_CONTINUATIONS like every other missing-evidence item.
  if (playbookId === playbookExecution.FEATURE_PLAYBOOK_ID && !operationalTask) {
    const run = effectiveLedger?.playbookRun;
    if (run && playbookExecution.assessWorkers(run).workers.some((w) => w.state === 'evidenced')) {
      const integration = playbookExecution.assessIntegration(run, { cwd, verdictCurrent });
      if (['pending', 'stale', 'failed'].includes(integration.status)) missingEvidence.push('integration-verification');
    }
  }
  if (missingEvidence.length === 0) {
    // Silent success: the route is present and every required evidence is satisfied. Marked
    // `complete` so the CLI dispatch recognizes it BEFORE the loud final else — otherwise a
    // bare loud else would turn a clean stop into user-visible noise.
    return { continue: false, notify: false, complete: true, missingEvidence: [], ...(operationalTask ? { gateRelease: 'native-operation-verified', operationProof: operationStatus.operationProof } : { ...writeEvidenceTier(effectiveLedger), ...(lightVerified ? { gateRelease: 'light-verified' } : {}) }), ...(provenGit.length ? { provenGit } : {}), ...(operationClosable ? { operationClosable } : {}) };
  }

  const released = routeSummary.executionContract?.taskKind
    ? null : phaseRelease(phase, effectiveLedger, missingEvidence);
  if (released) return released;

  // `find-cause` can validly end clean: its contract forbids claiming a FIX without write + verification, it does not
  // demand a mutation. So a no-mutation investigation without a failed verification is released; once a mutation was
  // attempted or a check failed, the normal recovery gate applies. The criterion is the contract's completionRule
  // ('never-claim-fixed-without-write-and-verification'), not the verification policyMode.
  const findCauseNoMutationContract = mode === 'find-cause'
    && (routeSummary?.executionContract?.completionRule == null
      || routeSummary.executionContract.completionRule === 'never-claim-fixed-without-write-and-verification');
  if (
    findCauseNoMutationContract
    && plainCodeContract(routeSummary.executionContract, state)
    && playbookId !== BUGFIX_PLAYBOOK_ID
    && !effectiveLedger.writeAttempted
    && !effectiveLedger.verificationFailed
  ) {
    return {
      continue: false,
      notify: true,
      gateRelease: 'find-cause-no-mutation',
      missingEvidence,
      reason: 'UKit investigation ended without a mutation. A clean audit is valid; report whether no actionable defect was found or a concrete blocker remains. Do not claim a bug was fixed without write and verification evidence.',
    };
  }

  // Same reasoning as find-cause, for the analysis-shaped end of map-impact: an impact map
  // whose honest outcome is "analysis complete, no change warranted" must be able to end
  // visibly. The contract's completionRule only demands impact evidence BEFORE an edit claim
  // — it does not make a mutation mandatory — but the gate treated missing write evidence as
  // an order to edit, and an analysis-only request looped Stop → "make an Edit" → Stop
  // forever. The valve opens only when the analysis half actually finished (impact evidence
  // satisfied), no mutation was attempted, and no verification failed; anything less has
  // concrete unfinished work and keeps recovering.
  if (
    plainCodeContract(routeSummary.executionContract, state)
    && mode === 'map-impact'
    && !missingEvidence.includes('impact-evidence')
    && effectiveLedger.writeAttempted !== true
    && effectiveLedger.verificationFailed !== true
  ) {
    return {
      continue: false,
      notify: true,
      gateRelease: 'map-impact-no-mutation',
      missingEvidence,
      reason: 'UKit impact analysis ended without a mutation. A completed impact map with no warranted change is valid; report the findings and whether a follow-up edit is needed. Do not claim any fix without write and verification evidence.',
    };
  }

  // USER-REPORTED (2026-10-01): the default posture is answer/plan/review —
  // "chỉ lên plan", "trả lời cho tôi", "xem lại plan" carry no mutation order
  // and the turn's deliverable is the reply itself. Two stamped signals cover
  // it: routingContext.mutationOrder === false (no imperative verb survived
  // the clause strips) or routingContext.planOnly === true (explicit
  // plan-request wording). When either holds, write-evidence AND
  // verification-evidence debt from a misrouted mutating lane are
  // misroutes, not unfinished work — release loud so the stop names why it
  // is allowed. `null`/absent stays conservative; an actual edit attempt
  // (writeAttempted) keeps the normal gate regardless of prompt wording.
  const readOnlyPrompt = state?.routingContext?.mutationOrder === false
    || state?.routingContext?.planOnly === true;
  if (
    plainCodeContract(routeSummary.executionContract, state)
    && readOnlyPrompt
    && !effectiveLedger.writeAttempted
    && missingEvidence.some((item) => item === 'write-evidence' || item === 'verification-evidence')
  ) {
    return {
      continue: false,
      notify: true,
      gateRelease: 'no-mutation-order',
      missingEvidence,
      reason: 'UKit completion gate released a read-only stop: this prompt asked for an answer or a plan, not a change, so missing write/verification evidence is a misroute, not unfinished work. To implement, re-send the task as an explicit change request ("implement", "sửa", "làm luôn", "execute this plan").',
    };
  }

  const gated = Boolean(routeSummary.executionContract?.taskKind) || IMPLEMENT_MODES.has(mode);
  if (!gated) {
    // Advisory, not a gate message: nothing was written, so verification was never owed.
    const noWriteAdvisory = !effectiveLedger.writeAttempted && missingEvidence.every((item) => item === 'verification-evidence');
    return {
      continue: false,
      notify: true,
      missingEvidence,
      ...(noWriteAdvisory ? { gateRelease: 'advisory-no-write' } : {}),
      ...(playbookId === BUGFIX_PLAYBOOK_ID ? { outcome: 'inconclusive' } : {}),
      reason: noWriteAdvisory
        ? `UKit note: no files were changed in this session, so ${missingEvidence.join(', ')} is not expected (advisory only; nothing to verify).`
        : `UKit completion gate: missing ${missingEvidence.join(', ')}. This mode does not auto-continue; tell the user what is unfinished.`,
    };
  }

  // WAIT: a host background job owned by this task (or its adopted predecessor) has not completed. Nothing
  // can be produced by blocking Stop, so release with the job named. It spends no continuation budget, never
  // demands an Edit/Write, and is not a loop (every Stop with the job pending is a release). Native completion
  // (host task-notification + Read of the output footer) resumes the next milestone. Owner STOP and blockers
  // were handled earlier; omp background ids carry no completion protocol and keep UNSUPPORTED_EVIDENCE.
  {
    // At most ONE WAIT release per (task, job id): the CLI records it (`wait-released`), after which a job that
    // is still pending falls back to the normal gate (finite cap, pending-job wording, never an edit demand).
    const waitingOn = pendingBackgroundJob(effectiveLedger, { unreleasedOnly: true });
    const waitingAgent = waitingOn ? null : pendingAsyncAgent(effectiveLedger, { unreleasedOnly: true });
    if (waitingAgent) {
      return { continue: false, notify: true, complete: false, wait: true, outcome: 'waiting', waitingOn: waitingAgent, missingEvidence,
        reason: `UKit WAIT: a background subagent this task launched is still running. Blocking this Stop cannot produce its result, so it is released without spending continuation budget. Missing ${missingEvidence.join(', ')} until the subagent reports back; when its task-notification arrives, review its result, then run the verification yourself and continue. Do not launch a duplicate agent.` };
    }
    if (waitingOn) {
      return { continue: false, notify: true, complete: false, wait: true, outcome: 'waiting', waitingOn, missingEvidence,
        reason: `UKit WAIT: background job ${waitingOn} is pending. Wait for the same job; do not launch a duplicate. This Stop is released without spending continuation budget and without demanding an edit. Missing ${missingEvidence.join(', ')} until the host task-notification arrives; then Read tasks/${waitingOn}.output through the exit footer and continue with the next milestone (artifact verification, authorized deploy, live verification). Do not relaunch the job.` };
    }
  }
  // Finite handback (one per task state). The state fingerprint covers every owned signal a continuation can
  // move: receipts, banked write/verification progress, native operation proofs, the working tree and the
  // unmet obligations. A Stop whose state is unchanged since the previous BLOCK cannot progress by blocking
  // again, so it releases ONCE with the unmet obligations named (complete:false — missing evidence is never
  // a pass); a later Stop at the same state is a silent release, never another final or block. Any new
  // receipt/file change resets this naturally. Vibecode keeps its own explicit liveness breaker.
  const handbackKey = state?.taskInstanceId || evidencePromptKey(state) || null;
  const stateFingerprint = handbackKey ? crypto.createHash('sha256').update(JSON.stringify({
    r: (effectiveLedger?.receipts || []).length, t: (effectiveLedger?.receipts || []).at(-1)?.ts || 0,
    s: effectiveLedger?.receiptSequence || 0, p: progressDigest(effectiveLedger || {}), o: operationSeq(effectiveLedger),
    c: contentFingerprint(cwd) || '', m: [...missingEvidence].sort(),
  })).digest('hex').slice(0, 32) : null;
  const sameState = (marker) => Boolean(stateFingerprint) && marker?.task === handbackKey && marker.fp === stateFingerprint;
  const handback = (gateRelease, why, job = null) => ({ continue: false, notify: true, complete: false, outcome: 'handback', gateRelease,
    missingEvidence, stateFingerprint, handbackKey,
    reason: `UKit handback: ${why} Unmet task obligation(s): ${missingEvidence.join(', ')}. The task is NOT complete; ${job
      ? `background job ${job} is still pending — wait for its host task-notification, then Read tasks/${job}.output through the exit footer and continue. Do not relaunch it or edit source meanwhile.`
      : 'report exactly what is unmet and what the owner must do next, then stop.'} Do not repeat the final report.` });
  if (!vibecode && sameState(effectiveLedger?.handback)) {
    // The single handback for this state was already delivered: release silently (nothing new to say).
    return { continue: false, notify: false, complete: false, outcome: 'handback', gateRelease: 'handback-delivered',
      missingEvidence: [], unmetEvidence: missingEvidence, stateFingerprint, handbackKey };
  }
  // Publication recovery keeps its own owned-receipt progress breaker (runEvaluateStop), with its own wording.
  if (!vibecode && sameState(effectiveLedger?.lastBlockState) && !missingEvidence.includes('release-publication')) {
    return handback('no-progress-handback', 'continuation cannot progress — no new receipt, evidence, operation proof or file change since the previous block.', pendingBackgroundJob(effectiveLedger));
  }
  // The change was asked for once and answered with a passing check and no edit: the behaviour is already there. Asking again
  // could only produce an edit nobody needs. Not complete: the release says that nothing was changed.
  const newestReceipt = (effectiveLedger?.receipts || []).at(-1);
  if (!vibecode && !effectiveLedger?.writeAttempted && missingEvidence.every((item) => item === 'write-evidence')
    && handbackKey && effectiveLedger?.lastBlockState?.task === handbackKey
    && newestReceipt?.kind === 'verification' && newestReceipt.success === true && newestReceipt.exitStatusUnproven !== true) {
    return { continue: false, notify: true, complete: false, outcome: 'handback', gateRelease: 'already-there', missingEvidence, stateFingerprint, handbackKey,
      reason: 'UKit note: no file was changed for this request; the newest check passed on the code as it was. Released on the agent\'s statement that the behaviour is already there.' };
  }
  // Continuation attempts only make sense within the request that minted them: a new
  // routed request in the same session must start with a fresh budget, otherwise a cap
  // exhausted on task A suppresses recovery for task B. A requestKey mismatch within the
  // same promptKey is just the router re-keying mid-request — not a new request.
  const staleContinuations = effectiveLedger?.continuationRequestKey
    && state?.requestKey
    && effectiveLedger.continuationRequestKey !== state.requestKey
    && !(effectiveLedger.promptKey && evidencePromptKey(state) === effectiveLedger.promptKey);
  const continuationCount = staleContinuations
    ? 0
    : Number(effectiveLedger?.continuationCount || 0);
  // Milestone vs task obligation: when the only unmet debt is a native operation that this task has not
  // attempted at all, blocking cannot produce its proof. A deferred/conditional operation (the owner made it
  // wait for a condition) hands back at once; an unconditional one first gets one continuation to attempt it.
  // Either way the release is complete:false and names the obligation. An ATTEMPTED operation keeps the normal
  // verification demand (prove the mutation you ran).
  if (operationalTask && !operationStatus.complete && missingEvidence.length > 0
    && missingEvidence.every((item) => item === 'operation-verification')
    && !pendingBackgroundJob(effectiveLedger)) {
    const unmetGoals = Array.isArray(operationStatus.unmetGoals) ? operationStatus.unmetGoals : contractOperationGoals(scopedContract(state, effectiveLedger));
    const promptText = state?.routingContext?.lastExplicitUserPromptText || '';
    if (unmetGoals.length > 0 && !unmetGoals.some((goal) => operationAttempted(goal, effectiveLedger))
      // Unconditional: only after a continuation issued while operation-verification was the SOLE unmet item.
      && ((effectiveLedger?.lastBlockState?.op === true && effectiveLedger.lastBlockState.task === handbackKey)
        || unmetGoals.every((goal) => operationDeferred(promptText, goal)))) {
      const names = unmetGoals.map((goal) => `${goal.domain}${goal.deployCommand ? ` (${goal.deployCommand})` : ''}${goal.requiredTargets?.length ? ` [${goal.requiredTargets.join(', ')}]` : ''}`).join('; ');
      return handback('operation-not-attempted', `no native mutation for ${names} was attempted by this task, so its proof cannot exist yet (deferred, conditional, or awaiting its prerequisite).`);
    }
  }
  // Owner decision: at most ONE completion-gate refusal per owner prompt. The next end passes, recorded as unverified (never
  // VERIFIED: complete stays false, the unmet items travel in unmetEvidence) and without another message to the agent. Release,
  // publication and native-operation debt keep their own stricter rules; vibecode keeps its liveness breaker.
  const ownedDebt = missingEvidence.some((item) => ['release-publication', 'release-preflight', 'operation-verification'].includes(item));
  const refusedForThisPrompt = continuationCount >= 1 && Number(effectiveLedger?.lastContinuationAt || 0) >= Number(state?.ownerPromptAt || 0);
  if (!vibecode && !operationalTask && !ownedDebt && refusedForThisPrompt) {
    return { continue: false, notify: false, complete: false, outcome: 'unverified', gateRelease: 'unverified-release',
      missingEvidence: [], unmetEvidence: missingEvidence, stateFingerprint, handbackKey,
      reason: `UKit completion gate released this end after one refusal for this prompt; recorded unverified (unmet: ${missingEvidence.join(', ')}).` };
  }
  if (!vibecode && continuationCount >= MAX_CONTINUATIONS) {
    if (effectiveLedger?.notified === true) {
      return {
        continue: false,
        capped: true,
        notify: true,
        missingEvidence,
        stateFingerprint, handbackKey,
        ...(playbookId === BUGFIX_PLAYBOOK_ID ? { outcome: 'inconclusive' } : {}),
        reason: `UKit continuation cap reached with missing evidence: ${missingEvidence.join(', ')}.`,
      };
    }
    return {
      continue: true,
      finalNotice: true,
      notify: true,
      capped: true,
      missingEvidence,
      stateFingerprint, handbackKey,
      ...(playbookId === BUGFIX_PLAYBOOK_ID ? { outcome: 'blocked' } : {}),
      reason: `UKit stopping with unfinished work: ${missingEvidence.join(', ')}. Tell the user what is unfinished and stop; do not continue further.`,
    };
  }

  // TASK-026 vibecode liveness circuit breaker: vibecode bypasses the continuation cap
  // ONLY while verifiable progress occurs. A no-progress streak at the ceiling releases
  // with the exact two-phase shape of the ordinary cap — one final notice, then a loud
  // capped stop — so the escape is absolute for evidence-free loops. It never fabricates
  // completion: every release still names the missing evidence.
  const noProgressCount = Number(effectiveLedger?.noProgressCount || 0);
  if (vibecode && noProgressCount >= VIBECODE_NO_PROGRESS_CAP) {
    if (effectiveLedger?.notified === true) {
      return {
        continue: false,
        capped: true,
        notify: true,
        noProgressCount,
        missingEvidence,
        ...(playbookId === BUGFIX_PLAYBOOK_ID ? { outcome: 'inconclusive' } : {}),
        reason: `UKit vibecode liveness breaker: ${noProgressCount} continuations produced no new verifiable progress (missing evidence: ${missingEvidence.join(', ')}). Stop and tell the user what is unfinished; do not keep continuing without new evidence.`,
      };
    }
    return {
      continue: true,
      finalNotice: true,
      notify: true,
      capped: true,
      noProgressCount,
      missingEvidence,
      ...(playbookId === BUGFIX_PLAYBOOK_ID ? { outcome: 'blocked' } : {}),
      reason: `UKit stopping with unfinished work: ${noProgressCount} continuations produced no new verifiable progress (${missingEvidence.join(', ')}). Tell the user what is unfinished and stop; do not continue further.`,
    };
  }

  const finalAttempt = !vibecode && continuationCount === MAX_CONTINUATIONS - 1;
  const publicationPending = missingEvidence.includes('release-publication');
  const publicationProhibited = publicationScope(state?.routingContext?.lastExplicitUserPromptText).prohibited
    && !conditionalRepairOrdersPublish(state, effectiveLedger, cwd);
  const prerequisites = missingEvidence.filter((item) => item !== 'release-publication');
  if (publicationPending && publicationProhibited && prerequisites.length === 0) {
    return { continue: false, notify: true, complete: false, outcome: 'blocked', missingEvidence,
      reason: 'UKit publication BLOCKED: the current owner prompt prohibits publication. No authorized publication action remains; do not retry or infer permission from missing evidence.' };
  }
  const pendingJobId = operationalTask ? pendingBackgroundJob(effectiveLedger) : null;
  const instruction = publicationPending
    ? prerequisites.length > 0
      ? `Complete the permitted prerequisites first (${prerequisites.join(', ')}). ${recoveryInstruction(prerequisites, effectiveLedger, routeSummary, { cwd })} Do not publish before mandatory verification and separate execution authorization are established.`
      : 'Publication remains unproven. A task-owned successful native publish receipt and a subsequent matching registry observation are required; registry state alone does not prove execution. Masked, stale or foreign-task receipts are not proof. Inspect existing evidence first; never republish a served version or move its tag. Missing evidence does not authorize execution: publication requires owner permission and mandatory release prerequisites. If provenance or authorization is unavailable, report BLOCKED; do not retry the same blocker.'
    : operationalTask && pendingJobId
    ? `Background job ${pendingJobId} is still pending: wait for its host task-notification, then Read its tasks/${pendingJobId}.output through the exit footer. Do not edit source and do not relaunch the job.`
    : operationalTask
    ? 'Inspect native mutation receipts and verify the requested operational state; do not fabricate source edits or source-test evidence.'
    : recoveryInstruction(missingEvidence, effectiveLedger, routeSummary, { cwd });
  return {
    continue: true,
    missingEvidence,
    noProgressCount,
    stateFingerprint, handbackKey,
    ...(playbookId === BUGFIX_PLAYBOOK_ID ? { outcome: 'blocked' } : {}),
    reason: [
      `UKit completion gate: missing ${missingEvidence.join(', ')}.`,
      instruction,
      finalAttempt ? 'Final automatic recovery attempt: finish now or report a concrete blocker with its evidence.' : null,
      CLOSING_MESSAGE,
      vibecode ? 'Continuous (vibecode) execution is active: keep working until the requested result is complete; UKit stops only on completion evidence, a genuine blocker, or a dangerous-command decision.' : null,
    ].filter(Boolean).join(' '),
  };
}

// ─── Round 5: feature-implementation lifecycle (acceptance / review inputs / telemetry) ──────
// All derived from the task-owned ledger snapshot (effectiveRequestLedger), so another task's
// handbacks, writes or verification can never satisfy this task. Pure reads — no I/O besides the
// existence/currency checks the integration assessment needs.
function featureRunContext({ state = {}, ledger = {}, cwd } = {}) {
  const routeSummary = state?.routeSummary || {};
  const playbookId = routeSummary.playbookId || null;
  if (playbookId !== playbookExecution.FEATURE_PLAYBOOK_ID) return null;
  const owned = effectiveRequestLedger(state, ledger, cwd) || {};
  const trace = buildPlaybookTrace(owned, playbookId);
  const run = owned.playbookRun || null;
  return { routeSummary, playbookId, owned, trace, run, cwd, host: owned.harness || ledger?.harness || null };
}

/** Final Playbook acceptance (see playbook-execution.mjs). NOT_APPLICABLE outside feature-implementation. */
export function evaluateFeatureAcceptance({ state = {}, ledger = {}, cwd, reviewDecision = null } = {}) {
  const context = featureRunContext({ state, ledger, cwd });
  if (!context) return playbookExecution.evaluatePlaybookAcceptance({ playbookId: state?.routeSummary?.playbookId || null });
  return playbookExecution.evaluatePlaybookAcceptance({
    playbookId: context.playbookId,
    requiredSteps: context.trace.requiredSteps,
    missingSteps: playbookTraceMissingSteps(context.trace),
    run: context.run,
    cwd,
    verdictCurrent,
    reviewDecision: reviewDecision ?? context.run?.reviewDecision ?? null,
    delegationRequired: context.routeSummary.tierLane?.delegationRequired === true,
    delegationBlocked: context.owned?.delegationViolations?.blocked === true,
    host: context.host,
    contractEvidence: contractEvidenceStatus(state, context.owned, cwd),
  });
}

// Which contract evidence the route demanded and which of it is still unproven (existing predicates).
function contractEvidenceStatus(state, owned, cwd) {
  const required = requiredEvidence(state);
  if (!required.length) return null;
  return { required, missing: required.filter((item) => !evidenceSatisfied(item, owned, state, { cwd })) };
}

/** Everything the Stop coordinator needs for a delegated feature run: review inputs, acceptance, telemetry. */
export function featureRunReport({ state = {}, ledger = {}, cwd, reviewDecision = null } = {}) {
  const context = featureRunContext({ state, ledger, cwd });
  if (!context) return { applicable: false };
  const run = context.run || playbookExecution.emptyPlaybookRun();
  const integration = playbookExecution.assessIntegration(run, { cwd, verdictCurrent });
  const workers = playbookExecution.assessWorkers(run);
  const rs = context.routeSummary;
  const riskHigh = (rs.riskEscalation?.level === 'high' && rs.riskEscalation?.stage !== 'shadow') || rs.riskFloor?.floor === 'high-risk';
  const acceptance = evaluateFeatureAcceptance({ state, ledger, cwd, reviewDecision });
  return {
    applicable: true,
    delegated: integration.delegated,
    riskHigh,
    host: playbookExecution.normalizeHost(context.host),
    integration,
    workers,
    acceptance,
    reviewDispatch: reviewDecision
      ? playbookExecution.reviewDispatchHint({ decision: reviewDecision, workers, integration, host: context.host, riskHigh })
      : null,
    reviewInputs: playbookExecution.playbookReviewInputs({
      run, workers, integration, riskHigh,
      routeFixLoopCount: Number(rs.historySignals?.fixLoopCount) || 0,
    }),
    telemetry: playbookExecution.summarizePlaybookRun({
      playbookId: context.playbookId, taskInstanceId: state?.taskInstanceId, trace: context.trace,
      run, acceptance, reviewDecision: reviewDecision ?? run.reviewDecision, host: context.host,
    }),
  };
}

/** Persist the review-policy decision on the ledger as a task-owned `review` receipt. */
export async function recordReviewDecision({ projectRoot, payload = {}, decision, harness = 'unknown' } = {}) {
  if (!projectRoot || !decision || typeof decision.action !== 'string') return { rejected: true, eventId: null };
  const routeState = await readRouteState(projectRoot, payload);
  if (routeState?.routeSummary?.playbookId !== playbookExecution.FEATURE_PLAYBOOK_ID) return { rejected: true, eventId: null };
  return recordLedgerEvent({
    type: 'receipt',
    receipt: {
      ts: Date.now(), kind: 'review', toolName: 'review-policy', success: true,
      review: { action: decision.action, namedCheck: decision.namedCheck ?? null, signalsHit: decision.signalsHit || [], round: decision.reviewRounds ?? 0 },
    },
  }, { projectRoot, payload, harness, routeState });
}

// Playbook trace advisory (observability only). A routed playbook other than
// bug-fix — whose floor stays the one hard gate — whose required steps are
// neither receipt-done nor proportionately skipped, on a request that already
// attempted a write, gets one ADVISORY line at the released stop. It never
// changes the decision (continue/notify/missingEvidence untouched): no new
// continuation loop, no hard block. A no-write release (answer/plan/review, or
// a proportionate trivial route) stays advisory-free.
function playbookStopAdvisory({ state = {}, ledger = {}, cwd } = {}, result = {}) {
  if (!result || result.continue === true) return null;
  const routeSummary = state?.routeSummary || {};
  const playbookId = routeSummary.playbookId || null;
  if (!playbookId || playbookId === BUGFIX_PLAYBOOK_ID) return null;
  const effectiveLedger = effectiveRequestLedger(state, ledger, cwd);
  if (effectiveLedger.writeAttempted !== true) return null;
  const trace = buildPlaybookTrace(effectiveLedger, playbookId, effectiveLedger.playbookTrace);
  const stepNote = playbookTraceMissingSteps(trace).length === 0 ? null
    : `UKit playbook note: ${formatPlaybookTrace(trace)} (advisory).`;
  // Round 5: a delegated feature run adds its acceptance verdict — advisory text only.
  const acceptanceNote = playbookExecution.formatAcceptance(evaluateFeatureAcceptance({ state, ledger, cwd }));
  return [stepNote, acceptanceNote && `UKit ${acceptanceNote} (advisory).`].filter(Boolean).join(' ') || null;
}

// /ukit:sol-review — advisor model (3.7.8): Sol is a read-only advisor. Its verdict (or a missing reply, a timeout, a
// round cap, a legacy BLOCKED_WITH_EVIDENCE/DECISION_PENDING state) never adds a completion obligation and never holds
// the turn. The independent completion contract (tests, acceptance criteria, Owner STOP, release policy) decides alone.
// When that contract already asks for a continuation, Sol's still-open important findings are appended as a reminder,
// with their content, so the primary agent checks them on the current version — information, not a gate.
export function solReviewFingerprint(cwd) { return contentFingerprint(cwd); }
function applySolReviewGate(args, result) {
  try {
    const state = args.state || {};
    const sessionId = explicitSessionId(args.payload || {}) || explicitSessionId(state);
    const taskId = state.taskInstanceId;
    if (!sessionId || !taskId || !args.cwd || result.outcome === 'blocked') return result;
    if (result.complete === true) {
      // Informational/status-only releases are not task completion: they must not close the Sol task.
      const contract = state.routeSummary?.executionContract;
      if (contract?.taskKind && contract.statusReport !== true) markSolTaskComplete(args.cwd, sessionId, taskId);
      return result;
    }
    if (result.continue !== true) return result;
    const sol = solObligations(args.cwd, sessionId, taskId, { fingerprint: contentFingerprint(args.cwd) });
    if (!sol?.active || !sol.advisory?.length) return result;
    const items = sol.advisory.slice(0, 8).map((f) => `${f.id} (${f.phase}, ${f.severity}${f.raisedOn ? `, raised on ${f.raisedOn}` : ''}): ${f.issue}`).join(' | ');
    return { ...result, reason: `${result.reason || 'UKit completion gate.'} Sol advisor (information, not a gate) still lists ${sol.advisory.length} important point(s): ${items}. Check each on the current version — fix what is real, note briefly why the rest is stale/handled/out of scope.` };
  } catch { return result; }
}

export function evaluateCompletion(args = {}) {
  if (ownerStopActive(args.state, args.payload || args.state)) {
    return { continue: false, complete: false, outcome: 'owner-stopped', gateRelease: 'owner-stop', missingEvidence: [],
      reason: 'Owner requested STOP; no write or verification evidence is demanded and no continuation is scheduled. Unfinished work stays unfinished until a new owner request.' };
  }
  const result = applySolReviewGate(args, evaluateCompletionContract(args));
  // Explain the verdict from the SAME task-scoped snapshot used by the verifier. These are proof summaries,
  // not an alternative evidence source; a diagnostic must never satisfy or relax an obligation.
  const owned = effectiveRequestLedger(args.state, args.ledger, args.cwd) || {};
  const diagnostics = {
    taskInstanceId: args.state?.taskInstanceId || null,
    contract: args.state?.routeSummary?.executionContract?.taskKind || args.state?.routeSummary?.taskKind || args.state?.routeSummary?.executionMode || null,
    unmetObligations: result.missingEvidence || [],
    acceptedEvidence: result.complete === true || result.missingEvidence?.length
      ? requiredEvidence(args.state).filter((item) => !(result.missingEvidence || []).includes(item)) : [],
    observedEvidence: [owned.sourceSucceeded && 'source-read', owned.writeSucceeded && 'write-receipt', owned.verificationSucceeded && 'verification-receipt'].filter(Boolean),
    // An adopted predecessor ledger (reconcilePredecessorLedger re-keys a copy to this task) is owned, not rejected.
    rejectedEvidence: args.ledger && owned !== args.ledger && !(owned.adoptedFrom && !owned.adoptionStale && owned.taskInstanceId === args.state?.taskInstanceId)
      ? ['ledger-task-ownership-mismatch'] : [],
  };
  result.diagnostics = diagnostics;
  // Field 3.4.67 (narrow diagnostic hardening): accepted-count counts satisfied
  // obligation CLASSES and rejected= is ledger-task ownership only — a bare
  // "accepted-count=0 rejected=none" was misread as "the gate saw nothing / is
  // broken", sending the agent to re-read the same files. The tail now exposes
  // what the LEDGER observed (observed=) and which obligations remain unmet
  // (unmet=, plus expected source-path coverage cover=matched/total when the
  // route names files). Ledger-scoped only: "none" means no LEDGER-captured
  // evidence — never a claim about reads a host hook may not have captured, and
  // Bash workspace activity is never counted as source evidence.
  const diagExpectedFiles = hardExpectedSourceFiles(args.state?.routeSummary);
  const diagCoveredCount = diagExpectedFiles.length
    ? diagExpectedFiles.filter((expected) => (Array.isArray(owned.sourceFiles) ? owned.sourceFiles : []).some((file) => fileMatchesExpected(file, expected))).length
    : 0;
  if (result.reason) result.reason += ` [task=${diagnostics.taskInstanceId || 'unknown'} contract=${diagnostics.contract || 'unknown'} accepted-count=${diagnostics.acceptedEvidence.length} rejected=${diagnostics.rejectedEvidence.join(',') || 'none'} observed=${diagnostics.observedEvidence.join(',') || 'none'} unmet=${diagnostics.unmetObligations.join(',') || 'none'}${diagExpectedFiles.length ? ` cover=${diagCoveredCount}/${diagExpectedFiles.length}` : ''}]`;
  try {
    const acceptance = evaluateFeatureAcceptance({ state: args.state, ledger: args.ledger, cwd: args.cwd });
    if (acceptance.applicable) result.playbookAcceptance = acceptance;
  } catch { /* acceptance is advisory and never breaks the gate */ }
  try {
    const advisory = playbookStopAdvisory(args, result);
    if (advisory) return { ...result, playbookAdvisory: advisory };
  } catch { /* the advisory never breaks the gate */ }
  return result;
}

export async function incrementContinuation(projectRoot, payload = {}, ledger = null, requestKey = null, promptKey = null, { signal, deadlineMs, stateFp, taskKey, opOnly } = {}) {
  // Locked (and fail-closed) via recordLedgerEvent: parallel subagents firing Stop hooks
  // share one ledger file, and a stale-snapshot rewrite would reset each other's
  // continuationCount. An expired lock wait journals the increment instead of running
  // the read-modify-write unlocked.
  return recordLedgerEvent(
    { type: 'continuation', requestKey, promptKey, ...(stateFp && taskKey ? { stateFp, taskKey, opOnly: opOnly === true } : {}) },
    { projectRoot, payload, fallbackLedger: ledger, signal, deadlineMs },
  );
}

export async function markNotified(projectRoot, payload = {}, ledger = null, { signal, deadlineMs, stateFp, taskKey } = {}) {
  return recordLedgerEvent(
    { type: 'notified', ...(stateFp && taskKey ? { stateFp, taskKey } : {}) },
    { projectRoot, payload, fallbackLedger: ledger, signal, deadlineMs },
  );
}

// Persist the single finite handback for a task state (idempotent: same task + fingerprint = same marker).
export async function markHandback(projectRoot, payload = {}, result = {}, { signal, deadlineMs } = {}) {
  if (!result?.stateFingerprint || !result.handbackKey) return null;
  return recordLedgerEvent(
    { type: 'handback', stateFp: result.stateFingerprint, taskKey: result.handbackKey },
    { projectRoot, payload, signal, deadlineMs },
  );
}

// Records the single WAIT release for a pending background job (bounds WAIT to one Stop per job).
export async function noteWaitReleased(projectRoot, payload = {}, jobId, { signal, deadlineMs } = {}) {
  return recordLedgerEvent({ type: 'wait-released', jobId }, { projectRoot, payload, signal, deadlineMs });
}

// omp's session_stop carries no stop_hook_active marker, so reentrancy must be detected from
// the ledger itself: a stop whose recovery turn produced no new receipts is the reentrant
// shape Claude Code flags natively. The fingerprint deliberately excludes continuation
// bookkeeping fields (count/notified/updatedAt) so this call's own writes stay invisible to
// the next comparison — only real receipts change it. The fingerprint is computed under the
// lock at application time (see applyStopProgressToLedger).
export async function noteStopProgress(projectRoot, payload = {}, { signal, deadlineMs } = {}) {
  return recordLedgerEvent(
    { type: 'stop-progress' },
    { projectRoot, payload, signal, deadlineMs },
  );
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(String(chunk));
  return chunks.join('');
}

// Malformed hook input crashes the evaluate BEFORE any route/session can be read, so the only
// stable identity is the project root. Count consecutive crashes there; past MAX_GATE_CRASHES,
// release LOUD naming the crash and the remedy instead of blocking a corrupt hook forever. A
// successful evaluate resets the count.
//
// F-3: the counter exists to break the infinite bounce — so losing the count must
// never BECOME the infinite bounce. When the counter write fails, fail OPEN (loud
// release) instead of emitting an unconditional block that can never reach the cap.
async function handleEvaluateCrash(projectRoot, error) {
  const detail = `malformed hook input crashed the completion gate (${error?.message || error})`;
  const blockReason = () => `${detail}. This is the UKit completion gate, not the task — re-send the task in a new message so the hook payload is regenerated.`;
  const loudRelease = (message) => {
    process.stderr.write(`[ukit-completion] ${message}\n`);
    process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
  };
  let count = 0;
  try {
    const current = await readJson(crashCounterPath(projectRoot), null);
    count = Number(current?.count) || 0;
  } catch {
    count = 0;
  }
  const next = count + 1;
  try {
    await writeJsonAtomic(crashCounterPath(projectRoot), { count: next, updatedAt: Date.now() });
  } catch (writeError) {
    // Counter unwritable: the crash loop can no longer be bounded, so blocking again
    // would bounce this stop forever. Release loudly — never silently.
    loudRelease(
      `UKit completion gate: ${detail}. The crash counter could not be persisted `
      + `(${writeError?.message || writeError}), so the gate cannot bound repeated crashes and is `
      + 'releasing loudly instead of blocking forever. Run: ukit install to refresh the runtime, '
      + 'then re-send the task in a new message.',
    );
    return;
  }
  if (next >= MAX_GATE_CRASHES) {
    loudRelease(
      `UKit completion gate: ${detail}. This recurred ${next} times and cannot be bounded, so the stop is releasing loudly instead of blocking again. The hook payload is corrupt — run: ukit install to refresh the runtime, then re-send the task in a new message.`,
    );
    return;
  }
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: blockReason() })}\n`);
}

async function resetGateCrashCounter(projectRoot) {
  // Only touch disk when a crash was actually counted — a clean stop on a healthy project
  // must not create/rewrite a crash-counter file.
  try {
    await fs.access(crashCounterPath(projectRoot));
  } catch {
    return;
  }
  try {
    await writeJsonAtomic(crashCounterPath(projectRoot), { count: 0, updatedAt: Date.now() });
  } catch {
    // Best-effort: an unwritable counter only means the next crash blocks again, which is safe.
  }
}

// Sealed completion: when a Stop evaluates COMPLETE from the ledger's trusted receipts, the task instance
// is sealed with the verified content fingerprint. A later Stop for the SAME task instance (a
// post-release check, a continuation, a task id re-adopted via "continue" after a status turn) is accepted
// without re-demanding write/test/operation debt - until the verified content really changes. The seal
// is keyed by taskInstanceId, so a different task never inherits it, and it is only ever minted from a
// complete evaluation, never from agent prose.
const SEAL_MAX = 8;
function sealPath(projectRoot, payload) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger-seals', `${sessionIdentity(payload)}.json`);
}

async function readSeal(projectRoot, payload, taskInstanceId) {
  if (!taskInstanceId) return null;
  const seals = await readJson(sealPath(projectRoot, payload), {});
  const seal = seals?.[taskInstanceId];
  return seal && typeof seal === 'object' ? seal : null;
}

// Operation freshness of a seal: the newest operation-proof sequence at seal time. After it, any NEW mutation
// attempt, any failed state observation, or a remote observation whose sha is no longer HEAD voids the seal
// (successful unrelated observations do not). Content fingerprint alone cannot see remote/mutation changes.
function operationSeq(ledger) {
  let max = 0;
  for (const [key, entry] of Object.entries(ledger?.operationBank || {})) {
    if (key === 'seenToolUseIds' || key === 'overflow') continue;
    for (const proof of [entry?.mutation, entry?.state]) if (Number.isSafeInteger(proof?.sequence)) max = Math.max(max, proof.sequence);
  }
  return max;
}
function sealOperationsFresh(seal, ledger, projectRoot) {
  const since = Number.isSafeInteger(seal?.opSeq) ? seal.opSeq : 0;
  const head = gitOutput(['rev-parse', 'HEAD'], projectRoot);
  for (const [key, entry] of Object.entries(ledger?.operationBank || {})) {
    if (key === 'seenToolUseIds' || key === 'overflow') continue;
    if (entry?.mutation?.sequence > since) return false;
    const st = entry?.state;
    if (!st) continue;
    if (st.sequence > since && st.success !== true) return false;
    if (st.operation?.remoteSync && st.operation.remoteSync.sha !== head) return false;
  }
  return !ledger?.operationBank?.overflow;
}

async function writeSeal(projectRoot, payload, state, result, ledger) {
  const taskInstanceId = state?.taskInstanceId;
  const contentFp = contentFingerprint(projectRoot);
  if (!taskInstanceId || !contentFp || result.complete !== true) return;
  if (!(requiredEvidence(state).length > 0)) return;
  const file = sealPath(projectRoot, payload);
  const seals = await readJson(file, {}) || {};
  seals[taskInstanceId] = { contentFp, headSha: gitOutput(['rev-parse', 'HEAD'], projectRoot), opSeq: operationSeq(ledger), ts: Date.now() };
  const keep = Object.entries(seals).sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0)).slice(0, SEAL_MAX);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJsonAtomic(file, Object.fromEntries(keep));
}

const RECONCILE_MODES = ['tiny-fix', 'local-fix', 'local-build', 'find-cause', 'shared-edit', 'map-impact', 'review-release'];
const CLASSIFIER_OWNED_FIELDS = ['publication', 'operationGoal', 'operationGoals', 'configurationScope', 'releasePolicy', 'conditionalObligations', 'reportArtifact', 'verificationOnly', 'statusReport'];

// Re-derive a router-classified contract from the task's own explicit prompt. Only a contract
// this router classified itself (contractOrigin 'classified') is eligible: system-carried,
// status-report and prompt-less states keep their stored contract. Fail-safe: any error keeps it.
export async function reconcileStaleContract(projectRoot, state) {
  try {
    const stored = state?.routeSummary?.executionContract;
    const prompt = state?.routingContext?.lastExplicitUserPromptText;
    if (!stored?.taskKind || stored.statusReport || state.contractOrigin !== 'classified' || typeof prompt !== 'string' || !prompt.trim()) return state;
    const resolver = await import(new URL('../index/route-resolver.mjs', import.meta.url).href);
    const fresh = resolver.classifyTaskSemantics({ promptText: prompt, targetFile: state.routingContext?.targetFile });
    if (!fresh?.taskKind) return state;
    const engine = await import(new URL('../index/publication-intent.mjs', import.meta.url).href);
    const identity = engine.semanticContractIdentity({ promptText: prompt, targetFile: state.routingContext?.targetFile || '', taskInstanceId: state.taskInstanceId });
    const derive = (mode, everyKind) => {
      const base = { ...stored };
      for (const key of CLASSIFIER_OWNED_FIELDS) delete base[key];
      // Evidence tags added by the stale classification (operation-verification, report-artifact, ...) do not
      // describe the re-derived kind: restart from the execution mode's base evidence unless the fresh kind
      // sets its own (MIXED/OPERATIONAL/DOCUMENTATION/READ_ONLY are rewritten by applyTaskSemantics).
      if (everyKind || fresh.taskKind === 'CODE_IMPLEMENTATION' || (fresh.taskKind === 'CONFIGURATION' && fresh.configurationScope !== 'external')) {
        const baseEvidence = resolver.buildExecutionContract(mode)?.completionEvidence;
        if (Array.isArray(baseEvidence)) base.completionEvidence = baseEvidence;
      }
      const contract = resolver.applyTaskSemantics(base, fresh);
      return { contract, comparison: engine.compareSemanticContracts({ stored, fresh: contract, previousIdentity: state.semanticIdentity, identity }) };
    };
    let { contract: executionContract, comparison } = derive(state.routeSummary?.executionMode === 'informational' ? 'local-build' : state.routeSummary?.executionMode, false);
    if (comparison.status === 'invariant-violation') {
      // The router re-scores executionMode on every tool event while the contract stays the task's own, so
      // the mode stored now is not necessarily the mode the contract was derived under. The same
      // task/prompt/engine is contradictory only when NO mode base reproduces the stored contract.
      for (const mode of RECONCILE_MODES) {
        const other = derive(mode, true);
        if (other.comparison.status === 'equal') return { ...state, semanticIdentity: identity, semanticDiagnostic: other.comparison };
      }
      return { ...state, semanticDiagnostic: comparison };
    }
    return { ...state, semanticIdentity: identity, semanticDiagnostic: comparison,
      routeSummary: { ...state.routeSummary, executionContract } };
  } catch { return state; }
}

// One advisory line per task for a semantic-contract invariant violation (marker under the seal cache dir).
async function takeInvariantAdvisory(projectRoot, payload, state, diagnostic) {
  const id = state?.taskInstanceId || 'unknown';
  const file = path.join(path.dirname(sealPath(projectRoot, payload)), `invariant-advisory-${sessionIdentity(payload)}.json`);
  const seen = await readJson(file, {}) || {};
  try { process.stderr.write(`[ukit-completion] semantic contract invariant diagnostic (self-healed, stored contract kept): ${JSON.stringify(diagnostic)}\n`); } catch { /* advisory */ }
  if (seen[id]) return null;
  seen[id] = Date.now();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJsonAtomic(file, Object.fromEntries(Object.entries(seen).sort((x, y) => y[1] - x[1]).slice(0, SEAL_MAX)));
  return 'UKit note: internal semantic-contract check disagreed; continuing with the task\'s stored contract (no obligations dropped).';
}

// The playbook note is advisory telemetry: show it at most once per task (marker beside the seal cache).
async function takePlaybookNoteOnce(projectRoot, payload, state) {
  const id = state?.taskInstanceId || state?.requestKey || 'unknown';
  const file = path.join(path.dirname(sealPath(projectRoot, payload)), `playbook-note-${sessionIdentity(payload)}.json`);
  const seen = await readJson(file, {}) || {};
  if (seen[id]) return false;
  seen[id] = Date.now();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeJsonAtomic(file, Object.fromEntries(Object.entries(seen).sort((x, y) => y[1] - x[1]).slice(0, SEAL_MAX)));
  return true;
}

async function runEvaluateStop() {
  const projectRoot = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  gitMemo = new Map();
  let payload;
  try {
    payload = JSON.parse((await readStdin()) || '{}');
  } catch (error) {
    await handleEvaluateCrash(projectRoot, error);
    return;
  }
  // A parse that reached here is a functioning evaluate — reset the crash budget so the next
  // malformed payload starts blocking again.
  await resetGateCrashCounter(projectRoot);

  let state = await readRouteState(projectRoot, payload);
  try { await ingestHostBackgroundCompletions(projectRoot, payload); } catch { /* an unread result stays pending */ }
  const ledger = await readExecutionLedger(projectRoot, payload) || {};
  if (state?.routePublicationIncomplete) {
    process.stdout.write(`${JSON.stringify({ decision: 'block', reason: 'UKit route publication incomplete: shared state and session route do not match; completion is unproven.' })}\n`);
    return;
  }

  // A session ledger with activity proves this session was routed and accumulating evidence.
  // If the route state is now missing or unreadable (router crashed/timed out before
  // persisting it, or the session stamp was lost), the gate cannot evaluate completion — and
  // ending silently there is indistinguishable from a mid-run stall. Surface the loss so the
  // user sees WHY the run released. Sessions that were never routed (no ledger activity at
  // all) stay silent: there is nothing to report (silent-success carve-out).
  if (!state) {
    state = await recoverRouteStateFromLedger(projectRoot, payload, ledger);
  }
  if (!state) {
    const hasActivity = ledger.sourceSucceeded || ledger.writeAttempted
      || ledger.verificationAttempted || (ledger.receipts || []).length > 0;
    if (!hasActivity) return;
    process.stdout.write(`${JSON.stringify({
      systemMessage: 'UKit completion gate: route state for this session was lost before the stop was evaluated (router did not persist it), so unfinished work could not be verified. Send the task again in a new message to re-route and finish it.',
    })}\n`);
    return;
  }

  const phase = await resolveStopPhase(payload?.transcript_path);
  // The router only re-runs on prompt submit and Edit/Write, so a read-only / Bash-only task
  // never heals a contract classified by an older classifier. Reconcile it from the task's own
  // prompt at the gate boundary (in memory; the stored route state is left untouched).
  const reconciled = await reconcileStaleContract(projectRoot, state);
  // Invariant violation = internal nondeterminism (the router legitimately mutates the stored contract over a task),
  // never a reason to trap the user: evaluate with the STORED contract (reconcile keeps it untouched, so accumulated
  // obligations such as release-publication stay enforced), keep the diagnostic, and advise once per task.
  let advisory = null;
  if (reconciled.semanticDiagnostic?.status === 'invariant-violation') {
    try { advisory = await takeInvariantAdvisory(projectRoot, payload, state, reconciled.semanticDiagnostic); } catch { advisory = null; }
  }
  const emit = (obj) => process.stdout.write(`${JSON.stringify(advisory && !obj.systemMessage ? { ...obj, systemMessage: advisory } : obj)}\n`);
  let result = evaluateCompletion({ state: reconciled, ledger, cwd: projectRoot, phase });
  if (result.playbookAdvisory) {
    let first = true;
    try { first = await takePlaybookNoteOnce(projectRoot, payload, state); } catch { first = true; }
    if (!first) { const { playbookAdvisory, ...rest } = result; result = rest; }
  }
  if (result.continue && result.missingEvidence?.includes('release-publication')) {
    const progress = await noteStopProgress(projectRoot, payload);
    if (progress?.value?.reentrant === true) {
      result = { ...result, continue: false, notify: true, complete: false, outcome: 'blocked',
        reason: `UKit publication recovery BLOCKED: no new owned receipts since the previous Stop. Missing ${result.missingEvidence.join(', ')}${hasNpmTarget(projectRoot) ? '' : ' (this project has no npm package target: the missing layer is a native deploy receipt plus a post-deploy verification, not an npm registry proof)'}. Do not repeat evidence requests or retry publication; report the unavailable authorization/prerequisite with task provenance. [task=${state?.taskInstanceId || 'unknown'}]` };
    }
  }
  if (result.wait === true && result.waitingOn) {
    try { await noteWaitReleased(projectRoot, payload, result.waitingOn); } catch { /* an unrecorded release only repeats one WAIT */ }
  }
  if (result.continue === true && !result.finalNotice) {
    try {
      const seal = await readSeal(projectRoot, payload, state?.taskInstanceId);
      if (seal?.contentFp && contentFingerprint(projectRoot) === seal.contentFp && sealOperationsFresh(seal, ledger, projectRoot)) {
        result = { continue: false, notify: false, complete: true, missingEvidence: [], gateRelease: 'sealed-complete' };
      }
    } catch { /* a seal read failure keeps the strict gate */ }
  } else if (result.complete === true && (!result.gateRelease || result.gateRelease === 'native-operation-verified')) {
    try { await writeSeal(projectRoot, payload, state, result, ledger); } catch { /* advisory */ }
  }

  // TASK-C85-019 fix C: a mutating-mode route released by a no-mutation valve
  // while evidence is missing is the anomaly signal for misrouted advisory
  // turns — measure it. One bounded gate-release row lands in decisions.tsv
  // (mode + missing evidence + prompt hash, never prompt text), and
  // UKIT_GATE_DEBUG=1 mirrors the same signal on stderr.
  if (result.gateRelease) {
    const gateMode = state?.routeSummary?.executionMode
      || state?.routeSummary?.approachSelector?.executionMode
      || 'unknown';
    try {
      await appendDecisionReceipt(projectRoot, {
        kind: 'gate-release',
        boundary: 'completion-gate',
        stage: 'no-mutation',
        outcomeClass: gateMode,
        checkpoint: evidencePromptKey(state) ?? 'no-prompt-hash',
        decisionKeys: Array.isArray(result.missingEvidence) ? result.missingEvidence : [],
        agreement: 'released',
        fallbackCode: result.gateRelease,
      });
    } catch { /* advisory */ }
    if (process.env.UKIT_GATE_DEBUG === '1') {
      process.stderr.write(
        `[ukit-completion] gate-release mode=${gateMode} valve=${result.gateRelease} missing=${(result.missingEvidence || []).join(',') || 'none'} prompt=${evidencePromptKey(state) || 'none'}\n`,
      );
    }
  }

  // TASK-005 (FR-005): the completion evaluator's terminal verdict emits one
  // `outcome.observed` record per evaluated stop. The verdict maps the gate's
  // own decision shape — a still-blocked stop is BLOCKED, a capped/unfinished
  // release FAILED, a notice-only or undecidable release INCONCLUSIVE, and a
  // satisfied route VERIFIED. Fire-and-forget: awaited inside this child's
  // own deadline so the record is durable before exit, but a failed emit
  // never changes the decision below.
  {
    // continue → still blocked; satisfied → VERIFIED; an explicit inconclusive
    // release (the bug-fix unreproducible path) → INCONCLUSIVE; a
    // capped/missing-evidence release → FAILED; every other release is
    // INCONCLUSIVE (a notice-only or undecidable end is an honest non-verdict).
    const stopVerdict = result.continue === true ? 'BLOCKED'
      : result.complete === true && result.gateRelease !== 'light-verified' ? 'VERIFIED'
      : result.inconclusive === true ? 'INCONCLUSIVE'
      : result.capped === true || (Array.isArray(result.missingEvidence) && result.missingEvidence.length > 0) ? 'FAILED'
      : 'INCONCLUSIVE';
    try {
      await emitTerminalOutcome({
        projectRoot,
        outcome: {
          verdict: stopVerdict,
          source: 'stop-evaluate',
          routeId: state?.requestKey ?? ledger?.requestKey ?? null,
          routeFingerprint: ledger?.routeFingerprint ?? state?.fingerprint ?? null,
          ledgerKey: `sess-${sessionIdentity(payload)}`,
          evidenceIds: [],
          cost: { latencyMs: null, rounds: Number.isFinite(ledger?.continuationCount) ? ledger.continuationCount : null },
          reviewActions: [],
        },
        payload,
        harness: process.env.UKIT_HARNESS || null,
        deadlineMs: 200,
      });
    } catch { /* advisory */ }
  }

  // A reentrant Stop (Claude Code re-fires Stop after this hook already blocked once) is
  // gated exactly like any other Stop: while evidence is still missing it blocks again with
  // the actionable reason instead of silently releasing the recovery turn. Loop termination
  // is guaranteed elsewhere — non-vibecode routes end at the continuation cap (final-notice
  // block -> capped visible release), and vibecode ends on the visible verification-loop
  // blocker.
  if (result.gateRelease === 'handback-delivered' || result.gateRelease === 'unverified-release') {
    // The one handback for this state was already shown: no message, but never a silent success either.
    emit({ outcome: 'blocked', complete: false, gateRelease: result.gateRelease });
    return;
  }
  if (!result.continue && (result.outcome === 'handback' || result.capped === true)) {
    try { await markHandback(projectRoot, payload, result); } catch { /* an unrecorded marker only repeats one handback */ }
  }
  if (result.continue) {
    const marker = { stateFp: result.stateFingerprint, taskKey: result.handbackKey,
      opOnly: result.missingEvidence?.length > 0 && result.missingEvidence.every((item) => item === 'operation-verification') };
    if (result.finalNotice) await markNotified(projectRoot, payload, ledger, marker);
    else await incrementContinuation(projectRoot, payload, ledger, state?.requestKey || null, evidencePromptKey(state), marker);
    if (result.missingEvidence?.includes('release-publication')) await noteStopProgress(projectRoot, payload);
    emit({ decision: 'block', reason: result.reason });
    return;
  }
  if (result.capped || result.notify) {
    // Non-blocking endings (non-gated modes, an invisible blocker, an evidence-less route, or
    // cap reached after the final notice) must still tell the user what is unfinished — a
    // silent end is indistinguishable from a stall. A playbook advisory rides the SAME
    // single line (evaluator stdout is parsed first-line-wins by the stop coordinator).
    const message = result.playbookAdvisory ? `${result.reason} ${result.playbookAdvisory}` : result.reason;
    process.stderr.write(`[ukit-completion] ${result.reason}\n`);
    emit({ systemMessage: advisory ? `${message} ${advisory}` : message,
      ...(result.outcome === 'blocked' || result.outcome === 'handback' ? { outcome: 'blocked', complete: false } : {}),
      // R6-1: a WAIT release names the pending job/agent so later Stop lanes (mission gate) honour it.
      ...(result.wait === true && result.waitingOn ? { outcome: 'waiting', complete: false, waitingOn: result.waitingOn } : {}),
      // R8-3: a read-only / no-mutation release names its valve so the mission gate advises instead of blocking.
      ...(typeof result.gateRelease === 'string' && /no-mutation|planning-only/.test(result.gateRelease) ? { gateRelease: result.gateRelease } : {}),
    });
    return;
  }
  if (result.complete) {
    // A satisfied route stays a silent success — unless the routed playbook has
    // steps missing, where the trace advisory IS the one-line release message.
    // A strict pass (no special release) tells the mission gate the end itself is verified (`completeVerified`).
    const strictPass = !result.gateRelease && result.complete === true ? { completeVerified: true } : {};
    if (result.playbookAdvisory) {
      emit({ systemMessage: advisory ? `${result.playbookAdvisory} ${advisory}` : result.playbookAdvisory, ...strictPass });
    } else if (result.gateRelease === 'light-verified') {
      emit({ gateRelease: 'light-verified' }); // read by the stop coordinator only; the end passes unverified, no user message
    } else if (result.gateRelease === 'native-operation-verified') {
      emit({ gateRelease: result.gateRelease, ...(result.provenGit ? { provenGit: result.provenGit } : {}), ...(result.operationClosable ? { operationClosable: true } : {}) }); // read by the stop coordinator only; no user message
    } else if (result.provenGit) {
      emit({ provenGit: result.provenGit, ...strictPass });
    } else if (advisory || strictPass.completeVerified) emit({ ...strictPass });
    return; // silent success: route present, all evidence satisfied
  }
  if (result.gateRelease === 'no-routable-contract') { if (advisory) emit({}); return; } // Advisory release, never VERIFIED.
  // Defensive final else: no evaluation result may ever end a routed stop silently.
  const fallback = `UKit completion gate: the stop was evaluated without a decision (missing evidence: ${(result.missingEvidence || []).join(', ') || 'none'}). If work is unfinished, re-send the task in a new message.`;
  process.stderr.write(`[ukit-completion] ${fallback}\n`);
  emit({ systemMessage: fallback });
}

async function main() {
  // Dispatch the stop flag BEFORE parsing stdin: a malformed payload used to throw out of
  // main(), hit the .catch (stderr + exit 1) with no decision, and release the stop silently.
  if (process.argv.includes('--evaluate-stop')) {
    await runEvaluateStop();
    return;
  }
  const payload = JSON.parse((await readStdin()) || '{}');
  const projectRoot = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
  if (process.argv.includes('--playbook-status')) {
    // Reporting path for `ukit status`: { playbookId, playbookReason, taskType,
    // trace, summary } for this session's routed playbook (not-applicable when
    // no playbook is routed).
    const status = await playbookStatus(projectRoot, payload);
    process.stdout.write(`${JSON.stringify(status)}\n`);
    return;
  }
  if (process.argv.includes('--record')) {
    const receiptResult = await recordExecutionReceipt({
      projectRoot,
      payload,
      toolName: payload.tool_name,
      harness: process.env.UKIT_HARNESS || 'claude-code',
    });
    // TASK-005 (FR-005): emit the committed completion receipt's outcome —
    // same terminal contract record-execution.mjs performs for hook callers.
    if (receiptResult?.value?.outcome) {
      try {
        await emitTerminalOutcome({
          projectRoot,
          outcome: receiptResult.value.outcome,
          payload,
          harness: process.env.UKIT_HARNESS || 'claude-code',
        });
      } catch { /* advisory: never block the receipt path */ }
    }
  }
}

// Compare real paths: a project under a symlinked root (macOS /tmp -> /private/tmp, or a
// symlinked work directory) makes import.meta.url resolve to the real path while argv[1]
// keeps the symlinked spelling. Without realpath the guard silently never runs the CLI.
// --- decision log (v3, pstack show-me-your-work port) -------------------------
// Append-only TSV at .ukit/storage/decisions.tsv. Columns: ts / phase / decision /
// why / evidence / result. Evidence is a pointer (SHA, file:line, artifact path),
// never prose. A wrong call is a NEW row whose result supersedes — there is no
// update/delete path by design.

const DECISION_LOG_HEADER = 'ts\tphase\tdecision\twhy\tevidence\tresult';

// Field #8: append-only telemetry logs grew without bound (decisions.tsv 13 MB / 76k rows,
// route-audit.segments.jsonl 12.5 MB in one consumer) on slow external volumes. Before an
// append, a log past `maxBytes` is renamed to `<file>.1` (one generation, replacing the older
// one), so disk use stays ≤ ~2× the cap. Rename is atomic; a lost race at worst drops one old
// generation of diagnostics, never the row being written. Readers merge `.1` + current.
export const APPEND_LOG_MAX_BYTES = 4 * 1024 * 1024;
export function rotateAppendLogSync(target, maxBytes = APPEND_LOG_MAX_BYTES) {
  try {
    if (fsSync.statSync(target).size < maxBytes) return false;
    fsSync.renameSync(target, `${target}.1`);
    return true;
  } catch {
    return false;
  }
}

function decisionLogPath(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'decisions.tsv');
}

// Cells may carry attacker-influenceable strings (PR titles, filenames). A cell
// starting with = + - @ executes as a formula when a reviewer opens the TSV in a
// spreadsheet — prefix with ' (pstack log.sh does the same).
function sanitizeDecisionCell(value) {
  let cell = String(value ?? '').replace(/[\t\n\r]+/g, ' ').trim();
  if (/^[=+\-@]/.test(cell)) cell = `'${cell}`;
  return cell;
}

export async function appendDecision(projectRoot, {
  phase = '',
  decision = '',
  why = '',
  evidence = '',
  result = '',
  now = Date.now(),
} = {}) {
  if (!projectRoot || !decision) return { appended: false, reason: 'invalid-decision' };
  const target = decisionLogPath(projectRoot);
  const row = [
    new Date(now).toISOString(),
    phase,
    decision,
    why,
    evidence,
    result,
  ].map(sanitizeDecisionCell).join('\t');
  try {
    await fs.mkdir(path.dirname(target), { recursive: true });
    rotateAppendLogSync(target);
    let needsHeader = true;
    try {
      needsHeader = (await fs.stat(target)).size === 0;
    } catch {}
    await fs.appendFile(target, `${needsHeader ? `${DECISION_LOG_HEADER}\n` : ''}${row}\n`, 'utf8');
    return { appended: true, path: target };
  } catch (error) {
    return { appended: false, reason: error?.message ?? String(error) };
  }
}

// --- M07 decision-plane receipts -----------
// Typed wrapper over appendDecision. Codes and bands only — never prompts, state text, raw probabilities or secrets —
// so every cell is coerced to a bounded code string. `kind`: 'shadow' (advisory run), 'applied' (accepted answer),
// 'fallback' (adapter failed, baseline stayed), 'review-policy' (advisory review verdicts), 'gate-release' (the
// completion gate let a mutating route go without evidence: mode + missingEvidence + prompt hash).
const DECISION_RECEIPT_KINDS = new Set(['shadow', 'applied', 'fallback', 'review-policy', 'gate-release']);
const DECISION_RECEIPT_CELL_MAX = 160;

function receiptCell(value) {
  return String(value ?? 'none')
    .replace(/[\t\n\r]+/g, ' ')
    .trim()
    .slice(0, DECISION_RECEIPT_CELL_MAX) || 'none';
}

export async function appendDecisionReceipt(projectRoot, {
  kind = 'shadow',
  boundary = '',
  stage = '',
  outcomeClass = '',
  checkpoint = null,
  latencyClass = 'unknown',
  decisionKeys = [],
  agreement = 'unknown',
  fallbackCode = null,
  now = Date.now(),
} = {}) {
  if (!DECISION_RECEIPT_KINDS.has(kind)) {
    return { appended: false, reason: 'invalid-receipt-kind' };
  }
  const keys = (Array.isArray(decisionKeys) ? decisionKeys : [])
    .map((k) => receiptCell(k))
    .join(',');
  return appendDecision(projectRoot, {
    phase: 'decision-plane',
    decision: `${receiptCell(boundary || 'unknown')}-${kind}`,
    why: `stage=${receiptCell(stage)}`,
    evidence: [
      receiptCell(checkpoint ?? 'no-checkpoint'),
      receiptCell(latencyClass),
      `keys=${keys || 'none'}`,
    ].join(' '),
    result: `${receiptCell(outcomeClass)} agree=${receiptCell(agreement)}`
      + (fallbackCode ? ` fallback=${receiptCell(fallbackCode)}` : ''),
    now,
  });
}

function isDirectRun() {
  const argvPath = process.argv[1];
  if (!argvPath) return false;
  const selfPath = fileURLToPath(import.meta.url);
  const resolved = path.resolve(argvPath);
  if (selfPath === resolved) return true;
  // BUG-C22-01: a stalled mount must not park the event loop during `await import`
  // — importing this module inside an armed hook deadline used to run realpathSync
  // here for EVERY importer. Skip fs entirely when the basename cannot match (any
  // importer argv like reinject-context.mjs differs from execution-ledger.mjs).
  if (path.basename(selfPath) !== path.basename(resolved)) return false;
  try {
    return fsSync.realpathSync(selfPath) === fsSync.realpathSync(resolved);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  // Self-deadline for direct hook/CLI invocation only (see note at top).
  const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);
  if (Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
    setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
  }
  main().catch((error) => {
    process.stderr.write(`[ukit-execution-ledger] ${error?.message || error}\n`);
    process.exitCode = 1;
  });
}
