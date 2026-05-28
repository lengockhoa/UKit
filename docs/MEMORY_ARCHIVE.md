# Project Memory Archive

Archived entries older than 60 days. For historical reference only.

## Architecture Decisions

- [2026-03-23] Decision: Adopt index-first bugfix workflow (`index:build`, `index:query`, `bug:triage`) before deep doc/source reading. Reason: reduce over-exploration and cut bug MTTR. Do NOT change because: speed gains depend on consistent evidence-first intake and lane switching.
