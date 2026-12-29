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
let resumeWritten = false;
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => {
  if (resumeWritten) process.exit(0);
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

// The evidence list stands on its own line above, so the next step does not say it twice more.
function withoutListedEvidence(step) {
  return String(step)
    .replace(/^Produce the missing evidence \([^)]*\) for the goal above(?: — |$)/, 'Produce the unmet evidence. ')
    .replace(/UKit completion gate: missing [\w, -]+\.\s*/, '')
    .trim();
}

// A long field is cut; RUN.md, which the resume tells to read first, holds it whole.
// Lists (ScopePlans, ScopeQueue, TaskScope lines) and Next/Authorization get less room: a run with
// 150 tasks must not push the session-start entry past the host's 10,000-character limit.
const FIELD_CHARS = 1200;
const LIST_CHARS = 400;
const bounded = (value, max = FIELD_CHARS) => (value.length > max
  ? `${value.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')}… (whole in docs/AI_HANDOFF/RUN.md)` : value);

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
    const intent = await runtime.readResumeIntent(projectRoot, payload, { compact: source === 'compact' });
    if (!intent) return false;
    const out = [
      'UKIT ROUTED TASK RESUME — an unfinished ordinary routed task was preserved before context compaction.',
      'This is a CONTINUATION, not a new request: do not re-plan or ask whether to continue. After at most one bounded read, do the next missing edit or verification.',
    ];
    if (source === 'compact') {
      out.push('=== POST-COMPACTION RESUME ===');
      // Snapshot fields come from the PreCompact checkpoint; absent on legacy intents.
      if (intent.goal) out.push(`Goal: ${intent.goal.replace(/\s+/g, ' ').slice(0, 1200)}`);
      if (intent.contract) out.push(`Contract: ${intent.contract}`);
      if (intent.observedEvidence?.length) out.push(`Evidence observed: ${intent.observedEvidence.join(', ')}`);
      if (intent.unmetEvidence?.length) out.push(`Unmet evidence: ${intent.unmetEvidence.join(', ')}`);
      if (intent.nextStep) out.push(`Next step: ${withoutListedEvidence(intent.nextStep)}`);
      if (intent.git?.head) out.push(`Git at compaction: HEAD ${String(intent.git.head).slice(0, 12)}, ${intent.git.dirtyFiles || 0} dirty file(s) — re-check git status before mutating.`);
      out.push('Compaction is not completion: continue now. Do not report status and wait, or ask the user to /compact or to start a new session.');
      out.push('=== END ===');
    }
    // Written first, consumed after: a hook killed in between repeats the resume, it never loses it.
    await new Promise((resolve, reject) => { process.stdout.write(`${out.join('\n')}\n`, (err) => (err ? reject(err) : resolve())); });
    resumeWritten = true;
    await runtime.readResumeIntent(projectRoot, payload, { consume: true, compact: source === 'compact' });
    return true;
  } catch {
    return resumeWritten;
  }
}

// ── Bounded TaskScope carry ─────────────────────────────────────────────────
// RUN.md may carry a frozen TaskScope map with THOUSANDS of preserved mapping lines
// (every cycle's lines stay on disk verbatim across cycle transitions). The resume
// injection stays bounded: a small map prints verbatim (unchanged legacy carry); a
// large one shows the CurrentTask's current-cycle mapping plus its repair ancestor
// chain and the current cycle's mappings, then points at RUN.md on disk for the
// remainder. RUN.md itself is never rewritten or truncated — it stays the full-map
// authority.
const TASK_SCOPE_FULL_BUDGET = 12;
const TASK_SCOPE_MAX_SHOWN = 24;

// Cycle identity — the same shape stop-coordinator.mjs parseRunCursor reads.
function normalizeScopeCycle(value) {
  const m = String(value ?? '').trim().match(/^(?:cycle-)?(\d+)(?:\s+#.*)?$/i);
  return m ? `cycle-${m[1].padStart(2, '0')}` : null;
}

// `cycle-1/TASK-007` → `cycle-01/task-007`; a bare id stays unqualified.
function normalizeScopeKey(raw) {
  const key = String(raw ?? '').trim().toLowerCase();
  const m = key.match(/^(?:cycle-)?(\d+)\/(.+)$/);
  return m ? `cycle-${m[1].padStart(2, '0')}/${m[2]}` : key;
}

function parseTaskScopeLine(line) {
  const m = line.match(/^TaskScope:\s*(\S+)\s*=\s*(queue|plan|repair):(\S.*)$/i);
  if (!m) return null;
  return { line, key: normalizeScopeKey(m[1]), kind: m[2].toLowerCase(), value: normalizeScopeKey(m[3]) };
}

const TASK_SCOPE_MAX_CHARS = 1200;

// The chosen lines, cut to TASK_SCOPE_MAX_CHARS in total; what is left out is counted and pointed at.
function boundedTaskScopeLines(all, runCycle, currentTask) {
  const chosen = chosenTaskScopeLines(all, runCycle, currentTask);
  const kept = [];
  let used = 0;
  for (const line of chosen) {
    if (used + Math.min(line.length, 400) > TASK_SCOPE_MAX_CHARS) break;
    kept.push(line);
    used += Math.min(line.length, 400);
  }
  const withheld = all.length - kept.length;
  if (withheld > 0) {
    kept.push(
      `… ${withheld} more TaskScope mapping line(s) withheld — the full frozen map is on disk in `
      + 'docs/AI_HANDOFF/RUN.md (never truncated); this resume shows the current cycle and the CurrentTask repair chain.',
    );
  }
  return kept;
}

function chosenTaskScopeLines(all, runCycle, currentTask) {
  if (all.length <= TASK_SCOPE_FULL_BUDGET) return all;
  const parsed = all.map(parseTaskScopeLine).filter(Boolean);
  const byKey = new Map(parsed.map((p) => [p.key, p]));
  const chosen = [];
  const seen = new Set();
  const take = (p) => { if (p && !seen.has(p.line)) { seen.add(p.line); chosen.push(p.line); } };
  // The CurrentTask's mapping — the current cycle's qualified key wins over a stale
  // unqualified line — then its repair ancestor chain. An unqualified parent resolves
  // in the CURRENT HOP's cycle: an explicit `cycle-NN/...` parent re-anchors the
  // context for everything below it, so the run cycle never mislabels an inherited one.
  const chainBases = new Set();
  if (currentTask) {
    const taskKey = normalizeScopeKey(currentTask);
    let hopCycle = runCycle;
    let node = (runCycle && byKey.get(`${runCycle}/${taskKey}`)) || byKey.get(taskKey) || null;
    for (let depth = 0; node && depth < 8; depth += 1) {
      take(node);
      const base = node.key.includes('/') ? node.key.slice(node.key.indexOf('/') + 1) : node.key;
      chainBases.add(base);
      if (node.kind !== 'repair') break;
      const parentKey = node.value;
      if (parentKey.includes('/')) {
        hopCycle = parentKey.slice(0, parentKey.indexOf('/'));
        node = byKey.get(parentKey) || null;
      } else {
        node = (hopCycle && byKey.get(`${hopCycle}/${parentKey}`)) || byKey.get(parentKey) || null;
      }
    }
  }
  // The current cycle's own mappings, in file order — except ids the chain already
  // resolved under another cycle (showing both would misstate which line governs).
  if (runCycle) {
    for (const p of parsed) {
      if (!p.key.startsWith(`${runCycle}/`)) continue;
      if (chainBases.has(p.key.slice(p.key.indexOf('/') + 1))) continue;
      take(p);
    }
  }
  return chosen.slice(0, TASK_SCOPE_MAX_SHOWN);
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

  // [ \\t]* not \\s*: an empty field must not read the next line as its value.
  const field = (name) => (text.match(new RegExp(`^${name}:[ \\t]*(.+)$`, 'm'))?.[1] || '').trim();

  const phase = field('Phase');
  // `done` and `blocked` are both terminal (blocked = closed with instructions). Anything else means a step was in flight.
  const terminalPhase = /^(done|blocked)\b/i.exec(phase)?.[1]?.toLowerCase() || '';
  if (!phase || terminalPhase === 'done') {
    await emitOrdinaryResume(payload, source);
    process.exit(0);
  }

  try {
    const ledger = await import(pathToFileURL(runtimePath).href);
    const routeState = await ledger.readRouteState(projectRoot, payload);
    if (ledger.ownerStopActive(routeState, payload)) {
      process.stdout.write('UKit note: an owner STOP is standing for this session; handoff run not resumed. Cursor untouched. Only a new owner request resumes work.\n');
      process.exit(0);
    }
  } catch {}

  // Transcript intent cannot establish ownership of a cursor. Resolve the current
  // session's durable binding before either injecting a resume or lifting a pause.
  let ownership;
  try {
    const provenance = await import(pathToFileURL(path.join(projectRoot, '.claude', 'ukit', 'runtime', 'handoff-provenance.mjs')).href);
    ownership = await provenance.resolveCursorApplicability({
      projectRoot, runRoot: path.dirname(path.dirname(path.dirname(runPath))),
      sessionId: payload.session_id || payload.sessionId,
    });
  } catch {
    ownership = { status: 'UNKNOWN', reason: 'handoff provenance runtime unavailable' };
  }
  if (terminalPhase === 'blocked' && ownership.status === 'OWNED' && !ownership.claim) {
    await emitOrdinaryResume(payload, source);
    process.exit(0);
  }
  if (ownership.status !== 'OWNED') {
    if (ownership.status === 'UNKNOWN') {
      process.stdout.write(`UKit handoff ownership UNKNOWN (${ownership.reason}); cursor untouched and automatic resume skipped.\n`);
    } else {
      process.stdout.write('UKit note: an unfinished handoff-fullstack run may be present, but this task does not own its cursor; planning or other current work may continue. Cursor untouched.\n');
    }
    process.exit(0);
  }

  // Session-start and compaction are not authoritative user invocations. Never
  // lift a pause here, even if a historical transcript contains a command.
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
  // Bounded TaskScope carry: a small map prints verbatim; a preserved multi-cycle map
  // shows the current cycle + CurrentTask repair chain and points at RUN.md on disk
  // for the remainder — never a thousands-line injection, never a disk truncation.
  const taskScope = boundedTaskScopeLines(
    text.split(/\r?\n/).filter((line) => /^TaskScope:/i.test(line)),
    normalizeScopeCycle(field('Cycle')),
    currentTask || '',
  );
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
        + `(Phase: ${phase}; Next: ${bounded(next, LIST_CHARS) || 'not recorded'}).`,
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
        + `(Phase: ${phase}; Next: ${bounded(next, LIST_CHARS) || 'not recorded'}),`,
      ...why,
    ].join('\n') + '\n');
    process.exit(0);
  }

  const out = [
    'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.',
    `  Goal:   ${bounded(goal) || '(not recorded)'}`,
    `  Base:   ${base || '(not recorded)'}`,
    `  Phase:  ${phase}`,
    `  Cursor: ${bounded(cursor, LIST_CHARS) || '(not recorded)'}`,
    `  Next:   ${bounded(next, LIST_CHARS) || '(not recorded)'}`,
    ...(acceptance ? [`  Acceptance: ${bounded(acceptance)}`] : []),
    ...(currentTask ? [`  CurrentTask: ${bounded(currentTask, LIST_CHARS)}`] : []),
    ...(retryFingerprint ? [`  RetryFingerprint: ${retryFingerprint} (RetryCount: ${retryCount || '0'})`] : []),
    ...(scopePlans ? [`  ScopePlans: ${bounded(scopePlans, LIST_CHARS)}`] : []),
    ...(scopeQueue ? [`  ScopeQueue: ${bounded(scopeQueue, LIST_CHARS)}`] : []),
    ...taskScope.map((line) => `  ${bounded(line, LIST_CHARS)}`),
    ...(authorization ? [`  Authorization: ${bounded(authorization, LIST_CHARS)}`] : []),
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

  // Claude Code shows one hook entry up to 10,000 characters. What the steps before this one printed counts
  // (hook-chain-runner.mjs sets UKIT_HOOK_CONTEXT_USED), and the task restore after it needs room for the owner STOP
  // and restrictions: when the full resume does not fit, the short form points at RUN.md for the rest.
  const used = Math.max(0, Number(process.env.UKIT_HOOK_CONTEXT_USED) || 0);
  const room = used ? Math.max(700, 10000 - used - 2500) : Infinity;
  let resumeText = out.join('\n');
  if (resumeText.length > room) {
    resumeText = [
      'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.',
      'This is a CONTINUATION, not a new cycle: do not re-plan or ask whether to continue. Read docs/AI_HANDOFF/RUN.md and INDEX.md, then execute the `Next:` step with a bounded read of the active phase section of .claude/commands/ukit/handoff-fullstack.md.',
      `  Phase: ${phase}; Cursor: ${bounded(cursor, 120) || '(not recorded)'}; CurrentTask: ${bounded(currentTask, 120) || '-'}`,
      `  Next: ${bounded(next, 300) || '(not recorded)'}`,
      'Goal, scope, acceptance, authorization and the task map are shown short or not at all (no room left in this session-start entry): RUN.md holds them whole.',
      `  Goal: ${bounded(goal, 300) || '(not recorded)'}`,
    ].join('\n');
    if (resumeText.length > room) resumeText = resumeText.slice(0, room).replace(/[\uD800-\uDBFF]$/, '');
  }
  process.stdout.write(`${resumeText}\n`);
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
