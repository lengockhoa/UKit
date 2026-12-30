#!/usr/bin/env node
/**
 * One Stop coordinator (TASK-025, PLAN §2 H17): evaluate the ledger child,
 * watchdog and RUN cursor once; emit at most one decision. A lock-scoped dedupe
 * window prevents legacy double hook registration from double-counting.
 * Priority: fail-closed completion failure > completion block > cursor block >
 * watchdog block > merged advisory > silent release.
 * RUN Next carries continuation; done requires its mechanical ExitPredicate.
 * Stalled-cursor releases are advisory, never completion evidence.
 * Completion infrastructure failures block with redacted reasons (details only
 * on stderr); watchdog failures are advisory and reported verbatim.
 * UKIT_HOOK_DEADLINE_MS bounds execution (wrapper default 10000ms), including the ledger
 * child. Deadline expiry synchronously emits a fail-closed block and reaps the
 * child before exit0: empty stdout would incorrectly release the wrapper.
 * Exported evaluators, merge, normalization and redaction seams are tested directly.
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

import { withAsyncLock } from './async-lock.mjs';
// Producer provenance for records this hook writes (audit-F #2): receipts minted on the ledger-receipt path
// carry the hook harness engine, so current-version records never read as pre-producer data.
// Sandbox runtimes that copy this file by an explicit sibling list must copy mission/evidence.mjs too.
import { producerOf } from './mission/evidence.mjs';
// Frozen RUN scope membership (TaskScope / ScopeQueue / ScopePlans, cycle-qualified):
// the SAME selector filters the completion and blocked predicates below. Sandbox
// runtimes that copy this file by an explicit sibling list must copy this module too.
import { selectTaskScope } from './handoff-task-scope.mjs';
// Peer-message recogniser: ONE shared implementation (index/publication-intent.mjs). Loaded fail-open — a runtime
// without that sibling degrades to "never a peer prompt" (old behaviour), it must not break the Stop hook import.
let isPeerMessagePrompt = () => false;
let declaredReadOnly = () => false; let classifyTaskSemantics = () => ({}); let classifyOwnerControl = () => ({});
try {
  ({ isPeerMessagePrompt, declaredReadOnly = declaredReadOnly, classifyTaskSemantics = classifyTaskSemantics, classifyOwnerControl = classifyOwnerControl } = await import('../index/publication-intent.mjs'));
} catch { /* degrade: peer text then counts as user text, as before */ }
// PreToolUse block-breaker cause matching for stop reconciliation — advisory and
// fail-open: a missing/corrupt breaker module degrades to "no match" (a block then
// stays a block; nothing is released), never to a changed stop verdict.
let denialMatchesStopReason = () => false;
let denialCauseMatchesStopReason = () => false;
try { ({ denialMatchesStopReason, denialCauseMatchesStopReason } = await import('./block-breaker.mjs')); } catch { /* advisory */ }
// TASK-005 (FR-005): the outcome seam loads LAZILY — a partial install missing
// observability-emit.mjs must degrade to "no outcome record" (telemetry is
// advisory), never crash the coordinator at module load.
let outcomeEmitModulePromise = null;
function loadOutcomeEmitModule() {
  if (!outcomeEmitModulePromise) {
    outcomeEmitModulePromise = import(
      new URL('./observability-emit.mjs', import.meta.url).href
    ).catch(() => null);
  }
  return outcomeEmitModulePromise;
}

// Orphan-leak guard: a host that kills the bash wrapper would leave a wedged coordinator behind. Armed only by
// the hook's UKIT_HOOK_DEADLINE_MS. The self-kill line below is kept verbatim (tests/consistency/
// hookWatchdogCoverage.test.js); the fail-closed block is written by a synchronous `exit` handler, because
// `process.exit` discards any write that comes after it.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);

// Set by a timer scheduled 1ms ahead of the canonical self-kill. The exit handler uses
// it to tell a genuine deadline exit apart from a naturally-finished-but-slow run: only
// the former is a budget overrun of the fail-closed blocker and must block. Without this
// distinction a slow (but healthy) evaluation that happened to finish just past the
// budget would be blocked instead of released.
let deadlineReached = false;

// Evaluator children still running. The deadline path SIGKILLs them before exiting: a
// `process.exit(0)` that abandons a spawned ledger would reparent it to launchd, the
// same orphan class the deadline exists to prevent.
const liveEvaluatorChildren = new Set();

// Set once a decision has left this process (deadline block or normal main() output).
// Idempotence matters because the deadline may fire after a normal emission, and two
// JSON lines on one Stop would be two decisions — the exact thing this module removes.
let decisionEmitted = false;

/**
 * The ONLY reason text the deadline path may put on stdout. Fixed string: no
 * interpolation, no error messages, no paths. Distinct from
 * `redactInfrastructureReason()` only so telemetry can tell a budget overrun from an
 * evaluator crash without weakening redaction.
 */
export function redactDeadlineReason() {
  return 'UKit stop coordinator: this stop exceeded the hook deadline before the fail-closed completion evaluator could decide, so the stop is blocked fail-closed (details withheld). This is usually a busy machine or slow disk, not a fault in the task or the install: stop again to re-evaluate; only if this repeats, run: ukit install, then re-send the task in a new message.';
}

/**
 * Emit exactly one JSON decision line, synchronously, at most once per process.
 * `fs.writeSync` on fd 1 is required on BOTH paths: stdout is a pipe here, and a
 * `process.exit()` — whether from the deadline timer or the natural end of main() —
 * discards a buffered async write. An async write that the deadline won the race for
 * would leave stdout empty, restoring the silent release this module exists to prevent.
 */
function writeDecisionLine(payload) {
  if (decisionEmitted) return false;
  decisionEmitted = true;
  try {
    fsSync.writeSync(1, `${JSON.stringify(payload)}\n`);
  } catch {}
  return true;
}

/**
 * Emit the fixed fail-closed block for the deadline path, exactly once, synchronously.
 * Exported so the deadline behaviour is directly testable.
 */
// Field telemetry #2 (2026-11-20): a reentrant Stop (`stop_hook_active: true` — the host already continued
// the turn once for a Stop block) whose fail-closed evaluator fails or overruns AGAIN cannot be helped by a
// second block: the infrastructure, not the task, is failing. Claude Code's own default for a failed or
// timed-out hook is non-blocking. The FIRST failure still blocks fail-closed; the repeat releases with a
// visible "not verified" advisory (outcome blocked, never complete). Set from main() before evaluation.
let reentrantStop = false;
export function setReentrantStop(value) { reentrantStop = value === true; }
export function infrastructureReleaseReason() {
  return 'UKit stop coordinator: the completion evaluator failed or ran out of time again on a re-entered stop, so this stop is released WITHOUT verification (not complete — completion is unproven). This is usually a busy machine or slow disk; tell the user the task state is unverified. Only if this repeats across turns, run: ukit install.';
}
function emitReentrantInfrastructureRelease() {
  return writeDecisionLine({ systemMessage: infrastructureReleaseReason(), policyOwner: 'fail-closed', outcome: 'blocked', complete: false });
}

export function emitDeadlineBlock() {
  if (reentrantStop) return emitReentrantInfrastructureRelease();
  return writeDecisionLine({
    decision: 'block',
    reason: redactDeadlineReason(),
    policyOwner: 'fail-closed',
  });
}

if (Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
  process.on('exit', () => {
    // A run that finished inside its budget already emitted its decision (or decided to
    // release) — main() owns that path. Only a run the deadline actually cut short is a
    // budget overrun of the fail-closed blocker, and only that run blocks.
    if (!deadlineReached) return;
    emitDeadlineBlock();
    for (const child of liveEvaluatorChildren) {
      try { child.kill('SIGKILL'); } catch {}
    }
  });
  // Flipped strictly before the canonical self-kill below, so the exit handler sees it.
  setTimeout(() => { deadlineReached = true; }, Math.max(0, HOOK_DEADLINE_MS - 1)).unref();
  setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
}

// Two hook scripts registered on the same Stop fire within milliseconds of each
// other; the shortest real recovery turn is many seconds. 2s only ever catches
// same-event double registration, never legitimate consecutive Stops.
export const DEDUPE_WINDOW_MS = 2000;

// Budget slices inside the hook deadline: the ledger child gets the larger slice, each
// watchdog lock acquisition gets a short one. The ledger slice is 1500ms under a short
// deadline and grows with a longer one (the shipped wrapper arms 10000ms → 7000ms) capped at 8000ms:
// min(8000, max(min(3000, d-1500), d-3000)), leaving 1500-3000ms for the advisory lanes and the decision write. Field telemetry:
// on a loaded machine / external volume a healthy evaluation overran 1500ms and the
// stop was blocked as an "infrastructure failure".
export function resolveLedgerBudgetMs(deadlineMs) {
  const deadline = Number(deadlineMs);
  if (!Number.isFinite(deadline) || deadline <= 3000) return 1500;
  return Math.min(8000, Math.max(Math.min(3000, deadline - 1500), deadline - 3000));
}
const LEDGER_BUDGET_MS = resolveLedgerBudgetMs(HOOK_DEADLINE_MS);
export const LOCK_BUDGET_MS = 600;

const WATCHDOG_PROVENANCE_PREFIX = '[ukit-stop-coordinator] task-watchdog also requested a block: ';
const WATCHDOG_FAILURE_PREFIX = '[ukit-stop-coordinator] task-watchdog evaluator failed (advisory lane, reported verbatim): ';
const HANDOFF_PROVENANCE_PREFIX = '[ukit-stop-coordinator] handoff-cursor also requested a block: ';
const HANDOFF_FAILURE_PREFIX = '[ukit-stop-coordinator] handoff-cursor evaluator failed (advisory lane, reported verbatim): ';

// Handoff-cursor lane defaults. Both are overridable through
// `.ukit/storage/config.json` → `handoff.fullstack.*`; any read/parse error fails
// OPEN to these values — the lane is advisory and must never wedge a session.
export const HANDOFF_CURSOR_DEFAULTS = Object.freeze({
  enabled: true,
  // A cursor that has not advanced across this many consecutive blocked stops is
  // a run that can no longer make progress (wedged wave, dead dependency). The
  // gate releases instead of trapping the session in an unstoppable loop — same
  // liveness shape as the ledger's noProgressCount breaker.
  maxStalledBlocks: 12,
  // 'session' (default): the gate only bounces a stop when THIS session is the one
  // driving the run (its transcript shows a handoff-fullstack invocation or a
  // resume injection). A fresh session that merely shares the repo with a stale
  // RUN.md — e.g. one opened just to plan something else — is never hijacked.
  // 'project': legacy behaviour, any session in the repo is bounced.
  scope: 'session',
  // Same failing task across consecutive stops → release after this many
  // completion-gate failures (overridable via handoff.fullstack.maxAttemptsPerFailure
  // or orchestration.maxAttemptsPerFailure).
  maxAttemptsPerFailure: 2,
});

// ─── Redaction ────────────────────────────────────────────────────────────
/**
 * The ONLY reason text a failed fail-closed blocker may put on stdout. Fixed
 * string: no interpolation, no error messages, no paths — raw detail stays on
 * stderr where hook telemetry can see it but the parsed decision cannot leak it.
 */
export function redactInfrastructureReason() {
  return 'UKit stop coordinator: the fail-closed completion evaluator failed while this stop was being evaluated, so the stop is blocked fail-closed (failure details withheld). Run: ukit install, then re-send the task in a new message.';
}

/**
 * Fixed reason for the one infrastructure failure that is NOT a broken install: the
 * evaluator was killed at its time slice (slow volume, loaded machine, huge worktree).
 * Field telemetry showed the generic text sending users to reinstall a healthy runtime.
 * Still a fail-closed block, still no interpolation.
 */
export function redactEvaluatorTimeoutReason() {
  return 'UKit stop coordinator: the fail-closed completion evaluator ran out of time on this stop (slow disk or a busy machine — not a fault in the task or the install), so the stop is blocked fail-closed (details withheld). Stop again to re-evaluate; only if this repeats, run: ukit install, then re-send the task in a new message.';
}

// ─── Normalization ────────────────────────────────────────────────────────
/**
 * Parse one evaluator's stdout into a normalized result.
 *   { kind: 'block', reason } | { kind: 'advisory', systemMessage } | { kind: 'complete' }
 * Empty stdout (exit 0) is the ledger's silent-success shape. Unparseable output
 * from an exit-0 evaluator is an infrastructure failure: throw, caller decides.
 */
export function normalizeEvaluatorStdout(stdout) {
  const line = String(stdout || '')
    .split('\n')
    .map((s) => s.trim())
    .find(Boolean);
  if (!line) return { kind: 'complete' };
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error(`completion evaluator emitted unparseable output: ${line.slice(0, 120)}`);
  }
  if (parsed && parsed.decision === 'block') {
    return {
      kind: 'block',
      reason: typeof parsed.reason === 'string' && parsed.reason
        ? parsed.reason
        : 'UKit completion gate: blocked this stop without a reason.',
    };
  }
  if (parsed && typeof parsed.systemMessage === 'string' && parsed.systemMessage) {
    return { kind: 'advisory', systemMessage: parsed.systemMessage,
      ...(parsed.outcome === 'blocked' && parsed.complete === false ? { outcome: 'blocked', complete: false } : {}),
      ...(parsed.outcome === 'waiting' && parsed.complete === false && typeof parsed.waitingOn === 'string' && parsed.waitingOn
        ? { outcome: 'waiting', complete: false, waitingOn: parsed.waitingOn.slice(0, 80) } : {}),
      ...(typeof parsed.gateRelease === 'string' && /^[a-z-]{1,40}$/.test(parsed.gateRelease) ? { gateRelease: parsed.gateRelease } : {}),
      ...(parsed.completeVerified === true ? { completeVerified: true } : {}),
    };
  }
  // A message-less non-completion release (the finite handback was already delivered) is never a pass.
  if (parsed && parsed.outcome === 'blocked' && parsed.complete === false) return { kind: 'none', outcome: 'blocked', complete: false };
  // A silent pass on native operation proof: the mission gate needs to know, the user sees nothing.
  return { kind: 'complete', ...(parsed?.gateRelease === 'native-operation-verified' || parsed?.gateRelease === 'light-verified' ? { gateRelease: parsed.gateRelease } : {}),
    ...(Array.isArray(parsed?.provenGit) ? { provenGit: parsed.provenGit } : {}), ...(parsed?.operationClosable === true ? { operationClosable: true } : {}),
    ...(parsed?.completeVerified === true ? { completeVerified: true } : {}) };
}

// ─── Ordered decision merge (pure) ────────────────────────────────────────
/**
 * Merge the two evaluator results into AT MOST ONE Stop decision.
 *
 * @param {object} [input]
 * @param {{ kind: 'block'|'advisory'|'complete'|'none', reason?: string, systemMessage?: string } | null} [input.completion]
 * @param {{ kind: 'block'|'advisory'|'none', reason?: string, systemMessage?: string } | null} [input.watchdog]
 * @param {{ completion?: string, watchdog?: string }} [input.failures] verbatim failure messages
 * @returns {{ decision: 'block'|null, reason?: string, systemMessage?: string,
 *             policyOwner: 'fail-closed'|'completion-gate'|'task-watchdog'|'none',
 *             policies: string[] }}
 *   Deterministic owner order: fail-closed completion failure > completion block >
 *   watchdog block > merged advisory > silent. Reasons keep policy provenance (the
 *   losing block's reason travels inside the winning reason; losing advisories and
 *   advisory-lane failures travel in the single systemMessage) — one decision, no
 *   duplicate prompts.
 */
export function coordinateStopDecisions({ completion = null, watchdog = null, handoff = null, failures = {} } = {}) {
  const completionFailed = typeof failures?.completion === 'string' && failures.completion.length > 0;
  const watchdogFailed = typeof failures?.watchdog === 'string' && failures.watchdog.length > 0;
  const handoffFailed = typeof failures?.handoff === 'string' && failures.handoff.length > 0;
  const watchdogFailureNote = watchdogFailed
    ? `${WATCHDOG_FAILURE_PREFIX}${failures.watchdog}`
    : null;
  const handoffFailureNote = handoffFailed
    ? `${HANDOFF_FAILURE_PREFIX}${failures.handoff}`
    : null;
  const watchdogAdvisory = watchdog?.kind === 'advisory' ? watchdog.systemMessage : null;
  const handoffAdvisory = handoff?.kind === 'advisory' ? handoff.systemMessage : null;
  const policies = [];

  // 1. The fail-closed blocker itself failed → block, redacted, detail on stderr only.
  if (completionFailed) {
    policies.push('completion-gate');
    let reason = failures?.completionTimedOut === true ? redactEvaluatorTimeoutReason() : redactInfrastructureReason();
    if (handoff?.kind === 'block') {
      policies.push('handoff-cursor');
      reason += `\n${HANDOFF_PROVENANCE_PREFIX}${handoff.reason}`;
    }
    if (watchdog?.kind === 'block') {
      policies.push('task-watchdog');
      reason += `\n${WATCHDOG_PROVENANCE_PREFIX}${watchdog.reason}`;
    }
    const notes = [watchdogFailureNote, handoffFailureNote, watchdogAdvisory, handoffAdvisory].filter(Boolean);
    return {
      decision: 'block',
      reason,
      systemMessage: notes.length > 0 ? notes.join('\n') : undefined,
      policyOwner: 'fail-closed',
      policies,
    };
  }

  // 2. Completion block → completion owns continuation semantics (evidence/caps).
  if (completion?.kind === 'block') {
    policies.push('completion-gate');
    let reason = completion.reason;
    if (handoff?.kind === 'block') {
      policies.push('handoff-cursor');
      reason += `\n${HANDOFF_PROVENANCE_PREFIX}${handoff.reason}`;
    }
    if (watchdog?.kind === 'block') {
      policies.push('task-watchdog');
      reason += `\n${WATCHDOG_PROVENANCE_PREFIX}${watchdog.reason}`;
    }
    const notes = [watchdogFailureNote, handoffFailureNote, watchdogAdvisory, handoffAdvisory].filter(Boolean);
    return {
      decision: 'block',
      reason,
      systemMessage: notes.length > 0 ? notes.join('\n') : undefined,
      policyOwner: 'completion-gate',
      policies,
    };
  }

  // 3. Handoff-cursor block → an unfinished handoff-fullstack run owns this stop.
  if (handoff?.kind === 'block') {
    policies.push('handoff-cursor');
    let reason = handoff.reason;
    if (watchdog?.kind === 'block') {
      policies.push('task-watchdog');
      reason += `\n${WATCHDOG_PROVENANCE_PREFIX}${watchdog.reason}`;
    }
    const notes = [completion?.systemMessage, watchdogFailureNote, watchdogAdvisory].filter(Boolean);
    return {
      decision: 'block',
      reason,
      systemMessage: notes.length > 0 ? notes.join('\n') : undefined,
      policyOwner: 'handoff-cursor',
      policies,
    };
  }

  // 4. Watchdog block → watchdog owns this stop; other advisories ride along.
  if (watchdog?.kind === 'block') {
    policies.push('task-watchdog');
    if (completion?.kind === 'advisory') policies.push('completion-gate');
    if (handoff?.kind === 'advisory') policies.push('handoff-cursor');
    const notes = [completion?.systemMessage, handoffAdvisory, watchdogFailureNote, handoffFailureNote].filter(Boolean);
    return {
      decision: 'block',
      reason: watchdog.reason,
      systemMessage: notes.length > 0 ? notes.join('\n') : undefined,
      policyOwner: 'task-watchdog',
      policies,
    };
  }

  // 5. No block → merge advisories + verbatim failures into ONE systemMessage, or stay silent.
  if (completion?.kind === 'advisory') policies.push('completion-gate');
  if (watchdog?.kind === 'advisory') policies.push('task-watchdog');
  if (handoff?.kind === 'advisory') policies.push('handoff-cursor');
  const notes = [completion?.systemMessage, watchdogAdvisory, handoffAdvisory, watchdogFailureNote, handoffFailureNote].filter(Boolean);
  return {
    decision: null,
    reason: undefined,
    systemMessage: notes.length > 0 ? notes.join('\n') : undefined,
    policyOwner: 'none',
    policies,
    ...(completion?.outcome === 'blocked' && completion?.complete === false ? { blockedOutcome: true } : {}),
    ...(completion?.outcome === 'waiting' && completion?.waitingOn ? { waitingOn: completion.waitingOn } : {}),
    // R8-3: the completion gate's read-only release reason reaches the mission gate (like waitingOn).
    ...(typeof completion?.gateRelease === 'string' ? { gateRelease: completion.gateRelease } : {}),
    ...(completion?.completeVerified === true ? { completeVerified: true } : {}),
    ...(completion?.provenGit ? { provenGit: completion.provenGit } : {}),
    ...(completion?.operationClosable ? { operationClosable: true } : {}),
  };
}

// ─── PreToolUse block-breaker reconciliation (task-scoped) ─────────────────
// Block owners whose Stop block an exhausted pretool denial may supersede. The fail-closed
// blocker and any unknown/infrastructure owner are NEVER released — their blocks carry
// conditions the breaker cannot verify (hook deadline overrun, evaluator failure).
const PRETOOL_RELEASABLE_OWNERS = new Set(['completion-gate', 'handoff-cursor', 'task-watchdog']);

/**
 * Reconcile a coordinated Stop decision against the session's active exhausted PreToolUse
 * denial (block-breaker.mjs `readActiveExhaustedBreaker`). Pure: returns a new merged
 * object; a missing denial returns the input unchanged.
 *
 * Contract (user-mandated): a repeated preexecution denial with no allowed recovery ends
 * the run TRUTHFULLY — BLOCKED_AND_STOP (`pretoolBlocked: true`), never COMPLETE, and
 * never a Stop block that re-asks the exact denied action (a fake write/retry loop).
 *   - decision block + the block's PRIMARY reason is EXACTLY the denial's full normalized
 *     cause (strict `denialCauseMatchesStopReason` — no token/path overlap), the owner is a
 *     releasable block owner (never fail-closed/infrastructure), and the merge holds NO
 *     other independent obligation (a losing lane's provenance segment vetoes the release
 *     and is never discarded) → the block is released as unenforceable (NOT approval;
 *     nothing was retried or written; the denying guard's decision stands) and the stop
 *     becomes a truthful blocked stop.
 *   - no block + active denial → truthful blocked stop with an escalation note.
 *   - anything else → untouched: independent ready work still continues.
 * Conservative: "no allowed recovery" is never claimed from the denial threshold alone —
 * it is asserted only on the release path, where the structural checks above have held.
 * No automatic remediation exists for owner-decision denials (permission, credential,
 * external service) — the breaker stays armed and the note says so; nothing here resets,
 * disables, or releases the guard or any ledger state.
 * @param {object} merged coordinateStopDecisions output (already loop-break applied or not)
 * @param {{tool:string, reason:string, count:number, exhaustedAt?:number}|null} denial
 * @returns {object} the reconciled merged decision
 */
export function reconcilePretoolDenial(merged, denial) {
  if (!denial) return merged;
  const rawReason = String(merged?.reason || '');
  // Only the winning policy's own reason may count as the denied obligation, and a losing
  // lane's provenance segment is an independent obligation inside THIS merge — it can
  // never be discarded, so its presence vetoes any release outright.
  const primaryReason = rawReason
    .split(`\n${HANDOFF_PROVENANCE_PREFIX}`)[0]
    .split(`\n${WATCHDOG_PROVENANCE_PREFIX}`)[0];
  const independentObligation = rawReason.includes(`\n${HANDOFF_PROVENANCE_PREFIX}`)
    || rawReason.includes(`\n${WATCHDOG_PROVENANCE_PREFIX}`);
  const sameObligation = denialCauseMatchesStopReason(denial, primaryReason);
  const denialFirstLine = String(denial.reason || '').split('\n', 1)[0].slice(0, 200);
  if (merged?.decision === 'block') {
    if (!sameObligation || independentObligation || !PRETOOL_RELEASABLE_OWNERS.has(merged.policyOwner)) return merged;
    const note = [
      `[ukit-block-breaker] BLOCKED/ESCALATED: this stop was blocked to demand "${primaryReason.split('\n', 1)[0].slice(0, 200)}", but that exact action was already denied ${denial.count} time(s) by ${denial.tool} for this task, and the coordinated merge holds no other independent obligation.`,
      'The block is released as unenforceable — NOT approval: nothing was retried or written, and the denying guard\'s decision stands. No automatic remediation exists for this denial class (it needs an owner/permission decision).',
      'Report the denial verbatim and stop; the breaker stays armed for this task until the route or the denial conditions change.',
    ].join('\n');
    return {
      ...merged,
      decision: null,
      reason: undefined,
      pretoolBlocked: true,
      policyOwner: 'pretool-block-breaker',
      systemMessage: [merged.systemMessage, note].filter(Boolean).join('\n'),
    };
  }
  const note = [
    `[ukit-block-breaker] BLOCKED/ESCALATED: the current task's action was denied ${denial.count} time(s) by ${denial.tool} ("${denialFirstLine}"), so this stop is BLOCKED — not COMPLETE.`,
    'Report the denial verbatim; do not retry or re-delegate it. No automatic remediation exists for this denial class; it needs an owner decision.',
  ].join('\n');
  return {
    ...merged,
    pretoolBlocked: true,
    systemMessage: [merged?.systemMessage, note].filter(Boolean).join('\n'),
  };
}

// ─── Completion evaluator (spawn once) ────────────────────────────────────
function runEvaluatorChild(scriptPath, input, budgetMs, { cwd = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, '--evaluate-stop'], {
      // The child gets the same environment plus its own (smaller) self-kill
      // budget, and the caller's project root is pinned twice — cwd AND an
      // explicit CLAUDE_PROJECT_DIR — because the evaluator resolves its own
      // root from `CLAUDE_PROJECT_DIR || process.cwd()`: an in-proc caller
      // (bridge, tests) whose cwd is another project used to evaluate THAT
      // project's state and silently release the wrong stop.
      cwd: cwd || undefined,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: cwd || process.env.CLAUDE_PROJECT_DIR || '',
        UKIT_HOOK_DEADLINE_MS: String(Math.max(250, budgetMs)),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    // Tracked so the hook-deadline path can reap a still-running evaluator instead of
    // orphaning it to launchd when it exits.
    liveEvaluatorChildren.add(child);
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
    }, budgetMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.stdin.on('error', () => {}); // a stub evaluator that never reads stdin must not crash us
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      liveEvaluatorChildren.delete(child);
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      liveEvaluatorChildren.delete(child);
      clearTimeout(timer);
      if (timedOut) {
        // The kill can land after the evaluator already wrote its verdict (it was still flushing ledger state).
        // A complete BLOCK line is real evidence about the work and must not be downgraded to an
        // infrastructure failure, which the wrapper's consecutive-failure breaker may eventually release.
        // Only a block is honoured: a release cut short by the kill is never trusted.
        const nl = stdout.indexOf('\n');
        if (nl > 0) {
          try {
            if (JSON.parse(stdout.slice(0, nl))?.decision === 'block') { resolve({ stdout: stdout.slice(0, nl + 1), stderr }); return; }
          } catch { /* partial or foreign line: fall through to the timeout */ }
        }
        reject(Object.assign(new Error(`completion evaluator exceeded its ${budgetMs}ms budget and was killed`), { code: 'UKIT_EVALUATOR_TIMEOUT' }));
        return;
      }
      if (code !== 0) {
        reject(new Error(`completion evaluator exited with status ${code}: ${stderr.trim().slice(-400) || 'no stderr'}`));
        return;
      }
      resolve({ stdout, stderr });
    });
    child.stdin.end(input);
  });
}

/**
 * Run the completion policy exactly once by spawning execution-ledger.mjs
 * `--evaluate-stop`. Throws on any infrastructure failure — the coordinator
 * turns that into the fail-closed redacted block.
 */
export async function evaluateCompletionPolicy({ projectRoot, rawInput, budgetMs = LEDGER_BUDGET_MS }) {
  const ledgerPath = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs');
  try {
    await fs.access(ledgerPath);
  } catch {
    throw new Error('completion evaluator unavailable: execution-ledger.mjs is missing (run: ukit install)');
  }
  // TASK-C85-014 (BL-014): consult the verification map BEFORE spawning the
  // evaluator — the resolved recipe is stamped onto the route state the child
  // re-reads, so the single authority (the ledger's evaluateCompletion) owns
  // the verdict either way. Advisory: any failure leaves the gate as before.
  try {
    await stampVerificationRecipe({ projectRoot });
  } catch {}
  const { stdout } = await runEvaluatorChild(ledgerPath, String(rawInput || ''), budgetMs, { cwd: projectRoot });
  return normalizeEvaluatorStdout(stdout);
}

// ─── Verification-map recipe consult (C85 TASK-014, BL-014) ────────────────
// The resolved verification recipe is an advisory INPUT to the completion
// evaluator, not a second gate: the coordinator reads the route state, loads
// verification-map.json through the shared index reader, classifies the
// artifact from the change set, and stamps `routeSummary.verificationRecipe`
// (+ `routeSummary.artifactClass`) back onto the state file before the
// evaluator child re-reads it. The stamp persists deliberately — the
// resume-intent lane (`hasUnfinishedCompletion`) then counts recipe evidence
// identically across compactions. Map absent/malformed or class unknown →
// no recipe, and a stale stamp is cleared so behavior returns to pre-map.
let verificationMapModulePromise = null;
function loadVerificationMapModule() {
  if (!verificationMapModulePromise) {
    verificationMapModulePromise = import(
      new URL('../index/verification-map.mjs', import.meta.url).href
    ).catch(() => null);
  }
  return verificationMapModulePromise;
}

function readChangedPathsForRecipe(projectRoot) {
  try {
    // -z NUL-terminates entries verbatim — the C-quoted porcelain form
    // ("src/My Widget.jsx") would misclassify to null downstream (fix round:
    // review minor). Rename/copy entries emit two fields under -z: `XY to`
    // then the bare `from` path — the from field is skipped positionally.
    const out = spawnSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 800,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (out.error || out.status !== 0) return [];
    const fields = out.stdout.split('\0');
    const entries = [];
    for (let i = 0; i < fields.length; i += 1) {
      const field = fields[i];
      if (!field || !/^.. /.test(field)) continue;
      entries.push(field); // raw "XY path" — callers strip the status prefix
      if (/^[RC]/.test(field)) i += 1; // consume the rename/copy source field
    }
    return entries;
  } catch {
    return [];
  }
}

async function writeJsonAtomicLocal(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try { await fs.rm(tempPath, { force: true }); } catch {}
    throw error;
  }
}

// The stamped recipe must round-trip through JSON: a plain data subset, never
// the reader's full object (which carries no functions anyway, but this keeps
// the on-disk contract explicit).
function serializeVerificationRecipe(recipe, artifactClass) {
  if (!recipe) return null;
  return {
    artifactClass,
    name: recipe.name || null,
    check: recipe.check || null,
    harness: recipe.harness || null,
    fallback: recipe.fallback || null,
    evidenceRequired: Array.isArray(recipe.evidenceRequired) ? recipe.evidenceRequired : [],
  };
}


// Advisory writers (verification recipe stamp, review-policy counters) used to rewrite the
// whole shared route state from a snapshot read earlier — restoring a stale task over a newer
// publication, or erasing the pending/revision markers. They now re-read under the session
// sidecar lock (the lock every route writer takes) and apply the mutation only when the
// shared slot is still the committed publication the snapshot was derived from. Anything
// else (pending/mismatched/foreign/replaced) skips: advisory data is never worth state.
async function updateCommittedRouteState(projectRoot, snapshot, mutate) {
  const statePath = path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
  const sessionId = typeof snapshot?.sessionId === 'string' ? snapshot.sessionId.trim() : '';
  const safe = sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96);
  const sidecar = sessionId ? path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safe || 'default'}.json`) : null;
  const apply = async () => {
    let current;
    try { current = JSON.parse(await fs.readFile(statePath, 'utf8')); } catch { return false; }
    if (!current || typeof current !== 'object' || current.routePublicationIncomplete) return false;
    if ((current.sessionId ?? null) !== (snapshot.sessionId ?? null)
      || (current.taskInstanceId ?? null) !== (snapshot.taskInstanceId ?? null)
      || (current.routePersistenceRevision ?? null) !== (snapshot.routePersistenceRevision ?? null)) return false;
    if (current.routePersistenceRevision) {
      let committed;
      try { committed = JSON.parse(await fs.readFile(sidecar, 'utf8')); } catch { return false; }
      if (committed?.routePublicationIncomplete || committed?.routePersistenceRevision !== current.routePersistenceRevision) return false;
    }
    if (!current.routeSummary || typeof current.routeSummary !== 'object') return false;
    if (mutate(current.routeSummary) === false) return false;
    await writeJsonAtomicLocal(statePath, current);
    return true;
  };
  if (!sidecar) return apply();
  const locked = await withAsyncLock(sidecar, { deadlineMs: 2000 }, apply);
  return locked.ok ? locked.value : false;
}

async function stampVerificationRecipe({ projectRoot }) {
  const mapModule = await loadVerificationMapModule();
  if (!mapModule) return; // reader absent (partial install): pre-map behavior
  const statePath = path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
  let state;
  try {
    state = JSON.parse(await fs.readFile(statePath, 'utf8'));
  } catch {
    return; // no route state → nothing to stamp
  }
  const routeSummary = state?.routeSummary;
  if (!routeSummary || typeof routeSummary !== 'object') return;

  const changedPaths = readChangedPathsForRecipe(projectRoot)
    .map((line) => line.replace(/^(..)\s+/, ''));
  const artifactClass = mapModule.classifyArtifactClass(changedPaths);
  const map = await mapModule.loadVerificationMap({ projectRoot });
  const recipe = artifactClass && map
    ? await mapModule.recipeForArtifact({
        playbookId: routeSummary.playbookId || null,
        artifactClass,
        map,
      })
    : null;
  const serialized = serializeVerificationRecipe(recipe, artifactClass);

  const before = JSON.stringify(routeSummary.verificationRecipe ?? null);
  const after = JSON.stringify(serialized);
  if (before === after) return; // no stamp change → no rewrite
  await updateCommittedRouteState(projectRoot, state, (summary) => {
    summary.verificationRecipe = serialized;
    if (artifactClass) summary.artifactClass = artifactClass;
    else delete summary.artifactClass;
  });
}

// ─── Review-policy advisory lane (C85 TASK-015, BL-015) ────────────────────
// "Is one more verification round needed?" becomes a signal decision at the
// pre-Stop gate. The lane is advisory: the verdict + namedCheck are recorded
// on the coordinator output and a `kind:'review-policy'` decision receipt is
// appended for calibration — the completion gate's own block logic and the
// merged decision are untouched (single Stop authority preserved).
let reviewPolicyModulePromise = null;
function loadReviewPolicyModule() {
  if (!reviewPolicyModulePromise) {
    reviewPolicyModulePromise = import(
      new URL('../index/review-policy.mjs', import.meta.url).href
    ).catch(() => null);
  }
  return reviewPolicyModulePromise;
}

// One advisory line for a delegated feature run's acceptance verdict (null when nothing to say).
function playbookExecutionNote(acceptance) {
  if (!acceptance?.applicable) return null;
  if (!acceptance.delegated && !(acceptance.reasons || []).includes('delegation-required-not-performed')) return null;
  const parts = [`[ukit-stop-coordinator] playbook acceptance (advisory): ${acceptance.verdict}`];
  if (acceptance.reasons?.length) parts.push(`reasons: ${acceptance.reasons.slice(0, 4).join('; ')}`);
  if (acceptance.unsupported?.length) parts.push(`unsupported: ${acceptance.unsupported.join(', ')}`);
  return parts.join(' — ');
}

let ledgerReceiptModulePromise = null;
function loadLedgerReceiptModule() {
  if (!ledgerReceiptModulePromise) {
    ledgerReceiptModulePromise = import(
      new URL('./execution-ledger.mjs', import.meta.url).href
    ).catch(() => null);
  }
  return ledgerReceiptModulePromise;
}

/**
 * Evaluate the review decision policy once per stop when a route record
 * exists, append the calibration receipt, and stamp reviewRounds +
 * lastReviewPolicy back onto the route state for the next stop's round
 * accounting. Returns the decision {action, namedCheck?, signalsHit[],
 * reviewRounds, ...} or null when there is no route record / the module is
 * absent (partial install). Never throws — an advisory lane must not wedge
 * the coordinator.
 *
 * `completionKind` ('block'|'advisory'|'complete'|null) is the completion
 * evaluator's verdict, used only to mark which done criteria are evidenced.
 */
export async function evaluateStopReviewPolicy({ projectRoot, completionKind = null, payload = {} } = {}) {
  try {
    const policyModule = await loadReviewPolicyModule();
    if (!policyModule || typeof policyModule.evaluateReviewPolicy !== 'function') return null;

    const statePath = path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
    let state;
    try {
      state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    } catch {
      return null; // no route record → nothing to evaluate
    }
    const routeSummary = state?.routeSummary;
    if (!routeSummary || typeof routeSummary !== 'object') return null;

    // A gate-released stop means the contract's evidence landed ('verified');
    // otherwise the criteria are unproven — the gate still owns the block, the
    // policy only reports what the next round would have to check.
    const evidenceSatisfied = completionKind === 'complete';
    const requiredTokens = [
      ...(Array.isArray(routeSummary?.executionContract?.completionEvidence)
        ? routeSummary.executionContract.completionEvidence
        : []),
      ...(Array.isArray(routeSummary?.verificationRecipe?.evidenceRequired)
        ? routeSummary.verificationRecipe.evidenceRequired
        : []),
    ].filter((token) => typeof token === 'string' && token.trim());
    const doneCriteria = [...new Set(requiredTokens)].map((name) => ({
      name,
      status: evidenceSatisfied ? 'verified' : 'missing',
    }));

    const historySignals = routeSummary.historySignals && typeof routeSummary.historySignals === 'object'
      ? routeSummary.historySignals
      : {};
    const round = Number.isFinite(routeSummary.reviewRounds)
      ? routeSummary.reviewRounds
      : 0;

    const ledgerModule = await loadLedgerReceiptModule();
    // Round 5: a feature-implementation run contributes its OWN facts (worker evidence,
    // integration state, scope/conflict signals, retry history) as inputs to this one policy
    // call — no second decision plane. Non-feature playbooks and non-delegated runs add nothing.
    let featureReport = null;
    try {
      if (routeSummary.playbookId === 'feature-implementation' && typeof ledgerModule?.featureRunReport === 'function') {
        const ledger = (await ledgerModule.readExecutionLedger(projectRoot, payload)) || {};
        featureReport = ledgerModule.featureRunReport({ state, ledger, cwd: projectRoot });
      }
    } catch { featureReport = null; }
    // The completion evaluator's stdout is `advisory` (not `complete`) whenever it attached the
    // playbook acceptance note, so completionKind alone marks every route criterion 'missing' on a
    // released feature run and pins review at run-targeted-check (acceptance NOT_PASS forever). The
    // run's own contract-evidence facts come from the same receipt predicates the gate uses — a
    // criterion they prove is verified; one they do not prove keeps the completionKind status.
    const contractEvidence = featureReport?.acceptance?.facts?.contractEvidence;
    if (contractEvidence?.known === true && Array.isArray(contractEvidence.required)) {
      const unproven = new Set(Array.isArray(contractEvidence.missing) ? contractEvidence.missing : []);
      for (const criterion of doneCriteria) {
        if (criterion.status !== 'verified' && contractEvidence.required.includes(criterion.name) && !unproven.has(criterion.name)) {
          criterion.status = 'verified';
        }
      }
    }
    const extra = featureReport?.reviewInputs?.applicable ? featureReport.reviewInputs : null;
    if (extra) {
      const known = new Set(doneCriteria.map((c) => c.name));
      for (const criterion of extra.doneCriteria) if (!known.has(criterion.name)) doneCriteria.push(criterion);
    }
    // The policy fires its calibration receipt without awaiting it; collect the promises so
    // the receipt is on disk before this evaluator returns (a loaded host otherwise leaves
    // the write racing the next reader).
    const pendingReceipts = [];
    const appendDecisionReceipt = typeof ledgerModule?.appendDecisionReceipt === 'function'
      ? (...args) => {
        const written = ledgerModule.appendDecisionReceipt(...args);
        pendingReceipts.push(Promise.resolve(written).catch(() => {}));
        return written;
      }
      : undefined;

    const decision = policyModule.evaluateReviewPolicy({
      signals: extra ? { ...(routeSummary.suspicionSignals ?? {}), ...extra.signals } : (routeSummary.suspicionSignals ?? {}),
      doneCriteria,
      evidenceClasses: [],
      fixLoopCount: Math.max(Number.isFinite(historySignals.fixLoopCount) ? historySignals.fixLoopCount : 0, extra?.fixLoopCount ?? 0),
      ...(extra?.escalationDepth ? { escalationDepth: extra.escalationDepth } : {}),
      round,
      cap: policyModule.DEFAULT_REVIEW_ROUND_CAP,
      projectRoot,
      appendDecisionReceipt,
    });
    await Promise.all(pendingReceipts);
    if (!decision || typeof decision !== 'object') return null;

    // Persist the round counter + last verdict for the next stop (same atomic
    // write as the recipe stamp). A stale verdict is honest — it is the last
    // recorded policy decision, keyed by its action.
    const reviewRounds = Number.isFinite(decision.reviewRounds) ? decision.reviewRounds : round;
    const lastReviewPolicy = {
      action: decision.action,
      namedCheck: decision.namedCheck ?? null,
      signalsHit: Array.isArray(decision.signalsHit) ? decision.signalsHit : [],
      at: new Date().toISOString(),
    };
    await updateCommittedRouteState(projectRoot, state, (summary) => {
      summary.reviewRounds = reviewRounds;
      summary.lastReviewPolicy = lastReviewPolicy;
    });

    // Round 5: persist the decision on the ledger (delegated runs only) and fold the final
    // acceptance + dispatch hint + telemetry summary onto the returned decision. Advisory:
    // none of this changes the completion gate's own verdict.
    if (featureReport?.applicable) {
      try {
        if (featureReport.delegated) {
          await ledgerModule.recordReviewDecision({ projectRoot, payload, decision });
        }
        const refreshed = (await ledgerModule.readExecutionLedger(projectRoot, payload)) || {};
        const finalReport = ledgerModule.featureRunReport({
          state, ledger: refreshed, cwd: projectRoot,
          reviewDecision: { action: decision.action, namedCheck: decision.namedCheck ?? null, signalsHit: decision.signalsHit || [] },
        });
        decision.playbook = {
          acceptance: finalReport.acceptance,
          telemetry: finalReport.telemetry,
          reviewDispatch: finalReport.reviewDispatch,
        };
      } catch { /* advisory */ }
    }

    return decision;
  } catch {
    return null; // advisory lane: never wedge the coordinator
  }
}


// ─── Handoff-cursor evaluator (in-process, advisory-on-failure) ───────────
/**
 * Read `.ukit/storage/config.json` → `handoff.fullstack.stopGate*` merged over
 * HANDOFF_CURSOR_DEFAULTS. Any failure returns the defaults — a broken config
 * must never silence the lane outright NOR wedge it; defaults keep both sane.
 */
async function loadHandoffGateConfig(projectRoot) {
  try {
    const parsed = JSON.parse(
      (await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, ''),
    );
    const gate = parsed?.handoff?.fullstack;
    const configuredAttempts = Number.isFinite(gate?.maxAttemptsPerFailure)
      ? Math.max(1, gate.maxAttemptsPerFailure)
      : Number.isFinite(parsed?.orchestration?.maxAttemptsPerFailure)
        ? Math.max(1, parsed.orchestration.maxAttemptsPerFailure)
        : HANDOFF_CURSOR_DEFAULTS.maxAttemptsPerFailure;
    return {
      enabled: typeof gate?.stopGateEnabled === 'boolean' ? gate.stopGateEnabled : HANDOFF_CURSOR_DEFAULTS.enabled,
      maxStalledBlocks: Number.isFinite(gate?.stopGateMaxStalledBlocks)
        ? Math.max(1, gate.stopGateMaxStalledBlocks)
        : HANDOFF_CURSOR_DEFAULTS.maxStalledBlocks,
      scope: gate?.stopGateScope === 'project' || gate?.stopGateScope === 'session'
        ? gate.stopGateScope
        : HANDOFF_CURSOR_DEFAULTS.scope,
      // Same failing task across consecutive stops → release after this many
      // completion-gate failures (orchestration.maxAttemptsPerFailure when set,
      // else the documented default of 2).
      maxAttemptsPerFailure: configuredAttempts,
    };
  } catch {
    return { ...HANDOFF_CURSOR_DEFAULTS };
  }
}

export function parseRunCursor(text) {
  // [ \t]* not \s*: an empty field must not read the next line as its value.
  const field = (name) => (String(text).match(new RegExp(`^${name}:[ \\t]*(.+)$`, 'm'))?.[1] || '').trim();
  return {
    command: field('Command'),
    goal: field('Goal'),
    phase: field('Phase'),
    cursor: field('Cursor'),
    next: field('Next'),
    exitPredicate: field('ExitPredicate'),
    goalScope: field('GoalScope').toLowerCase(),
    scopeQueue: field('ScopeQueue'),
    cycle: field('Cycle'),
  };
}

// Additive optional RUN field `Cycle:` (e.g. `cycle-02` or `02`) pins the archived cycle this
// run owns. Blank → null (legacy: every archived cycle counts). Normalised to `cycle-NN`.
function parseRunCycle(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const m = raw.match(/^(?:cycle-)?(\d+)(?:\s+#.*)?$/i);
  return m ? `cycle-${m[1].padStart(2, '0')}` : `invalid:${raw}`;
}

// Frozen queue membership (optional RUN field `ScopeQueue:`). Comma-separated blueprint slugs
// the run agreed to consume. Absent/blank → null (legacy: every queued blueprint counts).
// `none` → empty set (nothing in scope). A blueprint queued later is NOT in the set and so
// never extends this run's scope.
export function parseScopeQueue(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (/^none$/i.test(raw)) return new Set();
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
}

// ─── Goal backlog beyond the active cycle ──────────────────────────────────
// A finalized cycle resets INDEX.md to a header-only table, so "empty INDEX" proves nothing
// about the GOAL. For a run-all goal (`GoalScope: run-all` in RUN.md) the authoritative
// remaining backlog is the set of queued blueprints that a cycle can still consume:
// docs/AI_HANDOFF/queued/<slug>/ — excluding `QueueIntent: deliberate-future` ones (separate
// backlog by contract) and blueprints already moved to archive/. Unreadable → null (unknown is
// never "nothing left").
// `scope` (optional Set from parseScopeQueue): when given, only the frozen slugs count, so a
// blueprint queued after the run froze its scope never extends that run. null = legacy, all count.
// Returns eligible pending slugs PLUS slugs whose queue metadata is invalid (fail closed: an
// unprovable stale/superseded claim is never "nothing left"). Unreadable backlog → null.
export async function pendingQueuedBlueprints(runRoot, scope = null) {
  const result = await classifyQueuedBlueprints(runRoot, { scope });
  if (!result.ok) return null;
  return [...result.eligiblePendingHandoffs, ...result.invalidOrBlockedHandoffs.map((x) => x.slug)].sort();
}

// ─── Queued blueprint lifecycle (stale / superseded detection) ─────────────
// A queued/<slug>/ package is classified from its HANDOFF.md header only (read-only):
//   pending           — no QueueIntent: consumable, counts.
//   deliberate-future — separate backlog, never counts.
//   superseded|stale  — `QueueIntent: superseded|stale` + `QueueSupersededBy: <ref>[, <ref>...]` with
//                       verified evidence inside this project's docs/AI_HANDOFF/; excluded with a reason.
//   invalid           — malformed/unprovable metadata; counts as blocking with diagnostics.
// References (no paths):
//   archive:cycle-NN — an archived cycle whose INDEX snapshot has every task of the package terminal and its
//                      file archived; several refs may jointly cover a package.
//   queue:<slug>     — moved to another blueprint (queued or archived); chains are followed, cycles are invalid.
const QUEUE_HEADER_CAP = 64 * 1024;
const QUEUE_INTENTS = new Set(['deliberate-future', 'stale', 'superseded']);
const QUEUE_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const QUEUE_REF_MAX = 8;
const QUEUE_CHAIN_MAX = 16;
const QUEUE_SCAN_BATCH = 32;

/** Parse the Queue* header of a HANDOFF.md. Pure. */
export function parseQueueHeader(text) {
  const values = new Map();
  const diagnostics = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = line.match(/^(QueueIntent|QueueSupersededBy|QueueOrder):[ \t]*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const raw = m[2].replace(/\s+#.*$/, '').trim();
    const value = key === 'queueintent' ? raw.toLowerCase() : raw;
    if (values.has(key) && values.get(key) !== value) diagnostics.push(`conflicting ${m[1]} lines`);
    else values.set(key, value);
  }
  const intentRaw = values.get('queueintent');
  // First token decides (the legacy matcher accepted `deliberate-future (note)` too).
  const intent = intentRaw === undefined ? null : (intentRaw.match(/^[A-Za-z-]+/)?.[0] || intentRaw).toLowerCase();
  const supersededBy = values.get('queuesupersededby') ?? null;
  const orderRaw = values.get('queueorder');
  const order = orderRaw !== undefined && /^\d{1,9}$/.test(orderRaw) ? Number(orderRaw) : null;
  if (intent !== null && !QUEUE_INTENTS.has(intent)) diagnostics.push(`unknown QueueIntent "${intentRaw.slice(0, 40)}"`);
  if (supersededBy !== null && intent !== 'stale' && intent !== 'superseded') {
    diagnostics.push('QueueSupersededBy requires QueueIntent: stale|superseded');
  }
  if ((intent === 'stale' || intent === 'superseded') && !supersededBy) {
    diagnostics.push(`QueueIntent: ${intent} requires QueueSupersededBy evidence (archive:cycle-NN or queue:<slug>)`);
  }
  return { intent, supersededBy, order, diagnostics };
}

/** Parse a QueueSupersededBy value into typed references. Pure. */
export function parseSupersessionRefs(value, selfSlug = '') {
  const diagnostics = [];
  const refs = [];
  const seen = new Set();
  const parts = String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) diagnostics.push('QueueSupersededBy is empty');
  if (parts.length > QUEUE_REF_MAX) diagnostics.push(`QueueSupersededBy lists more than ${QUEUE_REF_MAX} references`);
  for (const part of parts.slice(0, QUEUE_REF_MAX)) {
    const arch = part.match(/^archive:cycle-(\d{1,6})$/i);
    const queue = part.match(/^queue:(.+)$/i);
    if (arch) {
      const num = String(Number(arch[1]));
      if (!seen.has(`a:${num}`)) refs.push({ kind: 'archive', num, label: part });
      seen.add(`a:${num}`);
    } else if (queue && QUEUE_SLUG_RE.test(queue[1])) {
      if (queue[1] === selfSlug) diagnostics.push(`QueueSupersededBy references itself (${part})`);
      else if (!seen.has(`q:${queue[1]}`)) refs.push({ kind: 'queue', slug: queue[1], label: part });
      seen.add(`q:${queue[1]}`);
    } else {
      diagnostics.push(`unsupported QueueSupersededBy reference "${part.slice(0, 60)}" (expected archive:cycle-NN or queue:<slug>; paths are never accepted)`);
    }
  }
  const kinds = new Set(refs.map((r) => r.kind));
  if (kinds.size > 1) diagnostics.push('QueueSupersededBy mixes archive: and queue: references');
  if (refs.filter((r) => r.kind === 'queue').length > 1) diagnostics.push('QueueSupersededBy names more than one replacement blueprint');
  return { refs, diagnostics };
}

async function readHeadUtf8(file, cap) {
  const handle = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(cap);
    const { bytesRead } = await handle.read(buf, 0, cap, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

function insideDir(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && !/^\.\.(?=$|[\\/])/.test(rel) && !path.isAbsolute(rel);
}

// Archive cycle directories keyed by numeric cycle, across ARCHIVE/ and legacy archive/
// (realpath de-duplicated, like evalFinalizedCycles). Unreadable → { ok:false }.
async function listArchiveCycles(aiRoot) {
  const byNum = new Map();
  const seen = new Set();
  for (const spelling of ['ARCHIVE', 'archive']) {
    const base = path.join(aiRoot, spelling);
    try {
      const real = await fs.realpath(base);
      if (seen.has(real)) continue;
      seen.add(real);
      for (const entry of await fs.readdir(base, { withFileTypes: true })) {
        const m = entry.name.match(/^cycle-(\d+)$/);
        if (!m) continue;
        const num = String(Number(m[1]));
        if (!byNum.has(num)) byNum.set(num, []);
        byNum.get(num).push({ name: entry.name, dir: path.join(base, entry.name), symlink: entry.isSymbolicLink() });
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') return { ok: false, byNum };
    }
  }
  return { ok: true, byNum };
}

// Load one archive cycle as supersession evidence. Fails closed (diagnostic) on anything a
// partial, foreign or tampered archive could produce.
async function loadArchiveEvidence(ctx, num) {
  const listing = await ctx.archiveListing();
  if (!listing.ok) return { diag: 'archive history unreadable' };
  const matches = listing.byNum.get(num) || [];
  if (matches.length === 0) return { diag: `archive cycle-${num} not found` };
  if (matches.length > 1) return { diag: `archive cycle-${num} is ambiguous (${matches.map((m) => m.name).join(', ')})` };
  const cycle = matches[0];
  if (cycle.symlink) return { diag: `archive ${cycle.name} is a symlink (evidence must live in this project)` };
  try {
    const real = await fs.realpath(cycle.dir);
    if (!insideDir(real, ctx.aiReal)) return { diag: `archive ${cycle.name} resolves outside docs/AI_HANDOFF` };
    const files = await fs.readdir(cycle.dir, { withFileTypes: true });
    const snap = files.find((f) => f.name === 'INDEX.md');
    if (!snap || !snap.isFile()) {
      return { diag: `archive ${cycle.name} has no INDEX snapshot regular file (a partial archive cannot prove the package)` };
    }
    const raw = await fs.readFile(path.join(cycle.dir, 'INDEX.md'), 'utf8');
    const header = raw.match(/^#\s*Archived INDEX snapshot \(cycle[- ]?(\d+)\)/im);
    if (header && String(Number(header[1])) !== num) {
      return { diag: `archive ${cycle.name} INDEX snapshot is labelled cycle ${header[1]}` };
    }
    const snapshot = parseIndexStatuses(raw);
    if (snapshot === null) return { diag: `archive ${cycle.name} INDEX snapshot malformed (expected ${INDEX_TASK_COLUMNS}-column rows)` };
    if (snapshot.size === 0) return { diag: `archive ${cycle.name} INDEX snapshot has no task rows` };
    const taskFiles = new Set(files.filter((f) => f.isFile() && /^TASK-[\w.-]+\.md$/i.test(f.name))
      .map((f) => f.name.replace(/\.md$/i, '').toUpperCase()));
    const ids = new Set([...snapshot.keys()].map(goalTaskId));
    const graph = buildSupersessionGraph(snapshot.entries.map((e) => ({ id: e.id, cls: classifyTaskStatus(e.status, e.id, ids), successors: e.successors })));
    const covers = (id) => {
      if (!taskFiles.has(id)) return false;
      const cls = classifyTaskStatus(snapshot.get(id) || '', id, ids);
      return cls === 'delivered' || (cls === 'cancelled-grounded' && groundedCancellationResolved(id, graph));
    };
    return { name: cycle.name, covers };
  } catch {
    return { diag: `archive ${cycle.name} unreadable` };
  }
}

// Task ids a package owns: tasks/TASK-*.md files plus TASK rows of its draft INDEX.md.
async function packageTaskIds(pkgDir) {
  const ids = new Set();
  try {
    for (const f of await fs.readdir(path.join(pkgDir, 'tasks'), { withFileTypes: true })) {
      if (f.isFile() && /^TASK-[\w.-]+\.md$/i.test(f.name)) ids.add(f.name.replace(/\.md$/i, '').toUpperCase());
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') return null;
  }
  try {
    const idx = await readHeadUtf8(path.join(pkgDir, 'INDEX.md'), QUEUE_HEADER_CAP * 4);
    for (const m of idx.matchAll(/^\|\s*(TASK-[\w.-]+)\s*\|/gim)) ids.add(m[1].toUpperCase());
  } catch (error) {
    if (error?.code !== 'ENOENT') return null;
  }
  return ids;
}

// Local (single-package) classification: header + archive evidence. queue: refs are
// resolved afterwards over the whole inventory.
async function classifyQueuedPackage(ctx, entry) {
  const slug = entry.name;
  const item = { slug, state: 'pending', intent: null, order: null, supersededBy: null, reasons: [], diagnostics: [], refs: [] };
  if (entry.isSymbolicLink()) {
    item.state = 'invalid';
    item.diagnostics.push('queued package is a symlink (packages must live in this project)');
    return item;
  }
  const pkgDir = path.join(ctx.queuedDir, slug);
  let header = '';
  try {
    const st = await fs.lstat(path.join(pkgDir, 'HANDOFF.md'));
    if (!st.isFile()) throw Object.assign(new Error('not a regular file'), { code: 'ENOTFILE' });
    header = await readHeadUtf8(path.join(pkgDir, 'HANDOFF.md'), QUEUE_HEADER_CAP);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      item.reasons.push('no HANDOFF.md: legacy fold-in blueprint');
      return item;
    }
    item.state = 'invalid';
    item.diagnostics.push(error?.code === 'ENOTFILE' ? 'HANDOFF.md is not a regular file' : 'HANDOFF.md unreadable');
    return item;
  }
  const parsed = parseQueueHeader(header);
  Object.assign(item, { intent: parsed.intent, order: parsed.order, supersededBy: parsed.supersededBy });
  if (parsed.diagnostics.length > 0) {
    item.state = 'invalid';
    item.diagnostics.push(...parsed.diagnostics);
    return item;
  }
  if (parsed.intent === null) {
    item.reasons.push('no QueueIntent: consumable blueprint');
    return item;
  }
  if (parsed.intent === 'deliberate-future') {
    item.state = 'deliberate-future';
    item.reasons.push(`deliberate-future backlog${parsed.order !== null ? ` (QueueOrder ${parsed.order})` : ''}`);
    return item;
  }
  const { refs, diagnostics } = parseSupersessionRefs(parsed.supersededBy, slug);
  if (diagnostics.length > 0) {
    item.state = 'invalid';
    item.diagnostics.push(...diagnostics);
    return item;
  }
  item.refs = refs;
  item.state = parsed.intent;
  if (refs[0]?.kind === 'archive') {
    const ids = await packageTaskIds(pkgDir);
    if (ids === null) {
      item.state = 'invalid';
      item.diagnostics.push('package tasks unreadable');
      return item;
    }
    if (ids.size === 0) {
      item.state = 'invalid';
      item.diagnostics.push('package declares no TASK ids, so archive coverage cannot be proven');
      return item;
    }
    const evidence = [];
    for (const ref of refs) {
      const ev = await ctx.archive(ref.num);
      if (ev.diag) item.diagnostics.push(ev.diag);
      else evidence.push(ev);
    }
    if (item.diagnostics.length > 0) {
      item.state = 'invalid';
      return item;
    }
    const missing = [...ids].sort().filter((id) => !evidence.some((ev) => ev.covers(id)));
    if (missing.length > 0) {
      item.state = 'invalid';
      item.diagnostics.push(`archive evidence (${evidence.map((e) => e.name).join(', ')}) does not prove ${missing.length}/${ids.size} package task(s) delivered: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}`);
      return item;
    }
    item.reasons.push(`${parsed.intent}: all ${ids.size} task(s) proven delivered in ${evidence.map((e) => e.name).join(', ')}`);
  }
  return item;
}

async function consumedBlueprintExists(ctx, slug) {
  for (const spelling of ['ARCHIVE', 'archive']) {
    const dir = path.join(ctx.aiRoot, spelling, 'blueprints', slug);
    try {
      const st = await fs.lstat(dir);
      if (st.isDirectory() && insideDir(await fs.realpath(dir), ctx.aiReal)) return true;
    } catch { /* absent here */ }
  }
  return false;
}

// Follow a queue: chain to the package that now carries the obligation.
// → { carrier: item|null (null = consumed into archive/blueprints), diag? }
async function resolveQueueChain(ctx, byslug, start) {
  const trail = [start.slug];
  let cur = start;
  for (let hop = 0; hop < QUEUE_CHAIN_MAX; hop += 1) {
    const target = cur.refs[0].slug;
    if (trail.includes(target)) return { diag: `supersession cycle: ${[...trail, target].join(' → ')}` };
    trail.push(target);
    const next = byslug.get(target);
    if (!next) {
      return (await consumedBlueprintExists(ctx, target))
        ? { carrier: null }
        : { diag: `replacement queue:${target} not found in queued/ or archive/blueprints/` };
    }
    if (next.state === 'invalid' && next.refs.length === 0) return { diag: `replacement queue:${target} has invalid queue metadata` };
    if (next.refs[0]?.kind !== 'queue') {
      return next.state === 'invalid' ? { diag: `replacement queue:${target} has invalid queue metadata` } : { carrier: next };
    }
    cur = next;
  }
  return { diag: `supersession chain longer than ${QUEUE_CHAIN_MAX} hops` };
}

/**
 * Read-only inventory of docs/AI_HANDOFF/queued/. `scope` = Set from parseScopeQueue (null =
 * legacy, all in scope). Never throws; unreadable queue root → ok:false.
 * @returns {Promise<{ ok: boolean, allKnownHandoffs: object[], eligiblePendingHandoffs: string[],
 *   excludedWithReasons: {slug:string,state:string,reason:string}[],
 *   invalidOrBlockedHandoffs: {slug:string,diagnostics:string[]}[], warnings: string[], diagnostics: string[] }>}
 */
export async function classifyQueuedBlueprints(runRoot, { scope = null } = {}) {
  const aiRoot = path.join(runRoot, 'docs', 'AI_HANDOFF');
  const queuedDir = path.join(aiRoot, 'queued');
  const result = { ok: true, allKnownHandoffs: [], eligiblePendingHandoffs: [], excludedWithReasons: [], invalidOrBlockedHandoffs: [], warnings: [], diagnostics: [] };
  try {
    const legacy = await fs.lstat(path.join(aiRoot, 'queue'));
    if (legacy.isDirectory()) {
      result.diagnostics.push('docs/AI_HANDOFF/queue/ exists: only queued/ is the canonical queue root; queue/ packages are not counted and are never migrated automatically');
    }
  } catch { /* no legacy root */ }
  let entries;
  try {
    entries = await fs.readdir(queuedDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return result;
    result.ok = false;
    result.diagnostics.push('docs/AI_HANDOFF/queued/ unreadable');
    return result;
  }
  let aiReal = aiRoot;
  try { aiReal = await fs.realpath(aiRoot); } catch { /* keep lexical root */ }
  let listingPromise = null;
  const archiveCache = new Map();
  const ctx = {
    aiRoot, aiReal, queuedDir,
    archiveListing: () => (listingPromise ??= listArchiveCycles(aiRoot)),
    archive: (num) => {
      if (!archiveCache.has(num)) archiveCache.set(num, loadArchiveEvidence(ctx, num));
      return archiveCache.get(num);
    },
  };
  const packages = entries.filter((e) => e.isDirectory() || e.isSymbolicLink()).sort((a, b) => (a.name < b.name ? -1 : 1));
  const items = [];
  for (let i = 0; i < packages.length; i += QUEUE_SCAN_BATCH) {
    items.push(...await Promise.all(packages.slice(i, i + QUEUE_SCAN_BATCH).map((e) => classifyQueuedPackage(ctx, e))));
  }
  const byslug = new Map(items.map((it) => [it.slug, it]));
  for (const item of items) {
    if (item.refs[0]?.kind !== 'queue' || item.state === 'invalid') continue;
    const { carrier, diag } = await resolveQueueChain(ctx, byslug, item);
    if (diag) {
      item.state = 'invalid';
      item.diagnostics.push(diag);
    } else if (carrier && carrier.state === 'deliberate-future') {
      // Mandatory work must not be retired into a backlog that never blocks a run.
      item.state = 'invalid';
      item.diagnostics.push(`replacement queue:${carrier.slug} is deliberate-future backlog; it cannot carry a mandatory obligation (cite archive evidence or a pending replacement)`);
    } else if (carrier && carrier.state === 'pending' && scope && scope.has(item.slug) && !scope.has(carrier.slug)) {
      item.state = 'invalid';
      item.diagnostics.push(`obligation moved to queue:${carrier.slug}, which is outside the frozen ScopeQueue (add it to ScopeQueue or cite archive evidence)`);
    } else {
      item.reasons.push(`${item.state}: obligation carried by ${carrier ? `queue:${carrier.slug} (${carrier.state})` : `consumed blueprint ${item.refs[0].slug}`}`);
    }
  }
  for (const item of items) {
    const inScope = !scope || scope.has(item.slug);
    item.inScope = inScope;
    const { refs, ...pub } = item;
    pub.supersededByRefs = refs.map((r) => r.label);
    result.allKnownHandoffs.push(pub);
    if (!inScope) {
      result.excludedWithReasons.push({ slug: item.slug, state: item.state, reason: 'outside the frozen ScopeQueue' });
      continue;
    }
    if (item.state === 'pending') result.eligiblePendingHandoffs.push(item.slug);
    else if (item.state === 'invalid') result.invalidOrBlockedHandoffs.push({ slug: item.slug, diagnostics: item.diagnostics });
    else {
      result.excludedWithReasons.push({ slug: item.slug, state: item.state, reason: item.reasons.join('; ') });
      if (scope && (item.state === 'stale' || item.state === 'superseded')) {
        result.warnings.push(`ScopeQueue selects ${item.slug}, but it is ${item.state} (${item.supersededBy}); it will not be consumed`);
      }
    }
  }
  return result;
}

/** One-line summary of what keeps a run-all backlog open (for block reasons). */
export function describeQueuedBacklog(result, limit = 5) {
  const parts = [];
  const eligible = result.eligiblePendingHandoffs;
  if (eligible.length > 0) parts.push(`${eligible.length} queued blueprint(s) remain: ${eligible.slice(0, limit).join(', ')}.`);
  const invalid = result.invalidOrBlockedHandoffs;
  if (invalid.length > 0) {
    parts.push(`${invalid.length} queued blueprint(s) have invalid stale/superseded metadata and still count (fail closed): ${invalid.slice(0, limit).map((x) => `${x.slug} [${x.diagnostics.join('; ')}]`).join(', ')}.`);
  }
  const excluded = result.excludedWithReasons.filter((x) => x.state === 'stale' || x.state === 'superseded');
  if (excluded.length > 0) parts.push(`Excluded (verified ${excluded.length > 1 ? 'stale/superseded' : excluded[0].state}): ${excluded.slice(0, limit).map((x) => x.slug).join(', ')}.`);
  return parts.join(' ');
}

// ─── Exit predicate (mechanic #7 — exit-predicate-first loop) ─────────────
//
// The planner writes one `ExitPredicate:` line into RUN.md at P2 and the gate
// evaluates it mechanically when the cursor claims `Phase: done`. The grammar
// is deliberately tiny — `all(<term>[,<term>...])` or a single term, where a
// term is `index:all-done`, `git:clean`, or `file-exists:<relpath>` — so the
// whole check stays inside the hook deadline: ≤3 file reads + one
// `git status --porcelain`, no eval, no shell-out of predicate text.

/**
 * Parse the ExitPredicate expression into a term list. Returns null when the
 * expression is malformed — a malformed predicate is unsatisfiable, so a run
 * that wrote garbage cannot claim `done` through it.
 */
export function parseExitPredicate(expr) {
  const trimmed = String(expr || '').trim();
  if (!trimmed) return null;
  const inner = trimmed.match(/^all\((.*)\)$/s)?.[1] ?? trimmed;
  const terms = inner
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (terms.length === 0) return null;
  const TERM_RE = /^(index:all-done|git:clean|file-exists:[^\s,]+|agents:none-running|verify:pass)$/;
  return terms.every((t) => TERM_RE.test(t)) ? terms : null;
}

/**
 * `index:all-done` — every TASK-xxx row in docs/AI_HANDOFF/INDEX.md is in a
 * terminal-success status (`done` or `cancelled_superseded`). An unreadable or
 * taskless INDEX cannot prove all-done, so the term fails.
 *
 * Frozen RUN scope: rows are filtered through the SAME TaskScope selector the
 * blocked predicate uses (runText supplies the mappings; the live INDEX resolves
 * against the run's current `Cycle:`). A row explicitly mapped outside the frozen
 * ScopeQueue/ScopePlans is excluded; unknown/ambiguous mappings are retained AND
 * their reconciliation diagnostics fail the term — completion is never declared
 * over an unresolved mapping.
 */
async function evalIndexAllDone(projectRoot, { goalScope = '', scopeQueue = '', cycleField = '', runText = '' } = {}) {
  let text;
  try {
    text = await fs.readFile(path.join(projectRoot, 'docs', 'AI_HANDOFF', 'INDEX.md'), 'utf8');
  } catch {
    return { pass: false, detail: 'INDEX.md unreadable' };
  }
  const rows = indexTaskRows(text);
  if (rows.length === 0) return evalFinalizedCycles(projectRoot, goalScope, scopeQueue, cycleField, runText);
  const selectable = rows.map((raw) => ({ id: (indexTaskCells(raw)[0] || ''), raw }));
  const { rows: scoped, reconciliation } = selectTaskScope(runText, selectable, { cycle: parseRunCycle(cycleField) });
  if (reconciliation.length > 0) {
    return { pass: false, detail: `frozen TaskScope reconciliation unresolved: ${reconciliation.slice(0, 3).join(' | ')}` };
  }
  const failing = [];
  const liveIds = new Set(scoped.map((r) => goalTaskId(r.id)));
  const liveCls = buildSupersessionGraph(scoped.filter((r) => indexTaskRowIsWellFormed(r.raw)).map((r) => {
    const c = indexTaskCells(r.raw);
    return { id: c[0], cls: classifyTaskStatus((c[4] || '').toLowerCase(), c[0], liveIds), successors: declaredSuccessors(c[7]) };
  }));
  for (const scopedRow of scoped) {
    const row = scopedRow.raw;
    if (!indexTaskRowIsWellFormed(row)) {
      const shape = row.startsWith('|') ? 'malformed task row' : 'unsupported task row (missing outer leading pipe)';
      failing.push(`${shape} (expected ${INDEX_TASK_COLUMNS} columns): ${row.slice(0, 60)}`);
      continue;
    }
    const cells = indexTaskCells(row);
    const status = (cells[4] || '').toLowerCase();
    const cls = classifyTaskStatus(status, cells[0], liveIds);
    const terminal = cls === 'delivered' || (cls === 'cancelled-grounded' && groundedCancellationResolved(cells[0], liveCls));
    if (!terminal) {
      failing.push(`${cells[0]}=${cells[4] || '?'}${cls === 'review-obligation' ? ' (review/integration owed; not delivered)' : cls === 'unresolved' ? ' (bare cancelled does not prove the requirement was met)' : ''}`);
    }
  }
  return failing.length === 0
    ? { pass: true, detail: `${scoped.length} in-scope task row(s) done` }
    : { pass: false, detail: `not done: ${failing.join(', ')}` };
}

/** Task id → lower-cased status from the rows of an INDEX.md (or archive INDEX snapshot). */
// Returns Map<id, status>, or null when any TASK row is not the 8-column writer shape: a
// malformed snapshot proves nothing and must fail closed rather than shift Status onto
// another column.
function parseIndexStatuses(text) {
  const map = new Map();
  const entries = [];
  for (const line of String(text).split('\n')) {
    const row = line.trim();
    if (!/^\|\s*TASK-/i.test(row)) continue;
    if (!indexTaskRowIsWellFormed(row)) return null;
    const cells = indexTaskCells(row);
    const key = String(cells[0]).toUpperCase();
    const status = String(cells[4] || '').toLowerCase();
    if (map.has(key) && map.get(key) !== status) {
      const prev = classifyTaskStatus(map.get(key), key) === 'delivered';
      map.set(key, prev ? status : map.get(key));
    } else {
      map.set(key, status);
    }
    entries.push({ id: cells[0], status, successors: declaredSuccessors(cells[7]) });
  }
  Object.defineProperty(map, 'entries', { value: entries, enumerable: false });
  return map;
}

/**
 * A finalized cycle (F3) resets INDEX.md to a header-only table and moves its task files to
 * archive/cycle-NN/. Zero index rows therefore proves nothing by itself, but it is not "no work
 * happened" either: the archived task files ARE the auditable record. All-done holds when at
 * least one archived task exists, every archived task is terminal-success, and — for a run-all
 * goal — no consumable queued blueprint remains. No archive evidence → still unprovable (fail).
 *
 * Frozen RUN scope: each archive cycle's rows resolve through the SAME TaskScope selector
 * against that ARCHIVE cycle's own keys (`runText` supplies the preserved mappings), so a
 * snapshot row mapped outside the frozen scope is excluded and an unknown/ambiguous mapping
 * fails closed — an unresolved mapping can never prove a finalized cycle.
 */
async function evalFinalizedCycles(projectRoot, goalScope, scopeQueue = '', cycleField = '', runText = '') {
  const cycles = [];
  const seen = new Set();
  const assignedCycle = parseRunCycle(cycleField);
  if (assignedCycle && assignedCycle.startsWith('invalid:')) {
    return { pass: false, detail: `RUN Cycle field is not a cycle id: ${assignedCycle.slice(8)}` };
  }
  // Read legacy history without migrating it. Case-insensitive hosts alias both roots;
  // realpath de-duplicates those aliases while Linux retains distinct histories.
  for (const spelling of ['ARCHIVE', 'archive']) {
    const base = path.join(projectRoot, 'docs', 'AI_HANDOFF', spelling);
    try {
      const real = await fs.realpath(base);
      if (seen.has(real)) continue;
      seen.add(real);
      for (const entry of await fs.readdir(base, { withFileTypes: true })) {
        if (entry.isDirectory() && /^cycle-\d+$/.test(entry.name)) {
          // Explicit Cycle pins the run to its own archive; other histories are unrelated.
          if (assignedCycle && entry.name.toLowerCase() !== assignedCycle) continue;
          cycles.push({ name: entry.name, dir: path.join(base, entry.name) });
        }
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') return { pass: false, detail: 'archive history unreadable' };
    }
  }
  if (cycles.length === 0) {
    return assignedCycle
      ? { pass: false, detail: `assigned archive ${assignedCycle} not found` }
      : { pass: false, detail: 'INDEX.md has no task rows' };
  }
  let total = 0;
  const failing = [];
  for (const cycle of cycles) {
    let files;
    // A cycle was ENUMERATED above, so it is evidence we owe its obligations. Any readdir failure
    // here — including ENOENT (the directory vanished after listing) — cannot prove them and must
    // fail closed; silently skipping it would let an unrelated done cycle release this one.
    try { files = await fs.readdir(path.join(cycle.dir)); } catch {
      return { pass: false, detail: `archive cycle unreadable: ${cycle.name}` };
    }
    // Authoritative status = the INDEX snapshot taken at archive time (resumable-run.mjs
    // archive-cycle). A task file's own `- Status:` header is executor-written and goes stale
    // (`ready`) once INDEX.md owns the lifecycle; it is only the fallback for legacy archives
    // that carry no snapshot. A snapshot row that is NOT terminal always wins (fail closed).
    let snapshot = null;
    if (files.includes('INDEX.md')) {
      // The snapshot was listed, so it exists as evidence. Any read failure — including ENOENT
      // (vanished after listing) — or a malformed snapshot fails closed; only a snapshot that was
      // never listed (the no-INDEX.md branch below) is the legacy header fallback.
      let raw;
      try { raw = await fs.readFile(path.join(cycle.dir, 'INDEX.md'), 'utf8'); } catch {
        return { pass: false, detail: `archive INDEX snapshot unreadable: ${cycle.name}` };
      }
      snapshot = parseIndexStatuses(raw);
      if (snapshot === null) return { pass: false, detail: `archive INDEX snapshot malformed: ${cycle.name}` };
    }
    // Frozen-scope selection over THIS archive cycle: rows resolve against the archive
    // cycle's own keys, so preserved per-cycle mappings decide and a stale unqualified
    // line that another cycle qualified is ambiguous (included + reconciliation, fail).
    const taskFiles = files.filter((f) => /^TASK-[\w.-]+\.md$/i.test(f));
    const { rows: scopedFiles, reconciliation: scopeDiags } = selectTaskScope(
      runText,
      taskFiles.map((f) => ({ id: f.replace(/\.md$/i, ''), file: f })),
      { cycle: cycle.name },
    );
    if (scopeDiags.length > 0) {
      return { pass: false, detail: `archive ${cycle.name}: frozen TaskScope reconciliation unresolved: ${scopeDiags.slice(0, 3).join(' | ')}` };
    }
    for (const scopedFile of scopedFiles) {
      const file = scopedFile.file;
      total += 1;
      const id = file.replace(/\.md$/i, '').toUpperCase();
      // A snapshot that exists but has no row for this task is unproven → fail closed; only an
      // archive with NO snapshot (legacy) falls back to the task header.
      let status = snapshot ? (snapshot.get(id) || '') : '';
      if (!snapshot) {
        let body = '';
        try { body = await fs.readFile(path.join(cycle.dir, file), 'utf8'); } catch { /* unreadable → not proven */ }
        status = (body.match(/^-\s*Status:\s*`?([\w-]+)`?/im)?.[1] || '').toLowerCase();
      }
      const archIds = new Set(snapshot ? [...snapshot.keys()].map(goalTaskId) : []);
      const archCls = classifyTaskStatus(status, id, archIds);
      const archClsByKey = buildSupersessionGraph((snapshot?.entries || []).map((e) => ({ id: e.id, cls: classifyTaskStatus(e.status, e.id, archIds), successors: e.successors })));
      const archTerminal = archCls === 'delivered' || (archCls === 'cancelled-grounded' && groundedCancellationResolved(id, archClsByKey));
      if (!archTerminal) {
        failing.push(`${file.replace(/\.md$/i, '')}=${status || '?'}${snapshot ? ' (not in the archive INDEX snapshot)' : ' (no INDEX snapshot — run `node .claude/ukit/runtime/resumable-run.mjs archive-cycle <root> <NN>`)'}`);
      }
    }
  }
  if (total === 0) return { pass: false, detail: 'INDEX.md has no task rows' };
  if (failing.length > 0) return { pass: false, detail: `archived task not done: ${failing.join(', ')}` };
  if (String(goalScope).toLowerCase() === 'run-all') {
    const backlog = await classifyQueuedBlueprints(projectRoot, { scope: parseScopeQueue(scopeQueue) });
    if (!backlog.ok) return { pass: false, detail: 'queued backlog unreadable' };
    if (backlog.eligiblePendingHandoffs.length > 0 || backlog.invalidOrBlockedHandoffs.length > 0) {
      return { pass: false, detail: describeQueuedBacklog(backlog) };
    }
  }
  return { pass: true, detail: `${total} archived task(s) done, index finalized` };
}

/**
 * `git:clean` — `git status --porcelain` is empty. A non-git directory (or a
 * missing git binary) cannot prove clean, so the term fails without throwing.
 */
function evalGitClean(projectRoot) {
  try {
    if (!fsSync.existsSync(path.join(projectRoot, '.git'))) {
      return { pass: false, detail: 'not a git worktree' };
    }
    const res = spawnSync('git', ['status', '--porcelain'], {
      cwd: projectRoot,
      encoding: 'utf8',
      timeout: 2000,
    });
    if (res.error || res.status !== 0) {
      return { pass: false, detail: 'git status failed' };
    }
    return String(res.stdout).trim() === ''
      ? { pass: true, detail: 'clean' }
      : { pass: false, detail: 'dirty worktree' };
  } catch {
    return { pass: false, detail: 'git status failed' };
  }
}

/**
 * `file-exists:<relpath>` — the repo-relative path exists. Absolute paths and
 * `..` segments are rejected outright: the predicate may only look inside the
 * project root.
 */
async function evalFileExists(projectRoot, rel) {
  const segments = String(rel).split(/[\\/]/);
  if (path.isAbsolute(rel) || segments.includes('..')) {
    return { pass: false, detail: 'path escapes project root' };
  }
  try {
    await fs.stat(path.join(projectRoot, rel));
    return { pass: true, detail: 'exists' };
  } catch {
    return { pass: false, detail: 'missing' };
  }
}

// ─── Goal-level predicate terms (agents:none-running, verify:pass) ─────────
// Both read EXISTING state only — the task-claim book (resumable-run.mjs) and
// the exec-ledger receipts — and both treat unknown/unreadable state as UNMET
// with a clear detail, never as a crash and never as a pass.

let resumableRunModulePromise = null;
function loadResumableRunModule() {
  if (!resumableRunModulePromise) {
    resumableRunModulePromise = import(
      new URL('./resumable-run.mjs', import.meta.url).href
    ).catch(() => null);
  }
  return resumableRunModulePromise;
}

/**
 * `agents:none-running` — the per-task claim book holds no ACTIVE claim
 * (owner + heartbeat within its TTL). No registry at all proves none running;
 * an unreadable registry proves nothing → unmet.
 */
async function evalAgentsNoneRunning(projectRoot) {
  const mod = await loadResumableRunModule();
  if (!mod || typeof mod.countActiveTaskClaims !== 'function') {
    return { pass: false, detail: 'claims registry unavailable (runtime module missing)' };
  }
  try {
    const count = await mod.countActiveTaskClaims(projectRoot);
    if (count === null) return { pass: false, detail: 'claims registry unreadable' };
    return count === 0
      ? { pass: true, detail: 'no active claims' }
      : { pass: false, detail: `${count} active task claim(s)` };
  } catch {
    return { pass: false, detail: 'claims registry unreadable' };
  }
}

/**
 * `verify:pass` — the NEWEST verification receipt in the newest exec-ledger
 * file passed. No ledger, no verification receipt, or a failed one → unmet.
 * Details stay fixed strings (no paths, no ledger content) so the predicate
 * state is safe to echo into block reasons.
 */
async function evalVerifyPass(projectRoot) {
  const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger');
  let entries;
  try {
    entries = (await fs.readdir(dir))
      .filter((f) => f.endsWith('.json') && f !== 'gate-crash-counter.json');
  } catch {
    return { pass: false, detail: 'no exec ledger recorded' };
  }
  if (entries.length === 0) return { pass: false, detail: 'no exec ledger recorded' };
  let newest = null;
  let newestMs = -1;
  for (const name of entries) {
    try {
      const st = await fs.stat(path.join(dir, name));
      if (st.mtimeMs > newestMs) { newestMs = st.mtimeMs; newest = name; }
    } catch { /* vanished mid-scan — skip */ }
  }
  if (!newest) return { pass: false, detail: 'exec ledger unreadable' };
  let ledger;
  try {
    ledger = JSON.parse(await fs.readFile(path.join(dir, newest), 'utf8'));
  } catch {
    return { pass: false, detail: 'exec ledger unreadable' };
  }
  const receipts = Array.isArray(ledger?.receipts) ? ledger.receipts : [];
  for (let i = receipts.length - 1; i >= 0; i -= 1) {
    const r = receipts[i];
    if (!r || typeof r !== 'object' || r.kind !== 'verification') continue;
    if (r.success === true && r.verdict?.kind !== 'failed' && r.verdict?.kind !== 'unproven') {
      return { pass: true, detail: 'last verification passed' };
    }
    // A masked-pipe run (exit status unproven) is not a verified failure: same fail-closed
    // result, but the detail must say what is actually missing.
    if (r.exitStatusUnproven === true || r.verdict?.kind === 'unproven') {
      return { pass: false, detail: 'last verification unproven (exit status not proven)' };
    }
    return { pass: false, detail: 'last verification failed' };
  }
  return { pass: false, detail: 'no verification receipt recorded' };
}

/**
 * Evaluate the RUN.md `ExitPredicate:` expression. Returns
 * `{ ok, terms: [{term, pass, detail}] }`; `ok` is false when the expression is
 * malformed (unsatisfiable). Advisory like the rest of the lane — a thrown
 * error becomes a failed term, never an exception.
 */
async function evaluateExitPredicate(projectRoot, expr, { goalScope = '', scopeQueue = '', cycleField = '', runText = '' } = {}) {
  const terms = parseExitPredicate(expr);
  if (!terms) {
    return { ok: false, terms: [{ term: String(expr || '').trim() || '(empty)', pass: false, detail: 'malformed predicate' }] };
  }
  const results = [];
  for (const term of terms) {
    let r;
    try {
      if (term === 'index:all-done') r = await evalIndexAllDone(projectRoot, { goalScope, scopeQueue, cycleField, runText });
      else if (term === 'git:clean') r = evalGitClean(projectRoot);
      else if (term === 'agents:none-running') r = await evalAgentsNoneRunning(projectRoot);
      else if (term === 'verify:pass') r = await evalVerifyPass(projectRoot);
      else r = await evalFileExists(projectRoot, term.slice('file-exists:'.length));
    } catch (err) {
      r = { pass: false, detail: `evaluator error: ${err?.message || err}` };
    }
    results.push({ term, pass: r.pass, detail: r.detail });
  }
  return { ok: results.every((r) => r.pass), terms: results };
}

/** One-line per-term predicate state for block reasons and stall advisories. */
function formatPredicateState(result) {
  return result.terms.map((t) => `${t.term}=${t.pass ? 'pass' : `FAIL (${t.detail})`}`).join(', ');
}

// ─── Goal status derivation (pure, deterministic) ──────────────────────────
// The GOAL is the whole run-all objective; a CYCLE is one pass of the pipeline
// (cursor P0..F). Four mechanical states, derived — never inferred from model
// text:
//   RUNNING    — work remains (or the run is mid-cycle / evidence unproven)
//   PAUSED     — the user or a quota pause held the run (never force-continued)
//   BLOCKED    — remaining work exists but none of it is executable
//   COMPLETED  — cursor done AND every in-scope task terminal AND no active
//                agents AND dependency-consistent AND verification evidence
//                passes AND the final snapshot is consistent
// COMPLETED is only ever PROVEN from the caller-supplied inputs; absent
// evidence is unmet, so a bare `Phase: done` can never derive COMPLETED.

export const GOAL_STATUSES = Object.freeze(['RUNNING', 'PAUSED', 'BLOCKED', 'COMPLETED']);

// What a task `Status:` in INDEX says about the four separate facts:
//   delivered           `done` only.
//   cancelled-grounded  `cancelled_superseded`: a `<ID>-R<n>` successor carries the obligation. Terminal, never
//                       proof of delivery. A bare `cancelled` stays an unresolved obligation.
//   review-obligation   `pending_review`/`approved`/`approved_minor`: nothing left to implement, still owed.
//   history             `archived`: no obligation, no delivery claim.
//   needs-planning      `needs_breakdown`: work for the planner/review gate, never the executor (ordering the
//                       executor to run it deadlocks the stop); keeps the run open.
// `blocked` is pending but not dispatchable; every other status is dispatchable work.
const REVIEW_OBLIGATION_STATUSES = new Set(['pending_review', 'approved', 'approved_minor', 'approved_with_minor']);

// A grounded cancellation (`cancelled_superseded`) is resolved ONLY by a STRICTLY LATER `<ID>-R<n>` successor that is
// itself delivered, or grounded-cancelled and resolved in turn. A same-or-lower-numbered sibling, a missing or pending
// successor and a bare `cancelled` one leave the obligation open. `clsByKey`: Map<lower-cased id, classification> over
// the SAME task set; `seen` guards loops. Numbering is per root (id without its trailing `-R<n>`); suffixes compare
// numerically (BigInt), so R2 does not resolve R10.
function groundedCancellationResolved(id, graph, seen = new Set()) {
  const key = goalTaskId(id);
  if (seen.has(key)) return false;
  const rows = graph.get(key);
  if (!rows || rows.length === 0) return false;
  seen.add(key);
  try {
    return rows.every((r) => r.cls === 'delivered'
      || (r.cls === 'cancelled-grounded' && supersessionRowResolved(key, r, graph, seen)));
  } finally {
    seen.delete(key);
  }
}

function supersessionRowResolved(key, row, graph, seen) {
  const root = key.replace(/-r\d+$/, '');
  const ownSuffix = key.match(/-r(\d+)$/);
  const ownNum = ownSuffix ? BigInt(ownSuffix[1]) : 0n;
  const prefix = `${root}-r`;
  for (const other of graph.keys()) {
    if (!other.startsWith(prefix) || !/^\d+$/.test(other.slice(prefix.length))) continue;
    if (BigInt(other.slice(prefix.length)) <= ownNum) continue;
    if (groundedCancellationResolved(other, graph, seen)) return true;
  }
  const declared = Array.isArray(row.successors) ? row.successors : [];
  if (declared.length === 0) return false;
  return declared.every((s) => s !== key && graph.has(s) && groundedCancellationResolved(s, graph, seen));
}

function declaredSuccessors(fileCell) {
  const cell = String(fileCell ?? '');
  const m = cell.match(/(?:→|->)\s*(.*)$/s);
  if (!m) return [];
  const id = 'TASK-[A-Za-z0-9._-]*[A-Za-z0-9]';
  const list = m[1].trim().replace(/[.;]+$/, '');
  if (!new RegExp(`^${id}(?:\\s*,\\s*${id})*$`, 'i').test(list)) return [];
  return [...new Set(list.split(',').map(goalTaskId))];
}

function buildSupersessionGraph(entries) {
  const graph = new Map();
  for (const e of entries) {
    const key = goalTaskId(e.id);
    if (!key) continue;
    if (!graph.has(key)) graph.set(key, []);
    graph.get(key).push({ cls: e.cls, successors: e.successors || [] });
  }
  return graph;
}

/** Classify one task. `allIds` = Set of lower-cased ids in the same task set (for successor grounding). */
export function classifyTaskStatus(status, id, allIds = new Set()) {
  const st = String(status ?? '').trim().toLowerCase();
  if (st === 'done') return 'delivered';
  if (st === 'cancelled_superseded') return 'cancelled-grounded';
  if (st === 'cancelled') return 'unresolved';
  if (st === 'archived') return 'history';
  if (st === 'blocked') return 'blocked';
  if (st === 'needs_breakdown') return 'needs-planning';
  if (st === 'malformed') return 'malformed';
  if (REVIEW_OBLIGATION_STATUSES.has(st)) return 'review-obligation';
  return 'dispatchable';
}

function goalTaskId(id) {
  return String(id ?? '').trim().toLowerCase();
}

function goalVerificationVerdict(ledger) {
  // Evidence travels in the caller's own verdict/ledger fields (the completion
  // gate's ledger or a receipt verdict) — this function never re-derives it.
  if (!ledger || typeof ledger !== 'object') return { pass: false, detail: 'verification evidence absent' };
  const verdict = typeof ledger.verdict === 'string' ? ledger.verdict.trim().toLowerCase() : null;
  if (verdict === 'pass' || verdict === 'passed' || verdict === 'verified') return { pass: true, detail: 'verification verdict: pass' };
  if (verdict === 'fail' || verdict === 'failed') return { pass: false, detail: 'verification verdict: fail' };
  if (verdict === 'unproven') return { pass: false, detail: 'verification verdict: unproven (exit status not proven)' };
  if (ledger.verified === true) return { pass: true, detail: 'verification: verified' };
  if (ledger.verified === false) return { pass: false, detail: 'verification: not verified' };
  if (typeof ledger.verify === 'string' && ledger.verify.trim().toLowerCase() === 'pass') return { pass: true, detail: 'verify: pass' };
  return { pass: false, detail: 'verification evidence unmet' };
}

/**
 * Derive the goal status from structured inputs. Pure: no fs, no clock, no
 * transcript — callers hand in the cursor fields, the CURRENT task snapshot
 * (INDEX rows incl. review-created repair tasks and newly added tasks), the
 * ledger verdict fields, and the agent/cycle state.
 *
 * @param {object} [input]
 * @param {{ phase?: string, paused?: boolean } | null} [input.runCursor]
 * @param {Array<{id: string, status: string, dependsOn?: string[], successors?: string[]}> | null} [input.tasks]
 * @param {{ verdict?: string, verified?: boolean, verify?: string } | null} [input.ledger]
 * @param {boolean|number} [input.agentsRunning]
 * @param {boolean} [input.snapshotConsistent]
 * @returns {{ status: 'RUNNING'|'PAUSED'|'BLOCKED'|'COMPLETED', nextCycle: boolean, reasons: string[] }}
 */
export function deriveGoalStatus({ runCursor = null, tasks = null, ledger = null, agentsRunning = false, snapshotConsistent = true } = {}) {
  const reasons = [];
  const phase = String(runCursor?.phase ?? '').trim();
  if (runCursor?.paused === true || /^paused\b/i.test(phase)) {
    return { status: 'PAUSED', nextCycle: false, reasons: ['run cursor is paused'] };
  }

  const list = Array.isArray(tasks)
    ? tasks
      .filter((t) => t && typeof t === 'object')
      .map((t) => ({
        id: String(t.id ?? '').trim(),
        key: goalTaskId(t.id),
        status: String(t.status ?? '').trim().toLowerCase(),
        dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.map(goalTaskId) : [],
        successors: Array.isArray(t.successors) ? t.successors.map(goalTaskId).filter(Boolean) : [],
      }))
    : [];
  const allKeys = new Set(list.map((t) => t.key));
  for (const t of list) t.cls = classifyTaskStatus(t.status, t.id, allKeys);
  // A dependency is satisfied by delivery, history, or a grounded cancellation whose successor
  // was delivered; approved/cancelled-without-grounds never satisfy it.
  const clsByKey = buildSupersessionGraph(list.map((t) => ({ id: t.key, cls: t.cls, successors: t.successors })));
  const doneIds = new Set();
  for (const key of clsByKey.keys()) {
    const rowsOfKey = list.filter((t) => t.key === key);
    if (rowsOfKey.every((t) => t.cls === 'delivered' || t.cls === 'history'
      || (t.cls === 'cancelled-grounded' && groundedCancellationResolved(key, clsByKey)))) doneIds.add(key);
  }
  // Only a RESOLVED grounded cancellation leaves pending; an orphan one is an open obligation.
  const pending = list.filter((t) => !doneIds.has(t.key));
  // Dependency consistency: no task may be `done` while a dependency is not.
  const depInconsistent = list.filter((t) => t.cls === 'delivered' && t.dependsOn.some((d) => !doneIds.has(d)));
  if (depInconsistent.length > 0) {
    reasons.push(`dependency-inconsistent done task(s): ${depInconsistent.map((t) => t.id || '?').join(', ')}`);
  }
  // Executor-executable: dispatchable/review-obligation/malformed work whose deps are done.
  // needs-planning rows (needs_breakdown) are NOT executor-executable — their actor is the
  // planner/review gate — and `blocked` rows are pending but not dispatchable.
  const executable = pending.filter((t) => t.cls !== 'blocked' && t.cls !== 'needs-planning' && t.dependsOn.every((d) => doneIds.has(d)));
  const blockedTasks = pending.filter((t) => t.cls === 'blocked');
  const planningTasks = pending.filter((t) => t.cls === 'needs-planning');
  const agentsActive = agentsRunning === true || (Number.isFinite(agentsRunning) && agentsRunning > 0);

  // Blocked or planning-gated work with nothing executor-executable anywhere is
  // BLOCKED — whatever the cursor says; the goal cannot advance.
  if (pending.length > 0 && executable.length === 0 && (blockedTasks.length > 0 || planningTasks.length > 0)) {
    const deadEnd = [...reasons];
    if (blockedTasks.length > 0) {
      deadEnd.push(`no executable work; blocked task(s): ${blockedTasks.slice(0, 5).map((t) => t.id || '?').join(', ')}`);
    }
    if (planningTasks.length > 0) {
      deadEnd.push(`needs-planning task(s) await the planner/review gate, not the executor (run /ukit:handoff-create resume-gates (validator + plan review)): ${planningTasks.slice(0, 5).map((t) => t.id || '?').join(', ')}`);
    }
    return {
      status: 'BLOCKED',
      nextCycle: false,
      reasons: deadEnd,
    };
  }

  if (/^done\b/i.test(phase)) {
    // Cycle end: executable backlog → the goal simply continues in a new cycle.
    if (executable.length > 0) {
      return {
        status: 'RUNNING',
        nextCycle: true,
        reasons: [...reasons, `${executable.length} executable task(s) remain (e.g. ${executable.slice(0, 3).map((t) => t.id || '?').join(', ')})`],
      };
    }
    if (pending.length > 0) {
      // Tasks remain but none is executable and none is blocked (waiting on a
      // dependency that is itself still pending, or a dep cycle) — not BLOCKED
      // (no dead end), not COMPLETED (work remains).
      return { status: 'RUNNING', nextCycle: false, reasons: [...reasons, 'tasks remain but none is currently executable'] };
    }
    // Everything terminal: completion must be PROVEN, each gate in turn.
    if (depInconsistent.length > 0) return { status: 'RUNNING', nextCycle: false, reasons };
    const verdict = goalVerificationVerdict(ledger);
    if (!verdict.pass) return { status: 'RUNNING', nextCycle: false, reasons: [...reasons, verdict.detail] };
    if (agentsActive) return { status: 'RUNNING', nextCycle: false, reasons: [...reasons, 'agents/cycle still running'] };
    if (snapshotConsistent === false) return { status: 'RUNNING', nextCycle: false, reasons: [...reasons, 'final snapshot inconsistent'] };
    return { status: 'COMPLETED', nextCycle: false, reasons: ['all in-scope tasks terminal, verification passed, no agents running, snapshot consistent'] };
  }

  // Nonterminal cycle: the goal tracks the live run.
  reasons.push(`run phase "${phase || '(none)'}" is not terminal`);
  return { status: 'RUNNING', nextCycle: false, reasons };
}

// ─── INDEX snapshot (task ids + statuses) ──────────────────────────────────
// The CURRENT INDEX rows feed both the goal derivation and the no-progress
// breaker: the ids+statuses hash changes whenever a task moves or a new one is
// reconciled in, so the stall signature tracks goal progress, not just cursor
// wording.

// A task row is any line that starts with a TASK id, with or without the outer leading pipe.
// The outer-less form is not a supported writer shape: it is still returned here so the
// well-formedness check below rejects it clearly, instead of silently dropping the task.
function indexTaskRows(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^\|?\s*TASK-/i.test(line));
}

// Same reading as resumable-run's rowCells: an escaped pipe is text, but a cell that merely ends in a backslash
// (a Windows folder) still ends there, which the column count shows.
export function indexTaskCells(row, columns = 8) {
  const cut = (by) => row.split(by).slice(1, -1).map((c) => c.trim());
  const cells = cut(/(?<!\\)\|/);
  if (cells.length === columns) return cells;
  const plain = cut('|');
  return plain.length === columns ? plain : cells;
}

// The writer (INDEX.md header + resumable-run indexRows) emits exactly 8 positional columns.
// Any other width means a dropped or extra delimiter, so every positional read after it
// (Status especially) would be shifted onto the wrong column: such a row is malformed.
const INDEX_TASK_COLUMNS = 8;
function indexTaskRowIsWellFormed(row) {
  return indexTaskCells(row).length === INDEX_TASK_COLUMNS;
}

function indexTasks(indexText) {
  return indexTaskRows(indexText).map((row) => {
    if (!indexTaskRowIsWellFormed(row)) return { id: '', status: 'malformed' };
    const cells = indexTaskCells(row);
    const deps = (cells[3] || '').split(',').map((d) => d.trim()).filter((d) => d && d.toLowerCase() !== 'none');
    return { id: cells[0] || '', status: (cells[4] || '').toLowerCase(), deps, successors: declaredSuccessors(cells[7]) };
  });
}

// Task-file dependency authority for the blocked-run predicate. Returns normalized TASK ids,
// [] for `(none)`, or null when the file/section cannot be read (caller fails closed).
async function readTaskFileDependencies(runRoot, taskId) {
  const id = String(taskId ?? '').trim();
  if (!/^TASK-[A-Za-z0-9._-]+$/.test(id)) return null;
  try {
    const text = await fs.readFile(path.join(runRoot, 'docs', 'AI_HANDOFF', 'tasks', `${id}.md`), 'utf8');
    const m = text.match(/^##\s+Dependencies\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m);
    if (!m) return null;
    // Only list items / bare id lines declare dependencies; prose ("Unlike TASK-001 ...") does not.
    const body = m[1]
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .split(/\r?\n/)
      .filter((l) => /^\s*(?:[-*+]|\d+[.)])\s/.test(l) || /^\s*TASK-[\w.,\s-]*$/i.test(l))
      .join('\n');
    return [...new Set((body.match(/TASK-[A-Za-z0-9._-]*[A-Za-z0-9]/g) || []).map(goalTaskId))];
  } catch {
    return null;
  }
}

function indexTaskSnapshotHash(indexText) {
  const rows = indexTaskRows(indexText).map((row) => {
    const cells = indexTaskCells(row);
    return `${(cells[0] || '').toLowerCase()}=${(cells[4] || '').toLowerCase()}`;
  });
  return crypto.createHash('sha256').update(rows.join('|')).digest('hex').slice(0, 16);
}

function firstOpenIndexTaskId(indexText) {
  const allIds = new Set(indexTaskRows(indexText).map((r) => goalTaskId(indexTaskCells(r)[0])));
  const clsByKey = buildSupersessionGraph(indexTaskRows(indexText).filter((r) => indexTaskRowIsWellFormed(r)).map((r) => {
    const c = indexTaskCells(r);
    return { id: c[0], cls: classifyTaskStatus((c[4] || '').toLowerCase(), c[0], allIds), successors: declaredSuccessors(c[7]) };
  }));
  for (const row of indexTaskRows(indexText)) {
    const cells = indexTaskCells(row);
    const status = (cells[4] || '').toLowerCase();
    const cls = classifyTaskStatus(status, cells[0], allIds);
    const terminal = cls === 'delivered' || (cls === 'cancelled-grounded' && groundedCancellationResolved(cells[0], clsByKey));
    if (!terminal) return cells[0] || null;
  }
  return null;
}

async function readIndexSnapshot(runRoot) {
  try {
    return await fs.readFile(path.join(runRoot, 'docs', 'AI_HANDOFF', 'INDEX.md'), 'utf8');
  } catch {
    return '';
  }
}

// ─── Session intent (does THIS session CURRENTLY drive the run?) ──────────
// The rules live in the shared handoff-intent module, also used by the SessionStart resume hook. Only the MOST
// RECENT handoff intent counts, and only structured evidence (user-turn command tags, Skill calls, SessionStart
// resume injections): the marker strings also appear in tool output and files any session may read.
let handoffIntentModulePromise = null;
function loadHandoffIntentModule() {
  if (!handoffIntentModulePromise) {
    handoffIntentModulePromise = import(new URL('./handoff-intent.mjs', import.meta.url).href)
      .catch(() => null);
  }
  return handoffIntentModulePromise;
}

/**
 * Does the transcript show this session as the CURRENT owner of a handoff-fullstack
 * run? Returns true (yes), false (whole window scanned, latest intent is not
 * fullstack), or null (unknown: no path, unreadable, budget hit, or the shared
 * module is unavailable). Callers treat null as "cannot prove this session is not
 * the owner" and keep the legacy blocking behaviour — a real run must never be
 * released by a lost read.
 */
export async function transcriptShowsHandoffRun(transcriptPath, opts = {}) {
  const mod = await loadHandoffIntentModule();
  if (!mod || typeof mod.transcriptHandoffIntent !== 'function') return null;
  const { intent, known } = await mod.transcriptHandoffIntent(transcriptPath, opts);
  if (!known) return null;
  return intent === 'fullstack';
}

/**
 * Mutate `.ukit/storage/cache/stop-coordinator/state.json`'s `handoff` slot:
 * { signature, count }. Same signature as last time → count+1; a moved cursor
 * or task snapshot resets the streak (the signature carries the INDEX
 * ids+statuses hash, so reconciling a new task or moving a task status counts
 * as progress). Also maintains the sibling `handoffTask` slot:
 * { snapshotHash, firstOpenTaskId, failingCount } — `failingCount` accrues only
 * while the completion gate keeps blocking on the SAME first-open task and
 * snapshot, and resets to 0 on any progress or a non-failing stop. Returns
 * `{ count, failingCount }` (both null only when the state file is unwritable).
 *
 * RC-4: a lock-busy acquisition used to return null, and the release branch
 * required `streak !== null` — so a leaked state lock froze the
 * stopGateMaxStalledBlocks breaker forever and the handoff-cursor lane became an
 * unbounded bounce loop. The breaker must ALWAYS advance: on lock-busy (or any
 * lock error) the same read-modify-write runs best-effort unlocked. A lost tick
 * under a racing writer only delays the cap by one stop; a frozen breaker loops
 * forever. Only a genuinely unwritable state file still returns null.
 */
async function bumpHandoffStallCount({ projectRoot, signature, lockBudgetMs, snapshotHash = '', firstOpenTaskId = null, failing = false, cycle = null }) {
  const statePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'stop-coordinator', 'state.json');
  const bump = async () => {
    let current = {};
    try {
      current = JSON.parse(await fs.readFile(statePath, 'utf8')) || {};
    } catch {}
    const prev = current.handoff || {};
    const count = prev.signature === signature ? (Number(prev.count) || 0) + 1 : 1;
    const prevTask = current.handoffTask || {};
    // A reused task id under a NEW cycle is a different task: the failing streak restarts.
    const sameFailingTask = prevTask.snapshotHash === snapshotHash
      && (prevTask.firstOpenTaskId || null) === (firstOpenTaskId || null)
      && (prevTask.cycle || null) === (cycle || null);
    const failingCount = failing
      ? (sameFailingTask ? (Number(prevTask.failingCount) || 0) + 1 : 1)
      : 0;
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await fs.writeFile(
      statePath,
      `${JSON.stringify({ ...current, handoff: { signature, count }, handoffTask: { snapshotHash, firstOpenTaskId, cycle: cycle || null, failingCount } }, null, 1)}\n`,
      'utf8',
    );
    return { count, failingCount };
  };
  try {
    const outcome = await withAsyncLock(statePath, { deadlineMs: lockBudgetMs }, bump);
    if (outcome.ok) return outcome.value;
  } catch {
    // fall through to the best-effort tick below
  }
  try {
    // Lock-busy: count the stop as a stall tick anyway so the liveness breaker
    // keeps advancing behind a wedged or leaked lock.
    return await bump();
  } catch {
    return { count: null, failingCount: null };
  }
}

/**
 * The handoff-cursor policy lane.
 *
 * BLOCKS the stop while `docs/AI_HANDOFF/RUN.md` reports an in-flight phase —
 * the run's own `Next:` line is the continuation instruction, so a recap or a
 * premature "done" reply gets bounced straight back into the pipeline. Releases
 * when the cursor says `done` (or `blocked` — a genuinely stuck run is a
 * legitimate final report), when RUN.md is absent/unreadable, or when the same
 * un-advancing cursor AND task snapshot have already bounced `maxStalledBlocks`
 * stops in a row (liveness breaker — the gate must never be an unstoppable
 * loop).
 *
 * Exit predicate (mechanic #7): when RUN.md carries an `ExitPredicate:` line,
 * `Phase: done` is only accepted if the predicate evaluates true — a `done`
 * claim with failing terms is bounced back with the per-term state. A `done`
 * claim WITHOUT a predicate evaluates the default `all(index:all-done)` (the
 * goal-completion floor: a run-all goal cannot claim done over an unfinished
 * backlog); a project with NO INDEX.md at all keeps the legacy phase-only
 * release because there is nothing in scope to prove. `Phase: blocked` stays
 * terminal either way. The predicate is never relaxed: the stalled-cursor
 * advisory reports its state so a plateau is visible, not silent.
 *
 * Same failing task (task #5): when the completion gate keeps blocking on the
 * same first-open task across consecutive stops, the lane releases after
 * `maxAttemptsPerFailure` failures — retrying the same edit is a loop, not
 * progress.
 *
 * Advisory lane: EVERY failure path returns { kind: 'none' }, never throws.
 */
export async function evaluateHandoffCursor({ projectRoot, runRoot = projectRoot, now = Date.now(), lockBudgetMs = LOCK_BUDGET_MS, transcriptPath = null, stopHookActive = false, completionKind = null, ownership = null } = {}) {
  // `runRoot` is the checkout whose RUN.md cursor this session may be held to: the
  // git-verified linked worktree when the session runs in one, else `projectRoot`.
  // Policy (gate config) stays with `projectRoot`; the cursor, its exit predicate
  // and its stall state are per-checkout.
  const gate = await loadHandoffGateConfig(projectRoot);
  if (!gate.enabled) return { kind: 'none' };
  let text;
  try {
    text = await fs.readFile(path.join(runRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { kind: 'none' };
    return { kind: 'advisory', blockedOutcome: true, systemMessage: '[ukit-stop-coordinator] handoff cursor unreadable; ownership UNKNOWN. Report BLOCKED.' };
  }
  // This evaluator can mutate stall state and pause the cursor. Historical
  // transcript commands do not authorize those mutations.
  if (ownership?.status !== 'OWNED') {
    return ownership?.status === 'NOT_OWNED'
      ? { kind: 'none' }
      : { kind: 'advisory', blockedOutcome: true, systemMessage: '[ukit-stop-coordinator] handoff ownership UNKNOWN; cursor was not changed. Report BLOCKED and reconcile provenance.' };
  }
  const { command, goal, phase, cursor, next, exitPredicate, goalScope, scopeQueue, cycle: cycleField } = parseRunCursor(text);
  // Shared terminal predicate — tests/handoff/cycle21 greps this exact shape across
  // all four RUN.md consumers; keep `^(done|blocked)` as one expression.
  const terminal = String(phase).match(/^(done|blocked)\b/i)?.[1]?.toLowerCase() || '';
  if (!phase) {
    return { kind: 'none' };
  }
  // Default exit predicate (goal completion): a `done` cursor with no explicit
  // ExitPredicate is no longer released on phase alone when the project HAS a
  // task index — the default `all(index:all-done)` applies so a run-all goal
  // cannot claim done over an unfinished backlog. No INDEX.md at all → the
  // legacy phase-only release (nothing in scope to prove).
  // Session scope: a run owned by another session must not hijack an unrelated session. Decided
  // before pause and before every `done` branch, so a non-owner session never receives the pause
  // advisory. Only a positive "not fullstack" releases; unknown (null) keeps the block.
  const transcriptOwner = ownership?.status === 'OWNED' ? true
    : gate.scope === 'session' ? await transcriptShowsHandoffRun(transcriptPath) : true;
  if (gate.scope === 'session' && transcriptOwner === false) {
    return { kind: 'none' };
  }

  // PAUSED run: never force continuation. Pause outranks every `done` branch below — the
  // default-predicate early returns (empty/header-only INDEX → `none`) included — so a user-paused
  // run is never reported as completed. Advisory, never `none`: no completion is minted here.
  const pausedIntent = await loadHandoffIntentModule();
  if (pausedIntent?.runCursorPaused?.(text) === true) {
    return {
      kind: 'advisory',
      waitForApproval: true,
      systemMessage: '[ukit-stop-coordinator] handoff run is PAUSED: stop allowed, nothing is resumed or forced. '
        + 'Only an explicit user instruction (/ukit:handoff-fullstack or "continue") lifts the pause.',
    };
  }

  // `Phase: blocked` is a true external-blocker release only when NO pending row is executable:
  // every pending row is blocked or waits on a dependency that is not done. An independent READY
  // row (deps all done) keeps the run open. Malformed rows fail closed (treated as executable).
  // Runs AFTER the pause check, so a paused run is never bounced here. Empty INDEX → legacy release.
  if (terminal === 'blocked') {
    const blockedIndex = await readIndexSnapshot(runRoot);
    const allRows = indexTasks(blockedIndex);
    // Same frozen-scope selector as the completion predicate: a row explicitly mapped outside
    // the frozen ScopeQueue/ScopePlans does not keep a blocked run open, and rows whose mapping
    // is unknown/ambiguous are RETAINED (reconcile, never guess). The live INDEX resolves
    // against the run's current `Cycle:`; repair/replan tasks inherit their original scope.
    const { rows, reconciliation } = selectTaskScope(text, allRows, { cycle: parseRunCycle(cycleField) });
    // Blocked gate asks "is any pending row still EXECUTOR-workable?" — NOT "is it delivered?".
    // Dispatchable, review-obligation (pending_review/approved*: review/flip/integration still
    // owed), unresolved (bare cancelled / superseded without successor) and malformed rows all
    // keep the run open when their dependencies are satisfied. needs-planning rows
    // (needs_breakdown) do NOT: their actor is the planner/review gate, and ordering the executor
    // to run them deadlocks the stop (FS-04).
    const allKeys = new Set(rows.map((t) => goalTaskId(t.id)));
    for (const t of rows) t.cls = t.status === 'malformed' ? 'malformed' : classifyTaskStatus(t.status, t.id, allKeys);
    const clsOf = buildSupersessionGraph(rows.filter((t) => t.id).map((t) => ({ id: t.id, cls: t.cls, successors: t.successors })));
    const depSatisfied = (d) => {
      const dRows = clsOf.get(d);
      if (!dRows) return false;
      return dRows.every((r) => r.cls === 'delivered' || r.cls === 'history'
        || (r.cls === 'cancelled-grounded' && groundedCancellationResolved(d, clsOf)));
    };
    const pending = rows.filter((t) => t.cls !== 'delivered' && t.cls !== 'history'
      && !(t.cls === 'cancelled-grounded' && groundedCancellationResolved(t.id, clsOf)));
    const planning = pending.filter((t) => t.cls === 'needs-planning');
    const ownerObligations = pending.filter((t) => t.cls === 'cancelled-grounded');
    const describeObligation = (t) => {
      const succ = (t.successors || []).map((sId) => {
        const sRows = clsOf.get(goalTaskId(sId));
        return `${String(sId).toUpperCase()}=${sRows ? sRows.map((r) => r.cls).join('/') : 'missing'}`;
      });
      return `${t.id}=${t.status}${succ.length > 0 ? ` (awaiting successor(s): ${succ.join(', ')})` : ' (no resolved successor)'}`;
    };
    // INDEX has no dependency column: the authority is the task file's `## Dependencies`
    // section. Unreadable file, unknown dependency id => fail closed (row counts as executable).
    const executable = [];
    for (const t of pending) {
      if (t.cls === 'malformed') { executable.push(t); continue; }
      if (t.cls === 'blocked' || t.cls === 'needs-planning' || t.cls === 'cancelled-grounded') continue;
      const deps = await readTaskFileDependencies(runRoot, t.id);
      if (deps === null) { executable.push(t); continue; }
      if (deps.every(depSatisfied)) executable.push(t);
      else if (deps.some((d) => !allKeys.has(d))) executable.push(t);
      else if (deps.some((d) => (clsOf.get(d) || []).some((r) => r.cls === 'unresolved'))) executable.push(t);
    }
    if (rows.length === 0) return { kind: 'none' };
    if (executable.length === 0) {
      if (planning.length === 0 && ownerObligations.length === 0) return { kind: 'none' };
      if (ownerObligations.length > 0) {
        const pauseSup = await markRunCursorPaused(runRoot);
        const planningTail = planning.length > 0
          ? [`Planner-gated row(s) also remain: ${planning.slice(0, 5).map((t) => (t.id ? `${t.id}=${t.status}` : '(malformed INDEX row)')).join(', ')} (run /ukit:handoff-create resume-gates).`]
          : [];
        return {
          kind: 'advisory',
          waitForApproval: true,
          systemMessage: [
            `[ukit-stop-coordinator] handoff run released UNFINISHED: Phase: blocked and no executable row remains, but ${ownerObligations.length} superseded row(s) are unresolved: ${ownerObligations.slice(0, 5).map(describeObligation).join('; ')}.`,
            'Cancelled work cannot be executed: these are OWNER/PLANNER obligations. The run ends this stop UNFINISHED, never as completed.',
            ...planningTail,
            pauseSup?.ok
              ? 'RUN.md is marked `Paused: yes` (Phase untouched): the open obligation is persisted and no resume is auto-injected.'
              : 'WARNING: RUN.md could not be marked `Paused: yes` (write failed) — the unfinished obligation is NOT durably marked.',
            'RESOLVE: the owner/planner must complete or re-plan each declared successor (or add the `<ID>-R<n>` recovery row / correct the INDEX File cell `→ TASK-x`), then resume explicitly with /ukit:handoff-fullstack (or clear with /ukit:handoff-clear). Nothing resumes automatically.',
          ].join('\n'),
        };
      }
      // FS-04(d)/FS-05: the ONLY remaining rows are planner-gated. Defined terminal
      // outcome — release WITHOUT a completion claim and persist the durable
      // unfinished marker through the existing `Paused: yes` writer (Phase untouched,
      // never `done`), so a later resume sees the obligation instead of silently
      // inheriting a "completed" session.
      const pause = await markRunCursorPaused(runRoot);
      const namedPlanning = planning.slice(0, 5).map((t) => (t.id ? `${t.id}=${t.status}` : '(malformed INDEX row)')).join(', ');
      return {
        kind: 'advisory',
        waitForApproval: true,
        systemMessage: [
          `[ukit-stop-coordinator] handoff run released: Phase: blocked and every remaining in-scope task is needs_breakdown (${namedPlanning}).`,
          'These rows are planner/review-gated, not executor-executable — the run ends this stop UNFINISHED, never as completed.',
          pause?.ok
            ? 'RUN.md is marked `Paused: yes` (Phase untouched): the open obligation is persisted and no resume is auto-injected.'
            : 'WARNING: RUN.md could not be marked `Paused: yes` (write failed) — the unfinished obligation is NOT durably marked.',
          'CONTINUE LATER: run /ukit:handoff-create resume-gates (validator + plan review) for these tasks, then resume explicitly with /ukit:handoff-fullstack (or clear with /ukit:handoff-clear).',
        ].join('\n'),
      };
    }
    const named = executable.slice(0, 5).map((t) => (t.id ? `${t.id}=${t.status}` : '(malformed INDEX row)')).join(', ');
    // Unresolved scope reconciliation is surfaced bounded — it must be resolved against
    // RUN.md before terminal phases, never guessed away.
    const reconcileNote = reconciliation.length > 0
      ? [
        '',
        `Frozen TaskScope needs reconciliation (${reconciliation.slice(0, 3).join(' | ')}).`,
        'Resolve the mapping lines in docs/AI_HANDOFF/RUN.md before terminal phases.',
      ]
      : [];
    // FS-04: planning-gated rows ride along so the executor is never ordered to run
    // work only the planner gate can act on.
    const planningNote = planning.length > 0
      ? [
        '',
        `needs_breakdown row(s) (${planning.slice(0, 5).map((t) => (t.id ? `${t.id}=${t.status}` : '(malformed INDEX row)')).join(', ')}) are NOT executor-executable.`,
        'Run /ukit:handoff-create resume-gates (validator + plan review) for these tasks.',
      ]
      : [];
    const obligationNote = ownerObligations.length > 0
      ? [
        '',
        `Unresolved superseded row(s) are owner/planner obligations, NOT executable: ${ownerObligations.slice(0, 5).map(describeObligation).join('; ')}.`,
      ]
      : [];
    return {
      kind: 'block',
      reason: [
        `UKit handoff run: Phase: blocked, but independent in-scope work is still executable (${named}).`,
        'A blocker on one task does not end the run.',
        ...planningNote,
        ...obligationNote,
        ...reconcileNote,
        '',
        'CONTINUE IMMEDIATELY: execute the executable row(s) above, then rewrite the run cursor.',
        'Set `Phase: blocked` only when no executable row remains.',
      ].join('\n'),
    };
  }

  let effectivePredicate = exitPredicate;
  let predicateIsDefault = false;
  let openNextCycle = null;
  if (terminal === 'done' && !effectivePredicate) {
    const doneIndex = await readIndexSnapshot(runRoot);
    // Only a MISSING index is a legacy release; an index that exists but cannot be read
    // (EACCES/EISDIR) proves nothing, so it falls through to the default predicate, which fails closed.
    const indexExists = await fs.stat(path.join(runRoot, 'docs', 'AI_HANDOFF', 'INDEX.md')).then(() => true, () => false);
    if (!doneIndex.trim() && !indexExists) return { kind: 'none' }; // legacy release: no index, nothing in scope
    // A finalized cycle resets INDEX.md to a header-only table before `Phase: done`:
    // zero task rows = nothing in scope, so release rather than fail all-done.
    if (doneIndex.trim() && indexTaskRows(doneIndex).length === 0) {
      // Header-only INDEX = this CYCLE is finalized, not necessarily the GOAL: a run-all goal
      // continues while consumable queued blueprints remain (or the backlog is unreadable).
      if (goalScope !== 'run-all') return { kind: 'none' };
      const backlog = await classifyQueuedBlueprints(runRoot, { scope: parseScopeQueue(scopeQueue) });
      if (backlog.ok && backlog.eligiblePendingHandoffs.length === 0 && backlog.invalidOrBlockedHandoffs.length === 0) {
        // Explicitly selected stale/superseded slugs are surfaced, never silently dropped.
        return backlog.warnings.length > 0
          ? { kind: 'advisory', systemMessage: `[ukit-stop-coordinator] ${backlog.warnings.slice(0, 5).join(' | ')}` }
          : { kind: 'none' };
      }
      openNextCycle = { backlog };
    } else {
      effectivePredicate = 'all(index:all-done)';
      predicateIsDefault = true;
    }
  }

  // Session scope: a run owned by another session (or abandoned) must not
  // hijack an unrelated session, and a session whose CURRENT intent is planning
  // must not be bounced into a stale run. Only a positive "scanned the whole
  // transcript, latest intent is not fullstack" releases; unknown (null) keeps
  // the block, so a real run is never released by a lost read.
  if (terminal === 'done' && openNextCycle) {
    const { backlog } = openNextCycle;
    const invalidOnly = backlog.ok && backlog.eligiblePendingHandoffs.length === 0;
    return {
      kind: 'block',
      reason: [
        'UKit run-all goal: this cycle is finalized but the GOAL is not complete — ',
        !backlog.ok
          ? 'the queued backlog (docs/AI_HANDOFF/queued/) could not be read, so remaining work is unknown, not zero.'
          : describeQueuedBacklog(backlog),
        '',
        ...(invalidOnly
          ? ['RECONCILE: each listed blueprint claims stale/superseded but its provenance is unproven.',
            'Either fix its HANDOFF.md (`QueueSupersededBy: archive:cycle-NN` covering EVERY package task,',
            'or `queue:<slug>` naming the replacement), or fold it in as real work. Never archive or',
            'delete it to silence this; set `Phase: blocked` if the owner must decide.']
          : ['CONTINUE IMMEDIATELY: open the next cycle — fold the next queued blueprint into',
            'INDEX.md / tasks/ (P2), set `Phase:` to a live phase, and execute it. Archive each',
            'consumed blueprint to archive/blueprints/. Set `Phase: blocked` only for a real external blocker.']),
        ...backlog.diagnostics.map((d) => `Note: ${d}`),
      ].join('\n').replace('— \n', '— '),
    };
  }

  if (terminal === 'done') {
    let predicate;
    try {
      predicate = await evaluateExitPredicate(runRoot, effectivePredicate, { goalScope, scopeQueue, cycleField, runText: text });
    } catch {
      return { kind: 'none' }; // advisory lane: evaluator failure never wedges a stop
    }
    if (predicate.ok) return { kind: 'none' };
    // Goal derivation over the CURRENT index snapshot — informs the bounce with
    // the mechanical goal state (release stays predicate-owned: verification
    // evidence belongs to the completion-gate lane, not the cursor lane).
    let goalLine = '';
    try {
      const doneIndex = await readIndexSnapshot(runRoot);
      const claimState = await evalAgentsNoneRunning(runRoot);
      const goal = deriveGoalStatus({
        runCursor: { phase },
        tasks: indexTasks(doneIndex),
        ledger: null,
        // Unreadable registry proves nothing → treated as running (fail closed).
        agentsRunning: !claimState.pass,
      });
      goalLine = `  Goal status:    ${goal.status}${goal.nextCycle ? ' (next cycle — executable work remains)' : ''}`;
    } catch { /* enrichment only — never changes the decision */ }
    const lines = [
      'UKit handoff run claims `Phase: done` but its ExitPredicate is not satisfied — this',
      'stop is refused. "Done" means the predicate the planner wrote at P2 evaluates true;',
      'a plateau is not a stop and the predicate is never relaxed.',
      '',
      `  Goal:           ${goal || '(not recorded)'}`,
      `  ExitPredicate:  ${effectivePredicate}${predicateIsDefault ? '  (default — no ExitPredicate line recorded)' : ''}`,
      `  Predicate state: ${formatPredicateState(predicate)}`,
      ...(goalLine ? [goalLine] : []),
      '',
      'CONTINUE IMMEDIATELY: read docs/AI_HANDOFF/RUN.md and docs/AI_HANDOFF/INDEX.md, finish',
      'the work the failing terms name (or record the real external blocker and set',
      '`Phase: blocked`), then rewrite the run cursor.',
    ];
    return { kind: 'block', reason: lines.join('\n') };
  }

  // Nonterminal planning cursor (TASK-C97-006, FR-M2-003): a RUN.md whose Command
  // is EXACTLY `handoff-create` is the planner's own cursor — it does not demand
  // fullstack implementation even when the session's intent is unknown (no
  // transcript path, unreadable, known-null). Stop releases UNLESS the latest
  // structured intent positively reacquired the run (`fullstack`: an explicit
  // handoff-implement or handoff-fullstack turn). This is the ONLY command
  // exception: actual handoff-fullstack/implement/review and a missing/unknown
  // Command keep the legacy posture, including the unknown fail-closed block. The
  // terminal `done` branch above is untouched.
  if (String(command).trim().toLowerCase() === 'handoff-create' && transcriptOwner !== true) {
    return { kind: 'none' };
  }

  // No-progress breaker inputs: the stall signature now carries the INDEX
  // ids+statuses hash, so an unchanged task snapshot accrues toward the cap even
  // when the cursor wording keeps moving — and reconciling a new task or moving
  // a task status resets it (real goal progress).
  const indexText = await readIndexSnapshot(runRoot);
  const snapshotHash = indexTaskSnapshotHash(indexText);
  const firstOpenTask = firstOpenIndexTaskId(indexText);
  // The run's cycle is part of the identity: a streak accrued under cycle-01 must not carry into
  // cycle-02 when task ids restart (same TASK-001, same cursor wording would otherwise match).
  const signature = `${cycleField || ''}|${phase}|${cursor}|${next}|${snapshotHash}`;
  const streak = await bumpHandoffStallCount({
    projectRoot: runRoot,
    signature,
    lockBudgetMs,
    snapshotHash,
    firstOpenTaskId: firstOpenTask,
    cycle: cycleField,
    failing: completionKind === 'block',
  });
  // Reentrancy valve (stop_hook_active): Claude Code sets it when this Stop fires
  // inside the continuation turn WE forced. The same cursor signature seen again
  // (streak > 1) means that continuation made no cursor progress — blocking again
  // is a no-progress loop, so release once instead of waiting for the stalled cap.
  // A moved cursor resets the streak to 1 and keeps blocking (real progress).
  if (stopHookActive === true && streak !== null && streak.count > 1) {
    return {
      kind: 'advisory',
      systemMessage:
        `[ukit-stop-coordinator] handoff-cursor released this reentrant stop (stop_hook_active): ` +
        `the run cursor ("${signature}") did not advance during the forced continuation. ` +
        `RUN.md is untouched; resume with /ukit:handoff-fullstack or clear with /ukit:handoff-clear.`,
    };
  }
  if (streak !== null && streak.count > gate.maxStalledBlocks) {
    let predicateState = 'no ExitPredicate recorded';
    if (effectivePredicate) {
      try {
        predicateState = formatPredicateState(await evaluateExitPredicate(runRoot, effectivePredicate, { goalScope, scopeQueue, cycleField, runText: text }));
      } catch {
        predicateState = 'predicate evaluation failed';
      }
    }
    // FS-05: releasing a nonterminal run is a loop-liveness escape, never a
    // completion — persist the durable unfinished marker before the advisory.
    const pause = await markRunCursorPaused(runRoot);
    return {
      kind: 'advisory',
      waitForApproval: true,
      systemMessage:
        `[ukit-stop-coordinator] handoff-cursor released this stop: the run cursor ` +
        `("${signature}") has not advanced across ${streak.count - 1} consecutive blocked stops ` +
        `(cap ${gate.maxStalledBlocks}), so the gate treats the run as stalled rather than ` +
        `looping forever. ExitPredicate state: ${predicateState}. ` +
        `${unfinishedMarkerNote(pause)} ` +
        `Inspect docs/AI_HANDOFF/RUN.md and docs/AI_HANDOFF/INDEX.md; ` +
        `To resume, send a fresh explicit /ukit:handoff-fullstack in a new message (only that explicit invoke lifts the pause; ordinary prompts do not); ` +
        `or clear with /ukit:handoff-clear.`,
    };
  }
  // Same failing task (maxAttempts): a completion gate that keeps failing on the
  // same first-open task and snapshot is a retry loop, not progress — release
  // after `maxAttemptsPerFailure` consecutive failures so the session reports
  // honestly instead of being bounced into the same wall. FS-05: the release
  // persists the durable unfinished marker — it is a loop escape, not a done.
  if (streak !== null && streak.failingCount >= gate.maxAttemptsPerFailure && firstOpenTask) {
    const pause = await markRunCursorPaused(runRoot);
    return {
      kind: 'advisory',
      waitForApproval: true,
      systemMessage:
        `[ukit-stop-coordinator] handoff-cursor released this stop: task ${firstOpenTask} has now ` +
        `failed the completion gate ${streak.failingCount} consecutive times ` +
        `(maxAttemptsPerFailure ${gate.maxAttemptsPerFailure}). The task snapshot ` +
        `("${snapshotHash}") has not changed — record the concrete blocker on the task ` +
        `(or fix the failure differently) and continue; the counter resets on any ` +
        `snapshot or first-open-task change. ${unfinishedMarkerNote(pause)} ` +
        `Resume explicitly with /ukit:handoff-fullstack or clear with /ukit:handoff-clear.`,
    };
  }

  // FS-04: a run whose ENTIRE in-scope backlog is needs_breakdown is planner-gated —
  // handoff-implement only picks `ready`, so the generic "execute the `Next:` step"
  // order below would loop on work the executor refuses. Route this stop to the
  // planner/review gate instead. Malformed rows fail closed (treated as executor
  // work, generic block), and any dispatchable/review/blocked row keeps the generic
  // continuation. The stall-cap and maxAttempts releases above keep priority: a
  // wedged planning-only run still trips liveness and releases (FS-05 marker).
  if (indexText.trim()) {
    const ntScope = selectTaskScope(text, indexTasks(indexText), { cycle: parseRunCycle(cycleField) });
    const ntRows = ntScope.rows || [];
    const isPlanningRow = (t) => t.status !== 'malformed' && classifyTaskStatus(t.status, t.id) === 'needs-planning';
    const planningRows = ntRows.filter(isPlanningRow);
    const executorRows = ntRows.filter((t) => !isPlanningRow(t));
    if (ntRows.length > 0 && executorRows.length === 0 && planningRows.length > 0) {
      const namedPlanning = planningRows.slice(0, 5).map((t) => (t.id ? `${t.id}=${t.status}` : '(malformed INDEX row)')).join(', ');
      return {
        kind: 'block',
        reason: [
          `UKit handoff run: every in-scope task is needs_breakdown (${namedPlanning}) — nothing here is executor-executable.`,
          'handoff-implement only picks `ready` rows: these tasks are awaiting the planner/review gate, so continuing the current `Next:` step cannot start them.',
          '',
          'CONTINUE IMMEDIATELY: run /ukit:handoff-create resume-gates (validator + plan review) for these tasks, flip them to `ready`, then rewrite the run cursor and keep working.',
        ].join('\n'),
      };
    }
  }

  const lines = [
    'UKit handoff run in progress — this stop is refused. A handoff-fullstack cycle is still',
    'in flight; a recap, wave summary, or "waiting" reply is NOT completion. The only valid',
    'terminal outputs are "HANDOFF FULLSTACK COMPLETE" (all gates passed, cursor set to',
    '`Phase: done`) or "HANDOFF FULLSTACK BLOCKED" (every remaining task externally blocked,',
    'cursor set to `Phase: blocked`).',
    '',
    `  Goal:   ${goal || '(not recorded)'}`,
    `  Phase:  ${phase}`,
    `  Cursor: ${cursor || '(not recorded)'}`,
    `  Next:   ${next || '(not recorded)'}`,
    '',
    'CONTINUE IMMEDIATELY: read docs/AI_HANDOFF/RUN.md and docs/AI_HANDOFF/INDEX.md, execute',
    'the `Next:` step exactly, rewrite the run cursor, and keep working until the completion',
    'gate in .claude/commands/ukit/handoff-fullstack.md passes.',
  ];
  return { kind: 'block', reason: lines.join('\n') };
}

// ─── Explicit user interruption (pause / cancel) ──────────────────────────
// A Stop must never be forced while the USER has paused or cancelled the run:
// every lane (completion, watchdog, handoff-cursor) would otherwise bounce the
// agent's "PAUSED" reply back as "CONTINUE IMMEDIATELY". The signal is read ONLY
// from genuine user turns in the host-authored transcript — never from the agent's
// own words, tool output, sub-agent reports or hook feedback (all skipped). The
// latest pause/cancel-vs-resume turn wins; neutral turns (questions, health
// checks) keep the earlier state; an unreadable/over-budget scan is "no
// interruption" so enforcement is never relaxed by a lost read.
export const INTERRUPT_SCAN_BUDGET_MS = 800;
export const INTERRUPT_SCAN_MAX_BYTES = 8 * 1024 * 1024;
const INTERRUPT_MAX_TEXT = 240;
const WORD_END = '(?![\\p{L}\\p{N}])';
const CANCEL_RE = new RegExp(`^(?:please\\s+)?(?:cancel|abort)${WORD_END}|^(?:hủy|huỷ|huy)${WORD_END}`, 'iu');
const PAUSE_RE = new RegExp(
  `^(?:please\\s+)?(?:pause|halt|stop|hold\\s+(?:on|off))${WORD_END}`
  + `|^(?:tạm\\s+dừng|tạm\\s+ngưng|tạm\\s+ngừng|tam\\s+dung|dừng(?:\\s+lại)?|dung\\s+lai|ngừng)${WORD_END}`,
  'iu',
);
const RESUME_RE = new RegExp(
  `^(?:please\\s+)?(?:continue|resume|proceed|unpause|go\\s+on|carry\\s+on)${WORD_END}`
  + `|^(?:tiếp\\s+tục|tiep\\s+tuc)${WORD_END}`,
  'iu',
);
// "Stop using moment, then fix the parser" and "Cancel button is broken, fix it" open with a stop word but hand out work;
// "huy hiệu" is a badge. A plain stop ("dừng, để tôi xem đã", "stop, run nothing") stays one.
const NAMES_A_THING = new RegExp(`^(?:please\\s+)?(?:cancel|abort|pause|stop)\\s+(?:button|btn|icon|dialog|handler)${WORD_END}|^huy\\s+(?:hiệu|hieu|động|dong|chương|chuong)${WORD_END}`, 'iu');
const WORK_CLAUSE = new RegExp(`(?:[,;.:\\n]|(?<![\\p{L}\\p{N}])(?:then|and|instead|rồi|roi|sau\\s+đó|và)(?![\\p{L}\\p{N}]))\\s*(?:(?:then|and|please|just|now|instead|rồi|hãy)\\s+)*`
  + `(?:fix|run|add|implement|write|build|create|update|refactor|remove|replace|rename|use|switch|change|make(?!\\s+sure)|finish|sửa|chạy|thêm|viết|làm(?!\\s+ơn)|tạo|cập\\s+nhật|xoá|xóa|đổi|thay|dùng|chuyển)${WORD_END}`
  // "build is red" and "chạy sai rồi" say what went wrong; they ask for nothing
  + `(?!\\s+(?:is|was|are|were|has|keeps?|failed|fails|sai|nhầm|hỏng)${WORD_END}|\\s+(?:later|nothing|none|no\\s|sau|gì))(?![^,;.\\n]*\\s(?:later|sau)\\s*(?:[,;.\\n]|$))`, 'iu');
// A stop word that stands alone before the punctuation or line end is a stop, whatever follows ("dừng, làm vậy sai rồi").
const BARE_STOP = new RegExp(`^(?:please\\s+)?(?:cancel|abort|pause|halt|stop|hold\\s+(?:on|off)|tạm\\s+(?:dừng|ngưng|ngừng)|tam\\s+dung|dừng|dung\\s+lai|ngừng|hủy|huỷ|huy)`
  + `(?:[^\\S\\n]+(?:lại|lai|đi|di|ngay|luôn|đã|nhé|nha|bỏ|hết|tay|hẳn|(?:một\\s+)?(?:chút|lát|tí|xíu)|(?:cho|giúp)\\s+(?:tôi|mình|em|anh)|giúp|now|here|it|that|this|everything|all|please|right|immediately|working|(?:for\\s+)?(?:a|one)\\s+(?:moment|sec|second|minute|min|bit)|for\\s+now))*[^\\S\\n]*(?:\\n|[^\\p{L}\\p{N}\\s'’"“\`(]|$)`, 'iu');
// ... unless the next clause is plainly a new order: a work verb that names a file ("dừng lại, sửa sai trong file a.js"), or
// one marked as what comes instead ("stop. Then fix the parser"). A complaint, a question, a wait or a "later" is no order.
const NEXT_ORDER = new RegExp(`^[\\s,;.:]*((?:(?:then|and|please|just|now|rồi|hãy|chuyển\\s+sang)\\s+)*)(?:fix|run|add|implement|write|build|create|update|refactor|remove|replace|rename|use|switch|change|make|finish|sửa|chạy|thêm|viết|làm|tạo|cập\\s+nhật|xoá|xóa|đổi|thay|dùng)(?!\\s+(?:of|sure|ơn|vì)${WORD_END})\\s+([^\\n]+)`, 'iu');
const ORDER_MARK = /(?<!\p{L})(?:then|please|rồi|hãy)(?!\p{L})/iu;
const ORDER_TAIL = /(?<!\p{L})(?:instead|first|trước|đi|cho\s+(?:tôi|anh|mình|em))[\s.!]*$/iu;
const NAMED_FILE = /(?<![\p{L}\p{N}_])(?:[\w@.-]+\/)*[\w@-][\w@.-]*\.[a-z]\w{0,5}(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])[\w@.-]+\/[\w@.-]+/iu;
const NO_ORDER = new RegExp(`\\?|(?<!\\p{L})(?:is|was|are|were|isn['’]t|wasn['’]t|has|have|had|keeps?|takes?|took|hangs?|hung|broke|breaks|wait|later|tomorrow|when(?!\\s+done)|until|after|once|if|not|no(?!\\s*[,.!])|zero|never|don['’]t|nothing|none|không|đừng|chờ|đợi|khi|nếu|mai|mà|sau(?!\\s+đó)|quá|treo|làm\\s+(?:gì|chi))${WORD_END}|(?<!\\p{L})(?:rồi|là\\s+sai|bị\\s+(?:sai|nhầm|hỏng))[\\s.!]*$`, 'iu');
// What follows the file may warn ("sửa a.js sẽ làm mất dữ liệu"), and a last clause may stop again ("Actually, stop.").
const WARNS = new RegExp(`(?<!\\p{L})(?:will|would|could|might|may|loses?|risks?|risky|dangerous|sẽ|có\\s+thể|gây|mất|hỏng|nguy\\s+hiểm|làm\\s+(?:sai|lỗi|chết))${WORD_END}`, 'iu');
const stopsAgain = (rest) => rest.split(/[,;.:!\n]+/).some((clause) => {
  const c = clause.trim().replace(/^(?:(?:actually|no|wait|oh|sorry|à|ờ|thôi|khoan|nhưng|but)\s+)+/iu, '');
  return BARE_STOP.test(c) || /^(?:thôi|khoan)(?:\s+(?:đã|đi|nhé))?$/iu.test(c);
});
function ordersNextWork(rest) {
  const m = NEXT_ORDER.exec(rest);
  if (!m || NO_ORDER.test(rest) || stopsAgain(rest)) return false;
  if (ORDER_MARK.test(m[1]) || ORDER_TAIL.test(m[2])) return !/^(?:too|quá)\b/i.test(m[2]);
  const file = NAMED_FILE.exec(m[2]);
  return Boolean(file) && !WARNS.test(m[2].slice(file.index + file[0].length)) && !/^\s*(?:failed|fails|failing|crashed|crashes|sai|nhầm|hỏng|lỗi)(?!\p{L})/iu.test(m[2].slice(file.index + file[0].length));
}
function handsOutWork(text) {
  const bare = BARE_STOP.exec(text);
  if (bare) return ordersNextWork(text.slice(bare[0].length));
  if (NAMES_A_THING.test(text)) return true;
  if (!WORK_CLAUSE.test(text)) return false;
  try { return classifyOwnerControl(text)?.kind !== 'stop'; } catch { return false; }
}
const SYNTHETIC_USER_PREFIX = /^(?:<system-reminder|<task-notification|<local-command|<user-prompt-submit-hook|Stop hook feedback|\[ukit|Caveat:|\[Request interrupted)/i;
// Lazy: the mission classifier is optional for this module (partial installs / sandboxes); without it a
// trailing '?' is the only question signal.
let classifyPromptFn;
async function loadClassifyPrompt() {
  if (classifyPromptFn === undefined) {
    try { classifyPromptFn = (await import('./mission/classify.mjs')).classifyPrompt || null; } catch { classifyPromptFn = null; }
  }
  return classifyPromptFn;
}
async function isReadOnlyOwnerQuestion(text) {
  const classify = await loadClassifyPrompt();
  if (typeof classify !== 'function') return /\?\s*$/.test(text);
  try { return classify({ text }).relation?.type === 'question'; } catch { return false; }
}
const PEER_ENVELOPE_START =/^(?:Another Claude session sent a message|<(?:agent|teammate)-message[\s>])/;
const RESUME_COMMAND_TAG =/^<command-name>\/?(?:ukit:)?handoff-(?:fullstack|implement)(?![\w-])/;

function genuineUserText(entry) {
  if (!entry || entry.type !== 'user' || entry.isSidechain === true || entry.isMeta === true) return null;
  // Host stamps beat text shape: a peer-stamped entry is never the owner; an entry the host stamped as human
  // (origin.kind 'human' / promptSource 'typed') is the owner even if the text looks like a peer envelope.
  // Only an UNSTAMPED entry falls back to the envelope-shape check below.
  if (entry.origin?.kind === 'peer' || entry.turnOrigin === 'peer') return null;
  const hostStampedHuman = entry.origin?.kind === 'human' || entry.promptSource === 'typed';
  const msg = entry.message;
  if (!msg || msg.role !== 'user') return null;
  let text = '';
  if (typeof msg.content === 'string') {
    text = msg.content;
  } else if (Array.isArray(msg.content)) {
    for (const b of msg.content) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'tool_result') return null;
      if (b.type === 'text' && typeof b.text === 'string') text += (text ? '\n' : '') + b.text;
    }
  } else {
    return null;
  }
  // Pasted / macOS-produced Vietnamese is often decomposed (NFD); the pause and resume words are matched composed.
  text = text.normalize('NFC').trim();
  if (!text || SYNTHETIC_USER_PREFIX.test(text) || (!hostStampedHuman && isPeerMessagePrompt(text))) return null;
  return text;
}

/**
 * @returns {Promise<{ kind: 'pause'|'cancel'|null }>} Newest decisive genuine user
 * turn: pause/cancel → interrupted; resume → not interrupted; none → not interrupted.
 */
export async function detectUserInterruption(transcriptPath, {
  budgetMs = INTERRUPT_SCAN_BUDGET_MS,
  maxBytes = INTERRUPT_SCAN_MAX_BYTES,
} = {}) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) return { kind: null };
  let handle;
  try {
    handle = await fs.open(transcriptPath, 'r');
    const size = Number((await handle.stat()).size) || 0;
    const start = Math.max(0, size - maxBytes);
    const deadline = Date.now() + budgetMs;
    const buf = Buffer.allocUnsafe(size - start);
    let got = 0;
    while (got < buf.length) {
      if (Date.now() > deadline) return { kind: null };
      const { bytesRead } = await handle.read(buf, got, buf.length - got, start + got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    let lines = buf.toString('utf8', 0, got).split('\n');
    if (start > 0) lines = lines.slice(1);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      if (Date.now() > deadline) return { kind: null };
      const line = lines[i];
      if (!line || !line.includes('"user"') || line.includes('"tool_result"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      const text = genuineUserText(entry);
      if (text === null) continue;
      if (RESUME_COMMAND_TAG.test(text)) return { kind: null };
      // Peer-envelope-shaped text (merged peer block) is not a decisive owner turn: keep scanning.
      if (PEER_ENVELOPE_START.test(text)) continue;
      if (text.length <= INTERRUPT_MAX_TEXT) {
        const stopWord = CANCEL_RE.test(text) ? 'cancel' : PAUSE_RE.test(text) ? 'pause' : null;
        if (stopWord && !handsOutWork(text)) return { kind: stopWord };
        // The shared classifier also reads orders these two patterns miss ("ok stop", "thôi, dừng ở đây").
        if (!stopWord && classifyOwnerControl(text)?.kind === 'stop') return { kind: 'pause' };
        if (RESUME_RE.test(text)) return { kind: null };
      }
      // R6-7: a read-only question during a pause ("health check: is everything ok?") keeps the pause;
      // any later owner WORK request (long or short) supersedes an older pause/cancel — one "dừng đi"
      // must not release every later stop of the session.
      if (await isReadOnlyOwnerQuestion(text)) continue;
      return { kind: null };
    }
    return { kind: null };
  } catch {
    return { kind: null };
  } finally {
    try { await handle?.close(); } catch {}
  }
}

export async function ownerStopState({ projectRoot, payload = {} } = {}) {
  const sessionId = [payload.session_id, payload.sessionId].find((value) => typeof value === 'string' && value.trim());
  if (!sessionId) return { active: false };
  const safe = String(sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  // v5 single truth (same as owner-stop-gate.mjs / the omp bridge): a STOP standing in the mission journal also
  // releases the Stop gate. Fail-open: an unreadable mission store never creates a STOP.
  try {
    if ((await import('./mission/plan.mjs')).missionOwnerStopFor(projectRoot, [String(sessionId)])) {
      return { active: true, control: { kind: 'stop', source: 'mission-journal' } };
    }
  } catch { /* fall through to the route-state STOP */ }
  try {
    const route = JSON.parse(await fs.readFile(path.join(projectRoot, '.ukit/storage/cache/route-state', `${safe}.json`), 'utf8'));
    if (String(route?.sessionId || '').trim() !== String(sessionId).trim()) return { active: false };
    // An incomplete publication fails closed for COMPLETION (no task identity is trusted), but the owner STOP it
    // carries is honoured: the pending marker is written with the standing STOP so an interrupted publication
    // cannot lift it. Only a marker that itself carries the STOP keeps it active.
    if (route.routePublicationIncomplete === true && route?.ownerControl?.kind !== 'stop') return { active: false };
    return route?.ownerControl?.kind === 'stop' ? { active: true, control: route.ownerControl } : { active: false };
  } catch {
    return { active: false };
  }
}

export async function releaseForOwnerStop({ projectRoot, payload = {}, ownership = null } = {}) {
  const state = await ownerStopState({ projectRoot, payload });
  if (!state.active) return null;
  let paused = null;
  try {
    const runRoot = await resolveRunRoot(projectRoot, payload?.cwd);
    let resolved = ownership;
    if (!resolved) {
      try {
        const { resolveCursorApplicability } = await import('./handoff-provenance.mjs');
        resolved = await resolveCursorApplicability({ projectRoot, runRoot, sessionId: payload.session_id ?? payload.sessionId });
      } catch { resolved = { status: 'UNKNOWN', reason: 'handoff provenance runtime unavailable' }; }
    }
    if (resolved?.status === 'OWNED') paused = await markRunCursorPaused(runRoot);
  } catch { /* the cursor stays untouched; the stop is still released */ }
  return {
    released: true,
    paused: Boolean(paused?.ok),
    systemMessage: '[ukit-stop-coordinator] stop allowed: the owner requested STOP. No write or verification evidence is demanded and no continuation or further automatic turn is scheduled; '
      + (paused?.ok ? 'the run cursor is marked PAUSED. ' : 'the run cursor was not changed. ')
      + 'Unfinished work stays unfinished (nothing completed or resumed) until a new owner request.',
  };
}

// ─── Provider quota / rate-limit pause (goal-loop liveness) ────────────────
// A provider quota exhaustion is a genuine external pause: forcing continuation
// would bounce the model against a wall, and reporting completion would be a
// lie. The gate RELEASES such a stop with an advisory and marks the run cursor
// PAUSED (the `Paused: yes` line — the exact marker runCursorPaused reads —
// with `Phase:` untouched), so a later resume is possible. Never COMPLETED.
//
// 'stream_disconnected' is deliberately NOT a quota signature: a dropped stream
// is a retry, not a pause.
export const QUOTA_SCAN_MAX_BYTES = 64 * 1024;
export const QUOTA_SCAN_BUDGET_MS = 500;
export const QUOTA_LIMIT_RE = /\busage limit\b|\brate limit\b|\bquota\b|\b429\b|\bcredit balance\b/i;

/** First quota/rate-limit signature in the text (lowercased), or null. */
export function detectQuotaSignal(text) {
  const m = QUOTA_LIMIT_RE.exec(String(text || ''));
  return m ? m[0].toLowerCase() : null;
}

/**
 * Quota signature in STRUCTURED provider-error records only. Ordinary
 * assistant/user/tool text that merely mentions "rate limit" or "429" (code,
 * discussion) must never pause a run, so each JSONL line is parsed and only
 * error records (`isApiErrorMessage`, error/api_error type or subtype, or an
 * `error` field) are scanned. A partial first line of the tail fails to parse
 * and is skipped.
 */
export function detectQuotaSignalInTranscript(text) {
  for (const line of String(text || '').split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    let rec;
    try { rec = JSON.parse(t); } catch { continue; }
    if (!rec || typeof rec !== 'object') continue;
    const kind = `${rec.type || ''} ${rec.subtype || ''}`;
    const structured = rec.isApiErrorMessage === true || /\berror\b|api_error/i.test(kind) || rec.error != null;
    if (!structured) continue;
    const hit = detectQuotaSignal(JSON.stringify(rec.error ?? rec.message ?? rec.content ?? ''));
    if (hit) return hit;
  }
  return null;
}

/**
 * Bounded tail scan of the host transcript (plus any caller-supplied text) for
 * a quota/rate-limit signature. Unknown/unreadable/over-budget → null, so a
 * lost read never pauses a healthy run.
 */
export async function detectQuotaPauseSignal({ transcriptPath = null, extraText = '' } = {}) {
  if (typeof extraText === 'string' && extraText) {
    const direct = detectQuotaSignal(extraText);
    if (direct) return direct;
  }
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) return null;
  let handle;
  try {
    handle = await fs.open(transcriptPath, 'r');
    const size = Number((await handle.stat()).size) || 0;
    const start = Math.max(0, size - QUOTA_SCAN_MAX_BYTES);
    const deadline = Date.now() + QUOTA_SCAN_BUDGET_MS;
    const buf = Buffer.allocUnsafe(size - start);
    let got = 0;
    while (got < buf.length) {
      if (Date.now() > deadline) return null;
      const { bytesRead } = await handle.read(buf, got, buf.length - got, start + got);
      if (!bytesRead) break;
      got += bytesRead;
    }
    return detectQuotaSignalInTranscript(buf.toString('utf8', 0, got));
  } catch {
    return null;
  } finally {
    try { await handle?.close(); } catch {}
  }
}

/**
 * Mark RUN.md paused WITHOUT touching its `Phase:` line: write/replace a
 * literal `Paused: yes` line — the exact marker the shared `runCursorPaused`
 * contract reads, so every consumer (resume hook, Stop gate, omp bridge) sees
 * the same pause. Idempotent; atomic tmp+rename; missing RUN.md → no-op.
 */
export async function markRunCursorPaused(runRoot) {
  const runMdPath = path.join(runRoot, 'docs', 'AI_HANDOFF', 'RUN.md');
  let text;
  try {
    text = await fs.readFile(runMdPath, 'utf8');
  } catch {
    return { ok: false, reason: 'no-run-md' };
  }
  if ((await import('./handoff-intent.mjs')).PAUSED_YES_LINE.test(text)) return { ok: true, already: true };
  const next = /^Paused:/im.test(text)
    ? text.replace(/^Paused:.*$/im, 'Paused: yes')
    : `${text.replace(/\s*$/, '\n')}Paused: yes\n`;
  const tmp = `${runMdPath}.tmp-pause-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(tmp, next, 'utf8');
    await fs.rename(tmp, runMdPath);
    return { ok: true, already: false };
  } catch {
    try { await fs.rm(tmp, { force: true }); } catch {}
    return { ok: false, reason: 'write-failed' };
  }
}

// FS-05: a liveness release (stalled-cursor cap, maxAttemptsPerFailure, or a
// blocked run whose only remaining rows are planner-gated) must be
// distinguishable from a completed report. The marker is the run cursor's own
// `Paused: yes` line — the exact contract the SessionStart resume hook reads
// (never auto-inject a resume; only an explicit instruction lifts it) — written
// by the existing markRunCursorPaused writer, which never touches `Phase:`.
function unfinishedMarkerNote(pause) {
  return pause?.ok
    ? 'The run is unfinished, not completed: RUN.md is marked `Paused: yes` (Phase untouched), so no resume is auto-injected and nothing is reported as done.'
    : 'WARNING: the run is unfinished, not completed, but RUN.md could not be marked `Paused: yes` (write failed) — the open obligation is not durably marked.';
}

// PID reuse guard: a process cannot own a claim written before it existed. `ps` start time has 1s resolution, so allow
// 2s of skew. Unknown start time (no ps, Windows, timeout) keeps the previous conservative "alive means owner" behavior.
function pidStartedAfter(pid, claimTs) {
  if (pid === process.pid || !Number.isFinite(claimTs)) return false;
  try {
    const result = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 1000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C', TZ: process.env.TZ } });
    const started = Date.parse(String(result.stdout || '').trim());
    return result.status === 0 && Number.isFinite(started) && started > claimTs + 2000;
  } catch { return false; }
}

// ─── Once-per-stop guard ──────────────────────────────────────────────────
/**
 * Lock-scoped dedupe: persist `{ lastStop: { key, ts } }` and report whether this
 * invocation is a same-session duplicate inside the window. Decision-aware callers
 * also suppress evaluation on lock contention or live capacity exhaustion; they emit
 * a coordination BLOCK instead of racing evaluator mutations. Unavailable storage
 * retains the evaluator's bounded failure lifecycle. Legacy callers fail open.
 */
export async function alreadyCoordinatedThisStop({ projectRoot, sessionKey, now, dedupeWindowMs, lockBudgetMs, replayOnlyBlocked = false, claimToken = crypto.randomUUID() }) {
  const statePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'stop-coordinator', 'state.json');
  try {
    const outcome = await withAsyncLock(statePath, { deadlineMs: lockBudgetMs }, async () => {
      let current = { lastStop: null };
      try {
        current = JSON.parse(await fs.readFile(statePath, 'utf8')) || current;
      } catch {}
      const liveClaim = (entry) => {
        // Legacy window-only callers do not finalize claims; only the decision-aware
        // coordinator owns an in-flight evaluation that can outlive the replay TTL.
        if (!replayOnlyBlocked || !entry || entry.decision || !Number.isInteger(entry.pid)) return false;
        if (now - Number(entry.ts) < 0 || now - Number(entry.ts) >= 30_000) return false;
        try { process.kill(entry.pid, 0); } catch (error) { return error.code === 'EPERM' ? !pidStartedAfter(entry.pid, Number(entry.ts)) : false; }
        return !pidStartedAfter(entry.pid, Number(entry.ts));
      };
      const claim = current.stopClaims?.[sessionKey];
      const last = claim || current.lastStop;
      const decision = claim ? claim.decision : current.lastStopDecision;
      const lastTs = Number(last?.ts);
      // Successful/terminal releases are never reusable authority: workspace,
      // HEAD, remote state and time-dependent predicates may have changed.
      if (liveClaim(claim) || (last && last.key === sessionKey && Number.isFinite(lastTs) && now - lastTs >= 0 && now - lastTs < dedupeWindowMs
        && (!replayOnlyBlocked || !decision || decision.decision === 'block'))) {
        return true;
      }
      const retained = Object.entries(current.stopClaims || {})
        .filter(([, entry]) => liveClaim(entry) || (now - Number(entry.ts) >= 0 && now - Number(entry.ts) < dedupeWindowMs))
        .map(([key, entry]) => ({ key, entry, live: liveClaim(entry) }))
        .sort((a, b) => Number(b.live) - Number(a.live) || Number(b.entry.ts) - Number(a.entry.ts));
      // Never trade a live evaluator's ownership for a new slot. Capacity pressure
      // suppresses the newcomer (explicit BLOCK at the adapter), not the owner.
      if (retained.filter(claim => claim.live).length >= 64) return true;
      await fs.mkdir(path.dirname(statePath), { recursive: true });
      delete current.lastStopDecision;
      current.stopClaims = Object.fromEntries(retained.slice(0, 63).map(({ key, entry }) => [key, entry]));
      current.stopClaims[sessionKey] = { key: sessionKey, ts: now, token: claimToken, pid: process.pid };
      // BUG-C23-08: spread `current` — a bare { lastStop } write erased the
      // `handoff` stall-streak slot written by bumpHandoffStallCount, which ran
      // AFTER this dedupe write each invocation → count always read 1 and the
      // FR-004 liveness breaker could never fire.
      await fs.writeFile(statePath, `${JSON.stringify({ ...current, lastStop: { key: sessionKey, ts: now } }, null, 1)}\n`, 'utf8');
      return false;
    });
    // An unstamped lock had no holder (the disk refused the owner file): blocking here would block every later Stop.
    return outcome.ok ? outcome.value === true : replayOnlyBlocked && outcome.reason === 'busy' && !outcome.unstamped;
  } catch {
    // Unavailable storage is not evidence of another evaluator. Preserve the
    // evaluator's existing bounded infrastructure-failure/loud-release lifecycle.
    return false;
  }
}

// Finalize only the claim owned by this evaluator; a concurrent callback must
// never replace another task's pending claim or decision.
export async function publishStopDecision({ projectRoot, key, evaluatedKey = key, claimToken, decision, now, lockBudgetMs }) {
  const statePath = path.join(projectRoot, '.ukit/storage/cache/stop-coordinator/state.json');
  try {
    await withAsyncLock(statePath, { deadlineMs: lockBudgetMs }, async () => {
      const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
      if (state.stopClaims?.[key]?.token !== claimToken) return;
      delete state.stopClaims[key];
      state.stopClaims[evaluatedKey] = { key: evaluatedKey, ts: now, decision };
      if (state.lastStop?.key === key && Number(state.lastStop.ts) === now) {
        state.lastStop.key = evaluatedKey;
        state.lastStopDecision = decision;
      }
      await fs.writeFile(statePath, `${JSON.stringify(state)}\n`, 'utf8');
    });
  } catch { /* a missing decision can never authorize a duplicate release */ }
}

// ─── Worktree scoping ─────────────────────────────────────────────────────
// The resolver lives in the shared handoff-intent module (also used by the
// SessionStart resume hook). Unavailable module → the primary `projectRoot`, i.e.
// the pre-existing, stricter behaviour.
async function resolveRunRoot(projectRoot, cwd) {
  const mod = await loadHandoffIntentModule();
  if (!mod || typeof mod.resolveHandoffRunRoot !== 'function') return projectRoot;
  return mod.resolveHandoffRunRoot(projectRoot, cwd);
}

// The run's pinned cycle (RUN.md `Cycle:`, normalized by parseRunCycle) — the
// watchdog's cycle-scoping input so per-task anchors from a PREVIOUS cycle are
// reset instead of false-tripping a reused task id. Unreadable/blank → null.
export async function readRunCycle(runRoot) {
  try {
    const text = await fs.readFile(path.join(runRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    return parseRunCycle((String(text).match(/^Cycle:[ \t]*(.+)$/m) || [])[1] || '');
  } catch {
    return null;
  }
}

// Bounded async Git probe: stdout capped by maxBuffer, killed at timeout, never throws. `error` is set for
// spawn failure, timeout and overflow so callers treat the currency as unknown rather than reusing a decision.
function boundedGit(args, { cwd, timeout, maxBuffer }) {
  return new Promise((resolve) => {
    let settled = false;
    const chunks = [];
    let size = 0;
    let child;
    const done = (result) => { if (!settled) { settled = true; clearTimeout(timer); resolve(result); } };
    const timer = setTimeout(() => { try { child?.kill('SIGKILL'); } catch {} done({ error: new Error('git probe timed out'), status: null, stdout: Buffer.alloc(0) }); }, timeout);
    try { child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }); } catch (error) { done({ error, status: null, stdout: Buffer.alloc(0) }); return; }
    child.on('error', (error) => done({ error, status: null, stdout: Buffer.alloc(0) }));
    child.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBuffer) { try { child.kill('SIGKILL'); } catch {} done({ error: new Error('git probe exceeded maxBuffer'), status: null, stdout: Buffer.alloc(0) }); return; }
      chunks.push(chunk);
    });
    child.on('close', (status) => done({ status, stdout: Buffer.concat(chunks) }));
  });
}

// Shared candidate/input currency for native Stop adapters. A key is not a
// completion certificate; adapters may reuse BLOCK only, never successful release.
export async function stopCoordinationInput({ projectRoot, payload = {}, authority = null }) {
  const explicitSession = [payload.session_id, payload.sessionId].find(value => typeof value === 'string' && value.trim());
  const sessionKey = explicitSession || (typeof payload?.transcript_path === 'string' && payload.transcript_path ? payload.transcript_path : 'no-session');
  // Dedupe is only a short-lived suppression of repeated BLOCK mutations, not
  // a completion certificate. Fixed-path metadata avoids walking histories,
  // reading entire transcripts, or following directory symlink cycles.
  const safeSession = String(explicitSession || 'default').trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  const ledgerSession = explicitSession ? safeSession : payload.transcript_path
    ? `transcript-${crypto.createHash('sha256').update(String(payload.transcript_path)).digest('hex').slice(0, 20)}` : 'default';
  const inputs = [
    '.claude/ukit/skill-router-state.json',
    `.ukit/storage/cache/route-state/${safeSession}.json`,
    `.ukit/storage/cache/exec-ledger/${ledgerSession}.json`,
    '.ukit/storage/config.json',
    'docs/AI_HANDOFF/RUN.md',
    'docs/AI_HANDOFF/INDEX.md',
    'docs/AI_HANDOFF/tasks',
  ].map((input) => path.join(projectRoot, input));
  if (payload.transcript_path) inputs.push(payload.transcript_path);
  // Binding changes are authority changes even if the cursor and route did not
  // change. Hash the binding named by the cursor; never replay across it.
  try {
    const cursor = await fs.readFile(path.join(await resolveRunRoot(projectRoot, payload?.cwd), 'docs/AI_HANDOFF/RUN.md'), 'utf8');
    const runId = /^RunId:[ \t]*(\S+)[ \t]*\r?$/im.exec(cursor)?.[1];
    if (runId) {
      const { provenancePath } = await import('./handoff-provenance.mjs');
      inputs.push(provenancePath(projectRoot, runId));
    }
  } catch { /* no readable cursor: the ordinary input currency remains conservative */ }
  async function stopInputKey() {
    const hash = crypto.createHash('sha256');
    const currency = crypto.createHash('sha256');
    const { stop_hook_active, ...authorityPayload } = payload;
    hash.update(JSON.stringify(authorityPayload));
    if (authority !== null) hash.update(JSON.stringify(authority));
    // Bound both Git probes; unknown/oversize currency disables reuse rather
    // than accepting an old decision. Successful decisions are never replayed.
    // The three probes are independent: run them concurrently so Stop pays one Git latency, not three.
    const [head, diff, untracked] = await Promise.all([
      boundedGit(['rev-parse', 'HEAD'], { cwd: projectRoot, timeout: 1500, maxBuffer: 1024 * 1024 }),
      boundedGit(['diff', 'HEAD', '--no-ext-diff', '--', '.', ':(exclude).ukit/storage/**',
        ':(exclude).claude/ukit/skill-router-state.json', ':(exclude)docs/STATUS.md', ':(exclude)docs/WORKLOG.md'],
      { cwd: projectRoot, timeout: 1500, maxBuffer: 1024 * 1024 }),
      boundedGit(['ls-files', '--others', '--exclude-standard', '-z', '--', '.',
        ':(exclude).ukit/storage/**', ':(exclude)docs/STATUS.md', ':(exclude)docs/WORKLOG.md'],
      { cwd: projectRoot, timeout: 1500, maxBuffer: 256 * 1024 }),
    ]);
    for (const result of [head, diff]) {
      const value = result.error ? crypto.randomUUID() : result.status === 0 ? result.stdout : 'no-git-currency';
      hash.update(value);
      currency.update(value);
    }
    const extraInputs = untracked.status === 0 ? untracked.stdout.toString('utf8').split('\0').filter(Boolean) : [];
    if (untracked.error || extraInputs.length > 512) {
      const unknown = crypto.randomUUID();
      hash.update(unknown); currency.update(unknown);
    }
    // Directory metadata does not change when an existing task is rewritten.
    // Inspect a bounded direct-child inventory; nested/oversize/unknown scopes
    // disable reuse rather than recursively walking or truncating authority.
    const taskInputs = [];
    let taskDirectory;
    try {
      taskDirectory = await fs.opendir(path.join(projectRoot, 'docs/AI_HANDOFF/tasks'));
      for await (const entry of taskDirectory) {
        if (taskInputs.length >= 512 || !entry.isFile()) {
          const unknown = crypto.randomUUID();
          hash.update(unknown); currency.update(unknown);
          break;
        }
        taskInputs.push(path.join(projectRoot, 'docs/AI_HANDOFF/tasks', entry.name));
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        const unknown = crypto.randomUUID();
        hash.update(unknown); currency.update(unknown);
      }
    } finally {
      try { await taskDirectory?.close(); } catch {}
    }
    // Metadata detects rewrites without reading file bodies. Sort the inventory
    // so filesystem enumeration order cannot manufacture a new coordination key.
    for (const filename of [...inputs, ...taskInputs.sort(), ...extraInputs.slice(0, 512).map(file => path.join(projectRoot, file))]) {
      hash.update(filename);
      let metadata = 'missing';
      try {
        const stat = await fs.lstat(filename, { bigint: true });
        metadata = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
      } catch {}
      hash.update(metadata);
      // The evaluator records continuation bookkeeping in its own ledger.
      // Other authority changes must never be stamped onto the old verdict.
      if (filename !== path.join(projectRoot, `.ukit/storage/cache/exec-ledger/${ledgerSession}.json`)) {
        currency.update(filename).update(metadata);
      } else {
        // Metadata alone cannot distinguish this evaluator's counter write from
        // an arriving receipt. Compare bounded semantic ledger content, excluding
        // only Stop bookkeeping; receipts/evidence/task ownership remain authority.
        let handle;
        try {
          handle = await fs.open(filename, 'r');
          const size = Number((await handle.stat()).size);
          if (size > 1024 * 1024) throw new Error('ledger currency exceeds budget');
          const buffer = Buffer.alloc(size);
          const { bytesRead } = await handle.read(buffer, 0, size, 0);
          if (bytesRead !== size) throw new Error('ledger changed during currency read');
          const ledger = JSON.parse(buffer.toString('utf8'));
          for (const field of ['continuationCount', 'noProgressCount', 'lastProgressDigest',
            'continuationRequestKey', 'lastContinuationAt', 'updatedAt', 'notified', 'stopProgressFingerprint']) delete ledger[field];
          currency.update(JSON.stringify(ledger));
        } catch (error) {
          currency.update(error.code === 'ENOENT' ? 'missing-ledger' : crypto.randomUUID());
        } finally {
          try { await handle?.close(); } catch {}
        }
      }
    }
    // V5-09: a stored mission-gate block is replayed only while the mission evidence it was decided from is unchanged:
    // the session's mission plan (milestones, evidence, jobs, intents, blockers; structured records only) and the task
    // graph snapshot are part of the key. Unknown state disables reuse rather than replaying a stale finding.
    const mission = await missionCurrency(projectRoot, payload);
    hash.update(mission); currency.update(mission);
    return { key: `${sessionKey}:${hash.digest('hex')}`, currency: currency.digest('hex') };
  }

  return stopInputKey();
}

async function missionCurrency(projectRoot, payload = {}) {
  try {
    const store = await import('./mission/store.mjs');
    const sid = String(payload?.session_id || payload?.sessionId || 'default').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) || 'default';
    const active = store.readActive(projectRoot);
    const mid = active?.sessions?.[sid]?.missionId || active?.activeMissionId;
    if (!mid) return 'mission:none';
    const plan = (await import('./mission/plan.mjs')).readPlan(projectRoot, mid);
    const { updatedAt, ...planState } = plan || {};
    // Graph progress = recorded events, not file metadata: graph.json is rewritten on every save (a no-op TodoWrite
    // mirror included) and its in-memory `rev` also moves on load-time re-applies, so only the snapshot's event anchor
    // (lastSeq + lastId of the newest recorded event folded in) counts. Missing and unreadable (torn) snapshots are each
    // one stable value.
    let graph = 'graph:missing';
    try {
      const raw = await fs.readFile(path.join(store.missionDir(projectRoot, mid), 'graph.json'), 'utf8');
      try {
        const snap = JSON.parse(raw);
        graph = Number.isFinite(snap?.lastSeq) ? `graph:seq:${snap.lastSeq}:${snap.lastId ?? ''}` : 'graph:unreadable';
      } catch { graph = 'graph:unreadable'; }
    } catch {}
    return `mission:${mid}:${crypto.createHash('sha256').update(JSON.stringify(plan ? planState : null)).digest('hex')}:${graph}`;
  } catch {
    return `mission:unknown:${crypto.randomUUID()}`;
  }
}

// Loop-breaker progress input (b26/F1, V5-09:158): mission plan/graph progress counts as work-state progress. Every
// applyLoopBreak call site must pass this same value, or alternating paths would record each block as progress.
// An unreadable mission state is one stable value (never a fresh uuid).
async function missionLoopProgress(projectRoot, payload = {}) {
  const mission = await missionCurrency(projectRoot, payload);
  return mission.startsWith('mission:unknown:') ? 'mission:unknown' : mission;
}

// ─── Mission continuity gate (WP5) ────────────────────────────────────────
// Advisory-first and fail-open: it can only turn an already-released stop into a bounded continuation,
// never relaxes an existing block, and never traps the user (owner STOP is handled before this runs).
export const MISSION_GATE_MAX_BLOCKS = 20;
export const MISSION_GATE_MAX_SAME = 2;
const MISSION_DRIFT_ACTIONABLE = new Set(['req-without-task', 'stale-ac', 'stale-done-unverified', 'write-to-verified-paths']);

async function newestPassingVerification(projectRoot, sid = null) {
  try {
    const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger');
    const names = (await fs.readdir(dir)).filter((f) => f.endsWith('.json') && f !== 'gate-crash-counter.json');
    let newest = null; let ms = -1;
    for (const n of names) {
      try { const st = await fs.stat(path.join(dir, n)); if (st.mtimeMs > ms) { ms = st.mtimeMs; newest = n; } } catch { /* vanished */ }
    }
    if (!newest) return null;
    const receipts = JSON.parse(await fs.readFile(path.join(dir, newest), 'utf8'))?.receipts; let written = false;
    if (!Array.isArray(receipts)) return null;
    for (let i = receipts.length - 1; i >= 0; i -= 1) {
      const r = receipts[i];
      if (r?.kind === 'write' && r.success === true) written = true;
      if (!r || r.kind !== 'verification' || (r.success === true && !r.verdict?.kind && r.evidence?.class === 'root-cause')) continue; // naming the cause runs no check: the test before it still counts
      if (r.success === true && r.verdict?.kind !== 'failed' && r.verdict?.kind !== 'unproven') {
        const ts = Date.parse(r.verdict?.ts || r.ts || '') || 0;
        // `closing`: a test of this session after its last write, i.e. the check the completion gate has just accepted.
        const wrote = receipts.slice(0, i).reduce((at, w) => (w?.kind === 'write' && w.success === true ? Math.max(at, Number(w.ts) || Date.parse(w.ts || '') || 0) : at), 0); const closing = wrote > 0 && !written && newest === `${sid}.json` && /^(?:test|live)-verified$/.test(r.verdict?.kind || '');
        const tested = !written && newest === `${sid}.json` && /^(?:test|live)-verified$/.test(r.verdict?.kind || '');
        return { ts, wrote, closing, tested, ref: `receipt:${crypto.createHash('sha1').update(`${r.command || ''}|${ts}`).digest('hex').slice(0, 12)}` };
      }
      return null; // newest verification failed/unproven: no evidence
    }
  } catch { /* no ledger */ }
  return null;
}

/** What the message after a continuation has to hold; the same text the completion gate uses. */
async function closingMessage() {
  const text = (await loadLedgerReceiptModule())?.CLOSING_MESSAGE;
  return text ? ` ${text}` : '';
}

async function missionGateEmit(projectRoot, type, payload) {
  try { await (await import('./rescue/rollover.mjs')).emitRescueEvent(projectRoot, type, payload); } catch { /* observability is best-effort */ }
}

/**
 * Plan lane of the mission gate. Returns null when the mission has no plan or the plan is complete (the requirement
 * lane decides), otherwise the merged decision. Bounded by the same gate.json counters as the requirement lane.
 */
export async function evaluatePlanGate({ merged, projectRoot, missionId, store, now = Date.now() } = {}) {
  let planMod = null;
  try { planMod = await import('./mission/plan.mjs'); } catch { return null; }
  const st = planMod.readPlan(projectRoot, missionId, { now });
  if (!st || st.complete || (st.implicit && !st.mutations.some((m) => m.status === 'unknown'))) return null;
  const n = planMod.nextStep(st);
  const advise = (text) => ({ ...merged, systemMessage: [merged.systemMessage, text].filter(Boolean).join('\n') });
  const summary = planMod.renderPlan(st, 600);
  if (n.kind === 'stopped') return advise(`[ukit-mission] plan held by owner STOP; nothing runs until a new owner prompt.`);
  if (n.kind === 'await-job') {
    return { ...merged, waitingOn: merged.waitingOn || n.jobs.map((j) => j.hostId || j.jobId).join(','), systemMessage: [merged.systemMessage, `[ukit-mission] plan waits on ${n.jobs.map((j) => `${j.jobId} (${j.kind})`).join(', ')}; it continues on the host task-notification (not completion; parent active).`].filter(Boolean).join('\n') };
  }
  if (n.kind === 'blocked') {
    return advise(`[ukit-mission] plan BLOCKED: ${n.blockers.map((b) => `${b.id}: ${b.cause}${b.prerequisite ? ` (needs ${b.prerequisite})` : ''}`).join('; ')}. Stop released; parent mission stays active.`);
  }
  const gateFile = path.join(store.missionDir(projectRoot, missionId), 'gate.json');
  const gs = store.readJsonFile(gateFile, null) || { blocks: 0, sig: '', same: 0 };
  const planSig = (stamp) => crypto.createHash('sha1').update(`plan|${stamp}|${n.kind}|${JSON.stringify(n).slice(0, 400)}`).digest('hex').slice(0, 12);
  const sig = planSig(st.updatedAt);
  const same = sig === gs.sig ? (gs.same || 0) + 1 : 0;
  if (same >= MISSION_GATE_MAX_SAME || (gs.blocks || 0) >= MISSION_GATE_MAX_BLOCKS) {
    // Honest suspension: the host is stopping with plan work left and no job running. Persist it once per state.
    let saved = Boolean(st.suspended);
    if (!saved) { try { saved = Boolean((await planMod.suspend({ projectRoot, missionId, reason: `host stopped with no plan progress; next: ${n.kind}` }))?.ok); } catch { saved = false; } }
    // The suspend event itself moves the plan's updatedAt; carry the exhausted counter over to that stamp so the
    // suspension is not mistaken for new progress (which would re-arm two more false blocks). A later real plan event
    // changes the stamp again and re-arms the gate.
    // Bound to the suspend's own stamp: any later plan event clears `suspended`, so a stamp that is not the suspend
    // event's own (suspended unset, or a different suspend reason) is a real event and must not inherit the counter.
    if (saved && !st.suspended) {
      try { const after = planMod.readPlan(projectRoot, missionId, { now }); if (after?.suspended && after.suspended.ts === after.updatedAt && String(after.suspended.reason || '').startsWith(`host stopped with no plan progress; next: ${n.kind}`)) store.writeJsonAtomicFile(gateFile, { blocks: gs.blocks || 0, sig: planSig(after.updatedAt), same: MISSION_GATE_MAX_SAME, ts: now }); } catch { /* best-effort */ }
    }
    await missionGateEmit(projectRoot, 'RECOVERY_BLOCKED', { missionId, reason: 'plan-no-progress' });
    // A job past its deadline may still be alive: never claim nothing is running for it.
    const alive = n.kind === 'reconcile-job' ? `job ${n.job.jobId} passed its deadline and its worker state is UNKNOWN (host id ${n.job.hostId || 'none'}); reconcile it before any retry` : 'nothing is running';
    return advise(`[ukit-mission] plan ${saved ? 'SUSPENDED (persisted)' : 'stop released; the SUSPENDED state could NOT be persisted'} after no progress since the last continuation; ${alive}. It resumes from the checkpoint at the next host invocation. Not completion.`);
  }
  try { store.writeJsonAtomicFile(gateFile, { blocks: (gs.blocks || 0) + 1, sig, same, ts: now }); } catch { /* best-effort */ }
  await missionGateEmit(projectRoot, 'MISSION_CONTINUED', { missionId, plan: n.kind });
  return {
    ...merged,
    decision: 'block',
    reason: `UKit mission plan continuity (parent objective not complete; an intermediate release is not completion):\n${summary}\nContinue with the next step, persisting transitions via \`ukit mission plan\`; or record a blocker with its exact prerequisite.`,
    policyOwner: 'mission-gate',
    policies: [...(merged.policies || []), 'mission-gate'],
  };
}

/**
 * @param {object} merged coordinated decision (after pretool reconciliation)
 * @returns {Promise<object>} merged, possibly converted to a bounded mission-continuation block; never throws
 */
export async function evaluateMissionGate({ merged, projectRoot, payload = {}, ownerStop = false, now = Date.now() } = {}) {
  try {
    if (ownerStop || !merged) return merged;
    // Never double-block or relax: any existing block / terminal release stands as is.
    if (merged.decision === 'block' || merged.loopBreak === true || merged.pretoolBlocked === true || merged.blockedOutcome === true) return merged;
    let config = null;
    try { config = JSON.parse((await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, '')); } catch { /* defaults */ }
    if (config?.mission?.enabled === false) return merged;
    const store = await import('./mission/store.mjs');
    const sid = String(payload?.session_id || payload?.sessionId || 'default').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80) || 'default';
    const active = store.readActive(projectRoot);
    const mid = active?.sessions?.[sid]?.missionId || active?.activeMissionId;
    if (!mid) return merged;
    const gm = await import('./mission/graph.mjs');
    const g = await gm.loadGraph({ projectRoot, missionId: mid });
    // R8-6/R8-7: questions and pure prohibitions are never work to verify; older-version kinds are re-checked.
    try { g.reclassifyLive?.(); } catch { /* best-effort */ }
    const live = typeof gm.isLiveReq === 'function' ? gm.isLiveReq
      : (r) => (r.status === 'active' || r.status === 'conflict') && r.kind !== 'question';
    let hasPlan = false;
    try { hasPlan = fsSync.existsSync(path.join(store.missionDir(projectRoot, mid), 'events.jsonl')) && Boolean((await import('./mission/plan.mjs')).readPlan(projectRoot, mid, { now })); } catch { /* no plan */ }
    if (!hasPlan && !Object.values(g.state.reqs).some(live)) return merged;
    // V5-09: another session controls this mission. Its lease refuses this session's plan writes and dispatches, so asking
    // this session to continue the work could only loop.
    const lease = (await import('./mission/controller.mjs')).controllerStatus(projectRoot, mid, { now });
    if (lease.active && lease.owner !== sid) return { ...merged, systemMessage: [merged.systemMessage, `[ukit-mission] session ${lease.owner} (generation ${lease.generation}) controls this mission; stop released here, the open work stays with that session (not completion).`].filter(Boolean).join('\n') };
    // R6-1: the completion gate released this Stop as a WAIT on a pending host background job/agent.
    // Blocking cannot produce that result, so the mission gate releases too (advisory, no block budget).
    if (typeof merged.waitingOn === 'string' && merged.waitingOn) {
      return { ...merged, systemMessage: [merged.systemMessage, `[ukit-mission] waiting on ${merged.waitingOn}; the mission continues when its task-notification arrives (not completion).`].filter(Boolean).join('\n') };
    }

    // R8-3: a read-only turn (completion gate released a no-mutation stop, or the latest user prompt is a
    // question or only asks for a report) asked for an answer, not a change: advise, never block or count against the loop-breaker.
    const readOnlyRelease = typeof merged.gateRelease === 'string' && /no-mutation|planning-only/.test(merged.gateRelease);
    let questionTurn = false;
    // "src/b.js must export c" names a change to a file: a work order, not a standing rule, so it still counts beside another order.
    // It is a second order only when another order names a file and none of that order's files is this clause's: "it must be 2" next to
    // "Fix it" describes the one order's own target, so it does not count.
    const filesIn = (text) => String(text).match(/[\w.-]+\/[\w./-]*\w|\w[\w-]*\.[a-z]{1,4}\b/gi) ?? [];
    const fileOrder = (text, orders) => /\b(?:must|should|needs? to|shall)\b/i.test(text) && filesIn(text).length > 0
      && orders.some((o) => filesIn(o).length > 0 && !filesIn(o).some((f) => filesIn(text).includes(f)));
    let foreign = new Set(); let joined = () => false; let oneOrder = () => false; let askedNow = null; let askedStamp = null; let beyondGit = (text) => text; let gitAndTest = () => false;
    try {
      const prompts = (await import('./mission/journal.mjs')).listPrompts(projectRoot, mid, { origin: 'user' });
      const cm = await import('./mission/classify.mjs');
      oneOrder = cm.restsOnOneOrder;
      joined = cm.joinsSeveralOrders;
      beyondGit = cm.beyondProvenGit;
      gitAndTest = cm.isGitAndTestRun;
      const scope = cm.otherSessionReqs({ prompts, reqs: g.state.reqs, sid });
      foreign = scope.foreign;
      const lastUser = (scope.ownPrompts.length ? scope.ownPrompts : prompts).slice(-1)[0];
      // A bare "continue" resumes the prompt before it: its requirements are the ones in scope, while the one-refusal count
      // (askedStamp) belongs to the go-on prompt itself.
      // With nothing before it to resume (a new session told "continue"), the go-on prompt adopts all earlier work: no current-prompt limit.
      const resumed = [...(scope.ownPrompts.length ? scope.ownPrompts : prompts)].reverse().find((p) => !cm.isBareContinuation(p.text)) || null;
      askedNow = resumed?.promptId ?? null; askedStamp = lastUser?.promptId ?? null;
      const asked = resumed?.text || lastUser?.text;
      if (asked) {
        questionTurn = cm.classifyPrompt({ text: asked, requirements: [] })?.relation?.type === 'question'
          || (declaredReadOnly(asked) === true && classifyTaskSemantics({ promptText: asked }).taskKind === 'READ_ONLY'); // "research only", "run the tests and tell me": the reply is the work
      }
    } catch { /* classification is advisory */ }
    if (readOnlyRelease || questionTurn) {
      return { ...merged, systemMessage: [merged.systemMessage, '[ukit-mission] read-only turn: no change was requested, so open mission items are not enforced on this stop (not completion).'].filter(Boolean).join('\n') };
    }

    // Durable plan (substantial multi-step work only; absent for small tasks): its next eligible step drives a bounded
    // continuation, an awaited job releases as a wait, and an exhausted continuation persists an honest SUSPENDED state.
    const planOut = hasPlan ? await evaluatePlanGate({ merged, projectRoot, missionId: mid, store, now }) : null;
    // The reply to a continuation is what the owner reads last, so it carries the language bound to the mission.
    const lang = (await import('./mission/language.mjs')).bindDelivery({ projectRoot, missionId: mid, config }).delivery === 'vi' ? ` ${VI_REPLY}` : '';
    if (planOut) return planOut.decision === 'block' ? { ...planOut, reason: `${planOut.reason}${await closingMessage()}${lang}` } : planOut;
    if (!Object.values(g.state.reqs).some(live)) return merged;
    // Owner decision: a check that ran after the last source edit and shows no failure lets the turn end. The open items stay
    // unverified in the graph (strict receipts still close them for release and close-check); nothing is blocked or claimed.
    // Only the current prompt's items: an earlier prompt's open item keeps its own gate. The end was verified by the completion
    // gate itself (a strict pass or a light check), so the items of this prompt are not asked for again.
    // Several joined orders (numbered, "also", several changes) are not closed by one check: they keep the gate below.
    if ((merged.gateRelease === 'light-verified' || merged.completeVerified === true) && askedNow
      && Object.entries(g.state.reqs).every(([id, r]) => !live(r) || foreign.has(id) || r.promptId === askedNow)
      && !(joined((() => {
        const open = Object.entries(g.state.reqs).filter(([id, r]) => live(r) && !foreign.has(id)).map(([, r]) => r);
        const orders = open.filter((r) => r.kind !== 'constraint').map((r) => r.text);
        return open.filter((r) => r.kind !== 'constraint' || fileOrder(r.text, orders)).map((r) => r.text);
      })()))) return merged;

    // Ledger evidence: a passing verification receipt newer than the task's done claim verifies its ACs.
    let receipt = await newestPassingVerification(projectRoot, sid);
    // One small order, changed and then tested: the agent of such a task files no progress, so its open item is not a gap. Several orders
    // are never closed by one check.
    const open = g.isComplete().missing.filter((id) => !foreign.has(id)).map((id) => g.state.reqs[id]);
    // A git/scheduled-job order has no test to run: the completion gate's native proof of it closes it the same way, but
    // only the order of this prompt; earlier items, claimed done or not, still need their own evidence.
    const operated = merged.operationClosable === true && !hasPlan && open.length > 0 && open.every((r) => r.promptId === askedNow);
    const rest = open.map((r) => beyondGit(r.text, merged.provenGit)).filter(Boolean);
    // Git's proof closes an order only when nothing but the proven steps was ordered. A scheduled job has no step to
    // take out of the text, so there the order itself must be a single one.
    const nativeOnly = operated && open.length <= 4 && (merged.provenGit?.length ? !rest.length : oneOrder(rest));
    // "commit and run the tests": git's proof and a passing test of this session, asked for before it ran, close it.
    const ranBoth = operated && Boolean(receipt?.tested) && open.every((r) => (r.ts || 0) <= receipt.ts && gitAndTest(r.text, merged.provenGit));
    if (nativeOnly) receipt = { ts: now, wrote: now, closing: true, ref: `operation:${askedNow}` };
    // What is left of an order after its proven git steps ("fix it") is not proven by git: it needs its test.
    const single = ranBoth || nativeOnly || (Boolean(receipt?.closing) && !hasPlan && open.length <= 4 && open.every((r) => (r.ts || 0) <= receipt.wrote) && (!rest.length || oneOrder(rest)));
    if (receipt) {
      let head = null;
      try { head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: projectRoot, encoding: 'utf8', timeout: 700 }).stdout?.trim() || null; } catch { /* no git */ }
      let changed = false;
      for (const t of Object.values(g.state.tasks)) {
        const only = single && ['ready', 'in_progress', 'pending'].includes(t.status) && (t.reqIds || []).some((id) => open.some((r) => r.id === id));
        if (!only && (operated || t.status !== 'done_unverified' || (t.ts || 0) > receipt.ts)) continue;
        for (const acId of t.acIds || []) {
          const ac = g.state.acs[acId];
          if (!ac || ac.status === 'verified' || (ac.evidence || []).some((e) => e.ref === receipt.ref)) continue;
          if (g.recordEvidence(acId, { kind: 'receipt', ref: receipt.ref, gitRev: head, ts: receipt.ts, producer: producerOf({ command: `stop-receipt ${String(receipt.ref).slice(0, 180)}` }) })) changed = true;
        }
      }
      if (changed) await gm.persistGraph(g, { projectRoot, missionId: mid });
    }

    const done = g.isComplete();
    if (done.complete) {
      await missionGateEmit(projectRoot, 'MISSION_COMPLETED_VERIFIED', { missionId: mid });
      return merged;
    }
    const othersTask = (t) => foreign.size > 0 && (t?.reqIds || []).length > 0 && t.reqIds.every((id) => foreign.has(id));
    const othersRef = (ref) => foreign.has(ref) || othersTask(g.state.tasks[ref]) || othersTask(g.state.tasks[g.state.acs[ref]?.taskId]);
    // The end-of-turn decision enforces the current owner prompt's requirements only (no plan): earlier prompts' items stay
    // recorded and visible, and release and close-check still enforce them.
    const curScope = !hasPlan && askedNow
      ? new Set(Object.entries(g.state.reqs).filter(([id, r]) => live(r) && !foreign.has(id) && r.promptId === askedNow).map(([id]) => id)) : null;
    const olderReq = (id) => Boolean(curScope) && Boolean(g.state.reqs[id]) && !curScope.has(id);
    const olderTask = (t) => Boolean(curScope) && (t?.reqIds || []).length > 0 && t.reqIds.every((id) => !curScope.has(id));
    const missingAll = done.missing.filter((id) => !foreign.has(id));
    const missing = missingAll.filter((id) => !olderReq(id));
    const drift = (await import('./mission/drift.mjs')).detectDrift(g, { now })
      .filter((f) => f.severity === 'warn' && MISSION_DRIFT_ACTIONABLE.has(f.code) && !othersRef(f.ref) && !olderReq(f.ref) && !olderTask(g.state.tasks[f.ref]));
    const ready = g.readySet().filter((t) => !othersTask(t) && !olderTask(t));
    // Work claimed done but never verified still needs a verification step (evidence, not claims, closes an AC).
    const unverified = Object.values(g.state.tasks).filter((t) => t.status === 'done_unverified' && !g.state.blockers?.[t.id] && !othersTask(t) && !olderTask(t));
    const items = [
      ...ready.map((t) => `${t.id} ${String(t.title).slice(0, 80)}`),
      ...unverified.map((t) => `verify ${t.id} ${String(t.title).slice(0, 60)}`),
      ...drift.map((f) => `${f.code} ${f.ref}`),
    ];
    const advise = (text) => ({ ...merged, systemMessage: [merged.systemMessage, text].filter(Boolean).join('\n') });
    if (!items.length) {
      const blocked = Object.keys(g.state.blockers || {}).filter((id) => !othersRef(id));
      if (!blocked.length && missingAll.length > missing.length) return advise(`[ukit-mission] ${missingAll.length - missing.length} open requirement(s) of earlier prompts stay recorded and unverified; this stop is decided on the current prompt only (release and close-check still enforce them).`);
      if (!blocked.length) return foreign.size && done.missing.length > missing.length ? advise(`[ukit-mission] ${done.missing.length - missing.length} open requirement(s) belong to another session of this project; they stay open there and are not enforced on this stop.`) : merged;
      await missionGateEmit(projectRoot, 'RECOVERY_BLOCKED', { missionId: mid, blockedTasks: blocked.length });
      return advise(`[ukit-mission] BLOCKED: ${missing.length} requirement(s) unverified; remaining work is blocked (${blocked.slice(0, 3).join(', ')}) with no READY independent task. Stop released; report the blockers verbatim.`);
    }

    // A job of this session that is still running reports back by itself and wakes the session: blocking now can only make
    // it poll. The items stay open and are asked for at the next Stop after the job has ended.
    const running = sid ? (await import('./mission/goal.mjs')).goalStatus(projectRoot, mid, sid)?.openJobs || [] : [];
    if (running.length) return advise(`[ukit-mission] waiting on ${running.length} background job(s) of this session (${running.slice(0, 3).map((j) => j.taskId || j.toolUseId).join(', ')}); ${missing.length} requirement(s) stay open and unverified. Do not start a duplicate; continue when the result arrives.`);

    // Bounded: same unresolved state at most MISSION_GATE_MAX_SAME times, MISSION_GATE_MAX_BLOCKS per mission,
    // and the loop-breaker (policyOwner 'mission-gate') counts these blocks too.
    const gateFile = path.join(store.missionDir(projectRoot, mid), 'gate.json');
    const st = store.readJsonFile(gateFile, null) || { blocks: 0, sig: '', same: 0 };
    const sig = crypto.createHash('sha1').update(`${g.state.rev}|${items.join(',')}`).digest('hex').slice(0, 12);
    const same = sig === st.sig ? (st.same || 0) + 1 : 0;
    if (same >= MISSION_GATE_MAX_SAME || (st.blocks || 0) >= MISSION_GATE_MAX_BLOCKS) {
      await missionGateEmit(projectRoot, 'RECOVERY_BLOCKED', { missionId: mid, reason: 'no-progress' });
      return advise(`[ukit-mission] stop released: no mission progress since the last continuation (${items.length} item(s) still open). Not approval; ${missing.length} requirement(s) remain unverified.`);
    }
    // At most one refusal per owner prompt: this prompt was already asked to continue once; the next end passes, unverified.
    if (!hasPlan && askedStamp && st.promptId === askedStamp && (st.blocks || 0) > 0) {
      return advise(`[ukit-mission] stop released: this owner prompt was already asked once to continue; ${missing.length} requirement(s) stay open and unverified (not approval).`);
    }
    try { store.writeJsonAtomicFile(gateFile, { blocks: (st.blocks || 0) + 1, sig, same, ts: now, ...(askedStamp ? { promptId: askedStamp } : {}) }); } catch { /* counter is best-effort */ }
    await missionGateEmit(projectRoot, 'MISSION_CONTINUED', { missionId: mid, ready: ready.length, unverified: unverified.length, drift: drift.length });
    const named = items.slice(0, 3).join('; ');
    // Earlier prompts' open items are not what is asked for again, but they are named so they are never silently dropped.
    const earlier = missingAll.filter((id) => olderReq(id)).slice(0, 3).map((id) => `${id} ${String(g.state.reqs[id]?.text || '').slice(0, 70)}`);
    const earlierNote = earlier.length ? ` Earlier prompts still open and unverified: ${earlier.join('; ')}.` : '';
    return {
      ...merged,
      decision: 'block',
      reason: `UKit mission continuity: ${missing.length} requirement(s) (${missing.slice(0, 3).join(', ')}) lack verified acceptance evidence. Next: ${named}${items.length > 3 ? ` (+${items.length - 3} more)` : ''}.${earlierNote} Continue the mission, or state BLOCKED with the reason; todo-completed or planned work is not verification.${await closingMessage()}${lang}`,
      policyOwner: 'mission-gate',
      policies: [...(merged.policies || []), 'mission-gate'],
    };
  } catch {
    return merged;
  }
}

// ─── Orchestration ────────────────────────────────────────────────────────
/**
 * One coordinator invocation: event guard → once-per-stop dedupe → completion
 * evaluator (once) → watchdog evaluator (once) → ordered merge. Returns
 * `{ skip, merged }`; `skip` is a reason string when nothing may be emitted.
 */
/** Rescue integration: returns the active rescue state (RECOVERING/ROLLOVER_PENDING) or null. Never throws. */
export async function rescueStopGate({ projectRoot, ownerStop = false } = {}) {
  try {
    const rs = await import('./rescue/recovery-state.mjs');
    const st = await rs.readState({ root: projectRoot });
    if (ownerStop) {
      if (st.state !== 'PAUSED_OWNER_STOP' && st.state !== 'BLOCKED') {
        await rs.transition({ root: projectRoot, from: st.state, to: 'PAUSED_OWNER_STOP', eventId: `owner-stop:${st.version}:${st.state}`, reason: 'owner-stop' });
      }
      return null;
    }
    return st.state === 'RECOVERING' || st.state === 'ROLLOVER_PENDING' ? st.state : null;
  } catch { return null; }
}

export async function runStopCoordinator({
  projectRoot,
  payload = {},
  rawInput = '',
  now = Date.now(),
  dedupeWindowMs = DEDUPE_WINDOW_MS,
  lockBudgetMs = LOCK_BUDGET_MS,
  ledgerBudgetMs = LEDGER_BUDGET_MS,
} = {}) {
  const event = payload?.hook_event_name;
  if (typeof event === 'string' && event && event !== 'Stop') {
    return { skip: `ignored event: ${event}`, merged: null };
  }

  const explicitSession = [payload.session_id, payload.sessionId].find(value => typeof value === 'string' && value.trim());
  const sessionKey = explicitSession || (typeof payload?.transcript_path === 'string' && payload.transcript_path ? payload.transcript_path : 'no-session');

  // Explicit user control must outrank even an in-flight duplicate claim.
  const interruption = await detectUserInterruption(
    typeof payload?.transcript_path === 'string' ? payload.transcript_path : null,
  );
  if (interruption.kind) {
    return {
      skip: null,
      merged: {
        decision: null,
        terminalOutcome: 'WAIT_FOR_APPROVAL',
        systemMessage:
          `[ukit-stop-coordinator] stop allowed: the user requested ${interruption.kind}. ` +
          `No verification or continuation is forced; run state is preserved. ` +
          `Resume by asking to continue (or /ukit:handoff-fullstack).`,
        policyOwner: 'user-interruption',
        policies: ['user-interruption'],
      },
    };
  }

  // Provider quota / rate limit: a genuine external pause. Release the stop with
  // an advisory, mark the cursor PAUSED via the shared `Paused: yes` contract
  // (`Phase:` untouched), and never report completion for this stop.
  try {
    const quotaSignal = await detectQuotaPauseSignal({
      transcriptPath: typeof payload?.transcript_path === 'string' ? payload.transcript_path : null,
      // Only a structured hook-payload error counts; raw input text is free-form.
      extraText: payload?.error != null ? JSON.stringify(payload.error) : '',
    });
    if (quotaSignal) {
      const runRoot = await resolveRunRoot(projectRoot, payload?.cwd);
      let ownership;
      try {
        const { resolveCursorApplicability } = await import('./handoff-provenance.mjs');
        ownership = await resolveCursorApplicability({ projectRoot, runRoot, sessionId: explicitSession });
      } catch {
        ownership = { status: 'UNKNOWN', reason: 'handoff provenance runtime unavailable' };
      }
      const pause = ownership.status === 'OWNED' ? await markRunCursorPaused(runRoot) : null;
      return {
        skip: null,
        merged: {
          decision: null,
          reason: undefined,
          quotaPause: true,
          // This early return bypasses the shared terminalOutcome assignment
          // below, so the paused outcome is stamped here: a quota pause waits,
          // it is never COMPLETE.
          terminalOutcome: 'WAIT_FOR_APPROVAL',
          systemMessage:
            `[ukit-stop-coordinator] stop released: a provider quota/rate-limit signal ("${quotaSignal}") ` +
            `was detected. ` + (pause?.ok
              ? 'The run cursor is marked PAUSED; nothing was resumed or completed. '
              : ownership.status !== 'OWNED'
                ? `The run cursor was not changed (ownership ${ownership.status}: ${ownership.reason}); nothing was resumed or completed. `
                : 'The run cursor could not be paused; nothing was resumed or completed. ')
            + 'Continue in a NEW message (or /ukit:handoff-fullstack) once the quota resets.',
          policyOwner: 'quota-pause',
          policies: ['quota-pause'],
        },
      };
    }
  } catch { /* advisory lane: detection failure never changes the stop */ }

  const ownerStop = await releaseForOwnerStop({ projectRoot, payload });
  // Context rescue (fail-open): owner STOP wins over recovery; while recovering/rolling over, release with an advisory.
  const rescueGate = await rescueStopGate({ projectRoot, ownerStop: !!ownerStop });
  if (rescueGate && !ownerStop) {
    return {
      skip: null,
      merged: {
        decision: null,
        terminalOutcome: 'WAIT_FOR_APPROVAL',
        systemMessage: `[ukit-stop-coordinator] stop released: context rescue is ${rescueGate} outside this session; no continuation is forced. Run \`ukit rescue status\` to follow it.`,
        policyOwner: 'context-rescue',
        policies: ['context-rescue'],
      },
    };
  }
  if (ownerStop) {
    return {
      skip: null,
      merged: {
        decision: null,
        terminalOutcome: 'WAIT_FOR_APPROVAL',
        systemMessage: ownerStop.systemMessage,
        policyOwner: 'owner-stop',
        policies: ['owner-stop'],
      },
    };
  }

  const initialInput = await stopCoordinationInput({ projectRoot, payload });
  const dedupeKey = initialInput.key;
  const claimToken = crypto.randomUUID();
  if (await alreadyCoordinatedThisStop({ projectRoot, sessionKey: dedupeKey, now, dedupeWindowMs, lockBudgetMs, replayOnlyBlocked: true, claimToken })) {
    // Suppress duplicate evaluator mutations, not the safety decision. Empty
    // output is permission to stop to the host, even if the first call blocked.
    try {
      const state = JSON.parse(await fs.readFile(path.join(projectRoot, '.ukit/storage/cache/stop-coordinator/state.json'), 'utf8'));
      const decision = state.stopClaims?.[dedupeKey]?.decision;
      if (decision?.decision === 'block') {
        if (decision.terminalCompletionBlocked !== true || decision.policyOwner !== 'task-watchdog') return { skip: null, merged: decision };
        // A watchdog block over terminal completion is still a Stop attempt. Count it in the same
        // no-progress breaker as freshly evaluated decisions; otherwise a fast
        // reentrant chain can replay one block forever without advancing it.
        try {
          const loop = await import('./loop-state.mjs');
          const progressExtra = await missionLoopProgress(projectRoot, payload);
          const merged = await loop.applyLoopBreak({ merged: decision, projectRoot, runRoot: await resolveRunRoot(projectRoot, payload?.cwd), payload, sessionKey, now, lockBudgetMs, progressExtra });
          if (merged.loopBreak === true) merged.terminalOutcome = 'BLOCKED_AND_STOP';
          return { skip: null, merged };
        } catch { return { skip: null, merged: decision }; }
      }
    } catch { /* an in-flight/failed first call cannot authorize completion */ }
    return { skip: null, merged: { decision: 'block',
      reason: 'UKit completion gate: Stop evaluation ownership is pending or unavailable (duplicate, claim capacity, or lock contention). No evaluator was admitted and no completion has been verified; a subsequent Stop can recheck ownership.',
      policyOwner: 'stop-coordinator', policies: ['stop-dedupe'] } };
  }

  let completion = null;
  const failures = {};
  try {
    completion = await evaluateCompletionPolicy({ projectRoot, rawInput, budgetMs: ledgerBudgetMs });
  } catch (error) {
    failures.completion = error?.message || String(error);
    if (error?.code === 'UKIT_EVALUATOR_TIMEOUT') failures.completionTimedOut = true;
    // Raw detail is loud on stderr; the parsed decision stays redacted.
    process.stderr.write(`[ukit-stop-coordinator] completion evaluator failed: ${failures.completion}\n`);
  }

  const runRoot = await resolveRunRoot(projectRoot, payload?.cwd);
  let ownership;
  try {
    const { resolveCursorApplicability } = await import('./handoff-provenance.mjs');
    ownership = await resolveCursorApplicability({ projectRoot, runRoot, sessionId: explicitSession });
  } catch {
    ownership = { status: 'UNKNOWN', reason: 'handoff provenance runtime unavailable' };
  }
  // Field-telemetry #5 (2026-11-20): an UNKNOWN ownership beside a terminal
  // cursor (`Phase: done`, not paused) has no run to protect. Emitting "report
  // BLOCKED and reconcile provenance" on every stop there produced ~2,500
  // advisories (BAGuide 1,680, CKit 283) and marked healthy stops BLOCKED.
  // OWNED cursors still go through evaluateHandoffCursor (ExitPredicate); only
  // the UNKNOWN advisory/blockedOutcome lane is quieted.
  if (ownership.status === 'UNKNOWN' && ownership.reason !== 'run cursor absent') {
    try {
      const cursorText = await fs.readFile(path.join(runRoot, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
      const phase = /^Phase:[ \t]*(\S+)/im.exec(cursorText)?.[1]?.toLowerCase();
      const { PAUSED_YES_LINE } = await import('./handoff-intent.mjs');
      if (phase === 'done' && !PAUSED_YES_LINE.test(cursorText)) {
        ownership = { status: 'NOT_OWNED', reason: 'terminal run cursor (Phase: done)' };
      }
    } catch { /* unreadable cursor keeps the strict UNKNOWN lane */ }
  }
  if (ownership.reason === 'run cursor absent') {
    try {
      const watchdogRuntime = await import('./task-watchdog.mjs');
      const tasks = await watchdogRuntime.listInProgressTasks(projectRoot);
      if (tasks.length) ownership = { status: 'UNKNOWN', reason: 'watchdog tasks exist without a run cursor' };
    } catch {
      ownership = { status: 'UNKNOWN', reason: 'watchdog task inventory unavailable' };
    }
  }
  let watchdog = null;
  try {
    const watchdogRuntime = await import(new URL('./task-watchdog.mjs', import.meta.url).href);
    // Evaluating the watchdog writes anchors and hard-trip counters; do not
    // enter it until the cursor's binding proves this task owns that run.
    watchdog = ownership.status === 'OWNED'
      ? await watchdogRuntime.evaluateStopWatchdog({
        projectRoot, now, lockBudgetMs, cycle: await readRunCycle(runRoot),
      })
      : { kind: 'none' };
  } catch (error) {
    failures.watchdog = error?.message || String(error);
    process.stderr.write(`[ukit-stop-coordinator] task-watchdog evaluator failed: ${failures.watchdog}\n`);
  }

  let handoff = null;
  try {
    handoff = ownership.status === 'OWNED' ? await evaluateHandoffCursor({
      projectRoot,
      runRoot,
      now,
      lockBudgetMs,
      transcriptPath: typeof payload?.transcript_path === 'string' ? payload.transcript_path : null,
      stopHookActive: payload?.stop_hook_active === true,
      completionKind: completion?.kind ?? null,
      ownership,
    }) : ownership.status === 'UNKNOWN' && ownership.reason !== 'run cursor absent'
      ? { kind: 'advisory', systemMessage: `[ukit-stop-coordinator] handoff ownership UNKNOWN (${ownership.reason}); cursor and watchdog were not changed. Run completion is unproven; report BLOCKED and reconcile provenance before resuming.` }
      : { kind: 'none' };
  } catch (error) {
    failures.handoff = error?.message || String(error);
    process.stderr.write(`[ukit-stop-coordinator] handoff-cursor evaluator failed: ${failures.handoff}\n`);
  }

  // PreToolUse block-breaker read (advisory, fail-open): the session's active exhausted
  // denial, scoped to the CURRENT per-session route task. A missing/corrupt breaker or a
  // stale entry (owner task changed / window expired) reads as null and never changes
  // the verdict — no global fallback, no blanket release, no guard reset.
  let pretoolDenial = null;
  try {
    const breaker = await import('./block-breaker.mjs');
    pretoolDenial = breaker.readActiveExhaustedBreaker({ projectRoot, payload, now });
  } catch { /* advisory lane: an unreadable breaker never changes the stop verdict */ }

  let merged = coordinateStopDecisions({ completion, watchdog, handoff, failures });
  if (completion?.outcome === 'blocked' && completion?.complete === false) merged.terminalCompletionBlocked = true;
  if (ownership.status === 'UNKNOWN' && ownership.reason !== 'run cursor absent' && merged.decision !== 'block') merged.blockedOutcome = true;

  // Reconcile BEFORE the loop-breaker so a conflicting block is already released when
  // the loop detector looks at the decision (the loop-state lane independently ignores
  // pretool denials and must not re-block a released one). Unique insertion point.
  if (pretoolDenial) {
    try {
      merged = reconcilePretoolDenial(merged, pretoolDenial);
    } catch { /* advisory: reconciliation failure keeps the original decision */ }
  }

  // Mission continuity gate (WP5): fail-open, advisory-first; owner STOP already released above.
  merged = await evaluateMissionGate({ merged, projectRoot, payload, ownerStop: false, now });

  // Bounded loop detection (fail-closed infra block keeps its own cap).
  try {
    const loop = await import('./loop-state.mjs');
    // Same shared progress input as the watchdog-replay path above (missionLoopProgress).
    const progressExtra = await missionLoopProgress(projectRoot, payload);
    merged = await loop.applyLoopBreak({ merged, projectRoot, runRoot: await resolveRunRoot(projectRoot, payload?.cwd), payload, sessionKey, now, lockBudgetMs, progressExtra });
  } catch { /* detector failure keeps the original decision */ }

  // Termination contract (label only; no new hook, no LLM): every coordinated stop ends in one
  // outcome. A loop-breaker release is BLOCKED_AND_STOP, never approval; a PAUSED run
  // (user interruption or quota pause) waits — it is never COMPLETE.
  // Advisory label only (nothing consumes it); a gate block approves nothing.
  // v5 addition (not in v3.9): the final assistant message hands doable steps back to the owner. One block per
  // turn (never on a reentrant Stop), never over an existing block/release, read-only turns and subagents release.
  try {
    const { evaluateHandback } = await import('./stop-handback.mjs');
    const { readRouteState } = await import('./execution-ledger.mjs');
    const routeState = await readRouteState(projectRoot, payload);
    const handback = await evaluateHandback({ payload, merged, reentrant: reentrantStop, routeState });
    if (handback) { merged.decision = 'block'; merged.reason = handback.reason; merged.policyOwner = 'handback-gate'; (merged.policies ||= []).push('handback-gate'); }
  } catch { /* advisory: never changes the stop */ }
  // uiux verify reminder: ONE continuation per task (marker written before emit), never over an existing block/release,
  // never on a re-entrant Stop. The model-visible channel for a Stop is `reason`, so this is a single bounded block.
  try {
    if (merged.decision !== 'block' && !reentrantStop && merged.loopBreak !== true && merged.pretoolBlocked !== true
      && merged.blockedOutcome !== true && merged.quotaPause !== true && handoff?.waitForApproval !== true && !merged.waitingOn) {
      const { uiuxStopReminder } = await import('../uiux/stop-reminder.mjs');
      const reminder = await uiuxStopReminder({ projectRoot, payload });
      if (reminder) { merged.decision = 'block'; merged.reason = reminder; merged.policyOwner = 'uiux-verify-reminder'; (merged.policies ||= []).push('uiux-verify-reminder'); }
    }
  } catch { /* advisory: never changes the stop */ }

  merged.terminalOutcome = merged.decision === 'block' ? 'CONTINUE_REQUIRED'
    : merged.loopBreak === true || merged.blockedOutcome === true || merged.pretoolBlocked === true ? 'BLOCKED_AND_STOP'
    : merged.quotaPause === true || handoff?.waitForApproval === true ? 'WAIT_FOR_APPROVAL' : 'COMPLETE_AND_STOP';

  // V5-02 #086/#284: when the session carries a native Claude `/goal`, record which component owns the next action
  // (UKit Stop gate vs the host goal evaluator); the other signal is an input. Advisory: never changes the decision.
  try {
    const { recordStopContinuation } = await import('./mission/native-goal.mjs');
    const owner = await recordStopContinuation({ projectRoot, payload, merged });
    if (owner) merged.continuationOwner = owner.owner;
  } catch { /* advisory: never changes the stop */ }

  // C85 TASK-015 (BL-015): advisory review-policy verdict. The evaluator runs
  // only when a route record exists; its action + namedCheck are recorded on
  // the output and a review-policy receipt lands in decisions.tsv. The gate's
  // own block logic is unchanged — a non-finish verdict only surfaces as a
  // systemMessage note, never a block.
  let playbookTelemetry = null;
  try {
    const reviewPolicy = await evaluateStopReviewPolicy({
      projectRoot,
      completionKind: completion?.kind ?? null,
      payload,
    });
    if (reviewPolicy) {
      merged.reviewPolicy = reviewPolicy;
      playbookTelemetry = reviewPolicy.playbook?.telemetry ?? null;
      if (reviewPolicy.playbook?.acceptance?.applicable) {
        merged.playbookAcceptance = reviewPolicy.playbook.acceptance;
        const dispatch = reviewPolicy.playbook.reviewDispatch;
        const notes = [
          playbookExecutionNote(reviewPolicy.playbook.acceptance),
          dispatch ? `review dispatch (advisory): Agent subagent_type=${dispatch.subagent_type} effort=${dispatch.effort} — ${dispatch.reason}. ${dispatch.brief}` : null,
        ].filter(Boolean);
        if (notes.length) {
          merged.systemMessage = merged.systemMessage ? `${merged.systemMessage}\n${notes.join('\n')}` : notes.join('\n');
        }
      }
      if (reviewPolicy.action !== 'finish') {
        const note = `[ukit-stop-coordinator] review policy (advisory): ${reviewPolicy.action}`
          + (reviewPolicy.namedCheck ? ` — ${reviewPolicy.namedCheck}` : '')
          + (Array.isArray(reviewPolicy.signalsHit) && reviewPolicy.signalsHit.length
            ? ` (signals: ${reviewPolicy.signalsHit.join(', ')})` : '');
        merged.systemMessage = merged.systemMessage
          ? `${merged.systemMessage}\n${note}`
          : note;
      }
    }
  } catch { /* advisory verdicts never affect the stop decision */ }

  // C100 MB-1b: stage-gated (default off) shadow capture of per-call usage
  // metadata from the host transcript. Observation only; never affects the
  // stop decision and never throws.
  try {
    const { captureUsageShadow } = await import('./usage-capture.mjs');
    await captureUsageShadow({ projectRoot, payload });
  } catch { /* advisory */ }


  // TASK-005 (FR-005): the coordinator's terminal verdict lands ONE
  // `outcome.observed` record per coordinated stop — the merged evaluator
  // decision is the session's honest outcome at this stop. Fire-and-forget:
  // awaited inside the emit module's own 250ms bound; any failure returns
  // null and never changes the decision the caller is about to emit.
  {
    const stopOutcomeVerdict = merged.decision === 'block' ? 'BLOCKED'
      : merged.pretoolBlocked === true || merged.blockedOutcome === true ? 'BLOCKED'
      : typeof merged.systemMessage === 'string' && merged.systemMessage ? 'INCONCLUSIVE'
      : 'VERIFIED';
    // runId joins ledger-emitted outcomes on the same session identity the
    // ledger derives (run-<session>); transcript-only payloads hash the path
    // instead of leaking it; 'no-session' stays null (missing-data contract).
    const outcomePayload = sessionKey === 'no-session'
      ? payload
      : ((typeof payload?.session_id === 'string' && payload.session_id)
        || (typeof payload?.sessionId === 'string' && payload.sessionId)
        ? { session_id: sessionKey }
        : { transcript_path: sessionKey });
    try {
      const emitModule = await loadOutcomeEmitModule();
      if (!emitModule || typeof emitModule.buildOutcomeObservedRecord !== 'function'
        || typeof emitModule.emitOutcomeObserved !== 'function') {
        throw new Error('Outcome telemetry unavailable');
      }
      const outcomeRecord = emitModule.buildOutcomeObservedRecord({
        outcome: {
          verdict: stopOutcomeVerdict,
          source: 'stop-coordinator',
          routeId: null,
          routeFingerprint: null,
          ledgerKey: null,
          runId: emitModule.outcomeRunId(outcomePayload),
          evidenceIds: [],
          cost: { latencyMs: null, rounds: null },
          reviewActions: [],
          ...(playbookTelemetry ? { playbook: playbookTelemetry } : {}),
        },
        projectRoot,
        payload: typeof payload?.session_id === 'string' && payload.session_id ? payload : outcomePayload,
        env: process.env,
      });
      await emitModule.emitOutcomeObserved({ projectRoot, record: outcomeRecord, deadlineMs: 200 });
    } catch { /* telemetry never blocks or delays the stop decision */ }
  }

  // Publish the decision only for the exact coordination claim we evaluated.
  // Concurrent later Stops must never receive an earlier task's cached result.
  const evaluatedInput = await stopCoordinationInput({ projectRoot, payload });
  const evaluatedKey = initialInput.currency === evaluatedInput.currency ? evaluatedInput.key : dedupeKey;
  await publishStopDecision({ projectRoot, key: dedupeKey, evaluatedKey, claimToken, decision: merged, now, lockBudgetMs });
  return { skip: null, merged };
}

const VI_REPLY = 'Write the final reply to the owner in Vietnamese.';
/** The block reason with the language bound to the session's mission. Added at output, so loop detection never sees it. */
export async function replyLanguageReason({ merged, projectRoot, payload = {} }) {
  const reason = merged.reason;
  try {
    if (!reason || reason.includes(VI_REPLY)) return reason;
    const store = await import('./mission/store.mjs');
    const sid = String(payload?.session_id || payload?.sessionId || 'default').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
    const missionId = store.readActive(projectRoot)?.sessions?.[sid]?.missionId;
    if (!missionId) return reason;
    let config = null;
    try { config = JSON.parse((await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, '')); } catch { /* defaults */ }
    return (await import('./mission/language.mjs')).bindDelivery({ projectRoot, missionId, config }).delivery === 'vi' ? `${reason}\n${VI_REPLY}` : reason;
  } catch { return reason; }
}

// ─── CLI ──────────────────────────────────────────────────────────────────
async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(String(chunk));
  return chunks.join('');
}

async function main() {
  // The self-deadline is armed once at module load (env-gated). A bare CLI run
  // leaves it off, matching execution-ledger.mjs's posture.
  const rawInput = await readStdin();
  let payload = {};
  try {
    payload = JSON.parse(rawInput || '{}') || {};
  } catch {
    payload = {}; // malformed payload: forward the raw text to the ledger, which owns crash counting
  }
  setReentrantStop(payload?.stop_hook_active === true);
  const projectRoot = process.env.CLAUDE_PROJECT_DIR || payload?.cwd || process.cwd();
  const { skip, merged } = await runStopCoordinator({ projectRoot, payload, rawInput, now: Date.now() });
  if (skip || !merged) return;
  if (merged.decision === 'block' && merged.policyOwner === 'fail-closed' && reentrantStop) {
    emitReentrantInfrastructureRelease();
    return;
  }

  // Synchronous writes through the shared emission gate: the deadline timer can fire
  // between any two turns of the event loop, and an already-written decision must never
  // be followed by a second (deadline) block on the same Stop.
  if (merged.decision === 'block') {
    // One JSON line: the single decision, its provenance, and — when an advisory
    // lane failed or has news — the verbatim note. undefined fields are omitted.
    //
    // `reason` is fed to the MODEL as the continuation prompt — Claude Code does
    // NOT display it to the user. Only `systemMessage` is user-visible, so a
    // blocked stop must surface its reason there too: without it the turn just
    // "stops and restarts" with no explanation, which reads as the agent
    // stalling and forces the user to type "continue".
    const firstLine = String(merged.reason || '').split('\n', 1)[0] || 'reason unavailable';
    const blockNote = `[UKit] Stop blocked — ${merged.policyOwner}: ${firstLine}`;
    const reason = await replyLanguageReason({ merged, projectRoot, payload });
    writeDecisionLine({
      decision: 'block',
      reason,
      systemMessage: merged.systemMessage ? `${blockNote}\n${merged.systemMessage}` : blockNote,
      policyOwner: merged.policyOwner,
    });
    return;
  }
  if (merged.systemMessage) {
    writeDecisionLine({ systemMessage: merged.systemMessage, policyOwner: merged.policyOwner,
      ...(merged.blockedOutcome ? { outcome: 'blocked', complete: false } : {}),
    });
  }
  // Neither → silent release: both policies decided "complete".
}

// Compare real paths: under a symlinked root import.meta.url is the real path while argv[1] keeps the symlinked
// spelling, also when the link has another name (stop-gate.mjs → stop-coordinator.mjs). Importing this module must
// never run main(). argv[1] is the entry node already executed, so its realpath never stalls; plain importers are
// skipped by basename.
function isDirectRun() {
  const argvPath = process.argv[1];
  if (!argvPath) return false;
  const selfPath = path.resolve(argvPath);
  let selfUrlPath = null;
  try {
    selfUrlPath = fileURLToPath(import.meta.url);
  } catch {
    selfUrlPath = null;
  }
  if (selfUrlPath && selfUrlPath === selfPath) return true;
  if (!selfUrlPath) return false;
  let realArgPath = null;
  try {
    realArgPath = fsSync.realpathSync(selfPath);
  } catch {
    realArgPath = null;
  }
  if (realArgPath && realArgPath !== selfPath) {
    let realSelfPath = null;
    try {
      realSelfPath = fsSync.realpathSync(selfUrlPath);
    } catch {
      realSelfPath = selfUrlPath;
    }
    return realArgPath === realSelfPath;
  }
  // BUG-C22-01: skip fs entirely for non-matching importers — a stalled mount
  // must not park the event loop during `await import` inside an armed deadline.
  if (path.basename(selfUrlPath) !== path.basename(selfPath)) return false;
  try {
    return fsSync.realpathSync(selfUrlPath) === fsSync.realpathSync(selfPath);
  } catch {
    return selfUrlPath === selfPath;
  }
}

if (isDirectRun()) {
  main().catch((error) => {
    // Last-resort failure INSIDE the coordinator: still fail-closed, still redacted.
    process.stderr.write(`[ukit-stop-coordinator] ${error?.message || error}\n`);
    if (reentrantStop) { emitReentrantInfrastructureRelease(); return; }
    writeDecisionLine({ decision: 'block', reason: redactInfrastructureReason(), policyOwner: 'fail-closed' });
  });
}
