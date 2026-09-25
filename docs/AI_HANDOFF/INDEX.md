# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded
-->

Cycle: C79 — second-sweep: 22 confirmed bugs + 4 stale-test findings, 17 file-disjoint tasks, one wave (all Dependencies: none).

|ID|Title|Priority|Size|Status|Owner|Reviewer|File|
|---|---|---|---|---|---|---|---|
|TASK-C78 | C78 crash-bug sweep — 24 bugs, 15/15 approved, 2 fix rounds, shipped 3.0.9 | - | - | done | - | devin/swe-2 | archive/cycle-78/ |
|TASK-001 | memory: no-op restore wipe + promote valid_until + D8/loader repins | critical | M | approved_minor | - | devin/swe-2 | tasks/TASK-001.md |
|TASK-002 | agentRuntime: pre-journal continuation check + append lock + ENOENT-scoped replay | high | M | approved | - | devin/swe-2 | tasks/TASK-002.md |
|TASK-003 | token: touch-write guard to twins + locked cache RMW | high | M | approved | - | devin/swe-2 | tasks/TASK-003.md |
|TASK-004 | output-compression mirror: persistRawOutput EACCES guard | high | S | approved | - | devin/swe-2 | tasks/TASK-004.md |
|TASK-005 | index: safeItems impact lane + EXCLUDED_DIR_NAMES hint gate | high | M | approved | - | devin/swe-2 | tasks/TASK-005.md |
|TASK-006 | bin/ukit: per-subcommand watchdog (update=10min) | high | S | pending_review | - | - | tasks/TASK-006.md |
|TASK-007 | block-dangerous: bounded async realpath under deadline | medium | M | approved | - | devin/swe-2 | tasks/TASK-007.md |
|TASK-008 | auto-prune-bash: fail-closed shared async-lock | medium | M | changes_requested | - | devin/swe-2 | tasks/TASK-008.md |
|TASK-009 | route-task: guard advisory writes + top-level catch | medium | M | approved | - | devin/swe-2 | tasks/TASK-009.md |
|TASK-010 | metadata: serialize install.json RMW | medium | M | approved_minor | - | devin/swe-2 | tasks/TASK-010.md |
|TASK-011 | JSONL sidecars: locked receipts + retriever telemetry | medium | M | approved_minor | - | devin/swe-2 | tasks/TASK-011.md |
|TASK-012 | freshness: NUL-safe git porcelain parsing | medium | S | approved | - | devin/swe-2 | tasks/TASK-012.md |
|TASK-013 | instructionRenderer: fence-aware + lenient overlays | medium | M | approved_minor | - | devin/swe-2 | tasks/TASK-013.md |
|TASK-014 | fileOps + resumable-run: atomic EXDEV copy-up publish | low | M | approved | devin/swe-2 | 2026-09-25 | tasks/TASK-014.md |
|TASK-015 | async-lock: reap orphaned reclaim dirs | low | S | pending_review | - | - | tasks/TASK-015.md |
|TASK-016 | memory-canary: spawn timeout+SIGKILL | low | S | approved | - | devin/swe-2 | tasks/TASK-016.md |
|TASK-017 | packageVersion: semver-lag repin for config version | low | S | approved | devin/swe-2 | devin/swe-2 | tasks/TASK-017.md |

Updated: 2026-09-25 (C79 planned — 17 tasks ready, wave 1 = all)
