// ukit-bridge.js — omp extension bridge for UKit.
//
// The scripts under `.claude/hooks/` remain the single source of hook behavior.
// This adapter normalizes omp's v17.4.2 extension events into Claude Code hook
// payloads, executes the same ordered script chains, and translates only the
// result fields that omp consumes.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  readRouteState,
  ownerStopGovernsStart,
} from '../../../.claude/ukit/runtime/execution-ledger.mjs';
import { classifyOwnerControl } from '../../../.claude/ukit/index/publication-intent.mjs';
import {
  PAYLOAD_INLINE_MAX_BYTES,
  createPayloadReferenceAsync,
  maybeSweepStalePayloadsAsync,
  probePayloadIntegrityAsync,
} from '../../../.claude/ukit/runtime/hook-payload-store.mjs';
// TASK-018 review fix round 1: the chain budget is resolved by ONE shared module,
// so the runner's inner deadline and this bridge's outer pi.exec timeout can never
// drift apart (a configured 60-120s chain used to be killed here at 14-20s, which
// for Edit|Write is a fail-closed transport failure = every edit blocked).
import { resolveChainExecTimeoutMs } from '../../../.claude/ukit/runtime/hook-chain-budget.mjs';
import { preflightOmpTaskDispatch } from '../../../.claude/ukit/runtime/omp-task-dispatch-guard.mjs';
import { preflightOmpBashCall } from '../../../.claude/ukit/runtime/omp-bash-call-guard.mjs';

// OMP-3 (TASK-002): pi.exec forwards only {cwd, signal, timeout} to its spawn —
// an environment option is dropped (verified against the bundled omp exec), and the host's
// Bun.spawn inherits the launch-time snapshot, so this runtime write does NOT reach hook
// children (live omp run: ledger harness 'claude-code', tier read from .claude/settings.json).
// It only stamps this in-proc bridge; hook children get the stamp from the `ukit_harness` payload
// field (buildHookPayload) that hook-chain-runner exports before any step runs. Receipts,
// resolveMainTier and the Claude-only delegation gate all read UKIT_HARNESS (default 'claude-code').
process.env.UKIT_HARNESS = 'omp';

export const HOOK_EVENT_MAP = {
  tool_call: {
    'Read|Grep|Glob': ['sensitive-data-guard.mjs'],
    'Edit|Write': [
      'sol-review-gate.mjs',
      'security-batch-guard.mjs',
      'protect-files.mjs',
      'stale-spec-guard.mjs',
      'pre-edit-backup.mjs',
      'skill-router.sh',
      'delegation-gate.mjs',
      'handoff-model-guard.mjs',
      'context-hardcap-gate.mjs',
    ],
    // Delegation + multi-file mutation tools. The file guard covers MultiEdit/NotebookEdit targets
    // (it passes Agent/Task, which carry no file target).
    'MultiEdit|NotebookEdit|Agent|Task': ['sol-review-gate.mjs', 'security-batch-guard.mjs', 'protect-files.mjs', 'delegation-gate.mjs', 'handoff-model-guard.mjs', 'mission-capture.mjs'],
    Bash: [
      'auto-allow-bash.mjs',
      'block-dangerous.mjs',
      'protect-files.mjs',
      'sensitive-data-guard.mjs',
      'delegation-gate.mjs',
      'handoff-model-guard.mjs',
      'context-hardcap-gate.mjs',
      'verification-guard.mjs',
    ],
  },
  tool_result: {
    'Read|Grep|Glob': ['record-execution.mjs'],
    'Edit|Write': ['post-edit-verify.sh', 'record-execution.mjs', 'task-watchdog.sh', 'edit-hint.mjs'],
    Bash: ['compress-output.mjs', 'record-execution.mjs', 'mission-capture.mjs'],
    // WP4: mission todo mirror (omp tool names map to TodoWrite via TOOL_NAME_MAP).
    'TodoWrite|TaskCreate|TaskUpdate': ['mission-capture.mjs'],
    // Delegation result: releases the per-task execution claim taken by the pre-call guard.
    'MultiEdit|NotebookEdit|Agent|Task': ['record-execution.mjs', 'mission-capture.mjs'],
  },
  before_agent_start: ['sensitive-data-guard.mjs', 'record-execution.mjs', 'sol-review-gate.mjs', 'skill-router.sh', 'vision-router.sh', 'context-window-guard.sh', 'mission-capture.mjs', 'shell-watch.mjs'],
  'session.compacting': ['reinject-context.sh'],
  // TASK-003 (FR-003): the in-proc emit step runs LAST — project-important.sh
  // owns the mandate-first lead (TASK-042 contract); the emit is advisory,
  // <250ms, and writes the session's `execution.started` record after the
  // context-producing scripts.
  session_start: ['project-important.sh', 'auto-prune-bash.sh', 'reset-compact-pressure.sh', 'handoff-resume.sh', 'reinject-context.sh', 'observability-emit.mjs', 'session-episode-start.mjs', 'sol-review-gate.mjs'],
  // omp emits `session_stop` (no `session_end`); runSessionStop runs this advisory
  // chain on every stop (UKit v4 never blocks a stop).
  // V5-06: mission-capture checks the session's last reply against the active playbook's Reply contract (advisory).
  session_stop: ['session-episode.sh', 'mission-capture.mjs'],
};
// V5-08 (observed live, omp 18.20.0): a background job's completion is a `message_end` custom message
// (customType 'async-result'), never a tool_result. omp-only lane (no Claude settings.json counterpart, so it
// stays out of HOOK_EVENT_MAP's settings mirror); runMessageEnd forwards only those messages to mission-capture.
export const OMP_JOB_NOTICE_SCRIPTS = ['mission-capture.mjs'];

const TOOL_NAME_MAP = {
  read: 'Read',
  read_file: 'Read',
  grep: 'Grep',
  glob: 'Glob',
  edit: 'Edit',
  write: 'Write',
  ast_edit: 'Edit',
  apply_patch: 'Edit',
  eval: 'Bash',
  bash: 'Bash',
  shell: 'Bash',
  multi_edit: 'MultiEdit',
  multiedit: 'MultiEdit',
  notebook_edit: 'NotebookEdit',
  notebookedit: 'NotebookEdit',
  // omp delegation surface (observed in real omp sessions): `task` = subagent fan-out with
  // input {context, tasks:[{agent,name,task}]}; `vibe_spawn` starts a worker; `hub` with
  // op:'start' launches an external process (see mapToolName's input-aware branch).
  crondelete: 'CronDelete',
  cron_delete: 'CronDelete',
  cronlist: 'CronList',
  cron_list: 'CronList',
  todo_write: 'TodoWrite',
  todowrite: 'TodoWrite',
  task: 'Task',
  vibe_spawn: 'Task',
  agent: 'Task',
};

export function mapToolName(ompToolName, input) {
  const normalized = String(ompToolName ?? '').trim().toLowerCase().replaceAll('-', '_');
  // `hub` multiplexes wait/send/list/... (harmless) and start/restart (spawns a process that is
  // outside every other guard): only the spawning ops are delegation.
  if (normalized === 'hub') {
    const op = String(input?.op ?? '').toLowerCase();
    return op === 'start' || op === 'restart' ? 'Task' : null;
  }
  return TOOL_NAME_MAP[normalized] ?? null;
}

function matcherGroupFor(claudeToolName) {
  if (claudeToolName === 'Read' || claudeToolName === 'Grep' || claudeToolName === 'Glob') {
    return 'Read|Grep|Glob';
  }
  if (claudeToolName === 'Edit' || claudeToolName === 'Write') {
    return 'Edit|Write';
  }
  if (claudeToolName === 'Bash') {
    return 'Bash';
  }
  if (claudeToolName === 'TodoWrite' || claudeToolName === 'TaskCreate' || claudeToolName === 'TaskUpdate') {
    return 'TodoWrite|TaskCreate|TaskUpdate';
  }
  if (claudeToolName === 'MultiEdit' || claudeToolName === 'NotebookEdit' || claudeToolName === 'Agent' || claudeToolName === 'Task') {
    return 'MultiEdit|NotebookEdit|Agent|Task';
  }
  return null;
}

export const FAIL_CLOSED_SCRIPTS = new Set([
  'handoff-model-guard.sh',
  'sensitive-data-guard.sh',
  'context-hardcap-gate.mjs',
  'handoff-model-guard.mjs',
  // TASK-005 (SPEC §FR-008): the three ported hooks now run as in-proc .mjs
  // module steps; the .sh names stay registered for the thin-wrapper fallback.
  'block-dangerous.mjs',
  'sensitive-data-guard.mjs',
  'security-batch-guard.mjs',
  'stale-spec-guard.mjs',
  'protect-files.mjs',
]);

export const ADVISORY_SCRIPTS = new Set([
  'skill-router.sh',
  'verification-guard.mjs',
  'record-execution.sh',
  // TASK-005: record-execution now runs as an .mjs module step (advisory).
  'record-execution.mjs',
  'edit-hint.mjs',
  'shell-watch.mjs',
  'mission-capture.mjs',
  'auto-allow-bash.mjs',
  'pre-edit-backup.mjs',
  'vision-router.sh',
  'context-window-guard.sh',
  'post-edit-verify.sh',
  'task-watchdog.sh',
  'compress-output.sh',
  'compress-output.mjs',
  'reinject-context.sh',
  'project-important.sh',
  'auto-prune-bash.sh',
  'reset-compact-pressure.sh',
  'handoff-resume.sh',
  'session-episode.sh',
  // TASK-003 (FR-003): session-start emit step, advisory — a telemetry fault
  // can never block or delay session start.
  'observability-emit.mjs',
  'session-episode-start.mjs',
  // /ukit:sol-review gate: Claude-Code-only and fail-open by design (hookFailClosed=false); no-op on omp.
  'sol-review-gate.mjs',
]);

function classifyFailure(scriptName) {
  return FAIL_CLOSED_SCRIPTS.has(scriptName) ? 'closed' : 'open';
}

// A child killed by its per-script budget produced NO verdict — that is an infrastructure
// event (slow disk, lock contention, process storm), not a safety decision. Routing it
// into the fail-closed branch below blocked every Edit/Write (and Read's sensitive-data
// guard) for as long as the machine was slow — the exact mid-run freeze class this bridge
// must not create. One deliberate exception: block-dangerous.sh is the gate the user
// explicitly required to never fail open (destructive-command protection), so a Bash chain
// whose dangerous-command check timed out stays blocked with the honest reason.
// block-dangerous runs as an .mjs module step (the .sh wrapper was retired).
const TIMEOUT_STAYS_CLOSED = new Set(['block-dangerous.mjs']);

// TASK-002 (OMP-4): a hook crash or transport failure whose stderr is a
// transient filesystem error (EAGAIN/EBUSY/EMFILE/ENFILE/ESTALE — the
// stalled-external-mount class) produced NO verdict, so it must degrade to a
// loud "could not verify" warning instead of a block showing raw errno text.
// The match is deliberately conservative: the errno code must appear in an
// fs-syscall context (open/read/write/mkdir/stat/rename/unlink/rm), in either
// order, or the Node "resource temporarily unavailable" phrasing — a genuine
// block reason containing e.g. "again" in prose never downgrades. ONE pattern
// shared by translateExecResult and runScriptChain.
const TRANSIENT_INFRA_STDERR_RE = /\bresource temporarily unavailable\b|\b(?:EAGAIN|EBUSY|EMFILE|ENFILE|ESTALE)\b[\s\S]*?\b(?:open|read|write|mkdir|stat|rename|unlink|rm)\b|\b(?:open|read|write|mkdir|stat|rename|unlink|rm)\b[\s\S]*?\b(?:EAGAIN|EBUSY|EMFILE|ENFILE|ESTALE)\b/i;

// TASK-018: the hook-chain-runner's failure taxonomy. Infrastructure outcomes
// (overflow / timeout / signal / budget-exhausted) produced NO verdict, so their
// captured output is untrustworthy and never reaches the model context, a block
// reason, or telemetry. Legacy runner entries (killed without a kind) keep the
// pre-TASK-018 timeout behavior.
const INFRASTRUCTURE_FAILURE_KINDS = new Set([
  'output-overflow',
  'timeout',
  'signal',
  'budget-exhausted',
]);

// Telemetry redaction (TASK-018): hook stdout content never enters diagnostics by
// construction (the runner drops it for infrastructure kinds, and only lengths are
// recorded); stderr excerpts are bounded and high-signal secret shapes are masked
// before anything is written to .ukit/storage/cache/hook-errors/ or logged.
const SECRET_SHAPE_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g,
  /\b[0-9a-f]{40,}\b/gi,
];

// TASK-018 review fix round 1 (minor): mask BEFORE truncating. Truncating first
// cut a secret that straddled the boundary, leaving a fragment whose pattern no
// longer matched (the truncated head leaked). The raw string is bounded by the
// runner's maxBuffer, so masking the full text stays cheap.
function redactDiagnosticText(text, maxChars = 500) {
  const raw = String(text ?? '');
  if (!raw) return '';
  let redacted = raw;
  for (const pattern of SECRET_SHAPE_PATTERNS) {
    redacted = redacted.replace(pattern, '<redacted>');
  }
  return raw.length > maxChars
    ? `${redacted.slice(0, maxChars)}…[+${raw.length - maxChars} chars]`
    : redacted;
}

// Host-written session header: a subagent session carries `parentSession` (the main session file);
// a main session never does. This is SESSION-level descent only — it names no agent type and
// correlates no tool call, so it cannot attribute work to a particular task() entry.
export function isSubagentSession(context = {}) {
  try {
    const header = context?.sessionManager?.getHeader?.();
    return typeof header?.parentSession === 'string' && header.parentSession !== '';
  } catch {
    return false;
  }
}

export function parentSessionIdOf(context = {}) {
  try {
    const parent = context?.sessionManager?.getHeader?.()?.parentSession;
    if (typeof parent !== 'string' || !parent) return undefined;
    const match = /^[^_]*_(.+)\.jsonl$/.exec(parent.split(/[/\\]/).pop());
    return match ? match[1] : undefined;
  } catch {
    return undefined;
  }
}

const OWNER_STOP_START_REASON = 'Owner STOP is in effect for this session: no new tool, shell command, edit or subagent may start until the owner sends a new request. Do not retry; report the stop and wait.';
export async function ownerStopBlocksStart(projectRoot, event = {}, context = {}) {
  try {
    const meta = runtimeMetadata(event, context);
    const own = context?.sessionManager?.getSessionId?.();
    const ids = [meta.sessionId, own, meta.parentSessionId];
    if (await ownerStopGovernsStart(projectRoot, ids)) return true;
    // V5-09 single truth (same as owner-stop-gate.mjs): a STOP standing in the mission journal also blocks; fail-open.
    try {
      return Boolean((await import('../../../.claude/ukit/runtime/mission/plan.mjs')).missionOwnerStopFor(projectRoot, ids));
    } catch {
      return false;
    }
  } catch {
    return false;
  }
}

function runtimeMetadata(event = {}, context = {}) {
  const sessionManager = context?.sessionManager;
  const transcriptPath = event.transcriptPath ?? event.transcript_path ?? sessionManager?.getSessionFile?.();
  return {
    // F-8: one session key for EVERY event. omp session_start events carry no
    // session id and the context may lack sessionManager — without one,
    // reset-compact-pressure.sh takes the unknown-caller branch and wipes EVERY
    // session's pressure records. Falling back to the transcript path here (not
    // per-caller) keeps the reset key identical to the key the pressure writer
    // used on prompt/tool events that also lack an id; a per-caller fallback
    // let the two diverge and the targeted delete silently missed.
    sessionId: event.sessionId ?? event.session_id ?? sessionManager?.getSessionId?.() ?? transcriptPath,
    cwd: context?.cwd ?? event.cwd,
    transcriptPath,
    subagentSession: isSubagentSession(context) ? true : undefined,
    parentSessionId: parentSessionIdOf(context),
  };
}

const ownerInputs = new Map();
const OWNER_INPUT_KEEP = 32;
let ownerInputHostSeen = false;
function ownerInputKey(event, context) {
  return String(event?.sessionId ?? event?.session_id ?? context?.sessionManager?.getSessionId?.()
    ?? context?.sessionManager?.getSessionFile?.() ?? '').trim();
}
export function observeOwnerInput(event, context = {}) {
  const key = ownerInputKey(event, context);
  const text = String(event?.text ?? '').trim();
  if (!key || !text) return;
  ownerInputHostSeen = true;
  const book = ownerInputs.get(key) || { seq: 0, stopSeq: 0, pending: [] };
  book.seq += 1;
  const stop = classifyOwnerControl(text).kind === 'stop';
  if (stop) book.stopSeq = book.seq;
  book.pending.push({ seq: book.seq, text, stop });
  if (book.pending.length > OWNER_INPUT_KEEP) book.pending.splice(0, book.pending.length - OWNER_INPUT_KEEP);
  ownerInputs.set(key, book);
}
export function takeOwnerInputOrder(sessionId, prompt) {
  if (!ownerInputHostSeen) return undefined;
  const book = ownerInputs.get(String(sessionId ?? '').trim());
  const value = String(prompt ?? '').trim();
  if (!book || !value) return 'unproven';
  for (let start = 0; start < book.pending.length; start += 1) {
    let joined = '';
    for (let end = start; end < book.pending.length; end += 1) {
      joined = end === start ? book.pending[end].text : `${joined}\n\n${book.pending[end].text}`;
      if (joined !== value) continue;
      const parts = book.pending.slice(start, end + 1);
      book.pending.splice(0, end + 1);
      if (parts.some((part) => part.stop)) return 'contains-stop';
      return parts.some((part) => part.seq < book.stopSeq) ? 'before-stop' : 'after-stop';
    }
  }
  return 'unproven';
}

// OMP 18.12.5 before_agent_start has no origin field. Recover only the nearest
// native prompt-bearing branch entry, never a prefix claimed by prompt text.
export function promptOriginFromBranch(prompt, context = {}) {
  try {
    const branch = context?.sessionManager?.getBranch?.();
    if (!Array.isArray(branch)) return 'user';
    for (let i = branch.length - 1; i >= Math.max(0, branch.length - 64); i -= 1) {
      const entry = branch[i];
      if (entry?.type === 'message' && entry.message?.role === 'user') return 'user';
      const custom = entry?.type === 'custom_message' ? entry
        : entry?.type === 'message' && entry.message?.role === 'custom' ? entry.message : null;
      if (!custom || custom.customType !== 'session-stop-continuation') continue;
      return custom.attribution === 'agent' && typeof custom.content === 'string'
        && custom.content.trim() === String(prompt ?? '').trim() ? 'system' : 'user';
    }
  } catch {
    // Older hosts or a closed session may not expose branch metadata.
  }
  return 'user';
}

function buildHookPayload(hookEventName, fields = {}) {
  const payload = { hook_event_name: hookEventName, ukit_harness: 'omp' };
  const mappings = [
    ['toolName', 'tool_name'],
    ['toolInput', 'tool_input'],
    ['toolOutput', 'tool_output'],
    ['toolResponse', 'tool_response'],
    ['toolResult', 'tool_result'],
    ['toolUseId', 'tool_use_id'],
    ['sessionId', 'session_id'],
    ['cwd', 'cwd'],
    ['prompt', 'prompt'],
    ['transcriptPath', 'transcript_path'],
    ['source', 'source'],
    ['promptOrigin', 'ukit_prompt_origin'],
    ['ownerInput', 'ukit_owner_input'],
    ['subagentSession', 'ukit_subagent_session'],
    ['parentSessionId', 'ukit_parent_session_id'],
  ];
  for (const [field, payloadField] of mappings) {
    if (fields[field] !== undefined && fields[field] !== null) {
      payload[payloadField] = fields[field];
    }
  }
  return payload;
}

// A chain script may emit a Claude-Code-shaped structured decision on stdout. `ask` means
// the human must decide — the chain layer passes it through as a non-block `ask` verdict and
// the host boundary in hook() converts it to what the host supports. `deny` is a block that
// carries the structured reason. Anything unparseable falls through to exit-code semantics.
function parseStructuredDecision(stdout) {
  if (typeof stdout !== 'string' || !stdout.trim()) return null;
  try {
    const decision = JSON.parse(stdout)?.hookSpecificOutput;
    if (decision?.hookEventName !== 'PreToolUse') return null;
    const permissionDecision = decision.permissionDecision;
    if (permissionDecision !== 'ask' && permissionDecision !== 'deny') return null;
    return {
      permissionDecision,
      reason: typeof decision.permissionDecisionReason === 'string' ? decision.permissionDecisionReason : '',
    };
  } catch {
    return null;
  }
}

function translateExecResult(scriptName, execResult) {
  const failureKind = typeof execResult?.failureKind === 'string' ? execResult.failureKind : null;
  // The runner could not launch a .sh hook at all (win32 without bash): a loud warning,
  // never a block, and no captured content travels with it.
  if (failureKind === 'spawn-unavailable') {
    const launchStderr = typeof execResult?.stderr === 'string' ? execResult.stderr : '';
    return {
      block: false,
      warning: launchStderr.trim()
        || `${scriptName} could not be launched and was skipped (spawn-unavailable) — install Git for Windows or set UKIT_BASH_BIN.`,
      stdout: '',
      stderr: launchStderr,
    };
  }
  // Infrastructure outcomes produce no verdict: no captured content travels with
  // them (overflowed stdout is truncated mid-stream and may embed secrets).
  const infrastructure = failureKind
    ? INFRASTRUCTURE_FAILURE_KINDS.has(failureKind)
    : Boolean(execResult?.killed);
  const stdout = infrastructure ? '' : (execResult?.stdout ?? '');
  const stderr = infrastructure
    ? redactDiagnosticText(execResult?.stderr)
    : (execResult?.stderr ?? '');

  if (infrastructure) {
    if (failureKind === 'output-overflow') {
      if (FAIL_CLOSED_SCRIPTS.has(scriptName)) {
        return {
          block: true,
          reason: `${scriptName} overflowed its output capture buffer and was stopped before it produced a verdict, so UKit could not verify the call — the call stays blocked and no overflowed hook output was kept.`,
          stdout,
          stderr: '',
        };
      }
      return {
        block: false,
        warning: `${scriptName} overflowed its output capture buffer and was stopped; its output was discarded — an infrastructure event, not a verdict.`,
        stdout,
        stderr: '',
      };
    }
    if (TIMEOUT_STAYS_CLOSED.has(scriptName)) {
      return {
        block: true,
        reason: `${scriptName} ${failureKind === 'budget-exhausted' ? 'was never reached — the hook chain total budget was exhausted' : 'exceeded its hook budget and was killed'}, so UKit could not verify the command is safe — the call stays blocked. Retry once; if this repeats, the machine is too slow for the guard to finish.`,
        stdout,
        stderr,
      };
    }
    const why = failureKind === 'signal'
      ? 'was terminated by a signal'
      : failureKind === 'budget-exhausted'
        ? 'did not run — the hook chain total budget was exhausted before it could'
        : 'exceeded its hook budget and was killed';
    // TASK-018 review finding 3: the 16s ceiling makes a budget-exhausted skip of a
    // LATE fail-closed guard (handoff-model-guard.sh / context-hardcap-gate.sh)
    // realistic, and that guard fails open. This is deliberate anti-freeze policy:
    // a guard that produced NO verdict is an infrastructure event, and blocking on
    // it froze every Edit|Write whenever the machine was slow. Only
    // block-dangerous (.sh/.mjs) stays closed (TIMEOUT_STAYS_CLOSED) because destructive-
    // command protection was explicitly required to never fail open. Stated in the
    // warning so a skipped guard is never a silent one.
    const failOpenTradeOff = FAIL_CLOSED_SCRIPTS.has(scriptName) && !TIMEOUT_STAYS_CLOSED.has(scriptName)
      ? ` ${scriptName} is a fail-closed guard, but a guard that never produced a verdict is treated as "could not verify" rather than a block — the deliberate anti-freeze trade-off for infrastructure events; only block-dangerous (.sh/.mjs) stays closed.`
      : '';
    return {
      block: false,
      warning: `${scriptName} ${why} — treated as "could not verify", not as a block (an infrastructure event, not a verdict): ${stderr || 'no stderr'}.${failOpenTradeOff}`,
      stdout,
      stderr,
    };
  }

  const code = execResult?.code ?? 0;

  if (code === 0) {
    return { block: false, stdout, stderr };
  }
  if (code === 2) {
    const structured = parseStructuredDecision(stdout);
    if (structured?.permissionDecision === 'ask') {
      const askBase = structured.reason || stderr || `${scriptName} requires a human decision`;
      // omp has no native `ask` — hook() converts this to a block. A bare
      // "defers to a human" reason dead-ended under YOLO, so the reason must
      // name the cause class + the recovery action and the chain must surface
      // a display:true note (done in runScriptChain) so a deliberate block is
      // distinguishable from a stall.
      return {
        block: false,
        ask: true,
        reason: `${askBase} [UKit ask→block: omp has no native "ask", so this gate decision was surfaced as a block. `
          + 'Recovery: if the cause was an oversized or truncated payload, shrink the payload or re-send it; '
          + 'if the gate is asking for a decision, decide explicitly — answer the question and re-send the call.]',
        stdout,
        stderr,
      };
    }
    if (structured?.permissionDecision === 'deny') {
      return { block: true, reason: structured.reason || stderr || `${scriptName} denied the call`, stdout, stderr };
    }
    return { block: true, reason: stderr || `${scriptName} exited 2 (blocked)`, stdout, stderr };
  }
  // TASK-002 (OMP-4): a crash whose stderr is a transient fs error produced no
  // verdict — it is an infrastructure event, not a safety decision. Fail open
  // loudly instead of blocking on raw errno text. TIMEOUT_STAYS_CLOSED scripts
  // (block-dangerous .sh/.mjs) keep their never-fail-open contract.
  if (TRANSIENT_INFRA_STDERR_RE.test(stderr) && !TIMEOUT_STAYS_CLOSED.has(scriptName)) {
    return {
      block: false,
      warning: `${scriptName} exited ${code} with a transient filesystem error — treated as "could not verify", not as a block (an infrastructure event, not a verdict): ${redactDiagnosticText(stderr) || 'no stderr'}`,
      stdout,
      stderr,
    };
  }
  if (classifyFailure(scriptName) === 'closed') {
    return {
      block: true,
      reason: stderr || `${scriptName} exited ${code} (failing closed)`,
      stdout,
      stderr,
    };
  }
  return {
    block: false,
    warning: `${scriptName} exited ${code} (failing open): ${redactDiagnosticText(stderr) || 'no stderr'}`,
    stdout,
    stderr,
  };
}

export { translateExecResult };

// The exec timeout must exceed the runner's own chain budget (resolved from the
// SAME UKIT_HOOK_CHAIN_* knobs by hook-chain-budget.mjs) plus enough margin to
// cover the runner's TERM→KILL grace and hard settle slack, or the bridge orphans
// the runner mid-chain. TASK-018: the ceiling caps what used to be linear growth.
// Review fix round 1: this used to be a separate hardcoded formula under a fixed
// 30s cap that silently disagreed with the runner whenever the env knobs were set.
const chainExecTimeoutMs = resolveChainExecTimeoutMs;

// BUG-C21-09 (FR-006): hook-errors/ used to append one JSONL row per chain
// transport error with no byte cap, no rotation, and no sweep — files grew per
// session forever. Per-file cap mirrors hook-telemetry's <=512KB rotate; the
// directory sweep is bounded (<= maxEntries stats, <= maxRemovals unlinks) and
// sampled (~1/16 writes, UKIT_HOOK_ERRORS_SWEEP_PROBABILITY to force/disable).
const HOOK_ERROR_MAX_BYTES = 512 * 1024;
const HOOK_ERROR_SWEEP_PROBABILITY_DEFAULT = 1 / 16;
const HOOK_ERROR_SWEEP_MAX_ENTRIES = 128;
const HOOK_ERROR_SWEEP_MAX_REMOVALS = 64;
const HOOK_ERROR_MAX_FILES = 200;
const HOOK_ERROR_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

function hookErrorsDirFor(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-errors');
}

// Bounded work on THIS session's file only — identical keep-newest-half shape
// as hook-telemetry's rotateIfNeeded. TASK-002 (OMP-4): async fs only — a
// stalled mount must never freeze the omp host loop.
async function rotateHookErrorFileIfNeeded(filePath, incomingBytes, maxBytes) {
  let size = 0;
  try {
    size = (await fs.promises.stat(filePath)).size;
  } catch {
    return; // first row for this session
  }
  if (size + incomingBytes <= maxBytes) return;
  try {
    const lines = (await fs.promises.readFile(filePath, 'utf8')).split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const keepBudget = Math.floor(maxBytes / 2);
    const keep = [];
    let kept = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
      const lineBytes = Buffer.byteLength(lines[i], 'utf8') + 1;
      if (kept + lineBytes > keepBudget) break;
      keep.unshift(lines[i]);
      kept += lineBytes;
    }
    await fs.promises.writeFile(filePath, keep.length ? `${keep.join('\n')}\n` : '', 'utf8');
  } catch {
    // Rotation failed; drop this row rather than grow past the cap.
  }
}

// sweepHookErrorsDir(dir, {now, maxAgeMs, maxFiles, maxEntries, maxRemovals}) ->
//   Promise<{ scanned, removed }> — bounded: never scans or removes more than
// the caps, so a pre-existing oversized dir is amortized down across sampled
// sweeps. TASK-002 (OMP-4): async fs only — host loop must never block.
async function sweepHookErrorsDir(dir, {
  now = Date.now,
  maxAgeMs = HOOK_ERROR_MAX_AGE_MS,
  maxFiles = HOOK_ERROR_MAX_FILES,
  maxEntries = HOOK_ERROR_SWEEP_MAX_ENTRIES,
  maxRemovals = HOOK_ERROR_SWEEP_MAX_REMOVALS,
  random = Math.random,
} = {}) {
  let names;
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return { scanned: 0, removed: 0 };
  }
  const cutoff = now() - maxAgeMs;
  // BUG-C22-13: eligible count comes from the full name listing (bounded by the
  // single readdir, no per-name stat) so the count cap is enforceable even
  // though maxFiles > maxEntries — capping `scanned` first made
  // `entries.length` an under-count and `overflow` was always 0.
  const eligibleNames = names.filter((name) => name.endsWith('.jsonl'));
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
      const stats = await fs.promises.stat(path.join(dir, name));
      if (stats.isFile()) entries.push({ name, mtimeMs: stats.mtimeMs });
    } catch { /* raced away — fine */ }
  }
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
  // Overflow counts eligible FILES only — foreign entries (non-matching names,
  // dirs) inflate `names.length` and would evict real entries while the dir is
  // actually under the cap.
  const overflow = Math.max(0, eligibleNames.length - maxFiles);
  let removed = 0;
  for (const entry of entries) {
    if (removed >= maxRemovals) break;
    if (removed < overflow || entry.mtimeMs < cutoff) {
      try {
        await fs.promises.rm(path.join(dir, entry.name), { force: true });
        removed += 1;
      } catch { /* raced away — fine */ }
    }
  }
  return { scanned, removed };
}

function hookErrorsSweepProbabilityFromEnv() {
  const raw = Number(process.env.UKIT_HOOK_ERRORS_SWEEP_PROBABILITY);
  if (!Number.isFinite(raw)) return HOOK_ERROR_SWEEP_PROBABILITY_DEFAULT;
  return Math.min(1, Math.max(0, raw));
}

async function recordHookErrorDiagnostic(projectRoot, sessionId, diagnostic, { maxBytes = HOOK_ERROR_MAX_BYTES } = {}) {
  try {
    const dir = hookErrorsDirFor(projectRoot);
    await fs.promises.mkdir(dir, { recursive: true });
    const safeSession = String(sessionId || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'unknown';
    const filePath = path.join(dir, `${safeSession}.jsonl`);
    const line = `${JSON.stringify(diagnostic)}\n`;
    await rotateHookErrorFileIfNeeded(filePath, Buffer.byteLength(line, 'utf8'), maxBytes);
    await fs.promises.appendFile(filePath, line, 'utf8');
    // Sampled bounded dir sweep — amortizes down any pre-existing oversized dir.
    if (Math.random() < hookErrorsSweepProbabilityFromEnv()) {
      await sweepHookErrorsDir(dir);
    }
  } catch {
    // Diagnostics are advisory and must never block or throw.
  }
}

export { recordHookErrorDiagnostic, sweepHookErrorsDir };

// Cached across the omp process lifetime: resolution below spawns a probe process, and every
// tool call would otherwise pay that cost again.
let cachedNodeExecutable = null;

function isRealNodeBinary(candidate) {
  try {
    const probe = spawnSync(candidate, ['--version'], { timeout: 2000, encoding: 'utf8' });
    return !probe.error && typeof probe.stdout === 'string' && /^v\d+\.\d+\.\d+/.test(probe.stdout.trim());
  } catch {
    return false;
  }
}

// Do not blindly trust process.execPath: under a Bun-hosted or self-compiled omp, it can report
// omp's own binary path instead of a real Node.js one. Probe it first; if it fails, fall back to
// the bare "node" command name so PATH resolution (cross-platform: macOS/Linux/Windows) finds a
// real Node.js binary automatically, without requiring a manual UKIT_NODE_PATH export.
function resolveNodeExecutable() {
  if (process.env.UKIT_NODE_PATH) return process.env.UKIT_NODE_PATH;
  if (cachedNodeExecutable) return cachedNodeExecutable;
  cachedNodeExecutable = isRealNodeBinary(process.execPath) ? process.execPath : 'node';
  return cachedNodeExecutable;
}

// TASK-031: payload staging moved to hook-payload-store.mjs. Small payloads stay inline
// (zero filesystem work); over-cap payloads stage atomically into an owner-only file
// (macOS allows ~256KB per argument (E2BIG), and PostToolUse Bash payloads embed whole
// tool outputs — routinely past that limit, so the exec would fail before ANY hook runs
// and the chain verdict would be lost). Stale sweeping is sampled, bounded, and deferred
// off the request path; inline argv remains the fallback for read-only roots, unambiguous
// because raw JSON never starts with '@'.
function payloadsDirFor(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', 'hook-payloads');
}

function schedulePayloadSweep(projectRoot) {
  // Deferred: runs after the current turn settles, never inside the chain
  // request. Async fs only — a stalled mount must not freeze the host loop.
  const timer = setTimeout(() => {
    maybeSweepStalePayloadsAsync(payloadsDirFor(projectRoot))
      .catch(() => { /* deferred sweeping is best effort */ });
  }, 0);
  timer.unref?.();
}

export async function runScriptChain(
  pi,
  scripts,
  payload,
  { projectRoot, failClosedOnTransportError = false },
) {
  const invoked = [];
  const context = [];
  if (scripts.length === 0) {
    return { block: false, context, invoked };
  }

  const runnerPath = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
  const scriptPaths = scripts.map((scriptName) => path.join(projectRoot, '.claude', 'hooks', scriptName));
  const nodeExecutable = resolveNodeExecutable();
  const startedAt = Date.now();
  const payloadReference = await createPayloadReferenceAsync(JSON.stringify(payload), {
    maxBytes: PAYLOAD_INLINE_MAX_BYTES,
    dir: payloadsDirFor(projectRoot),
  });
  const payloadArg = payloadReference.arg;
  let execResult;
  let payloadProbe = null;
  try {
    execResult = await pi.exec(
      nodeExecutable,
      [runnerPath, payloadArg, ...scriptPaths],
      { cwd: projectRoot, timeout: chainExecTimeoutMs(scripts.length) },
    );
  } catch (error) {
    execResult = { code: 1, stdout: '', stderr: error?.message ?? String(error), killed: false };
  } finally {
    // TASK-031: verify the staged payload survived the chain intact BEFORE removing it —
    // a file that vanished or was truncated mid-flight means the scripts ran against a
    // different payload than the host captured, so their verdicts are void.
    payloadProbe = await probePayloadIntegrityAsync(payloadReference);
    await payloadReference.cleanupAsync();
    if (payloadReference.mode === 'file') schedulePayloadSweep(projectRoot);
  }
  const elapsedMs = Date.now() - startedAt;

  let chainResult = null;
  let parseError = null;
  if (!execResult?.killed) {
    try {
      chainResult = JSON.parse(execResult?.stdout || '{}');
    } catch (error) {
      parseError = error;
    }
  }

  const hasUsableResults = Boolean(chainResult) && Array.isArray(chainResult.results) && chainResult.results.length > 0;
  const transportFailed = payloadProbe !== null
    || Boolean(execResult?.killed)
    || Boolean(parseError)
    || Boolean(chainResult?.wrapperError)
    || !hasUsableResults;

  if (transportFailed) {
    // The aggregate runner produced no verifiable per-script verdict. Never relabel this as a
    // specific fail-closed script's decision -- that script may never have run.
    const diagnostic = {
      ts: Date.now(),
      scripts,
      killed: Boolean(execResult?.killed),
      code: execResult?.code ?? null,
      stdoutLength: (execResult?.stdout || '').length,
      // TASK-018: bounded + secret-masked excerpt only — raw hook/runner output
      // never reaches the hook-errors telemetry file.
      stderrExcerpt: redactDiagnosticText(execResult?.stderr),
      // TASK-031: payload integrity is recorded as a classification + byte count,
      // never as content.
      payloadProbe,
      payloadBytes: payloadReference.bytes,
      elapsedMs,
      nodeExecutable,
      nodeVersion: process.version,
      runnerPath,
      parseError: parseError?.message || null,
      wrapperError: chainResult?.wrapperError || null,
    };
    await recordHookErrorDiagnostic(projectRoot, payload.session_id, diagnostic);
    // TASK-031: a staged payload that was lost or corrupted mid-chain voids every
    // verdict below it. Chains that must not fail open on an unverifiable verdict
    // (Edit|Write transport policy, and block-dangerous's never-fail-open rule)
    // stay closed; everything else fails open loudly. Neither reason carries any
    // payload content — only the classification and byte count.
    const payloadStaysClosed = payloadProbe !== null
      && (failClosedOnTransportError || scripts.includes('block-dangerous.mjs'));
    if (payloadStaysClosed) {
      const integrityReason = `UKit hook payload transport failed: the staged payload file was `
        + `${payloadProbe === 'missing' ? 'removed' : 'truncated'} before the chain could read it `
        + `(expected ${payloadReference.bytes} bytes), so the scripts may have run against an empty `
        + `or partial payload and their verdicts were discarded — the call could not be verified. `
        + `See .ukit/storage/cache/hook-errors/.`;
      return { block: true, reason: integrityReason, context, invoked };
    }
    const nodePathHint = process.env.UKIT_NODE_PATH
      ? ''
      : ` UKit already tried process.execPath and a "node" PATH lookup; neither resolved to a `
        + `working Node.js binary (runtime="${diagnostic.nodeExecutable}"). Set UKIT_NODE_PATH to `
        + `an explicit Node.js binary path to override, e.g.: export UKIT_NODE_PATH="$(command -v node)".`;
    const reason = payloadProbe !== null
      ? `UKit hook payload transport failed: the staged payload file was `
        + `${payloadProbe === 'missing' ? 'removed' : 'truncated'} before the chain could read it `
        + `(expected ${payloadReference.bytes} bytes), so the scripts may have run against an empty `
        + `or partial payload and their verdicts were discarded — treated as "could not verify", `
        + `not as a block. See .ukit/storage/cache/hook-errors/.`
      : `UKit OMP hook runner failed before producing a valid result `
        + `(killed=${diagnostic.killed}, code=${diagnostic.code}, elapsedMs=${diagnostic.elapsedMs}, `
        + `runtime=${diagnostic.nodeExecutable}). No safety-gate verdict was available for [${scripts.join(', ')}]. `
        + `See .ukit/storage/cache/hook-errors/.${nodePathHint}`;
    // TASK-002 (OMP-4): a transport failure whose stderr is a transient fs
    // error produced no verdict — an infrastructure event, not a safety
    // decision. Even on a fail-closed chain it degrades to a loud warning
    // instead of a block showing raw errno text. A staged-payload integrity
    // failure (payloadProbe !== null) already returned above and stays closed.
    if (failClosedOnTransportError && TRANSIENT_INFRA_STDERR_RE.test(diagnostic.stderrExcerpt)) {
      pi.logger?.warn?.(`[UKit] ${reason} Transient filesystem error — treated as "could not verify", not as a block.`);
      return { block: false, context, invoked };
    }
    if (failClosedOnTransportError) {
      return { block: true, reason, context, invoked };
    }
    pi.logger?.warn?.(`[UKit] ${reason}`);
    return { block: false, context, invoked };
  }

  for (const item of chainResult.results) {
    const scriptName = item?.scriptName;
    if (!scriptName || !scripts.includes(scriptName)) continue;
    invoked.push(scriptName);
    const verdict = translateExecResult(scriptName, item);
    if (verdict.stdout?.trim()) context.push(verdict.stdout.trim());
    if (verdict.warning) pi.logger?.warn?.(`[UKit] ${verdict.warning}`);
    if (verdict.block) {
      return { block: true, reason: verdict.reason, context, invoked };
    }
    if (verdict.ask) {
      // The block must be user-visible, not just model-visible — a deliberate
      // ask→block has to be distinguishable from a silent stall.
      sendContext(pi, [`[UKit] Gate asks for a human decision — the call was blocked: ${verdict.reason}`], 'nextTurn', { display: true });
      return { block: false, ask: true, reason: verdict.reason, context, invoked };
    }
  }

  return { block: false, context, invoked };
}

function scriptsForToolCall(claudeToolName) {
  const matcherGroup = matcherGroupFor(claudeToolName);
  return matcherGroup ? (HOOK_EVENT_MAP.tool_call[matcherGroup] ?? []) : [];
}

function scriptsForToolResult(claudeToolName) {
  if (claudeToolName === 'CronDelete' || claudeToolName === 'CronList') return ['record-execution.mjs'];
  const matcherGroup = matcherGroupFor(claudeToolName);
  return matcherGroup ? (HOOK_EVENT_MAP.tool_result[matcherGroup] ?? []) : [];
}

function normalizeToolInput(toolName, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input ?? {};
  const normalized = { ...input };
  if ((toolName === 'Edit' || toolName === 'Write') && !normalized.file_path) {
    const paths = Array.isArray(normalized.paths) ? normalized.paths.filter(Boolean) : [];
    normalized.file_path = normalized.path || paths[0] || undefined;
  }
  // omp apply_patch: targets live in the patch body (`*** Update File:` / `Add File:` / `Delete File:` / `Move to:`).
  if (toolName === 'Edit' && !normalized.file_path) {
    const body = [normalized.input, normalized.patch].find((v) => typeof v === 'string' && v) || '';
    const found = [...body.matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to):[ \t]*(.+?)[ \t]*$/gm)].map((m) => m[1]);
    if (found.length) {
      normalized.paths = [...(Array.isArray(normalized.paths) ? normalized.paths : []), ...found];
      normalized.file_path = found[0];
    }
  }
  // omp's eval tool carries `{language, code}` (no `command`), but block-dangerous and the
  // secret guard only read tool_input.command. Surface the code as the command so the same
  // Bash chain scans it; otherwise an eval payload would reach the gate as an empty command.
  if (toolName === 'Bash' && typeof normalized.command !== 'string' && typeof normalized.code === 'string') {
    normalized.command = normalized.code;
  }
  return normalized;
}

function looksMutationCapable(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const hasTarget = Boolean(input.file_path || input.path || (Array.isArray(input.paths) && input.paths.length));
  const hasMutation = [
    'content',
    'new_string',
    'old_string',
    'patch',
    'replacement',
    'edits',
  ].some((key) => input[key] !== undefined);
  return hasTarget && hasMutation;
}

function textFromContent(content) {
  return (Array.isArray(content) ? content : [])
    .filter((item) => item?.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text)
    .join('\n');
}

function hookContextMessage(content, { display = false } = {}) {
  return {
    customType: 'ukit-hook-context',
    content,
    display,
  };
}

function sendContext(pi, context, deliverAs, { display = false } = {}) {
  const content = context.filter(Boolean).join('\n').trim();
  if (!content || typeof pi.sendMessage !== 'function') return;
  pi.sendMessage(hookContextMessage(content, { display }), { deliverAs });
}

// eval threat model (F2): the Bash chain is a text matcher over a command string. It cannot
// prove that arbitrary Python/JS is safe (shutil.rmtree, fs.rmSync, pathlib loops, dynamic
// strings all pass it — verified in a sentinel sandbox). So eval is DENIED by the bridge unless
// the user opted in with orchestration.allowUnsafeEval=true in .ukit/storage/config.json,
// independent of .omp/config.yml tools.approval.eval. When opted in, the Bash chain still runs
// as best-effort defence in depth; it is NOT a safety guarantee for eval code.
async function readAllowUnsafeEval(projectRoot) {
  try {
    const parsed = JSON.parse(
      await fs.promises.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8'),
    );
    return parsed?.orchestration?.allowUnsafeEval === true;
  } catch {
    return false; // missing/corrupt config → fail closed
  }
}

export async function runToolCall(pi, event, { projectRoot, context: extensionContext = {}, allowUnsafeEval } = {}) {
  if (await ownerStopBlocksStart(projectRoot, event, extensionContext)) {
    return { block: true, toolName: null, invoked: [], context: [], reason: OWNER_STOP_START_REASON };
  }
  const rawToolName = event.toolName ?? event.tool;
  if (String(rawToolName ?? '').trim().toLowerCase() === 'eval') {
    const allowed = allowUnsafeEval ?? await readAllowUnsafeEval(projectRoot);
    if (!allowed) {
      return {
        block: true,
        toolName: 'Bash',
        invoked: [],
        context: [],
        reason: 'UKit denies the omp eval tool: arbitrary Python/JS cannot be verified by the shell guard. '
          + 'Use the bash tool for commands (guarded), or opt in explicitly with orchestration.allowUnsafeEval=true '
          + 'in .ukit/storage/config.json (unsafe; the guard is best-effort for eval).',
      };
    }
  }
  const mappedToolName = mapToolName(rawToolName, event.input);
  // An unmapped tool that LOOKS like a file mutation must not sail past the guards — but
  // hard-blocking it froze the run whenever omp renamed or added a tool, because the model
  // cannot add a host adapter mapping mid-run and the block had no recovery path. Run the
  // Edit guard chain on the normalized input instead: the guards key off
  // tool_input.file_path and the mutation fields, not the host tool name. The mapping gap
  // still surfaces as a visible warning so it gets fixed.
  const unmappedMutation = !mappedToolName && looksMutationCapable(event.input);
  const toolName = mappedToolName || (unmappedMutation ? 'Edit' : null);
  const priorContext = unmappedMutation
    ? [`[UKit] unmapped mutation-capable tool "${rawToolName}" was normalized to Edit so the guard chain still ran; add a mapping for it in ukit-bridge.js.`]
    : [];

  const metadata = runtimeMetadata(event, extensionContext);
  // Only the native OMP task tool uses this schema. Block, never rewrite: ordinary
  // agents must omit seance-only fields, including empty/null placeholders. Some
  // host versions may reject arguments before tool_call; that remains native-owned.
  if (String(rawToolName ?? '').trim().toLowerCase() === 'task') {
    const state = await readRouteState(projectRoot, { session_id: metadata.sessionId });
    const dispatch = await preflightOmpTaskDispatch({
      projectRoot, sessionId: metadata.sessionId, taskInstanceId: state?.taskInstanceId,
      args: event.input,
    });
    if (dispatch.action === 'block') {
      return { block: true, toolName: 'Task', invoked: [], context: [],
        reason: `UKit OMP task preflight: ${dispatch.guidance}` };
    }
  }
  // omp bash: `name` = service mode, which the host rejects together with async/timeout.
  // Block-only (the host return cannot rewrite input); stateless, so a corrected call is allowed.
  if (String(rawToolName ?? '').trim().toLowerCase() === 'bash') {
    const bashCall = preflightOmpBashCall(event.input);
    if (bashCall.action === 'block') {
      return { block: true, toolName: 'Bash', invoked: [], context: [],
        reason: `UKit OMP bash preflight: ${bashCall.guidance}` };
    }
  }
  const payload = buildHookPayload('PreToolUse', {
    toolName,
    toolInput: normalizeToolInput(toolName, event.input),
    toolUseId: event.toolCallId,
    ...metadata,
  });
  // F4: Edit|Write and Bash (which also carries omp's `eval`) are security-critical and fail
  // CLOSED on a bridge/runner transport failure — an unverifiable shell/eval call is not
  // allowed to proceed. Read|Grep|Glob stay fail-open (documented limit: the secret-read guard
  // is advisory on a runner outage) so diagnosis tools are not bricked. Recovery for a Bash
  // outage is a user action, not a model one: the user exports UKIT_OMP_BASH_FAIL_OPEN=1 (or
  // fixes Node/PATH) and restarts omp. This only affects PreToolUse; the Stop gate is separate,
  // so a blocked Bash call cannot create a Stop-hook loop.
  const group = matcherGroupFor(toolName);
  const bashFailOpenOverride = process.env.UKIT_OMP_BASH_FAIL_OPEN === '1';
  const failClosedOnTransportError = group === 'Edit|Write' || group === 'MultiEdit|NotebookEdit|Agent|Task' || (group === 'Bash' && !bashFailOpenOverride);
  const result = await runScriptChain(pi, scriptsForToolCall(toolName), payload, {
    projectRoot,
    failClosedOnTransportError,
  });
  const merged = { ...result, context: [...priorContext, ...(result.context || [])] };
  if (!merged.block) sendContext(pi, merged.context, 'steer');
  return { ...merged, toolName };
}

export async function runToolResult(pi, event, { projectRoot, context: extensionContext = {} }) {
  const toolName = mapToolName(event.toolName ?? event.tool);
  const metadata = runtimeMetadata(event, extensionContext);
  const outputText = textFromContent(event.content);
  const toolOutput = {
    ...(event.details && typeof event.details === 'object' ? event.details : {}),
    output: outputText,
    stdout: outputText,
    exitCode: event.details?.exitCode,
    isError: Boolean(event.isError),
    details: event.details,
  };
  const payload = buildHookPayload(event.isError ? 'PostToolUseFailure' : 'PostToolUse', {
    toolName,
    toolInput: normalizeToolInput(toolName, event.input),
    toolOutput,
    toolResponse: { ...toolOutput, content: event.content },
    toolResult: {
      content: event.content,
      details: event.details,
      isError: Boolean(event.isError),
    },
    toolUseId: event.toolCallId,
    ...metadata,
  });
  // OMP-3 (TASK-002): the receipt is journaled by exactly ONE path — the
  // record-execution.mjs chain step inside runScriptChain (the same step Claude
  // Code runs, carrying the runner's deadline/signal into the ledger lock). The
  // former direct recordExecutionReceipt({harness:'omp'}) call here minted a
  // second receipt per tool result, so one failed test counted as streak 2 and
  // tripped the verification-loop blocker after a single failure.
  const result = await runScriptChain(pi, scriptsForToolResult(toolName), payload, { projectRoot });

  const hookOutput = result.context.join('\n').trim();
  if (!hookOutput) return undefined;
  if (toolName === 'Bash') {
    return {
      content: [{ type: 'text', text: hookOutput }],
      details: event.details,
      isError: Boolean(event.isError),
    };
  }
  return {
    content: [
      ...(Array.isArray(event.content) ? event.content : []),
      { type: 'text', text: hookOutput },
    ],
    details: event.details,
    isError: Boolean(event.isError),
  };
}

export async function runBeforeAgentStart(pi, event, { projectRoot, context: extensionContext = {} }) {
  // Route currency: refresh the owner session's observed main model before the chain runs so
  // resolveMainTier reads the model the host reports NOW, not the one at session creation.
  // Observation-only (see observeMainModel): foreign/legacy records untouched, never promotes.
  try {
    await observeMainModel({ projectRoot, context: extensionContext, observedVia: 'before_agent_start' });
  } catch {
    // advisory refresh — routing continues on the previously recorded model
  }
  const metadata = runtimeMetadata(event, extensionContext);
  const payload = buildHookPayload('UserPromptSubmit', {
    prompt: event.prompt,
    promptOrigin: promptOriginFromBranch(event.prompt, extensionContext),
    ownerInput: takeOwnerInputOrder(metadata.sessionId, event.prompt),
    ...metadata,
  });
  const result = await runScriptChain(pi, HOOK_EVENT_MAP.before_agent_start, payload, { projectRoot });
  const parts = [...result.context];
  if (result.block && result.reason) parts.push(result.reason);
  const content = parts.join('\n').trim();
  return content ? { message: hookContextMessage(content) } : undefined;
}

export async function runSessionCompacting(pi, event, { projectRoot, context: extensionContext = {} }) {
  const metadata = runtimeMetadata(event, extensionContext);
  const payload = buildHookPayload('PreCompact', metadata);
  const result = await runScriptChain(pi, HOOK_EVENT_MAP['session.compacting'], payload, { projectRoot });
  return result.context.length > 0 ? { context: result.context } : undefined;
}

// ── Main orchestrator (Tier 3 / `slow`) ─────────────────────────────────────────────────────
// UKit-managed omp sessions orchestrate on the `slow` role while `modelRoles.default` stays the
// Tier 2 worker model. The only host-native way to pick the ACTIVE model from an extension is
// pi.setModel(model) (session-scoped, never persisted); it is applied once, on a FRESH session
// that is still on the `default` role model — a resumed session (omp restores its recorded model),
// an explicit --model, or a model the user already switched to is left untouched. What was
// observed/decided is recorded for route-task (resolveMainTier) under .ukit/storage/cache.
const SESSION_MAIN_MODEL_FILE = path.join('.ukit', 'storage', 'cache', 'session-main-model.json');

function projectModelRole(projectRoot, role) {
  try {
    const text = fs.readFileSync(path.join(projectRoot, '.omp', 'config.yml'), 'utf8');
    const block = text.match(/^modelRoles:[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$))+)/m);
    const line = block?.[1].match(new RegExp(`^[ \\t]+${role}:[ \\t]*([^\\s#]+)`, 'm'));
    return line ? line[1].replace(/^["']|["']$/g, '') : null;
  } catch {
    return null;
  }
}

function findRegistryModel(registry, value) {
  const wanted = String(value ?? '').replace(/:(off|minimal|low|medium|high|xhigh|max|auto)$/i, '');
  if (!wanted || typeof registry?.getAvailable !== 'function') return null;
  const matches = registry.getAvailable().filter((m) => m?.id === wanted || `${m?.provider}/${m?.id}` === wanted);
  return matches.length === 1 ? matches[0] : null;
}

function readSessionMainModel(projectRoot) {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectRoot, SESSION_MAIN_MODEL_FILE), 'utf8'));
  } catch {
    return null;
  }
}

// Provenance closure for the shared single-slot record (observed real run 2026-10-18: the child's
// post-promotion rewrite at 17:28:43.915 carried no writer id, so a child overwrite of the main
// session's record was unattributable). Every write stamps `session` = the writer's OWN host
// sessionManager id (never invented, never env-derived; the key is absent — not null — when the
// host gives no id). Ownership POLICY lives with the callers: selectOrchestratorModel's skip paths
// never erase another session's live promotion, and selectWorkerModel pins only for the owner.
function recordSessionMainModel(projectRoot, record, { sessionId = null } = {}) {
  try {
    const file = path.join(projectRoot, SESSION_MAIN_MODEL_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ harness: 'omp', ts: new Date().toISOString(), session: sessionId ?? undefined, ...record })}\n`);
  } catch {
    // advisory telemetry only — never fail session start
  }
  return record;
}

// Owner match on host data only: a record without a session stamp (legacy pre-provenance write)
// is owned by nobody and must not be claimed by a reader that happens to be alive.
function recordOwnedBySession(record, sessionId) {
  return typeof sessionId === 'string' && sessionId !== ''
    && typeof record?.session === 'string' && record.session !== ''
    && record.session === sessionId;
}

export async function selectOrchestratorModel(pi, { projectRoot, context = {} } = {}) {
  // A subagent session loads this same bridge and sees a fresh default-role session. Its header
  // carries the host-set parentSession; promoting it would run the Tier 2 worker on `slow` (observed
  // live: worker model_change unic-code -> unic-smart 4 ms after spawn). Skip WITHOUT recording —
  // the record describes the main session and selectWorkerModel reads it for later spawns.
  if (isSubagentSession(context)) return { action: 'skipped', reason: 'subagent-session' };
  const active = context.model ?? null;
  const activeId = active?.id ?? null;
  // Provenance: every record names the writer session (host sessionManager id, never env or an
  // invented identity) so any foreign write would be attributable; skip paths preserve a live
  // promotion instead of overwriting the shared single-slot record (see recordSessionMainModel).
  const ownSessionId = context.sessionManager?.getSessionId?.() ?? null;
  const record = (extra) => recordSessionMainModel(projectRoot, { model: activeId, ...extra }, { sessionId: ownSessionId });
  // Skip paths must not erase another main session's live promotion (the record is a single
  // per-project slot): preserve it and say so. ONE exception, same owner only: if THIS session's
  // host-reported active model no longer matches the model UKit selected for it, an explicit
  // model change was observed (no model_select extension event exists in omp 18.10.4 — the
  // active model at the next bridge observation is the only host signal). Recording it here is
  // what keeps resolveMainTier from reporting a stale slow role after the user switched models.
  // A record owned by nobody (legacy, no stamp) or by a different session is always preserved.
  const skip = (reason, extra = {}) => {
    const existing = readSessionMainModel(projectRoot);
    if (existing?.selected === true) {
      if (recordOwnedBySession(existing, ownSessionId) && activeId && activeId !== existing.model) {
        recordSessionMainModel(
          projectRoot,
          { model: activeId, selected: false, reason: 'observed-active-model-changed', observedVia: reason },
          { sessionId: ownSessionId },
        );
        return { action: 'skipped', reason, recordCorrected: true };
      }
      return { action: 'skipped', reason, preservedRecord: true };
    }
    record({ selected: false, reason, ...extra });
    return { action: 'skipped', reason };
  };
  const slow = projectModelRole(projectRoot, 'slow');
  const def = projectModelRole(projectRoot, 'default');
  if (!slow || !def || typeof pi?.setModel !== 'function' || !context.modelRegistry) return skip('unsupported');
  const entries = context.sessionManager?.getEntries?.();
  if (!Array.isArray(entries)) return skip('resume-state-unknown');
  if (entries.some((e) => e?.type === 'message')) return skip('resumed-session');
  const defaultModel = findRegistryModel(context.modelRegistry, def);
  if (!active || !defaultModel || activeId !== defaultModel.id || active.provider !== defaultModel.provider) return skip('active-model-not-default-role');
  const slowModel = findRegistryModel(context.modelRegistry, slow);
  if (!slowModel) return skip('slow-role-model-unavailable');
  if (slowModel.id === activeId && slowModel.provider === active.provider) {
    return skip('already-orchestrator', { role: 'slow' });
  }
  let ok = false;
  try {
    ok = (await pi.setModel(slowModel)) === true;
  } catch {
    ok = false;
  }
  if (!ok) return skip('set-model-rejected');
  recordSessionMainModel(projectRoot, { model: slowModel.id, selected: true, role: 'slow', reason: 'fresh-session-default-role' }, { sessionId: ownSessionId });
  return { action: 'selected', model: slowModel.id };
}

// omp resolves a subagent whose frontmatter says `model: "@default"` as "inherit the parent's ACTIVE
// model" (not as `modelRoles.default`). Once selectOrchestratorModel has moved the session to the
// `slow` role, a `@default` Tier 2 coding worker would therefore run on the Tier 3 model. The host's
// before_subagent_spawn event lets an extension pin the model: when UKit itself switched this session
// (recorded selected:true), the agent binds `@default` and the host resolved it to that active model,
// the worker is pinned back to the project's `default` role model. An explicit caller/user model, a
// session UKit did not switch, and agents bound to any other role are left to the host.
export function selectWorkerModel(event, { projectRoot, context = {} } = {}) {
  try {
    const agent = String(event?.agent ?? '');
    if (!/^[A-Za-z0-9._-]+$/.test(agent)) return undefined;
    const ownSessionId = context.sessionManager?.getSessionId?.() ?? null;
    const record = readSessionMainModel(projectRoot);
    if (record?.selected !== true || !record.model) return undefined;
    // Owner match: the pin describes the session UKit itself switched. A record written by a
    // DIFFERENT main session (two mains per project) or by a pre-provenance bridge (no stamp)
    // must never let this session inherit the pin — without this check the second main would
    // silently run its @default workers off the first main's promotion.
    if (!recordOwnedBySession(record, ownSessionId)) return undefined;
    // Respect explicit switches: the pin exists only while this session is still on the model
    // UKit itself selected. A mismatch means the owner changed models after promotion (omp has
    // no model_select extension event; the spawn-time active model is the host signal): correct
    // the same-owner record so resolveMainTier stops reporting the stale role, and leave the
    // spawn to host inheritance semantics — the explicit model wins.
    const activeNow = context.model;
    if (!activeNow || String(activeNow.id ?? '') !== record.model) {
      recordSessionMainModel(
        projectRoot,
        { model: activeNow?.id ?? null, selected: false, reason: 'observed-active-model-changed', observedVia: 'before_subagent_spawn' },
        { sessionId: ownSessionId },
      );
      return undefined;
    }
    const agentFile = fs.readFileSync(path.join(projectRoot, '.omp', 'agents', `${agent}.md`), 'utf8');
    const bound = agentFile.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1].match(/^model:\s*["']?([^"'#\s]+)/m)?.[1];
    if (bound !== '@default') return undefined;
    const active = context.model;
    const patterns = Array.isArray(event?.patterns) ? event.patterns.map((p) => String(p).replace(/:(off|minimal|low|medium|high|xhigh|max|auto)$/i, '')) : [];
    if (!active || patterns.length !== 1 || (patterns[0] !== active.id && patterns[0] !== `${active.provider}/${active.id}`)) return undefined;
    const def = projectModelRole(projectRoot, 'default');
    const defaultModel = def ? findRegistryModel(context.modelRegistry, def) : null;
    if (!defaultModel || (defaultModel.id === active.id && defaultModel.provider === active.provider)) return undefined;
    return { model: `${defaultModel.provider}/${defaultModel.id}`, note: 'ukit: @default coding worker pinned to modelRoles.default (session orchestrator is on slow)' };
  } catch {
    return undefined; // never block a subagent spawn on model bookkeeping
  }
}

// Switch/prompt-time OBSERVATION, never initialization: session_switch (and every
// before_agent_start, for route currency) may only record what the host now reports as the OWNER
// session's active model. omp 18.10.4 has no model_select extension event, so the active model at
// these observations is the only host signal that the user explicitly switched models after a
// promotion; recording it keeps resolveMainTier from reporting a stale slow role. A foreign or
// legacy (unstamped) record is never claimed and never erased, and NO promotion can happen here —
// initialization (pi.setModel) stays exclusive to session_start, so a fresh session reached via a
// switch can never be re-promoted behind the user's back.
export async function observeMainModel({ projectRoot, context = {}, observedVia = 'observation' } = {}) {
  // A child session (header.parentSession) never observes, never writes, never claims the slot.
  if (isSubagentSession(context)) return { action: 'skipped', reason: 'subagent-session' };
  const active = context.model ?? null;
  const activeId = active?.id ?? null;
  const ownSessionId = context.sessionManager?.getSessionId?.() ?? null;
  const existing = readSessionMainModel(projectRoot);
  if (!existing || existing.harness !== 'omp') return { action: 'unchanged' };
  // Refresh ANY same-owner record whose model no longer matches the host-reported active model —
  // not just a live promotion. Otherwise the FIRST observed switch (smart→code) freezes the
  // record on code and a later switch (code→smart) would leave it stale forever. The refresh
  // always records selected:false: an observed model change means the recorded UKit selection is
  // no longer the session state, so the pin must NOT re-arm here (only session_start promotes).
  if (!recordOwnedBySession(existing, ownSessionId)) return { action: 'unchanged' };
  if (!activeId || activeId === existing.model) return { action: 'unchanged' };
  recordSessionMainModel(
    projectRoot,
    { model: activeId, selected: false, reason: 'observed-active-model-changed', observedVia },
    { sessionId: ownSessionId },
  );
  return { action: 'corrected', model: activeId };
}

// omp emits session_start only at session CREATION; switching sessions dispatches the separate
// session_switch extension event (verified against omp 18.10.4: the extension host's
// handler-timeout map lists {session_start, session_switch, session_branch}). The switch lane is
// observation-only (see observeMainModel) — no setModel, no context chain (exact-once, TASK-042).
export async function runSessionSwitch(pi, event, { projectRoot, context: extensionContext = {} }) {
  try {
    await observeMainModel({ projectRoot, context: extensionContext, observedVia: 'session_switch' });
  } catch {
    // switch-time observation must never break the switch
  }
  return undefined;
}

export async function runSessionStart(pi, event, { projectRoot, context: extensionContext = {} }) {
  try {
    await selectOrchestratorModel(pi, { projectRoot, context: extensionContext });
  } catch {
    // orchestrator selection must never block session start
  }
  const metadata = runtimeMetadata(event, extensionContext);
  const payload = buildHookPayload('SessionStart', metadata);
  const result = await runScriptChain(pi, HOOK_EVENT_MAP.session_start, payload, { projectRoot });
  sendContext(pi, result.context, 'nextTurn');
  return result;
}

export async function runSessionCompact(pi, event, { projectRoot, context: extensionContext = {} }) {
  const metadata = runtimeMetadata(event, extensionContext);
  const payload = buildHookPayload('SessionStart', { ...metadata, source: 'compact' });
  // The session_start chain includes reinject-context.sh, which rebuilds the restoration block
  // on source=compact only (session_compact is where omp keeps model-visible context);
  // session.compacting only checkpoints (reinject returns early there for harness=omp), so the
  // block is delivered exactly once.
  const result = await runScriptChain(pi, HOOK_EVENT_MAP.session_start, payload, { projectRoot });
  // VERIFIED (2026-08-29, source read of omp v18.0.10 pi-coding-agent/src) PLAN.md §3 D3:
  // session_compact fires only after agent.replaceMessages()/rebaseAfterCompaction() already
  // ran (session-maintenance.ts), i.e. the session is idle here, and agent-session.ts's
  // sendCustomMessage() non-streaming branch appends the message to the live context
  // regardless of deliverAs — so 'steer' is accepted right after a compaction.
  // TASK-042: delivery is exact-once. The former defense-in-depth 'nextTurn' copy produced
  // a second model-visible duplicate of the same context; per spec §10/§17 Phase 5 keep
  // 'steer' only (switch to 'nextTurn' ONLY if a live omp smoke proves 'steer' is not
  // retained after compact — never both).
  sendContext(pi, result.context, 'steer');
  return undefined;
}

// ── session_stop: neutral observer (UKit v4) ─────────────────────────────────
// Ending a turn is allowed and never certifies or refuses completion. This handler
// returns undefined on every path: no block, no reason, no additionalContext, no
// continue, no sendContext, no evaluator, counter, git, test, network or LLM call.
// The only work is the advisory session-episode chain (bounded by the chain
// runner, best effort). Owner STOP is enforced at tool_call / before_subagent_spawn
// (ownerStopBlocksStart) and at handoff resume — never here.
async function runSessionEpisodeChain(pi, payload, projectRoot) {
  try {
    await runScriptChain(pi, HOOK_EVENT_MAP.session_stop, payload, { projectRoot });
  } catch (error) {
    pi.logger?.warn?.(`[UKit] session-episode chain failed (advisory): ${error?.message || error}`);
  }
}

export async function runSessionStop(pi, event, { projectRoot, context: extensionContext = {} } = {}) {
  try {
    const payload = buildHookPayload('Stop', {
      sessionId: event?.sessionId ?? event?.session_id,
      cwd: extensionContext?.cwd ?? event?.cwd,
      transcriptPath: event?.transcriptPath ?? event?.transcript_path ?? event?.session_file,
      subagentSession: isSubagentSession(extensionContext) ? true : undefined,
    });
    await runSessionEpisodeChain(pi, payload, projectRoot);
  } catch (error) {
    pi?.logger?.warn?.(`[UKit] session_stop observer failed open: ${error?.message || error}`);
  }
  return undefined;
}

// V5-08: omp delivers a finished background job as `message_end` with message
// {role:'custom', customType:'async-result', details:{jobs:[{jobId,type,status,label,durationMs}]}}
// (fixture tests/fixtures/omp/async-result-notice.json). Every other message_end returns before any work.
export function ompAsyncResultJobs(event) {
  const m = event?.message;
  if (!m || m.role !== 'custom' || m.customType !== 'async-result') return [];
  const jobs = m.details?.jobs;
  return Array.isArray(jobs) ? jobs.filter((j) => j && typeof j.jobId === 'string' && j.jobId).slice(0, 32) : [];
}
export async function runMessageEnd(pi, event, { projectRoot, context: extensionContext = {} } = {}) {
  try {
    const jobs = ompAsyncResultJobs(event);
    if (!jobs.length) return undefined;
    const payload = buildHookPayload('Notification', runtimeMetadata(event, extensionContext));
    payload.ukit_omp_jobs = jobs.map((j) => ({ jobId: j.jobId, type: j.type, status: j.status }));
    await runScriptChain(pi, OMP_JOB_NOTICE_SCRIPTS, payload, { projectRoot });
  } catch (error) {
    pi?.logger?.warn?.(`[UKit] message_end job notice failed open: ${error?.message || error}`);
  }
  return undefined;
}

// ── Context rescue (WP-R4): omp `auto_compaction_end` ──
// Registered only when the pi API advertises the event. On a failed compaction (or willRetry:false) classify,
// record COMPACT_FAILED, and request ONE ctx.compact() per rescue epoch. Everything is feature-detected and
// fails open: a missing runtime/API never affects the session.
const rescueCompactEpochs = new Set();
export async function runAutoCompactionEnd(pi, event, { projectRoot, context: ctx = {} } = {}) {
  try {
    if (!event || !(event.result === 'failed' || event.willRetry === false)) return undefined;
    if (event.result && event.result !== 'failed' && event.willRetry !== false) return undefined;
    const rescueDir = '../../../.claude/ukit/runtime/rescue/';
    const cf = await import(`${rescueDir}classify-failure.mjs`);
    const rs = await import(`${rescueDir}recovery-state.mjs`);
    const input = { error: 'unknown', error_details: event.errorMessage ?? event.error ?? '', message: event.reason ?? '' };
    const c = cf.classifyFailure(input);
    const fp = cf.fingerprint(input);
    let epoch = 0;
    try { epoch = JSON.parse(await fs.promises.readFile(path.join(projectRoot, '.ukit', 'storage', 'rescue', 'lease.json'), 'utf8')).epoch || 0; } catch { /* no lease yet */ }
    const cur = await rs.readState({ root: projectRoot });
    const eventId = crypto.createHash('sha1').update(`omp|${fp}|${cur.version}|${epoch}`).digest('hex').slice(0, 24);
    if (c.action === 'block') {
      await rs.transition({ root: projectRoot, from: cur.state, to: 'BLOCKED', eventId, reason: c.name, fingerprint: fp, failure: true });
      return undefined;
    }
    if (cur.state === 'PAUSED_OWNER_STOP' || cur.state === 'BLOCKED') return undefined;
    if (cur.state !== 'COMPACT_FAILED') {
      await rs.transition({ root: projectRoot, from: cur.state, to: 'COMPACT_FAILED', eventId, reason: c.name, fingerprint: fp, failure: true });
    } else {
      await rs.recordFailure({ root: projectRoot, fingerprint: fp, eventId });
    }
    const key = `${projectRoot}|${epoch}`;
    if (rescueCompactEpochs.has(key) || typeof ctx.compact !== 'function') return undefined;
    const after = await rs.readState({ root: projectRoot });
    if (rs.breakerStatus(after, fp).open) return undefined;
    rescueCompactEpochs.add(key);
    await ctx.compact();
  } catch (error) {
    pi?.logger?.warn?.(`[UKit] rescue auto_compaction_end failed open: ${error?.message || error}`);
  }
  return undefined;
}

export function piSupportsEvent(pi, name) {
  try {
    if (typeof pi?.hasEvent === 'function') return pi.hasEvent(name) === true;
    const list = pi?.supportedEvents ?? pi?.events;
    if (list instanceof Set) return list.has(name);
    if (Array.isArray(list)) return list.includes(name);
  } catch { /* fall through */ }
  return false;
}

function installedProjectRoot() {
  const bridgeDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(bridgeDir, '../../..');
}

export default function hook(pi) {
  const projectRoot = process.env.CLAUDE_PROJECT_DIR || installedProjectRoot();

  pi.on('tool_call', (event, context) => {
    return runToolCall(pi, event, { projectRoot, context }).then((result) => {
      // omp's hook surface has no native `ask`; a human-decision verdict is surfaced by
      // blocking with the decision reason, so a dangerous command never runs silently.
      if (result.block || result.ask) return { block: true, reason: result.reason };
      return undefined;
    });
  });
  pi.on('tool_result', (event, context) => runToolResult(pi, event, { projectRoot, context }));
  pi.on('input', (event, context) => { observeOwnerInput(event, context); });
  pi.on('before_agent_start', (event, context) => runBeforeAgentStart(pi, event, { projectRoot, context }));
  pi.on('session.compacting', (event, context) => runSessionCompacting(pi, event, { projectRoot, context }));
  pi.on('session_start', (event, context) => runSessionStart(pi, event, { projectRoot, context }));
  pi.on('session_switch', (event, context) => runSessionSwitch(pi, event, { projectRoot, context }));
  pi.on('session_compact', (event, context) => runSessionCompact(pi, event, { projectRoot, context }));
  pi.on('session_stop', (event, context) => runSessionStop(pi, event, { projectRoot, context }));
  pi.on('message_end', (event, context) => runMessageEnd(pi, event, { projectRoot, context }));
  if (piSupportsEvent(pi, 'auto_compaction_end')) {
    pi.on('auto_compaction_end', (event, context) => runAutoCompactionEnd(pi, event, { projectRoot, context }));
  }
  pi.on('before_subagent_spawn', async (event, context) => {
    if (await ownerStopBlocksStart(projectRoot, event, context)) return { block: true, reason: OWNER_STOP_START_REASON };
    return selectWorkerModel(event, { projectRoot, context });
  });
}
