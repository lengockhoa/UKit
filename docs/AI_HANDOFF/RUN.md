Command: handoff-fullstack
Goal: Build UKit Data Foundation & Flight Recorder — local-first execution telemetry (trace/span/event semantics, bounded recorder, privacy, support folder, analytics, optimization KB) per the attached architecture document.
Base: main
Phase: R2
Cursor: reviews in flight over diff f31e959b..HEAD — TASK-016 approved; TASK-017 changes_requested (register docs/OBSERVABILITY.md in manifests/documentation.yaml — dead-docs orphan breaking docContracts live-repo test + release:verify chain); TASK-018 release pending
Next: continue R2–R4 batched reviews; then TASK-017 fix round (registry entry) before TASK-018
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
