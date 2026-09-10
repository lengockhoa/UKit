#!/bin/bash
# PreToolUse hook: hard-enforce an absolute context token cap (compact.hardCapTokens,
# default 500000, sized for a 1M window — must stay below the model's real context
# window, so lower it on a 200k/256k model), separate from the
# soft/hard advisory pressure phases in
# compact-threshold.mjs (default soft=150000/hard=240000, which only print a suggestion).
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

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"

INPUT="$INPUT" PROJECT_ROOT="$PROJECT_ROOT" HOOK_DIR="$HOOK_DIR" node <<'NODE'
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const payload = (() => {
  try {
    const parsed = JSON.parse(process.env.INPUT || '');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
})();

const projectRoot = process.env.PROJECT_ROOT;
const hookDir = process.env.HOOK_DIR;
const toolName = payload?.tool_name || '';

// Gate only mutating/costly tools. Everything else (Read, Grep, Glob, TodoWrite, ...)
// stays free so the agent can still respond and tell the user to compact.
// Listed explicitly because the settings.json matcher is a regex ("Edit|Write") that also
// matches NotebookEdit/MultiEdit -- an exact !== comparison would let those slip through
// the gate while still firing the hook.
const GATED_TOOLS = new Set(['Edit', 'Write', 'Bash', 'NotebookEdit', 'MultiEdit']);
if (!GATED_TOOLS.has(toolName)) {
  process.exit(0);
}

function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

// An unfinished handoff run — same cursor file the resume hook and the advisory
// context guard read. `Phase: done` (or no file) means there is nothing in flight.
function readRunCursor() {
  try {
    const text = fs.readFileSync(path.join(projectRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    const runPhase = (text.match(/^Phase:\s*(.+)$/m)?.[1] || '').trim();
    if (!runPhase || /^done$/i.test(runPhase)) return null;
    return {
      phase: runPhase,
      cursor: (text.match(/^Cursor:\s*(.+)$/m)?.[1] || '').trim(),
    };
  } catch {
    return null;
  }
}

(async () => {
  const config = readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'config.json'), {}) || {};
  if (config?.compact?.hardCapBlock === false) {
    process.exit(0);
    return;
  }

  const thresholdModulePath = path.join(hookDir, '..', 'ukit', 'runtime', 'compact-threshold.mjs');
  if (!fs.existsSync(thresholdModulePath)) {
    process.exit(0);
    return;
  }

  const mod = await import(pathToFileURL(thresholdModulePath).href);
  const ledgerModulePath = path.join(hookDir, '..', 'ukit', 'runtime', 'execution-ledger.mjs');
  const ledgerMod = fs.existsSync(ledgerModulePath)
    ? await import(pathToFileURL(ledgerModulePath).href)
    : null;
  const pressurePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'compact-pressure.json');
  const rawState = readJsonSafe(pressurePath, null);

  // A compaction the PreCompact hook missed (SDK/VSCode auto-compact) leaves the tracked
  // counter counting history that was already summarised away — the exact failure that
  // bricks a healthy session at this cap. The transcript's own compact_boundary entries
  // are the reliable record of real compactions, so sync before deciding, and persist the
  // reset so it re-arms exactly once per boundary instead of disabling the gate.
  let state = mod.buildCompactPressureState(rawState, config);
  try {
    const synced = await mod.syncCompactPressureStateWithTranscript(rawState, config, payload.transcript_path);
    if (synced.reset) {
      state = await mod.writeCompactPressureState(projectRoot, synced.state, config);
    }
  } catch {
    state = mod.buildCompactPressureState(rawState, config);
  }
  const thresholds = mod.buildCompactThresholds(config);

  const gracePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'hardcap-grace.json');

  if (state.estimatedTotalTokens < thresholds.hardCapTokens) {
    // Back under the cap — the episode is over, so the next one starts with a full budget.
    fs.rmSync(gracePath, { force: true });
    process.exit(0);
    return;
  }

  const run = readRunCursor();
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
    const graceCalls = Number.isFinite(config?.compact?.hardCapGraceCalls)
      ? config.compact.hardCapGraceCalls
      : 10;
    const prior = readJsonSafe(gracePath, null);
    // Reset only when the estimate actually fell since grace started: that is the signal a
    // real compaction/shed happened. Advancing the cursor alone must NOT top the budget up,
    // otherwise a long run gets unlimited grace and the ceiling stops meaning anything.
    const carried =
      prior && Number.isFinite(prior.startedAtTokens) && state.estimatedTotalTokens >= prior.startedAtTokens
        ? prior
        : { startedAtTokens: state.estimatedTotalTokens, used: 0 };

    if (carried.used < graceCalls) {
      const used = carried.used + 1;
      try {
        fs.mkdirSync(path.dirname(gracePath), { recursive: true });
        fs.writeFileSync(gracePath, JSON.stringify({ ...carried, used }));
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
      process.exit(0);
      return;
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
  process.exit(2);
})().catch((err) => {
  // A logic error here fails OPEN: this is a backstop on top of advisory nudges,
  // not a correctness gate — a broken gate must not brick every session.
  process.stderr.write(`context-hardcap-gate: internal error, failing open: ${err?.message ?? err}\n`);
  process.exit(0);
});
NODE

exit $?
