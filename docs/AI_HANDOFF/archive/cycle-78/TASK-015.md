# TASK-015 — decision-coverage.mjs: guard scan reads + main() catch

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-022
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Bare `main();` (:295) + unguarded `fs.readFileSync` in the scan loop (:263): `--extra-scan <dir>` passes existsSync then EISDIR-crashes; TOCTOU delete/EACCES same. Wrap reads → `decision-coverage: cannot read <file>: <code>` + exit 1; reject non-file `--extra-scan` paths.

## Target Files

- `scripts/audit/decision-coverage.mjs` — scan loop (:263) try/catch readFileSync → diagnostic exit 1; `--extra-scan` values validated `fs.statSync(...).isFile()`; ensure top-level `main()` failure path prints diagnostic + exit 1 (:295).

## Progress

- 2026-09-25T19:03:34+0700 · milestone: green · last-green: vitest run tests/scripts/decisionCoverage.test.js — 8/8 pass + smoke `--extra-scan src` exits 1 with `extra-scan path is not a file` · files: scripts/audit/decision-coverage.mjs, tests/scripts/decisionCoverage.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `node decision-coverage.mjs` | exits 0 (committed allowlist covers all points) | repo cwd |
| 2 | edge (dir as file) | `--extra-scan src` (directory) | exit 1, `decision-coverage:` message naming path — no EISDIR stack | spawnSync |
| 3 | edge (EACCES) | `--extra-scan` a chmod-000 file | exit 1, `cannot read` diagnostic | tmp file chmod 000 |
| 4 | regression | previously: raw uncaught exception | now structured diagnostic + exit 1 | fixture from #2 |

## Test Files

- `tests/scripts/decisionCoverage.test.js` — add cases above (file exists; spawnSync convention).

## Verification Commands

```bash
yarn vitest run tests/scripts/decisionCoverage.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: script-level behavior only — `decision-coverage: cannot read <file>: <code>` diagnostic.

---

## Discussion

(chưa có comment)

---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (single-model host; `.ukit/storage/config.json` `handoff.reviewer.model` tier unavailable — PLAN.md §Model-Tier Guard Override applies)
EXECUTOR_MODEL: <missing> — task file carries no `## Executor Report` at all (EXECUTOR_TOOL/EXECUTOR_MODEL/EXECUTOR_SUBAGENT/RED_OUTPUT all absent)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/scripts/decisionCoverage.test.js
  result: 8 pass / 0 fail (fresh run on main @ 525593f, vitest 2.1.9); live smoke: `--extra-scan src` → `decision-coverage: extra-scan path is not a file` exit 1; `--extra-scan /nonexistent.js` → `...(ENOENT)` exit 1
TEST_PLAN_COVERAGE: all-followed in code — 4/4 §Test Cases implemented with real assertions (happy exit 0, dir-as-file diagnostic exit 1, chmod-000 EACCES `cannot read`, regression no-stack/no-EISDIR); ≥2 edge cases met. TDD-RED gate: UNVERIFIABLE — no RED_OUTPUT appended (required to contain real failing output, not a claim).
FINDINGS:
  critical: none
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-015.md — incomplete handoff package: `## Executor Report` block never appended (sibling tasks carry it; _TEMPLATE.md §FR-013 marks all four header fields mandatory). EXECUTOR_MODEL self-report absent → under the override this is the one mandatory refusal ground. Fix: append a real Executor Report (EXECUTOR_TOOL/EXECUTOR_MODEL/EXECUTOR_SUBAGENT/RED_OUTPUT excerpt + verification output), then re-submit for review.
  minor:
    - file: scripts/audit/decision-coverage.mjs:278 — `catch (error)` shadows the outer `const { files, error }` destructure from scanFiles (:262); legal scoping, no behavioral issue, but renaming the catch binding (e.g. `readError`) would remove the shadow if this file grows.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: The code change is correct and minimal — statSync/isFile validation on --extra-scan plus a TOCTOU-safe readFileSync try/catch and a top-level main() catch; live smoke confirms structured diagnostics (incl. ENOENT code) instead of EISDIR stacks. Only the missing Executor Report blocks approval; once appended with real RED_OUTPUT, re-review should be quick. No lint/typecheck script exists in package.json — step-0 verification-package gate satisfied.

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Exec015 (omp:task)

### RED_OUTPUT

```
AssertionError: expected 'node:fs:440\n    return binding.readF…' not to match /\n\s+at\s/

- Expected: 
/\n\s+at\s/

+ Received: 
"node:fs:440
    return binding.readFileUtf8(path, stringToFlags(options.flag));
                   ^

Error: EISDIR: illegal operation on a directory, read
    at Object.readFileSync (node:fs:440:20)
    at main (file:///Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-015/scripts/audit/decision-coverage.mjs:263:23)
    at file:///Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-015/scripts/audit/decision-coverage.mjs:295:1
    at ModuleJob.run (node:internal/modules/esm/module_job:343:25)
    at async onImport.tracePromise.__proto__ (node:internal/modules/esm/loader:665:26)
    at async asyncRunEntryPointWithESMLoader (node:internal/modules/run_main:117:5) {
  errno: -21,
  code: 'EISDIR',
  syscall: 'read'
}

Node.js v22.22.1
"

 ❯ tests/scripts/decisionCoverage.test.js:141:31
    139| 
    140|     expect(result.status).toBe(1);
    141|     expect(result.stderr).not.toMatch(/\n\s+at\s/);
       |                               ^
    142|     expect(result.stdout + result.stderr).not.toMatch(/EISDIR/);
    143|   });

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[3/3]⎯

 Test Files  1 failed (1)
      Tests  3 failed | 5 passed (8)
   Duration  365ms
```

(All 3 new TASK-015 cases failed RED: dir-as-file and chmod-000 cases failed on the
missing `decision-coverage:`/`cannot read` diagnostic; regression case failed on the
raw uncaught stack shown above. The 5 pre-existing tests passed.)

### Verification Output

Task §Verification Commands `yarn vitest run tests/scripts/decisionCoverage.test.js`
fails in the task-015 worktree because it has no `node_modules`
(`yarn run v1.22.22` → `error Command "vitest" not found`). Per assignment
instructions the equivalent command was run via the main tree binary
`../../node_modules/.bin/vitest run tests/scripts/decisionCoverage.test.js`:

```
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-015

 ✓ tests/scripts/decisionCoverage.test.js (8 tests) 233ms

 Test Files  1 passed (1)
      Tests  8 passed (8)
   Start at  19:03:30
   Duration  347ms (transform 11ms, setup 0ms, collect 9ms, tests 233ms, environment 0ms, prepare 21ms)
```

Manual smoke of the original crash:

```
$ node scripts/audit/decision-coverage.mjs --extra-scan src
decision-coverage: extra-scan path is not a file: /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-015/src
exit=1
```

### Status

PASS

### Note

- `--extra-scan` values are validated with `fs.statSync(...).isFile()` inside
  `scanFiles`; missing/non-file paths return the `error` slot and print
  `decision-coverage: extra-scan path is not a file: <abs path> (<code>)` + exit 1
  — this also turns the previous EISDIR crash into the spec'd diagnostic.
- The `readFileSync` in the scan loop is wrapped: any read failure (EISDIR/EACCES/
  TOCTOU delete-after-existsSync) prints
  `decision-coverage: cannot read <file>: <code>` + exit 1.
- `main()` is a sync function, so a `try/catch` around `main();` fulfils the
  "bare main()" contract: any residual throw prints a `decision-coverage:`-prefixed
  diagnostic + exit 1 instead of an uncaught stack.
- chmod-000 EACCES test guards `process.getuid() === 0` (root bypasses mode bits);
  run as a normal user here so it executes for real.
- `yarn vitest` does not resolve in a worktree without `node_modules`; used
  `../../node_modules/.bin/vitest` per assignment.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (single-model host; PLAN.md §Model-Tier Guard Override applies — executor==reviewer model expected, not refusal ground)
EXECUTOR_MODEL: devin/swe-2 (self-reported in appended Executor Report)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/scripts/decisionCoverage.test.js
  result: 8 pass / 0 fail (fresh run on main, vitest 2.1.9); live smoke: `--extra-scan src` → `decision-coverage: extra-scan path is not a file: .../src` exit 1; `--extra-scan /nonexistent.js` → `...(ENOENT)` exit 1
TEST_PLAN_COVERAGE: all-followed — 4/4 §Test Cases implemented with real assertions (tests/scripts/decisionCoverage.test.js:111-144); ≥2 edge cases met; RED_OUTPUT is a genuine failing vitest run (assertion failure + EISDIR stack trace), not a bare claim.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: scripts/audit/decision-coverage.mjs:278 — `catch (error)` shadows the outer `const { files, error }` destructure (:262); carried over from round-1 review — renaming to `readError` would remove the shadow; no behavioral issue.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Prior block resolved — real Executor Report appended (EXECUTOR_TOOL=omp, EXECUTOR_SUBAGENT=Exec015, genuine RED_OUTPUT excerpt + verification output). Implementation verified on main: statSync/isFile validation in scanFiles (:204-215), TOCTOU-safe readFileSync try/catch (:272-278), top-level main() try/catch (:316-322) all present and behavior-confirmed by live smoke.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
