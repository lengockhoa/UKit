#!/bin/bash
# task-watchdog.sh — wall-clock watchdog for handoff tasks.
#
# Why this exists:
#   The Quality Gate lets handoff runs go on for a while, but a wedged task
#   that never reports a blocker still burns the rest of the pipeline. This
#   hook measures wall-clock per in_progress task against approved budgets
#   (S 8/15, M 15/30, L 25/45 minutes by default).
#
# TASK-025 (PLAN §2 H17): the watchdog no longer owns any Stop decision. A single
# coordinator (.claude/ukit/runtime/stop-coordinator.mjs, registered once on Stop
# through completion-gate.sh) evaluates BOTH the completion policy and this
# watchdog's budget policy and emits at most one continuation decision — two
# independent blockers used to double-block the same Stop.
#
# Dispatch on hook_event_name:
#   Stop         → thin delegate: hand the staged payload to the stop coordinator
#                  and pass its single decision through. Kept for legacy settings
#                  that still register this script on Stop; the coordinator's
#                  once-per-stop dedupe keeps a double-registered Stop inert.
#   PostToolUse  → advisory only (systemMessage); NEVER emits decision. Re-evaluates
#                  so the runtime state stays warm for the next Stop.
#   anything else → exit 0 silently.
#
#   Everything fails open and stays inside the 4s hook-chain budget:
#     - HOOK_DEADLINE_MS=3000 self-kill via setTimeout(...).unref()
#     - all I/O is async (sync reads on a stalled mount would block the timer)
#     - process.exit(0) on every path; never throws.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): the cap is 2 MiB like the other Stop hooks, but the payload now travels
  # as a staged file path — never through the exec environment, so an oversized
  # input can no longer stop node from starting (E2BIG) or stall the wrapper in
  # `cat`. A truncated payload simply fails JSON.parse inside node → {} → silent
  # degrade exit 0 (documented posture).
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "task-watchdog"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
# Exception: a payload cut ONLY by the 2 MiB size cap (not a stall) for PostToolUse. That path reads
# nothing but hook_event_name from the payload (tasks/state/config all come from disk), so a size-truncated
# payload is not incomplete for this hook. The event name is recovered only when provably complete
# (ukit_salvage_tool_field); anything else - stall, unrecoverable name, non-PostToolUse (Stop forwards the
# raw payload to the coordinator) - keeps the announced degrade.
UKIT_WD_SALVAGED_EVENT=""
if ukit_input_degraded; then
  if [ "${UKIT_HOOK_INPUT_STALLED:-0}" != "1" ] && [ -n "${UKIT_INPUT_FILE:-}" ]; then
    __ukit_wd_event="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" hook_event_name 2>/dev/null)" || __ukit_wd_event=""
    [ "$__ukit_wd_event" = "PostToolUse" ] && UKIT_WD_SALVAGED_EVENT="PostToolUse"
  fi
  [ -n "$UKIT_WD_SALVAGED_EVENT" ] || ukit_emit_input_degraded advisory "task-watchdog"
fi
else
  # 2 MiB cap and the advisory degrade path alive.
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
    printf '%s\n' '{"systemMessage":"UKit task-watchdog: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" SALVAGED_EVENT="${UKIT_WD_SALVAGED_EVENT:-}" node <<'NODE' || true
'use strict';

const fsp = require('fs/promises');
// TASK-024 fix (regression from TASK-014's H01 bounded-staging refactor): the staged
// payload is read with fs.readFileSync, but the `fs` require was dropped — every
// payload read then threw ReferenceError, was swallowed by the try/catch, and the
// hook silently became a no-op (empty payload → irrelevant event → exit 0).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

// Wall-clock watchdog. Anything that stalls here must end in clean exit 0 —
// a stuck hook is indistinguishable from a wedged pipeline to the orchestrator.
// Every read below is async on purpose: a sync read on a stalled mount would
// block the loop and the timer below would never fire.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();

(async () => {
  // BUG-C21-04: the staged-payload read must be async too — a sync
  // readFileSync on a stalled mount parks the event loop and the deadline
  // above can never fire (orphan node grandchild).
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

  // A size-truncated payload fails JSON.parse; the wrapper then passes the provably-complete
  // PostToolUse event name it salvaged (the only payload field this path uses).
  const hookEvent = typeof payload.hook_event_name === 'string'
    ? payload.hook_event_name
    : (process.env.SALVAGED_EVENT === 'PostToolUse' ? 'PostToolUse' : '');
  const projectRoot = process.env.PROJECT_ROOT || process.cwd();

  // Silent degrade for non-relevant events — same posture as every other
  // UKit advisory hook: only do work when the event type is ours.
  if (hookEvent !== 'Stop' && hookEvent !== 'PostToolUse') {
    process.exit(0);
  }

  // TASK-025: Stop is a thin delegate — the stop coordinator owns every Stop
  // decision (completion policy + this watchdog's budget policy, merged into at
  // most one continuation decision). Fail-open: a missing coordinator (pre-install
  // tree) just means no watchdog Stop evaluation, as before the delegate existed.
  if (hookEvent === 'Stop') {
    const coordinatorPath = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'stop-coordinator.mjs');
    try {
      await fsp.access(coordinatorPath);
    } catch {
      process.exit(0);
    }
    const delegateInput = rawInput;
    const child = spawn(process.execPath, [coordinatorPath, '--evaluate-stop'], {
      cwd: projectRoot,
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    let delegatedOutput = '';
    // BUG-C23-07: spawn-error / killed-empty-output paths abandoned the delegated
    // stop evaluation silently — announce a degrade (SPEC §8(ii)) when the child
    // fails or is force-killed with nothing to say. Fail-open posture kept.
    let killedByDeadline = false;
    const emitDelegateDegrade = (reason) => {
      try {
        process.stdout.write(`${JSON.stringify({
          systemMessage: `UKit task-watchdog: delegated stop evaluation ${reason} — this stop passed without coordinator review.`,
        })}\n`);
      } catch {}
    };
    // Fire marginally BEFORE the process self-deadline so the close handler still
    // has a tick to emit the degrade after the kill lands.
    const killTimer = setTimeout(() => {
      killedByDeadline = true;
      try { child.kill('SIGKILL'); } catch {}
    }, Math.max(100, HOOK_DEADLINE_MS - 250));
    if (typeof killTimer.unref === 'function') killTimer.unref();
    child.stdout.on('data', (chunk) => { delegatedOutput += chunk; });
    child.stdin.on('error', () => {}); // a stub coordinator that never reads stdin must not crash us
    child.on('error', (spawnErr) => {
      emitDelegateDegrade(`failed to spawn (${String(spawnErr?.message ?? spawnErr).slice(0, 150)})`);
      try { process.exit(0); } catch {}
    });
    child.on('close', () => {
      try {
        if (delegatedOutput.trim()) {
          process.stdout.write(delegatedOutput);
        } else if (killedByDeadline) {
          emitDelegateDegrade(`exceeded its ${HOOK_DEADLINE_MS}ms deadline and was killed`);
        }
      } catch {}
      process.exit(0);
    });
    child.stdin.end(delegateInput);
    return;
  }

  const runtimePath = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'task-watchdog.mjs');
  // Async existence check — sync fs here would violate the all-async invariant
  // (a stalled mount would block the loop and the 3s self-kill could not fire).
  try {
    await fsp.access(runtimePath);
  } catch {
    process.exit(0);
  }

  let runtime;
  try {
    runtime = await import(pathToFileURL(runtimePath).href);
  } catch {
    process.exit(0);
  }

  const configPath = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  const config = await runtime.loadConfig(configPath);

  const stateDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'task-watchdog');
  const statePath = path.join(stateDir, 'state.json');
  const state = await runtime.readState(statePath);

  let tasks = [];
  try {
    tasks = await runtime.listInProgressTasks(projectRoot);
  } catch {
    process.exit(0);
  }

  // PostToolUse: advisory only. NEVER emit decision — that would block the
  // in-flight Edit and stall the run. We still re-evaluate so the runtime
  // state stays warm and the next Stop sees an up-to-date view.
  const now = Date.now();
  const evals = runtime.evaluateBudgets({ tasks, state, now, config });
  const advisories = evals
    .filter((r) => r.phase !== 'ok')
    .map((r) => {
      const task = tasks.find((t) => t.id === r.id);
      if (!task) return null;
      if (r.phase === 'hard') {
        const blocks = Number(state.hardBlocks[r.id] || 0);
        if (blocks >= (runtime.HARD_BLOCK_CAP || 2)) {
          return runtime.describeDegraded({ id: r.id, hardBlocks: blocks });
        }
        return runtime.describeHardAdvisory(r, r.id);
      }
      return runtime.describeSoft(r, r.id);
    })
    .filter(Boolean);

  if (advisories.length > 0) {
    const message = advisories.join('\n');
    try {
      process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
    } catch {}
  }
  process.exit(0);
})().catch((err) => {
  // Fail-open: never let an exception kill the hook — but BUG-C23-07: a crashed
  // watchdog abandons configured budget evaluation, so announce it (SPEC §8(ii)).
  try {
    process.stdout.write(`${JSON.stringify({
      systemMessage: `UKit task-watchdog crashed (${String(err?.message ?? err).slice(0, 200)}) — task budget evaluation skipped this pass.`,
    })}\n`);
  } catch {}
  try {
    process.exit(0);
  } catch {}
});
NODE

exit 0
