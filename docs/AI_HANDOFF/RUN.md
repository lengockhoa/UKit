Command: handoff-fullstack
Goal: Fix all remaining items in docs/AI_REPORT/2026-09-20-PERFORMANCE.md (P3 record-execution dedupe, P4 block-dangerous in-proc scanner, P5 hook proliferation budget, P6 outer-timeout invariant), test, review, archive report.
Base: main
Phase: P1
Cursor: watchdog armed (98399b75); report read — P1/P2/P6-partial already fixed (C39); OPEN = P3 (matcher-group dedupe decision), P4 (in-proc scanner ~89ms/call), P5 (hot-path hook budget), P6 (hardcoded outer timeout invariant)
Next: Phase 0 sweep → P1 lite read → P2 handoff-planner
