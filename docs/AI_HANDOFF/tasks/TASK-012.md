# TASK-012 — Audit: installed mirror + omp/codex payload

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,e), FR-003, FR-006; §6 row TASK-012
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the shipped runtime mirror and engine payload —
`template_project/.claude/ukit/{index,runtime}/**` (49 files), `skill-router-state.json`,
`template_project/.omp/**` (11), `template_project/.codex/**` (2),
`template_project/.ukit/**` (1) — for logic bugs in the `.mjs` helpers, `src/`↔`.mjs`
twin drift, installed-mirror vs template drift, omp bridge defects, and dead payload;
fix real defects with regression tests.

Installed surfaces audited for drift (fixes land in the owning template files +
`scripts/install/sync-installed-mirror.mjs` re-run, never by editing installed files
directly — except where an installed file has no template source, which is itself a
finding): `.claude/ukit/**`, `.claude/settings.json` (template owned by TASK-013),
`.claude/{hooks,skills,agents,commands,config}/**` (templates owned by TASK-011/013),
`.codex/{settings.json,README.md}` (template owned by this task).

## Target Files

- `template_project/.claude/ukit/**`, `template_project/.omp/**`, `template_project/.codex/**`, `template_project/.ukit/**` — audit scope + fix surface
- `.claude/ukit/**`, `.claude/settings.json`, `.claude/{hooks,skills,agents,commands,config}/**`, `.codex/{settings.json,README.md}` — installed mirrors: audit/drift-check only; fix via owning template + sync script (`.claude/settings.json` template belongs to TASK-013 — report drift in Discussion, do not edit the template here)

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `route-task.mjs`/`query-index.mjs` produce identical routing/query output as their `src/` counterparts on the same fixture input | byte/JSON-equal output | fixture task + index |
| 2 | edge (drift) | `diff -rq .claude/ukit template_project/.claude/ukit` and `diff -q .codex/settings.json template_project/.codex/settings.json` — every difference is either documented runtime state (`*.json*` caches, `.ukit/`, logs) or a defect; `detectProjectContext.js` present-only-in-installed is resolved (add to template or remove from installed); `.codex` settings drift resolved | zero unexplained diffs | current repo state |
| 3 | edge (malformed input) | `hook-input.mjs`/`hook-payload-store.mjs` on oversized or malformed hook payload → bounded read + salvage, no crash/hang | defined degrade path | oversized payload fixture |
| 4 | edge (concurrency) | `async-lock.mjs` under two competing lock holders → serialized access, stale-lock reclaim works after holder death | second holder acquires after timeout/reclaim | 2 processes, 1 lock, kill holder |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/mirrorPayload.test.js` — new file for cases 1–5.
- Existing coverage: `tests/consistency/{installedMirrorSync,templateParity,ompAgentParity,ompCommandParity,ompContextLayer,ompDocsSync,projectImportantRuntimeParity,runtimeConfigParity,cliAndMirrorSafety}.test.js`, `tests/hooks/{ompHookBridge,asyncLock,executionLedger,resumableRunWiring,hookTelemetry,outputCompressionHook,reinjectContextHook,transientFsRetry,withFileLock}.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/mirrorPayload.test.js tests/consistency/installedMirrorSync.test.js tests/consistency/templateParity.test.js tests/consistency/ompAgentParity.test.js tests/consistency/ompCommandParity.test.js tests/consistency/ompContextLayer.test.js tests/consistency/ompDocsSync.test.js tests/consistency/projectImportantRuntimeParity.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/cliAndMirrorSafety.test.js tests/hooks/ompHookBridge.test.js tests/hooks/asyncLock.test.js tests/hooks/executionLedger.test.js tests/hooks/resumableRunWiring.test.js tests/hooks/hookTelemetry.test.js tests/hooks/outputCompressionHook.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/transientFsRetry.test.js tests/hooks/withFileLock.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Mirror drift resolved or each remaining diff documented as runtime state (incl. `.codex/settings.json` and `detectProjectContext.js`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `src/decision/*` (TASK-008), `src/index/*` (TASK-007), `src/core/*` (TASK-002..006) — the `.mjs` twins mirror these; read-only consumption, no `src/` edits here.
- Produces: shipped `.mjs` helper contracts (`route-task`, `unic-decision`, `hook-*`, `safe-patch`, `resumable-run`, `stop-coordinator`) consumed by hooks (TASK-011) and all 3 engines — signatures and stdout shapes must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Known drift seeds: `.claude/ukit/index/detectProjectContext.js` exists installed but
not in template — resolve direction deliberately (probably belongs in template since
`detectProjectContext` is real source in `src/context/`). `.codex/settings.json`
DIFFERS from `template_project/.codex/settings.json` today — real drift, resolve via
template + sync. `skill-router-state.json` differs installed-vs-template — likely
runtime state, verify. `resumable-run.mjs` was a BUG-C23-04 fix site (import-time
timer) — check siblings in `runtime/`.

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Plan-review R2: count corrected 53 → 49 (`.claude/ukit` actual); installed
`.claude/{hooks,skills,agents,commands,config}` mirrors + `.codex/*` now named
explicitly as audit-only surfaces — their fix surface stays in the owning template
tasks (011/013) + this task's `template_project/.codex/**`, keeping wave-1 Target
Files disjoint.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
