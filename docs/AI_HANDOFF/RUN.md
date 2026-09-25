Command: handoff-fullstack
Goal: Execute data-foundation W0 G0 slice (DF-00/01 inventory/baseline): source SHA + memory W0 shared dataset → reader/writer/host capability map, synthetic golden traces, metric definitions/baseline, threat model, ADRs; evidence-only, no runtime enablement.
Base: main
Phase: P2.5
Cursor: P2 planning done — canonical SPEC/PLAN written; TASK-001 (inventory/capability/threat-model/ADRs/glossary) + TASK-002 (metric defs + golden traces + baseline + consistency test) ready, single wave W1 (≤2 parallel); harness verified green at 4e5dcdef.
Next: Phase 3 — spawn executors for TASK-001 ∥ TASK-002
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
