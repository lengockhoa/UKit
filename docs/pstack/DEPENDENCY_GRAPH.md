# Dependency Graph and Delivery Order

> Superseded by V3_RESHAPE.md (2026-09-23); kept as design reference — milestone status lives in STATUS.md.

> Scope: the seven merge-first streams and twenty milestones in [`ROADMAP.md`](ROADMAP.md).
> Rule: dependencies are behavioral contracts, not permission to create parallel subsystems.

## Program DAG

```mermaid
graph TD
  B0[Current green baseline] --> M011[M01.1 Versioned route contract]
  B0 --> M051[M05.1 Corpus skeleton and baseline]
  M011 --> M012[M01.2 Shadow rigor and ceremony budget]
  M012 --> M013[M01.3 Fast Path enforcement]
  M012 --> M021[M02.1 Capability policy]
  M013 --> M014[M01.4 Evidence-driven escalation]
  M014 --> M021
  M021 --> M022[M02.2 Root-cause bug workflow]
  M021 --> M023[M02.3 Issue implementation workflow]
  M014 --> M031[M03.1 Verification and completion]
  M022 --> M031
  M023 --> M031
  M021 --> M032[M03.2 Precedent and novelty signals]
  M032 --> M033[M03.3 Conditional design and review]
  M031 --> M041[M04.1 Compact resumable state]
  M022 --> M041
  M023 --> M041
  M033 --> M041
  M041 --> M042[M04.2 Candidate learning and overlays]
  M051 --> M052[M05.2 Promotion and cross-engine conformance]
  M013 --> M052
  M014 --> M052
  M031 --> M052
  M033 --> M052
  M041 --> M052
  M042 --> M052
  M052 --> M061[M06.1 Arena, Swarm, judge experiments]
  M052 --> M062[M06.2 Dynamic workflow/program experiment]
  M061 --> M062
  M052 --> M071[M07.1 Decision protocol and preflight contracts]
  M071 --> M072[M07.2 Catalog and shadow preflight]
  M072 --> M073[M07.3 Bounded enforcement]
  M073 --> M074[M07.4 Default coverage and conformance]
  M061 -. promoted choices register .-> M074
  M062 -. promoted choices register .-> M074
```

## Critical Path

The shortest path to direct daily value is M01.1 → M01.2 → M01.3. It delivers a compatible route schema, shadow rigor, reconciled Ceremony Budget, and enforced Fast Path without waiting for workflow composition.

The quality path is M01.4 → M02.1 → M02.2/M02.3 → M03.1. It ensures hidden risk escalates, capabilities are filtered, and bug/issue completion gains proportional proof.

The durability path is M03.1/M03.3 → M04.1 → M04.2. Persistence is deliberately late so unstable vocabulary is not frozen into runtime state.

The promotion path begins at M05.1 in parallel with M01.1, but M05.2 cannot promote defaults until the affected upstream contracts and rollback checks are complete. M07 is the post-core decision path: M05.2 → M07.1 → M07.2 → M07.3 → M07.4. M06 remains downstream of stable evaluation, independent of M07 delivery, and never sits on the default-runtime critical path; any M06 behavior later promoted must register its consequential choices before M07.4 coverage can pass.

## Milestone Dependency Contracts

| Milestone | Hard prerequisites | Inputs consumed | Output contract | Blocks |
|---|---|---|---|---|
| M01.1 | Current routing/contracts green | Existing route, execution mode, continuation fields | Versioned additive route and compact compatibility view | M01.2, M05 adapter fixtures |
| M01.2 | M01.1 | Current scores and all existing budget knobs | Shadow R0–R4, one compiled budget, reason codes | M01.3, M02.1 |
| M01.3 | M01.2 | Shadow classification and budget | R0/R1 suppression and Fast Path enforcement | M01.4, M05 promotion |
| M01.4 | M01.3 | Context/diff/failure/verification receipts | Monotonic transition reducer and plan invalidation | M02 workflows, M03 floors |
| M02.1 | M01.2 + M01.4 | Route evidence, active skills, tool/agent availability | Required/recommended/suppressed capability policy | M02.2, M02.3, M03.3 |
| M02.2 | M02.1 | Triage, context, hypothesis and recovery receipts | Root-cause workflow state and completion policy | M03.1, M04.1 |
| M02.3 | M02.1 | Goal/DoD, analog evidence, route transitions | Incremental issue workflow state | M03.1, M04.1 |
| M03.1 | M01.4 + M02 workflows | Rigor, invariants, artifact/impact evidence | Verification depth and completion predicate | M04.1, M05.2 |
| M03.2 | M02.1 | Analog/context/impact evidence | Precedent, novelty, boundary and competing-design signals | M03.3 |
| M03.3 | M03.1 + M03.2 | Rigor ceiling, novelty and alternatives | D0–D4 policy and finding dispositions | M04.1, M06.1 |
| M04.1 | Stable M01–M03 vocabulary | Route/workflow/receipts/next action | Versioned compact resumable record | M04.2, M05.2, M06.2 |
| M04.2 | M04.1 | Completed outcomes, corrections, suppressions/escalations | Advisory candidates and validated delta overlays | M05.2 |
| M05.1 | Current baseline; schema from M01.1 for final fixtures | Representative repositories and expected labels | Corpus, baseline, evaluator self-tests | M05.2 |
| M05.2 | M01–M04 behavior + M05.1 | Shadow results, adapter outputs, rollback fixtures | Canary/default promotion decision | M06, M07 and default enablement |
| M06.1 | M03.3 + M04.1 + M05.2 | Concrete task class with measured single-agent gap | Deliberation experiment verdict | Optional M06.2 evidence; M07 registration if promoted |
| M06.2 | M04.1 + M05.2; M06.1 where deliberation used | Stable blocks, state, validation and finite recovery | Dynamic/program experiment verdict | M07 registration if promoted; no automatic successor |
| M07.1 | M01–M05 installed, evaluated and rollback-proven | Canonical owners, UNIC endpoint contract, host capability/cache behavior | C13–C16 plus a C17 catalog schema stub, disabled adapter, offline protocol fixtures | M07.2 |
| M07.2 | M07.1 | Consequential-choice inventory and baseline policy | Complete catalog, mandatory shadow preflight, redacted comparisons | M07.3 |
| M07.3 | M07.2 | Calibrated probabilities, host capability maps, lease/cache evidence | Canaried preflight and registered-family enforcement | M07.4 |
| M07.4 | M07.3 | Canary quality/latency/outage evidence and adapter fixtures | Default Decision Agent coverage and CI guard | Post-core completion |

## Safe Parallel Work

| Parallel lanes | Why safe | Serialization boundary |
|---|---|---|
| M01 implementation and M05.1 fixture authoring | Fixtures can target additive contracts and current baseline | Freeze expected schema before merging fixture changes |
| M02.2 bug fixtures and M02.3 issue fixtures | Independent scenario sets | Shared workflow-policy/route files merge serially |
| M03.1 artifact fixtures and M03.2 precedent fixtures | Distinct evidence domains | Router/verification contract edits merge serially |
| M04.1 state fixtures and M05 metric definitions | Read-only contract work | Runtime state owner changes remain single-writer |
| Cross-engine adapter fixtures | Separate temporary install targets | Canonical logical contract changes land first |
| M06 read-only candidates | Isolated fact/design outputs | Judge integration and all mutations are serialized |
| M07 protocol fixtures and M05 evaluation maintenance | Transport fixtures do not change canonical policy | Catalog/owner/config changes merge serially |
| M07 per-host adapter fixtures | Claude/Codex/OMP use isolated temporary targets | Logical contracts and capability maps land first |

No two workers may mutate the same worktree concurrently. Source/template mirrors count as one logical change and must be verified together.

## Entry and Exit Gates

Every milestone starts only after its hard prerequisites are green and current UKit/upstream assumptions are revalidated. Each milestone exits with source edits, installed-mirror parity where applicable, targeted verification, negative-requirement checks, and rollback evidence. A recap, design, or shadow report is not implementation completion.

M01–M04 may ship additive disabled/shadow behavior incrementally. Default behavior changes require the corresponding M05 canary gate. M06 promotion requires a narrowly named task class and measured net gain; otherwise the experiment is removed or stays disabled. M07 starts after the M01–M05 core gate and promotes each decision family independently through off, shadow, canary, and default. No Decision Agent default is allowed before mandatory preflight ordering, deterministic outage fallback, cache-epoch handling, native application acknowledgement, and cross-engine conformance pass.

## Dependency Change Protocol

If implementation reveals an undeclared dependency, add it here before widening scope. If the dependency would require a second router, verifier, ledger, memory store, model map, or handoff system, stop that design and remap it to the canonical owner. If a prerequisite contract changes version, invalidate dependent plans and fixtures but preserve still-valid evidence and completed source changes.
