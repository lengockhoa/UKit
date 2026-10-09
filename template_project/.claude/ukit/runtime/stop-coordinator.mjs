#!/usr/bin/env node
/**
 * stop-coordinator.mjs — the ONE Stop decision coordinator (TASK-025, PLAN §2 H17).
 *
 * H17: `.claude/settings.json` used to register BOTH `completion-gate.sh` and
 * `task-watchdog.sh` on the Stop event. Each hook evaluated its own policy and each
 * could emit `decision: block`, so a single Stop could produce two continuation
 * decisions and two state mutations (completion gate continuation counter + watchdog
 * hard-block counter). This module replaces that with one coordinator:
 *
 *   - it evaluates the completion policy by spawning execution-ledger.mjs
 *     `--evaluate-stop` exactly once (the ledger owns its own counting semantics);
 *   - it evaluates the watchdog policy in-process through task-watchdog.mjs's
 *     exported `evaluateStopWatchdog` exactly once;
 *   - it evaluates the handoff-cursor policy in-process: while
 *     `docs/AI_HANDOFF/RUN.md` carries `Phase:` other than `done`/`blocked`, a
 *     handoff-fullstack run is still in flight and the stop is bounced back with
 *     the cursor's `Next:` step — this is what keeps an overnight run moving
 *     after a recap instead of stalling idle. When RUN.md carries an
 *     `ExitPredicate:` line (mechanic #7), `Phase: done` is accepted only if the
 *     predicate evaluates true — `all(index:all-done, git:clean,
 *     file-exists:<relpath>)` terms checked mechanically, no eval, no shell-out.
 *     A stalled-cursor breaker releases the stop if the cursor has not advanced
 *     across `stopGateMaxStalledBlocks` consecutive blocked stops (same liveness
 *     shape as the ledger's noProgressCount breaker), and its advisory reports
 *     the predicate state so a plateau is visible;
 *   - it merges the three evaluator results with a deterministic owner order —
 *     fail-closed completion failure > completion block > handoff-cursor block >
 *     watchdog block > merged advisory > silent release — and emits AT MOST ONE
 *     Stop JSON line;
 *   - a lock-scoped once-per-stop guard makes a legacy double-registered Stop
 *     (old settings.json still listing both hooks) inert: the second coordinator
 *     invocation for the same session inside the dedupe window emits nothing and
 *     mutates nothing, so counters still move at most once.
 *
 * Failure posture (security test row):
 *   - The completion gate is the fail-closed blocker. If it fails to produce a
 *     verdict (missing script, spawn error, non-zero exit, unparseable output,
 *     budget overrun) the coordinator BLOCKS fail-closed with a fixed, redacted
 *     infrastructure reason — raw failure detail goes to stderr only, never into
 *     the parsed decision (mirrors execution-ledger's own crash counter posture).
 *   - The watchdog is an advisory lane. Its failure never decides anything; the
 *     other evaluator's decision stands and the failure is reported verbatim in
 *     the emitted `systemMessage` (stderr carries it too).
 *
 * Exports (independently testable — tests import the module directly):
 *   DEDUPE_WINDOW_MS            — same-session Stop invocations closer than this are
 *                                 treated as one event (a recovery turn takes >>2s).
 *   redactInfrastructureReason  — the fixed redacted block reason for a failed
 *                                 fail-closed blocker; never repeats its input.
 *   redactDeadlineReason        — the fixed redacted block reason for a deadline
 *                                 overrun (budget, not crash — same redaction).
 *   emitDeadlineBlock           — the deadline path's single fail-closed emission.
 *   normalizeEvaluatorStdout    — ledger stdout → { kind, reason?, systemMessage? }.
 *   coordinateStopDecisions     — the pure ordered merge; owns ordering + provenance
 *                                 only (evaluators stay independently testable).
 *   evaluateHandoffCursor       — in-process RUN.md lane; advisory on any failure.
 *   evaluateCompletionPolicy    — spawns the ledger once, returns the normalized
 *                                 completion evaluator result (throws on failure).
 *   runStopCoordinator          — event guard + dedupe + both evaluators + merge.
 *
 * Like every UKit hook runtime this fails loud and stays inside the hook deadline:
 * a self-kill timer honours UKIT_HOOK_DEADLINE_MS (default 3000ms), the ledger child
 * gets a bounded budget, and every path exits 0.
 *
 * Deadline posture (fix round 1 — reviewer critical): the deadline is the LAST line
 * of defence for the fail-closed blocker, so it must not be a silent exit. The
 * wrapper (`completion-gate.sh`) reads "exit 0 with empty stdout" as a clean release,
 * which meant a coordinator that hit its own deadline while the completion evaluator
 * hung RELEASED Stop instead of blocking it. The deadline now emits the same fixed
 * redacted fail-closed block (synchronously, so process.exit cannot drop a buffered
 * pipe write) and reaps any in-flight evaluator child before exiting.
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

import { withAsyncLock } from './async-lock.mjs';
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

// Orphan-leak guard (2.4.1 / TASK-025): completion-gate.sh spawns this as
// `node "$SCRIPT"`, so a host that kills the bash wrapper would reparent a
// wedged coordinator to launchd. The env-gated arm is hook-only — CLI/tests
// never set UKIT_HOOK_DEADLINE_MS, so this stays inert there.
//
// A hung completion evaluator keeps the event loop alive, which is exactly when this
// timer fires — and firing it without a decision used to hand the wrapper a silent
// release. The canonical self-kill line below is kept verbatim (the shipped-hook
// watchdog gate in tests/consistency/hookWatchdogCoverage.test.js enforces it), so the
// fail-closed block is emitted from a synchronous `exit` handler registered alongside
// it: `process.exit` discards any write that comes after it, but `exit` listeners run
// before the process actually terminates.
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
  return 'UKit stop coordinator: this stop exceeded the hook deadline before the fail-closed completion evaluator could decide, so the stop is blocked fail-closed (details withheld). Run: ukit install, then re-send the task in a new message.';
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
export function emitDeadlineBlock() {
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

// Fixed budget slices inside the default 3000ms hook deadline: the ledger child
// gets the larger slice, each watchdog lock acquisition gets a short one.
const LEDGER_BUDGET_MS = 1500;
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
    return { kind: 'advisory', systemMessage: parsed.systemMessage };
  }
  return { kind: 'complete' };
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
    let reason = redactInfrastructureReason();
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
        reject(new Error(`completion evaluator exceeded its ${budgetMs}ms budget and was killed`));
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
  routeSummary.verificationRecipe = serialized;
  if (artifactClass) routeSummary.artifactClass = artifactClass;
  else delete routeSummary.artifactClass;
  await writeJsonAtomicLocal(statePath, state);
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
export async function evaluateStopReviewPolicy({ projectRoot, completionKind = null } = {}) {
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
      signals: routeSummary.suspicionSignals ?? {},
      doneCriteria,
      evidenceClasses: [],
      fixLoopCount: Number.isFinite(historySignals.fixLoopCount) ? historySignals.fixLoopCount : 0,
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
    routeSummary.reviewRounds = Number.isFinite(decision.reviewRounds) ? decision.reviewRounds : round;
    routeSummary.lastReviewPolicy = {
      action: decision.action,
      namedCheck: decision.namedCheck ?? null,
      signalsHit: Array.isArray(decision.signalsHit) ? decision.signalsHit : [],
      at: new Date().toISOString(),
    };
    await writeJsonAtomicLocal(statePath, state);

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
      await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8'),
    );
    const gate = parsed?.handoff?.fullstack;
    return {
      enabled: typeof gate?.stopGateEnabled === 'boolean' ? gate.stopGateEnabled : HANDOFF_CURSOR_DEFAULTS.enabled,
      maxStalledBlocks: Number.isFinite(gate?.stopGateMaxStalledBlocks)
        ? Math.max(1, gate.stopGateMaxStalledBlocks)
        : HANDOFF_CURSOR_DEFAULTS.maxStalledBlocks,
      scope: gate?.stopGateScope === 'project' || gate?.stopGateScope === 'session'
        ? gate.stopGateScope
        : HANDOFF_CURSOR_DEFAULTS.scope,
    };
  } catch {
    return { ...HANDOFF_CURSOR_DEFAULTS };
  }
}

function parseRunCursor(text) {
  const field = (name) => (String(text).match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1] || '').trim();
  return {
    command: field('Command'),
    goal: field('Goal'),
    phase: field('Phase'),
    cursor: field('Cursor'),
    next: field('Next'),
    exitPredicate: field('ExitPredicate'),
  };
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
  const TERM_RE = /^(index:all-done|git:clean|file-exists:[^\s,]+)$/;
  return terms.every((t) => TERM_RE.test(t)) ? terms : null;
}

/**
 * `index:all-done` — every TASK-xxx row in docs/AI_HANDOFF/INDEX.md is in a
 * terminal-success status (`done` or `cancelled_superseded`). An unreadable or
 * taskless INDEX cannot prove all-done, so the term fails.
 */
async function evalIndexAllDone(projectRoot) {
  let text;
  try {
    text = await fs.readFile(path.join(projectRoot, 'docs', 'AI_HANDOFF', 'INDEX.md'), 'utf8');
  } catch {
    return { pass: false, detail: 'INDEX.md unreadable' };
  }
  const rows = String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^\|\s*TASK-/i.test(line));
  if (rows.length === 0) return { pass: false, detail: 'INDEX.md has no task rows' };
  const failing = [];
  for (const row of rows) {
    const cells = row.split('|').map((c) => c.trim()).filter(Boolean);
    const status = (cells[4] || '').toLowerCase();
    if (status !== 'done' && status !== 'cancelled_superseded') {
      failing.push(`${cells[0]}=${cells[4] || '?'}`);
    }
  }
  return failing.length === 0
    ? { pass: true, detail: `${rows.length} task row(s) done` }
    : { pass: false, detail: `not done: ${failing.join(', ')}` };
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

/**
 * Evaluate the RUN.md `ExitPredicate:` expression. Returns
 * `{ ok, terms: [{term, pass, detail}] }`; `ok` is false when the expression is
 * malformed (unsatisfiable). Advisory like the rest of the lane — a thrown
 * error becomes a failed term, never an exception.
 */
async function evaluateExitPredicate(projectRoot, expr) {
  const terms = parseExitPredicate(expr);
  if (!terms) {
    return { ok: false, terms: [{ term: String(expr || '').trim() || '(empty)', pass: false, detail: 'malformed predicate' }] };
  }
  const results = [];
  for (const term of terms) {
    let r;
    try {
      if (term === 'index:all-done') r = await evalIndexAllDone(projectRoot);
      else if (term === 'git:clean') r = evalGitClean(projectRoot);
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

// ─── Session intent (does THIS session CURRENTLY drive the run?) ──────────
// Structured-evidence rules live in the shared handoff-intent module so the
// SessionStart resume hook and this Stop lane classify a transcript identically.
// Only the MOST RECENT handoff intent counts: a session that ran
// /ukit:handoff-fullstack earlier and has since run /ukit:handoff-create is
// planning, not implementing, and must not be bounced into a stale RUN.md. The
// converse also holds — a create-then-fullstack session reacquires ownership.
// Evidence is structured only (real user-turn command tags, Skill calls,
// SessionStart resume injections); raw text is never used, because the marker
// strings also appear in tool output, bash commands and source files any session
// may read (TASK-007).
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
 * resets the streak. Returns the committed streak count.
 *
 * RC-4: a lock-busy acquisition used to return null, and the release branch
 * required `streak !== null` — so a leaked state lock froze the
 * stopGateMaxStalledBlocks breaker forever and the handoff-cursor lane became an
 * unbounded bounce loop. The breaker must ALWAYS advance: on lock-busy (or any
 * lock error) the same read-modify-write runs best-effort unlocked. A lost tick
 * under a racing writer only delays the cap by one stop; a frozen breaker loops
 * forever. Only a genuinely unwritable state file still returns null.
 */
async function bumpHandoffStallCount({ projectRoot, signature, lockBudgetMs }) {
  const statePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'stop-coordinator', 'state.json');
  const bump = async () => {
    let current = {};
    try {
      current = JSON.parse(await fs.readFile(statePath, 'utf8')) || {};
    } catch {}
    const prev = current.handoff || {};
    const count = prev.signature === signature ? (Number(prev.count) || 0) + 1 : 1;
    await fs.mkdir(path.dirname(statePath), { recursive: true });
    await fs.writeFile(
      statePath,
      `${JSON.stringify({ ...current, handoff: { signature, count } }, null, 1)}\n`,
      'utf8',
    );
    return count;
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
    return null;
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
 * un-advancing cursor has already bounced `maxStalledBlocks` stops in a row
 * (liveness breaker — the gate must never be an unstoppable loop).
 *
 * Exit predicate (mechanic #7): when RUN.md carries an `ExitPredicate:` line,
 * `Phase: done` is only accepted if the predicate evaluates true — a `done`
 * claim with failing terms is bounced back with the per-term state. A missing
 * predicate keeps the legacy phase-only release; `Phase: blocked` stays
 * terminal either way. The predicate is never relaxed: the stalled-cursor
 * advisory reports its state so a plateau is visible, not silent.
 *
 * Advisory lane: EVERY failure path returns { kind: 'none' }, never throws.
 */
export async function evaluateHandoffCursor({ projectRoot, runRoot = projectRoot, now = Date.now(), lockBudgetMs = LOCK_BUDGET_MS, transcriptPath = null, stopHookActive = false } = {}) {
  // `runRoot` is the checkout whose RUN.md cursor this session may be held to: the
  // git-verified linked worktree when the session runs in one, else `projectRoot`.
  // Policy (gate config) stays with `projectRoot`; the cursor, its exit predicate
  // and its stall state are per-checkout.
  const gate = await loadHandoffGateConfig(projectRoot);
  if (!gate.enabled) return { kind: 'none' };

  let text;
  try {
    text = await fs.readFile(path.join(runRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
  } catch {
    return { kind: 'none' };
  }
  const { command, goal, phase, cursor, next, exitPredicate } = parseRunCursor(text);
  // Shared terminal predicate — tests/handoff/cycle21 greps this exact shape across
  // all four RUN.md consumers; keep `^(done|blocked)` as one expression.
  const terminal = String(phase).match(/^(done|blocked)\b/i)?.[1]?.toLowerCase() || '';
  if (!phase || terminal === 'blocked') {
    return { kind: 'none' };
  }
  if (terminal === 'done' && !exitPredicate) return { kind: 'none' }; // legacy phase-only release

  // Session scope: a run owned by another session (or abandoned) must not
  // hijack an unrelated session, and a session whose CURRENT intent is planning
  // must not be bounced into a stale run. Only a positive "scanned the whole
  // transcript, latest intent is not fullstack" releases; unknown (null) keeps
  // the block, so a real run is never released by a lost read.
  const transcriptOwner = gate.scope === 'session' ? await transcriptShowsHandoffRun(transcriptPath) : true;
  if (gate.scope === 'session' && transcriptOwner === false) {
    return { kind: 'none' };
  }

  if (terminal === 'done') {
    let predicate;
    try {
      predicate = await evaluateExitPredicate(runRoot, exitPredicate);
    } catch {
      return { kind: 'none' }; // advisory lane: evaluator failure never wedges a stop
    }
    if (predicate.ok) return { kind: 'none' };
    const lines = [
      'UKit handoff run claims `Phase: done` but its ExitPredicate is not satisfied — this',
      'stop is refused. "Done" means the predicate the planner wrote at P2 evaluates true;',
      'a plateau is not a stop and the predicate is never relaxed.',
      '',
      `  Goal:           ${goal || '(not recorded)'}`,
      `  ExitPredicate:  ${exitPredicate}`,
      `  Predicate state: ${formatPredicateState(predicate)}`,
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

  // PAUSED run: never force continuation.
  const intentMod = await loadHandoffIntentModule();
  if (intentMod?.runCursorPaused?.(text) === true) {
    return {
      kind: 'advisory',
      waitForApproval: true,
      systemMessage: '[ukit-stop-coordinator] handoff run is PAUSED: stop allowed, nothing is resumed or forced. '
        + 'Only an explicit user instruction (/ukit:handoff-fullstack or "continue") lifts the pause.',
    };
  }

  const signature = `${phase}|${cursor}|${next}`;
  const streak = await bumpHandoffStallCount({ projectRoot: runRoot, signature, lockBudgetMs });
  // Reentrancy valve (stop_hook_active): Claude Code sets it when this Stop fires
  // inside the continuation turn WE forced. The same cursor signature seen again
  // (streak > 1) means that continuation made no cursor progress — blocking again
  // is a no-progress loop, so release once instead of waiting for the stalled cap.
  // A moved cursor resets the streak to 1 and keeps blocking (real progress).
  if (stopHookActive === true && streak !== null && streak > 1) {
    return {
      kind: 'advisory',
      systemMessage:
        `[ukit-stop-coordinator] handoff-cursor released this reentrant stop (stop_hook_active): ` +
        `the run cursor ("${signature}") did not advance during the forced continuation. ` +
        `RUN.md is untouched; resume with /ukit:handoff-fullstack or clear with /ukit:handoff-clear.`,
    };
  }
  if (streak !== null && streak > gate.maxStalledBlocks) {
    let predicateState = 'no ExitPredicate recorded';
    if (exitPredicate) {
      try {
        predicateState = formatPredicateState(await evaluateExitPredicate(runRoot, exitPredicate));
      } catch {
        predicateState = 'predicate evaluation failed';
      }
    }
    return {
      kind: 'advisory',
      systemMessage:
        `[ukit-stop-coordinator] handoff-cursor released this stop: the run cursor ` +
        `("${signature}") has not advanced across ${streak - 1} consecutive blocked stops ` +
        `(cap ${gate.maxStalledBlocks}), so the gate treats the run as stalled rather than ` +
        `looping forever. ExitPredicate state: ${predicateState}. ` +
        `Inspect docs/AI_HANDOFF/RUN.md and docs/AI_HANDOFF/INDEX.md; ` +
        `the run can be resumed with /ukit:handoff-fullstack or cleared with /ukit:handoff-clear.`,
    };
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
const SYNTHETIC_USER_PREFIX = /^(?:<system-reminder|<task-notification|<local-command|<user-prompt-submit-hook|Stop hook feedback|\[ukit|Caveat:|\[Request interrupted)/i;
const RESUME_COMMAND_TAG = /^<command-name>\/?(?:ukit:)?handoff-(?:fullstack|implement)(?![\w-])/;

function genuineUserText(entry) {
  if (!entry || entry.type !== 'user' || entry.isSidechain === true || entry.isMeta === true) return null;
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
  text = text.trim();
  if (!text || SYNTHETIC_USER_PREFIX.test(text)) return null;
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
      if (text.length > INTERRUPT_MAX_TEXT) continue;
      if (CANCEL_RE.test(text)) return { kind: 'cancel' };
      if (PAUSE_RE.test(text)) return { kind: 'pause' };
      if (RESUME_RE.test(text)) return { kind: null };
    }
    return { kind: null };
  } catch {
    return { kind: null };
  } finally {
    try { await handle?.close(); } catch {}
  }
}

// ─── Once-per-stop guard ──────────────────────────────────────────────────
/**
 * Lock-scoped dedupe: persist `{ lastStop: { key, ts } }` and report whether this
 * invocation is a same-session duplicate inside the window. Fail-open — an
 * unreadable/unlockable dedupe state must never disable the Stop coordinator.
 */
export async function alreadyCoordinatedThisStop({ projectRoot, sessionKey, now, dedupeWindowMs, lockBudgetMs }) {
  const statePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'stop-coordinator', 'state.json');
  try {
    const outcome = await withAsyncLock(statePath, { deadlineMs: lockBudgetMs }, async () => {
      let current = { lastStop: null };
      try {
        current = JSON.parse(await fs.readFile(statePath, 'utf8')) || current;
      } catch {}
      const last = current.lastStop;
      const lastTs = Number(last?.ts);
      if (last && last.key === sessionKey && Number.isFinite(lastTs) && now - lastTs >= 0 && now - lastTs < dedupeWindowMs) {
        return true;
      }
      await fs.mkdir(path.dirname(statePath), { recursive: true });
      // BUG-C23-08: spread `current` — a bare { lastStop } write erased the
      // `handoff` stall-streak slot written by bumpHandoffStallCount, which ran
      // AFTER this dedupe write each invocation → count always read 1 and the
      // FR-004 liveness breaker could never fire.
      await fs.writeFile(statePath, `${JSON.stringify({ ...current, lastStop: { key: sessionKey, ts: now } }, null, 1)}\n`, 'utf8');
      return false;
    });
    return outcome.ok ? outcome.value === true : false;
  } catch {
    return false;
  }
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

// ─── Orchestration ────────────────────────────────────────────────────────
/**
 * One coordinator invocation: event guard → once-per-stop dedupe → completion
 * evaluator (once) → watchdog evaluator (once) → ordered merge. Returns
 * `{ skip, merged }`; `skip` is a reason string when nothing may be emitted.
 */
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

  const sessionKey = typeof payload?.session_id === 'string' && payload.session_id
    ? payload.session_id
    : (typeof payload?.transcript_path === 'string' && payload.transcript_path ? payload.transcript_path : 'no-session');
  if (await alreadyCoordinatedThisStop({ projectRoot, sessionKey, now, dedupeWindowMs, lockBudgetMs })) {
    return { skip: 'duplicate Stop invocation for this session inside the dedupe window', merged: null };
  }

  // User pause/cancel outranks every lane: release, change nothing (RUN.md, tasks,
  // branches, worktrees stay as they are so the run can be resumed).
  const interruption = await detectUserInterruption(
    typeof payload?.transcript_path === 'string' ? payload.transcript_path : null,
  );
  if (interruption.kind) {
    return {
      skip: null,
      merged: {
        decision: null,
        reason: undefined,
        systemMessage:
          `[ukit-stop-coordinator] stop allowed: the user requested ${interruption.kind}. ` +
          `No verification or continuation is forced; run state is preserved. ` +
          `Resume by asking to continue (or /ukit:handoff-fullstack).`,
        policyOwner: 'user-interruption',
        policies: ['user-interruption'],
      },
    };
  }

  let completion = null;
  const failures = {};
  try {
    completion = await evaluateCompletionPolicy({ projectRoot, rawInput, budgetMs: ledgerBudgetMs });
  } catch (error) {
    failures.completion = error?.message || String(error);
    // Raw detail is loud on stderr; the parsed decision stays redacted.
    process.stderr.write(`[ukit-stop-coordinator] completion evaluator failed: ${failures.completion}\n`);
  }

  let watchdog = null;
  try {
    const watchdogRuntime = await import(new URL('./task-watchdog.mjs', import.meta.url).href);
    watchdog = await watchdogRuntime.evaluateStopWatchdog({ projectRoot, now, lockBudgetMs });
  } catch (error) {
    failures.watchdog = error?.message || String(error);
    process.stderr.write(`[ukit-stop-coordinator] task-watchdog evaluator failed: ${failures.watchdog}\n`);
  }
  let handoff = null;
  try {
    handoff = await evaluateHandoffCursor({
      projectRoot,
      runRoot: await resolveRunRoot(projectRoot, payload?.cwd),
      now,
      lockBudgetMs,
      transcriptPath: typeof payload?.transcript_path === 'string' ? payload.transcript_path : null,
      stopHookActive: payload?.stop_hook_active === true,
    });
  } catch (error) {
    failures.handoff = error?.message || String(error);
    process.stderr.write(`[ukit-stop-coordinator] handoff-cursor evaluator failed: ${failures.handoff}\n`);
  }

  let merged = coordinateStopDecisions({ completion, watchdog, handoff, failures });

  // Bounded loop detection (fail-closed infra block keeps its own cap).
  try {
    const loop = await import('./loop-state.mjs');
    merged = await loop.applyLoopBreak({ merged, projectRoot, runRoot: await resolveRunRoot(projectRoot, payload?.cwd), payload, sessionKey, now, lockBudgetMs });
  } catch { /* detector failure keeps the original decision */ }

  // Termination contract (label only; no new hook, no LLM): every coordinated stop ends in one
  // outcome. A loop-breaker release is BLOCKED_AND_STOP, never approval; a PAUSED run waits.
  // Advisory label only (nothing consumes it); a gate block approves nothing.
  merged.terminalOutcome = merged.decision === 'block' ? 'CONTINUE_REQUIRED'
    : merged.loopBreak === true ? 'BLOCKED_AND_STOP'
    : handoff?.waitForApproval === true ? 'WAIT_FOR_APPROVAL' : 'COMPLETE_AND_STOP';

  // C85 TASK-015 (BL-015): advisory review-policy verdict. The evaluator runs
  // only when a route record exists; its action + namedCheck are recorded on
  // the output and a review-policy receipt lands in decisions.tsv. The gate's
  // own block logic is unchanged — a non-finish verdict only surfaces as a
  // systemMessage note, never a block.
  try {
    const reviewPolicy = await evaluateStopReviewPolicy({
      projectRoot,
      completionKind: completion?.kind ?? null,
    });
    if (reviewPolicy) {
      merged.reviewPolicy = reviewPolicy;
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
      : typeof merged.systemMessage === 'string' && merged.systemMessage ? 'INCONCLUSIVE'
      : 'VERIFIED';
    // runId joins ledger-emitted outcomes on the same session identity the
    // ledger derives (run-<session>); transcript-only payloads hash the path
    // instead of leaking it; 'no-session' stays null (missing-data contract).
    const outcomePayload = sessionKey === 'no-session'
      ? payload
      : (typeof payload?.session_id === 'string' && payload.session_id
        ? { session_id: sessionKey }
        : { transcript_path: sessionKey });
    try {
      const emitModule = await loadOutcomeEmitModule();
      if (!emitModule || typeof emitModule.buildOutcomeObservedRecord !== 'function'
        || typeof emitModule.emitOutcomeObserved !== 'function') {
        return { skip: null, merged };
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
        },
        projectRoot,
        payload: typeof payload?.session_id === 'string' && payload.session_id ? payload : outcomePayload,
        env: process.env,
      });
      await emitModule.emitOutcomeObserved({ projectRoot, record: outcomeRecord, deadlineMs: 200 });
    } catch { /* telemetry never blocks or delays the stop decision */ }
  }

  return { skip: null, merged };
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
  const projectRoot = process.env.CLAUDE_PROJECT_DIR || payload?.cwd || process.cwd();
  const { skip, merged } = await runStopCoordinator({ projectRoot, payload, rawInput, now: Date.now() });
  if (skip || !merged) return;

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
    writeDecisionLine({
      decision: 'block',
      reason: merged.reason,
      systemMessage: merged.systemMessage ? `${blockNote}\n${merged.systemMessage}` : blockNote,
      policyOwner: merged.policyOwner,
    });
    return;
  }
  if (merged.systemMessage) {
    writeDecisionLine({ systemMessage: merged.systemMessage, policyOwner: merged.policyOwner });
  }
  // Neither → silent release: both policies decided "complete".
}

// Compare real paths (same shape as execution-ledger.mjs): a project under a
// symlinked root makes import.meta.url resolve to the real path while argv[1]
// keeps the symlinked spelling. Importing this module must never run main().
function isDirectRun() {
  const argvPath = process.argv[1];
  if (!argvPath) return false;
  const selfPath = path.resolve(argvPath);
  let selfUrlPath = null;
  try {
    selfUrlPath = new URL(import.meta.url).pathname;
  } catch {
    selfUrlPath = null;
  }
  if (selfUrlPath && selfUrlPath === selfPath) return true;
  // BUG-C22-01: skip fs entirely for non-matching importers — a stalled mount
  // must not park the event loop during `await import` inside an armed deadline.
  if (selfUrlPath && path.basename(selfUrlPath) !== path.basename(selfPath)) return false;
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
    writeDecisionLine({ decision: 'block', reason: redactInfrastructureReason() });
  });
}
