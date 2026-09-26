Command: handoff-fullstack (fix cycle)
Goal: Fix all 23 bugs from REPORT-C80-bug-sweep.md, then ship (push → release → npm publish).
Base: main
Phase: done
Cursor: C80 fix cycle complete — 23/23 bugs fixed, 3.0.12 published (3.0.11 staged-limbo republish), parity verified
Next: none
ExitPredicate: all(index:all-done, git:pushed, release:published, npm:published, versions:parity)
QuietScans: 2/2
