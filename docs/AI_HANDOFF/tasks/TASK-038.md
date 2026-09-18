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
