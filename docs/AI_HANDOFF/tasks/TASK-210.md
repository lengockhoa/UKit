# TASK-210 — Doctor/release integration for doc checks (DOC-204)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-007, FR-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire the DOC-203 validator into `ukit doctor --docs` (advisory for warnings, exit-code-blocking for errors) and into `scripts/release/verify-release.mjs` as a `Doc contracts` step; document in RELEASE_CHECKLIST.

## Target Files

- `src/cli/commands/doctor.js` — add `--docs` to KNOWN_FLAGS + help text; when set and `<projectRoot>/manifests/documentation.yaml` exists, run `runDocContractChecks` and print `[UKit] Doc contract checks:` block; errors → `process.exitCode = 1`; warnings → advisory lines only
- `tests/cli/doctorCommand.test.js` — new cases
- `scripts/release/verify-release.mjs` — add step `{ label:'Doc contracts', command:'yarn', args:['vitest','run','tests/consistency/docContracts.test.js'] }` before the full-suite step
- `docs/RELEASE_CHECKLIST.md` — one line noting `release:verify` now includes doc-contract validation

## Progress

<!-- append milestone entries per handoff.milestoneIntervalMin -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `runDoctor` with `--docs` on a fixture repo with valid manifest + docs | doc-contract block printed; no exitCode failure | tmp projectRoot with manifests/documentation.yaml + docs |
| 2 | edge (downstream) | `--docs` where projectRoot has no `manifests/documentation.yaml` | prints skip advisory, exitCode untouched | tmp projectRoot minimal |
| 3 | edge (violation) | fixture with a broken doc link / over-budget error file | `process.exitCode === 1`; remedy line printed | tmp fixture |
| 4 | edge (flag) | `ukit doctor --bogus` still rejected | `Unknown option` error unchanged | existing KNOWN_FLAGS path |

## Test Files

- `tests/cli/doctorCommand.test.js`

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/cli/doctorCommand.test.js tests/consistency/docContracts.test.js
node bin/ukit doctor --docs
```

## Acceptance Criteria

- [ ] `ukit doctor --docs` prints a per-check report in the maintainer repo and exits non-zero only on `error` severity.
- [ ] Downstream projects (no doc manifest) get a skip advisory — never a failure.
- [ ] `yarn release:verify` runs the Doc contracts step (visible in step list).
- [ ] All §Test Cases PASS; no regression in `tests/cli/`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-209 (done first — wave 0) — consumes `runDocContractChecks`.

## Interfaces

- Consumes: `runDocContractChecks({ rootDir, scope }) → { checks: CheckResult[], summary }` from `src/core/docContracts.js` (TASK-209; SPEC §8).
- Produces: `ukit doctor --docs` CLI surface; verify-release step label `Doc contracts` (string — release tooling/tests may grep it).

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
