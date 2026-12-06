# UKit v5 — acceptance matrix

Source of intent: the owner's master (`.ukit/storage/v5/master-r1.md`, sha256 `9d9333c1…8545f`, mission journal P-1059 with
full side file). One row per requirement. **Status** is only `verified` with evidence on the named candidate; `partial` =
some observable result verified, gap listed; `open` = no delivered behaviour yet. Baseline facts come from the T01
inventory (2026-12-06, base `d89aed24` = 4.0.1).

Release split (Sol R-52f38ada): **pre-publish gates** (authorize publication) — exact-candidate `yarn release:verify`
PASS, independent review APPROVED, `npm publish --dry-run`, migration/rollback from the real predecessor on a fixture.
**Post-publish proof** (closes V5-11) — npm/GitHub/git parity, `verify-release.mjs --post-publish`, clean registry
install + `ukit update` from the predecessor in a disposable consumer, native loads without a Rust toolchain.

| ID | Status | Delivered / evidence | Gap (observed, with source) | Next task |
|---|---|---|---|---|
| V5-01 intact master intake | partial | `17192651`, `e6dda876`: full redacted text in `<mission>/prompts/P-n.txt` (0600, sha256-verified, `readPromptText`); graph extraction, recall, Sol plan/final/advise use it; clipped prompts say how much is unseen; tamper → visibly clipped. Tests: `tests/mission/journal.test.js`, `tests/mission/hooks.test.js` (700-sentence master, tail req extracted), `tests/hooks/solAdvisor.test.js`. persistGraph batch: 22.3 s → 35 ms. | Requirement spans (offsets into the source) not recorded; explicit-file master (`--master <file>`) path not yet bound to the same artifact; redacted ≠ verbatim original (secrets removed by design — documented, Sol R-ec8cf82d). | T03b spans + file intake |
| V5-02 one Goal at first dispatch | partial | `272f4537`: `mission/goal.mjs` — PreToolUse Agent/Task (Claude + omp `task`) activates one goal per session main task under the mission lock; every dispatch/`dispatch.end` linked; background dispatch → plan job ended by task-notification; STOP refuses job (journal-checked); `ukit mission status` prints the goal line. Tests: `tests/mission/goal.test.js` (8). Goal read on real mission (14,886 events): 85 ms. | Codex has no tool hooks (dispatches not captured); Sol/long commands not yet attached as goal work; reads scan all events (needs cached fold, T05b); goal close on completion not wired. | T05b |
| V5-03 / V5-14 Auto Decision | open | `decision-accept.mjs` applies only `route.intent-kind.v1`, opt-in, one prompt late. | 24 registry keys `rolloutStage:'off'`; no equivalence detector for owner choice. | T08 |
| V5-04 primary + 8 subagents | partial | `2fc64d95`: `orchestration.maxConcurrentSubagents` (default 8, clamp 1..8); goal.mjs counts running dispatches under the mission lock (stale >6h ignored); 9th concurrent Agent/Task denied with an English reason (Claude PreToolUse deny, omp via bridge exit 2). `handoff.maxParallelAgents` never exceeds it. Tests: `tests/mission/dispatchCap.test.js` (11), configDocsSync 26/26. | Codex: no hook, no enforcement; integration of cumulative results not yet checked by a closure step (T21); omp `tasks[]` batches counted per call. | T10b |
| V5-05 lane/effort per assignment | partial | `2fc64d95`: each dispatch records lane/effort/requestedTier from existing `routeTask`+`resolveModelTier` on the assignment text; smart-lane assignment sent to a lower tier gets an advisory; dispatch.end records observed vs requested model when the host exposes it. | Advisory only (no automatic model selection); omp batch tasks not laned individually. | T09b |
| V5-06 Playbooks drive work | partial | 19 playbooks, injection `skill-router.sh:731`. | Reply contracts never checked; verdict only for feature-implementation. | T11 |
| V5-07 Sol via Codex plugin | partial | Sol sees full master (V5-01). | Steering revisions / candidate binding unchanged from 4.0.1. | T12 |
| V5-08 durable identity/jobs | partial | `mission plan job/intent/receipt/reconcile` CLI. | No hook writes job.start/end; notifications don't end mission jobs. | T06 |
| V5-09 STOP whole task | partial | `0c837d87`: one truth — PreToolUse gate ORs route-state marker with the mission journal (`missionOwnerStopFor`, 15 ms on real mission); only an explicit order lifts STOP (question/prohibition keep it, router + journal share `keepsOwnerStop`); STOP writes a trusted checkpoint, marks goal stopped and running dispatches stop-requested and names them to the agent (TaskStop); stop-requested background jobs end `cancelled`; resume settles leftovers. Tests: `tests/mission/ownerStopTask.test.js` (11), mission+hooks 293/293. | UKit cannot kill host-owned subagents itself (agent instructed); bare "ok" lifts STOP (existing classifier behaviour); router keep-path not directly unit-tested. | T21 closure |
| V5-10 reconcile vs whole master | open | — | No closure check over master requirements. | T21 |
| V5-11 update + npm delivery | open | Release tooling exists (4.0.x). | v5 not built; split pre/post publish above. | T20, T22 |
| V5-12 measured speed | open | Benchmarks exist: `scripts/native/bench-e2e.mjs`, `scripts/bench/*`. | No end-to-end completion benchmark; baseline must be captured before changing measured paths (T02). | T02 |
| V5-13 Lean Code | open | Candidates: `src/core/{taskBudgetValidator,reviewPanelAggregate,handoffDocValidator}.js`, `agentRuntime/runtimeSupport.js`, `qualityComparison.js`, `observability/evaluation/experimentPlan.js`, `src/index/contextPack.js`, `memory/recordIndex.js` (tests-only importers). | Verify each before deletion. | T19 |
| V5-16 Rust first-class | partial | 8 prebuilt targets, discover/hash/grep/strip. | No CI `cargo test`; install reports missing `packageRoot` as generic `error`. | T16 |
| V5-17 memory + index | open | BM25 recall, freshness. | No persisted memory index; `recordIndex` unused. | T13 |
| V5-18 source index | partial | Incremental refresh, Rust on discover/hash/grep. | `index-core.mjs` 6.9k lines; parse/symbols JS. | T14 |
| V5-19 telemetry | open | Recorder + hook latency. | No production `startSpan` caller; records group as `untraced`. | T17 |
| V5-20 language policy | open | — | No English-operating rule; no single normalization call; Vietnamese final report not enforced. | T04 |
| V5-15 scope/speed | process | Enforced by this matrix and the plan. | — | — |
