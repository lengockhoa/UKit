Command: handoff-fullstack
Goal: Implement playbook backlog phase 4 — BL-019..BL-026 (measured-reliability tier selection + 7 playbook end-to-end adopters: feature-implementation, refactor, performance, runtime-forensics, session-pickup, verification, skill-evaluation); product code allowed.
Base: main
Phase: implement
Cursor: waves 1+2 merged (T-019/021/023/024/025/026/020); routefp-v3 test-replica drift fixed (C85-018 fields, installPipeline 140/140); wave 3 = T-022 in flight
Next: wave-3 copy-back → review batches (2/agent) → fix round → finalize/archive
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
