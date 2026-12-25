# Changelog

All notable changes to UKit are documented here.

## 5.2.88 - 2026-12-26

### Fixes
- **A refused verification names its reason**: when the command prints a long line before its last one, `ukit mission verify` keeps the last line whole instead of cutting it off, and does not show warnings printed after it in its place.
- **Linux: a running job stays running after the clock is set**: job, controller, analysis and lock records take the start time of a process from `/proc` (also on Alpine), so a clock change no longer makes a live process look like another one. Older job, controller and analysis records are read as unknown, never as ended; older lock records are checked as before.
- **Background calibration leaves nothing in the temp folder**: when it runs out of time or is cancelled, it waits until its test processes have ended before it removes its copy of the project.
- **Starting Vitest no longer makes unchanged tests run again**: the short-lived copy Vite writes next to its configuration (`vitest.config.js.timestamp-….mjs`) is not counted as a change of the project any more. When two runs overlapped it could make every test required and leave a finished run without reusable results.
- **`/ukit:ci-check` no longer takes an old run for the new one**: right after the start, an earlier run of the branch could be stored as the started run when other branches had filled the list of recent runs. `status` then reported the result of another commit.

## 5.2.87 - 2026-12-25

### Fixes
- **Code search without an index**: on a machine with ripgrep installed, a search that matches nothing answers with 0 results instead of an error.

Entries for 1.0.0 through 5.2.86 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
