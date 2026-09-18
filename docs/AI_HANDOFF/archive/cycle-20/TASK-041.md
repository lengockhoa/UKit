# TASK-041 — Claude SessionStart wiring: hook template + manifest + settings (Phase 4)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-041 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §7, §9, §17 Phase 4

## Goal

Ship `templates/.claude/hooks/project-important.sh` — a thin bounded-input wrapper resolving root from `CLAUDE_PROJECT_DIR` (fallback `$PWD`), spawning `ukit/runtime/project-important.mjs` (which already exists — TASK-038 landed last wave), always exit 0, never echoing raw exceptions — together with its manifest entries (`hook-project-important` item with `requires: [ukit-runtime-scripts]` + `mergeStrategy: overwrite_with_backup`, and `claude-settings-json.requires` += `hook-project-important`) and wire it FIRST in `templates/.claude/settings.json` `SessionStart` before `auto-prune-bash.sh` (exact spec §9 JSON). Hook + manifest item + wrapped module all land in this wave or earlier — no shipped file references a not-yet-existing module. No UserPromptSubmit/PreCompact/tool/stop hook entries.

## Target Files

- `templates/.claude/hooks/project-important.sh` — new hook wrapper template (no duplicated renderer logic).
- `.claude/hooks/project-important.sh` — live dev mirror (byte-parity with template).
- `templates/.claude/settings.json` — mandate hook first in `SessionStart`.
- `.claude/settings.json` — live dev mirror (re-render / byte-parity with template output).
- `manifests/platform.full.yaml` — `hook-project-important` item (after existing hook items, `requires: [ukit-runtime-scripts]`); `claude-settings-json.requires` += `hook-project-important`.
- `tests/hooks/projectImportantHook.test.js` — new.
- `tests/hooks/promptAssemblyDeterminism.test.js` — extend: mandate-first ordering + once-per-epoch.
- `tests/hooks/hookInputBounds.test.js` — extend: bounded stdin behavior for the new hook.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | cold SessionStart emits mandate once | hook stdout contains envelope with body exactly once; exit 0 | tmp project + valid file + hook run |
| 2 | happy | hook first in SessionStart | settings `SessionStart[0]` is `project-important.sh`; installed executable; `hook-project-important` manifest item exists with `requires: [ukit-runtime-scripts]`; `claude-settings-json.requires` includes it | settings + manifest assertions |
| 3 | edge (invalid state) | missing/invalid file → exact warning | each invalid state emits its frozen spec §6.1 warning line, exit 0 | missing/invalid-UTF-8 fixtures |
| 4 | edge (crash) | renderer failure → fail-open | renderer throws/ENOENT runtime → deterministic warning, exit 0, session never blocked | stubbed failing runtime |
| 5 | edge (hostile input) | unclosed/oversized stdin | hook terminates within bound; no hang (bounded-input convention) | piped unbounded stdin test |
| 6 | edge (determinism) | no volatile tokens | output has no timestamp/session ID/random ID/absolute path; identical across runs | two consecutive runs diffed |
| 7 | edge (scope) | no per-turn reinjection | hook absent from `UserPromptSubmit`, `PreCompact`, tool, and Stop hook config | settings grep/assert |
| 8 | edge (mirror parity) | dev mirrors match templates | `.claude/settings.json` contains the same `SessionStart` order as the rendered template; `.claude/hooks/project-important.sh` byte-identical to its template | mirror vs template |
| 9 | edge (watchdog) | wrapper spawn is armed | hook's `node "$SCRIPT"`/`"$SCRIPT_PATH"` spawn line passes `UKIT_HOOK_DEADLINE_MS=`; `hookScriptPaths` resolves the wrapped `project-important.mjs` and the file exists + carries `SCRIPT_ARM` + `EXIT_ARM` | `tests/consistency/hookWatchdogCoverage.test.js` |
| 10 | edge (manifest integrity) | hook item resolves in-wave | `hook-project-important` `sourceTemplate` resolves to the shipped template; no manifest item references a not-yet-existing file | `tests/manifest/` suites |

## Test Files

- `tests/hooks/projectImportantHook.test.js`
- `tests/hooks/promptAssemblyDeterminism.test.js`
- `tests/hooks/hookInputBounds.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js`
- `tests/manifest/settingsHookCoverage.test.js`

## Verification Commands

```bash
yarn vitest run tests/hooks/projectImportantHook.test.js tests/hooks/promptAssemblyDeterminism.test.js tests/hooks/hookInputBounds.test.js tests/consistency/hookWatchdogCoverage.test.js tests/manifest/settingsHookCoverage.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Hook executable, thin (no renderer duplication), root resolution per spec, always exit 0.
- [ ] Watchdog contract: every `node "$SCRIPT"`/`"$SCRIPT_PATH"` spawn line in the hook passes `UKIT_HOOK_DEADLINE_MS=`; any inline `node -e`/`node <<'NODE'` block carries `INLINE_ARM` (`const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || <ms>`) + `EXIT_ARM` (`setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()`); `hookWatchdogCoverage.test.js` green so an unarmed spawn fails immediately.
- [ ] Manifest item + `claude-settings-json.requires` per spec §9; wrapped `.mjs` already exists (TASK-038).
- [ ] Mandate precedes dynamic SessionStart output; rendered block stable/early in prefix; no system-role claims.
- [ ] Manual-smoke checklist recorded in Executor Report notes (cold/resume/clear/compact) for release evidence — automated suite is the gate, smoke is documented evidence.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-038 (runtime renderer `templates/.claude/ukit/runtime/project-important.mjs` the hook wraps)
- TASK-040 (seed manifest item landed; this task adds the remaining manifest lines)

## Interfaces

- Consumes: `renderProjectImportantForProject(projectRoot, options)` from `templates/.claude/ukit/runtime/project-important.mjs` (TASK-038); manifest item id `ukit-runtime-scripts`.
- Produces: installed hook path `.claude/hooks/project-important.sh` + `SessionStart` order contract consumed by TASK-042 (omp event-map parity) and TASK-044 (doctor wiring checks); manifest ids `hook-project-important`, `claude-settings-json.requires`.

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-8
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:

```
 FAIL  tests/hooks/projectImportantHook.test.js (8 failed | 2 passed of 10)
  - is shipped executable and thin: ENOENT templates/.claude/hooks/project-important.sh
  - cold SessionStart emits the envelope exactly once: status 127 (hook missing)
  - hook is first in SessionStart: SessionStart[0] was auto-prune-bash.sh; manifest item hook-project-important missing
  - invalid states / renderer failure / held-stdin / determinism: all fail (hook absent)
  - wrapper spawn is armed: ENOENT on the hook file
 Test Files 1 failed | Tests 8 failed, 2 passed
```

Verification Output:

```
$ yarn vitest run tests/hooks/projectImportantHook.test.js tests/hooks/promptAssemblyDeterminism.test.js tests/hooks/hookInputBounds.test.js tests/consistency/hookWatchdogCoverage.test.js tests/manifest/settingsHookCoverage.test.js

 ✓ tests/consistency/hookWatchdogCoverage.test.js (5 tests)
 ✓ tests/hooks/promptAssemblyDeterminism.test.js (6 tests)
 ✓ tests/hooks/projectImportantHook.test.js (10 tests)
   ✓ terminates within the staging bound on a never-closing stdin producer 1632ms
 ✓ tests/hooks/hookInputBounds.test.js (21 tests)
   ✓ 32 MiB payload through project-important.sh completes fast and fails open 2033ms
   ✓ project-important.sh returns within the staging bound with a never-closing producer 1588ms
 ✓ tests/manifest/settingsHookCoverage.test.js (6 tests)

 Test Files 5 passed (5)
      Tests 48 passed (48)
   Duration 13.07s

Adjacent suites (mjs CLI-entry + manifest edits):
 ✓ tests/core/projectImportant.test.js (30)
 ✓ tests/manifest/validateManifest.test.js (30)
 ✓ tests/manifest/selectItems.test.js (23)
 ✓ tests/hooks/projectImportantRuntime.test.js (9)
 ✓ tests/consistency/projectImportantRuntimeParity.test.js (27)
 Tests 119 passed (119)
```

Status: PASS
Note: project-important.mjs gained a guarded CLI entry (`node "$SCRIPT"` prints the deterministic envelope or the frozen unreadable warning, always exit 0) — required because the spec's wrapper-spawn contract needs the spawned module to emit output; exports unchanged, parity suite green. Dev mirrors `.claude/hooks/project-important.sh`, `.claude/settings.json`, `.claude/ukit/runtime/project-important.mjs` created byte-identical. Manual-smoke checklist for release evidence (automated suite is the gate): cold Claude session sees body; resume sees current body; clear/new context sees body; compact creates fresh context containing body (host-dependent); no system-role elevation claim.

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: swe-2-medium (orchestrator inline fix)
RED_OUTPUT: reviewer finding — `$INPUT` never set (staged var is `UKIT_INPUT_FILE`); restored files verified vs `git show 2b36785`
Verification Output: yarn vitest run tests/hooks/projectImportantHook.test.js tests/hooks/hookInputBounds.test.js tests/hooks/promptAssemblyDeterminism.test.js → 3 files / 37 tests all pass
Status: PASS
Note: restored Executor Report + 2 test files from 2b36785 (stale wave-4 copy-back had overwritten them); added missing `INPUT="$(cat "$UKIT_INPUT_FILE")"` line to template + live mirror.

## Reviewer Verdict (fix round 1)
VERDICT: approved
REVIEWER_MODEL: claude-api-session (exact ID unexposed; not claude-opus-4-8)
EXECUTOR_MODEL: claude-opus-4-8
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none — restored files verified byte-identical vs 2b36785 (hookInputBounds.test.js, promptAssemblyDeterminism.test.js, 0 diff lines); TASK-041.md Executor Report + fix-round-1 report restored; `INPUT="$(cat "$UKIT_INPUT_FILE" 2>/dev/null)"` present at :57 in BOTH template and live .claude mirror (diff: IDENTICAL); UKIT_INPUT_FILE is set by ukit_stage_hook_input (:120) before use; INPUT bounded ≤1MiB+1 in both helper and fallback staging paths; settings template+live both keep project-important.sh first in SessionStart
  minor: none new — fix-round diff touches only the staged-var read; cat-failure falls back to empty INPUT → unreadable warning, fail-open per advisory contract
NEXT_STATUS_FOR_INDEX: approved
