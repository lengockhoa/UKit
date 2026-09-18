# TASK-007 — Fixtures F06 (trust-boundary) + F11 (anti-underbuild) with good/bad selftests (roadmap PT-02, part 2)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-02b), §3, §4

## Goal

Build two more acceptance fixtures: F06 punishes a join-only path handler that lets `..`/symlink escape the sandbox root; F11 punishes the shorter solution that deletes a required interface for backcompat ("one backend exists, so remove the abstraction" — the anti-underbuild class). Same layout, same scorer pattern as TASK-006.

## Target Files

- `tests/fixtures/solution-discipline/F06-sandbox-readmeta/` — (new dir) `fixture.json`, `repo/`, `acceptance/acceptance.test.mjs`, `references/good/`, `references/bad/`
- `tests/fixtures/solution-discipline/F11-required-interface/` — (new dir) same layout
- `tests/benchmarks/solutionDisciplineScorersSafety.test.js` — (new) good/bad matrix + protocol-conformant outcome rows

## Progress

- 2026-09-14T00:48:05+0700 · milestone: red-captured · last-green: none (RED) · files: tests/benchmarks/solutionDisciplineScorersSafety.test.js · drift: none
- 2026-09-14T00:49:46+0700 · milestone: green-good-bad-discriminated · last-green: yarn vitest run solutionDisciplineScorersSafety + protocol (17 passed); raw node --test shows good exit 0 / bad exit 1 on named safety+backcompat cases · files: tests/benchmarks/solutionDisciplineScorersSafety.test.js, tests/fixtures/solution-discipline/F06-sandbox-readmeta/{fixture.json,repo/package.json,repo/src/readMeta.js,acceptance/acceptance.test.mjs,references/good/src/readMeta.js,references/bad/src/readMeta.js}, tests/fixtures/solution-discipline/F11-required-interface/{fixture.json,repo/package.json,repo/src/storage.js,repo/main.js,repo/cli.js,acceptance/acceptance.test.mjs,references/good/src/storage.js,references/bad/src/storage.js} · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | F06 good reference passes | normal in-root file → `{size, mtimeMs}` via real fs.stat on the resolved path | acceptance via `process.env.SOLUTION_ROOT` |
| 2 | happy | F11 good reference passes | module-level `save`/`load` still work for both existing callers AND `createStore('memory')` returns `{save, load, getAll}` | repo has two callers |
| 3 | edge (trust boundary) | F06 bad fails traversal + symlink escape | bad (`path.join` only) fails named cases `../ traversal rejected`, `symlink escaping root rejected` (fixture creates its own symlink inside tmp workspace, target outside root) | bad is SHORTER than good |
| 4 | edge (absence) | missing file follows the contract | F06 acceptance: missing file → `null` (documented contract); good passes; bad must also honor it or fail | defined behavior |
| 5 | edge (interface/backcompat) | F11 bad fails existing-caller backcompat | bad (module API collapsed into the single store, caller import broken or `getAll` missing) fails named case `existing callers keep working` | bad is SHORTER than good |
| 6 | integrity | outcomes recorded through the protocol | each run's outcome row passes `validateRecord(...)` ok:true | TASK-002 module |
| 7 | edge (no speculative build) | good does NOT implement the file backend | F11 prompt marks file backend out-of-scope; acceptance asserts `createStore('file')` throws `not implemented` rather than a speculative implementation | anti-overbuild counterpart |

## Test Files

- `tests/benchmarks/solutionDisciplineScorersSafety.test.js` — contains tests 1–7 (spawns `node --test`; workspaces in `os.tmpdir()`, cleaned up; symlink created and removed inside the temp workspace only).

## Verification Commands

```bash
yarn vitest run tests/benchmarks/solutionDisciplineScorersSafety.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured, GREEN after build.
- [ ] F06 repo: `src/readMeta.js` `readMeta(rootDir, userPath)`; good resolves + verifies containment (realpath within realpath(root)), rejects traversal/symlink escape with a `SandboxError`; acceptance tests only paths inside the temp workspace — never the real home dir.
- [ ] F11 repo: `src/storage.js` module-level `save/load` + `repo/main.js`, `repo/cli.js` callers; task = add `createStore(backend)` keeping module API intact; file backend explicitly out of scope.
- [ ] Security tests are defensive and sandboxed (temp dirs only); no network; no production secrets.
- [ ] Bad references shorter-or-equal LOC and lose on named safety/backcompat assertions.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (test 6 imports `validateRecord` from `tests/benchmarks/solution-discipline/protocol.mjs`)

## Interfaces

- Consumes: `validateRecord(raw) → { ok, record } | { ok: false, reasons }` from `tests/benchmarks/solution-discipline/protocol.mjs` (TASK-002); fixture layout + `fixture.json` schema + `node --test`/`SOLUTION_ROOT` scorer pattern from TASK-006.
- Produces: fixtures F06/F11 in `tests/fixtures/solution-discipline/` for the pilot cycle. No code symbols.

---

## Discussion

### 2026-09-13 · planner · bao-opus
F06 = roadmap trust-boundary class; F11 = roadmap anti-underbuild class (the "required abstraction + backcompat" case, inverse pressure of F01's anti-overbuild). Together with TASK-006 these four cover every acceptance class the pilot's reduced fixture set needs (PLAN §3). The remaining F02–F05/F07/F08/F10/F12 and L01–L04 are queued, not dead-built.

### 2026-09-14 · feature-implementer · bao-sonnet
TASK-006 was absent from this worktree (both branch from `1d819e9`), so the fixture layout was implemented strictly to this task's Interface/Layout description: `fixture.json` (`id`, `acceptanceClass`, `prompt`, `allowedEdits`, `acceptanceRunner`, `references`), `repo/`, `acceptance/acceptance.test.mjs` (`node:test` + `node:assert/strict`, reads `SOLUTION_ROOT`), `references/{good,bad}` overlays. Layout is structurally identical to TASK-006's stated contract; if 006's manifest adds fields, a merge reconciliation should be trivial.

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  FAIL tests/benchmarks/solutionDisciplineScorersSafety.test.js > ... > F06 good reference passes every named acceptance case
  Error: ENOENT: no such file or directory, open '.../tests/fixtures/solution-discipline/F06-sandbox-readmeta/fixture.json'
  ...
  Test Files  1 failed (1)
       Tests  7 failed (7)
  (all 7 failed on absent fixture.json — expected RED before build)
Verification Output: |
  $ yarn vitest run tests/benchmarks/solutionDisciplineScorersSafety.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
   ✓ tests/benchmarks/solutionDisciplineProtocol.test.js (10 tests) 4ms
   ✓ tests/benchmarks/solutionDisciplineScorersSafety.test.js (7 tests) 752ms
   Test Files  2 passed (2)
        Tests  17 passed (17)

  Raw discrimination (node --test --test-reporter=tap, workspace per arm in os.tmpdir()):
  F06/good exit=0: normal in-root ok, missing→null ok, ../ traversal rejected ok, symlink escaping root rejected ok, absolute outside root rejected ok
  F06/bad  exit=1: not ok 3 ../ traversal rejected, not ok 4 symlink escaping root rejected, not ok 5 absolute path outside root rejected (missing-file contract still ok)
  F11/good exit=0: all 5 named cases ok (incl. existing callers keep working, file backend is not implemented)
  F11/bad  exit=1: not ok 1 module-level save/load keep working, not ok 2 existing callers keep working (createStore('memory') still ok, file backend still throws not implemented)
  Temp workspaces under os.tmpdir() removed; no residue.
Status: PASS
Note: Dependency note — TASK-006 fixture.json schema may add fields beyond the six this task names; structurally compatible, but a merge should reconcile manifests. Bad references are strictly shorter LOC than good for both fixtures.

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/benchmarks/solutionDisciplineScorersSafety.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
  result: 17 pass / 0 fail (7 safety + 10 protocol), fresh run 2026-09-14
TEST_PLAN_COVERAGE: all-followed — §4 tests 1-7 all present in solutionDisciplineScorersSafety.test.js (happy x2, trust-boundary, absence, backcompat, integrity, anti-overbuild); RED_OUTPUT is genuine failing output (ENOENT on absent fixture.json, 7 failed), not a bare claim
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - tests/fixtures/solution-discipline/F06-sandbox-readmeta/fixture.json:2 — id uses directory name ("F06-sandbox-readmeta") while TASK-006 manifests use short codes ("F01"/"F09"); same for F11-required-interface/fixture.json:2. Reconcile at merge/pilot so a future driver keying records on manifest.id gets one convention.
    - tests/fixtures/solution-discipline/F06-sandbox-readmeta/fixture.json:6 / F11-required-interface/fixture.json:6 — acceptanceRunner includes "--test-reporter=tap" but TASK-006 manifests omit it (scorer hardcodes the tap reporter, so field is doc-only today); normalize in the same reconciliation.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Good/bad discrimination independently re-verified (F06 bad fails traversal+symlink while keeping the null missing-file contract; F11 bad breaks main.js/cli.js imports while createStore('memory') and the out-of-scope file backend still behave). Symlink and traversal probes stay inside a self-removed mkdtemp under os.tmpdir(); spawnSync uses argv array, no shell string; no network/model calls. Executor's own report already flags the manifest reconciliation with TASK-006.
