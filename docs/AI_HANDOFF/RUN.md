Command: handoff-fullstack
Goal: Re-audit all of UKit on the 2.6.4 patch — debug and fix every system-hang/freeze/silent-idle defect incl. silently-blocking hooks (must announce), ≥10 bugs with concrete root causes, precise fixes, ship new patch with fewest bugs possible.
Base: main
Phase: I3
Cursor: wave-3 — 077+078 merged (13/15 rows fixed; A 5/5, B 8/8 incl. C23-08 stall-breaker); 079 lane-C running (C23-11,14; bin/ukit + src/core edits in flight); 080 cancelled_superseded
Next: collect 079 → merge → TASK-081 regression gate (yarn test + liveness + release-core + artifact + §8 sweep + parity + async re-census + C22 re-verify) → TASK-082 release 2.6.5
QuietScans: 0/2
