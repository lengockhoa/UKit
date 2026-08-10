#!/bin/bash
# SessionStart hook: zero the compact pressure tracker at the start of every session.
#
# compact-pressure.json is a single per-project file whose sessionTokens counter only ever
# accumulates (see registerPromptPressure/registerOutputPressure in compact-threshold.mjs).
# Without this reset it sums every prompt and every command output across the entire
# lifetime of the project, so it eventually crosses compact.hardCapTokens and permanently
# blocks Edit/Write/Bash in every future session -- even when actual context is tiny.
# That is a deadlock: the gate blocks Bash, so the documented remedies (ukit install,
# ukit doctor) cannot run, and compaction never fires because real context is small.
#
# Resetting here makes the counter measure THIS session only, which is what the hard cap
# is actually trying to approximate. It also gives the gate a guaranteed escape hatch:
# restarting the session always clears a stuck gate, with no manual file surgery.
#
# Always exits 0 -- a failure here must never prevent a session from starting.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
PRESSURE_FILE="$PROJECT_ROOT/.ukit/storage/cache/compact-pressure.json"

if [ -f "$PRESSURE_FILE" ]; then
  rm -f "$PRESSURE_FILE" 2>/dev/null || true
fi

exit 0
