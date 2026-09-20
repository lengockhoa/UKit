# PLAN — C31: Project-Learning / Self-Improvement phase 1 (SI-101..103 + HK-401)

## §1 Intent

User hired a consultant who produced a self-improvement roadmap spec at
`docs/UKIT_PROJECT_LEARNING_SELF_IMPROVEMENT_ROADMAP_SPEC.md` — **that file
does not exist**. User decision (locked, do not re-ask): **derive the spec
ourselves** from the ukit codebase, stay tightly aligned to ukit, and implement
the phase-1 optimizations. The spec in `docs/AI_HANDOFF/SPEC.md` was therefore
**derived, not read** — built from the research audit
`docs/research/2026-09-20_self-improvement-surface-audit.md` plus direct source
reads. Also locked: fold the already-queued **TASK-223 (HK-401)** into this
cycle; base branch `main`; maxParallelAgents=2; specRequired=true.

## §2 Scope

In scope (4 tasks, 2 waves, max 2 parallel):

- **SI-101** router v2-memory lane — `listMemoryItems` in both route-task.mjs
  copies reads `v2/records.json` so approved conventions can reach routing
  (TASK-224)
- **SI-102** route-outcome join + `ukit metrics` roll-up —
  `src/diagnostics/routeOutcomes.js` + `src/cli/commands/metrics.js` +
  `src/cli/index.js` dispatch (TASK-225)
- **SI-103** failure-pattern mining — `src/diagnostics/failurePatterns.js`,
  advisory artifact `failure-patterns.json`, consumed by metrics via lazy
  import (TASK-226)
- **HK-401** PreToolUse `ask` contract fix (TASK-223 — task file already
  authored; planner completed missing Task Gate sections, no spec change)

Out of scope (roadmap phases 2-4, documented in SPEC §1): feedback labeling,
skill effectiveness metrics, auto-promotion to memory/MEMORY.md, episode
auto-write, retriever weight tuning, `learning.*` config, auto-triggering the
project-learning skill.

## §3 Approach

- **Read-only/advisory phase 1** (SPEC §0.2): new code measures and surfaces;
  it never changes routing, gates, memory writes, or defaults. This keeps a
  self-referential system safe to modify under itself.
- TASK-224 edits `route-task.mjs` then copies it byte-identical to the
  `templates/` mirror — the established standalone-file convention; parity
  tests (`cliAndMirrorSafety`, `packageArtifact`, `indexCoreParity`) enforce.
- TASK-225/TASK-226 run the **same wave** despite a metrics→failurePatterns
  consumer edge: consumption is a lazy `await import()` with degrade-to-`n/a`
  (storeV2Loader precedent), so task-level file sets stay disjoint
  (metrics.js/routeOutcomes.js/index.js vs failurePatterns.js) and ordering
  inside the wave is free.
- `ukit metrics` handles a fresh install (no telemetry dirs) by printing
  zeroed tables and exiting 0 — classifyHang-style never-throw discipline.
- TASK-223 ships as authored; planner added Dependencies / Interfaces /
  Test Files / Verification Commands / Acceptance Criteria sections to satisfy
  the Task Gate (they were absent).
- TASK-223's `bypassPermissions` live probe (test case 6) is an explicit
  decision gate, not a side-check: if the probe shows `ask` is dead
  (auto-approved) under bypassPermissions, the locked fallback is `deny` +
  exit 0 for destructive-command refusals; the recorded verdict is an
  acceptance input and must appear in the task's Progress section.

## §4 Test Plan (TDD — executor writes tests first, RED → GREEN)

| Task | Test file(s) | Coverage shape |
|---|---|---|
| TASK-224 | `tests/handoff/cycle31/route-memory-v2.test.mjs` (new) | unit: v2 record enters `listMemoryItems` pool; snippet `[<type>] text`; edge: malformed records.json → ignored, empty store → v1-only output; boundary: >20 records capped; filter: non-active/expired/other-project excluded |
| TASK-225 | `tests/core/routeOutcomes.test.js` + `tests/cli/metricsCommand.test.js` (new) | unit: join on requestKey, per-mode aggregation, unmatched coverage; edge: missing dirs → zeroed result, malformed ledger skipped; CLI: human table + `--json` parse + exit 0 on empty repo |
| TASK-226 | `tests/core/failurePatterns.test.js` (new) | unit: signature grouping + count + sessions; edge: empty dir → `patterns:[]`, `minCount` filter, single-session signature still reported; artifact write non-fatal on failure |
| TASK-223 | `tests/hooks/permissionDecisionEmit.test.mjs` (new, per task file) | exit-code/stdout matrix per harness marker, e2e block-dangerous under both harness shapes, degraded-payload edge |

Regression net: wave-boundary full `yarn test` (RULES §Test selection).

## §5 Verification Commands

```bash
# per task (narrowed selection — see each task file for exact list):
yarn test tests/handoff/cycle31/route-memory-v2.test.mjs        # 224
yarn test tests/core/routeOutcomes.test.js tests/cli/metricsCommand.test.js  # 225
yarn test tests/core/failurePatterns.test.js                  # 226
yarn test:release-core                                        # 226 narrowed-selection floor
yarn test tests/hooks/                                        # 223
# wave boundary + final:
yarn test
# live smoke (repo has real telemetry):
node bin/ukit metrics && node bin/ukit metrics --json
```

No lint/typecheck script exists in this repo (scripts audited 2026-09-20) —
test + `docs:render:check` are the available static gates.

## §6 Acceptance Criteria

- All 4 tasks pass their own Test Cases + Verification Commands with fresh
  PASS output; reviewer verdict `approved`/`approved_minor` each.
- `ukit metrics` and `ukit metrics --json` run clean on this repo's live
  `.ukit/storage/` and on an empty fixture repo.
- route-task.mjs working copy and `templates/` mirror byte-identical.
- No routing/gate/memory-write behavior change: no diff in router decisions
  or memory store after running metrics/mining (read-only invariant).
- TASK-223 decision-shape matrix verified under both harness semantics
  (Claude exit-0 `ask` honored; omp exit-2 bridge preserved).
- `docs/WORKLOG.md` updated at docs-sync phase.

## §7 Task split (w/ waves)

- Wave 0 (parallel OK): **TASK-223** (hooks cluster) · **TASK-224**
  (route-task.mjs ×2 copies + new test)
- Wave 1 (parallel OK): **TASK-225** (routeOutcomes.js + metrics.js +
  cli/index.js) · **TASK-226** (failurePatterns.js)
- No two same-wave tasks share a file — verified against target lists
  2026-09-20. TASK-226→225 edge is interface-only (lazy import), not a file dep.

## Plan Review Log

- 2026-09-20 planner self-audit: same-wave file check clean; the only
  cross-task coupling is metrics' lazy import of failurePatterns (degrade
  contract mirrors `storeV2Loader.js`). `src/cli/index.js` single-owner (225).
- Chose SI-101/102/103 over alternatives: v2-memory gap and outcome join are
  the audit's two highest-leverage items; failure-pattern mining beats
  skill-effectiveness for phase 1 because its data (exec-ledger receipts)
  already exists and needs no new emitters.
- Spec path: `docs/UKIT_PROJECT_LEARNING_SELF_IMPROVEMENT_ROADMAP_SPEC.md`
  absent → SPEC.md derived in-repo; provenance recorded (SPEC §0.1).


### Round 1 — 2026-09-20 · independent review · verdict: **Issues Found** (minor, non-blocking)

- **SI-ID mismatch:** SPEC labels failure-pattern mining `SI-102b` and metrics
  `SI-102c`; PLAN §2/§7 + header call the same task `SI-103`. Align IDs before
  execution so commit/review traceability doesn't fork.
- **Verification drift:** TASK-226 requires `yarn test:release-core`, which is
  absent from PLAN §5's per-task command list — add it to §5 or drop it.
- **Manual gate unstated:** TASK-223 case 6 (`bypassPermissions` live probe)
  forks fix-plan step 4 (ask vs deny) — make its recorded verdict an explicit
  blocker/acceptance input, not an informal side-check.
- Verified clean: wave file-sets disjoint (223 hooks+templates × 224
  route-task.mjs×2; 225 routeOutcomes+metrics+cli/index.js × 226
  failurePatterns.js); `cli/index.js` single-owner; lazy-import degrade
  contract consistent across SPEC §6 / PLAN §3 / TASK-225↔226 interfaces;
  schemas, caps, and exit-code matrix all testable; non-goals/YAGNI explicit.


### Round 2 — 2026-09-20 · independent re-review · verdict: **Approved**

- All Round-1 findings resolved: SPEC §5/§6 now label the tasks `SI-103`/`SI-102`
  matching PLAN §2/§7; `yarn test:release-core` present in PLAN §5; TASK-223's
  bypassPermissions probe is an explicit decision gate in PLAN §3 + task
  test-case 6/acceptance. Completeness/Consistency/Scope re-verified clean.

## Planner Report

- PLANNER_MODEL: claude-opus-4-6 (unic-smart)
- Date: 2026-09-20 · Cycle: C31 · Base: main
- Tasks: TASK-223 (folded, gate-completed) + TASK-224/225/226 (new, ready)
- Spec: `docs/AI_HANDOFF/SPEC.md` (derived; verified against route-task.mjs
  listMemoryItems lane, execution-ledger.mjs schema, storeV2/records.js,
  storeV2Loader degrade contract, cli/index.js dispatch, tests-map conventions)
- Deviations: metrics consumes failurePatterns cross-task via lazy import to
  keep maxParallelAgents=2 in one wave; TASK-223 test file name fixed as
  `tests/hooks/permissionDecisionEmit.test.mjs` (task file said "extend/NEW").
- PLAN_REVIEW: Approved by claude-opus-4-6 (code-reviewer, Round 2)
