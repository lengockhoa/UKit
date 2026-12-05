#!/bin/bash
# completion-gate.sh — retired UKit v4 compatibility shim (neutral Stop observer).
#
# UKit v4 removed the completion-blocking Stop subsystem: ending a turn is allowed
# and never certifies or refuses task completion. Fresh installs register nothing
# on Stop. This file exists only so a pre-v4 settings registration that still
# points here (settings.local.json, a stale copy, an interrupted update) settles
# the turn normally instead of failing on a missing script.
#
# Contract: read nothing (stdin untouched), import nothing, exit 0 with empty stdout.
# No decision, reason, additionalContext, continue, stderr or child process.
#
# Removal criteria: delete this shim (and its manifest entry) once a stable v4
# release has shipped the `ukit update` legacy-Stop registration cleanup for at
# least one minor version.

exit 0
