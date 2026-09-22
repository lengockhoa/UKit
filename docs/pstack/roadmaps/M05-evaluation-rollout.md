# M05 — Evaluation & Cross-Engine Rollout

## Objective and User Value

Prove that merged capabilities improve engineering outcomes without making normal work slower, costlier, or more confusing, and preserve the same stable behavior contracts across Claude, Codex, and OMP.

## Existing Owner and Baseline

UKit uses Vitest unit/integration/consistency suites, golden routing fixtures, adapter mirrors, diagnostics, and source/index tests. Existing durable decisions require provider-neutral model roles and parity checks for canonical contract mirrors.

M05 extends those tests and diagnostics. It does not build a separate benchmark product or depend on provider-reported metrics that are unavailable.

## Scope

M05 defines a behavioral corpus, baseline measurements, route and outcome metrics, shadow/canary promotion, cross-engine conformance, fault injection for escalation/continuity, and removal criteria for unsuccessful capabilities.

Measurement primitives are added during M01-M04. M05 is the integrated promotion gate.

## Entry Gate

At least M01 route schema exists so fixtures have stable outputs. Every earlier milestone contributes tests and receipts. Current package tests are green before baseline capture. Evaluation data excludes sensitive prompts/content.

## Evaluation Dimensions

### Quality

Measure correct route/mutability, rigor appropriateness, hidden-risk escalation, root-cause identification, implementation completeness, relevant verification, completion-claim validity, review precision, resume fidelity, and human correction rate.

### Efficiency

Measure workflow transitions, context pulls/bytes or estimated tokens, tool calls, subagents, smart calls, verification commands, wall-clock class, and duplicated work. Missing usage telemetry is `unknown`, never zero.

### Safety and reliability

Measure false Fast Path, missed shared/security/schema risk, stale receipt acceptance, infinite/no-progress recovery, state race, secret leakage, adapter drift, and unsafe parallel mutation.

## Behavioral Corpus

The corpus should use small synthetic repositories and stable fixtures where possible. It includes:

- R0 cosmetic/label/constant changes with explicit targets.
- R1 bounded local fixes with related tests.
- R2 normal features and deterministic bugs.
- R3 shared runtime, source-template mirrors, cross-engine, and broad impact work.
- R4 security, destructive migration, breaking contract, and critical release cases.
- Hidden-risk cases that begin local and reveal shared use.
- Informational questions and delivery-only requests with no mutation debt.
- UI/runtime/package/migration artifact proof cases.
- Interrupted and compacted runs.
- English and Vietnamese prompt variants.
- Negative requirements such as no Arena for coverage and no completion from build alone.

Fixtures assert decisions and required evidence, not exact prose.

## Baseline and Comparison

Capture current pre-enforcement behavior for route, context, verification, active skills, tool/subagent use, and completion. Compare each milestone in shadow mode against baseline and expected labels. Quality is a floor; efficiency optimizations cannot pass by weakening required proof.

Suggested promotion conditions are expressed as project-owned test thresholds rather than numbers copied into docs. They must include zero critical safety misses, bounded false escalation, no material R0/R1 ceremony regression, improved or non-regressed completion quality, and acceptable human-correction/latency cost. Exact thresholds are chosen from observed baseline and committed in test/config owners.

## Cross-Engine Conformance

The same logical fixture produces equivalent intent, execution mode, rigor, capability policy, required evidence, model role, escalation, and completion semantics across adapters. Syntax and host capabilities may differ, but policy cannot branch on provider/model identity.

Role conformance covers `lite`, `code`, `smart`, and orthogonal `vision`; OMP mappings remain role-based. Unsupported tools produce explicit capability fallback or blocker rather than a different hidden policy.

## Shadow and Canary Rollout

A feature progresses through `off -> shadow -> canary -> default`. Shadow computes decisions without affecting execution. Canary enables bounded task classes or explicit config. Promotion requires the stage’s behavioral and efficiency gates. Rollback is one configuration/version boundary and preserves readable state.

Telemetry stores reason codes, counts, outcome classes, and timings only. It does not store secrets, full prompts, or source content. Local telemetry remains clearly distinguished from provider cache/usage data.

## Fault Injection

Test index unavailable/stale, missing project scripts, tool absence, targeted verification failure, repeated failed fixes, unexpectedly wide diff, corrupt run state, lock contention, hook deadline, subagent failure, adapter capability mismatch, and source change during continuation. The expected result is safe escalation, explicit degraded behavior, or a genuine blocker—not silent success.

## Non-Functional Requirements

The corpus is deterministic enough for CI, bounded in runtime, and split into targeted versus broader release lanes. Test assertions follow canonical config/constants rather than duplicating mutable values. Evaluation tooling is project-local, offline by default, and does not fetch upstream during normal tests.

## Source and Test Surfaces

Use existing `tests/index`, `tests/consistency`, `tests/integration`, `tests/liveness`, runtime/hook suites, and fixture conventions. Add focused evaluation helpers only when shared setup warrants them. `vitest.config.js` collection rules must be verified so new tests actually run.

## Implementation Slices

### 5.1 Corpus and metrics

Define fixture schema and expected decision/evidence labels, capture baseline, add R0-R4 and negative-requirement sets, instrument compact operation counts, and add fault cases. Keep targeted subsets fast enough for milestone development.

### 5.2 Promotion and conformance

Add shadow diff reports, canary gates, adapter behavior fixtures, state compatibility tests, rollback tests, and integrated scorecard. Establish removal/defer criteria when an experiment does not beat simpler behavior.

## Verification Plan

Verify the evaluator itself with intentionally broken routes, missing usage, irrelevant green tests, and false completion. Confirm all fixture files are collected by the normal test command. Run targeted subsets per milestone and the integrated suite before default promotion or release.

For adapters, install into temporary projects and invoke shipped helpers/config parsing rather than testing only source copies. Package dry-run and install smoke become release evidence when the package version changes.

## Acceptance Criteria

- A baseline exists before default behavior changes.
- R0/R1 tasks do not gain unjustified ceremony.
- Seeded hidden risk reliably escalates.
- R2-R4 outcomes meet quality and evidence floors.
- Missing telemetry is reported as unknown.
- All supported adapters satisfy the same role/policy contracts.
- Shadow/canary rollback is tested.
- Sensitive content is absent from telemetry.
- Failed experiments can be removed rather than becoming permanent surface area.

## Rollout and Rollback

Evaluation itself ships incrementally with each milestone. Defaults change only after shadow and canary evidence. Rollback disables the feature flag and reads prior-compatible state. If a release bumps version, follow the mandatory npm dry-run, publish, and registry-version equality policy in the same cycle.

## Risks

Synthetic fixtures may overfit; include regressions drawn from real UKit failure classes while keeping data safe. Wall-clock tests can be flaky; prefer operation counts and broad latency classes, reserving timing assertions for bounded diagnostics. Cross-engine tests may accidentally assert host syntax rather than policy; separate logical contract fixtures from adapter rendering checks.

## Companion Implementation References

Use [`../CONTRACTS.md`](../CONTRACTS.md) for C12 evaluation fixtures/results; [`../IMPLEMENTATION_MAP.md`](../IMPLEMENTATION_MAP.md) for M05 test, diagnostic, and adapter owners; [`../TEST_MATRIX.md`](../TEST_MATRIX.md) for benchmark, fault, and conformance gates; [`../MIGRATION_ROLLBACK.md`](../MIGRATION_ROLLBACK.md) for off/shadow/canary/default promotion; and [`../TASK_BREAKDOWN.md`](../TASK_BREAKDOWN.md) for M05.1-M05.2 tasks. Ordering and prerequisites are authoritative in [`../DEPENDENCY_GRAPH.md`](../DEPENDENCY_GRAPH.md).

## Deferred

Large external benchmark infrastructure, provider cost dashboards, and cross-project telemetry aggregation are deferred. M06 experiments must use this framework rather than inventing their own success criteria.
