### Round 2 — 2026-10-07 · unic-opus (modules 5 and 6)
Status: Approved
- M5 stale lock: MODULE05-SPEC.md:18 records {pid,token,ts}; reclaim only if pid dead (ESRCH) AND ts older than 30000ms, removes only that exact dir; EPERM/live/partial/doubt never stolen, timeout returns appended:false decision-log-lock-timeout. TASK-013 case 6 covers dead+stale reclaim and fresh-dead/live not reclaimed. Sufficient.
- M5 corrupt diagnostic: SPEC:12 and TASK-012 case 5 name pendingDiagnostics[{sha,code:"pending-marker-corrupt"}] plus exact stderr line; bytes retained. Sufficient.
- M6: SPEC:13/25 and TASK-017 case 3 compare tag peeled commit and GH targetCommitish to RELEASE_COMMIT recorded before tagging; HEAD informational. 017 targets list render outputs (line 16). Sufficient.
- Minor (non-blocking): when the tag already exists, GitHub may report targetCommitish as a branch name (main), not a SHA; executor should treat tagName + peeled tag commit as authoritative and targetCommitish as branch-or-SHA.
