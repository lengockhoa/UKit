# TASK-044 — Status + doctor typed contract (Phase 7)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-044 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §13, §14, §17 Phase 7

## Goal

Add `projectImportant` to `buildStatusReport(projectRoot)` — all nine typed states (`ready`, `oversized`, `empty`, `missing`, `invalid-utf8`, `unsafe-control`, `secret-blocked`, `unsafe-type`, `unreadable`), conditional adapter wiring lines (Claude always expected; omp only when tracked/present; Codex/OpenCode fallback only when installed; uninstalled adapters are NOT failures), and honest cache labels (`Local p-cache` vs `Provider cache: unknown (host telemetry unavailable)`). Upgrade `ukit doctor` to typed remediation (`install-repairable` / `owner-action` / `advisory-host-limit`) covering every spec §14 check with per-class exit codes, replacing the generic "run ukit install" tail.

## Target Files

- `src/core/status.js` — `projectImportant` block + wiring + cache-label clarification.
- `src/cli/commands/doctor.js` — typed checks + remediation + exit-code contract.
- `tests/cli/statusCommand.test.js` — extend.
- `tests/cli/doctorCommand.test.js` — extend.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | status ready + wiring lines | `Project rules:  ready / N of 6,000 code points` + wiring line with Claude ✓; adapters reported only when installed | healthy tmp install |
| 2 | happy | doctor healthy pass | all §14 checks green → exit 0 | healthy tmp install |
| 3 | edge (state matrix) | all nine states distinct | each state fixture → exact spec §13 label line (incl. `oversized / >6,000 code points / injects first 6,000` and `unsafe symlink / not injected`) | one fixture per state |
| 4 | edge (classification) | typed remediation + exit codes | missing file/hook/settings → `install-repairable` → "Run ukit install", exit 1; oversized/empty/invalid-UTF-8/secret → `owner-action` with its exact spec §14 remediation string, exit 1; advisory host-limit alone → not necessarily exit 1 | per-class fixtures |
| 5 | edge (leak) | no content in output | status+doctor output contains no body, excerpt, or hash — including for secret-blocked state | secret + body fixtures, grep output |
| 6 | edge (conditional) | absent adapters not failures | no omp/Codex/OpenCode install → no adapter failure lines; generic report tail never claims every failure is fixed by `ukit install` | tmp install without adapters |
| 7 | edge (cache label) | provider cache unknown | output shows `Provider cache: unknown (host telemetry unavailable)`; local `prompt-cache.json` never presented as provider hit | status output assertion |
| 8 | regression | existing status/doctor suites green | no breakage to current report/checks | current suites |

## Test Files

- `tests/cli/statusCommand.test.js`
- `tests/cli/doctorCommand.test.js`

## Verification Commands

```bash
yarn vitest run tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first — `projectImportant` block absent today).
- [ ] All spec §14 checks implemented with exact remediation strings; fail-open runtime unaffected by doctor exit codes.
- [ ] No body/excerpt/hash in any status/doctor output.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-037 (`inspectProjectImportant` + `PROJECT_IMPORTANT_STATES`/`REMEDIATION`)
- TASK-038 (runtime module presence check)
- TASK-040 (manifest/wiring presence)
- TASK-041 (hook + settings wiring checks)
- TASK-042 (omp bridge check)
- TASK-043 (Codex/OpenCode fallback checks)

## Interfaces

- Consumes: `inspectProjectImportant`, `PROJECT_IMPORTANT_STATES`, `PROJECT_IMPORTANT_REMEDIATION` (TASK-037); installed-path facts from TASK-038/040/041/042/043.
- Produces: `buildStatusReport(projectRoot).projectImportant` shape `{ state, codePointCount, oversized, wiring: { claude, omp, codex, opencode } }` (no `body` field ever) consumed by CLI output and TASK-046/048 verification.

---

## Discussion

(chưa có comment)

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-6
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: 18 failed / 16 passed before implementation — e.g. `AssertionError: expected 'UKit v1.4.0 — Status\n…Prompt cache:   3 entries / 9 hits…' to contain 'Local p-cache:  3 entries / 9 hits'`; `toContain('secret-blocked')`, `toMatch(/Project rules:\s+ready \/ \d+ of 6,000 code points/)`, and all doctor typed-remediation cases failing (no Project rules checks block, generic 'Run `ukit install` to fix missing files.' tail only).
Verification Output:
$ yarn vitest run tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js
 ✓ tests/cli/statusCommand.test.js (9 tests) 149ms
 ✓ tests/cli/doctorCommand.test.js (25 tests) 470ms
 Test Files  2 passed (2)
      Tests  34 passed (34)
Status: PASS
Note: Broader tests/hooks + tests/consistency show 13 pre-existing failures from live dev-mirror (.claude/.omp copied from repo root) being ahead of worktree templates (TASK-041/042 sibling work: project-important.sh SessionStart entry, bridge edits, runtime .mjs mirrors) — unrelated to this task's files; target verification command is fully green.

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: claude-api-session (exact ID unexposed; differs from claude-opus-4-6)
EXECUTOR_MODEL: claude-opus-4-6
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: src/cli/commands/doctor.js — dead `failed` field on each projectChecks object (never read; blockingFailures uses !passed); identical `[install-repairable] Run ukit install` remedy lines repeat per failed check; generic `Re-run ukit install` hint is suppressed when an old-check failure coexists with an owner-action failure; "All checks passed." prints even when an advisory-host-limit ✗ line (unreadable) was emitted; no explicit test for the advisory-alone → no-forced-exit-1 clause (behavior implemented correctly via blockingFailures filter)
NEXT_STATUS_FOR_INDEX: approved_minor
