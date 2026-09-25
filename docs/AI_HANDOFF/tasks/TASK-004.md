# TASK-004 — Policy wiring: retrieval.js + shipped mirror (M01-04)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, FR-006, FR-008; §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make `src/core/memory/policy.js` the single eligibility source of truth:
`retrieval.js` consumes it (replacing `recordWithinScope`/`withinScope`
internals) plus the typed loader, and a self-contained mirror
`memory-policy.mjs` ships under `template_project/.claude/ukit/runtime/` so
route-task/reinject (TASK-005) use the same policy version.

## Target Files

- `src/core/codeintel/analogy.js` — adapt `loadV2Records` consumer to typed result (non-`ok` → memory-unavailable).
- `src/core/memory/retrieval.js` — replace `recordWithinScope`/`withinScope`
  filtering with `eligible(record, ctx, policy)`; `queryV2Records` consumes
  `{state, records}` from `loadV2Records`: legacy fallback ONLY on
  `state ∈ 'missing'|'empty'` — `'corrupt'|'disabled'|'migrating'` return no
  records AND no legacy fallback (FR-008); `search`/`expand`/
  `getContextInjection` apply `eligible` to the v2 lane; `expand` related
  items filtered by `eligible`; cache key (`buildContextRequestKey`) gains
  `policyVersion: POLICY_VERSION`. `expand`/`search` accept resolved
  `projectId` and deny when scope is repo-bound but id is null/ambiguous.
- `template_project/.claude/ukit/runtime/memory-policy.mjs` (new) —
  self-contained (no `src/` imports) mirror exporting `POLICY_VERSION`
  (identical string), `resolveEffectiveScope`, `eligible` (same semantics),
  and `resolveProjectIdentityMirror(rootDir)` — read-only: reads
  `~/.ukit/storage/projects/registry.json` (via `os.homedir()`), matches
  canonical realpath + git `commondir` + alias with ambiguity; NEVER mints,
  NEVER writes; corrupt/missing registry → `{projectId:null,
  source:'unverified'}`. Ships via the `ukit-runtime-scripts` directory
  manifest item — no manifest edit.
- `tests/consistency/memoryPolicyParity.test.js` (new) — imports both modules,
  asserts `POLICY_VERSION` equality and identical `eligible`/
  `resolveEffectiveScope` verdicts over a shared fixture matrix (≥10 cases
  covering every deny reason).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `search` repo query, resolved projectId | only matching-project records returned | tmp store: 2 records, different `project_id` |
| 2 | edge (null-id) | `project_id:null` record in repo query | excluded (default deny); included under explicit compat policy | null-id record + matching record |
| 3 | edge (corrupt fallback) | corrupt v2 store + legacy items present | `search` returns `[]` — NO legacy injection; file bytes unchanged | corrupt records.json + legacy projects/*.json |
| 4 | edge (missing→legacy) | missing v2 store + legacy items | legacy lane serves (compat preserved) | legacy-only tmp repo |
| 5 | unit | `expand` related items via `eligible` | foreign-project related ids excluded | target + foreign record same type |
| 6 | happy (parity) | src vs mirror verdicts | identical `POLICY_VERSION`; identical `{ok,reason}` on fixture matrix | shared inline matrix |
| 7 | edge (mirror readonly) | mirror resolver on missing registry | `{projectId:null, source:'unverified'}`, no file created | tmp HOME without registry |

## Test Files

- `tests/core/memoryRetrieval.test.js` (extend) — cases 1–5.
- `tests/consistency/memoryPolicyParity.test.js` (new) — cases 6–7.

## Verification Commands

```bash
yarn vitest run tests/core/memoryRetrieval.test.js tests/consistency/memoryPolicyParity.test.js tests/core/memoryLoaderStates.test.js tests/core/analogy.test.js
git diff --check
```

Lint/typecheck: N/A — no lint/typecheck script in package.json.
Test selection: `retrieval.js` → tests-map `tests/core/memoryRetrieval.test.js`;
mirror `.mjs` under `template_project/.claude/**` → path convention
`tests/core/*Parity*` + `tests/index/`; `analogy.test.js` added because
`analogy.js` consumes `loadV2Records` (signature changed in TASK-003).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] `retrieval.js` contains no private scope/status/TTL logic — all via
      `policy.js`; `POLICY_VERSION` identical in both modules.
- [ ] Corrupt/disabled/migrating → no legacy fallback; missing/empty →
      legacy compat preserved.
- [ ] `analogy.js` adapted to typed loader (non-`ok` → memory-unavailable).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (`policy.js` exports), TASK-003 (`{state, records}` loader).

## Interfaces

- Consumes: `POLICY_VERSION`, `resolveEffectiveScope`, `eligible` (TASK-002);
  `loadV2Records` → `{state, records}` (TASK-003);
  `resolveProjectIdentity` via `detectProjectContext` (TASK-001, for
  `projectId` plumbing).
- Produces: `template_project/.claude/ukit/runtime/memory-policy.mjs`
  exports `{POLICY_VERSION, resolveEffectiveScope, eligible,
  resolveProjectIdentityMirror}` — imported by TASK-005's route-task/reinject
  edits; `retrieval.js` `search(query, scope, limit, {projectRoot,
  projectId})` signature unchanged (projectId now enforced).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Mirror placed under `runtime/` (not `index/`) because the manifest ships the
whole runtime dir via `ukit-runtime-scripts` — verified platform.full.yaml
~line 1471. `index/` files need per-file manifest items; avoid the extra
surface. Mirror is read-only by contract: minting stays src-side.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (VariedQuail) / RED_OUTPUT: `5 failed | 16 passed` — parity suite failed to load missing `memory-policy.mjs`; retrieval cases failed on `expected [] to include 'mem_…'` (records returned unfiltered pre-policy).
- STATUS: done (uncommitted)
- Changes:
  - `src/core/memory/retrieval.js` — `queryV2Records` now returns `{state, records, policy}`; legacy fallback only on `missing|empty` (`v2AllowsLegacyFallback`), `corrupt|disabled|migrating` keep the v2 lane authoritative-empty (FR-008). `search` resolves `resolveEffectiveScope` (legacy `'project'` → `'repo'`), denies early on repo-bound scope with null/ambiguous id, and filters via `eligible` + `recordMatchesRequestedScope` (scope narrowing only). `expand(id, {projectRoot, projectId})` filters related records through `eligible`. `getContextInjection` uses the typed result + `eligible` for selection; `buildContextRequestKey` gains `policyVersion: POLICY_VERSION`. Removed `isRecordUsable`/`recordWithinScope`/`includeUserMemoryOrRecord` — no private scope/status/TTL logic remains.
  - `template_project/.claude/ukit/runtime/memory-policy.mjs` (new) — self-contained mirror: `POLICY_VERSION='w1-1'`, `resolveEffectiveScope`, `eligible` (identical semantics), `resolveProjectIdentityMirror(rootDir,{homeDir})` — read-only registry/git-common-dir/alias resolution, never mints/writes; corrupt/missing → `{projectId:null, source:'unverified'}`. Ships via `ukit-runtime-scripts` dir item (no manifest edit).
  - `src/core/codeintel/analogy.js` — already adapted to the typed loader by TASK-003 (`loaded?.state !== 'ok'` → `memory-unavailable`); verified, no further edit needed.
  - `tests/core/memoryRetrieval.test.js` — mock seam updated to `{state, records}` (ENOENT→missing, parse error→corrupt); v2 fixtures bound to `projectId:'demo-project'`; added cases 1–5 (project match, null-id deny/compat, corrupt no-fallback + bytes unchanged, missing→legacy, expand eligible filter).
  - `tests/consistency/memoryPolicyParity.test.js` (new) — POLICY_VERSION equality, 13-case `eligible` matrix covering every deny reason, 10-case `resolveEffectiveScope` matrix, mirror read-only checks (missing/corrupt registry, registered-root hit).
- VERIFY: `yarn vitest run tests/core/memoryRetrieval.test.js tests/consistency/memoryPolicyParity.test.js tests/core/memoryLoaderStates.test.js tests/core/analogy.test.js` → 4 files, 63 tests, all PASS. `git diff --check` clean.
- NOTE: `memoryV2.policy.legacyNullProjectId:'compat'` is read from runtime config (additive, no schema change); default stays deny. `search`/`expand` signatures unchanged except `expand` gains optional `projectId`.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md) applied.
- VERIFICATION_RERUN: PASS — `yarn vitest run tests/core/memoryRetrieval.test.js tests/consistency/memoryPolicyParity.test.js tests/core/memoryLoaderStates.test.js tests/core/analogy.test.js` → 4 files, 63 tests, all pass; `git diff --check` clean.
- FINDINGS:
  - `retrieval.js`: `queryV2Records` returns `{state, records, policy}`; legacy fallback gated to `missing|empty` only — `corrupt|disabled|migrating` keep v2 authoritative-empty (FR-008). `search` resolves `resolveEffectiveScope` (`project`→`repo`), denies early on repo-bound+null/ambiguous id, filters via `eligible` + `recordMatchesRequestedScope` (narrowing only). `expand` filters related records through `eligible`. `getContextInjection` uses typed result + `eligible`; `buildContextRequestKey` gains `policyVersion: POLICY_VERSION`. No private scope/status/TTL logic remains in the v2 lane.
  - Mirror `memory-policy.mjs`: self-contained, `POLICY_VERSION='w1-1'` identical; `eligible`/`resolveEffectiveScope` byte-equivalent semantics; `resolveProjectIdentityMirror` is the mint:false path verbatim — read-only, corrupt/missing → `{projectId:null, source:'unverified'}`, alias hit → ambiguous deny. Parity suite covers all deny reasons (13 eligible + 10 scope cases).
  - Minor (non-blocking): `disabled` state now suppresses legacy fallback — matches FR-008 spec text; noted as intentional behavior change vs pre-diff.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C57 precedent). Reviewer independently re-ran Verification Commands.
