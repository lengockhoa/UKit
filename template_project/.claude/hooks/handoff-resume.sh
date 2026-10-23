#!/bin/bash
# SessionStart hook: resume an interrupted handoff-fullstack run.
#
# Why this exists:
#   A one-shot pipeline is only one-shot if an interruption is recoverable without the human
#   retyping anything. Compaction, a crash, or closing the terminal all end the session while
#   the cycle is still mid-flight. docs/AI_HANDOFF/RUN.md is the cursor the command writes
#   after every step; this hook reads it back at session start and injects the continuation
#   instruction, so the very next turn picks up where the run stopped.
#
#   Pairs with context-window-guard.sh, which stops telling the agent to halt for /compact
#   while a run is active. Between them: never stop mid-cycle, and if the session ends anyway,
#   resume automatically.
#
# Fires on every SessionStart source (startup / resume / clear / compact). `compact` is the
# important one — that is the path the command's own Final Report tells the user to take
# between cycles, and the path an over-full session takes mid-cycle.
#
# ADVISORY ONLY — always exit 0. A resume hint must never be able to block a session from
# starting.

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
    ukit_emit_input_degraded advisory "handoff-resume"
  fi
  # BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
  ukit_input_degraded && ukit_emit_input_degraded advisory "handoff-resume"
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
    printf '%s\n' '{"systemMessage":"UKit handoff-resume: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE' || true
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// Wall-clock watchdog. This hook is ADVISORY ONLY, so any hang — a wedged runtime
// import, a lock wait that never resolves, a stalled filesystem read — must end in a
// clean exit 0 instead of stalling session start mid-run with no visible reason.
// Every read below is async on purpose: sync I/O would block the loop and this timer
// could never fire. Keep it that way.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => {
  // BUG-C23-04: deadline expiry abandons the configured resume hint — a
  // degrade, and SPEC §8(ii) requires it be announced on stdout before the
  // fail-open exit. fs.writeSync(1) because a same-tick exit can drop a
  // buffered async write on a pipe.
  try {
    fs.writeSync(1, JSON.stringify({
      systemMessage: 'UKit handoff-resume exceeded its ' + HOOK_DEADLINE_MS + 'ms deadline — '
        + 'the resume check was skipped this session start (likely stalled filesystem). '
        + 'If a handoff run was in flight, resume it via /ukit:handoff-fullstack.',
    }) + '\n');
  } catch {}
  process.exit(0);
}, HOOK_DEADLINE_MS).unref();

const projectRoot = process.env.PROJECT_ROOT;
let runPath = path.join(projectRoot, 'docs', 'AI_HANDOFF', 'RUN.md');
const runtimePath = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs');
const intentPath = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'handoff-intent.mjs');

// The session's CURRENT handoff intent, from structured transcript evidence (the
// shared handoff-intent module the Stop gate uses). `intent === 'create'` means the
// latest thing the user asked this session to do is plan — so a live RUN.md from an
// earlier fullstack run must NOT be forced back into implementation here. Unknown
// (`known` false: no transcript path, unreadable, shared module missing) keeps the
// existing fail-toward-resume behaviour, exactly as the Stop gate keeps its block.
async function readHandoffIntent(transcriptPath) {
  try {
    const mod = await import(pathToFileURL(intentPath).href);
    if (typeof mod.transcriptHandoffIntent !== 'function') return { intent: null, known: false };
    return await mod.transcriptHandoffIntent(transcriptPath);
  } catch {
    return { intent: null, known: false };
  }
}

async function emitOrdinaryResume(payload, source) {
  // A session actively driving (or handed) a fullstack run is owned by that run —
  // the Stop gate holds the stop, not the ordinary routed-task resume lane.
  const { intent } = await readHandoffIntent(
    typeof payload.transcript_path === 'string' ? payload.transcript_path : null,
  );
  if (intent === 'fullstack') return false;
  let runtimeExists = false;
  try { await fs.promises.access(runtimePath); runtimeExists = true; } catch {}
  if (!runtimeExists) return false;
  try {
    const runtime = await import(pathToFileURL(runtimePath).href);
    const intent = await runtime.readResumeIntent(projectRoot, payload, { consume: true });
    if (!intent) return false;
    const out = [
      'UKIT ROUTED TASK RESUME — an unfinished ordinary routed task was preserved before context compaction.',
      '',
      'This is a CONTINUATION, not a new request. Do not re-plan or ask whether to continue.',
      'Resume the current routed task from its existing route state and execution ledger.',
      'Use one bounded source/context slice if needed, then execute the next missing edit or verification milestone.',
    ];
    if (source === 'compact') {
      out.push('');
      out.push('The session was just compacted, so the window is clean — resume immediately rather than reporting status and waiting.');
    }
    process.stdout.write(`${out.join('\n')}\n`);
    return true;
  } catch {
    return false;
  }
}

(async () => {
  // Async on purpose — a sync read on a stalled mount would block the watchdog timer.
  let rawInput = '';
  try { rawInput = await fs.promises.readFile(process.env.INPUT_FILE || '', 'utf8'); } catch {}
  const payload = (() => {
    try {
      const parsed = JSON.parse(rawInput);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();
  const source = typeof payload.source === 'string' ? payload.source : 'startup';

  // Worktree scoping: the host pins CLAUDE_PROJECT_DIR to the primary checkout, so a
  // session in an independent linked worktree must not be handed the primary's
  // cursor. Only a git-verified worktree of this repo re-scopes the cursor; any
  // failure keeps the primary path.
  try {
    const mod = await import(pathToFileURL(intentPath).href);
    if (typeof mod.resolveHandoffRunRoot === 'function') {
      runPath = path.join(mod.resolveHandoffRunRoot(projectRoot, payload.cwd), 'docs', 'AI_HANDOFF', 'RUN.md');
    }
  } catch {}

  let text;
  try {
    text = await fs.promises.readFile(runPath, 'utf8');
  } catch {
    // No handoff cursor: an ordinary routed-task intent may still be resumable.
    await emitOrdinaryResume(payload, source);
    process.exit(0);
  }

  const field = (name) => (text.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1] || '').trim();

  const phase = field('Phase');
  // `done` and `blocked` are both terminal (blocked = closed with instructions, the
  // same posture stop-coordinator.mjs uses). Anything else means a step was in flight.
  if (!phase || /^(done|blocked)\b/i.test(phase)) {
    await emitOrdinaryResume(payload, source);
    process.exit(0);
  }

  // Structured PAUSED (C100 P1): never inject a resume for a paused run, on any source.
  try {
    const mod = await import(pathToFileURL(intentPath).href);
    if (typeof mod.runCursorPaused === 'function' && mod.runCursorPaused(text) === true) {
      process.stdout.write([
        'UKit note: docs/AI_HANDOFF/RUN.md has a handoff-fullstack run that is PAUSED '
          + `(Phase: ${phase}; Cursor: ${field('Cursor') || 'not recorded'}).`,
        'Not resumed or spawned; only an explicit user instruction lifts the pause. RUN.md untouched.',
      ].join('\n') + '\n');
      process.exit(0);
    }
  } catch {}

  const goal = field('Goal');
  const base = field('Base');
  const cursor = field('Cursor');
  const next = field('Next');
  // Compact-resume carry (bounded): the goal/acceptance, current task and retry
  // fingerprint+count survive compaction without re-reading the full prompt or the
  // whole command file. Absent fields are simply omitted.
  const acceptance = field('Acceptance');
  const currentTask = field('CurrentTask');
  const retryFingerprint = field('RetryFingerprint');
  const retryCount = field('RetryCount');
  // Optional durable scope carry (additive). Printed verbatim so compact never re-derives the
  // authorized scope; the hook only echoes them — it never widens authority from them.
  const scopePlans = field('ScopePlans');
  const scopeQueue = field('ScopeQueue');
  const authorization = field('Authorization');

  // The session's CURRENT handoff intent — structured transcript evidence, the
  // same shared module the Stop gate uses. A session whose latest request is
  // planning (`/ukit:handoff-create`) must never be pushed into implementing a
  // stale RUN.md, compact or not. `intent` is null when the read was unknown (no
  // transcript path, unreadable, module absent), which the planning-cursor branch
  // below treats the same as create — a NONTERMINAL `Command: handoff-create`
  // cursor is the planner's file, so an unknown read resolves toward planning.
  const { intent } = await readHandoffIntent(
    typeof payload.transcript_path === 'string' ? payload.transcript_path : null,
  );
  // A NONTERMINAL planning cursor is the one RUN.md the resume lane treats as
  // planning rather than implementation (TASK-C97-006, FR-M2-003): its `Command`
  // says a planner owns the file, so any latest intent that is NOT positively
  // implementation (create, known-null, unknown) gets the planning note. Every
  // other command — actual fullstack/implement/review — keeps the unchanged
  // contract, and an unknown intent there still resolves toward the conservative
  // resume, so a lost read never strands a real run.
  const planningCursor = field('Command').trim().toLowerCase() === 'handoff-create';

  // A brand-new session (startup / clear) did not start this run and may be about
  // something else entirely (e.g. planning). Tell it the run exists, but do NOT
  // order a resume and do NOT use the resume marker the Stop gate treats as proof
  // that the session owns the run. Resume stays automatic for compact / resume.
  if (source === 'startup' || source === 'clear') {
    process.stdout.write([
      'UKit note: docs/AI_HANDOFF/RUN.md has an unfinished handoff-fullstack run '
        + `(Phase: ${phase}; Next: ${next || 'not recorded'}).`,
      'It belongs to an earlier session. Ignore it unless the user asks to continue it; their current request comes first.',
      'To pick it up the user can run /ukit:handoff-fullstack; to discard it, /ukit:handoff-clear.',
    ].join('\n') + '\n');
    process.exit(0);
  }

  // Planning outranks a live cursor: the user asked this session to plan (or the
  // cursor itself is the planner's `handoff-create` RUN.md with no positive
  // implementation intent), so report the paused run and let the planning
  // continue. This is the one place an automatic resume must yield —
  // /ukit:handoff-create is planning-only by contract, and /ukit:handoff-fullstack
  // remains the explicit way to resume.
  if (intent === 'create' || (planningCursor && intent !== 'fullstack')) {
    // The reason is stated honestly either way — the session's own request is
    // planning (create), or the cursor itself is the planner's `handoff-create`
    // RUN.md with no positive implementation intent. Neither fabricates ownership.
    const why = intent === 'create'
      ? [
        "but this session's current request",
        'is planning (/ukit:handoff-create). Stop gate and resume will not force the run here —',
        'finish the planning first. To resume implementation explicitly, run /ukit:handoff-fullstack;',
        'to discard the run, /ukit:handoff-clear.',
      ]
      : [
        `and its cursor is planning-only (Command: ${field('Command')}). Neither the Stop gate nor this`,
        'resume will force implementation here. To resume implementation explicitly, run',
        '/ukit:handoff-fullstack; to discard the run, /ukit:handoff-clear.',
      ];
    process.stdout.write([
      'UKit note: docs/AI_HANDOFF/RUN.md has an unfinished handoff-fullstack run '
        + `(Phase: ${phase}; Next: ${next || 'not recorded'}),`,
      ...why,
    ].join('\n') + '\n');
    process.exit(0);
  }

  const out = [
    'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.',
    `  Goal:   ${goal || '(not recorded)'}`,
    `  Base:   ${base || '(not recorded)'}`,
    `  Phase:  ${phase}`,
    `  Cursor: ${cursor || '(not recorded)'}`,
    `  Next:   ${next || '(not recorded)'}`,
    ...(acceptance ? [`  Acceptance: ${acceptance}`] : []),
    ...(currentTask ? [`  CurrentTask: ${currentTask}`] : []),
    ...(retryFingerprint ? [`  RetryFingerprint: ${retryFingerprint} (RetryCount: ${retryCount || '0'})`] : []),
    ...(scopePlans ? [`  ScopePlans: ${scopePlans}`] : []),
    ...(scopeQueue ? [`  ScopeQueue: ${scopeQueue}`] : []),
    ...(authorization ? [`  Authorization: ${authorization}`] : []),
    '',
    'This is a CONTINUATION, not a new cycle. Do not re-plan, do not overwrite PLAN.md or the',
    'task files, and do not ask the user whether to continue — they already asked for a',
    'one-shot run and the pipeline was interrupted, not cancelled.',
    '',
    'Read docs/AI_HANDOFF/RUN.md and docs/AI_HANDOFF/INDEX.md, then execute the `Next:` step',
    'above with a bounded read of only the section for the active phase in',
    '.claude/commands/ukit/handoff-fullstack.md — never a full re-read of the file. Route',
    'tasks by status: `done` is skipped; `pending_review` goes to the R-phase review (it is',
    'reviewed there, not re-implemented); `ready`, `in_progress`, `changes_requested` and',
    '`blocked` are picked up for implementation/fix. Keep writing the cursor after every step.',
    'If a retry loop was live (RetryFingerprint + RetryCount above), continue it: same',
    'fingerprint at/over two attempts requires a changed strategy, never the same edit again.',
  ];

  if (source === 'compact') {
    out.push('');
    out.push('The session was just compacted, so the window is clean — this is the ideal moment');
    out.push('to continue. Resume immediately rather than reporting status and waiting.');
  }

  process.stdout.write(`${out.join('\n')}\n`);
  process.exit(0);
})().catch((err) => {
  // Advisory hook: an unexpected error must never surface as a silent masked
  // exit — announce the degrade (SPEC §8(ii)) and exit 0 like every other path.
  try {
    process.stdout.write(`${JSON.stringify({
      systemMessage: `UKit handoff-resume crashed (${String(err?.message ?? err).slice(0, 200)}) — the resume check was skipped this session start.`,
    })}\n`);
  } catch {}
  process.exit(0);
});
NODE

exit 0
