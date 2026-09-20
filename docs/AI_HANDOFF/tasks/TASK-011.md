# TASK-011 — doctor unattended-mode checks

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D7
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-007, §5.3, §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`ukit doctor` gains an `[UKit] Unattended-mode checks:` section — seven
checks covering effective approvalMode (via `omp config get` with YAML
fallback), eval/bash policy, prompt-policy count, project override,
completion-loop presence, safety-guard health, and the `permissionMode`
declaration — reusing the projectChecks remediation-class shape.

## Target Files

- `src/core/unattendedDoctor.js` — NEW: `async function
  inspectUnattendedMode({ projectRoot }) → { checks, summary }` per SPEC §8
- `src/cli/commands/doctor.js` — print the new section after
  `Project rules checks:`; fold into `blockingFailures` logic by
  remediationClass
- `tests/core/unattendedDoctor.test.js` — NEW (fixture projects under tmpdir)
- `tests/cli/doctorCommand.test.js` — extend: output contains the section
  header + at least the approvalMode check line

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | fixture project with correct post-009 state → all 7 checks pass (or `applicable:false` where omp binary absent) | RED now | tmpdir fixture |
| 2 | edge — policy regression | fixture with `eval: prompt` → eval/bash-policy check AND zero-prompt check fail with `install-repairable` | RED now | tmpdir fixture |
| 3 | edge — invalid enum | fixture with `permissionMode: 'yolo'` → declaration check fails `owner-action`; absent key → pass with `detail: 'unattended (default)'` | RED now | tmpdir fixture |
| 4 | edge — degraded guard | fixture missing `.omp/hooks/pre/ukit-bridge.js` → guard check fails `advisory` (never blocks exit) | RED now | tmpdir fixture |
| 5 | unit | `runDoctor` output contains `[UKit] Unattended-mode checks:` line; failing install-repairable check contributes to exitCode 1; advisory does not | RED now | existing doctorCommand harness |

## Test Files

- `tests/core/unattendedDoctor.test.js` — cases 1-4.
- `tests/cli/doctorCommand.test.js` — case 5 (extends existing file).

## Verification Commands

```bash
yarn test tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
yarn test tests/core/runtimeConfig.test.js tests/cli/updateCommand.test.js
```

## Acceptance Criteria

- [ ] All 7 SPEC §8 checks implemented with the specified labels, logic,
  and remediation classes; `omp config get` attempted first (5s timeout),
  YAML parse as fallback.
- [ ] Section prints after `Project rules checks:`; blocking semantics
  match `blockingFailures` (install-repairable + owner-action → exit 1;
  advisory → never).
- [ ] `checks`/`summary` return shape matches SPEC §5.3.
- [ ] All 5 cases PASS fresh; existing doctorCommand cases stay green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- TASK-009 (expected end-state of the omp config is the pass baseline)

## Interfaces

- Consumes: `orchestration.permissionMode` (TASK-008 key path);
  TASK-009 canonical map (`yolo` + 10×`allow`); TASK-012 section header
  literal `## Unattended Completion Loop` (check 6 detection string —
  fixed in SPEC §8/§9, no code dependency).
- Produces: `inspectUnattendedMode({ projectRoot: string }) → Promise<{
  checks: CheckEntry[], summary: { permissionMode, effectiveApprovalMode,
  promptPolicyCount, guardState } }>`; doctor output section
  `[UKit] Unattended-mode checks:`.

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — `execFile('omp', ['config','get','tools.approvalMode'])` with a
5s timeout; ENOENT/timeout/nonzero → fall back to parsing
`.omp/config.yml` with `yaml` (dep exists). Do NOT let a missing omp
binary fail check 2 when the YAML read succeeds — record `detail` noting
which source was used. Reuse the `contentCheck`-style object shape from
doctor.js for consistency.

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (claude.ai code harness)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)

### RED_OUTPUT (before implementation)

```
$ yarn test tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
 FAIL  tests/core/unattendedDoctor.test.js [ tests/core/unattendedDoctor.test.js ]
Error: Failed to resolve import "../../src/core/unattendedDoctor.js" from "tests/core/unattendedDoctor.test.js". Does the file exist?
 FAIL  tests/cli/doctorCommand.test.js > runDoctor > prints the unattended-mode section with the approvalMode check line
AssertionError: expected '[UKit] Doctor report\n[UKit] Manifest…' to contain '[UKit] Unattended-mode checks:'
 FAIL  tests/cli/doctorCommand.test.js > runDoctor > a failing install-repairable unattended check drives exitCode 1
AssertionError: expected '[UKit] Doctor report…' to contain '[UKit] Unattended-mode checks:'
 FAIL  tests/cli/doctorCommand.test.js > runDoctor > an advisory unattended failure (missing guard bridge) does not drive exitCode
AssertionError: expected '[UKit] Doctor report…' to contain '[UKit] Unattended-mode checks:'
 Test Files  2 failed (2)
      Tests  3 failed | 29 passed (32)
```

### Verification Output

```
$ yarn test tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
 ✓ tests/core/unattendedDoctor.test.js (6 tests)
 ✓ tests/cli/doctorCommand.test.js (32 tests) 469ms
 Test Files  2 passed (2)
      Tests  38 passed (38)

$ yarn test tests/core/runtimeConfig.test.js tests/cli/updateCommand.test.js
 ✓ tests/cli/updateCommand.test.js (9 tests) 4ms
 ✓ tests/core/runtimeConfig.test.js (36 tests) 28ms
 Test Files  2 passed (2)
      Tests  45 passed (45)
```

- Status: PASS
- Note: Implemented `inspectUnattendedMode({ projectRoot, ompPath = 'omp' })` — 7 SPEC §8
  checks with remediation classes; `omp config get` (5s timeout, ANSI-stripped) with
  `.omp/config.yml` YAML fallback. Checks 2-4 are `applicable:false` when the project
  override file is absent (hermetic, no live-file reads); check 6 is `applicable:false`
  when neither CLAUDE.md nor AGENTS.md exists. `runDoctor` gained an optional `ompPath`
  param (test-only hermetic hook; default `'omp'` unchanged). Advisory test asserts via
  degraded guard (missing deny pattern) rather than missing bridge, because a missing
  bridge also trips the pre-existing install-repairable `omp bridge session_start`
  project-rule check. No live `.omp/`/`.ukit/` edits needed — installed state already
  satisfies the pass baseline.

## Reviewer Verdict

- VERDICT: approved_minor
- REVIEWER_MODEL: swe-2-medium
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: PASS — `yarn test tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js` 38/38 green; `yarn test tests/core/runtimeConfig.test.js tests/cli/updateCommand.test.js` 45/45 green; `node ./bin/ukit doctor` end-to-end prints `[UKit] Unattended-mode checks:` with all 7 checks passing (approvalMode sourced via live `omp config get`), exit 0.
- FINDINGS:
  - All 7 SPEC §8 checks implemented with matching labels, logic, and remediation classes; return shape matches §5.3; blocking semantics (install-repairable + owner-action → exit 1, advisory never) verified by both unit and CLI tests.
  - MINOR: check 2 only invokes `omp config get` when `.omp/config.yml` exists — SPEC §8 says try the binary first unconditionally. With no override file the check is `applicable:false`, so an omp-reported non-yolo value would be silently skipped. Harmless in practice (no project override means nothing to repair) but a slight spec deviation.
  - MINOR: check 4 `detail` overwrite — when `.omp/config.yml` is absent, the intended `detail: '.omp/config.yml absent'` is overwritten by `detail: 'N prompt policy(ies)'` (spread order bug); `applicable:false` is still set correctly. Cosmetic only.
  - Edge cases verified: missing `.omp/config.yml` → omp-dependent checks `applicable:false`; missing omp binary → YAML fallback exercised hermetically (`ompPath: '/nonexistent/...'`); invalid `permissionMode` enum → owner-action; missing bridge → advisory degraded guard; missing deny pattern → advisory partial guard.
  - Regression risk: low — `runDoctor` gained only an optional `ompPath` param (default `'omp'` unchanged); blockingFailures union is additive; all 32 pre-existing doctorCommand tests stay green.
- NEXT_STATUS_FOR_INDEX: `done`

## Reviewer Verdict (tier-qualified)

- VERDICT: approved_minor
- REVIEWER_MODEL: unic-smart (code-reviewer agent tier; harness backend: claude-opus-5)
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: PASS — `yarn test tests/core/unattendedDoctor.test.js` 6/6 green (re-run this round); prior full run `tests/core/unattendedDoctor.test.js + tests/cli/doctorCommand.test.js` 38/38 and `runtimeConfig + updateCommand` 45/45 confirmed in prior verdict; diff spot-check `18fe8602..HEAD` confirms all 7 SPEC §8 checks, correct remediation classes, and additive blockingFailures union.
- FINDINGS (preserved verbatim from prior verdict):
  - All 7 SPEC §8 checks implemented with matching labels, logic, and remediation classes; return shape matches §5.3; blocking semantics (install-repairable + owner-action → exit 1, advisory never) verified by both unit and CLI tests.
  - MINOR: check 2 only invokes `omp config get` when `.omp/config.yml` exists — SPEC §8 says try the binary first unconditionally. With no override file the check is `applicable:false`, so an omp-reported non-yolo value would be silently skipped. Harmless in practice (no project override means nothing to repair) but a slight spec deviation.
  - MINOR: check 4 `detail` overwrite — when `.omp/config.yml` is absent, the intended `detail: '.omp/config.yml absent'` is overwritten by `detail: 'N prompt policy(ies)'` (spread order bug); `applicable:false` is still set correctly. Cosmetic only.
  - Edge cases verified: missing `.omp/config.yml` → omp-dependent checks `applicable:false`; missing omp binary → YAML fallback exercised hermetically (`ompPath: '/nonexistent/...'`); invalid `permissionMode` enum → owner-action; missing bridge → advisory degraded guard; missing deny pattern → advisory partial guard.
  - Regression risk: low — `runDoctor` gained only an optional `ompPath` param (default `'omp'` unchanged); blockingFailures union is additive; all 32 pre-existing doctorCommand tests stay green.
- NEXT_STATUS_FOR_INDEX: `done`
