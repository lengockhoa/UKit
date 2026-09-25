# TASK-005 — Callsite fixes: CLI + route-task + reinject (M01-05)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008; §9; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every read-path callsite: `ukit memory search`/`recall` resolve and pass
the stable project ID; `route-task.mjs` and `reinject-context.mjs` consume
`memory-policy.mjs` for record eligibility and read-only identity; no
v2/legacy duplicate results; a null/absent project ID never widens to
cross-repo results; stale PreCompact snapshots are excluded.

## Target Files

- `src/cli/commands/memory.js` — `search` calls
  `detectProjectContext(projectRoot)` and passes `projectContext.project.id`
  (not `.name`) to `search(query,'all',10,{projectRoot, projectId})`;
  `recall` passes `projectContext.project.id` (replacing `.name` at
  line ~691) to `getContextInjection`. Null/ambiguous id → still call with
  `projectId:null` (policy denies repo-bound records — safe, not silent).
- `template_project/.claude/ukit/index/route-task.mjs` — import
  `../runtime/memory-policy.mjs`; replace `detectProjectId` (pkg-name based,
  line ~5638) usage in `buildPreviousContextSnapshot` with
  `resolveProjectIdentityMirror`; record lane filter (line ~5769
  `projectId == null || ===`) → `eligible`-equivalent: repo-bound records
  require `project_id === projectId`; `project_id == null` denied by default;
  dedup: a `record:` item and a legacy item with same `meta.legacyId`/
  `project:<id>` collapse to one; fingerprint gains `policyVersion`.
- `template_project/.claude/ukit/runtime/reinject-context.mjs` — import
  `./memory-policy.mjs`; same identity + eligibility swap in
  `buildPreviousContextLines` (line ~1092-1101); stale snapshot guard: items
  whose `valid_until <= now` or non-active status excluded (already partially
  done — unify through `eligible`); shared `previousContext.line` from state
  still preferred (unchanged).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `runMemory search` passes resolved id | foreign-project record absent, own record present | tmp repo + registry id + 2 records |
| 2 | edge (null-id) | search with `projectId:null` (no registry) | repo-bound records denied; no cross-repo leak | tmp repo, mint:false |
| 3 | edge (route) | route-task snapshot, record `project_id` foreign | record excluded from `previousContext.line` | tmp root + records.json |
| 4 | edge (reinject stale) | expired `valid_until` record | excluded from reinject lines | tmp root + expired record |
| 5 | edge (dedup) | same logical item in v2 record + legacy file | single entry in snapshot/lines | fixture with both lanes |
| 6 | regression | reinject with `memory.progressiveRetrieval:false` | `[]` — gate unchanged | config flag off |

## Test Files

- `tests/cli/memoryScopeBinding.test.js` (new) — cases 1–2.
- `tests/index/routeTaskUserLayer.test.js` (extend) — case 3, 5 (route side).
- `tests/hooks/reinjectContextHook.test.js` (extend) — cases 4–6.

## Verification Commands

```bash
yarn vitest run tests/cli/memoryScopeBinding.test.js tests/cli/memoryCommand.test.js tests/index/routeTaskUserLayer.test.js tests/hooks/reinjectContextHook.test.js tests/audit/memory.test.js
npm pack --dry-run --json
git diff --check
```

Lint/typecheck: N/A — no lint/typecheck script in package.json.
Test selection: `commands/memory.js` → tests-map `tests/audit/memory.test.js`
(+ `memoryCommand` adjacent); mirror `.mjs` → path convention
`tests/index/` + `tests/hooks/`; `npm pack` smoke per blueprint acceptance
(source+mirror parity and package artifact).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] No v2/legacy duplicate in any lane; null-ID never cross-repo;
      PreCompact stale snapshot excluded.
- [ ] `npm pack --dry-run` passes; `memory-policy.mjs` present in pack list.
- [ ] Multi-engine: claude-code/codex/omp consume same `.claude` mirrors —
      `engineConformance`/mirror-sync tests stay green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`project.id` on detectProjectContext), TASK-004
  (`memory-policy.mjs` mirror + retrieval enforcement).

## Interfaces

- Consumes: `detectProjectContext(projectRoot).project.id` (TASK-001);
  `memory-policy.mjs` `{POLICY_VERSION, eligible, resolveEffectiveScope,
  resolveProjectIdentityMirror}` (TASK-004); `search`/`getContextInjection`
  signatures unchanged.
- Produces: `(none)` — terminal callsite task; behavior contract is SPEC §5
  FR-007/FR-008.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
`recall` currently passes `projectContext.project.name` (memory.js:691) —
that IS the bug M01-05 fixes: name → stable id. Mirror `detectProjectId`
functions are replaced, not extended — one identity path per lane. Keep
`readSharedPreviousContextLine` precedence in reinject untouched.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer
- RED_OUTPUT: `× runMemory search … expected '[UKit] No memory matches found.' to contain 'mem_aaaaaaaaaaaa'`; `× route-task … expected '' to contain 'own project uses postgresql'`; `× reinject … expected '=== PROJECT CONTEXT…' to contain 'fresh postgresql note'` (4 new tests RED before implementation).

### Changes
- `src/cli/commands/memory.js`: `search` resolves `detectProjectContext(projectRoot,{homeDir})` and passes `project.id`+`project.aliases`; `recall` passes `project.id` (was `.name`) + aliases.
- `src/context/detectProjectContext.js`: `project.aliases` exposed (registry-attested names).
- `src/core/memory/projectIdentity.js` + `template_project/.claude/ukit/runtime/memory-policy.mjs`: resolvers return `aliases` from the registry entry; `eligible()` accepts `context.projectAliases` (migrated v1 records keep the legacy name as `project_id`). POLICY_VERSION unchanged (`w1-1`).
- `src/core/memory/retrieval.js`: `search`/`expand`/`getContextInjection` accept `projectAliases`; `withinScope`/anchors match bound id set.
- `route-task.mjs`: `detectProjectId` deleted → `resolveProjectIdentityMirror`; record lane filtered via `eligible` (null-id denied, foreign denied); v2/legacy dedup via `meta.legacyId`/`project:<id>`; fingerprint gains `policyVersion`.
- `reinject-context.mjs`: same identity+eligible swap; v2 record lane added to `listMemoryItems` (stale `valid_until`/non-active excluded); dedup identical; shared `previousContext.line` precedence unchanged.
- `src/core/memory/storeV2.js`: in-flight migration callers now read the store after awaiting (fixes pre-existing D2b race — was failing on baseline).
- Tests: new `tests/cli/memoryScopeBinding.test.js` (2); extended `routeTaskUserLayer` (2), `reinjectContextHook` (2), `memoryCommand` (homeDir hermetic), `memoryPolicyParity` (aliases field).

### Verification
- `yarn vitest run tests/cli/memoryScopeBinding.test.js tests/cli/memoryCommand.test.js tests/index/routeTaskUserLayer.test.js tests/hooks/reinjectContextHook.test.js tests/audit/memory.test.js` → 96/96 pass.
- `tests/consistency/memoryPolicyParity.test.js` + policy/identity/context tests → 71/71 pass.
- `npm pack --dry-run --json` → ok, `memory-policy.mjs` in pack list. `git diff --check` clean.
- NOTE: `tests/consistency/` has 27 pre-existing failures identical on baseline stash (worktree lacks installed `.claude`/`.omp` twins); unrelated to this task.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard
  Override (PLAN.md §Model-Tier Guard Override, human-approved) applied;
  verification independently re-run, not rubber-stamped.
- VERIFICATION_RERUN: PASS — `yarn vitest run` 5 files 96/96;
  `npm pack --dry-run --json` ok (600 files, `memory-policy.mjs` present);
  `git diff --check` clean.
- FINDINGS:
  - storeV2.js D2b race fix verified: concurrent callers now `await
    existing.promise` before reading the store; `failed` flag yields typed
    `migrating` state instead of silently reading a half-migrated store.
    Correct and minimal.
  - `eligible()` `projectAliases` is registry-attested only (resolver sources
    aliases from registry entry, never raw pkg name) — no cross-repo widening;
    deny-by-default on null/ambiguous binding preserved.
  - Minor: legacy `project`/`session` lane in route-task/reinject still binds
    via pkg-name/basename (`binding.names`) — intentional compat for
    name-keyed legacy items; record lane correctly uses `eligible` only.
  - Minor: reinject `listMemoryV2RecordItems` reads `records.json` directly
    rather than via a shared loader — acceptable for a read-only mirror, but
    duplicates the stale-record filter that `eligible` re-applies downstream.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C57 precedent). Reviewer independently re-ran Verification Commands.
