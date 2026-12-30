// ukit-bridge.js — omp extension bridge for UKit.
//
// The scripts under `.claude/hooks/` remain the single source of hook behavior.
// This adapter normalizes omp's v17.4.2 extension events into Claude Code hook
// payloads, executes the same ordered script chains, and translates only the
// result fields that omp consumes.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  evaluateCompletion,
  resolveStopPhase,
  evidencePromptKey,
  incrementContinuation,
  markNotified,
  markHandback,
  readExecutionLedger,
  readRouteState,
  ownerStopActive,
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
      'tmp-clean.mjs',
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
      'tmp-clean.mjs',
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
  // TASK-003 (FR-003): the in-proc emit step runs LAST — project-important.mjs
  // owns the mandate-first lead (TASK-042 contract); the emit is advisory,
  // <250ms, and writes the session's `execution.started` record after the
  // context-producing scripts.
  session_start: ['project-important.mjs', 'auto-prune-bash.sh', 'reset-compact-pressure.sh', 'handoff-resume.sh', 'reinject-context.sh', 'observability-emit.mjs', 'session-episode-start.mjs', 'sol-review-gate.mjs', 'tmp-clean.mjs'],
  // TASK-002 (cycle 45): omp emits `session_stop` (no `session_end`); the chain
  // runs only on RELEASED stops inside runSessionStop — never on blocked or
  // dedupe-skipped stops, since `ukit memory episode` dedupes on meta.ledgerKey
  // and a partial episode would suppress the real one.
  // V5-06: mission-capture checks the session's last reply against the active playbook's Reply contract (advisory).
  session_stop: ['session-episode.sh', 'mission-capture.mjs', 'tmp-clean.mjs'],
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
  // Both print the lines of the files their `path` names, so they are searches to the guards.
  ast_grep: 'Grep',
  find: 'Grep',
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
  croncreate: 'CronCreate',
  cron_create: 'CronCreate',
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
  'tmp-clean.mjs',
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
  'project-important.mjs',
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
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g,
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

const OWNER_STOP_START_REASON = 'Owner STOP is in effect for this task: no new tool, shell command, edit or subagent may start until the owner sends a new request (only stopping a background job this session launched is allowed). Do not retry; report the stop and wait.';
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

// "Do not commit / push / tag / publish" from the owner, before the shell command that would do it: the reason, or null.
async function ownerProhibitsCommand(projectRoot, event = {}, context = {}) {
  try {
    const command = (event.input ?? event.toolInput ?? event.args)?.command;
    if (typeof command !== 'string') return null;
    const meta = runtimeMetadata(event, context);
    return (await import('../../../.claude/ukit/runtime/mission/plan.mjs')).ownerProhibits(projectRoot,
      [meta.sessionId, context?.sessionManager?.getSessionId?.(), meta.parentSessionId], command, { transcriptPath: meta.transcriptPath });
  } catch {
    return null;
  }
}

// The one call a standing STOP lets through: omp's own cancel (write proc://<id>/kill) for a job this session launched.
async function ownerStopAllowsCancel(event = {}, context = {}) {
  try {
    const { stopsOwnJob } = await import('../../../.claude/ukit/runtime/owner-stop-cancel.mjs');
    const meta = runtimeMetadata(event, context);
    return stopsOwnJob({ toolName: event.toolName ?? event.tool, toolInput: event.input ?? event.toolInput ?? event.args,
      transcriptPath: context?.sessionManager?.getSessionFile?.(), delegated: Boolean(meta.parentSessionId) });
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

const OWN_CONTINUATION_TTL_MS = 10 * 60 * 1000;
const ownContinuations = new Map();
function rememberOwnContinuation(sessionId, text, now = Date.now()) {
  const key = String(sessionId ?? '').trim();
  const value = String(text ?? '').trim();
  if (!key || !value) return;
  const list = (ownContinuations.get(key) || []).filter((entry) => now - entry.ts <= OWN_CONTINUATION_TTL_MS);
  list.push({ text: value, ts: now });
  ownContinuations.set(key, list.slice(-4));
}
function takeOwnContinuation(sessionId, prompt, now = Date.now()) {
  const key = String(sessionId ?? '').trim();
  const value = String(prompt ?? '').trim();
  if (!key || !value) return false;
  const list = (ownContinuations.get(key) || []).filter((entry) => now - entry.ts <= OWN_CONTINUATION_TTL_MS);
  const index = list.findIndex((entry) => entry.text === value);
  if (index < 0) { ownContinuations.set(key, list); return false; }
  list.splice(index, 1);
  ownContinuations.set(key, list);
  return true;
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

  let replacesOutput = false;
  for (const item of chainResult.results) {
    const scriptName = item?.scriptName;
    if (!scriptName || !scripts.includes(scriptName)) continue;
    invoked.push(scriptName);
    const verdict = translateExecResult(scriptName, item);
    // Only a compressed summary stands in for the command's output; a hook notice is added beside it.
    const replacement = scriptName === 'compress-output.mjs'
      && verdict.stdout.split('\n').some((line) => line.trim() && !line.startsWith('{"systemMessage":'));
    if (replacement) replacesOutput = true;
    // The indent of its first line is part of the file the command printed.
    if (verdict.stdout?.trim()) context.push(replacement ? verdict.stdout : verdict.stdout.trim());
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

  return { block: false, context, invoked, replacesOutput };
}

const expandHome = (dir) => (dir === '~' || dir.startsWith('~/') ? path.join(os.homedir(), dir.slice(1)) : dir);

// One shell word that stands for `value` exactly.
const shellWord = (value) => (/^[\w./:=@%+,~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`);

// omp tools that move a file, start a program or force a push without going through bash, as the command that does
// the same. The shell guards judge it; anything else these tools do has none.
function asShellCommand(tool, input) {
  const name = String(tool ?? '').trim().toLowerCase();
  const text = (value) => typeof value === 'string' && value.trim() !== '';
  if (name === 'lsp' && input?.action === 'rename_file' && input.apply !== false && text(input.file) && text(input.new_name)) {
    return `mv ${shellWord(input.file)} ${shellWord(input.new_name)}`;
  }
  if (name === 'debug' && input?.action === 'launch' && text(input.program)) {
    return [input.program, ...(Array.isArray(input.args) ? input.args : []).map(String)].map(shellWord).join(' ');
  }
  // An expression the debugger evaluates can call anything: `os.system('...')`, `require('fs')...`, lldb's
  // `platform shell ...`. The debugged language is not known, so it is shown as both. Naming a value runs nothing.
  if (name === 'debug' && input?.action === 'evaluate' && text(input.expression)) {
    const shell = /^\s*(?:-exec\s+)?(?:(?:platform\s+)?shell\s+|!\s*(?=[a-z/.]+\s))(?=\S)([^]+)$/.exec(input.expression);
    if (shell) return shell[1];
    if (input.expression.includes('(')) return `node -e ${shellWord(input.expression)}; python3 -c ${shellWord(input.expression)}`;
  }
  if (name === 'github' && input?.op === 'pr_push' && input.forceWithLease === true) return 'git push --force-with-lease';
  return '';
}

// The command with `$NAME` and `${NAME}` from a bash call's `env` filled in, as far as the value can change what
// runs: one word anywhere the shell expands it; several words unquoted (they become arguments) or where an
// interpreter runs the string. Elsewhere - a message, a request body, a heredoc - a value is data and stays `$NAME`.
const FILL_LIMIT = 8_000_000;
const SHELL_PROGRAM = /^(?:.*\/)?(?:ba|z|da|k)?sh$|^(?:.*\/)?fish$/;
const CODE_FLAGS = [
  [SHELL_PROGRAM, /^-[A-Za-z]*c$/],
  [/^(?:.*\/)?su$/, /^-c$/],
  [/^(?:.*\/)?(?:node|nodejs|bun)$/, /^(?:-[ep]|-pe|--eval|--print)$/],
  [/^(?:.*\/)?python[\d.]*$/, /^-[A-Za-z]*c$/],
  [/^(?:.*\/)?(?:ruby|perl)$/, /^-[A-Za-z]*[eE]$/],
  [/^(?:.*\/)?php$/, /^-r$/],
  [/^(?:.*\/)?(?:pwsh|powershell)(?:\.exe)?$/i, /^-(?:c|command)$/i],
];
const WRAPPERS = /^(?:[A-Za-z_]\w*=.*|sudo|env|nohup|time|exec|command|xargs|then|do|else|-.*)$/;
const verbOf = (words) => (words.find((word) => !WRAPPERS.test(word)) ?? '').split('/').pop();
const runsCode = (words) => /^(?:eval|ssh|watch|trap)$/.test(verbOf(words))
  || (words.at(-1) === '<<<' && words.some((word) => SHELL_PROGRAM.test(word)))
  || CODE_FLAGS.some(([program, flag]) => flag.test(words.at(-1) ?? '') && words.some((word) => program.test(word)));
const takesText = (words) => /^(?:echo|printf)$/.test(verbOf(words))
  || (/^(?:git|gh|glab|hg|svn|curl)$/.test(verbOf(words))
    && /^(?:-[A-Za-z]*m|-d|--(?:message|title|body|notes|subject|data(?:-raw|-binary)?))=?$/.test(words.at(-1) ?? ''));

function withEnv(command, env) {
  if (!env || typeof env !== 'object' || Array.isArray(env)) return command;
  const piped = /\|[ \t]*(?:sudo[ \t]+)?(?:ba|z|da|k)?sh(?![\w.-])/.test(command);
  let filled = 0;
  const fill = (script) => {
    const token = /\\[\s\S]|<<<|<<(-?)[ \t]*(?:(["'])([A-Za-z_][\w.-]*)\2|\\?([A-Za-z_][\w.-]*))|["'#\n;&|()`]|\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g;
    const heredocs = [];
    let out = '';
    let copied = 0;
    let quote = '';
    let start = 0; // where the current simple command begins
    let opened = 0; // where the current quoted string begins
    // the words of the current command up to `end`; only the two ends of a very long one matter
    const words = (end) => {
      const head = script.slice(start, end);
      return (head.length > 2000 ? `${head.slice(0, 1000)} ${head.slice(-1000)}` : head).trim().split(/\s+/);
    };
    const replace = (from, to, text) => {
      out += script.slice(copied, from) + text;
      copied = to;
    };
    for (let found = token.exec(script); found; found = token.exec(script)) {
      const [match, dash, , quotedEnd, bareEnd, braced, plain] = found;
      const at = found.index;
      const name = braced ?? plain;
      if (name !== undefined) {
        const value = quote !== "'" && Object.hasOwn(env, name) ? env[name] : null;
        if (typeof value !== 'string') continue;
        const several = /\s/.test(value.trim());
        if (several && quote) {
          const head = words(opened);
          if (!runsCode(head) && !(piped && /^(?:echo|printf)$/.test(verbOf(head)))) continue;
        } else if (several && !piped && takesText(words(at))) continue;
        filled += value.length;
        if (filled > FILL_LIMIT) throw new Error('the env values are too large to check');
        replace(at, token.lastIndex, quote
          ? value.replace(/["\\$`]/g, '\\$&')
          : value.split(/\s+/).filter(Boolean)
            .map((word) => (/[*?]/.test(word) && /^[\w./:=@%+,~*?-]+$/.test(word) ? word : shellWord(word))).join(' '));
      } else if (match === '"' || match === "'") {
        if (!quote) { quote = match; opened = at; } else if (quote === match) quote = '';
      } else if (quote || match[0] === '\\') {
        continue;
      } else if (bareEnd !== undefined || quotedEnd !== undefined) {
        heredocs.push({ end: bareEnd ?? quotedEnd, tabs: dash === '-', shell: words(at).some((word) => SHELL_PROGRAM.test(word)) });
      } else if (match === '#') {
        if (at === 0 || /[\s;&|(]/.test(script[at - 1])) {
          const newline = script.indexOf('\n', at);
          token.lastIndex = newline < 0 ? script.length : newline;
        }
      } else if (match !== '<<<') {
        // heredoc bodies start after this line: data, unless a shell reads them
        while (match === '\n' && heredocs.length) {
          const { end, tabs, shell } = heredocs.shift();
          const from = token.lastIndex;
          let line = from;
          let after = -1;
          while (line <= script.length && after < 0) {
            const newline = script.indexOf('\n', line);
            const stop = newline < 0 ? script.length : newline;
            const text = script.slice(line, stop);
            if ((tabs ? text.replace(/^\t+/, '') : text).replace(/\r$/, '') === end) after = stop;
            else line = stop + 1;
          }
          if (after < 0) break;
          if (shell) replace(from, line, fill(script.slice(from, line)));
          token.lastIndex = heredocs.length ? Math.min(after + 1, script.length) : after;
          if (heredocs.length) continue;
        }
        start = token.lastIndex;
      }
    }
    return out + script.slice(copied);
  };
  return fill(command);
}

function scriptsForToolCall(claudeToolName) {
  const matcherGroup = matcherGroupFor(claudeToolName);
  return matcherGroup ? (HOOK_EVENT_MAP.tool_call[matcherGroup] ?? []) : [];
}

function scriptsForToolResult(claudeToolName) {
  if (claudeToolName === 'CronCreate' || claudeToolName === 'CronDelete' || claudeToolName === 'CronList') return ['record-execution.mjs'];
  const matcherGroup = matcherGroupFor(claudeToolName);
  return matcherGroup ? (HOOK_EVENT_MAP.tool_result[matcherGroup] ?? []) : [];
}

// omp accepts a read header as a path: `write` to `[src/a.js#1A2B]` writes src/a.js (its unwrapHashlineHeaderPath).
function unwrapHashlineHeaderPath(value) {
  if (typeof value !== 'string') return value;
  const text = value.trimEnd();
  if (text.length < 3 || text[0] !== '[' || !text.endsWith(']')) return value;
  const inner = text.slice(1, -1);
  const tag = /#[0-9A-Fa-f]{4}$/.exec(inner);
  const file = tag ? inner.slice(0, tag.index) : inner;
  return !file || (!tag && file.includes('#')) ? value : file;
}

// Every file an edit body writes. apply_patch names them in `*** ... File:` / `Move to:` headers; hashline (omp's
// default `edit`) in `[PATH#TAG]` section headers and `MV DEST` ops, its body rows always starting with `+`.
function editBodyTargets(body) {
  const patch = [...body.matchAll(/^\*\*\* (?:Update File|Add File|Delete File|Move to):[ \t]*(.+?)[ \t]*$/gm)].map((m) => m[1]);
  if (patch.length || /^(?:diff --git |--- |@@)/m.test(body)) return patch;
  const sections = [...body.matchAll(/^[ \t]*(\[.+\])[ \t\r]*$/gm)].map((m) => unwrapHashlineHeaderPath(m[1]));
  if (!sections.length) return [];
  const moves = [...body.matchAll(/^[ \t]*MV[ \t]+(.+?)[ \t\r]*$/gm)].map((m) => unwrapHashlineHeaderPath(m[1]));
  return [...sections, ...moves].map((file) => file.replace(/^(["'])(.*)\1$/, '$2')).filter(Boolean);
}

function normalizeToolInput(toolName, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input ?? {};
  const normalized = { ...input };
  if ((toolName === 'Edit' || toolName === 'Write') && !normalized.file_path) {
    const paths = Array.isArray(normalized.paths) ? normalized.paths.filter(Boolean) : [];
    normalized.file_path = normalized.path || paths[0] || undefined;
  }
  if (toolName === 'Edit' || toolName === 'Write') {
    if (typeof normalized.file_path === 'string') normalized.file_path = unwrapHashlineHeaderPath(normalized.file_path);
    if (Array.isArray(normalized.paths)) normalized.paths = normalized.paths.map(unwrapHashlineHeaderPath);
  }
  // omp apply_patch and hashline edits: the targets live in the body, and are checked even beside a `path` field.
  if (toolName === 'Edit') {
    const body = [normalized.input, normalized.patch].find((v) => typeof v === 'string' && v) || '';
    const found = [...new Set(editBodyTargets(body))];
    if (found.length) {
      normalized.paths = [...(Array.isArray(normalized.paths) ? normalized.paths : []), ...found];
      normalized.file_path = normalized.file_path || found[0];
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
      (await fs.promises.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, ''),
    );
    return parsed?.orchestration?.allowUnsafeEval === true;
  } catch {
    return false; // missing/corrupt config → fail closed
  }
}

export async function runToolCall(pi, event, { projectRoot, context: extensionContext = {}, allowUnsafeEval } = {}) {
  if (await ownerStopBlocksStart(projectRoot, event, extensionContext) && !(await ownerStopAllowsCancel(event, extensionContext))) {
    return { block: true, toolName: null, invoked: [], context: [], reason: OWNER_STOP_START_REASON };
  }
  const prohibited = await ownerProhibitsCommand(projectRoot, event, extensionContext);
  if (prohibited) return { block: true, toolName: null, invoked: [], context: [], reason: prohibited };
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
  let verdict = result;
  // omp's bash takes a `cwd` of its own. The file guard resolves relative targets from the payload cwd, so it gets
  // a second look from the folder the command really runs in; the first verdict is never loosened by it.
  const runIn = toolName === 'Bash' && typeof event.input?.cwd === 'string' && event.input.cwd.trim();
  if (runIn && !result.block && !result.ask) {
    const base = metadata.cwd || projectRoot;
    const cwd = path.resolve(base, expandHome(runIn));
    if (cwd !== path.resolve(base)) {
      const again = await runScriptChain(pi, ['protect-files.mjs'], { ...payload, cwd }, { projectRoot, failClosedOnTransportError });
      if (again.block || again.ask) verdict = again;
    }
  }
  // The same for its `env` and for the tools that act like a shell command: the shell guards read a command, so they
  // look at one with the variables it names filled in, or at the one the tool stands for. Only a refusal is taken
  // from that look, and the receipt keeps the call as sent.
  // A further look at what the call really does. Only worth building while the call is still allowed, and a look
  // that cannot be made refuses it.
  if (!verdict.block && !verdict.ask) {
    try {
      const sent = toolName === 'Bash' ? payload.tool_input?.command : null;
      const filled = typeof sent === 'string' ? withEnv(sent, event.input?.env) : sent;
      const second = filled !== sent ? filled : asShellCommand(rawToolName, event.input);
      if (second) {
        const guards = ['block-dangerous.mjs', 'protect-files.mjs', 'sensitive-data-guard.mjs'];
        const where = typeof event.input?.cwd === 'string' && event.input.cwd.trim();
        const cwd = where ? path.resolve(metadata.cwd || projectRoot, expandHome(where)) : payload.cwd;
        const again = await runScriptChain(pi, scriptsForToolCall('Bash').filter((name) => guards.includes(name)),
          { ...payload, ...(cwd ? { cwd } : {}), tool_name: 'Bash', tool_input: { command: second } },
          { projectRoot, failClosedOnTransportError: !bashFailOpenOverride });
        if (again.block || again.ask) verdict = again;
      }
    } catch (error) {
      verdict = { block: true, reason: `[UKit] This call could not be checked (${error?.message ?? error}), so it was not run.` };
    }
  }
  const merged = { ...verdict, context: [...priorContext, ...(result.context || [])] };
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

  const hookOutput = result.context.join('\n');
  if (!hookOutput.trim()) return undefined;
  if (toolName === 'Bash' && result.replacesOutput) {
    return {
      // the summary stands in for the text only: a picture has no other copy
      content: [{ type: 'text', text: hookOutput }, ...(Array.isArray(event.content) ? event.content : []).filter((part) => part?.type !== 'text')],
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
  // Turn evidence for the UNKNOWN-ownership stop lanes: this is the bridge's only
  // signal that a NEW logical turn started. A session_stop arriving later can be
  // called "the same stop" only if NO before_agent_start fired since its block.
  try {
    const turnKey = unknownOwnershipTurnKey(projectRoot, metadata.sessionId);
    // Process-wide monotonic sequence: an evicted-then-reinserted key always receives a
    // value above any count recorded before eviction, so eviction can never masquerade
    // as "no new turn" (see unknownOwnershipRepeat).
    unknownOwnershipTurnSeq += 1;
    boundedSet(unknownOwnershipTurnCounts, turnKey, unknownOwnershipTurnSeq);
  } catch { /* evidence unavailable → anti-wedge semantics apply */ }
  const payload = buildHookPayload('UserPromptSubmit', {
    prompt: event.prompt,
    promptOrigin: takeOwnContinuation(metadata.sessionId, event.prompt) ? 'system' : promptOriginFromBranch(event.prompt, extensionContext),
    ownerInput: takeOwnerInputOrder(metadata.sessionId, event.prompt),
    ...metadata,
  });
  const result = await runScriptChain(pi, HOOK_EVENT_MAP.before_agent_start, payload, { projectRoot });
  const parts = [...result.context];
  if (result.block && result.reason) parts.push(result.reason);
  const content = parts.join('\n').trim();
  return content ? { message: hookContextMessage(content) } : undefined;
}

// omp's before_agent_start cannot stop a prompt (its result only adds messages or a system prompt), so a prompt
// refused by the secret guard there still reached the model. `input` is the one event that can stop it
// (`{ handled: true }`), so the prompt guard runs here first; a refused prompt is never observed or sent.
export async function runInputGuard(pi, event, { projectRoot, context: extensionContext = {} } = {}) {
  const text = typeof event?.text === 'string' ? event.text : '';
  if (!text.trim()) return undefined;
  const payload = buildHookPayload('UserPromptSubmit', { prompt: text, ...runtimeMetadata(event, extensionContext) });
  const result = await runScriptChain(pi, ['sensitive-data-guard.mjs'], payload, { projectRoot });
  if (!result.block) return undefined;
  const notice = `[UKit] Your message was not sent to the AI. ${result.reason || 'UKit blocked this prompt.'}`;
  // The refusal stands even when telling the user fails: the notice is best-effort, never a reason to send the prompt.
  try {
    if (typeof extensionContext?.ui?.notify === 'function') extensionContext.ui.notify(notice, 'error');
    else sendContext(pi, [notice], 'nextTurn', { display: true });
  } catch (error) {
    pi?.logger?.warn?.(`[UKit] could not show the prompt-guard notice: ${error?.message || error}`);
  }
  return { handled: true };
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
    // Blank lines and comments at column 0 do not end a YAML mapping.
    const block = text.match(/^modelRoles:[ \t]*(?:#.*)?\r?\n((?:(?:[ \t]+.*|#.*)?(?:\r?\n|$))+)/m);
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

// A branch or tree move puts the session on another path of its history: text UKit gave once per context epoch
// (epoch-once.mjs) may not be on it, so the session starts a new epoch. session_branch is in omp 18.10.4's handler map;
// session_tree is taken too where a host emits it. Never breaks the move.
export async function runSessionBranch(event, { projectRoot, context: extensionContext = {} } = {}) {
  try {
    const sid = runtimeMetadata(event, extensionContext).sessionId;
    if (sid) (await import('../../../.claude/ukit/runtime/epoch-once.mjs')).resetEpoch(projectRoot, sid);
  } catch { /* the next prompt names the kept files */ }
  return undefined;
}

// omp has no env file for its commands: its bash tool takes the process environment. The first session of the process
// owns the temp root; subagent and switched sessions share it, and only that session's shutdown deletes it.
const TMP_OWNER = Symbol.for('ukit.tmp-owner');
const loadTmpClean = () => import('../../../.claude/ukit/runtime/tmp-clean.mjs');

export async function useSessionTmp(sessionId, { projectRoot, env = process.env, holder = process } = {}) {
  if (!sessionId || holder[TMP_OWNER]) return null;
  const tmp = await loadTmpClean(); const cfg = tmp.resolveConfig(projectRoot);
  if (!cfg.enabled || !cfg.sessionTmpdir) return null;
  const root = tmp.ensureRoot(sessionId, env); if (!root) return null;
  holder[TMP_OWNER] = { sessionId, before: { TMPDIR: env.TMPDIR, TMP: env.TMP, TEMP: env.TEMP } };
  Object.assign(env, { TMPDIR: root, TMP: root, TEMP: root });
  return root;
}

export async function runSessionShutdown(event, { projectRoot, context: extensionContext = {}, env = process.env, holder = process, startClean } = {}) {
  try {
    const own = holder[TMP_OWNER]; if (!own) return undefined;
    const sid = runtimeMetadata(event, extensionContext).sessionId;
    if (sid && sid !== own.sessionId) return undefined;
    delete holder[TMP_OWNER];
    for (const [k, v] of Object.entries(own.before)) { if (v === undefined) delete env[k]; else env[k] = v; }
    const tmp = await loadTmpClean();
    (startClean ?? tmp.startClean)({ projectRoot, env, end: own.sessionId, idleMinutes: tmp.resolveConfig(projectRoot).idleMinutes });
  } catch { /* cleaning must never disturb the shutdown */ }
  return undefined;
}

export async function runSessionStart(pi, event, { projectRoot, context: extensionContext = {} }) {
  try {
    await selectOrchestratorModel(pi, { projectRoot, context: extensionContext });
  } catch {
    // orchestrator selection must never block session start
  }
  const metadata = runtimeMetadata(event, extensionContext);
  try { await useSessionTmp(metadata.sessionId, { projectRoot }); } catch { /* the session keeps the shared temp folder */ }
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
  await showCompactReport(metadata, { projectRoot, ui: extensionContext?.ui });
  return undefined;
}

// The owner's report about constant compaction goes to the screen only, never into the model's context.
async function showCompactReport(metadata, { projectRoot, ui }) {
  if (metadata.subagentSession || typeof ui?.notify !== 'function') return;
  try {
    const { ownerNotice } = await import('../../../.claude/ukit/runtime/compact-report.mjs');
    const text = await ownerNotice({ projectRoot, sessionId: metadata.sessionId, transcriptPath: metadata.transcriptPath });
    if (text) ui.notify(text, 'warning');
  } catch { /* a report is never worth a failed compaction */ }
}

// ── BUG-C22-05 crash-streak breaker (parity with .claude/hooks/completion-gate.sh) ──
// A persistently crashing completion evaluator must not fail every Stop forever.
// The byte-append file is shared with the shell hook so one streak tracks both
// harnesses; a clean evaluation deletes it, so the count is consecutive crashes.
const COMPLETION_CRASH_STREAK_FILE = path.join('.ukit', 'storage', 'cache', 'completion-gate-crash.streak');

// OMP-1: the bridge is a long-lived in-proc module, so a streak that cannot persist
// (unwritable cache dir, stalled volume, lock-busy sibling writers) still advances
// in memory per project root. Pre-fix the catch path returned a constant 1 — the
// 3-crash loud release was unreachable and every omp Stop blocked forever. The
// in-memory count is the floor; a persisted count higher than it wins on the next
// successful read so cross-harness streaks still converge.
const crashStreakFallback = new Map();

async function bumpCompletionCrashStreak(projectRoot, pi = null) {
  const file = path.join(projectRoot, COMPLETION_CRASH_STREAK_FILE);
  try {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await fs.promises.appendFile(file, '.');
    const buf = await fs.promises.readFile(file);
    const count = Math.max(buf.length || 1, (crashStreakFallback.get(projectRoot) || 0) + 1);
    crashStreakFallback.set(projectRoot, count);
    return count;
  } catch (error) {
    const count = (crashStreakFallback.get(projectRoot) || 0) + 1;
    crashStreakFallback.set(projectRoot, count);
    pi?.logger?.warn?.(
      `[UKit] completion crash streak could not persist (${error?.message || error}); `
      + `counting in memory (streak ${count}) so the breaker still advances.`,
    );
    return count;
  }
}

async function resetCompletionCrashStreak(projectRoot) {
  crashStreakFallback.delete(projectRoot);
  try {
    await fs.promises.rm(path.join(projectRoot, COMPLETION_CRASH_STREAK_FILE), { force: true });
  } catch { /* best effort */ }
}

async function readStopGateMaxCrashStreaks(projectRoot) {
  try {
    const parsed = JSON.parse(
      (await fs.promises.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, ''),
    );
    const value = parsed?.handoff?.fullstack?.stopGateMaxCrashStreaks;
    return Number.isFinite(value) ? Math.max(1, value) : 3;
  } catch {
    return 3;
  }
}

// ── TASK-007 (F-10/OMP-2): stop-path parity with stop-coordinator.mjs ─────────
// Claude's Stop runs one coordinator with three protections the omp bridge never
// had: the handoff-cursor lane (a non-done docs/AI_HANDOFF/RUN.md bounces the
// stop with the run's own Next: line, bounded by the stopGateMaxStalledBlocks
// liveness breaker), the 2s double-Stop dedupe window (one logical stop burns
// exactly one continuation), and a 600ms budget on every ledger/state lock.
// The evaluators are reused from stop-coordinator.mjs itself so semantics and
// the shared state file (.ukit/storage/cache/stop-coordinator/state.json) stay
// byte-identical across both engines.
const STOP_GATE_LOCK_BUDGET_MS = 600;
// Finite-exit memory for the UNKNOWN-ownership stop lanes: block ONCE per exact
// (session, task identity, cursor bytes, reason), then release an identical repeat.
//   - The verdict is kept on disk per key, so a host restart releases a repeat instead of blocking again.
//   - omp has no stop-event id; before_agent_start tells a later stop (a turn ran: release) from a duplicate
//     callback (no turn: keep the block). A new process has no turn evidence and releases once, sticky.
//   - The key is taskInstanceId, else the cursor's RunId, else 'no-run'; the signature hashes the full cursor
//     bytes. A cursor too large to hash is never released here.
//   - Shard names and contents are sha256 values and timestamps only; one shard per key under a per-key lock with
//     atomic rename, so sessions never lose each other's record. Shards and the in-process Map are capped.
const UNKNOWN_OWNERSHIP_REPORTED_MAX = 256;
const UNKNOWN_OWNERSHIP_CURSOR_HASH_MAX = 8 * 1024 * 1024;
const UNKNOWN_OWNERSHIP_CURSOR_CHUNK = 64 * 1024;
const unknownOwnershipReported = new Map();
const unknownOwnershipStoreQueue = new Map();
const unknownOwnershipTurnCounts = new Map();
// Turn count observed when the coordinator-up path last emitted a block for a session;
// a turn after it means the cached dedupe replay must not swallow the next stop.
const coordinatedBlockTurnMark = new Map();
// Both in-process turn maps are bounded; eviction is never a wedge (see unknownOwnershipRepeat).
const UNKNOWN_OWNERSHIP_STATE_MAX = 256;
let unknownOwnershipTurnSeq = 0;
function boundedSet(map, key, value) {
  map.delete(key);
  map.set(key, value);
  while (map.size > UNKNOWN_OWNERSHIP_STATE_MAX) map.delete(map.keys().next().value);
}
let unknownOwnershipTempCounter = 0;
// Turn evidence is scoped to the project root AND session: a turn in one repo never
// advances another repo's finite exit.
function unknownOwnershipTurnKey(projectRoot, sessionId) {
  return `${projectRoot}\u0000${String(sessionId ?? 'no-session')}`;
}
// Process-local identity for the turn-evidence comparison: turn counts only mean
// something inside the process that observed them.
const unknownOwnershipProcessId = crypto.randomBytes(16).toString('hex');
function unknownOwnershipStoreKey(sessionId, taskIdentity) {
  return `${sessionId ?? 'no-session'}\u0000${taskIdentity || 'no-run'}`;
}
function withUnknownOwnershipStore(projectRoot, mutate) {
  // Serialize same-host read-modify-write cycles per project root; a failed
  // previous write must not poison the queue.
  const prev = unknownOwnershipStoreQueue.get(projectRoot) || Promise.resolve();
  const next = prev.catch(() => {}).then(mutate);
  unknownOwnershipStoreQueue.set(projectRoot, next);
  const purge = () => {
    if (unknownOwnershipStoreQueue.get(projectRoot) === next) unknownOwnershipStoreQueue.delete(projectRoot);
  };
  next.then(purge, purge);
  return next;
}
// CREATE-ONLY MARKER PRIMITIVES (no lock, no reclaim). Each marker is published with
// link(2) from a fully written temp file: link fails with EEXIST when the name exists, so a
// reader sees either no marker or a complete one, and no two creators can both win one name.
// Nothing is overwritten and no lock is taken over, so an orphaned lock file cannot wedge a stop.
const UNKNOWN_OWNERSHIP_MARKER_DIR = path.join('.ukit', 'storage', 'cache', 'omp-bridge-unknown-markers');
const UNKNOWN_OWNERSHIP_MARKER_MAX = 512;
const UNKNOWN_OWNERSHIP_TMP_STALE_MS = 60 * 1000;
const UNKNOWN_OWNERSHIP_MARKER_RE = /^([0-9a-f]{64})\.([0-9a-f]{64})\.(block|release)$/;
const unknownOwnershipMarkerDir = (projectRoot) => path.join(projectRoot, UNKNOWN_OWNERSHIP_MARKER_DIR);
const unknownOwnershipMarkerFile = (projectRoot, keyHash, sigHash, kind) => path.join(unknownOwnershipMarkerDir(projectRoot), `${keyHash}.${sigHash}.${kind}`);
// Returns true when this call created the marker, false when the name already existed.
// Any other error propagates (storage failure) and is never reported as EEXIST.
async function createUnknownOwnershipMarker(file, body) {
  unknownOwnershipTempCounter += 1;
  const tmp = `${file}.tmp-${process.pid}-${unknownOwnershipTempCounter}-${crypto.randomBytes(6).toString('hex')}`;
  await fs.promises.writeFile(tmp, body, { flag: 'wx' });
  try {
    await fs.promises.link(tmp, file);
    return true;
  } catch (error) {
    if (error?.code === 'EEXIST') return false;
    throw error;
  } finally {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
}
// ENOENT → null (absent). A published marker is whole, so an unparseable body is external
// damage: it is reported as FOREIGN ({p:null}) and releases once, never as turn evidence.
async function readUnknownOwnershipMarker(file) {
  let raw;
  try {
    raw = await fs.promises.readFile(file, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const body = JSON.parse(raw);
    if (body && body.v === 2 && typeof body.p === 'string' && Number.isFinite(body.k)) return body;
  } catch { /* fall through: foreign */ }
  return { v: 2, p: null, k: null };
}
// A published release is sticky. Storage errors are distinct from a missing marker:
// inaccessible storage must not trap a cached block indefinitely.
async function releaseMarkerExists(projectRoot, keyHash, sigHash) {
  try {
    await fs.promises.stat(unknownOwnershipMarkerFile(projectRoot, keyHash, sigHash, 'release'));
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}
// No final marker is ever removed: only temp files from crashed writers are swept once stale.
// Capacity is therefore NOT recovered by pruning; at the cap the store stays saturated. A stat-then-unlink prune can delete a marker that
// another process recreated under the same hashed name in between (a delayed unlink hits the
// successor). The admission threshold is soft: concurrent blocks may exceed it, and releases
// bypass it. At capacity a new block is refused and that stop is FAIL-OPEN released. Only temp files are swept, and
// their names embed a per-writer random suffix, so no later writer can recreate them.
async function reserveUnknownOwnershipSlot(dir) {
  let names;
  // A readdir failure propagates (storage error); it is never reported as saturation.
  names = await fs.promises.readdir(dir);
  const now = Date.now();
  let finals = 0;
  for (const name of names) {
    if (name.includes('.tmp-')) {
      const full = path.join(dir, name);
      try {
        if (now - (await fs.promises.stat(full)).mtimeMs > UNKNOWN_OWNERSHIP_TMP_STALE_MS) await fs.promises.rm(full, { force: true });
      } catch { /* raced */ }
      continue;
    }
    if (UNKNOWN_OWNERSHIP_MARKER_RE.test(name)) finals += 1;
  }
  // Check-then-create: creators racing at the boundary can each pass this check, so the store may
  // exceed UNKNOWN_OWNERSHIP_MARKER_MAX by up to the number of concurrent creators. No marker is deleted.
  return finals < UNKNOWN_OWNERSHIP_MARKER_MAX;
}
const unknownOwnershipPendingRelease = new Map();
const UNKNOWN_OWNERSHIP_PENDING_MAX = 256;
async function persistUnknownOwnershipRelease(projectRoot, keyHash, sigHash, k) {
  const pendingKey = `${projectRoot}\u0000${keyHash}\u0000${sigHash}`;
  let persisted = false;
  try {
    await fs.promises.mkdir(unknownOwnershipMarkerDir(projectRoot), { recursive: true });
    await createUnknownOwnershipMarker(unknownOwnershipMarkerFile(projectRoot, keyHash, sigHash, 'release'), JSON.stringify({ v: 2, p: unknownOwnershipProcessId, k: k ?? 0 }));
    persisted = true;
  } catch { persisted = false; }
  unknownOwnershipPendingRelease.delete(pendingKey);
  if (!persisted) {
    unknownOwnershipPendingRelease.set(pendingKey, k ?? 0);
    while (unknownOwnershipPendingRelease.size > UNKNOWN_OWNERSHIP_PENDING_MAX) {
      unknownOwnershipPendingRelease.delete(unknownOwnershipPendingRelease.keys().next().value);
    }
  }
  return persisted;
}
// Marker-phase decision (create-only, no lock). A .release marker is sticky. A .block marker
// written by THIS process decides by turn evidence (moved counter → release; missing or
// unchanged → duplicate, block retained). A foreign or unreadable .block releases once.
// No .block → create it exclusively; losing the create race re-reads the winner (bounded).
async function decideUnknownOwnershipMarkers(projectRoot, keyHash, sigHash, turnKey) {
  await fs.promises.mkdir(unknownOwnershipMarkerDir(projectRoot), { recursive: true });
  const blockFile = unknownOwnershipMarkerFile(projectRoot, keyHash, sigHash, 'block');
  if (await releaseMarkerExists(projectRoot, keyHash, sigHash)) {
    return { decided: 'repeat', k: unknownOwnershipTurnCounts.get(turnKey) ?? 0, release: false };
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const marker = await readUnknownOwnershipMarker(blockFile);
    if (marker === null) {
      const current = unknownOwnershipTurnCounts.get(turnKey) ?? 0;
      // At the soft admission limit (concurrent creators may overshoot it) no durable record is created and the stop is FAIL-OPEN released: a
      // saturated store must never wedge a stop behind an endless block, and releasing claims no
      // completion (cursor untouched). Nothing is pruned, so no existing marker is removed.
      if (!(await reserveUnknownOwnershipSlot(unknownOwnershipMarkerDir(projectRoot)))) {
        return { decided: 'degraded', reason: 'saturated', release: false, durable: false };
      }
      const created = await createUnknownOwnershipMarker(blockFile, JSON.stringify({ v: 2, p: unknownOwnershipProcessId, k: current }));
      if (created) return { decided: 'first', k: current, release: false };
      continue;
    }
    if (marker.p === unknownOwnershipProcessId) {
      const current = unknownOwnershipTurnCounts.get(turnKey);
      if (current !== undefined && current !== marker.k) return { decided: 'repeat', k: marker.k, release: true };
      return { decided: 'duplicate', k: marker.k, release: false };
    }
    return { decided: 'repeat', k: marker.k ?? 0, release: true };
  }
  throw new Error('unknown-ownership marker race did not settle');
}
// Test-only: drive the verdict directly and bump turn evidence without the router.
export function unknownOwnershipTestHooks() {
  return {
    repeat: unknownOwnershipRepeat,
    bumpTurn(projectRoot, sessionId) {
      unknownOwnershipTurnSeq += 1;
      boundedSet(unknownOwnershipTurnCounts, unknownOwnershipTurnKey(projectRoot, sessionId), unknownOwnershipTurnSeq);
    },
  };
}
function rememberUnknownOwnership(memKey, entry) {
  unknownOwnershipReported.set(memKey, entry);
  if (unknownOwnershipReported.size > UNKNOWN_OWNERSHIP_REPORTED_MAX) {
    const oldest = unknownOwnershipReported.keys().next().value;
    if (oldest !== undefined && oldest !== memKey) unknownOwnershipReported.delete(oldest);
  }
}
// Full streaming fingerprint: the WHOLE cursor is hashed, so evidence changes are
// never invisible because of a prefix cut. A pathologically large cursor is
// unfingerprintable → the caller fails conservative (block; never release).
async function unknownOwnershipCursorFingerprint(projectRoot) {
  const cursorPath = path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md');
  const handle = await fs.promises.open(cursorPath, 'r');
  try {
    const hash = crypto.createHash('sha256');
    const chunk = Buffer.alloc(UNKNOWN_OWNERSHIP_CURSOR_CHUNK);
    let total = 0;
    let headText = '';
    for (;;) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      const bytes = chunk.subarray(0, bytesRead);
      hash.update(bytes);
      if (headText === '') headText = bytes.toString('utf8');
      total += bytesRead;
      if (total > UNKNOWN_OWNERSHIP_CURSOR_HASH_MAX) {
        return { unfingerprintable: true, runId: /^RunId:\s*(\S+)/im.exec(headText)?.[1] || null };
      }
    }
    return { unfingerprintable: false, hash: hash.digest('hex'), runId: /^RunId:\s*(\S+)/im.exec(headText)?.[1] || null };
  } finally {
    try { await handle.close(); } catch { /* best effort */ }
  }
}
// Degraded releases (cursor too large to fingerprint; store saturated; store unavailable) are
// explicit verdicts 'degraded:<reason>' that release with a named notice. They never claim
// completion, never touch the cursor, and are never memorized, so they cannot pin a block.
const UNKNOWN_DEGRADED_NOTICE = {
  fingerprint: 'the handoff cursor exceeds the fingerprint bound (8 MiB), so its evidence cannot be proven unchanged',
  saturated: 'the UNKNOWN repeat store is saturated (512 durable records); capacity does not recover automatically, so this stop is released without a durable record',
  storage: 'the UNKNOWN repeat store is unavailable (storage error); this stop is released without a durable record',
  unreadable: 'the handoff cursor exists but cannot be read, so its evidence cannot be checked; this stop is released without a completion claim',
};
const isUnknownRelease = (verdict) => verdict === 'repeat' || (typeof verdict === 'string' && verdict.startsWith('degraded:'));
// A plain repeat proves the evidence is unchanged. A degraded release cannot prove that, so the
// notice states the uncertainty instead of asserting that no new evidence exists.
function unknownReleaseClause(verdict) {
  return typeof verdict === 'string' && verdict.startsWith('degraded:')
    ? 'new evidence could not be verified (degraded release)'
    : 'no new evidence or authority exists';
}
function unknownDegradedNotice(verdict) {
  if (typeof verdict !== 'string' || !verdict.startsWith('degraded:')) return '';
  const notice = UNKNOWN_DEGRADED_NOTICE[verdict.slice('degraded:'.length)] ?? 'the UNKNOWN repeat store could not decide';
  return `[UKit] Degraded release (no completion claim): ${notice}.`;
}
// Returns 'first' (record a block), 'duplicate' (same logical stop — no new turn
// since the block: retain the block, do NOT consume the finite exit) or 'repeat'
// (a genuinely later stop with unchanged evidence — or already-released evidence,
// or a record from another process: release again).
async function unknownOwnershipRepeat(projectRoot, sessionId, reason, taskInstanceId = null, { now = Date.now() } = {}) {
  let fingerprint;
  try {
    fingerprint = await unknownOwnershipCursorFingerprint(projectRoot);
  } catch (error) {
    // A genuinely absent cursor keeps the shared 'no-cursor' bound. Any other read error (EISDIR,
    // EACCES, EIO, ...) means the evidence cannot be read: that is a DEGRADED release, never a
    // label that could be mistaken for an unchanged-evidence repeat.
    if (error?.code !== 'ENOENT') return 'degraded:unreadable';
    fingerprint = { unfingerprintable: false, hash: 'no-cursor', runId: null };
  }
  // A cursor too large to fingerprint cannot be proven unchanged. It is a DEGRADED release (no
  // completion claim, cursor untouched) — never an endless block that no repeat can clear.
  if (fingerprint.unfingerprintable) return 'degraded:fingerprint';
  // Task identity precedence: route-state taskInstanceId (what the ledger and the
  // gates bind) → the cursor's own RunId → 'no-run' (the byte hash still isolates).
  const taskIdentity = taskInstanceId || fingerprint.runId || 'no-run';
  const storeKey = unknownOwnershipStoreKey(sessionId, taskIdentity);
  // Opaque on disk: hashed shard name (no raw session/task id) and hashed
  // signature (no reason text, no cursor bytes).
  const keyHash = crypto.createHash('sha256').update(storeKey).digest('hex');
  const sigHash = crypto.createHash('sha256').update(`${reason}\u0000${fingerprint.hash}`).digest('hex');
  const signature = sigHash;
  const memKey = `${projectRoot}\u0000${storeKey}`;
  const turnKey = unknownOwnershipTurnKey(projectRoot, sessionId);
  // Every decision (memory AND marker) runs inside the per-root queue, so a concurrent
  // same-process duplicate waits for the first call's memory record.
  return withUnknownOwnershipStore(projectRoot, async () => {
    // A release this process already proved but could not persist: retry it first. Whether or
    // not it lands, the proven release is authoritative for this evidence.
    const pendingKey = `${projectRoot}\u0000${keyHash}\u0000${sigHash}`;
    if (unknownOwnershipPendingRelease.has(pendingKey)) {
      await persistUnknownOwnershipRelease(projectRoot, keyHash, sigHash, unknownOwnershipPendingRelease.get(pendingKey));
      return 'repeat';
    }
    const mem = unknownOwnershipReported.get(memKey);
    if (mem && mem.s === sigHash) {
      // Same process → the turn counter is authoritative evidence. A duplicate callback
      // never mutates the record: the initial block is retained, the exit NOT consumed.
      if (mem.r === 1) return 'repeat'; // sticky: this evidence was already released
      const turns = unknownOwnershipTurnCounts.get(turnKey);
      // A MISSING counter is unknown evidence (bounded state evicted it), never proof of a
      // new turn: retain the block and do not consume the exit. A real turn re-inserts the
      // counter with a process-wide sequence value that differs from mem.k, so it releases.
      if (turns !== undefined && turns !== mem.k) {
        rememberUnknownOwnership(memKey, { s: signature, t: mem.t, r: 1, k: turns }); // sticky release
        await persistUnknownOwnershipRelease(projectRoot, keyHash, sigHash, turns); // survive memory eviction
        return 'repeat'; // a turn ran since the block: genuinely later stop
      }
      // P0 stale-cached-block fix: while this r:0 record was cached, ANOTHER bridge
      // instance may have durably released this exact evidence (a .release marker is
      // create-once-sticky, so its presence proves a prior release decision). The
      // durable release outranks this process's cached block — without this check the
      // cached block would override it forever, because no turn can advance this
      // process's counter while the host idles. Adopt the durable release as sticky.
      try {
        if (await releaseMarkerExists(projectRoot, keyHash, sigHash)) {
          rememberUnknownOwnership(memKey, { s: signature, t: mem.t, r: 1, k: mem.k });
          return 'repeat';
        }
      } catch {
        return 'degraded:storage';
      }
      return 'duplicate'; // no new turn: same logical stop → retain the block
    }
    // No process-local record: consult the durable markers (possibly written by another
    // process). Turn evidence does not survive processes, so a foreign record releases once.
    // Storage failure or capacity saturation is FAIL-OPEN: release without durable state, so
    // a broken or full store can never hold a stop open. Release claims no completion.
    let k = unknownOwnershipTurnCounts.get(turnKey) ?? 0;
    try {
      const outcome = await decideUnknownOwnershipMarkers(projectRoot, keyHash, sigHash, turnKey);
      // Degraded verdicts are never memorized: they release explicitly and pin nothing.
      if (outcome.decided === 'degraded') return `degraded:${outcome.reason}`;
      if (outcome.k !== undefined) k = outcome.k;
      if (outcome.release) await persistUnknownOwnershipRelease(projectRoot, keyHash, sigHash, k);
      const verdict = outcome.decided;
      rememberUnknownOwnership(memKey, { s: signature, t: now, r: verdict === 'repeat' ? 1 : 0, k });
      return verdict;
    } catch {
      return 'degraded:storage';
    }
  });
}

// Test-only observability for the bounded in-process state (sizes, never contents).
export function unknownOwnershipStateSizesForTest() {
  return { turns: unknownOwnershipTurnCounts.size, marks: coordinatedBlockTurnMark.size, reported: unknownOwnershipReported.size };
}
export function unknownOwnershipMarkForTest(projectRoot, sessionId) {
  return coordinatedBlockTurnMark.get(unknownOwnershipTurnKey(projectRoot, sessionId)) ?? null;
}

const HANDOFF_PROVENANCE_PREFIX = '[ukit-stop-coordinator] handoff-cursor also requested a block: ';

let stopCoordinatorModulePromise = null;

// Lazy + env-scrubbed: stop-coordinator.mjs arms a process.exit self-deadline at
// module top level whenever UKIT_HOOK_DEADLINE_MS is set. That env var is only
// ever set for spawned hook children, but the bridge is a long-lived in-proc
// module — a leaked value would kill the whole omp host. Same scrub the
// chain-runner applies around in-proc .mjs steps (hook-chain-runner.mjs:180).
function loadStopCoordinatorModule() {
  if (!stopCoordinatorModulePromise) {
    const scrubbed = 'UKIT_HOOK_DEADLINE_MS' in process.env
      ? process.env.UKIT_HOOK_DEADLINE_MS : undefined;
    delete process.env.UKIT_HOOK_DEADLINE_MS;
    stopCoordinatorModulePromise = import('../../../.claude/ukit/runtime/stop-coordinator.mjs')
      .finally(() => {
        if (scrubbed !== undefined) process.env.UKIT_HOOK_DEADLINE_MS = scrubbed;
      });
  }
  return stopCoordinatorModulePromise;
}
// TASK-002 (cycle 45): the session-episode chain is advisory end-to-end — a
// failing script (or a transport failure) warns and never changes the stop
// decision. Called ONLY on released stops: a blocked stop means the turn
// continues, and `ukit memory episode` dedupes on meta.ledgerKey, so firing
// early would freeze a partial episode and suppress the real one.
async function runSessionEpisodeChain(pi, payload, projectRoot) {
  try {
    await runScriptChain(pi, HOOK_EVENT_MAP.session_stop, payload, { projectRoot });
  } catch (error) {
    pi.logger?.warn?.(`[UKit] session-episode chain failed (advisory): ${error?.message || error}`);
  }
}


export async function runSessionStop(
  pi,
  event,
  {
    projectRoot,
    context: extensionContext = {},
    state: suppliedState,
    ledger: suppliedLedger,
    now = Date.now(),
    dedupeWindowMs,
    lockBudgetMs = STOP_GATE_LOCK_BUDGET_MS,
  },
) {
  // TASK-007 (OMP-2d): the stop path keys its session identity ONLY from the
  // event itself — never the context's sessionManager fallback. omp emits
  // session_id on every top-level session_stop (verified against the bundled
  // binary: emitSessionStop carries session_id/session_file/stop_hook_active),
  // so an event without one is a nested/foreign stop; attributing it to the
  // parent session would burn the parent's continuation budget and dedupe slot.
  const metadata = {
    sessionId: event?.sessionId ?? event?.session_id,
    cwd: extensionContext?.cwd ?? event?.cwd,
    transcriptPath: event?.transcriptPath ?? event?.transcript_path ?? event?.session_file,
    subagentSession: isSubagentSession(extensionContext) ? true : undefined,
  };
  const payload = buildHookPayload('Stop', metadata);

  // Duplicate callbacks suppress evaluator mutations, not unresolved decisions.
  // Successful releases always re-evaluate; episode side effects dedupe separately.
  let coordinator = null;
  try {
    coordinator = await loadStopCoordinatorModule();
  } catch (error) {
    // Advisory lane: a missing/unloadable coordinator module must never wedge a
    // session — the completion gate below still owns the stop.
    pi.logger?.warn?.(`[UKit] stop-coordinator module unavailable (dedupe + handoff lanes skipped): ${error?.message || error}`);
  }
  const state = suppliedState ?? await readRouteState(projectRoot, payload);
  // A STOP given in another session of this task stands in the mission journal only; the tool gate already honours it,
  // so demanding work here would force a continuation that may not run a single tool (Claude Code releases it too).
  let journalStop = false;
  try {
    journalStop = Boolean(payload.session_id
      && (await import('../../../.claude/ukit/runtime/mission/plan.mjs')).missionOwnerStopFor(projectRoot, [String(payload.session_id)]));
  } catch { /* an unreadable mission store never creates a STOP */ }
  if (journalStop || ownerStopActive(state, payload)) {
    // The STOP marker is read from the route state (execution-ledger), not from the
    // coordinator — an unloadable coordinator module must not turn an explicit owner
    // STOP into an endless gate. `releaseForOwnerStop` (cursor → PAUSED) is a
    // best-effort side effect: without the coordinator the stop is still released,
    // the cursor stays untouched and nothing completed or resumed.
    if (coordinator) {
      const released = await coordinator.releaseForOwnerStop({ projectRoot, payload });
      pi.logger?.warn?.(`[UKit] ${released?.systemMessage ?? 'stop allowed: the owner requested STOP; nothing completed or resumed.'}`);
    } else {
      pi.logger?.warn?.('[UKit] stop allowed: the owner requested STOP (stop-coordinator module unavailable; the run cursor could not be marked PAUSED). Nothing completed or resumed; no continuation or further automatic turn is scheduled.');
    }
    // A released owner STOP is not replayable authority: clear the turn mark (same rule as finish).
    coordinatedBlockTurnMark.delete(unknownOwnershipTurnKey(projectRoot, payload.session_id));
    return undefined;
  }
  const ledger = suppliedLedger ?? await readExecutionLedger(projectRoot, payload) ?? {};
  const authority = () => ({ state, ledger: suppliedLedger ?? null });
  const claimToken = crypto.randomUUID();
  const initialInput = coordinator
    ? await coordinator.stopCoordinationInput({ projectRoot, payload, authority: authority() }) : null;
  const key = initialInput ? `omp:${initialInput.key}` : null;
  // Turn evidence overrides the coordinator's wall-clock dedupe: once a turn has run
  // since this session's last coordinated block, the cached block is a stale replay of
  // an EARLIER logical stop and must not swallow the new one (window forced to zero).
  const turnKeyForDedupe = unknownOwnershipTurnKey(projectRoot, payload.session_id);
  const turnsSinceBlock = (unknownOwnershipTurnCounts.get(turnKeyForDedupe) || 0) - (coordinatedBlockTurnMark.get(turnKeyForDedupe) ?? 0);
  const effectiveDedupeMs = coordinatedBlockTurnMark.has(turnKeyForDedupe) && turnsSinceBlock > 0
    ? 0 : (dedupeWindowMs ?? coordinator?.DEDUPE_WINDOW_MS);
  if (coordinator && await coordinator.alreadyCoordinatedThisStop({
    projectRoot, sessionKey: key, now,
    dedupeWindowMs: effectiveDedupeMs,
    lockBudgetMs, replayOnlyBlocked: true, claimToken,
  })) {
    try {
      const saved = JSON.parse(await fs.promises.readFile(path.join(projectRoot, '.ukit/storage/cache/stop-coordinator/state.json'), 'utf8'));
      const decision = saved.stopClaims?.[key]?.decision;
      if (decision?.decision === 'block') return decision.output;
    } catch { /* pending/unknown does not authorize release */ }
    return { continue: true, additionalContext: 'UKit completion gate: Stop evaluation ownership is pending or unavailable (duplicate, claim capacity, or lock contention). No evaluator was admitted and no completion has been verified; a subsequent Stop can recheck ownership.' };
  }
  const finish = async (output) => {
    if (output && (output.continue === true || output.decision === 'block')) {
      rememberOwnContinuation(payload.session_id, output.additionalContext ?? output.reason);
    }
    // Mark the turn count at every coordinated continuation (block AND continue:true —
    // the coordinator stores both as a replayable 'block' decision) so a later turn can be
    // told apart from a duplicate callback of this same stop (see effectiveDedupeMs above).
    // A release clears the mark: a released stop is not a replayable authority.
    const markKey = unknownOwnershipTurnKey(projectRoot, payload.session_id);
    if (output && (output.continue === true || output.decision === 'block')) {
      boundedSet(coordinatedBlockTurnMark, markKey, unknownOwnershipTurnCounts.get(markKey) || 0);
    } else {
      coordinatedBlockTurnMark.delete(markKey);
    }
    if (coordinator) {
      const evaluatedInput = await coordinator.stopCoordinationInput({ projectRoot, payload, authority: authority() });
      await coordinator.publishStopDecision({
        projectRoot, key,
        evaluatedKey: initialInput.currency === evaluatedInput.currency ? `omp:${evaluatedInput.key}` : key,
        claimToken, now, lockBudgetMs,
        decision: output ? { decision: 'block', output } : { decision: null },
      });
    }
    return output;
  };
  const recordEpisode = async () => {
    const sessionKey = payload.session_id || payload.transcript_path || 'no-session';
    const duplicate = coordinator && await coordinator.alreadyCoordinatedThisStop({
      projectRoot, sessionKey: `omp-episode:${sessionKey}`, now,
      dedupeWindowMs: dedupeWindowMs ?? coordinator.DEDUPE_WINDOW_MS, lockBudgetMs,
    });
    if (!duplicate) await runSessionEpisodeChain(pi, payload, projectRoot);
  };

  // TASK-007 (OMP-2c): the handoff-cursor lane. While docs/AI_HANDOFF/RUN.md
  // reports a phase outside {done, blocked} the run owns this stop — the
  // cursor's Next: line is the continuation instruction. Advisory on failure,
  // bounded by the stopGateMaxStalledBlocks breaker (always advances post-S3).
  let handoff = null;
  let cursorActive = false;
  try {
    const cursor = await fs.promises.readFile(path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
    const phase = /^Phase:\s*(\S+)/im.exec(cursor)?.[1];
    cursorActive = !phase || !/^(done|blocked)\b/i.test(phase);
  } catch (error) {
    cursorActive = error.code !== 'ENOENT';
  }
  if (coordinator) {
    try {
      const { resolveCursorApplicability } = await import('../../../.claude/ukit/runtime/handoff-provenance.mjs');
      let ownership = await resolveCursorApplicability({ projectRoot, sessionId: payload.session_id });
      // A session that never published a route AND whose whole transcript (and its
      // delegation parents) shows no handoff intent cannot be the claimant: omp has
      // no turn id linking before_agent_start to session_stop, so absence of a route
      // alone cannot tell an ordinary session from an interrupted claimant. The
      // transcript is an INTENT signal only — it can release a non-claimant, never
      // grant ownership. Any intent, unknown scan or unreadable parent stays UNKNOWN.
      if (cursorActive && ownership.status === 'UNKNOWN' && ownership.reason === 'route identity unavailable'
        && typeof payload.transcript_path === 'string' && payload.transcript_path) {
        try {
          const intentMod = await import('../../../.claude/ukit/runtime/handoff-intent.mjs');
          const scan = await intentMod.transcriptHandoffIntentInherited(payload.transcript_path);
          if (scan.known && !scan.intent && !scan.unresolvedParent) {
            ownership = { status: 'NOT_OWNED', reason: 'no route and no handoff intent in session transcript' };
          }
        } catch { /* unreadable intent evidence keeps ownership UNKNOWN */ }
      }
      if (cursorActive && ownership.status === 'UNKNOWN') {
        const unknownVerdict = await unknownOwnershipRepeat(projectRoot, payload.session_id, ownership.reason, state?.taskInstanceId, { now });
        if (isUnknownRelease(unknownVerdict)) {
          sendContext(pi, [
            unknownDegradedNotice(unknownVerdict),
            `[UKit] Handoff ownership is still UNKNOWN (${ownership.reason}) and ${unknownReleaseClause(unknownVerdict)}. `
            + 'Stop released without completion: the handoff cursor, its tasks and ownership were NOT changed, '
            + 'and unfinished work stays unfinished until an owner request or a proven owning session resumes it.',
          ], 'nextTurn', { display: true });
          await recordEpisode();
          return finish(undefined);
        }
        // 'first' records the block; 'duplicate' is the same logical stop again —
        // it retains the initial block instead of consuming the finite exit.
        return finish({ decision: 'block', reason: `UKit handoff ownership UNKNOWN (${ownership.reason}); completion is unproven. Reconcile provenance before stopping.` });
      }
      handoff = await coordinator.evaluateHandoffCursor({
        projectRoot,
        ownership,
        now,
        lockBudgetMs,
        transcriptPath: typeof payload.transcript_path === 'string' ? payload.transcript_path : null,
      });
    } catch (error) {
      pi.logger?.warn?.(`[UKit] handoff-cursor evaluator failed: ${error?.message || error}`);
      if (cursorActive) {
        const failureVerdict = await unknownOwnershipRepeat(projectRoot, payload.session_id, `evaluation failed: ${error?.message || error}`, state?.taskInstanceId, { now });
        if (isUnknownRelease(failureVerdict)) {
          sendContext(pi, ['[UKit] Handoff provenance evaluation still fails; stop released without completion and without touching the handoff cursor (unproven, unfinished work preserved).', unknownDegradedNotice(failureVerdict)], 'nextTurn', { display: true });
          await recordEpisode();
          return finish(undefined);
        }
        return finish({ decision: 'block', reason: 'UKit handoff ownership UNKNOWN: provenance or cursor evaluation failed; completion is unproven.' });
      }
    }
  } else if (cursorActive) {
    // Same finite lifecycle as the two UNKNOWN lanes above: an unloadable
    // coordinator is an infrastructure failure, not proof of an owner — block once,
    // then release an identical repeat WITHOUT completion and without touching the
    // cursor, so a broken module can never wedge a session behind an endless gate.
    const downVerdict = await unknownOwnershipRepeat(projectRoot, payload.session_id, 'stop coordinator unavailable', state?.taskInstanceId, { now });
    if (isUnknownRelease(downVerdict)) {
      sendContext(pi, [
        unknownDegradedNotice(downVerdict),
        `[UKit] Handoff ownership is still UNKNOWN (stop coordinator unavailable) and ${unknownReleaseClause(downVerdict)}. `
        + 'Stop released without completion: the handoff cursor, its tasks and ownership were NOT changed, '
        + 'and unfinished work stays unfinished until an owner request or a proven owning session resumes it. '
        + 'Run `ukit install` to repair the runtime.',
      ], 'nextTurn', { display: true });
      await recordEpisode();
      return finish(undefined);
    }
    // 'first' records the block; 'duplicate' retains it (same logical stop).
    return finish({ decision: 'block', reason: 'UKit handoff ownership UNKNOWN: stop coordinator unavailable; completion is unproven.' });
  }
  const handoffBlock = handoff?.kind === 'block' ? handoff.reason : null;
  // A breaker-release advisory (or any handoff systemMessage) is the omp
  // equivalent of the coordinator's systemMessage channel — surface it once,
  // visibly, whichever way the stop itself resolves.
  if (handoff?.kind === 'advisory' && handoff.systemMessage) {
    sendContext(pi, [handoff.systemMessage], 'nextTurn', { display: true });
  }

  let evaluation;
  try {
    // Command authority (RC-A): same shared phase signal the Claude Stop path uses, so a
    // handoff-create/review session is never pushed toward Edit/Write on omp either.
    const phase = await resolveStopPhase(payload.transcript_path);
    evaluation = evaluateCompletion({ state, ledger, phase, cwd: projectRoot });
  } catch (error) {
    // BUG-C22-05: fail-closed like the shell gate (continue the turn), but only up
    // to the configured consecutive-crash cap — a persistently broken evaluator
    const streak = await bumpCompletionCrashStreak(projectRoot, pi);
    const maxStreak = await readStopGateMaxCrashStreaks(projectRoot);
    if (streak > maxStreak) {
      await resetCompletionCrashStreak(projectRoot);
      sendContext(pi, [
        `[UKit] stop coordinator released this stop after ${maxStreak} consecutive infrastructure failures `
        + '(the completion evaluator crashed every Stop — gate fail-closed cap reached). '
        + 'The completion gate is DOWN, not your work: run `ukit install` to repair, '
        + 'then re-send the task in a new message if the run must continue.',
      ], 'nextTurn', { display: true });
      await recordEpisode();
      return finish(undefined);
    }
    pi.logger?.warn?.(`[UKit] completion evaluator crashed (streak ${streak}/${maxStreak}): ${error?.message || error}`);
    return finish({
      continue: true,
      additionalContext:
        `UKit stop coordinator: infrastructure failure while evaluating this stop (crash streak ${streak}/${maxStreak}) — `
        + 'the stop is blocked fail-closed (details withheld). Run: ukit install, then re-send the task in a new message.'
        + (handoffBlock ? `\n${HANDOFF_PROVENANCE_PREFIX}${handoffBlock}` : ''),
    });
  }
  // A clean evaluation resets the consecutive-crash streak (shared with the shell hook).
  await resetCompletionCrashStreak(projectRoot);
  if (!evaluation.continue) {
    if (evaluation.capped) pi.logger?.warn?.(`[UKit] ${evaluation.reason}`);
    // Finite handback: record the one handback per task state; a later Stop at the same state is silent.
    if (suppliedLedger === undefined && (evaluation.outcome === 'handback' || evaluation.capped === true)
      && evaluation.gateRelease !== 'handback-delivered') {
      try { await markHandback(projectRoot, payload, evaluation, { deadlineMs: lockBudgetMs }); } catch { /* repeats one handback at most */ }
    }
    const missingEvidence = Array.isArray(evaluation.missingEvidence) ? evaluation.missingEvidence : [];
    // The visible-blocker exit (verification loop) carries no missingEvidence but must still
    // reach the user — a silent release is indistinguishable from a stall.
    if (missingEvidence.length > 0 || evaluation.notify) {
      const notice = [
        missingEvidence.length > 0 ? `[UKit] Stopping with unfinished work: ${missingEvidence.join(', ')}.` : '[UKit] Stopping automatic recovery.',
        evaluation.reason,
      ].filter(Boolean).join(' ');
      // VERIFIED (2026-08-29, source read of omp v18.0.10 pi-coding-agent/src) PLAN.md §3 D4:
      // display:true on a non-streaming sendMessage payload triggers
      // extension-ui-controller.ts's applyCustomMessageDisplay() -> rebuildChatFromMessages(),
      // a real immediate TUI re-render (the streaming case renders via the message_end event
      // instead). Not a live repro, so the finalNotice continuation below (the model's own
      // message) stays as a second guaranteed channel.
      sendContext(pi, [notice], 'nextTurn', { display: true });
    }
    // The completion gate released, but an in-flight handoff run still owns the
    // stop (coordinator merge order: handoff-cursor block outranks a released
    // completion). Its own stall streak — not the ledger continuation counter —
    // bounds this lane, so no continuation bookkeeping runs here.
    if (handoffBlock) {
      return finish({ continue: true, additionalContext: handoffBlock });
    }
    // Parity with stop-coordinator.mjs: v5 handback gate. A released stop on a routed mutating contract whose final
    // message hands doable steps back to the owner blocks once (never on a reentrant stop; read-only/no-route release).
    try {
      const { evaluateHandback } = await import('../../../.claude/ukit/runtime/stop-handback.mjs');
      const handback = await evaluateHandback({
        payload: { ...payload, stop_hook_active: event?.stop_hook_active === true || event?.stopHookActive === true,
          ...(typeof event?.last_assistant_message === 'string' ? { last_assistant_message: event.last_assistant_message } : {}) },
        merged: { gateRelease: evaluation.gateRelease, outcome: evaluation.outcome, blockedOutcome: evaluation.outcome === 'blocked' || evaluation.outcome === 'handback' },
        routeState: state,
      });
      if (handback) return finish({ continue: true, additionalContext: handback.reason });
    } catch { /* advisory: never changes the stop */ }
    // Parity with stop-coordinator.mjs: one-shot uiux verify reminder (once per task, fail-open).
    try {
      const { uiuxStopReminder } = await import('../../../.claude/ukit/uiux/stop-reminder.mjs');
      const reminder = await uiuxStopReminder({ projectRoot, payload });
      if (reminder) return finish({ continue: true, additionalContext: reminder });
    } catch { /* advisory: never changes the stop */ }
    await recordEpisode();
    return finish(undefined);
  }

  if (suppliedLedger === undefined) {
    try {
      // TASK-007 (OMP-2a): the 600ms lock budget — a contended ledger lock must
      // never hold the omp host near its hook deadline.
      const marker = { stateFp: evaluation.stateFingerprint, taskKey: evaluation.handbackKey,
        opOnly: evaluation.missingEvidence?.length > 0 && evaluation.missingEvidence.every((item) => item === 'operation-verification') };
      if (evaluation.finalNotice) await markNotified(projectRoot, payload, ledger, { deadlineMs: lockBudgetMs, ...marker });
      else await incrementContinuation(projectRoot, payload, ledger, state?.requestKey || null, evidencePromptKey(state), { deadlineMs: lockBudgetMs, ...marker });
    } catch (error) {
      pi.logger?.warn?.(`[UKit] continuation bookkeeping failed open: ${error?.message || error}`);
    }
  }
  return finish({
    continue: true,
    // Coordinator merge order: the completion gate owns the continuation, and a
    // losing handoff-cursor block travels inside the winning reason.
    additionalContext: handoffBlock
      ? `${evaluation.reason}\n${HANDOFF_PROVENANCE_PREFIX}${handoffBlock}`
      : evaluation.reason,
  });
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
  pi.on('input', async (event, context) => {
    let refused;
    try {
      refused = await runInputGuard(pi, event, { projectRoot, context });
    } catch (error) {
      pi.logger?.warn?.(`[UKit] prompt guard failed open: ${error?.message || error}`);
    }
    if (refused) return refused;
    observeOwnerInput(event, context);
    return undefined;
  });
  pi.on('before_agent_start', (event, context) => runBeforeAgentStart(pi, event, { projectRoot, context }));
  pi.on('session.compacting', (event, context) => runSessionCompacting(pi, event, { projectRoot, context }));
  pi.on('session_start', (event, context) => runSessionStart(pi, event, { projectRoot, context }));
  pi.on('session_shutdown', (event, context) => runSessionShutdown(event, { projectRoot, context }));
  pi.on('session_switch', (event, context) => runSessionSwitch(pi, event, { projectRoot, context }));
  pi.on('session_branch', (event, context) => runSessionBranch(event, { projectRoot, context }));
  pi.on('session_tree', (event, context) => runSessionBranch(event, { projectRoot, context }));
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
