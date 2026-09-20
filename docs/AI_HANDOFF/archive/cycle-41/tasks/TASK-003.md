# TASK-003 — permissionDoctor: `approvalMode` pin-check under unattended + coercion audit

- Status: `done`
- Size: `M`
- Owner: `claude-code (worktree executor)`
- Reviewer: `claude-opus-4-6 (unic-smart)` — planned
- EXECUTOR_MODEL: `claude-sonnet-4-6 (unic-code)` — planned
- REVIEWER_MODEL: `claude-opus-4-6 (unic-smart)` — planned
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 item 5, §4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-005, §10, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the doctor blind spot: today `inspectPermissions` only counts literal
`prompt`/`ask` surface values, so a rendered `tools.approvalMode: write` (or
a missing pin) under `orchestration.permissionMode: unattended` passes every
check while reproducing C34's prompt storm. Add a FAIL-class check for an
unpinned approvalMode, and surface preserved/coerced `bash.patterns` in the
report so merges that carry legacy entries are visible.

## Target Files

- `src/core/permissionDoctor.js` — new check `omp-approval-mode-not-pinned`
  (label: `omp approvalMode pinned under unattended`), FAIL class entry in
  `failures`; remediationClass `install-repairable`, remedy
  `Run ukit install to re-pin approvalMode to yolo.`. Skip with
  `applicable: false` when `.omp/config.yml` absent; skip when declared mode
  is `interactive`/`safe-auto` (prompts legal there). Also add a warning
  detail listing preserved/coerced omp `bash.patterns` entries when the
  surface carries non-canonical deny/allow matches (advisory, not FAIL).
- `tests/core/permissionDoctor.test.js` — NEW file (no mapped tests today;
  tests-map.json shows `[]` for `src/core/permissionDoctor.js`).

## Progress

- 2026-09-21T00:26+07:00 · milestone: RED → GREEN · last-green: tests/core/permissionDoctor.test.js 7/7 · files: tests/core/permissionDoctor.test.js, src/core/permissionDoctor.js · drift: none
- 2026-09-21T00:31+07:00 · milestone: verification commands · last-green: permissionDoctor 7/7, permissionPolicy+ompConfigMerge 22/22, c38ApprovalInvariants 11/11 · files: docs/AI_HANDOFF/tasks/TASK-003.md · drift: task file copied from main working tree into worktree for commit (untracked on main)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `approvalMode: yolo` + unattended → check passes, no failure entry | `failures` lacks `omp-approval-mode-not-pinned` | fixture project: `.omp/config.yml` (yolo) + `.ukit/storage/config.json` `{orchestration:{permissionMode:'unattended'}}` |
| 2 | regression | `approvalMode: write` + unattended → FAIL `omp-approval-mode-not-pinned` with install-repairable remedy | failure present; check.failed true | fixture with `approvalMode: write` |
| 3 | edge — absent key | `tools.approvalMode` missing entirely + unattended → FAIL (pin is required, C35 rationale) | same failure class | fixture without the key |
| 4 | edge — absent file | `.omp/config.yml` absent → check `applicable:false`, no failure | skipped, not failed | fixture without `.omp/` |
| 5 | edge — mode boundary | `permissionMode: interactive` + `approvalMode: write` → check not applied / passes (prompts legal) | no `omp-approval-mode-not-pinned` failure | fixture with interactive mode |
| 6 | unit | surface carrying a preserved non-canonical deny (e.g. `docker *`) → advisory warning detail names the match | warning present, not a failure | fixture with extra pattern |

## Test Files

- `tests/core/permissionDoctor.test.js` — all cases (fixture dirs under a
  tmp/fixture path, call `inspectPermissions({projectRoot})` directly).

## Verification Commands

```bash
yarn test tests/core/permissionDoctor.test.js
yarn test tests/core/permissionPolicy.test.js tests/core/ompConfigMerge.test.js
yarn test tests/manifest/c38ApprovalInvariants.test.js
yarn test:release-core
```

Note: tests-map.json has no entry for `src/core/permissionDoctor.js` —
path-convention floor applied (`tests/core/`) plus `test:release-core`
mandatory floor.

## Acceptance Criteria

- [ ] All §Test Cases PASS fresh.
- [ ] `failures` gains `omp-approval-mode-not-pinned` exactly under the
      unattended+unpinned combination.
- [ ] Human-readable + `--json` report both expose the new check.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 — the coercion-audit detail names the merge report field
  (`coercedPromptPatterns` or its rename). If TASK-002 renamed it, use the
  final name from its Discussion note.

## Interfaces

- Consumes: `mergeOmpConfig` report field name for coerced patterns (from
  TASK-002); `CANONICAL_DENY` post-TASK-001 shape for the deny-loss
  comparison (TASK-001 removes `rm-rf-any` — assert against the live export,
  not a hardcoded list).
- Produces: `inspectPermissions` report gains one `checks` entry and one new
  `failures` class string: `omp-approval-mode-not-pinned`.

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
Keep the check narrow: it only asserts the pin EXISTS and equals `yolo`
under unattended. Do not re-litigate which value is correct — C35 decided
`yolo` is required; this check only detects drift.

---

<!-- Phase 3 executor appends `## Executor Report` below this line. -->

## Executor Report

- EXECUTOR_TOOL: `Claude Code (worktree-isolated subagent)`
- EXECUTOR_MODEL: `claude-sonnet-4-6`
- EXECUTOR_SUBAGENT: `worktree agent-a20945eb0a487efc8` (no further delegation)
- Date: 2026-09-21 (+07:00)

### RED_OUTPUT (real failing run, `yarn test tests/core/permissionDoctor.test.js` before implementation)

```
AssertionError: expected undefined to be defined
 ❯ tests/core/permissionDoctor.test.js:127:19
    const check = findCheck(report, 'preserved omp bash.patterns audit');
    expect(check).toBeDefined();
FAIL tests/core/permissionDoctor.test.js > omp-approval-mode-not-pinned (all 5)
FAIL tests/core/permissionDoctor.test.js > preserved bash.patterns audit (both)
Test Files  1 failed (1)
Tests       7 failed (7)
```

### GREEN

```
✓ tests/core/permissionDoctor.test.js (7 tests) 20ms
Test Files  1 passed (1) — Tests 7 passed (7)
```

### Verification Commands

- `yarn test tests/core/permissionDoctor.test.js` → 7/7 PASS
- `yarn test tests/core/permissionPolicy.test.js tests/core/ompConfigMerge.test.js` → 22/22 PASS
- `yarn test tests/manifest/c38ApprovalInvariants.test.js` → 11/11 PASS
- `yarn test:release-core` → 2989 passed / 62 failed / 5 skipped (35 files). Failures are **environmental, pre-existing in this worktree**: fresh worktree has no `ukit install` output — e.g. `ENOENT …/CLAUDE.md` (c35CompletionLoop) and `.omp/config.yml` absent (c34ApprovalMode, `OMP_LIVE`). Sample re-run: `tests/cli/doctorCommand.test.js` passes 38/38 in isolation. No failure touches permissionDoctor; all task-scoped suites green.

### Implementation notes

- `src/core/permissionDoctor.js`: new FAIL check `omp approvalMode pinned under unattended` → `failures` entry `omp-approval-mode-not-pinned`, `install-repairable`, remedy verbatim from task. `applicable:false` when `.omp/config.yml` absent or declared mode ≠ `unattended`.
- New advisory check `preserved omp bash.patterns audit`: names omp `bash.patterns` deny/allow entries outside the live `CANONICAL_DENY` omp set (post-TASK-001 shape asserted against the export, not a hardcoded list). The template's own trailing `match: "*"` allow is rendered, not preserved — excluded so healthy installs stay silent. Severity `warning`, never a failure.
- TASK-002 interface note: the audit is surface-level (live `.omp/config.yml` read), so it does not consume the in-memory `coercedPromptPatterns` report field directly — but coerced `prompt→deny` entries land on the surface and are correctly flagged by the match-name comparison, which is what the spec's "preserved/coerced … visible" requires.

## Reviewer Verdict

- REVIEWER_MODEL: `claude-opus-4-6 (unic-smart)` — executor was `claude-sonnet-4-6` (different model, OK).
- Verdict: **approved**
- Date: 2026-09-20 (reviewed against merged main, commit `fde02d9a`)

### Check logic (verification item 1)

- `pinApplicable = omp.exists && declared === 'unattended'` — correct: check
  only fires in unattended mode with a live `.omp/config.yml`; absent file and
  `interactive`/`safe-auto` yield `applicable: false` + pass (no false
  positive). `declared` defaults to `unattended` when the key is absent, so a
  missing runtime config still enforces the pin — matches the strict reading.
- `pinFail = pinApplicable && ompTools.approvalMode !== 'yolo'` — correct:
  catches `write`, `prompt`, `ask`, and absent key alike. The pre-existing
  `unattended-prompt` check only counted literal `prompt`/`ask`, so `write`/
  absent genuinely slipped through before — this closes the real C34/C35
  blind spot.
- Template (`templates/.omp/config.yml:46`) pins `approvalMode: yolo` — no
  false positive on current render, confirmed by the fresh green run.
- Fixture coverage: `approvalMode: write` and absent-key cases both present
  and asserting the FAIL class, remedy string, and remediationClass verbatim.
- Advisory audit correctly asserts against the live `CANONICAL_DENY` export
  (not a hardcoded list) and excludes the rendered trailing `match: "*"`
  allow so healthy installs stay silent. Severity `warning`, never FAIL —
  matches spec.

### Minor observations (non-blocking)

- The interactive-mode skip is asserted via `check.failed === false` but the
  `applicable: false` flag itself is only asserted for the absent-file case —
  behavior is still correct (verified in source), just a slightly thinner
  assertion.
- `approvalMode` match is case-sensitive (`Yolo` would FAIL) — acceptable for
  drift detection; a lowercase-pin config would be malformed anyway.

### Verification re-run (fresh, reviewer-executed)

```
yarn vitest run tests/core/permissionDoctor.test.js tests/manifest/c41OmpPosture.test.js \
  tests/manifest/c41RmDenyScope.test.js tests/core/ompConfigMerge.test.js
→ 4 files passed · 96/96 tests passed
```
