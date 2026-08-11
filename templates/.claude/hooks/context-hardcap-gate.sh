#!/bin/bash
# PreToolUse hook: hard-enforce an absolute context token cap (compact.hardCapTokens,
# default 160000 — must stay below the model's real context window), separate from the
# soft/hard advisory pressure phases in
# compact-threshold.mjs (default soft=50000/hard=80000, which only print a suggestion).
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
  const pressurePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'compact-pressure.json');
  const rawState = readJsonSafe(pressurePath, null);
  const state = mod.buildCompactPressureState(rawState, config);
  const thresholds = mod.buildCompactThresholds(config);

  if (state.estimatedTotalTokens < thresholds.hardCapTokens) {
    process.exit(0);
    return;
  }

  const lines = [
    `BLOCKED (context hard cap): estimated context ~${state.estimatedTotalTokens} tokens >= hard cap ${thresholds.hardCapTokens}.`,
    'This is an absolute ceiling (compact.hardCapTokens), separate from the soft/hard advisory phases — those were apparently not followed.',
    `Edit/Write/Bash refused (tool_name=${toolName}) until real compaction happens.`,
    'Remedy (any one): run /compact, or start a new session (SessionStart resets the counter), or delete .ukit/storage/cache/compact-pressure.json.',
    'Do not work around this by summarizing inline and continuing, and do not reach for a non-gated write tool.',
  ];
  process.stderr.write(`${lines.join('\n')}\n`);
  process.exit(2);
})().catch((err) => {
  // Unlike vision-gate.sh, a logic error here fails OPEN: this is a backstop on top of
  // advisory nudges, not a correctness gate — a broken gate must not brick every session.
  process.stderr.write(`context-hardcap-gate: internal error, failing open: ${err?.message ?? err}\n`);
  process.exit(0);
});
NODE

exit $?
