# TASK-010 — Install-time `Documents/UKit Support` provisioning

- Status: `pending_review`
- Size: `S`
- Wave: `5`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR10, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`support/provision.js` resolves + creates `Documents/UKit Support` at
install: writes `README.md` stub (what the folder is, how to zip+send) and
a minimal `manifest.json` skeleton marked `provisioned:true` so the
projector knows it owns the dir. Wired into `runInstall` post-success;
degrades to an install WARNING — never a failure.

## Target Files

- `src/core/observability/support/provision.js` — NEW: `provisionSupportDir({homeDir?,env?,platform?,now?}) → {status:'created'|'exists'|'degraded',dir?,reason?}`; idempotent; never overwrites projector-owned files; symlink/foreign-file safe (same invariants as projector).
- `src/cli/commands/install.js` — call provision after successful install; print `[UKit] Support folder: <dir>` or `[UKit] Support folder: deferred (<reason>)` warning.

## Progress
- 2026-09-26T12:32:17+0700 · milestone: green-verify · last-green: provision.test.js 7/7, installCommand.test.js 9/9, installPipeline.test.js 140/140 · files: src/core/observability/support/provision.js, src/cli/commands/install.js, tests/core/observability/provision.test.js, tests/cli/installCommand.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | fresh install path → dir + README + manifest skeleton | `{status:'created'}`; files parse | tmp homeDir |
| 2 | unit | second provision → `{status:'exists'}`; files untouched (mtime/bytes equal) | idempotent | prior provision |
| 3 | edge-permission | Documents unwritable | `{status:'degraded',reason:'documents_not_writable'}`; install continues | chmod-0 Documents |
| 4 | edge-missing | no Documents dir at all | degraded `documents_not_found`; NO fallback write elsewhere | homeDir w/o Documents |
| 5 | unit | install summary line shows created/deferred | output contract | stub install run |
| 6 | edge-foreign | existing `UKit Support` containing foreign file | exists-status; foreign file untouched | pre-seeded dir |
| 7 | edge-symlink | `UKit Support` is a symlink | degraded `blocked_symlink` typed reason; nothing followed | forged symlink |

## Test Files

- `tests/core/observability/provision.test.js` — NEW.
- `tests/cli/installCommand.test.js` — extend for summary line (existing file; check it covers install output).

## Verification Commands

```bash
npx vitest run tests/core/observability/provision.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; install pipeline suite green.
- [ ] Provision runs once per install; idempotent across updates.
- [ ] `ukit uninstall` behavior unchanged (documented: leaves user folder).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — uses existing `resolveSupportDir` + projector invariants.

## Interfaces

- Consumes: `resolveSupportDir({homeDir?,env?,platform?})` (support/paths.js), `ioReason` (segments/internal.js).
- Produces: `provisionSupportDir(...)`; on-disk contract `manifest.json{provisioned:true,redaction_version,created_at}` — read by projector (existing) + doctor (TASK-016).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Where exactly in runInstall: after mirror sync + config write succeed, before summary print — provision result joins the summary block. Uninstall: deliberately untouched (user data retention); executor documents this in the task's Executor Report, not in code.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (ExecTask010)
SUMMARY: New `support/provision.js` resolves `Documents/UKit Support` via `resolveSupportDir`, creates it when absent, and fills in only missing skeleton files (`README.md` stub + minimal `manifest.json` with `{format, provisioned:true, redaction_version, created_at, files:{}}`); never overwrites foreign/owned files, never follows symlinks, typed `blocked_symlink`/`support_path_not_directory`/`required_file_blocked`/`documents_*`/`io_*` degrades, never throws. `runInstall` calls it after `runInstallPipeline` success, joins the result to the summary block (`[UKit] Support folder: <dir>` or `deferred (<reason>)` warn); uninstall untouched per planner note (user data retention, documented here not in code).
TEST_PLAN_FOLLOWED: task §Test Cases — all 7 implemented (cases 5/6 split across provision.test.js + installCommand.test.js); added 1 extra edge (foreign file at support path → support_path_not_directory).
FILES_CHANGED:
  - src/core/observability/support/provision.js: NEW — provisionSupportDir impl
  - src/cli/commands/install.js: import + call post-pipeline + summary line
  - tests/core/observability/provision.test.js: NEW — 7 tests
  - tests/cli/installCommand.test.js: provision mock + 3 summary-line tests (nested describe)
  - docs/AI_HANDOFF/tasks/TASK-010.md: status, milestone, this report
TESTS_ADDED:
  - tests/core/observability/provision.test.js: fresh-install create / idempotent exists / unwritable / missing-Documents / foreign-file / symlink / foreign-file-at-path
  - tests/cli/installCommand.test.js: summary line created / deferred warn / throwing provision warn
VERIFICATION:
  command: npx vitest run tests/core/observability/provision.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js
  result: 156 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/installCommand.test.js (9 tests)
    ✓ tests/core/observability/provision.test.js (7 tests)
    ✓ tests/integration/installPipeline.test.js (140 tests)
    Test Files  3 passed (3); Tests 156 passed (156); Duration 32.51s
  command: npx vitest run tests/core/observability
  result: 508 pass / 2 fail (both pre-existing on base — verified by stash: rollout.test.js "Command vitest not found" and "npm pack/docs:render:check exit 1" fail identically with my changes stashed; env/worktree-provisioning issues, unrelated to provision)
RED_OUTPUT: |
  ❯ tests/core/observability/provision.test.js (0 test) — module not found (provision.js did not exist)
  tests/cli/installCommand.test.js: 3 failed — expected '[UKit] Support folder: /home/u/Documents/UKit Support' and 'deferred (…)' lines absent
ISSUES: none in-scope; 2 rollout.test.js failures are pre-existing env issues on base (no vitest on PATH for spawn; worktree docs DRIFT).
HANDOFF_TO_REVIEWER: yes — handoff.reviewer.enabled=true; status set to pending_review in task file + INDEX.md (file-based handoff; single-model host override per PLAN.md).
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (configured: unic-smart — same-tier override per PLAN.md Model-Tier Guard Override; subagent-separated review)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/provision.test.js tests/cli/installCommand.test.js tests/integration/installPipeline.test.js
  result: 156 pass / 0 fail
  command: npx vitest run tests/core/observability
  result: 558 pass / 1 fail (rollout.test.js:417 — `yarn release:verify` spawn exit 1, env infra; same-class pre-existing failure executor recorded on base; untouched by this diff — provision.js/install.js not on that path)
TEST_PLAN_COVERAGE: all-followed — 7/7 cases implemented with real assertions; RED_OUTPUT contains genuine failing output (module-not-found + 3 missing-line failures). ≥2 edge cases satisfied (5 edges: unwritable, missing-Documents, foreign file, symlink, file-at-path).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/observability/support/provision.js:154 — on `required_file_blocked` degrade the loop may have already written earlier skeleton files (README written, manifest symlinked → status degraded yet manifest claims provisioned:true). Contract still holds (nothing overwritten, warning shown) but a blocked sibling leaves a "provisioned" manifest; acceptable — consider returning degraded before writing remaining files or document intent.
    - file: src/core/observability/support/provision.js:145 — `!st.isFile() || st.isSymbolicLink()` is redundant: lstat'd symlinks already fail `isFile()`. Harmless; simplify or keep as explicit intent.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor==reviewer model expected on single-model host (human override on record, PLAN.md §Model-Tier Guard Override); separation via independent reviewer subagent + fresh rerun. Install wiring is correct: provision runs post-pipeline pre-summary, degrade → `console.warn` never a failure, uninstall untouched. No lint/typecheck script exists in package.json, so verification package is complete.
