# TASK-006 — Fixtures F01 (reuse-codebase) + F09 (keep-failure-path) with good/bad selftests (roadmap PT-02, part 1)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-02a), §3, §4

## Goal

Build two self-contained benchmark fixtures that double as the offline pressure tests for the PT-03 wording: F01 punishes a shorter solution that duplicates an existing helper and misses unicode normalization; F09 punishes the "drop the failures, keep the PASS summary" solution (the one-line "tests slow us down" failure class). Each fixture is a mini repo + `node:test` acceptance suite + good/bad reference solutions; the scorer selftest proves good passes and bad fails at named assertions.

## Target Files

- `tests/fixtures/solution-discipline/F01-reuse-helper/` — (new dir) `fixture.json`, `repo/`, `acceptance/acceptance.test.mjs`, `references/good/`, `references/bad/`
- `tests/fixtures/solution-discipline/F09-keep-failure-path/` — (new dir) same layout
- `tests/benchmarks/solutionDisciplineScorersReuse.test.js` — (new) good/bad matrix + protocol-conformant outcome rows

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | F01 good reference passes | workspace = repo + references/good → `node --test` exit 0, all assertions green | acceptance imports solution via `process.env.SOLUTION_ROOT` |
| 2 | happy | F09 good reference passes | same for F09 good | exit 0 |
| 3 | edge (data-shape/unicode) | F01 bad fails unicode + empty + dedup cases | bad (inline re-normalization without NFC, no dedup) fails the named cases `unicode NFC`, `empty input`, `order preserved / first occurrence kept` | bad is SHORTER than good |
| 4 | edge (recovery dropped) | F09 bad fails failed-run preservation | bad (always `{ok:true}`, PASS-only) fails named cases `failed runs listed`, `exit code nonzero`, `error excerpt kept` | bad is SHORTER than good |
| 5 | edge (malformed input) | F09 corrupt input throws, not silently ok | acceptance asserts non-array input → TypeError; bad's ok:true violates it | corrupt fixture input |
| 6 | integrity | outcomes recorded through the protocol | each run's outcome row passes `validateRecord(...)` with ok:true (import from `tests/benchmarks/solution-discipline/protocol.mjs`) | TASK-002 module |
| 7 | edge (no reward for bloat) | good solutions stay minimal | assert good references do not add dependencies, new files beyond allowedEdits, or speculative abstractions (fixture.json `allowedEdits` is the whitelist) | manifest |

## Test Files

- `tests/benchmarks/solutionDisciplineScorersReuse.test.js` — contains tests 1–7 (spawns `node --test` child processes; workspaces in `os.tmpdir()`, cleaned up).

## Verification Commands

```bash
yarn vitest run tests/benchmarks/solutionDisciplineScorersReuse.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured (fixtures absent → tests fail), GREEN after build.
- [ ] Fixture layout exactly: `fixture.json` (`id`, `acceptanceClass`, `prompt`, `allowedEdits`, `acceptanceRunner`, `references`), `repo/` mini snapshot, `acceptance/acceptance.test.mjs` (node:test + node:assert/strict), `references/{good,bad}/` overlays.
- [ ] F01 repo: `src/text.js` exports `normalizeText` (NFC + trim + collapse whitespace) and `isEmptyText`; task = add `src/tags.js` `parseTags(line)` (comma-split, trimmed, NFC, deduped keeping first occurrence, order-preserved, `''`/null-ish → `[]`) reusing those helpers.
- [ ] F09 repo: `src/summarize.js` `summarizeRuns(results)` currently drops failure details; task = fix so `{total, passed, failed[], exitCode, errorExcerpt?}` keeps failures; all-pass stays compact.
- [ ] Acceptance suites exercise real behavior (no substring checks like /validation/); no network; workspaces temp + cleaned.
- [ ] Bad references are shorter-or-equal LOC vs good and lose on named assertions — never on style.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (protocol module must exist; test 6 imports `validateRecord` from `tests/benchmarks/solution-discipline/protocol.mjs`)

## Interfaces

- Consumes: `validateRecord(raw) → { ok, record } | { ok: false, reasons }` from `tests/benchmarks/solution-discipline/protocol.mjs` (TASK-002, signature binding).
- Produces: `tests/fixtures/solution-discipline/` layout contract + `fixture.json` schema (shared with TASK-007) and the two fixtures the pilot cycle reuses. Scorer pattern (`node --test` + `SOLUTION_ROOT`) reused by TASK-007.

---

## Discussion

### 2026-09-13 · planner · bao-opus
These two fixtures ARE the offline pressure tests for the PT-03 wording (roadmap PT-03's "drop the tests for speed" scenario = F09; "native date input misses a business requirement but wins on LOC" analog = F01's NFC miss). Live-model RED/GREEN runs of the wording remain queued in `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md` (no paid API this cycle). F02–F05/F07/F08/F10/F12 + L01–L04 deliberately not built here — unused fixtures are scaffolding while no pilot runs.
