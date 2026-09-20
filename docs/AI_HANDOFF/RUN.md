Command: handoff-fullstack
Goal: Find and fix all causes of AI "standing still" mid-task (stalls, unwanted approve/confirm prompts in YOLO, silent API waits) across hooks and runtime; add user-facing waiting/error reporting.
Base: main
Phase: P2
Cursor: P1 lite-model context read done — INDEX empty, ACTIVE cleared, hook surface mapped
Next: P2 handoff-planner writes SPEC.md, PLAN.md, TASK files, INDEX, ACTIVE
QuietScans: 0/2
