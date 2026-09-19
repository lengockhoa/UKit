Command: handoff-fullstack
Goal: Run all queued cycles — C27 = CI-201..206 (Code Intel P1 depth), then CI-3xx/DOC groups per INDEX.md queue
Base: main
Phase: review
Cursor: cycle 27 all 3 waves committed (0cb993e, e0f10ba, ffeeac3) — 6/6 tasks pending_review, full suite 2601/2601 green; R4 reviewer agent running
Next: when reviewer returns, apply auto-fix round if changes_requested, else docs sync → archive cycle-27 → next queued cycle (CI-3xx or DOC-2xx)
