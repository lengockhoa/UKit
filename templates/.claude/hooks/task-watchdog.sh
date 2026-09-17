#!/bin/bash
# task-watchdog.sh — wall-clock watchdog for handoff tasks.
#
# Why this exists:
#   The Quality Gate lets handoff runs go on for a while, but a wedged task
#   that never reports a blocker still burns the rest of the pipeline. This
#   hook measures wall-clock per in_progress task against approved budgets
#   (S 8/15, M 15/30, L 25/45 minutes by default) and either:
#     - soft overrun: emits a VISIBLE "checkpoint milestone now + split remainder"
#                     advisory on Stop (systemMessage), never blocks.
#     - hard overrun (split policy, default): emits Stop decision=block with a
#                     visible split instruction naming the follow-up
#                     TASK-<id>-b; keeps the cycle running instead of letting
#                     the agent stop silently mid-budget.
#     - hard overrun (pause policy, selectable in config): emits a pause
#                     advisory on Stop, never blocks.
#
#   PostToolUse NEVER emits decision — that would block the in-flight Edit.
#   Stop is the only path that can hard-trip; PostToolUse stays advisory only.
#
#   Everything fails open and stays inside the 4s hook-chain budget:
#     - HOOK_DEADLINE_MS=3000 self-kill via setTimeout(...).unref()
#     - all I/O is async (sync reads on a stalled mount would block the timer)
#     - process.exit(0) on every path; never throws.
#
# Dispatch on hook_event_name:
#   Stop         → evaluate and may emit decision=block; never emits decision
#                  unless the trip crosses hardMin AND hardPolicy='split'.
#   PostToolUse  → advisory only (systemMessage); NEVER emits decision.
#   anything else → exit 0 silently.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): the 64 KiB cap is preserved, but the payload now travels
  # as a staged file path — never through the exec environment, so an oversized
  # input can no longer stop node from starting (E2BIG) or stall the wrapper in
  # `cat`. A truncated payload simply fails JSON.parse inside node → {} → silent
  # degrade exit 0 (documented posture).
  ukit_stage_hook_input 65536 truncate || exit 0
else
  # Runtime helper missing (pre-install tree): bounded inline staging keeps the
  # 64 KiB cap and the advisory degrade path alive.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  head -c 65537 > "$UKIT_INPUT_FILE" 2>/dev/null
  cat >/dev/null 2>&1
  if [ "$(wc -c < "$UKIT_INPUT_FILE" | tr -d '[:space:]')" -gt 65536 ]; then
    truncate -s 65536 "$UKIT_INPUT_FILE" 2>/dev/null
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE' || true
'use strict';

const fsp = require('fs/promises');
// TASK-024 fix (regression from TASK-014's H01 bounded-staging refactor): the staged
// payload is read with fs.readFileSync, but the `fs` require was dropped — every
// payload read then threw ReferenceError, was swallowed by the try/catch, and the
// hook silently became a no-op (empty payload → irrelevant event → exit 0).
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// Wall-clock watchdog. Anything that stalls here must end in clean exit 0 —
// a stuck hook is indistinguishable from a wedged pipeline to the orchestrator.
// Every read below is async on purpose: a sync read on a stalled mount would
// block the loop and the timer below would never fire.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();

let rawInput = '';
try { rawInput = fs.readFileSync(process.env.INPUT_FILE || '', 'utf8'); } catch {}
(async () => {
  const payload = (() => {
    try {
      const parsed = JSON.parse(rawInput);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();

  const hookEvent = typeof payload.hook_event_name === 'string' ? payload.hook_event_name : '';
  const toolName = typeof payload.tool_name === 'string' ? payload.tool_name : '';
  const projectRoot = process.env.PROJECT_ROOT || process.cwd();

  // Silent degrade for non-relevant events — same posture as every other
  // UKit advisory hook: only do work when the event type is ours.
  if (hookEvent !== 'Stop' && hookEvent !== 'PostToolUse') {
    process.exit(0);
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
  if (hookEvent === 'PostToolUse') {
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
  }

  // Stop: full evaluation, may emit decision=block under split policy.
  const now = Date.now();
  const evals = runtime.evaluateBudgets({ tasks, state, now, config });

  // TASK-024: anchor firstSeen via one lock-scoped read-modify-write — concurrent
  // Stop invocations must not lose each other's anchors (atomic rename alone does
  // not stop last-writer-wins). Fail-open: if the lock budget expires, skip the
  // persist entirely; state is never written unlocked.
  try {
    await runtime.mutateWatchdogState(statePath, (fresh) => {
      for (const task of tasks) {
        try {
          runtime.ensureFirstSeen(fresh, task.id, now);
        } catch {}
      }
    });
  } catch {}

  const hardResults = evals.filter((r) => r.phase === 'hard');
  const softResults = evals.filter((r) => r.phase === 'soft');

  if (hardResults.length === 0) {
    // No hard trips. Emit a soft advisory if anything is in the soft zone,
    // then exit 0 cleanly. We deliberately do not emit decision here — the
    // completion gate owns Stop's continuation logic and we never want to
    // double-block for the same reason.
    if (softResults.length > 0) {
      const advisory = softResults
        .map((r) => runtime.describeSoft(r, r.id))
        .join('\n');
      try {
        process.stdout.write(`${JSON.stringify({ systemMessage: advisory })}\n`);
      } catch {}
    }
    process.exit(0);
  }

  // At least one hard-trip. Apply policy.
  const hardPolicy = String(config.taskBudgets?.hardPolicy || 'split');
  const firstHard = hardResults[0];

  if (hardPolicy !== 'split') {
    // pause (or anything non-split) → advisory only, never block.
    const advisory = hardResults
      .map((r) => runtime.describePause({ id: r.id, result: r }))
      .join('\n');
    try {
      process.stdout.write(`${JSON.stringify({ systemMessage: advisory })}\n`);
    } catch {}
    process.exit(0);
  }

  // split policy + hard-trip. TASK-024: the cap check and the bump are ONE
  // lock-scoped read-modify-write — two concurrent Stops must not both read
  // "1 < cap" and both block, and a lost bump must never silently restart the
  // block loop the cap exists to bound.
  let bumped = false;
  const bumpOutcome = await runtime.mutateWatchdogState(statePath, (fresh) => {
    const current = Number(fresh.hardBlocks[firstHard.id] || 0);
    if (current >= (runtime.HARD_BLOCK_CAP || 2)) return;
    try {
      runtime.bumpHardBlocks(fresh, firstHard.id);
      bumped = true;
    } catch {}
  });
  const persistedBlocks = Number(
    (bumpOutcome.ok ? bumpOutcome.state : state)?.hardBlocks?.[firstHard.id] || 0,
  );

  // Degrade when the lock budget expired (fail-open: nothing was persisted and
  // nothing is written unlocked — an unpersistable bump would restart the block
  // loop forever) or when the persisted count already reached the cap. Either
  // way the orchestrator can hand back to the user.
  if (!bumpOutcome.ok || !bumped) {
    const advisory = runtime.describeDegraded({ id: firstHard.id, hardBlocks: persistedBlocks });
    try {
      process.stdout.write(`${JSON.stringify({ systemMessage: advisory })}\n`);
    } catch {}
    process.exit(0);
  }

  // Hard trip + split policy + under the cap → emit Stop decision=block
  // with the visible split instruction. This is the "auto-split and continue"
  // path: blocking the stop IS the continue mechanism — the executor / orchestrator
  // performs the actual TASK-<id>-b cut on the next turn following the reason.
  const newBlocks = persistedBlocks;

  const task = tasks.find((t) => t.id === firstHard.id) || { id: firstHard.id };
  const lastGreen = runtime.pickLastGreen(task);
  const reason = runtime.describeSplitReason({
    id: firstHard.id,
    result: firstHard,
    hardBlocks: newBlocks,
    lastGreen,
  });
  try {
    process.stdout.write(`${JSON.stringify({ decision: 'block', reason })}\n`);
  } catch {}
  process.exit(0);
})().catch(() => {
  // Fail-open: never let an exception kill the hook.
  try {
    process.exit(0);
  } catch {}
});
NODE

exit 0
