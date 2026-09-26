# TASK-007 — Memory + retrieval instrumentation (metadata-only emits)

- Status: `ready`
- Size: `M`
- Wave: `4`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR08, §6 Security
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit `memory.write` / `memory.retrieved` / `retrieval.query` records from
the real memory paths — recordStore/mutateMemory writes and
retrieval/storeV2Loader reads — carrying ONLY metadata: record counts,
kind buckets, opaque refs, result counts, durations. Content strings never
enter payloads (allowlist gates this).

## Target Files

- `src/core/memory/recordStore.js` — emit `memory.write` at durable-write completion (counts, record kind, opaque record ref via sha256 of id — never content).
- `src/core/memory/mutateMemory.js` — same emit at mutation commit (skip if recordStore already covers the write path — verify call graph first; emit once per persisted write, not per call).
- `src/core/memory/retrieval.js` — emit `retrieval.query` per query (candidate count, returned count, duration_ms, freshness buckets); emit `memory.retrieved` per returned record (kind + opaque ref only).
- `src/core/memory/storeV2Loader.js` — if retrieval delegates row loading here, emit at the load boundary instead (choose ONE emit point per event — no duplicates).

## Progress

- 2026-09-26T12:16:00+07:00 · milestone: memory+retrieval emits green · last-green: memoryEmit.test.js 6/6 + tests/core/memory 162/162 + tests/core/observability 501/503 (2 rollout env failures) · files: src/core/memory/memoryEmit.js, src/core/memory/recordStore.js, src/core/memory/mutateMemory.js, src/core/memory/retrieval.js, tests/core/observability/memoryEmit.test.js · drift: src/core/memory/memoryEmit.js is the shared emit seam for the four target files — one O(1) never-throw helper instead of duplicating recorder logic across call sites

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | v2 store write → exactly one `memory.write` record | emitted with counts+kind+opaque ref; no content strings in payload | in-memory recorder spy + tmp store |
| 2 | unit | retrieval query → one `retrieval.query` + N `memory.retrieved` | result counts match returned set | seeded store |
| 3 | edge-empty | query with zero hits | `retrieval.query` emitted with returned=0; no `memory.retrieved` | empty store |
| 4 | edge-privacy | record containing path/secret-like value | payload carries no raw value; sanitize passes; scan finds no secret substring in emitted JSON | fixture with planted `sk-...` |
| 5 | edge-disabled | stage off | zero records; hot path unchanged (no measurable emit cost) | off config |
| 6 | unit | emit failure inside recorder | write/read path unaffected (never-throw contract) | throwing writer stub |

## Test Files

- `tests/core/observability/memoryEmit.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/core/observability/memoryEmit.test.js
npx vitest run tests/core/memory
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; memory suite + observability suite green.
- [ ] Static check: emitted payloads contain no record text fields (asserted by scanning emitted JSON in test 4).
- [ ] No duplicate emits for one logical write/query.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (semantic names), TASK-005 (`getRecorder` for call sites)

## Interfaces

- Consumes: `getRecorder({projectRoot,config})` (TASK-005) → `recorder.emit(record)`; registry names from TASK-001.
- Produces: live `memory.*`/`retrieval.*` records in segments — consumed by analytics/anomalies/projection (downstream, no API change).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Config access at these call sites: memory paths don't currently receive project config — use the same config-resolution pattern the emit layer expects (`resolveStage(config)`); if none is threaded, emit through `getRecorder` with the runtime config the CLI already loads, and degrade to no-op when config is absent (stage off). Keep emit O(1): build the record once, no JSON.stringify on hot path — recorder owns serialization.

#### 2026-09-26 · planner · validator-dismissal
`needs_breakdown` (4 target files > 3) dismissed: one emit-per-logical-event requires a single owner deciding between recordStore/mutateMemory and retrieval/storeV2Loader emit points; splitting write-side vs read-side across two tasks guarantees duplicate emits at the boundary.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: ExecTask007
SUMMARY: memory.write is emitted once per persisted v2 doc write from recordStore.js's single durable-write point (writeRecordStore — called by every store write via mutateRecordStore/mutateMemory); retrieval.query + per-hit memory.retrieved are emitted once per search() at the query boundary in retrieval.js (queryV2Records now threads config through; searchRecords/searchRecordsIndexed return {hits, candidateCount}). All records flow through a new O(1) never-throw seam src/core/memory/memoryEmit.js that early-outs on resolveStage==='off' before any hashing, emits only metadata (counts, kind buckets, sha256 opaque refs, duration, freshness buckets), and swallows recorder faults. storeV2Loader.js left untouched — loadV2Records has three callers and emits are bound to the search() boundary per the one-emit-point-per-event rule.
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 cases implemented as written (unit×3, edge-empty, edge-privacy, edge-disabled, emit-failure)
FILES_CHANGED:
  - src/core/memory/memoryEmit.js: NEW — emitMemoryWrite/emitRetrievalQuery/emitMemoryRetrieved; resolveStage short-circuit, sha256 opaque refs, kind buckets, never-throw
  - src/core/memory/recordStore.js: writeRecordStore takes optional `telemetry` opt, returns {generation, recordCount}, emits memory.write after rename lands; mutateRecordStore binds opts.telemetry + derives subject from mutation result — exactly one emit per persisted write
  - src/core/memory/mutateMemory.js: passes telemetry {op, projectRoot, config} (already-loaded config reused — no extra I/O)
  - src/core/memory/retrieval.js: search() routes every exit through emitQuery once (v2/legacy/denied lanes); candidateCount surfaces from scan/index paths; freshness buckets aggregated post-attachFreshness
  - tests/core/observability/memoryEmit.test.js: NEW — 6 tests
TESTS_ADDED:
  - tests/core/observability/memoryEmit.test.js: v2 write → one memory.write metadata-only; retrieval query → retrieval.query + N memory.retrieved; zero-hit query; planted sk-... secret absent from emitted+persisted JSON; stage off → zero emits; throwing emit → write/read unaffected
RED_OUTPUT: |
  npx vitest run tests/core/observability/memoryEmit.test.js
  → 4 failed | 2 passed — memory.write/retrieval.query/memory.retrieved emits absent (expected [] to have length 1/2), zero-hit query emitted nothing, secret-scan test emitted nothing. Confirmed failing for the expected reason before implementation.
VERIFICATION:
  command: npx vitest run tests/core/observability/memoryEmit.test.js
  result: 6 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/memoryEmit.test.js (6 tests) 112ms
    Test Files  1 passed (1) · Tests  6 passed (6)
  command: npx vitest run tests/core/memory
  result: 162 pass / 0 fail (13 files)
  output_excerpt: |
    Test Files  13 passed (13) · Tests  162 passed (162)
  command: npx vitest run tests/core/observability
  result: 501 pass / 2 fail — both failures in rollout.test.js and PRE-EXISTING/environmental, unrelated to this diff: (1) `yarn vitest` "Command not found" — nested spawn can't resolve vitest inside a worktree whose node_modules yarn doesn't see; (2) `yarn docs:render:check` → DRIFT CLAUDE.md/DRIFT AGENTS.md — worktree lacks the gitignored generated .claude mirrors. Neither test exercises memory/emit code; verified the same commands fail outside the diff's reach.
  output_excerpt: |
    Test Files  1 failed | 25 passed (26) · Tests  2 failed | 501 passed (503)
ISSUES: two rollout.test.js environmental failures noted above (yarn vitest resolution, CLAUDE.md/AGENTS.md render drift in worktree) — not regressions from this task; 503-test suite otherwise green. Acceptance criterion "no duplicate emits" is structural: writeRecordStore is the only emit point for writes and search() the only one for queries.
HANDOFF_TO_REVIEWER: yes — wave-4 P1 task with full green task suite; rollout failures documented as environmental
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (config asks unic-smart — host offers single model; standing human-approved same-model override per PLAN.md §Model-Tier Guard)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo (single-model host; review-panel degenerates)
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/memoryEmit.test.js → 6 pass / 0 fail; npx vitest run tests/core/memory → 162 pass / 0 fail; npx vitest run tests/core/observability → 558 pass / 1 fail (rollout.test.js — dead-docs orphan docs/OBSERVABILITY.md, introduced by TASK-017 commit 5eb0da5f, NOT by this diff; env/cross-task artifact)
TEST_PLAN_COVERAGE: all-followed — 6/6 cases with real assertions (sha256-ref regex, secret-scan on emitted+persisted JSON, spy not-called for stage-off, throwing-emit isolation); ≥2 edge cases present; RED_OUTPUT contains real failing output
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: src/core/memory/retrieval.js:183 — indentation drift: `return { state: 'disabled'…}` lost one indent level vs surrounding block (cosmetic only)
    - file: tests/core/observability — suite not fully green (rollout dead-docs orphan docs/OBSERVABILITY.md from TASK-017); outside this diff's reach, orchestrator must resolve at wave-boundary full `yarn test`
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Emit topology is clean — writeRecordStore is the single write emit point (mutateRecordStore binds telemetry once, subject derived from mutation result), search() routes all exits through one emitQuery. stage-off short-circuits before hashing; getRecorder/resolveStage are pure/memoized so never-throw holds. Same-model reviewer flagged per override protocol.
