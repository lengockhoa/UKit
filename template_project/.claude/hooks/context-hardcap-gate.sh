#!/bin/bash
# PreToolUse hook: hard-enforce an absolute context token cap (compact.hardCapTokens,
# default 235000 inside the shipped 250k compact.contextWindowTokens; Claude Code itself
# auto-compacts earlier, at round(hardCap * autoCompactWindowRatio)), separate from the
# soft/hard advisory pressure phases in
# compact-threshold.mjs (default soft=115000/hard=184000, which only print a suggestion).
#
# Those advisory phases are just injected text — nothing stops the agent from ignoring
# them and letting a session run to hundreds of thousands of tokens with no compaction.
# This gate is the backstop: once estimatedTotalTokens >= hardCapTokens, Edit/Write/Bash
# are refused (exit 2) until a real compaction happens. Real compaction is detected via
# the PreCompact hook (reinject-context.mjs), which resets the tracked counter — see
# resetCompactPressureState in compact-threshold.mjs. No advisory bypass, no exceptions.
#
# Matcher is Edit|Write|Bash only. Read/Grep/Glob stay open so the agent can still
# investigate, report status, and tell the user to run /compact — gating those too would
# just brick the session with no way out, since only the user (not the agent) can invoke
# real compaction.
#
# Grace window (compact.hardCapGraceCalls, default 10): blocking the very first tool call
# past the cap strands a handoff run or ordinary routed task mid-edit — files half-written,
# no durable completion state — which is strictly worse than letting it land. When RUN.md
# shows an unfinished handoff run, or the shared ledger proves an unfinished session-bound
# ordinary task, the gate allows a BOUNDED number of further calls so it can land the current
# edit/verification and persist resume state; after that it blocks exactly as before. The
# budget is per over-cap episode, not per wave: it only resets when the estimate actually
# drops (i.e. a real compaction happened), so a task cannot mint itself fresh grace forever.
#
# Config toggle: compact.hardCapBlock (default true). Set to false only to debug this
# gate itself; it must not become a normal escape hatch.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
if source "$HOOK_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$HOOK_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; Node gets a path, never the payload.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    # TASK-003: `deny`, not `ask` — ask auto-approves under bypassPermissions.
    ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so context hard-cap gate cannot prove it safe."
  fi
  # BUG-C21-01 / TASK-003: degraded input first salvages tool_name — a COMPLETE
  # recovered name takes the normal verdict path below; an unrecoverable one is
  # refused with `deny` (never `ask`: bypassPermissions auto-approves ask).
  if ukit_input_degraded; then
    if UKIT_SALVAGED_TOOL_NAME="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_name")"; then
      UKIT_SALVAGE_ACTIVE=1
    else
      ukit_emit_permission_decision deny "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the tool name could not be recovered, so context hard-cap gate cannot prove it safe."
    fi
  fi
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
    # TASK-223 + TASK-003: same emit shape as ukit_emit_permission_decision —
    # exit 0 on the direct host (non-zero discards stdout there), exit 2 inside
    # the omp chain. `deny`, never `ask`: bypassPermissions auto-approves ask.
    printf '%s\n' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so context hard-cap gate cannot prove it safe."}}'
    echo "BLOCKED: context hard-cap gate could not inspect a truncated/stalled payload; refused fail-closed." >&2
    if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then exit 2; fi
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" HOOK_DIR="$HOOK_DIR" UKIT_SALVAGE_ACTIVE="${UKIT_SALVAGE_ACTIVE:-0}" UKIT_SALVAGED_TOOL_NAME="${UKIT_SALVAGED_TOOL_NAME:-}" node <<'NODE'
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
// SPEC §8: a timed-out gate silently passes work it never evaluated — announce the
// degrade (fail-open posture kept: still exit 0).
setTimeout(() => {
  try {
    process.stdout.write(JSON.stringify({
      systemMessage: `UKit context hard-cap gate: evaluation exceeded its ${HOOK_DEADLINE_MS}ms deadline; this tool call proceeded without the hard-cap check.`,
    }) + '\n');
  } catch {}
  process.exit(0);
}, HOOK_DEADLINE_MS).unref();
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { pathToFileURL } = require('url');

const projectRoot = process.env.PROJECT_ROOT;
const hookDir = process.env.HOOK_DIR;

// Gate only mutating/costly tools. Everything else (Read, Grep, Glob, TodoWrite, ...)
// stays free so the agent can still respond and tell the user to compact.
// Listed explicitly because the settings.json matcher is a regex ("Edit|Write") that also
// matches NotebookEdit/MultiEdit -- an exact !== comparison would let those slip through
// the gate while still firing the hook.
const GATED_TOOLS = new Set(['Edit', 'Write', 'Bash', 'NotebookEdit', 'MultiEdit']);

// Every fs access below is async on purpose: a synchronous read on a stalled mount
// parks the event loop and the unref'd self-deadline above can never fire (C21-04).
async function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(await fsp.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function pathExists(filePath) {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

// An unfinished handoff run — same cursor file the resume hook and the advisory
// context guard read. `Phase: done` and `Phase: blocked` are both terminal (the
// same posture stop-coordinator.mjs uses); only other phases mean a run is in flight.
async function readRunCursor() {
  try {
    const text = await fsp.readFile(path.join(projectRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    const runPhase = (text.match(/^Phase:\s*(.+)$/m)?.[1] || '').trim();
    if (!runPhase || /^(done|blocked)\b/i.test(runPhase)) return null;
    return {
      phase: runPhase,
      cursor: (text.match(/^Cursor:\s*(.+)$/m)?.[1] || '').trim(),
    };
  } catch {
    return null;
  }
}

(async () => {
  let rawInput = '';
  try { rawInput = await fsp.readFile(process.env.INPUT_FILE || '', 'utf8'); } catch {}
  const payload = (() => {
    try {
      const parsed = JSON.parse(rawInput);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();
  // TASK-003: on the degraded path the staged prefix cannot parse, so the shell
  // handed us the salvaged tool_name — reconstruct just enough payload for the
  // gate's normal verdict.
  if (process.env.UKIT_SALVAGE_ACTIVE === '1'
      && typeof process.env.UKIT_SALVAGED_TOOL_NAME === 'string'
      && process.env.UKIT_SALVAGED_TOOL_NAME) {
    payload.tool_name = process.env.UKIT_SALVAGED_TOOL_NAME;
  }
  const toolName = payload?.tool_name || '';
  if (!GATED_TOOLS.has(toolName)) {
    process.exit(0);
  }

  const config = await readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'config.json'), {}) || {};
  // Session-scoped pressure bookkeeping: the gate decides for THIS session's record, so a
  // sibling session starting (SessionStart reset) or compacting never trips or clears
  // this gate for the wrong session.
  const sessionConfig = {
    ...config,
    sessionId: typeof payload.session_id === 'string' && payload.session_id.trim()
      ? payload.session_id.trim()
      : undefined,
  };
  // This is a liveness backstop, not a security control. A present value with the wrong
  // JSON shape must never leave the gate unexpectedly enabled and brick every mutation once
  // the cap is reached. Only an explicitly configured boolean `true` enables the gate;
  // missing preserves the documented default-on behavior for existing installations.
  const rawHardCapBlock = config?.compact?.hardCapBlock;
  if (rawHardCapBlock === false || (rawHardCapBlock !== undefined && typeof rawHardCapBlock !== 'boolean')) {
    process.exit(0);
    return;
  }

  const thresholdModulePath = path.join(hookDir, '..', 'ukit', 'runtime', 'compact-threshold.mjs');
  if (!(await pathExists(thresholdModulePath))) {
    // SPEC §8: a missing runtime silently disables a fail-closed gate — announce.
    try {
      process.stdout.write(JSON.stringify({
        systemMessage: 'UKit context hard-cap gate: compact-threshold runtime missing — gate skipped this pass; run: ukit install',
      }) + '\n');
    } catch {}
    process.exit(0);
    return;
  }

  const mod = await import(pathToFileURL(thresholdModulePath).href);
  const ledgerModulePath = path.join(hookDir, '..', 'ukit', 'runtime', 'execution-ledger.mjs');
  const ledgerMod = (await pathExists(ledgerModulePath))
    ? await import(pathToFileURL(ledgerModulePath).href)
    : null;
  const pressurePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'compact-pressure.json');
  const rawState = await readJsonSafe(pressurePath, null);

  // A compaction the PreCompact hook missed (SDK/VSCode auto-compact) leaves the tracked
  // counter counting history that was already summarised away — the exact failure that
  // bricks a healthy session at this cap. The transcript's own compact_boundary entries
  // are the reliable record of real compactions, so sync before deciding, and persist the
  // reset so it re-arms exactly once per boundary instead of disabling the gate.
  let state = await mod.buildCompactPressureState(rawState, sessionConfig);
  try {
    const synced = await mod.syncCompactPressureStateWithTranscript(state, sessionConfig, payload.transcript_path);
    if (synced.reset || synced.probed) {
      // Persist a clean probe too: hook processes are ephemeral, so otherwise every
      // mutation would reopen and parse the same 4MB transcript tail.
      // TASK-004: withFileLock is fail-closed — a contended pressure lock skips the
      // write and resolves undefined (journaled). Keep the synced in-memory state;
      // the gate still decides on correct data, the persist just lands next run.
      state = (await mod.writeCompactPressureState(projectRoot, synced.state, sessionConfig)) ?? synced.state;
    }
  } catch {
    state = await mod.buildCompactPressureState(rawState, sessionConfig);
  }
  // projectRoot is passed explicitly so the cap is negotiated from THIS project's
  // published capacity record rather than from whatever cwd the host happened to use —
  // the gate is fail-closed, so it must read the same evidence the guard wrote.
  const thresholds = await mod.buildCompactThresholds({ ...config, projectRoot });

  // The grace budget must survive parallel subagents hitting the cap in the same episode.
  // A read-modify-write of one JSON file under-counts (two processes both read used=3 and
  // both write 4, silently multiplying the budget), so each spent call is claimed with an
  // exclusive-create sentinel file (openSync 'wx'): the sentinels present ARE the number
  // of grace calls spent, and one claim can never be counted twice.
  // Grace is a landing allowance for THIS session's over-cap episode. The old global
  // `hardcap-grace.json.N` slot pool let session A consume session B's allowance (and A
  // clearing it refilled B's spent pool), so parallel sessions could be hard-blocked mid-
  // landing for no reason. Keep the fallback `default` for hosts that omit session_id: in
  // that legacy shape sibling workers still deliberately share one bounded allowance.
  const rawGraceSessionId = typeof payload.session_id === 'string' && payload.session_id.trim()
    ? payload.session_id.trim()
    : 'default';
  const graceSessionKey = rawGraceSessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  const graceDir = path.join(projectRoot, '.ukit', 'storage', 'cache');
  const graceBaseName = `hardcap-grace.${graceSessionKey}.json`;
  const gracePath = path.join(graceDir, graceBaseName);
  const slotPath = (n) => path.join(graceDir, `${graceBaseName}.${n}`);
  const slotPattern = new RegExp(`^${graceBaseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.(\\d+)$`);
  const readSlots = async () => {
    try {
      return (await fsp.readdir(graceDir))
        .map((name) => slotPattern.exec(name))
        .filter(Boolean)
        .map((m) => Number(m[1]))
        .sort((a, b) => a - b);
    } catch {
      return [];
    }
  };
  const clearGrace = async () => {
    try { await fsp.rm(gracePath, { force: true }); } catch { /* advisory only */ }
    for (const n of await readSlots()) {
      try { await fsp.rm(slotPath(n), { force: true }); } catch { /* advisory only */ }
    }
  };

  if (state.estimatedTotalTokens < thresholds.hardCapTokens) {
    // Back under the cap — the episode is over, so the next one starts with a full budget.
    await clearGrace();
    process.exit(0);
    return;
  }

  const run = await readRunCursor();
  let ordinaryTask = null;
  if (!run && ledgerMod) {
    try {
      ordinaryTask = await ledgerMod.readResumableExecution(projectRoot, payload);
    } catch {
      ordinaryTask = null;
    }
  }
  const resumable = run || ordinaryTask;
  if (resumable) {
    // Invalid config must not turn the landing allowance negative/zero (which makes every
    // unfinished run hard-block immediately). This hook is a liveness backstop, so malformed
    // values deliberately fall back to the documented default rather than fail closed.
    const configuredGraceCalls = config?.compact?.hardCapGraceCalls;
    const graceCalls = typeof configuredGraceCalls === 'number'
      && Number.isFinite(configuredGraceCalls)
      && Number.isInteger(configuredGraceCalls)
      && configuredGraceCalls > 0
      ? configuredGraceCalls
      : 10;

    let slots = await readSlots();
    let startedAtTokens = null;
    for (const n of slots) {
      const data = await readJsonSafe(slotPath(n), null);
      if (data && Number.isFinite(data.startedAtTokens)) {
        startedAtTokens = Math.max(startedAtTokens ?? -Infinity, data.startedAtTokens);
      }
    }
    // Reset only when the estimate actually fell since grace started: that is the signal a
    // real compaction/shed happened. Advancing the cursor alone must NOT top the budget up,
    // otherwise a long run gets unlimited grace and the ceiling stops meaning anything.
    if (startedAtTokens !== null && state.estimatedTotalTokens < startedAtTokens) {
      await clearGrace();
      slots = [];
      startedAtTokens = null;
    }
    const spent = slots.length > 0 ? slots[slots.length - 1] : 0;
    if (startedAtTokens === null) startedAtTokens = state.estimatedTotalTokens;

    if (spent < graceCalls) {
      // Claim the next slot atomically: EEXIST means a parallel worker already claimed it,
      // step to the next. A filesystem error keeps the old fail-open behavior — losing the
      // counter must never block a landing — at the cost of one extra granted call.
      let used = 0;
      let counterFailed = false;
      try {
        await fsp.mkdir(graceDir, { recursive: true });
        for (let n = spent + 1; n <= graceCalls; n += 1) {
          try {
            // Exclusive-create via 'wx' keeps the EEXIST race semantics of the old
            // openSync('wx') claim: the sentinel exists exactly once per spent call.
            const handle = await fsp.open(slotPath(n), 'wx');
            try {
              await handle.writeFile(JSON.stringify({ startedAtTokens, used: n, ts: Date.now() }));
            } finally {
              await handle.close();
            }
            used = n;
            break;
          } catch (err) {
            if (err?.code === 'EEXIST') continue;
            throw err;
          }
        }
      } catch {
        counterFailed = true;
      }
      if (used === 0 && counterFailed) used = spent + 1;
      if (used > 0 && used <= graceCalls) {
        try {
          await fsp.writeFile(gracePath, JSON.stringify({ startedAtTokens, used }));
          if (ordinaryTask && ledgerMod && used === 1) {
            await ledgerMod.writeResumeIntent(projectRoot, payload);
          }
        } catch {
          // Losing the counter or advisory resume intent must not block the run.
        }
        const landing = run
          ? `An unfinished handoff run is in flight (Phase: ${run.phase}${run.cursor ? `, Cursor: ${run.cursor}` : ''}), so this call is allowed instead of stranding it mid-edit.`
          : 'An unfinished ordinary routed task is in flight, so this call is allowed instead of stranding it before compaction.';
        process.stderr.write(
          [
            `CONTEXT OVER CAP — grace ${used}/${graceCalls} (~${state.estimatedTotalTokens} tokens >= ${thresholds.hardCapTokens}).`,
            landing,
            run
              ? 'Spend the remaining grace on LANDING, not on new work: finish the current edit, commit, update docs/AI_HANDOFF/RUN.md, push.'
              : 'Spend the remaining grace on LANDING, not on new work: finish the current mutation or verification, then compact as soon as the host allows it.',
            'Do NOT start a new task, open new files, or spawn agents. When grace runs out the gate blocks hard.',
            'Tell the user in your reply that context is over the cap and they should run /compact as soon as this landing step is complete.',
            'After compaction, the SessionStart resume hook replays the safe cursor and the task continues automatically.',
          ].join('\n') + '\n',
        );
        // The stderr contract above only reaches the model — if the turn dies before the
        // model relays it, the user sees nothing. Mirror the first grace call as a
        // structured systemMessage so the /compact advice is user-visible regardless.
        if (used === 1) {
          process.stdout.write(`${JSON.stringify({
            systemMessage: `UKit: context is over the hard cap (~${state.estimatedTotalTokens} tokens). A short landing window (${graceCalls} calls) is active — run /compact when it ends; the task resumes automatically after compaction.`,
          })}\n`);
        }
        process.exit(0);
        return;
      }
      // Every slot was claimed while we raced — the budget is genuinely spent; fall
      // through to the hard block below.
    }
  }

  const lines = [
    `BLOCKED (context hard cap): estimated context ~${state.estimatedTotalTokens} tokens >= hard cap ${thresholds.hardCapTokens}.`,
    'FIRST ACTION IN YOUR REPLY — tell the user plainly, do not just stop silently: "Context đã đầy — hãy gõ /compact ngay (run /compact now)".',
    'Typing "continue" alone will hit this same block; only /compact (or a new session) resets the counter. After compacting, resume the interrupted task.',
    'This is an absolute ceiling (compact.hardCapTokens), separate from the soft/hard advisory phases — those were apparently not followed.',
    `Edit/Write/Bash refused (tool_name=${toolName}) until real compaction happens.`,
    resumable
      ? 'The unfinished-run grace window (compact.hardCapGraceCalls) is already exhausted — progress should be committed and the cursor written by now.'
      : 'No resumable unfinished routed task was found, so there is no grace window to spend.',
    'Do not work around this by summarizing inline and continuing, and do not reach for a non-gated write tool.',
  ];
  process.stderr.write(`${lines.join('\n')}\n`);
  // stderr reaches the model, not reliably the user. Pair the hard block with a
  // structured systemMessage so "why did it stop" always has a user-visible answer.
  process.stdout.write(`${JSON.stringify({
    systemMessage: `UKit blocked ${toolName}: context is over the hard cap (~${state.estimatedTotalTokens} tokens >= ${thresholds.hardCapTokens}) and the landing window is spent. Run /compact now; after compaction the task continues automatically.`,
  })}\n`);
  process.exit(2);
})().catch((err) => {
  // A logic error here fails OPEN: this is a backstop on top of advisory nudges,
  // not a correctness gate — a broken gate must not brick every session.
  // BUG-C23-05: fail-open still needs a user-visible signal — stderr alone leaves a
  // persistent internal error looking exactly like a clean pass (SPEC §8(ii)).
  process.stderr.write(`context-hardcap-gate: internal error, failing open: ${err?.message ?? err}\n`);
  try {
    process.stdout.write(`${JSON.stringify({
      systemMessage: `UKit context hard-cap gate: internal error (${String(err?.message ?? err).slice(0, 200)}) — the gate failed open and did NOT enforce the hard cap this call; run: ukit install to repair.`,
    })}\n`);
  } catch {}
  process.exit(0);
});
NODE

NODE_RC=$?
# Fail-open parity with the in-block catch and the deadline path: a node crash
# (missing runtime, OOM, preload failure) means the cap was never evaluated —
# announce the degrade (SPEC §8) and release, never a silent non-blocking hook
# error. Exit 2 (a real hard-cap block) passes through untouched.
if [ "$NODE_RC" -ne 0 ] && [ "$NODE_RC" -ne 2 ]; then
  printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: evaluation crashed before finishing; this tool call proceeded without the hard-cap check. Run `ukit install` if this repeats."}'
  exit 0
fi
exit "$NODE_RC"
