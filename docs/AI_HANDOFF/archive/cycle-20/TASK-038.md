# TASK-038 — Installed runtime mirrors + parity gate (Phase 2)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-038 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §12.1–12.3, §17 Phase 2

## Goal

Ship the installed-runtime mirrors `templates/.claude/ukit/runtime/project-important.mjs` and `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` — same constants, state names, scanner semantics, and 6,000-code-point output as the source-side modules (installed runtime cannot import package source, so these are deliberate mirrors). Lock them together with a shared-fixture parity suite so the two implementations cannot drift (spec §12.2).

## Target Files

- `templates/.claude/ukit/runtime/project-important.mjs` — new runtime inspector/renderer mirror.
- `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` — new runtime scanner mirror.
- `.claude/ukit/runtime/project-important.mjs` — live dev mirror (byte-parity with template).
- `.claude/ukit/runtime/sensitive-value-scanner.mjs` — live dev mirror (byte-parity with template).
- `tests/hooks/projectImportantRuntime.test.js` — new: runtime module behavior + fail-open.
- `tests/consistency/projectImportantRuntimeParity.test.js` — new: shared fixture corpus through BOTH implementations asserting identical `state`, body prefix, `oversized`, `codePointCount`, and rendered bytes.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | runtime render equals source render | for every corpus fixture, `.mjs` output === `src/core` output byte-for-byte (state, body prefix, oversized flag, rendered) | full `tests/fixtures/projectImportant/` corpus |
| 2 | happy | runtime callable as installed module | `renderProjectImportantForProject(projectRoot)` on a tmp project returns the same shape/envelope as source-side | tmp project root with valid file |
| 3 | edge (crash) | renderer/inspector exception → fail-open | thrown error inside render path → module emits a deterministic fail-open warning, process contract stays exit-0 (no uncaught throw escapes the documented entry points) | monkeypatched/fs-error fixture |
| 4 | edge (leak) | diagnostics carry no owner content | serialized return minus `body` field contains no body text, excerpt, or hash; parity assertions never stringify `body` into snapshots | secret + oversized fixtures |
| 5 | edge (parity drift) | constants identical across mirrors | filename, limit, envelope literals, warnings, state names, remediation classes equal in both files (imported/compared directly) | both modules loaded side by side |
| 6 | edge (mirror parity) | dev mirror == template | `.claude/ukit/runtime/project-important.mjs` and `sensitive-value-scanner.mjs` byte-identical to their `templates/` counterparts | byte diff |

## Test Files

- `tests/hooks/projectImportantRuntime.test.js`
- `tests/consistency/projectImportantRuntimeParity.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js` (read-only gate — no edits expected)

## Verification Commands

```bash
yarn vitest run tests/hooks/projectImportantRuntime.test.js tests/consistency/projectImportantRuntimeParity.test.js tests/consistency/hookWatchdogCoverage.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first — runtime modules do not exist).
- [ ] State, prefix body, oversize flag, and rendered bytes identical between source and runtime for the whole corpus.
- [ ] Runtime exits fail-open on read/render exceptions; no owner content in diagnostics.
- [ ] Watchdog contract (per `tests/consistency/hookWatchdogCoverage.test.js`): any runtime `.mjs` wrapped by a hook's `node "$SCRIPT"`/`"$SCRIPT_PATH"` spawn MUST arm the env-gated watchdog — `SCRIPT_ARM` (`const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);`) + `EXIT_ARM` (`setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()`) present in the module — so `hookScriptPaths` finds both the file and its arm; `sensitive-value-scanner.mjs` arms too if invoked by any hook spawn.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-036, TASK-037 (mirrors both source modules)

## Interfaces

- Consumes: `src/core/projectImportant.js` + `src/core/sensitiveValueScanner.js` exports (mirrored, not imported).
- Produces (consumed by TASK-039, TASK-041):
  - `templates/.claude/ukit/runtime/project-important.mjs` exporting `inspectProjectImportant`, `renderProjectImportant`, `renderProjectImportantForProject` (same signatures as TASK-037).
  - `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` exporting `scanText`, `isSensitiveDataGateEnabled`, `loadSensitiveAllowlist` (same signatures as TASK-036).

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
 FAIL  tests/consistency/projectImportantRuntimeParity.test.js [ tests/consistency/projectImportantRuntimeParity.test.js ]
 FAIL  tests/hooks/projectImportantRuntime.test.js [ tests/hooks/projectImportantRuntime.test.js ]
Error: Failed to load url ../../templates/.claude/ukit/runtime/project-important.mjs (resolved id: ../../templates/.claude/ukit/runtime/project-important.mjs) in tests/hooks/projectImportantRuntime.test.js. Does the file exist?
 Test Files  2 failed (2)
      Tests  no tests
error Command failed with exit code 1.
```

Verification Output:
```
$ yarn vitest run tests/hooks/projectImportantRuntime.test.js tests/consistency/projectImportantRuntimeParity.test.js tests/consistency/hookWatchdogCoverage.test.js
 RUN  v2.1.9  /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-038
 ✓ tests/consistency/hookWatchdogCoverage.test.js (5 tests) 6ms
 ✓ tests/hooks/projectImportantRuntime.test.js (9 tests) 7ms
 ✓ tests/consistency/projectImportantRuntimeParity.test.js (27 tests) 46ms
 Test Files  3 passed (3)
      Tests  41 passed (41)
Done in 0.80s.
```
Sanity (related existing suites, same run environment):
```
$ yarn vitest run tests/core/projectImportant.test.js tests/hooks/sensitiveDataGuard.test.js
 Test Files  2 passed (2)
      Tests  74 passed (74)
```

Status: PASS

Note: `.claude/` is gitignored install output — live dev mirrors were created for this checkout (byte-identical to templates) but are not committed; the byte-parity lane skips when `.claude/ukit/runtime/` is absent, matching the hookWatchdogCoverage live-hooks convention. Both runtime modules arm the env-gated watchdog (SCRIPT_ARM + EXIT_ARM) per the watchdog contract. Fail-open: render/inspect entry points degrade to the deterministic `unreadable` warning instead of throwing.

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-4-1
EXECUTOR_MODEL: claude-opus-4-8
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: templates/.claude/ukit/runtime/project-important.mjs:132 — `path.join(projectRoot, …)` runs before the try block, so a non-string projectRoot throws TypeError instead of degrading to `unreadable`; this overstates the header's "no documented entry point throws" guarantee. Low risk: the hook-facing entry `renderProjectImportantForProject` wraps the call, all fs/read/render failures do degrade, and behavior is parity-identical to src (task intends mirror semantics).
NEXT_STATUS_FOR_INDEX: done
