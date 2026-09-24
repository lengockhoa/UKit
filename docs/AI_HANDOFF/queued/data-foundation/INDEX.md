# Data Foundation planning index — NOT the active handoff INDEX

> 2026-09-24 · All rows `queued_blueprint`; no executor may claim `ready` here. `docs/AI_HANDOFF/INDEX.md` and `RUN.md` remain owned by C53. IDs below are design labels; assign canonical TASK IDs and exact implementation interfaces after C53 source rebase and RULES task gate.

| ID | Gate | Focus | Depends on | Priority | Blueprint |
|---|---|---|---|---|---|
| DF-00 | G0 | Source/host capability inventory + roadmap/ownership ADR | C53 closed | P0 | [task](tasks/DF-00.md) |
| DF-01 | G0 | Synthetic benchmark corpus, metric definitions, baseline | DF-00, memory W0 coordination | P0 | [task](tasks/DF-01.md) |
| DF-02 | G1 | Semantic schema/version/reason registry + fixture validation | DF-00/01 | P0 | [task](tasks/DF-02.md) |
| DF-03 | G1 | Privacy threat model, allowlist/redaction and test corpus | DF-00/02 | P0 | [task](tasks/DF-03.md) |
| DF-04 | G2 | Bounded recorder/adapter and observable lifecycle | DF-02/03 | P0 | [task](tasks/DF-04.md) |
| DF-05 | G2 | Crash recovery, rotation, retention, completeness | DF-04 | P0 | [task](tasks/DF-05.md) |
| DF-06 | G3 | Rebuildable analytics, critical path, storage ADR | DF-05 | P1 | [task](tasks/DF-06.md) |
| DF-07 | G3 | Existing-owner adapters, context/resource provenance, digest | DF-04/06 | P1 | [task](tasks/DF-07.md) |
| DF-08 | G4 | Documents resolver, ownership, safe support projector | DF-03/05/07; memory W1 identity gate | P0 | [task](tasks/DF-08.md) |
| DF-09 | G4 | Portable bundle, privacy/UX, hostile import safety | DF-08 | P0 | [task](tasks/DF-09.md) |
| DF-10 | G5 | Fingerprints/anomalies/opportunity ranking | DF-06/07 | P1 | [task](tasks/DF-10.md) |
| DF-11 | G5 | Outcomes, golden corpus, replay + quality guardrails | DF-01/07/10 | P1 | [task](tasks/DF-11.md) |
| DF-12 | G6 | Optimization KB, offline AI evaluator, experiments | DF-09/10/11 | P2 | [task](tasks/DF-12.md) |
| DF-13 | G6 | Cross-engine canary, rollback, privacy/perf/release gates | DF-08/09/11/12 | P0 | [task](tasks/DF-13.md) |

No wave/cycle source mutation in this queued state. G0–G4 deliver a useful, bounded support foundation; G5–G6 close the improvement loop. Advancement is evidence-gated, not time- or task-count-limited. Optional SQLite/AI/adaptive policies are experimental branches, never prerequisites for G4 support. Some dependencies may be split into separate cycles without claiming the entire program `done`.
