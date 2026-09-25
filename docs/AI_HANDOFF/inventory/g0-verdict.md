# G0 exit verdict — C56 decision-first-runtime feasibility adjudication

- Cycle: `C56` · Date: `2026-09-24` · Baseline sha: `ce5d17948f49b046f3cd541b75074a866a0c2c22`
- Gate: blueprint `docs/AI_HANDOFF/archive/queued/blueprints/decision-first-runtime/PLAN.md` G0
  (DR-00/DR-01) — adjudicates DR-03, DR-04, DR-06, DR-09 per blueprint §7.
- Verdict vocabulary: `supported_path_found` | `deferred_capability`.
  `supported_path_found` requires ≥1 `tested`/`observed` cell in
  `operation-capabilities.yaml` covering `operation-handle` + `completion-event`
  + `resume-continuation` for one host (FR-007). That precondition is met by
  **omp only** (`tested`/`tested`/`observed`); claude-code and codex do not
  satisfy it (`operation-handle: unknown` on both, `completion-event:
  unsupported` on codex).

| DR | Verdict | Evidence | Rationale |
|---|---|---|---|
| DR-03 | supported_path_found | `docs/AI_HANDOFF/inventory/operation-capabilities.yaml`, `docs/AI_HANDOFF/inventory/operation-capability-matrix.md` | omp live-probed spawn/handle/completion-event/cancel; an opt-in owned-process supervisor has a real host surface on omp. |
| DR-04 | supported_path_found | `docs/AI_HANDOFF/inventory/operation-capabilities.yaml`, `docs/AI_HANDOFF/inventory/owners-inventory.md`, `docs/AI_HANDOFF/inventory/baseline-reconciliation.md` | omp `resume-continuation: observed` plus existing resumable-run/ledger owners give a recovery substrate on local APFS; network-FS stays `unknown`. |
| DR-06 | supported_path_found | `docs/AI_HANDOFF/inventory/operation-capabilities.yaml`, `docs/AI_HANDOFF/inventory/operation-capability-matrix.md` | omp covers handle+event+resume, so a durable continuation can consume host events without routine model polling — the VM's core dependency. |
| DR-09 | supported_path_found | `docs/AI_HANDOFF/benchmark/metric-spec.md`, `docs/AI_HANDOFF/inventory/baseline-reconciliation.md` | Measurement substrate is pre-registered this cycle (metric spec + recorded baseline environment; corpus/runner land via TASK-004), so promotion policy can be evidence-gated rather than assumed. |

## Explicit unknowns (FR-008)

- `claude-code.operation-handle` and `codex.operation-handle` are `unknown` —
  no host-side pollable handle evidenced on either host.
- `codex.completion-event` is `unsupported` (no hook surface per
  `docs/ENGINE_CONFORMANCE`); `codex.cancel-operation` is `unknown`.
- `omp.resume-continuation` and `omp.session-state-across-compact` are
  `observed`, not `tested` — a full respawn/compact probe was not run.
- SMB/network filesystems and non-darwin OSes are untested; all `tested`
  evidence is omp on darwin/arm64 local APFS.

## G0 go/no-go (blueprint §7)

**GO for G1 activation — scoped to the omp host surface.** G0 established a
supported operation-handle/event/resume path on omp (`tested`/`tested`/
`observed`), so the VM branch is not stopped and DR-03/04/06/09 are adjudicated
`supported_path_found` rather than `deferred_capability`. The scope limit is
explicit: claude-code and codex do not meet the handle+event+resume bar, so G1+
work must either target omp first or re-probe those hosts on-host before
claiming multi-host support. `deferred_capability` remains the recorded
fallback for any DR whose G1/G2 fault-injection evidence later fails.
