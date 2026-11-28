# pstack Integration Status

> Updated: 2026-09-23
> Tracking scope: only `docs/pstack/`
> Runtime truth: current UKit source and tests

## Current State

The broad pstack intake has been reduced to seven merge-first streams and twenty incremental milestones. M01–M05 define and evaluate the deterministic core, M06 contains optional experiments, and the user-directed post-core M07 specifies a project-wide UNIC Decision Agent. The controlled-expansion documentation covers all 202 stable named master items plus the separately labeled M07 extension, with contracts, dependencies, file-level surfaces, tests, migration/rollback, and implementation tasks. The 20-milestone program was superseded by the v3 reshape ([`V3_RESHAPE.md`](V3_RESHAPE.md), 2026-09-23); the six-milestone v3 core has shipped across C46–C49 and the program-gate verdict is recorded under Next Action.

The master records pstack snapshot `0.15.2`, observed on 2026-09-21. Astra-Ares was reviewed on 2026-09-22 as a bounded design reference for pre-generation effort/lease decisions, invalidation, application acknowledgement, and ownership; UKit does not depend on or copy its patched-Codex architecture. Every implementation stream must revalidate current upstream and endpoint/host assumptions before adapting behavior.

## Program Board

| Stream | Status | Milestones | Existing owners | Exit evidence |
|---|---|---:|---|---|
| M01 Unified route, rigor, Fast Path | Implemented | 1.1 + 1.2'–1.4' (v3) | execution contracts, task router, runtime config, mirrors | parity, golden classification, Fast Path, escalation tests; `risk=`/`suppress:`/`escalate=`/`limits=` segments live behind stage keys |
| M02 Bug fix and issue implementation | Implemented | 2' playbook policies (v3) | router, triage, resolver, impact, workflow policy | bug-fix + issue-implementation policies shipped (SPEC-playbook-todo, C46) |
| M03 Verification, evidence, conditional design | Implemented | 3.1' typed verdicts (v3) | verification plan, impact, ledger, model/review policy | typed verdicts + patch-id currency shipped (SPEC-typed-verdicts, C46) |
| M04 Continuity and safe learning | Implemented | 4.1 + 4.2 | continuation, ledger, handoff, memory/learning | resumable-run C10 record + ledger/route/reinject wiring (TASK-006/007); learning candidates + delta overlays (TASK-008/009); shipped C52 |
| M05 Evaluation and cross-engine rollout | Implemented | 5.1' + 5.2-rescope (v3) | tests, diagnostics, adapter parity | ceremony delta measured 2026-09-23 (28 cases: suppressed 0→12, elapsedMs 48→31, eligible 3); conformance matrix extended with C52 mechanism rows + promotion evidence (TASK-010) |
| M06 Advanced experiments | Implemented | 6.1 + 6.2 | existing orchestrator and model tiers | deliberation experiments (Arena/Swarm/smart-judge, TASK-011) + bounded dynamic workflow (TASK-012), both disabled-by-default behind experiments.* stage keys; shipped C52 |
| M07 Project-wide UNIC Decision Agent | Implemented | 7.1-7.4 (realized) | decision registry, preflight, lease, shadow evaluator, coverage guard, unic-decision CLI mirror | reinstated by user 2026-09-23 as real Laya API implementation (unic-decision/laya-multilingual via UNIC gateway /v1/chat/completions); src/decision/* + route wiring + coverage guard shipped C52 |

Allowed statuses are `Planned`, `Ready`, `In progress`, `Blocked`, `Implemented`, `Evaluated`, `Deferred`, and `Rejected`. A stream is not `Implemented` until source, installed mirrors, and targeted tests are complete. It is not `Evaluated` until behavior and cost gates pass.

## Locked Consolidation Decisions

- Do not clone pstack commands, skills, packages, or its full subsystem map.
- Use one resolved task route; Adaptive Rigor is a contract dimension, not a second router.
- Merge Fast Path into `tiny-fix`/`local-fix`.
- Merge Ceremony Budget into execution contracts and route policy.
- Merge dynamic escalation into current route/ledger state.
- Treat bug fix and issue implementation as composed policies over current lanes, not a generic playbook engine initially.
- Keep context/impact, verification/evidence, continuation/memory, and model tiers under their existing owners.
- Treat principles as machine-checkable policy metadata where possible, not a new prose engine.
- Keep Arena, Swarm, multi-candidate smart judge, dynamic workflow synthesis, and program orchestration disabled M06 experiments until evaluation proves value.
- Add M07 only after the deterministic M01–M05 core: every enabled lane gets one atomic Decision Agent preflight, and later consequential AI choices use registered checkpoints.
- Let existing owners derive candidates and enforce hard constraints; the Decision Agent cannot invent options or bypass safety, permissions, verification, completion, retry, write-ownership, or release rules.
- Select portable reasoning effort (`low`, `medium`, `high`, `max`) before the cache epoch; change it mid-epoch only through a host-proven native cache-safe update.
- Treat decision leases as bounded optimizations and returned `tool_calls` as final answer data, never executable calls or inputs to a tool-result loop.
- Reject always-on design, agents, TDD, broad verification, or review.

## Documentation Coverage Evidence

| Coverage surface | Current evidence |
|---|---|
| Master inventory | 18,375 lines, 621 level-1 headings, sections 0–614 indexed in `MASTER_INDEX.md` |
| Stable named intake | F001–F130, PB-U01–23, SK-U01–24, SA-U01–02, PR-U01–23 mapped in `TRACEABILITY.md` |
| Contracts | Seventeen additive route/state/evaluation/decision contracts in `CONTRACTS.md` |
| Delivery planning | Twenty milestones in `ROADMAP.md` and milestone DAG in `DEPENDENCY_GRAPH.md` |
| Implementation detail | Source/mirror/test ownership in `IMPLEMENTATION_MAP.md`; task queue in `TASK_BREAKDOWN.md` |
| Quality and safety | Scenario/fault/conformance coverage in `TEST_MATRIX.md`; staged rollback in `MIGRATION_ROLLBACK.md` |
| M07 extension | Normative protocol in `UNIC_DECISION_SPEC.md`, dedicated roadmap in `roadmaps/M07-unic-decision-plane.md`, and post-master traceability kept separate from the 202-row totals |

## Next Action

**Program complete 2026-09-24 (C52).** All seven streams Implemented: v3 core (C46–C49) plus the previously deferred M04.1/M04.2/M05.2-rescope/M06 and a reinstated M07 implemented for real against the UNIC Laya typed-decision API — user decisions 2026-09-23 overrode the keep-deferred program-gate verdict and the decision-table-v2 cut. Stage keys: `decisionPlane.stage` ships `default` (`off` is the kill switch/malformed fallback), `decisionRuntime.*` ships `shadow`; promotion to canary/default requires measured evidence per M05.2-rescope semantics.

**Program-gate verdict (M05.1', measured 2026-09-23):** fresh `node scripts/bench/v3-ceremony.mjs` run — 28 cases; `fastPathOff` suppressed=0, elapsedMs=48; `fastPathOn` suppressed=12, elapsedMs=31; delta suppressed=+12, elapsedMs=−17, fastPathEligibleCount=3 (elapsedMs is timing-noisy across runs; suppressed/eligible are stable). Verdict superseded for deferral purposes by user direction; the measurement remains the baseline for future stage-promotion decisions.

## Update Protocol

When a milestone begins, update this board and its stream specification. Store compact exit evidence here; detailed source history belongs in `docs/WORKLOG.md` under normal project rules. Never duplicate mutable configuration values in this status file.

## C83 — pstack advisor study (2026-09-27)

Cycle C83 produced an evidence-anchored advisor study of pstack mechanisms vs UKit current
source — docs only, no product changes. Deliverables live in `docs/pstack/c82/`:
ground-truth audit, telemetry re-measurement, 13-mechanism gap analysis (10 wire / 2 reuse /
1 fix — zero drop or replace), 23-playbook census (9 adopt / 6 merge / 8 defer / 0 drop),
unified playbook architecture spec (15 work groups), file-ready drafts for all 15 playbooks,
executable backlog (BL-001..BL-032), eval matrix + fixture corpus, integration matrix
(45 cells + runtime edges — zero playbook cells PROVEN LIVE today), and a 6-phase
evidence-gated roadmap (P1 join/router fixes → P2 vertical slice → P3 verification/review
policy → P4 expansion → P5 eval spine → P6 autonomous-run/release). Start reading at
`docs/pstack/c82/ADVISOR_REPORT.md` — its `## Risks and Open Questions` section is the
risks register.
