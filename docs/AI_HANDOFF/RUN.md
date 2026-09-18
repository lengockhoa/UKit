Command: handoff-fullstack
Goal: Re-audit all of UKit on the current patch — debug and fix every system-hang/freeze/silent-idle defect incl. silently-blocking hooks (must announce), ≥10 bugs with concrete root causes, precise fixes, ship new patch with fewest bugs possible.
Base: main
Phase: 3
Cursor: wave-1 audits done (committed c007389); BUGS-2.6.4.md = 25 confirmed (A=7 B=11 C=4 D=3), 6 suspects; wave-3 batch-1 running: TASK-065 (lane A) + TASK-066 (lane B, holds hardcap-gate/skill-router/completion-gate/config grants)
Next: collect 065/066 → batch-2 fixes TASK-067 (lane C) + TASK-068 (lane D, incl. C22-05 tests/handoff assertion) → TASK-069 regression gate → R1-R4 reviews → TASK-070 release 2.6.4
QuietScans: 0/2
