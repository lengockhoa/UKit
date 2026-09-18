# TASK-035 — Install ships every packaged runtime module (directory scan)

- Status: `done`
- Size: `M`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §install-completeness (ad-hoc regression fix)

## Goal

Stop the install pipeline from silently skipping runtime modules added under `templates/.claude/ukit/runtime/`. `autoDiscoverTemplates: false` plus a hardcoded per-file manifest list meant new runtime files (async-lock.mjs from TASK-028, hook-process.mjs from TASK-016, transcript-tail.mjs from TASK-017, plus silently-missing hook-input.mjs/.sh) never reached installed projects, so the installed `execution-ledger.mjs` failed to resolve `./async-lock.mjs` at hook time. Fix by shipping the runtime dir as one directory-scanned manifest item so future runtime modules install without a manifest edit.

## Target Files

- `manifests/platform.full.yaml` — replace the 9 per-file `ukit-runtime-*-script` items with one directory item `ukit-runtime-scripts` (`sourceTemplate: .claude/ukit/runtime`); re-point the 13 external `requires:` references to the new id.
- `tests/integration/installPipeline.test.js` — add generic completeness test: after install, every packaged runtime file exists installed and every relative import of an installed runtime module resolves.

## Progress

- 2026-09-17T11:22+07:00 · milestone: red-completeness-test · last-green: none (new test failed on 5 missing runtime files; existing suite RED on omp bridge import) · files: tests/integration/installPipeline.test.js · drift: none
- 2026-09-17T11:24+07:00 · milestone: green-directory-scan · last-green: tests/integration/installPipeline.test.js 130/130 · files: manifests/platform.full.yaml, tests/integration/installPipeline.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `ships every packaged .claude/ukit/runtime module so relative imports resolve in the installed tree` (parity half) | every file under `templates/.claude/ukit/runtime/` exists under `<install>/.claude/ukit/runtime/` | RED before fix: async-lock.mjs, hook-input.mjs, hook-input.sh, hook-process.mjs, transcript-tail.mjs missing |
| 2 | regression (same test, import-closure half) | every relative import of an installed runtime `.mjs` resolves to an installed file | empty failure list | RED before fix: `execution-ledger.mjs imports ./async-lock.mjs` unresolved |
| 3 | regression (pre-existing suite) | `installs a bridge that is a loadable omp hook module with a callable default export` | omp bridge loads; its `execution-ledger.mjs` import resolves | RED before fix with exact reported error |

## Test Files

- `tests/integration/installPipeline.test.js`

## Verification Commands

```bash
yarn vitest run tests/integration/installPipeline.test.js
yarn vitest run tests/hooks/ompHookBridge.test.js tests/consistency/templateParity.test.js
```

## Acceptance Criteria

- [x] Mọi test ở §Test Cases PASS (installPipeline 130/130).
- [x] Không regression ở suite liên quan (ompHookBridge + templateParity failure sets identical to clean base; remaining failures are environmental — fresh worktree lacks untracked live mirror dirs).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [x] New runtime modules install automatically (no manifest edit needed); per-file modes preserved (hook-input.sh keeps 755).

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: manifest item id `ukit-runtime-scripts` (directory item over `templates/.claude/ukit/runtime/`) — future runtime modules must be added to that directory, not as new manifest items; items that need runtime files at install time `require: [ukit-runtime-scripts]`.

---

## Discussion

### 2026-09-17 · executor · claude-code (bao-sonnet)
Design choice: buildPlan.js already expands directory `sourceTemplate`s via `walkDirectory` (exercised today by `runtime-cache`/`runtime-memory` items), so the fix is manifest-only — no new auto-discovery mechanism in src. The 9 per-file ids were removed and 13 external `requires:` references re-pointed to `ukit-runtime-scripts`; dependency ordering is trivially preserved (one item, core pack, always selected). No intentional exclusions existed in the runtime dir — `hook-input.sh`/`hook-input.mjs` were silently missing too (hooks `source` them behind a `2>/dev/null` guard). Prune safety: on reinstall, old per-file paths in `install.json` are all still active targets of the directory item, so `pruneObsoleteManagedPaths` skips them.

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- Status: PASS
- RED_OUTPUT:
  - New completeness test (before fix): `AssertionError: installed runtime tree misses packaged files: async-lock.mjs, hook-input.mjs, hook-input.sh, hook-process.mjs, transcript-tail.mjs`
  - Existing suite (before fix): `FAIL install pipeline integration > installs a bridge that is a loadable omp hook module with a callable default export — Error: Failed to load url ./async-lock.mjs (resolved id: ./async-lock.mjs) in /var/folders/.../ukit-integ-install-rCfhi8/.claude/ukit/runtime/execution-ledger.mjs. Does the file exist?` (1 failed | 128 passed)
- Verification Output:
  - `yarn vitest run tests/integration/installPipeline.test.js` → `Test Files 1 passed (1) / Tests 130 passed (130)`
  - `yarn vitest run tests/hooks/ompHookBridge.test.js tests/consistency/templateParity.test.js` → `Tests 3 failed | 72 passed (75)`; failure set byte-identical on stashed clean base (environmental: fresh worktree lacks untracked live mirror dirs `.claude/hooks`, `.claude/ukit/runtime`, `.omp/hooks/pre/ukit-bridge.js` — no collateral damage)
  - Manual install sanity: 14 runtime files installed, `hook-input.sh` mode 755 preserved, omp bridge installed
- Note: Fix is manifest-only (directory scan via existing buildPlan directory expansion); zero src changes. A one-off flaky failure in the first combined collateral run did not reproduce in 3 subsequent runs.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
