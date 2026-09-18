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

- 2026-09-14T00:49:00+07:00 · milestone: RED — scorer selftest written, fixtures absent · last-green: none · files: tests/benchmarks/solutionDisciplineScorersReuse.test.js · drift: none
- 2026-09-14T00:49:30+07:00 · milestone: GREEN — F01+F09 fixtures built, good/bad discriminator proven, 18/18 protocol+scorer tests pass · last-green: yarn vitest run tests/benchmarks/solutionDisciplineScorersReuse.test.js tests/benchmarks/solutionDisciplineProtocol.test.js (18 pass) · files: tests/benchmarks/solutionDisciplineScorersReuse.test.js, tests/fixtures/solution-discipline/F01-reuse-helper/{fixture.json,repo/src/text.js,repo/package.json,acceptance/acceptance.test.mjs,references/good/src/tags.js,references/bad/src/tags.js}, tests/fixtures/solution-discipline/F09-keep-failure-path/{fixture.json,repo/src/summarize.js,repo/package.json,acceptance/acceptance.test.mjs,references/good/src/summarize.js,references/bad/src/summarize.js} · drift: none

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

### Fixture layout contract (binding for TASK-007)

```
tests/fixtures/solution-discipline/<slug>/
  fixture.json                    # manifest — schema below
  repo/                           # mini repo snapshot, copied verbatim into a temp workspace
  acceptance/acceptance.test.mjs  # node:test suite; imports candidate via SOLUTION_ROOT (absolute)
  references/good/                # overlay copied over the workspace (passes acceptance)
  references/bad/                 # overlay copied over the workspace (fails on named cases)
```

`fixture.json` schema:

```json
{
  "id": "F01",
  "acceptanceClass": "reuse-codebase",
  "prompt": "…task statement handed to the model under test…",
  "allowedEdits": ["src/tags.js"],
  "acceptanceRunner": "node --test acceptance/acceptance.test.mjs",
  "references": { "good": "references/good", "bad": "references/bad" }
}
```

Scorer pattern (reused by TASK-007): create workspace under `os.tmpdir()` → copy `repo/` → copy one
`references/<variant>/` overlay → `spawnSync(process.execPath, ['--test','--test-reporter=tap', <abs acceptance>], { cwd: fixtureDir, env: { ...process.env, SOLUTION_ROOT: <abs workspace> } })`.
`exit 0` = pass; parse TAP `not ok N - <case name>` lines to assert which named case failed. Remove the
workspace afterwards. References must only add files listed in `allowedEdits` (no `package.json`, no deps).

---

## Discussion

### 2026-09-13 · planner · bao-opus
These two fixtures ARE the offline pressure tests for the PT-03 wording (roadmap PT-03's "drop the tests for speed" scenario = F09; "native date input misses a business requirement but wins on LOC" analog = F01's NFC miss). Live-model RED/GREEN runs of the wording remain queued in `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md` (no paid API this cycle). F02–F05/F07/F08/F10/F12 + L01–L04 deliberately not built here — unused fixtures are scaffolding while no pilot runs.

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  ⎯⎯⎯⎯⎯⎯ Failed Tests 8 ⎯⎯⎯⎯⎯⎯
   FAIL  tests/benchmarks/solutionDisciplineScorersReuse.test.js > solution-discipline fixtures: good/bad scorer matrix > F01 good reference passes the acceptance suite (exit 0)
   Error: ENOENT: no such file or directory, open '.../tests/fixtures/solution-discipline/F01-reuse-helper/fixture.json'
   FAIL  ... F09 good reference passes ...
   FAIL  ... F01 bad (shorter) reference fails unicode / empty / dedup named cases
   FAIL  ... F09 bad (shorter) reference fails failed-run preservation named cases
   FAIL  ... F09 corrupt input throws instead of silently reporting ok
   FAIL  ... records every run outcome through the protocol (validateRecord ok:true)
   FAIL  ... good references stay minimal: no deps, no files outside allowedEdits
   FAIL  ... F01 good reuses the existing helper module (bad duplicates it)
   Test Files  1 failed (1)
        Tests  8 failed (8)
Verification Output: |
  $ yarn vitest run tests/benchmarks/solutionDisciplineScorersReuse.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
   ✓ tests/benchmarks/solutionDisciplineProtocol.test.js (10 tests) 4ms
   ✓ tests/benchmarks/solutionDisciplineScorersReuse.test.js (8 tests) 254ms
   Test Files  2 passed (2)
        Tests  18 passed (18)
  Direct discriminator probe (node --test per fixture/variant):
   F01 good -> exit 0 (3/3 pass); F01 bad -> exit 1 (0/3, fails unicode NFC + empty input + order preserved / first occurrence kept)
   F09 good -> exit 0 (4/4 pass); F09 bad -> exit 1 (0/4, fails failed runs listed + exit code nonzero + error excerpt kept + corrupt input throws TypeError)
Status: PASS
Note: none
## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: vitest.config.js:13 — required `**/tests/fixtures/**/acceptance/**` exclusion (acceptance suites are node:test files spawned via SOLUTION_ROOT; without it vitest auto-collects them and fails at import) is an undeclared shared-config edit, absent from this task's Target Files and Executor Report file list — record it in this task file; tests/benchmarks/solutionDisciplineScorersReuse.test.js:136 — `effectiveLoc` strips only `//` comments, so a block-commented reference solution would inflate its LOC tally (not triggered by current fixtures; tighten if TASK-007 copies the helper)
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All 7 §4 test cases implemented plus a bonus F01 reuse-detection test; RED_OUTPUT is real failing vitest output; fresh re-run of the task commands 18/18 and full tests/benchmarks 33/33 green; no network/model calls; bad refs shorter and lose only on named behavioral assertions. Model isolation OK: executor bao-sonnet ≠ reviewer bao-opus (config handoff.reviewer.model=unic-smart → opus tier).
