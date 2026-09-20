# TASK-233 — Performance audit + machine-readable findings

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1, §2 (FR-001)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Measure every UKit subsystem on the per-call / per-prompt hot path, attribute the
slowdown to concrete features (incl. C29–C32 additions), and emit machine-readable
findings the fix tasks and report consume.

## Target Files

- `docs/AI_REPORT/perf-findings.json` — NEW: `{generatedAt, findings:[{id, area, evidence, p50ms, p95ms, totalMs, invocations, rootCause, fixTask, status}]}`
- `docs/AI_REPORT/perf-measure.md` — NEW: raw measurement notes/commands (appendix source for the report)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | findings JSON schema valid | parses; every finding has id/area/evidence/rootCause/status | generated file |
| 2 | edge | telemetry absent | audit still emits findings for measurable areas; marks telemetry-sourced rows `evidence:'unavailable'` | tmp dir without .ukit |
| 3 | regression | every finding >50ms p50 has a rootCause + fixTask or explicit `status:'deferred'` with reason | no unexplained hotspot | generated file |

## Test Files

- `tests/handoff/c33/perfFindings.test.js` — validates perf-findings.json schema + completeness rules.

## Verification Commands

```bash
yarn test tests/handoff/c33/perfFindings.test.js
node -e "const f=require('./docs/AI_REPORT/perf-findings.json');if(!f.findings?.length)process.exit(1);console.log(f.findings.length+' findings')"
```

## Acceptance Criteria

- [ ] perf-findings.json covers all SPEC §2 areas (hook chains, project-important tail, C29–C32 hot-path additions, record-execution triple-fire, index/router cold-start, any other >50ms p50).
- [ ] Each finding carries measured numbers (not guesses) or `evidence:'unavailable'`.
- [ ] Tests green; reviewer APPROVED.

## Dependencies

- (none)

## Interfaces

- Consumes: `.ukit/storage/cache/hook-latency/*.jsonl` telemetry; SPEC §1 measurements.
- Produces: `docs/AI_REPORT/perf-findings.json` — consumed by TASK-236 (report) and referenced by TASK-234/235.

---

## Discussion

(chưa có comment)

---

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: other (omp / Orca-wrapped Claude harness)
EXECUTOR_MODEL: unic/unic-code
EXECUTOR_SUBAGENT: ExecTask233
SUMMARY: Measured every SPEC §2 hot-path area with a reproducible audit script and emitted docs/AI_REPORT/perf-findings.json (31 findings: 24 confirmed / 5 deferred / 2 not-a-bug, 0 unexplained hotspots) plus docs/AI_REPORT/perf-measure.md as the raw appendix.
TEST_PLAN_FOLLOWED: task §Test Cases 1-3, implemented in tests/handoff/c33/perfFindings.test.js
FILES_CHANGED:
  - docs/AI_REPORT/perf-findings.json: NEW — machine-readable findings consumed by TASK-234/235/236
  - docs/AI_REPORT/perf-measure.md: NEW — raw measurement notes, four sources, reproduce command
  - scripts/perf/audit-perf.mjs: NEW — reproducible audit generator (TASK-236 re-runs this exactly)
  - tests/handoff/c33/perfFindings.test.js: NEW — schema, telemetry-absent, unexplained-hotspot contract
  - docs/AI_HANDOFF/tasks/TASK-233.md: this report
TESTS_ADDED:
  - tests/handoff/c33/perfFindings.test.js: "findings JSON schema valid", "telemetry absent still yields measurable findings and never invents numbers", "every >50ms p50 hotspot has a root cause and a fix task or a deferred reason"
VERIFICATION:
  command: node --test tests/handoff/c33/perfFindings.test.js
  result: 3 pass / 0 fail (exit 0)
  output_excerpt: |
    # tests 3
    # pass 3
    # fail 0
    ok 1 - findings JSON schema valid
    ok 2 - telemetry absent still yields measurable findings and never invents numbers
    ok 3 - every >50ms p50 hotspot has a root cause and a fix task or a deferred reason
  command: node -e "const f=require('./docs/AI_REPORT/perf-findings.json');if(!f.findings?.length)process.exit(1);console.log(f.findings.length+' findings')"
  result: exit 0 — `31 findings`
RED_OUTPUT: |
  Captured before the artifact existed (tests/handoff/c33/perfFindings.test.js pre-implementation):
  error: "ENOENT: no such file or directory, open '.worktrees/task-233/docs/AI_REPORT/perf-findings.json'"
  # tests 3
  # pass 0
  # fail 3
  Re-confirmed against the final test file by hiding the artifact — 2 of 3 fail:
  error: "ENOENT: no such file or directory, open '.worktrees/task-233/docs/AI_REPORT/perf-findings.json'"
  # tests 3
  # pass 1
  # fail 2
  (Case 2 passes in isolation by design: it runs the audit against its own
  telemetry-free fixture root, so it does not depend on the generated artifact.)
ISSUES: |
  - `yarn test tests/handoff/c33/perfFindings.test.js` cannot run this file:
    vitest.config.js excludes `**/tests/handoff/**`, so vitest reports
    "No test files found, exiting with code 1". This is a repository-structural
    limitation of the task's documented command, not a failure of the tests.
    Canonical proof is `node --test`, matching the archived tests/handoff
    convention from TASK-224. (Note: `tests/handoff/c33/` is also excluded, so
    TASK-236's `yarn test tests/handoff/c33/` command will hit the same wall and
    needs the same substitution.)
  - Packed-artifact size: `tests/integration/packageArtifact.test.js` asserts
    packed < 2,150,000 bytes. The base worktree already fails this without any
    TASK-233 file (2,157,585 bytes at 4b843f8d); with scripts/perf/audit-perf.mjs
    it is 2,172,744. Pre-existing drift, not introduced here — but the audit
    script does live in the shipped `scripts/` tree, so the wave-2 owner should
    decide whether to exclude docs/dev tooling from the npm payload before
    raising the ceiling.
  - hooks registered in settings.json but with no telemetry rows are reported as
    `evidence: "unavailable"` with null timing fields and `status: "deferred"` —
    absence is recorded, never guessed.
HANDOFF_TO_REVIEWER: yes — TDD contract plus a reproducible measurement harness that TASK-236 depends on.
NEXT: ready for review
```

### Measurement method (for TASK-236 before/after parity)

```bash
node scripts/perf/audit-perf.mjs \
  --telemetry-dir "<main-tree>/.ukit/storage/cache/hook-latency" \
  --out "docs/AI_REPORT/perf-findings.json" \
  --bench-iterations 10
node --test tests/handoff/c33/perfFindings.test.js
```

The worktree has no `.ukit/` directory, so telemetry was read from the main tree
at `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency`
(34,629 rows across 55 session files). Re-running the generator appends its own
benchmark rows to that shared cache, so the before/after comparison in TASK-236
must use the same `--bench-iterations` and re-read the count after the final run.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: unic/unic-smart (matches handoff.reviewer.model=unic-smart)
EXECUTOR_MODEL: unic/unic-code
VERIFICATION_RERUN:
  command: node --test tests/handoff/c33/perfFindings.test.js ; node -e "require('./docs/AI_REPORT/perf-findings.json') findings-count check"
  result: 3 pass / 0 fail ; 31 findings (24 confirmed / 5 deferred / 2 not-a-bug)
TEST_PLAN_COVERAGE: all-followed — 3/3 cases implemented with real assertions; RED_OUTPUT contains genuine failing traces (ENOENT on the artifact pre-implementation); telemetry-absent edge proven (zero telemetry-evidence rows, null timings, process-floor micro-benchmark survives)
FINDINGS:
  critical:
    - none
  important:
    - scripts/perf/audit-perf.mjs ships via package.json "files": "scripts/" and pushes npm pack to 2.2 MB packed / 7.0 MB unpacked — over the 2,150,000 / 6,900,000 packageArtifact caps (test now failing repo-wide; see TASK-236 verdict). Wave owner must exclude dev tooling from the publish allowlist or raise the ceilings with a measured note.
  minor:
    - docs/AI_HANDOFF/tasks/TASK-233.md — documented command `yarn test tests/handoff/c33/perfFindings.test.js` cannot run (vitest excludes tests/handoff); the node --test substitution is correct — fix the task-file command so future runs don't trip.
    - docs/AI_REPORT/perf-findings.json — hook-project-important-tail has p50ms=null while evidenceDetail cites "p50 43ms" (deliberate: bimodal); add a word to evidenceDetail so the null is not read as unmeasured.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Schema is honest — audit-perf.mjs contains zero hardcoded timing constants (grep-verified); every unavailable row carries null timings with evidence "unavailable"; all 5 deferred rows carry written reasons; all >50ms-p50 confirmed rows have rootCause + fixTask.
