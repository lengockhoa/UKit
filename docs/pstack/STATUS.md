# pstack Integration Status

> Updated: 2026-09-22
> Tracking scope: only `docs/pstack/`
> Runtime source of truth: current UKit source and tests

## Current State

Research intake is complete enough to plan. Compatibility analysis and the merge-first target architecture are complete. No runtime implementation from these roadmaps has started.

The current upstream pstack repository could not be freshly fetched during the architecture session because the web tool returned a model/backend availability error. The master records snapshot version `0.15.2`, observed `2026-09-21`. Every implementation roadmap therefore carries a mandatory upstream-revalidation entry gate; no phase may assume that snapshot is current.

## Program Board

| ID | Status | Dependencies | Deliverable | Exit evidence |
|---|---|---|---|---|
| R01 | Ready | Current baseline | Resolved route contract | Contract, parity, regression tests |
| R02 | Planned | R01 | R0-R4 + ceremony budget + Fast Path | Golden route and latency/ceremony fixtures |
| R03 | Planned | R02 | Dynamic escalation | Transition and cache invalidation tests |
| R04 | Planned | R02 | Capability activation/suppression | Predicate and reason-code fixtures |
| R05 | Planned | R03, R04 | Bug-fix workflow | Bug scenario matrix |
| R06 | Planned | R03, R04 | Issue workflow | Issue scope matrix |
| R07 | Planned | R05, R06 | Verification/completion proof | Artifact and completion-gate tests |
| R08 | Planned | R07 | Impact/design rigor | Novelty/precedent/design fixtures |
| R09 | Planned | R05-R08 | Resumable workflow state | Compaction/handoff recovery tests |
| R10 | Planned | R09 | Candidate learning/overlays | Promotion/conflict/scope tests |
| R11 | Planned/continuous | Metrics from all stages | Evaluation and rollout gates | Baseline comparison + adapter conformance |
| R12 | Deferred experiment | R08, R09, R11 | Advanced autonomy modes | Measured gain or explicit rejection |

Allowed statuses are `Planned`, `Ready`, `In progress`, `Blocked`, `Implemented`, `Evaluated`, `Deferred`, and `Rejected`. A roadmap is not `Implemented` until its source, installed mirrors, and targeted tests are complete. It is not `Evaluated` until its behavioral and cost gates pass.

## Decisions Locked by This Architecture Pass

- UKit will not clone pstack commands, skills, or packages one-to-one.
- Adaptive Rigor runs before optional skill/playbook activation but remains part of one resolved route pipeline.
- Execution mode and rigor are separate fields in one route object.
- Ceremony Budget is a ceiling, not a required step count.
- Fast Path is the strengthened `tiny-fix`/`local-fix` behavior, not a parallel runtime.
- Runtime evidence may escalate a task monotonically; the task is not restarted.
- Optional expensive capabilities must provide activation evidence or be explicitly suppressed.
- Bug fix and issue implementation are the first composed workflows.
- Verification, impact, model tiers, evidence, memory, and handoff extend existing owners.
- Arena, Swarm, smart judge, workflow synthesis, program orchestration, shipping automation, and broad user-scope storage are not defaults.

## Next Action

Implement R01 only after revalidating current source/index and current upstream concepts. Keep changes additive, extend canonical execution-contract ownership first, and establish compatibility fixtures before R02 changes default routing.

## Update Protocol

When a roadmap begins, update its row, add the implementation branch/commit reference if available, and record only compact exit evidence here. Detailed implementation notes belong in that roadmap file and significant source changes belong in `docs/WORKLOG.md` under the normal project rule. Do not duplicate source constants or mutable configuration values in this status file.
