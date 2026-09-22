# TASK-003 — Hook deadline audit + missing watchdogs

- Status: `approved_minor`
- Size: `M`
- Owner: `-`
- Reviewer: `devin/swe-2`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 T5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007; §8 error handling
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the stall class where a wedged hook hangs the tool chain: every shipped
file in `templates/.claude/hooks/` must carry a bounded self-deadline
(`HOOK_DEADLINE_MS` arm, `deadlineMs` ctx param, or bounded
`ukit_stage_hook_input` staging) or a documented fail-open header — and the
existing coverage test must prove it for `.mjs` and non-node `.sh` hooks too,
not just node-spawning `.sh` files.

## Target Files

- `tests/consistency/hookWatchdogCoverage.test.js` — extend `scanHooksDir`
  (:105-161): (a) include `.mjs` hook files — pass when the file contains
  `HOOK_DEADLINE_MS`/`deadlineMs` usage (module-step contract) or an armed
  `setTimeout` watchdog; (b) `.sh` hooks with NO node spawn — pass when the
  file sources `hook-input.sh`/`ukit_stage_hook_input` (bounded staging) OR its
  header comment documents fail-open posture (`/fail-open|fail open|bounded/i`).
- `templates/.claude/hooks/*.sh` + `.claude/hooks/*.sh` — add the missing
  watchdog/staging/header ONLY where the extended scan reports a gap. Known
  suspects from the planner audit (verify, don't assume):
  `reinject-context.sh` (no `ukit_stage_hook_input`, no node spawn),
  `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `session-episode.sh`
  (node spawns but no staging helper — check whether their stdin read is
  bounded). Mirror every template edit byte-identically into `.claude/hooks/`.
- `docs/AI_REPORT/archive/2026-09-20-AI_FREEZE_AUDIT.md` — only if a hook's
  posture row changes (e.g. a hook gains a watchdog it previously lacked);
  the c33FreezeAudit test pins surface names + verdict labels, not details.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | extended scan passes on the real shipped hook set | `scanHooksDir` reports zero unarmed hooks after fixes | `templates/.claude/hooks/` (22 .sh + 3 .mjs + session-start.md excluded — not executable) |
| 2 | edge (kind: synthetic gap) | self-check: a synthetic `.sh` with a bare `node -e` block and no arm is flagged | scanner returns the file in `unarmedInline` | inline synthetic source string (pattern already in file :244-257) |
| 3 | edge (kind: file class) | `.mjs` hook without any deadline mechanism is flagged; one with `deadlineMs` ctx passes | scanner covers `.mjs` files, not just `.sh` | synthetic `.mjs` sources |
| 4 | edge (kind: posture) | `.sh` with no node spawn AND no staging helper AND no fail-open header is flagged | three-way OR enforced | synthetic source |
| 5 | regression | pre-existing armed hooks still pass (skill-router.sh per-block arms, block-dangerous.mjs deadlineMs) | no new failures on already-compliant hooks | current shipped files |

## Test Files

- `tests/consistency/hookWatchdogCoverage.test.js` — extended scanner + all cases above.

## Verification Commands

```bash
yarn test tests/consistency/hookWatchdogCoverage.test.js tests/consistency/templateParity.test.js tests/hooks/hookInputBounds.test.js tests/hooks/hookStageTiming.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED first: extended scanner flags at least one real gap — `reinject-context.sh` is the prime suspect).
- [ ] Audit table appended to this file's Discussion listing every hook + its posture (deadline-armed / bounded-staging / documented fail-open).
- [ ] Every `templates/.claude/hooks/*` edit mirrored byte-identically into `.claude/hooks/`.
- [ ] No `execFileSync`/`Atomics.wait` introduced anywhere in hooks.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: existing scanner helpers in the test file (`extractInlineBlocks`, `wrapperSpawnSites`, `hookScriptPaths`, `INLINE_ARM`/`EXIT_ARM*` regexes); `ukit_stage_hook_input` from `templates/.claude/ukit/runtime/hook-input.sh`.
- Produces: none — test + hook posture only.

---

## Discussion

### 2026-09-22 · planner · devin/swe-2
Planner pre-audit (grep-based, executor must verify): hooks WITHOUT `ukit_stage_hook_input`: auto-prune-bash.sh, reinject-context.sh, reset-compact-pressure.sh, session-episode.sh. Of these, reinject-context.sh also has NO node spawn — it is the most likely true gap (pure bash, unbounded stdin read?). The .mjs hooks (block-dangerous, sensitive-data-guard, record-execution) all reference deadlineMs/HOOK_DEADLINE_MS already. `session-start.md` is documentation, not a hook — exclude it explicitly in the scanner.

### 2026-09-22 · executor · C45T003 — hook deadline audit table

Scan: 23 `.sh` + 3 `.mjs` in `templates/.claude/hooks/` (`session-start.md` excluded — documentation, not executable). Posture per file:

| Hook | Posture |
|------|---------|
| auto-allow-bash.sh | bounded staging (`ukit_stage_hook_input`) + per-block INLINE_ARM/EXIT_ARM (2 `node -e`) |
| auto-prune-bash.sh | deadline-armed inline `node -e` (8000ms, emitting exit-0 arm); no stdin staged (SPEC §14) |
| block-dangerous.mjs | `deadlineMs` ctx + `HOOK_DEADLINE_MS` env + armed `setTimeout` (fail-closed exit 2) |
| block-dangerous.sh | bounded staging + wrapper spawn passes `UKIT_HOOK_DEADLINE_MS` → armed .mjs |
| completion-gate.sh | bounded staging + wrapper spawn `node "$SCRIPT" --evaluate-stop` with `UKIT_HOOK_DEADLINE_MS` + bash-side `__ukit_coord_ms` bound |
| compress-output.sh | bounded staging (32MB temp-file) + wrapper spawn with `UKIT_HOOK_DEADLINE_MS` |
| context-hardcap-gate.sh | bounded staging + armed heredoc (emitting exit-0 arm) |
| context-window-guard.sh | bounded staging + armed heredoc (exit-0 arm + AbortController) |
| handoff-model-guard.sh | bounded staging + armed heredoc (emitting exit-0 arm) |
| handoff-resume.sh | bounded staging + armed heredoc |
| post-edit-verify.sh | bounded staging + wrapper spawn with `UKIT_HOOK_DEADLINE_MS` |
| pre-edit-backup.sh | bounded staging + wrapper spawn with `UKIT_HOOK_DEADLINE_MS` |
| project-important.sh | bounded staging (1MB) + wrapper spawn with `UKIT_HOOK_DEADLINE_MS` |
| protect-files.sh | bounded staging + armed `node -e` block |
| record-execution.mjs | `deadlineMs` ctx param (module-step contract) |
| record-execution.sh | bounded staging (32MB temp-file) + wrapper spawn with `UKIT_HOOK_DEADLINE_MS` → armed .mjs |
| reinject-context.sh | env-prefixed wrapper spawn `UKIT_HOOK_DEADLINE_MS=… node "$SCRIPT_PATH"` → armed `runtime/reinject-context.mjs` (SCRIPT_ARM + emitting exit-0 arm). **Was the real gap**: pre-fix `WRAPPER_SPAWN` was blind to env-prefixed line-start spawns, so the file scanned as "no node spawn" with no staging/fail-open header → flagged `unarmedNoSpawn`. Fixed by extending `WRAPPER_SPAWN`, not by editing the hook. |
| reset-compact-pressure.sh | deadline-armed inline `node -e` (8000ms); no stdin staged (SPEC §14) |
| sensitive-data-guard.mjs | `deadlineMs` ctx + `HOOK_DEADLINE_MS` env + armed `setTimeout` (fail-closed) |
| sensitive-data-guard.sh | bounded staging + wrapper spawn with `UKIT_HOOK_DEADLINE_MS` → armed .mjs |
| session-episode.sh | two deadline-armed `node -e` blocks (2000ms gate, 5000ms extract); no staging helper — never reads stdin payload |
| skill-router.sh | bounded staging + 3 armed `node -e` guards + armed heredoc + wrapper spawn (`$THRESHOLD_SCRIPT`) |
| stale-spec-guard.sh | bounded staging + armed `node -e` + wrapper spawn with `UKIT_HOOK_DEADLINE_MS` |
| task-watchdog.sh | bounded staging (64KB) + armed heredoc |
| verification-guard.sh | bounded staging + armed heredoc (emitting arm) |
| vision-router.sh | bounded staging + armed heredoc (8000ms) |
| session-start.md | excluded — documentation, not a hook |

Result: zero unarmed hooks after the scanner fix. No `.sh`/`.mjs` hook file was edited — every suspect was already armed; the gap was scanner blindness. No `execFileSync`/`Atomics.wait` introduced (test file only). Live `.claude/hooks/` byte-parity verified by the in-file mirror test.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp (Oh My Pi)
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: C45T003 (task executor)
- RED_OUTPUT: `pre-fix hasNodeSpawn: false` / `pre-fix no-spawn lane bounded: false => FLAGGED unarmedNoSpawn: true` — the extended scanner flags `templates/.claude/hooks/reinject-context.sh` as a real gap: its spawn line `UKIT_HOOK_DEADLINE_MS=… node "$SCRIPT_PATH"` is env-prefixed at line start, invisible to the pre-fix `WRAPPER_SPAWN` regexes, and it has no `ukit_stage_hook_input` call or fail-open header.

### What changed

- `tests/consistency/hookWatchdogCoverage.test.js` only — no hook file needed a watchdog; every suspect was already armed.
  - `WRAPPER_SPAWN` gained a third pattern for env-prefixed line-start spawns (`ENV=… node "$SCRIPT_PATH"`), closing the reinject-context.sh blind spot.
  - `scanHooksDir` refactored onto a pure `scanHookSource(entry, source, label)` returning `{unarmedInline, unarmedWrappers, unarmedScripts, unarmedMjs, unarmedNoSpawn}`.
  - New `.mjs` lane: pass on `HOOK_DEADLINE_MS`/`deadlineMs` usage or an armed `setTimeout`.
  - New no-node-spawn `.sh` lane: pass on `ukit_stage_hook_input`/`source … hook-input.sh` in non-comment code, or a fail-open/bounded posture in the contiguous header comment block.
  - `session-start.md` excluded by the `.sh`/`.mjs` extension filter.
  - 4 synthetic self-check tests added (bare `node -e`, bare/armed `.mjs`, three-way no-spawn OR, env-prefixed wrapper recognition).

### Test cases

| # | Result |
|---|--------|
| 1 extended scan on shipped set | PASS — zero unarmed hooks (23 .sh + 3 .mjs) |
| 2 synthetic bare `node -e` flagged | PASS |
| 3 `.mjs` without deadline flagged; `deadlineMs` passes | PASS |
| 4 no-spawn `.sh` three-way OR | PASS |
| 5 pre-existing armed hooks still pass | PASS |

### Verification

`yarn test tests/consistency/hookWatchdogCoverage.test.js` → 9/9 PASS.
`yarn test … templateParity hookInputBounds hookStageTiming` → 46/47 PASS; the single failure is `templateParity` on `.claude/ukit/runtime/output-compression.mjs` — a sibling wave-1 task's mid-flight template edit (live mirror not yet synced), unrelated to this task's files. Hook-dir byte parity is verified by the in-file mirror test (PASS).

STATUS: DONE — pending_review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (same model as executor — permitted via human-approved Model-Tier Guard Override, PLAN.md §162)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn test tests/consistency/hookWatchdogCoverage.test.js tests/consistency/templateParity.test.js tests/hooks/hookInputBounds.test.js tests/hooks/hookStageTiming.test.js
  result: 47 pass / 0 fail (4 files) — the templateParity failure the executor saw is resolved (sibling mirror now synced)
TEST_PLAN_COVERAGE: all-followed — 5/5 cases: shipped-set scan (23 .sh + 3 .mjs, session-start.md excluded) + 4 synthetic self-checks (bare node -e, .mjs lane, no-spawn three-way OR, env-prefixed wrapper). RED_OUTPUT is a real pre-fix flag excerpt.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: tests/consistency/hookWatchdogCoverage.test.js:131 — .mjs lane passes on any `setTimeout(` occurrence, not specifically an armed watchdog; a stray debounce timer would satisfy it. Low risk today (all 3 shipped .mjs carry deadlineMs/HOOK_DEADLINE_MS); tighten to the armed-arm regex if a bare-timer .mjs ever ships.
    - file: tests/consistency/hookWatchdogCoverage.test.js:152 — no-spawn .sh lane accepts a `fail-open|fail open|bounded` match anywhere in the contiguous header comment; an unrelated "bounded" mention would satisfy it. Documented heuristic, acceptable.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: The real gap was scanner blindness (env-prefixed line-start spawn), not a missing watchdog — verified reinject-context.mjs:36-47 arms SCRIPT_ARM + emitting exit-0 arm. Audit table in Discussion is accurate against the shipped set.
