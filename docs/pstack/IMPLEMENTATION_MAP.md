# File-by-File Implementation Map

> This map is an implementation forecast, not authorization for broad edits.
> Before each milestone, refresh/query the index and read the exact source to be changed. Source and tests may have evolved since this plan.

## Ownership Rules

Canonical behavior stays in `src/`; shipped mirrors under `templates/` receive only the compact/runtime representation they require. A new helper is allowed only when it removes cohesive duplicated policy and is imported by an existing owner. It may not own separate risk scoring, model mapping, verification, completion, persistence, or configuration.

Changes to templates require manifest/install/parity checks. Changes to package version invoke the repository npm release policy in the same cycle. Documentation work alone does not require a release.

## M01 — Unified Route, Rigor, and Fast Path

| File/surface | Milestones | Planned change | Required verification |
|---|---|---|---|
| `src/core/executionContracts.js` | 1.1–1.4 | Add route/rigor metadata, risk floors, canonical budget dimensions, validation helpers; preserve seven modes and one model-tier map | Execution-contract unit and source/mirror sync |
| `src/index/taskRouting.js` | 1.1–1.4 | Emit versioned route; split cheap preliminary and evidence-enriched resolution inside the same export; compile rigor/budget; enforce Fast Path; consume escalation events | Table-driven routing, informational/no-write-debt, escalation idempotency |
| `src/core/runtimeConfig.js` | 1.2–1.4 | Reconcile current contract/context/subagent/advisor/escalation knobs into canonical configurable inputs and flags `off/shadow/canary/default` | Config schema/default/override tests; no duplicate authority |
| `src/index/resolveContext.js` | 1.3–1.4 | Respect context ceiling; emit bounded shared/precedent evidence that can escalate | Resolver budget and hidden-shared-edge fixtures |
| `src/index/impactContext.js` and impact catalog | 1.4 | Return structured impact receipts/reason codes without becoming a second route | Impact and route transition tests |
| `templates/.claude/ukit/index/route-task.mjs` | 1.1–1.4 | Shipped compact route/rigor/budget/escalation fields and runtime enforcement needed by installed projects | Source/template fingerprint and temporary-install smoke |
| Route/CLI consumers such as `src/cli/commands/indexTools.js` | 1.1–1.2 | Render new fields additively; keep old output compatibility where promised | CLI snapshot/contract tests |
| `tests/index/taskRouting.test.js` | 1.1–1.4 | Golden English/Vietnamese route, risk-floor, Fast Path, hidden-risk and replay cases | Targeted Vitest |
| `tests/consistency/executionContractSync.test.js` and mapping consistency suites | 1.1–1.4 | Lock canonical tables, compact fields and role neutrality | Consistency suite |
| Runtime-config tests | 1.2 | Prove one resolved value per budget dimension and migration of overlapping knobs | Targeted config suite |

Potential helper: `src/index/routePolicy.js` only if pure validation/reducer logic makes `taskRouting.js` unmaintainable. It remains private to the router and cannot expose an independent routing entry point.

## M02 — Capability Policy and Daily Workflows

| File/surface | Milestones | Planned change | Required verification |
|---|---|---|---|
| `src/index/taskRouting.js` | 2.1–2.3 | Compile capability decisions; attach workflow ID/phase; route bug and issue transitions through existing lanes | Route/capability/workflow fixtures |
| `src/index/routeCatalog.js` and shipped `route-catalog.mjs` | 2.1 | Normalize overlapping skill/agent/review candidates into capability IDs and predicates | Catalog parity, active-set cap, suppression reasons |
| `src/bug/triageBug.js` | 2.2 | Return reproducibility/root-cause evidence usable by workflow state | Triage deterministic/non-reproducible cases |
| `src/index/resolveContext.js` | 2.2–2.3 | Supply bounded discriminating context and established analog candidates | Context relevance and budget tests |
| Existing impact modules | 2.2–2.3 | Widen only when source evidence requires it | Shared/local scenario tests |
| Current execution ledger runtime | 2.2 | Record hypothesis/recovery/evidence references; keep canonical retry threshold | Ledger/recovery/failure tests |
| Current skills/agent policy and definitions | 2.1 | Consume capability policy; do not grow default active skill set | Routing/agent decision tests |
| `tests/index/taskRouting.test.js`, bug triage tests | 2.1–2.3 | Capability, bug class, issue scope and negative-ceremony matrices | Targeted Vitest |

Potential helper: `src/index/workflowPolicies.js` may hold static block/transition definitions shared by bug and issue workflows. It must consume route, verification and completion contracts rather than replace them.

## M03 — Verification, Evidence, and Conditional Design

| File/surface | Milestones | Planned change | Required verification |
|---|---|---|---|
| `src/index/verificationPlan.js` | 3.1 | Add depth, evidence classes, artifact checks, fallback/escalation conditions | `tests/index/verificationPlan.test.js` and artifact matrix |
| `src/core/executionContracts.js` | 3.1, 3.3 | Compile evidence requirements/review depth metadata without duplicating planner logic | Contract and completion consistency |
| Current ledger/completion runtime | 3.1, 3.3 | Evaluate predicate freshness and review-finding dispositions | Ledger completion and stale-receipt tests |
| `src/index/resolveContext.js` | 3.2 | Emit precedent confidence and bounded no-precedent semantics | Analog confidence/index-unavailable cases |
| `src/index/impactContext.js` / impact catalog | 3.2 | Emit new boundary/interface/state/persistence/cross-engine signals | Impact tests |
| `src/index/taskRouting.js` | 3.2–3.3 | Select actual D0–D4 depth within rigor ceiling; activate challenge/review conditionally | Design-depth and vague-keyword negative cases |
| Existing architect/reviewer/model/subagent policy | 3.3 | Reuse roles for D1/D2 and focused review; keep fan-out disabled pending M06 | Agent policy and no-Arena tests |
| `templates/.claude/ukit/index/verify-context.mjs`, `post-edit-verify.mjs`, `route-task.mjs` | 3.1–3.3 where consumed | Carry compact verification/evidence/design decisions needed in installed runtime | Temporary-install behavior/parity |
| `tests/index/verificationPlan.test.js`, `impactContext.test.js`, ledger tests | 3.1–3.3 | Artifact, precedent, design and finding-disposition matrices | Targeted + consistency suites |

Potential helpers: an evidence-class constants module or completion-predicate validator is acceptable only under the existing planner/ledger ownership.

## M04 — Continuity and Safe Learning

| File/surface | Milestones | Planned change | Required verification |
|---|---|---|---|
| `templates/.claude/ukit/runtime/execution-ledger.mjs` | 4.1 | Persist versioned compact route/workflow/evidence/escalation references; support freshness and old reader | Ledger, concurrency, drain/commit race tests |
| `templates/.claude/ukit/runtime/stop-coordinator.mjs` | 4.1 | Evaluate remaining completion from new compact state; remain sole stop owner | Stop/liveness/no-premature-completion tests |
| `templates/.claude/ukit/runtime/reinject-context.mjs` and compact runtime | 4.1 | Reinject only verified facts, decisions, active hypotheses and next action | Compaction/resume context-size tests |
| `templates/.claude/ukit/runtime/task-watchdog.mjs` | 4.1 | Consume progress/next-action state without synchronous I/O or second retry loop | Deadline and no-progress tests |
| `src/core/memory/store.js`, `storeV2.js`, records/migration/hygiene | 4.2 | Store observations/candidates and approved delta metadata using existing APIs | Memory V2, migration, hygiene, scope tests |
| `src/learning/patternProposals.js`, `tuning.js` | 4.2 | Generate advisory conditional proposals from repeated evidence; no auto-application | Proposal recurrence/conflict tests |
| `src/core/runtimeConfig.js` | 4.1–4.2 | Version/size/redaction/feature flags; preserve current storage namespace | Config compatibility tests |
| Memory CLI/status surfaces | 4.2 | Explain proposal evidence/conflicts and approved overlay state | CLI tests |
| Existing handoff/session hooks and adapter mirrors | 4.1 | Consume one compact contract across engines | Handoff and adapter parity tests |

No new user-home tree is introduced in M04.2. Cross-project user scope requires a separate evidence-backed proposal.

## M05 — Evaluation and Rollout

| File/surface | Milestones | Planned change | Required verification |
|---|---|---|---|
| `tests/fixtures/` or current fixture convention | 5.1 | Add small repositories/tasks labeled by rigor, risk, workflow and artifact | Fixture collection self-test |
| `tests/index/` | 5.1 | Route/capability/verification behavioral corpus | Targeted evaluator runs |
| `tests/integration/`, `tests/liveness/`, `tests/hooks/` | 5.1–5.2 | Hidden risk, continuation, fault injection, runtime and race cases | Bounded CI lanes |
| `tests/consistency/` | 5.2 | Logical policy and source/template/adapter conformance | Consistency suite |
| Existing diagnostics/status commands | 5.1–5.2 | Redacted shadow differences, counters, stage/rollback state | Snapshot/redaction tests |
| Install/package smoke infrastructure | 5.2 | Install into temporary Claude/Codex/OMP-like targets and invoke shipped helpers | Pack dry-run/install smoke when release applies |
| `vitest.config.js` only if required | 5.1 | Ensure new fixtures/tests are collected; avoid broad config churn | Intentional broken-test collection check |

A new evaluator helper is allowed only for shared fixture loading/comparison. It is not a standalone benchmark service.

## M06 — Advanced Experiments

| File/surface | Milestones | Planned change | Required verification |
|---|---|---|---|
| Existing orchestration/subagent decision policy | 6.1 | Add disabled Arena/Swarm/judge modes with strict activation and fan-out bounds | Zero-call R0–R2, independence and timeout cases |
| Existing agent definitions | 6.1 | Define bounded candidate/fact/judge output contracts using stable tiers | Output normalization and role conformance |
| Existing worktree/repo maintenance | 6.1–6.2 | Enforce ownership, isolation and serialized integration | Dirty/conflict/concurrent-writer tests |
| `workflowPolicies` helper if created | 6.2 | Expose stable known blocks to experimental validator | Graph validation and no-invented-tool tests |
| Existing continuation/ledger | 6.2 | Store program task graph references and finite progress, not a new database | Resume/fault/no-progress tests |
| M05 evaluator | 6.1–6.2 | Compare to strongest stable single-agent/static workflow | Net-value scorecards and removal gate |

Experiment files should be deletable with flags off and without migration of stable route/workflow state.

## Documentation and Tracking Surfaces

`docs/pstack/STATUS.md` tracks milestone state and compact exit evidence. `docs/WORKLOG.md` records significant implementation cycles. `TRACEABILITY.md` changes only when concept decisions/destinations change. `CONTRACTS.md`, this map, `TEST_MATRIX.md`, and `MIGRATION_ROLLBACK.md` are updated whenever implementation reveals a changed contract, source owner, verification class, or rollback boundary.
